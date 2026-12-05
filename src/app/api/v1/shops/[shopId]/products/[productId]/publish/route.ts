import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireShopRole } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { PublishProductRequestSchema } from '@/lib/validation/schemas';
import { makeEtag, parseIfMatchVersion } from '@/lib/crypto';
import { ApiException } from '@/lib/errors';
import { toProductManagementDto } from '@/domain/catalogue/projections';
import { enqueueOutboxEvent } from '@/domain/outbox/worker';

/**
 * POST /api/v1/shops/{shopId}/products/{productId}/publish — publishProduct (WF-03)
 * Owner / Manager only; Editor strictly forbidden.
 */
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
    await validateRequestBody(req, PublishProductRequestSchema);

    const db = getDb();
    const shop = await db.shop.findUniqueOrThrow({ where: { id: shopId } });
    if (shop.shopStatus !== 'PUBLISHED') {
      throw new ApiException({
        status: 409,
        code: 'SHOP_NOT_ACTIVE',
        message: 'Shop must be published/active before publishing products.',
      });
    }

    const product = await db.product.findFirst({
      where: { id: productId, shopId },
      include: { media: { include: { mediaAsset: true } } },
    });
    if (!product || product.productStatus === 'ARCHIVED') {
      throw new ApiException({
        status: product ? 409 : 404,
        code: product ? 'CONFLICT' : 'NOT_FOUND',
        message: product ? 'Archived products cannot be published.' : 'Product not found.',
      });
    }
    const ifMatch = parseIfMatchVersion(req.headers.get('if-match'));
    if (ifMatch !== null && ifMatch !== product.rowVersion) {
      throw new ApiException({ status: 412, code: 'ETAG_MISMATCH', message: 'Stale product version.' });
    }
    const nonReady = product.media.find((m) => m.mediaAsset.assetStatus !== 'READY');
    if (nonReady) {
      throw new ApiException({
        status: 409,
        code: 'MEDIA_SCAN_PENDING',
        message: 'All attached media must pass malware scanning and processing before publishing.',
      });
    }

    const updated = await db.$transaction(async (tx) => {
      const next = await tx.product.update({
        where: { id: productId },
        data: {
          productStatus: 'PUBLISHED',
          publishedVersion: { increment: 1 },
          publishedAt: new Date(),
          rowVersion: { increment: 1 },
        },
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
        actionKey: 'PRODUCT_PUBLISHED',
        targetType: 'PRODUCT',
        targetId: productId,
      });
      await enqueueOutboxEvent(tx, {
        aggregateType: 'PRODUCT',
        aggregateId: productId,
        eventType: 'ProductPublished',
        payloadMinimal: { productId, shopId },
      });
      return next;
    });

    return jsonSuccess(toProductManagementDto(updated), {
      requestId,
      etag: makeEtag(updated.rowVersion),
    });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/products/{productId}/publish');
  }
}
