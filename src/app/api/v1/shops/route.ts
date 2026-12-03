import { NextRequest } from 'next/server';
import { ensurePgliteMigrated, getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { checkRateLimit } from '@/lib/rate-limit';
import { buildPageResult, parsePaginationParams } from '@/lib/pagination';
import { toPublicShopSummary, toShopManagementDto } from '@/domain/catalogue/projections';
import { requireEligible, appendAuditEvent } from '@/lib/auth/session';
import { checkIdempotency } from '@/lib/idempotency';
import { validateRequestBody } from '@/lib/validation/parse';
import { CreateShopRequestSchema } from '@/lib/validation/schemas';
import { ApiException } from '@/lib/errors';
import { makeEtag } from '@/lib/crypto';
import { enqueueOutboxEvent } from '@/domain/outbox/worker';

const RESERVED_SLUGS = new Set([
  'admin',
  'api',
  'auth',
  'me',
  'shops',
  'products',
  'categories',
  'tags',
  'about',
  'dashboard',
  'settings',
  'media',
  'reports',
  'health',
]);

/**
 * GET /api/v1/shops — Public shop discovery (Domain A)
 * Only PUBLISHED shops with >= 1 PUBLISHED product (DATA-011).
 */
export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    checkRateLimit(req, 'public');
    await ensurePgliteMigrated();
    const db = getDb();

    const sp = req.nextUrl.searchParams;
    const q = sp.get('q')?.trim() ?? '';
    const category = sp.get('category')?.trim() ?? '';
    const sort = sp.get('sort') ?? 'newest';
    if (q.length > 120) {
      throw new ApiException({ status: 400, code: 'BAD_REQUEST', message: 'Query parameter q exceeds 120 chars.' });
    }
    if (!['newest', 'name_asc', 'popular'].includes(sort)) {
      throw new ApiException({ status: 400, code: 'BAD_REQUEST', message: 'Unsupported sort parameter.' });
    }

    const { limit, offset } = parsePaginationParams(req, 'listPublicShops');

    const shops = await db.shop.findMany({
      where: {
        shopStatus: 'PUBLISHED',
        products: { some: { productStatus: 'PUBLISHED' } },
        ...(category
          ? {
              OR: [
                { primaryCategory: { categoryKey: category } },
                { secondaryCategories: { some: { shopCategory: { categoryKey: category } } } },
              ],
            }
          : {}),
        ...(q
          ? {
              profile: {
                OR: [
                  { displayName: { contains: q, mode: 'insensitive' } },
                  { tagline: { contains: q, mode: 'insensitive' } },
                  { description: { contains: q, mode: 'insensitive' } },
                ],
              },
            }
          : {}),
      },
      include: {
        profile: true,
        primaryCategory: true,
        slugHistory: { where: { isCurrent: true } },
        contactMethods: { where: { isPublic: true, validationStatus: 'VALID' } },
        publicLocation: true,
        _count: { select: { products: { where: { productStatus: 'PUBLISHED' } } } },
      },
      orderBy:
        sort === 'name_asc'
          ? { profile: { displayName: 'asc' } }
          : { publishedAt: 'desc' },
      skip: offset,
      take: limit + 1,
    });

    const mapped = shops.map((s) => toPublicShopSummary(s, s._count.products));
    const paged = buildPageResult(mapped, limit, offset, 'listPublicShops');

    return jsonSuccess(paged.items, {
      requestId,
      page: paged.page,
      cacheControl: 'public, max-age=30',
    });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops');
  }
}

/**
 * POST /api/v1/shops — Create a shop draft (Domain C: createShop)
 * Enforces: Eligible DIU student, one currently owned shop (DATA-005), Idempotency-Key.
 */
