import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireShopRole } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { RestoreShopRequestSchema } from '@/lib/validation/schemas';
import { ApiException } from '@/lib/errors';
import { toShopManagementDto } from '@/domain/catalogue/projections';
import { makeEtag } from '@/lib/crypto';
import { enqueueOutboxEvent } from '@/domain/outbox/worker';
import { activeEligibilityWhere } from '@/domain/shop/lifecycle';

/**
 * POST /api/v1/shops/{shopId}/restore — restoreShop (WF-11)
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
    await validateRequestBody(req, RestoreShopRequestSchema);

    const db = getDb();
    const shop = await db.shop.findUniqueOrThrow({ where: { id: shopId } });
    if (shop.shopStatus === 'PERMANENTLY_DELETED') {
      throw new ApiException({ status: 410, code: 'SHOP_RECOVERY_EXPIRED', message: 'Shop has been permanently deleted.' });
    }
    if (shop.shopStatus !== 'DELETION_PENDING') {
      throw new ApiException({ status: 409, code: 'CONFLICT', message: 'Shop is not pending deletion.' });
    }
    if (!shop.recoveryDeadlineAt || shop.recoveryDeadlineAt <= new Date()) {
      throw new ApiException({ status: 410, code: 'SHOP_RECOVERY_EXPIRED', message: '30-day recovery window has expired.' });
    }

    const elig = await db.eligibilityCase.findFirst({
      where: { accountId: auth.accountId, ...activeEligibilityWhere() },
    });
    if (!elig) {
      throw new ApiException({ status: 403, code: 'ELIGIBILITY_REQUIRED', message: 'Current DIU eligibility required to restore shop.' });
    }

    const updated = await db.$transaction(async (tx) => {
      // Restore conservatively into PAUSED so owner reviews public storefront before resuming
      const next = await tx.shop.update({
        where: { id: shopId },
        data: {
          shopStatus: 'PAUSED',
          pausedAt: new Date(),
          deletionRequestedAt: null,
          recoveryDeadlineAt: null,
          rowVersion: { increment: 1 },
        },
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
          fromStatus: 'DELETION_PENDING',
          toStatus: 'PAUSED',
          actorAccountId: auth.accountId,
          reasonCode: 'OWNER_RESTORED',
        },
      });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: role,
        actionKey: 'SHOP_RESTORED',
        targetType: 'SHOP',
        targetId: shopId,
      });
      await enqueueOutboxEvent(tx, {
        aggregateType: 'SHOP',
        aggregateId: shopId,
        eventType: 'ShopRestored',
        payloadMinimal: { shopId },
      });
      return next;
    });

    return jsonSuccess(toShopManagementDto(updated, role), {
      requestId,
      etag: makeEtag(updated.rowVersion),
    });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/restore');
  }
}
