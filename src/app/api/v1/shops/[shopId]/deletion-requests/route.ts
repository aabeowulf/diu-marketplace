import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireShopRole } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { RequestShopDeletionRequestSchema } from '@/lib/validation/schemas';
import { checkIdempotency } from '@/lib/idempotency';
import { getConfig } from '@/lib/env';
import { ApiException } from '@/lib/errors';
import { enqueueOutboxEvent } from '@/domain/outbox/worker';

/**
 * POST /api/v1/shops/{shopId}/deletion-requests — requestShopDeletion (WF-11)
 * 30-day recoverable window; hides from discovery immediately; retains owner slot (OI-020).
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
    if (!auth.stepUpFresh) {
      throw new ApiException({ status: 403, code: 'STEP_UP_REQUIRED', message: 'Recent reauthentication required for shop deletion.' });
    }
    const body = await validateRequestBody(req, RequestShopDeletionRequestSchema);

    const idem = await checkIdempotency({
      req,
      operationKey: `requestShopDeletion:${shopId}`,
      accountId: auth.accountId,
      body,
      required: true,
    });

    const db = getDb();
    const shop = await db.shop.findUniqueOrThrow({ where: { id: shopId } });
    if (idem.replayed && shop.shopStatus === 'DELETION_PENDING') {
      return jsonSuccess(
        {
          shopId,
          shopStatus: shop.shopStatus,
          deletionRequestedAt: shop.deletionRequestedAt?.toISOString() ?? null,
          recoveryDeadlineAt: shop.recoveryDeadlineAt?.toISOString() ?? null,
        },
        { requestId, status: 202 }
      );
    }

    if (shop.shopStatus === 'DELETION_PENDING' || shop.shopStatus === 'PERMANENTLY_DELETED') {
      throw new ApiException({ status: 409, code: 'SHOP_DELETION_PENDING', message: 'Shop deletion is already pending or completed.' });
    }

    const cfg = getConfig();
    const now = new Date();
    const recoveryDeadline = new Date(
      now.getTime() + cfg.shopDeletionRecoveryDays * 24 * 60 * 60 * 1000
    );

    const updated = await db.$transaction(async (tx) => {
      const next = await tx.shop.update({
        where: { id: shopId },
        data: {
          shopStatus: 'DELETION_PENDING',
          deletionRequestedAt: now,
          recoveryDeadlineAt: recoveryDeadline,
          rowVersion: { increment: 1 },
        },
      });
      await tx.shopLifecycleEvent.create({
        data: {
          shopId,
          fromStatus: shop.shopStatus,
          toStatus: 'DELETION_PENDING',
          actorAccountId: auth.accountId,
          reasonCode: body.reason ?? 'OWNER_DELETION_REQUESTED',
        },
      });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: role,
        actionKey: 'SHOP_DELETION_REQUESTED',
        targetType: 'SHOP',
        targetId: shopId,
      });
      await enqueueOutboxEvent(tx, {
        aggregateType: 'SHOP',
        aggregateId: shopId,
        eventType: 'ShopDeletionRequested',
        payloadMinimal: { shopId, recoveryDeadlineAt: recoveryDeadline.toISOString() },
      });
      if (idem.commitRecord) {
        await idem.commitRecord(tx, { statusCode: 202, resourceType: 'SHOP', resourceId: shopId });
      }
      return next;
    });

    return jsonSuccess(
      {
        shopId,
        shopStatus: updated.shopStatus,
        deletionRequestedAt: updated.deletionRequestedAt?.toISOString() ?? null,
        recoveryDeadlineAt: updated.recoveryDeadlineAt?.toISOString() ?? null,
      },
      { requestId, status: 202 }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/deletion-requests');
  }
}