export async function POST(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireEligible(req);
    const body = await validateRequestBody(req, CreateShopRequestSchema);

    const idem = await checkIdempotency({
      req,
      operationKey: 'createShop',
      accountId: auth.accountId,
      body,
      required: true,
    });

    const db = getDb();
    if (idem.replayed && idem.existingResourceId) {
      const existingShop = await db.shop.findUnique({
        where: { id: idem.existingResourceId },
        include: {
          profile: true,
          slugHistory: true,
          secondaryCategories: true,
          contactMethods: true,
          publicLocation: true,
        },
      });
      if (existingShop) {
        return jsonSuccess(toShopManagementDto(existingShop, 'OWNER'), {
          requestId,
          status: idem.existingStatus ?? 201,
          etag: makeEtag(existingShop.rowVersion),
          location: `/api/v1/shops/${existingShop.id}/manage`,
        });
      }
    }

    const normalizedSlug = body.slug.trim().toLowerCase();
    if (RESERVED_SLUGS.has(normalizedSlug)) {
      throw new ApiException({
        status: 422,
        code: 'INVALID_SLUG',
        message: 'This slug is reserved by the platform.',
      });
    }

    const category = await db.shopCategory.findUnique({
      where: { id: body.categoryId },
    });
    if (!category || category.categoryStatus !== 'ACTIVE') {
      throw new ApiException({
        status: 422,
        code: 'VALIDATION_FAILED',
        message: 'Selected primary shop category is invalid or retired.',
      });
    }

    const existingOwned = await db.shopMembership.findFirst({
      where: {
        accountId: auth.accountId,
        shopRole: 'OWNER',
        membershipStatus: 'ACTIVE',
      },
    });
    if (existingOwned) {
      throw new ApiException({
        status: 409,
        code: 'SHOP_ALREADY_OWNED',
        message: 'An account may own at most one active shop at a time.',
      });
    }

    const slugCollision = await db.shopSlugHistory.findUnique({
      where: { normalizedSlug },
    });
    if (slugCollision) {
      throw new ApiException({
        status: 409,
        code: 'SLUG_TAKEN',
        message: 'This shop slug is already taken or reserved.',
      });
    }

    const created = await db.$transaction(async (tx) => {
      const shop = await tx.shop.create({
        data: {
          primaryCategoryId: body.categoryId,
          shopStatus: 'DRAFT',
          createdByAccountId: auth.accountId,
        },
      });
      await tx.shopProfile.create({
        data: {
          shopId: shop.id,
          displayName: body.name,
          description: body.description ?? null,
        },
      });
      await tx.shopMembership.create({
        data: {
          shopId: shop.id,
          accountId: auth.accountId,
          shopRole: 'OWNER',
          membershipStatus: 'ACTIVE',
          createdByAccountId: auth.accountId,
        },
      });
      await tx.shopSlugHistory.create({
        data: {
          shopId: shop.id,
          slug: normalizedSlug,
          normalizedSlug,
          slugStatus: 'CURRENT',
          isCurrent: true,
        },
      });
      await tx.shopOwnershipHistory.create({
        data: {
          shopId: shop.id,
          previousOwnerAccountId: null,
          newOwnerAccountId: auth.accountId,
          initiatedByAccountId: auth.accountId,
          reasonCode: 'INITIAL_SHOP_CREATION',
        },
      });
      await tx.shopLifecycleEvent.create({
        data: {
          shopId: shop.id,
          fromStatus: null,
          toStatus: 'DRAFT',
          actorAccountId: auth.accountId,
          reasonCode: 'SHOP_CREATED',
        },
      });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: 'OWNER',
        actionKey: 'SHOP_CREATED',
        targetType: 'SHOP',
        targetId: shop.id,
      });
      await enqueueOutboxEvent(tx, {
        aggregateType: 'SHOP',
        aggregateId: shop.id,
        eventType: 'ShopCreated',
        payloadMinimal: { shopId: shop.id, slug: normalizedSlug },
      });
      if (idem.commitRecord) {
        await idem.commitRecord(tx, {
          statusCode: 201,
          resourceType: 'SHOP',
          resourceId: shop.id,
        });
      }

      return tx.shop.findUniqueOrThrow({
        where: { id: shop.id },
        include: {
          profile: true,
          slugHistory: true,
          secondaryCategories: true,
          contactMethods: true,
          publicLocation: true,
        },
      });
    });

    return jsonSuccess(toShopManagementDto(created, 'OWNER'), {
      requestId,
      status: 201,
      etag: makeEtag(created.rowVersion),
      location: `/api/v1/shops/${created.id}/manage`,
    });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops');
  }
}
