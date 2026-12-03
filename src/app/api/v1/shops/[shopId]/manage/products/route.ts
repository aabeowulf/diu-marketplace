import { Prisma } from '@prisma/client';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireShopRole } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { CreateProductRequestSchema } from '@/lib/validation/schemas';
import { checkIdempotency } from '@/lib/idempotency';
import { makeEtag } from '@/lib/crypto';
import { ApiException } from '@/lib/errors';
import { toProductManagementDto } from '@/domain/catalogue/projections';

/**
 * POST /api/v1/shops/{shopId}/manage/products — createProduct (OpenAPI v1.2-draft disambiguated route)
 * Creates product in DRAFT state; Owner / Manager / Editor allowed.
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ shopId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId } = await context.params;
    assertUuid(shopId, 'shopId');
    const { auth, role } = await requireShopRole(req, shopId, ['OWNER', 'MANAGER', 'EDITOR']);
    const body = await validateRequestBody(req, CreateProductRequestSchema);

    const idem = await checkIdempotency({
      req,
      operationKey: `createProduct:${shopId}`,
      accountId: auth.accountId,
      body,
      required: true,
    });

    const db = getDb();
    if (idem.replayed && idem.existingResourceId) {
      const existing = await db.product.findUnique({
        where: { id: idem.existingResourceId },
        include: {
          tagAssignments: { include: { productTag: true } },
          variants: true,
          media: { include: { mediaAsset: true } },
        },
      });
      if (existing) {
        return jsonSuccess(toProductManagementDto(existing), {
          requestId,
          status: 201,
          etag: makeEtag(existing.rowVersion),
        });
      }
    }

    const cat = await db.productCategory.findUnique({ where: { id: body.categoryId } });
    if (!cat || cat.categoryStatus !== 'ACTIVE') {
      throw new ApiException({ status: 422, code: 'VALIDATION_FAILED', message: 'Invalid or retired product category.' });
    }

    if (body.mediaAssetIds?.length) {
      const validAssets = await db.mediaAsset.count({
        where: {
          id: { in: body.mediaAssetIds },
          shopId,
          assetStatus: 'READY',
        },
      });
      if (validAssets !== body.mediaAssetIds.length) {
        throw new ApiException({
          status: 409,
          code: 'MEDIA_NOT_APPROVED',
          message: 'All attached media assets must belong to this shop and pass safety scanning (READY).',
        });
      }
    }

    const created = await db.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          shopId,
          productCategoryId: body.categoryId,
          title: body.title,
          shortDescription: body.shortDescription ?? body.title.slice(0, 280),
          description: body.description ?? null,
          pricingMode: body.priceMode,
          basePrice: body.priceMode === 'FIXED_PRICE' && body.price ? body.price : null,
          currencyCode: body.currency ?? 'BDT',
          availabilityStatus: body.availabilityStatus ?? 'AVAILABLE',
          productStatus: 'DRAFT',
          createdByAccountId: auth.accountId,
        },
      });

      if (body.variants?.length) {
        for (let i = 0; i < body.variants.length; i++) {
          const v = body.variants[i]!;
          await tx.productVariant.create({
            data: {
              productId: product.id,
              variantLabel: v.name,
              optionValues: v.options as Prisma.InputJsonValue,
              priceOverride: v.price ?? null,
              displayOrder: i,
            },
          });
        }
      }

      if (body.tags?.length) {
        const tagRows = await tx.productTag.findMany({
          where: { tagKey: { in: body.tags }, tagStatus: 'ACTIVE' },
        });
        for (const t of tagRows) {
          await tx.productTagAssignment.create({
            data: { productId: product.id, productTagId: t.id },
          });
        }
      }

      if (body.mediaAssetIds?.length) {
        for (let i = 0; i < body.mediaAssetIds.length; i++) {
          await tx.productMedia.create({
            data: {
              productId: product.id,
              mediaAssetId: body.mediaAssetIds[i]!,
              displayOrder: i,
              altText: body.title.slice(0, 180),
              isPrimary: i === 0,
            },
          });
        }
      }

      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: role,
        actionKey: 'PRODUCT_DRAFT_CREATED',
        targetType: 'PRODUCT',
        targetId: product.id,
      });

      if (idem.commitRecord) {
        await idem.commitRecord(tx, {
          statusCode: 201,
          resourceType: 'PRODUCT',
          resourceId: product.id,
        });
      }

      return tx.product.findUniqueOrThrow({
        where: { id: product.id },
        include: {
          tagAssignments: { include: { productTag: true } },
          variants: true,
          media: { include: { mediaAsset: true } },
        },
      });
    });

    return jsonSuccess(toProductManagementDto(created), {
      requestId,
      status: 201,
      etag: makeEtag(created.rowVersion),
      location: `/api/v1/shops/${shopId}/products/${created.id}`,
    });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/manage/products');
  }
}
