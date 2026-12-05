import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireShopRole } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { RejectProductRevisionRequestSchema } from '@/lib/validation/schemas';
import { ApiException } from '@/lib/errors';
import { toProductRevisionDto } from '@/domain/catalogue/projections';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ shopId: string; productId: string; revisionId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId, productId, revisionId } = await context.params;
    assertUuid(shopId, 'shopId');
    assertUuid(productId, 'productId');
    assertUuid(revisionId, 'revisionId');
    const { auth, role } = await requireShopRole(req, shopId, ['OWNER', 'MANAGER']);
    const body = await validateRequestBody(req, RejectProductRevisionRequestSchema);

    const db = getDb();
    const prod = await db.product.findFirst({ where: { id: productId, shopId } });
    if (!prod) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Product not found.' });
    }
    const rev = await db.productRevision.findFirst({ where: { id: revisionId, productId } });
    if (!rev) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Revision not found.' });
    }
    if (rev.revisionStatus !== 'PENDING') {
      throw new ApiException({ status: 409, code: 'TRANSITION_ALREADY_COMPLETED', message: 'Revision is not pending.' });
    }

    const rejected = await db.$transaction(async (tx) => {
      const claim = await tx.productRevision.updateMany({
        where: { id: revisionId, productId, revisionStatus: 'PENDING' },
        data: {
          revisionStatus: 'REJECTED',
          decidedByAccountId: auth.accountId,
          decidedAt: new Date(),
          decisionReason: body.decisionReason,
        },
      });
      if (claim.count === 0) {
        throw new ApiException({ status: 409, code: 'TRANSITION_ALREADY_COMPLETED', message: 'Revision is not pending.' });
      }
      const next = await tx.productRevision.findUniqueOrThrow({ where: { id: revisionId } });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: role,
        actionKey: 'PRODUCT_REVISION_REJECTED',
        targetType: 'PRODUCT_REVISION',
        targetId: revisionId,
      });
      return next;
    });

    return jsonSuccess(toProductRevisionDto(rejected), { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/products/{productId}/revisions/{revisionId}/reject');
  }
}
