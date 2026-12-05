import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireShopRole } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { ApproveProductRevisionRequestSchema } from '@/lib/validation/schemas';
import { parseIfMatchVersion } from '@/lib/crypto';
import { ApiException } from '@/lib/errors';
import { syncProductChildRecords, toProductRevisionDto } from '@/domain/catalogue/projections';
import { enqueueOutboxEvent } from '@/domain/outbox/worker';

/**
 * POST /api/v1/shops/{shopId}/products/{productId}/revisions/{revisionId}/approve
 * Only Owner or Manager may approve; verifies basePublishedVersion === product.publishedVersion (DATA-018).
 */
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
    const body = await validateRequestBody(req, ApproveProductRevisionRequestSchema);

    const db = getDb();
    const product = await db.product.findFirst({ where: { id: productId, shopId } });
    if (!product) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Product not found.' });
    }
    const ifMatch = parseIfMatchVersion(req.headers.get('if-match'));
    if (ifMatch !== null && ifMatch !== product.rowVersion && ifMatch !== BigInt(product.publishedVersion)) {
      throw new ApiException({ status: 412, code: 'ETAG_MISMATCH', message: 'Stale product version.' });
    }

    const rev = await db.productRevision.findFirst({ where: { id: revisionId, productId } });
    if (!rev) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Revision not found.' });
    }
    if (rev.revisionStatus !== 'PENDING') {
      throw new ApiException({ status: 409, code: 'TRANSITION_ALREADY_COMPLETED', message: 'Revision is not pending.' });
    }
    if (rev.basePublishedVersion !== product.publishedVersion) {
      throw new ApiException({
        status: 409,
        code: 'VERSION_CONFLICT',
        message: 'Product has changed since this revision was submitted.',
      });
    }

    const snap = rev.proposedSnapshot as Record<string, unknown>;
    if (typeof snap.categoryId === 'string') {
      const cat = await db.productCategory.findUnique({ where: { id: snap.categoryId } });
      if (!cat || cat.categoryStatus !== 'ACTIVE') {
        throw new ApiException({ status: 422, code: 'VALIDATION_FAILED', message: 'Invalid or retired product category in revision.' });
      }
    }

    const approved = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM product WHERE id = ${productId}::uuid FOR UPDATE`;
      const freshProd = await tx.product.findFirst({ where: { id: productId, shopId } });
      if (!freshProd || freshProd.productStatus === 'ARCHIVED') {
        throw new ApiException({ status: freshProd ? 409 : 404, code: freshProd ? 'CONFLICT' : 'NOT_FOUND', message: freshProd ? 'Archived products cannot accept revisions.' : 'Product not found.' });
      }

      const freshRev = await tx.productRevision.findFirst({ where: { id: revisionId, productId } });
      if (!freshRev || freshRev.revisionStatus !== 'PENDING') {
        throw new ApiException({ status: 409, code: 'TRANSITION_ALREADY_COMPLETED', message: 'Revision is not pending.' });
      }
      if (freshRev.basePublishedVersion !== freshProd.publishedVersion) {
        throw new ApiException({
          status: 409,
          code: 'VERSION_CONFLICT',
          message: 'Product has changed since this revision was submitted.',
        });
      }

      const nextPriceMode =
        (snap.priceMode as 'FIXED_PRICE' | 'PRICE_ON_REQUEST' | undefined) ??
        freshProd.pricingMode;
      const nextBasePrice =
        nextPriceMode === 'PRICE_ON_REQUEST'
          ? null
          : typeof snap.price === 'string'
            ? snap.price
            : freshProd.basePrice;
      if (nextPriceMode === 'FIXED_PRICE' && (!nextBasePrice || Number(nextBasePrice) <= 0)) {
        throw new ApiException({
          status: 422,
          code: 'INVALID_PRICE_MODE',
          message: 'FIXED_PRICE revision requires a positive price.',
        });
      }

      const targetCategoryId =
        typeof snap.categoryId === 'string' ? snap.categoryId : freshProd.productCategoryId;
      const nextTitle = typeof snap.title === 'string' ? snap.title : freshProd.title;

      const updatedProd = await tx.product.update({
        where: { id: productId },
        data: {
          ...(typeof snap.title === 'string' ? { title: snap.title } : {}),
          ...(typeof snap.shortDescription === 'string'
            ? { shortDescription: snap.shortDescription }
            : {}),
          ...(snap.description === null || typeof snap.description === 'string'
            ? { description: snap.description }
            : {}),
          ...(typeof snap.categoryId === 'string' ? { productCategoryId: snap.categoryId } : {}),
          ...(typeof snap.availabilityStatus === 'string'
            ? { availabilityStatus: snap.availabilityStatus as 'AVAILABLE' | 'UNAVAILABLE' | 'SEASONAL' | 'CONTACT_FOR_AVAILABILITY' }
            : {}),
          pricingMode: nextPriceMode,
          basePrice: nextBasePrice,
          ...(typeof snap.currency === 'string' ? { currencyCode: snap.currency } : {}),
          productStatus: 'PUBLISHED',
          publishedVersion: { increment: 1 },
          publishedAt: freshProd.publishedAt ?? new Date(),
          rowVersion: { increment: 1 },
        },
      });

      await syncProductChildRecords(tx, {
        productId,
        shopId,
        categoryId: targetCategoryId,
        productTitle: nextTitle,
        replace: true,
        variants: Array.isArray(snap.variants)
          ? (snap.variants as Array<{ name: string; options: Record<string, unknown>; price?: string | null }>)
          : undefined,
        tags: Array.isArray(snap.tags) ? (snap.tags as string[]) : undefined,
        mediaAssetIds: Array.isArray(snap.mediaAssetIds)
          ? (snap.mediaAssetIds as string[])
          : undefined,
        attributes:
          snap.attributes && typeof snap.attributes === 'object'
            ? (snap.attributes as Record<string, string | number | boolean | Record<string, unknown>>)
            : undefined,
      });

      const revClaim = await tx.productRevision.updateMany({
        where: { id: revisionId, productId, revisionStatus: 'PENDING' },
        data: {
          revisionStatus: 'APPROVED',
          decidedByAccountId: auth.accountId,
          decidedAt: new Date(),
          decisionReason: body.decisionReason,
          resultingPublishedVersion: updatedProd.publishedVersion,
        },
      });
      if (revClaim.count === 0) {
        throw new ApiException({ status: 409, code: 'TRANSITION_ALREADY_COMPLETED', message: 'Revision is not pending.' });
      }
      const updatedRev = await tx.productRevision.findUniqueOrThrow({ where: { id: revisionId } });

      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: role,
        actionKey: 'PRODUCT_REVISION_APPROVED',
        targetType: 'PRODUCT_REVISION',
        targetId: revisionId,
      });
      await enqueueOutboxEvent(tx, {
        aggregateType: 'PRODUCT',
        aggregateId: productId,
        eventType: 'ProductRevisionApproved',
        payloadMinimal: { productId, revisionId, resultingPublishedVersion: updatedProd.publishedVersion },
      });

      return updatedRev;
    });

    return jsonSuccess(toProductRevisionDto(approved), { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/products/{productId}/revisions/{revisionId}/approve');
  }
}
