import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireShopRole } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { InitiateOwnershipTransferRequestSchema } from '@/lib/validation/schemas';
import { checkIdempotency } from '@/lib/idempotency';
import { initiateShopOwnershipTransfer } from '@/domain/shop/ownership';
import { toOwnershipTransferDto } from '@/domain/catalogue/projections';
import { ApiException } from '@/lib/errors';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ shopId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId } = await context.params;
    assertUuid(shopId, 'shopId');
    await requireShopRole(req, shopId, ['OWNER', 'MANAGER']);

    const db = getDb();
    const [transfers, history] = await Promise.all([
      db.shopOwnershipTransfer.findMany({
        where: { shopId },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
      db.shopOwnershipHistory.findMany({
        where: { shopId },
        orderBy: { effectiveAt: 'desc' },
        take: 20,
      }),
    ]);

    return jsonSuccess(
      {
        transfers: transfers.map(toOwnershipTransferDto),
        history: history.map((h) => ({
          id: h.id,
          previousOwnerAccountId: h.previousOwnerAccountId,
          newOwnerAccountId: h.newOwnerAccountId,
          effectiveAt: h.effectiveAt.toISOString(),
          reasonCode: h.reasonCode,
        })),
      },
      { requestId }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/ownership-transfers');
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ shopId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId } = await context.params;
    assertUuid(shopId, 'shopId');
    const { auth } = await requireShopRole(req, shopId, ['OWNER']);
    if (!auth.stepUpFresh) {
      throw new ApiException({ status: 403, code: 'STEP_UP_REQUIRED', message: 'Recent reauthentication required.' });
    }
    const body = await validateRequestBody(req, InitiateOwnershipTransferRequestSchema);

    const idem = await checkIdempotency({
      req,
      operationKey: `initiateOwnershipTransfer:${shopId}`,
      accountId: auth.accountId,
      body,
      required: true,
    });

    const db = getDb();
    if (idem.replayed && idem.existingResourceId) {
      const existing = await db.shopOwnershipTransfer.findUnique({ where: { id: idem.existingResourceId } });
      if (existing) {
        return jsonSuccess(toOwnershipTransferDto(existing), { requestId, status: 202 });
      }
    }

    const transfer = await initiateShopOwnershipTransfer({
      shopId,
      initiatorAccountId: auth.accountId,
      targetAccountId: body.targetAccountId,
      targetMembershipId: body.targetMembershipId,
      note: body.note,
      onBeforeCommit: idem.commitRecord
        ? async (tx, transferId) => {
            await idem.commitRecord!(tx, {
              statusCode: 202,
              resourceType: 'SHOP_OWNERSHIP_TRANSFER',
              resourceId: transferId,
            });
          }
        : undefined,
    });

    return jsonSuccess(toOwnershipTransferDto(transfer), { requestId, status: 202 });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/ownership-transfers');
  }
}
