import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireShopRole } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { ChangeShopSlugRequestSchema } from '@/lib/validation/schemas';
import { checkIdempotency } from '@/lib/idempotency';
import { makeEtag, parseIfMatchVersion } from '@/lib/crypto';
import { ApiException } from '@/lib/errors';
import { enqueueOutboxEvent } from '@/domain/outbox/worker';

const RESERVED_SLUGS = new Set(['admin', 'api', 'auth', 'me', 'shops', 'products', 'categories', 'tags']);

/**
 * POST /api/v1/shops/{shopId}/slug-change — changeShopSlug (WF-12, DATA-012, DATA-013)
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ shopId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId } = await context.params;
    assertUuid(shopId, 'shopId');
    const { auth, role } = await requireShopRole(req, shopId, ['OWNER']);
    const body = await validateRequestBody(req, ChangeShopSlugRequestSchema);

    const idem = await checkIdempotency({
      req,
      operationKey: `changeShopSlug:${shopId}`,
      accountId: auth.accountId,
      body,
    });

    const db = getDb();
    const shop = await db.shop.findUniqueOrThrow({ where: { id: shopId } });
    const ifMatch = parseIfMatchVersion(req.headers.get('if-match'));
    if (ifMatch !== null && ifMatch !== shop.rowVersion) {
      throw new ApiException({ status: 412, code: 'ETAG_MISMATCH', message: 'Stale shop version.' });
    }

    const normalized = body.newSlug.trim().toLowerCase();
    if (RESERVED_SLUGS.has(normalized)) {
      throw new ApiException({ status: 422, code: 'INVALID_SLUG', message: 'Slug is reserved.' });
    }

    if (idem.replayed) {
      const cur = await db.shopSlugHistory.findFirst({ where: { shopId, isCurrent: true } });
      return jsonSuccess({ slug: cur?.slug ?? normalized, shopId }, { requestId, etag: makeEtag(shop.rowVersion) });
    }

    const collision = await db.shopSlugHistory.findUnique({ where: { normalizedSlug: normalized } });
    if (collision && collision.shopId !== shopId) {
      throw new ApiException({ status: 409, code: 'SLUG_TAKEN', message: 'Slug is already taken or reserved.' });
    }
    if (collision && collision.shopId === shopId && collision.isCurrent) {
      return jsonSuccess({ slug: collision.slug, shopId }, { requestId, etag: makeEtag(shop.rowVersion) });
    }

    const updated = await db.$transaction(async (tx) => {
      const prevCurrent = await tx.shopSlugHistory.findFirst({ where: { shopId, isCurrent: true } });
      if (prevCurrent) {
        await tx.shopSlugHistory.update({
          where: { id: prevCurrent.id },
          data: { isCurrent: false, slugStatus: 'REDIRECT' },
        });
      }
      const nextSlug = collision
        ? await tx.shopSlugHistory.update({
            where: { id: collision.id },
            data: { isCurrent: true, slugStatus: 'CURRENT', redirectToSlugId: null },
          })
        : await tx.shopSlugHistory.create({
            data: { shopId, slug: normalized, normalizedSlug: normalized, slugStatus: 'CURRENT', isCurrent: true },
          });

      if (prevCurrent && prevCurrent.id !== nextSlug.id) {
        await tx.shopSlugHistory.update({
          where: { id: prevCurrent.id },
          data: { redirectToSlugId: nextSlug.id },
        });
      }
      await tx.shop.update({ where: { id: shopId }, data: { rowVersion: { increment: 1 } } });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: role,
        actionKey: 'SHOP_SLUG_CHANGED',
        targetType: 'SHOP',
        targetId: shopId,
        redactedMetadata: { oldSlug: prevCurrent?.slug, newSlug: nextSlug.slug },
      });
      await enqueueOutboxEvent(tx, {
        aggregateType: 'SHOP',
        aggregateId: shopId,
        eventType: 'ShopSlugChanged',
        payloadMinimal: { shopId, newSlug: nextSlug.slug },
      });
      if (idem.commitRecord) {
        await idem.commitRecord(tx, { statusCode: 200, resourceType: 'SHOP', resourceId: shopId });
      }
      return nextSlug;
    });

    return jsonSuccess({ shopId, slug: updated.slug }, { requestId, etag: makeEtag(shop.rowVersion + BigInt(1)) });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/slug-change');
  }
}
