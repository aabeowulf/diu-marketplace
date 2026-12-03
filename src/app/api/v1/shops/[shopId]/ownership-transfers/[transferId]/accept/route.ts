import { NextRequest } from 'next/server';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireEligible } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { AcceptOwnershipTransferRequestSchema } from '@/lib/validation/schemas';
import { acceptShopOwnershipTransfer } from '@/domain/shop/ownership';
import { toOwnershipTransferDto } from '@/domain/catalogue/projections';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ shopId: string; transferId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireEligible(req);
    const { shopId, transferId } = await context.params;
    assertUuid(shopId, 'shopId');
    assertUuid(transferId, 'transferId');
    await validateRequestBody(req, AcceptOwnershipTransferRequestSchema);

    const completed = await acceptShopOwnershipTransfer({
      shopId,
      transferId,
      acceptingAccountId: auth.accountId,
    });

    return jsonSuccess(toOwnershipTransferDto(completed), { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/ownership-transfers/{transferId}/accept');
  }
}
