import { NextRequest } from 'next/server';
import { ensurePgliteMigrated, getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { checkRateLimitDistributed } from '@/lib/rate-limit';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { RecordContactClickRequestSchema } from '@/lib/validation/schemas';
import { checkIdempotency } from '@/lib/idempotency';
import { ApiException } from '@/lib/errors';
import { aggregatePendingAnalytics, enqueueOutboxEvent } from '@/domain/outbox/worker';

/**
 * POST /api/v1/shops/{shopId}/contact-clicks — recordContactClick (WF-09, WF-10, DATA-025)
 * Records privacy-minimized contact activation (no visitor identity, IP, session, or conversation).
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ shopId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    await checkRateLimitDistributed(req, 'contact_click');
    await ensurePgliteMigrated();
    const { shopId } = await context.params;
    assertUuid(shopId, 'shopId');
    const body = await validateRequestBody(req, RecordContactClickRequestSchema);

    const idem = await checkIdempotency({
      req,
      operationKey: `recordContactClick:${shopId}`,
      accountId: null,
      body,
      required: false,
    });

    const db = getDb();
    const shop = await db.shop.findUnique({ where: { id: shopId } });
    if (!shop || shop.shopStatus !== 'PUBLISHED') {
      throw new ApiException({
        status: shop?.shopStatus === 'PERMANENTLY_DELETED' ? 410 : 404,
        code: shop?.shopStatus === 'PERMANENTLY_DELETED' ? 'GONE' : 'NOT_FOUND',
        message: 'Shop is not publicly available.',
      });
    }

    const contact = await db.shopContactMethod.findFirst({
      where: {
        id: body.contactMethodId,
        shopId,
        isPublic: true,
        validationStatus: 'VALID',
      },
    });
    if (!contact) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Public contact method not found.' });
    }

    if (body.context?.productId) {
      const prod = await db.product.findFirst({
        where: { id: body.context.productId, shopId, productStatus: 'PUBLISHED' },
      });
      if (!prod) {
        throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Referenced product not found in this shop.' });
      }
    }

    if (!idem.replayed) {
      const today = new Date();
      today.setUTCHours(0, 0, 0, 0);
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

      await db.$transaction(async (tx) => {
        const ev = await tx.analyticsEvent.create({
          data: {
            eventType: 'CONTACT_CLICK',
            shopId,
            productId: body.context?.productId ?? null,
            contactMethodId: contact.id,
            eventDay: today,
            trafficClass: 'HUMAN_LIKELY',
            aggregationStatus: 'PENDING',
            expiresAt,
          },
        });
        await enqueueOutboxEvent(tx, {
          aggregateType: 'ANALYTICS',
          aggregateId: ev.id,
          eventType: 'AnalyticsEventRecorded',
          payloadMinimal: { shopId, eventType: 'CONTACT_CLICK' },
        });
        if (idem.commitRecord) {
          await idem.commitRecord(tx, { statusCode: 202, resourceType: 'ANALYTICS_EVENT', resourceId: ev.id });
        }
      });

      await aggregatePendingAnalytics();
    }

    return jsonSuccess(
      {
        accepted: true,
        channelType: contact.channelType,
        destination: contact.destinationNormalized,
        note: 'Direct contact activation recorded as aggregate click only (no order/conversation).',
      },
      { requestId, status: 202 }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/contact-clicks');
  }
}
