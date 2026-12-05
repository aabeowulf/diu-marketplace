import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireShopRole } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { CancelOwnershipTransferRequestSchema } from '@/lib/validation/schemas';
import { ApiException } from '@/lib/errors';
import { toOwnershipTransferDto } from '@/domain/catalogue/projections';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ shopId: string; transferId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId, transferId } = await context.params;
    assertUuid(shopId, 'shopId');
    assertUuid(transferId, 'transferId');
    const { auth, role } = await requireShopRole(req, shopId, ['OWNER']);
    const body = await validateRequestBody(req, CancelOwnershipTransferRequestSchema);

    const db = getDb();
    const tr = await db.shopOwnershipTransfer.findFirst({
      where: { id: transferId, shopId },
    });
    if (!tr) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Transfer not found.' });
    }
    if (tr.transferStatus !== 'PENDING') {
      throw new ApiException({ status: 409, code: 'TRANSITION_ALREADY_COMPLETED', message: 'Transfer is no longer pending.' });
    }

    const cancelled = await db.$transaction(async (tx) => {
      const claim = await tx.shopOwnershipTransfer.updateMany({
        where: { id: transferId, shopId, transferStatus: 'PENDING' },
        data: {
          transferStatus: 'CANCELLED',
          cancelReason: body.reason ?? null,
          respondedAt: new Date(),
          rowVersion: { increment: 1 },
        },
      });
      if (claim.count === 0) {
        throw new ApiException({
          status: 409,
          code: 'TRANSITION_ALREADY_COMPLETED',
          message: 'Transfer is no longer pending.',
        });
      }
      const next = await tx.shopOwnershipTransfer.findUniqueOrThrow({ where: { id: transferId } });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: role,
        actionKey: 'OWNERSHIP_TRANSFER_CANCELLED',
        targetType: 'SHOP',
        targetId: shopId,
        reasonCode: body.reason ? 'OWNER_CANCELLED' : null,
      });
      return next;
    });

    return jsonSuccess(toOwnershipTransferDto(cancelled), { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/ownership-transfers/{transferId}/cancel');
  }
}
