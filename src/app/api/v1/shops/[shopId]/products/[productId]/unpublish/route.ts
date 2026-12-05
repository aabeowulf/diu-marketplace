import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireShopRole } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { UnpublishProductRequestSchema } from '@/lib/validation/schemas';
import { makeEtag, parseIfMatchVersion } from '@/lib/crypto';
import { ApiException } from '@/lib/errors';
import { toProductManagementDto } from '@/domain/catalogue/projections';
import { enqueueOutboxEvent } from '@/domain/outbox/worker';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ shopId: string; productId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId, productId } = await context.params;
    assertUuid(shopId, 'shopId');
    assertUuid(productId, 'productId');
    const { auth, role } = await requireShopRole(req, shopId, ['OWNER', 'MANAGER']);
    const body = await validateRequestBody(req, UnpublishProductRequestSchema);

    const db = getDb();
    const product = await db.product.findFirst({ where: { id: productId, shopId } });
    if (!product || product.productStatus === 'ARCHIVED') {
      throw new ApiException({
        status: product ? 409 : 404,
        code: product ? 'CONFLICT' : 'NOT_FOUND',
        message: product ? 'Archived products cannot be unpublished.' : 'Product not found.',
      });
    }
    const ifMatch = parseIfMatchVersion(req.headers.get('if-match'));
    if (ifMatch !== null && ifMatch !== product.rowVersion) {
      throw new ApiException({ status: 412, code: 'ETAG_MISMATCH', message: 'Stale product version.' });
    }

    const updated = await db.$transaction(async (tx) => {
      const next = await tx.product.update({
        where: { id: productId },
        data: { productStatus: 'DRAFT', rowVersion: { increment: 1 } },
        include: {
          tagAssignments: { include: { productTag: true } },
          variants: true,
          media: { include: { mediaAsset: true } },
        },
      });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: role,
        actionKey: 'PRODUCT_UNPUBLISHED',
        targetType: 'PRODUCT',
        targetId: productId,
        reasonCode: body.reason ? 'SELLER_UNPUBLISHED' : null,
      });
      await enqueueOutboxEvent(tx, {
        aggregateType: 'PRODUCT',
        aggregateId: productId,
        eventType: 'ProductUnpublished',
        payloadMinimal: { productId, shopId },
      });
      return next;
    });

    return jsonSuccess(toProductManagementDto(updated), {
      requestId,
      etag: makeEtag(updated.rowVersion),
    });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/products/{productId}/unpublish');
  }
}
