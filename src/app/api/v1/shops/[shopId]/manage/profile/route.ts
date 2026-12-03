import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireShopRole } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { UpdateShopRequestSchema } from '@/lib/validation/schemas';
import { makeEtag, parseIfMatchVersion } from '@/lib/crypto';
import { ApiException } from '@/lib/errors';
import { toShopManagementDto } from '@/domain/catalogue/projections';
import { enqueueOutboxEvent } from '@/domain/outbox/worker';

/**
 * PATCH /api/v1/shops/{shopId}/manage/profile — updateShop (OpenAPI v1.2-draft disambiguated route)
 * Owner / Manager only; Editor cannot change publishable shop profile.
 */
export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ shopId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId } = await context.params;
    assertUuid(shopId, 'shopId');
    const { auth, role } = await requireShopRole(req, shopId, ['OWNER', 'MANAGER']);
    const body = await validateRequestBody(req, UpdateShopRequestSchema);

    const db = getDb();
    const shop = await db.shop.findUniqueOrThrow({ where: { id: shopId } });
    const ifMatch = parseIfMatchVersion(req.headers.get('if-match'));
    if (ifMatch !== null && ifMatch !== shop.rowVersion) {
      throw new ApiException({
        status: 412,
        code: 'ETAG_MISMATCH',
        message: 'Shop profile version is stale; reload before saving.',
      });
    }

    const nextPrimaryCat = body.categoryId ?? shop.primaryCategoryId;
    if (body.categoryId) {
      const cat = await db.shopCategory.findUnique({ where: { id: body.categoryId } });
      if (!cat || cat.categoryStatus !== 'ACTIVE') {
        throw new ApiException({ status: 422, code: 'VALIDATION_FAILED', message: 'Invalid primary category.' });
      }
    }

    if (body.secondaryCategoryIds) {
      const uniqueSecondary = Array.from(new Set(body.secondaryCategoryIds));
      if (uniqueSecondary.length > 3) {
        throw new ApiException({ status: 422, code: 'VALIDATION_FAILED', message: 'Maximum 3 secondary categories allowed.' });
      }
      if (nextPrimaryCat && uniqueSecondary.includes(nextPrimaryCat)) {
        throw new ApiException({ status: 422, code: 'VALIDATION_FAILED', message: 'Primary category cannot also be a secondary category.' });
      }
      const foundCount = await db.shopCategory.count({
        where: { id: { in: uniqueSecondary }, categoryStatus: 'ACTIVE' },
      });
      if (foundCount !== uniqueSecondary.length) {
        throw new ApiException({ status: 422, code: 'VALIDATION_FAILED', message: 'One or more secondary categories are invalid.' });
      }
    }

    const updated = await db.$transaction(async (tx) => {
      await tx.shop.update({
        where: { id: shopId },
        data: {
          ...(body.categoryId ? { primaryCategoryId: body.categoryId } : {}),
          rowVersion: { increment: 1 },
        },
      });
      await tx.shopProfile.update({
        where: { shopId },
        data: {
          ...(body.name !== undefined ? { displayName: body.name } : {}),
          ...(body.description !== undefined ? { description: body.description } : {}),
          ...(body.tagline !== undefined ? { tagline: body.tagline } : {}),
          ...(body.brandColor !== undefined ? { brandColor: body.brandColor } : {}),
        },
      });
      if (body.secondaryCategoryIds) {
        await tx.shopSecondaryCategory.deleteMany({ where: { shopId } });
        const uniqueSecondary = Array.from(new Set(body.secondaryCategoryIds));
        if (uniqueSecondary.length > 0) {
          await tx.shopSecondaryCategory.createMany({
            data: uniqueSecondary.map((cid) => ({ shopId, shopCategoryId: cid })),
          });
        }
      }
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: role,
        actionKey: 'SHOP_PROFILE_UPDATED',
        targetType: 'SHOP',
        targetId: shopId,
      });
      await enqueueOutboxEvent(tx, {
        aggregateType: 'SHOP',
        aggregateId: shopId,
        eventType: 'ShopProfileChanged',
        payloadMinimal: { shopId },
      });

      return tx.shop.findUniqueOrThrow({
        where: { id: shopId },
        include: {
          profile: true,
          slugHistory: true,
          secondaryCategories: true,
          contactMethods: true,
          publicLocation: true,
        },
      });
    });

    return jsonSuccess(toShopManagementDto(updated, role), {
      requestId,
      etag: makeEtag(updated.rowVersion),
    });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/manage/profile');
  }
}
