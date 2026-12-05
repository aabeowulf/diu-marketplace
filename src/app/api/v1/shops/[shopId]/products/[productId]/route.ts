import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireShopRole } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { UpdateProductDraftRequestSchema } from '@/lib/validation/schemas';
import { makeEtag, requireValidIfMatchVersion } from '@/lib/crypto';
import { ApiException } from '@/lib/errors';
import { syncProductChildRecords, toProductManagementDto } from '@/domain/catalogue/projections';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ shopId: string; productId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId, productId } = await context.params;
    assertUuid(shopId, 'shopId');
    assertUuid(productId, 'productId');
    await requireShopRole(req, shopId, ['OWNER', 'MANAGER', 'EDITOR']);

    const db = getDb();
    const product = await db.product.findFirst({
      where: { id: productId, shopId },
      include: {
        tagAssignments: { include: { productTag: true } },
        variants: true,
        media: { include: { mediaAsset: true } },
      },
    });
    if (!product) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Product not found.' });
    }

    return jsonSuccess(toProductManagementDto(product), {
      requestId,
      etag: makeEtag(product.rowVersion),
    });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/products/{productId}');
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ shopId: string; productId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId, productId } = await context.params;
    assertUuid(shopId, 'shopId');
    assertUuid(productId, 'productId');
    const { auth, role } = await requireShopRole(req, shopId, ['OWNER', 'MANAGER', 'EDITOR']);
    const body = await validateRequestBody(req, UpdateProductDraftRequestSchema);

    const db = getDb();
    const product = await db.product.findFirst({ where: { id: productId, shopId } });
    if (!product || product.productStatus === 'ARCHIVED') {
      throw new ApiException({ status: product ? 409 : 404, code: product ? 'CONFLICT' : 'NOT_FOUND', message: product ? 'Archived products cannot be edited.' : 'Product not found.' });
    }

    // WF-03: Editor cannot directly edit a PUBLISHED product — must submit a ProductRevision
    if (role === 'EDITOR' && product.productStatus === 'PUBLISHED') {
      throw new ApiException({
        status: 403,
        code: 'SHOP_ROLE_REQUIRED',
        message: 'Editors must submit a ProductRevision to propose changes to a published product.',
      });
    }

    const ifMatch = requireValidIfMatchVersion(req.headers.get('if-match'));
    if (ifMatch !== null && ifMatch !== product.rowVersion) {
      throw new ApiException({ status: 412, code: 'ETAG_MISMATCH', message: 'Stale product version.' });
    }

    if (body.categoryId !== undefined) {
      const cat = await db.productCategory.findUnique({ where: { id: body.categoryId } });
      if (!cat || cat.categoryStatus !== 'ACTIVE') {
        throw new ApiException({ status: 422, code: 'VALIDATION_FAILED', message: 'Invalid or retired product category.' });
      }
    }

    const nextMode = body.priceMode ?? product.pricingMode;
    const nextPrice =
      nextMode === 'PRICE_ON_REQUEST'
        ? null
        : body.price !== undefined
          ? body.price
          : product.basePrice;
    if (nextMode === 'FIXED_PRICE' && (!nextPrice || Number(nextPrice) <= 0)) {
      throw new ApiException({
        status: 422,
        code: 'INVALID_PRICE_MODE',
        message: 'FIXED_PRICE products require a positive price.',
      });
    }

    if (body.mediaAssetIds?.length) {
      const uniqueMedia = Array.from(new Set(body.mediaAssetIds));
      const validAssets = await db.mediaAsset.count({
        where: { id: { in: uniqueMedia }, shopId, assetStatus: 'READY' },
      });
      if (validAssets !== uniqueMedia.length) {
        throw new ApiException({
          status: 409,
          code: 'MEDIA_NOT_APPROVED',
          message: 'Attached media assets must belong to this shop and be READY.',
        });
      }
    }

    const targetCategoryId = body.categoryId ?? product.productCategoryId;

    const updated = await db.$transaction(async (tx) => {
      await tx.product.update({
        where: { id: productId },
        data: {
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.shortDescription !== undefined && body.shortDescription !== null
            ? { shortDescription: body.shortDescription }
            : {}),
          ...(body.description !== undefined ? { description: body.description } : {}),
          ...(body.categoryId !== undefined ? { productCategoryId: body.categoryId } : {}),
          pricingMode: nextMode,
          basePrice: nextPrice,
          ...(body.currency !== undefined ? { currencyCode: body.currency } : {}),
          ...(body.availabilityStatus !== undefined
            ? { availabilityStatus: body.availabilityStatus }
            : {}),
          rowVersion: { increment: 1 },
        },
      });

      await syncProductChildRecords(tx, {
        productId,
        shopId,
        categoryId: targetCategoryId,
        productTitle: body.title ?? product.title,
        replace: true,
        variants: body.variants,
        tags: body.tags,
        mediaAssetIds: body.mediaAssetIds,
        attributes: body.attributes,
      });

      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: role,
        actionKey: 'PRODUCT_UPDATED',
        targetType: 'PRODUCT',
        targetId: productId,
      });

      return tx.product.findUniqueOrThrow({
        where: { id: productId },
        include: {
          tagAssignments: { include: { productTag: true } },
          variants: true,
          media: { include: { mediaAsset: true } },
        },
      });
    });

    return jsonSuccess(toProductManagementDto(updated), {
      requestId,
      etag: makeEtag(updated.rowVersion),
    });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/products/{productId}');
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ shopId: string; productId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId, productId } = await context.params;
    assertUuid(shopId, 'shopId');
    assertUuid(productId, 'productId');
    const { auth, role } = await requireShopRole(req, shopId, ['OWNER', 'MANAGER']);

    const db = getDb();
    const product = await db.product.findFirst({ where: { id: productId, shopId } });
    if (!product) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Product not found.' });
    }

    await db.$transaction(async (tx) => {
      await tx.product.update({
        where: { id: productId },
        data: { productStatus: 'ARCHIVED', archivedAt: new Date(), rowVersion: { increment: 1 } },
      });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: role,
        actionKey: 'PRODUCT_ARCHIVED',
        targetType: 'PRODUCT',
        targetId: productId,
      });
    });

    return jsonSuccess({ accepted: true, status: 'PRODUCT_ARCHIVED' }, { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/products/{productId}');
  }
}
