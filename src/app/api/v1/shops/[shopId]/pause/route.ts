import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireShopRole } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { PauseShopRequestSchema } from '@/lib/validation/schemas';
import { makeEtag, parseIfMatchVersion } from '@/lib/crypto';
import { ApiException } from '@/lib/errors';
import { toShopManagementDto } from '@/domain/catalogue/projections';
import { enqueueOutboxEvent } from '@/domain/outbox/worker';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ shopId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId } = await context.params;
    assertUuid(shopId, 'shopId');
    const { auth, role } = await requireShopRole(req, shopId, ['OWNER']);
    const body = await validateRequestBody(req, PauseShopRequestSchema);

    const db = getDb();
    const shop = await db.shop.findUniqueOrThrow({ where: { id: shopId } });
    const ifMatch = parseIfMatchVersion(req.headers.get('if-match'));
    if (ifMatch !== null && ifMatch !== shop.rowVersion) {
      throw new ApiException({ status: 412, code: 'ETAG_MISMATCH', message: 'Stale shop version.' });
    }
    if (shop.shopStatus !== 'PUBLISHED') {
      throw new ApiException({
        status: 409,
        code: 'SHOP_NOT_ACTIVE',
        message: 'Only published shops can be paused.',
      });
    }

    const updated = await db.$transaction(async (tx) => {
      const next = await tx.shop.update({
        where: { id: shopId },
        data: { shopStatus: 'PAUSED', pausedAt: new Date(), rowVersion: { increment: 1 } },
        include: {
          profile: true,
          slugHistory: true,
          secondaryCategories: true,
          contactMethods: true,
          publicLocation: true,
        },
      });
      await tx.shopLifecycleEvent.create({
        data: {
          shopId,
          fromStatus: 'PUBLISHED',
          toStatus: 'PAUSED',
          actorAccountId: auth.accountId,
          reasonCode: body.reason ?? 'OWNER_PAUSED',
        },
      });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: role,
        actionKey: 'SHOP_PAUSED',
        targetType: 'SHOP',
        targetId: shopId,
      });
      await enqueueOutboxEvent(tx, {
        aggregateType: 'SHOP',
        aggregateId: shopId,
        eventType: 'ShopPaused',
        payloadMinimal: { shopId },
      });
      return next;
    });

    return jsonSuccess(toShopManagementDto(updated, role), {
      requestId,
      etag: makeEtag(updated.rowVersion),
    });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/pause');
  }
}
