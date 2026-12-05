import { NextRequest } from 'next/server';
import { ensurePgliteMigrated, getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { checkRateLimitDistributed } from '@/lib/rate-limit';
import { buildPageResult, parsePaginationParams } from '@/lib/pagination';
import { toPublicProductSummary } from '@/domain/catalogue/projections';
import { ApiException } from '@/lib/errors';
import { isShopPubliclyAccessibleByDirectUrl } from '@/domain/shop/lifecycle';

/**
 * GET /api/v1/shops/{slug}/products — listPublicShopProducts
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ shopId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    await checkRateLimitDistributed(req, 'public');
    await ensurePgliteMigrated();
    const db = getDb();
    const { shopId: rawSlug } = await context.params;
    const normalizedSlug = rawSlug.trim().toLowerCase();

    const slugRecord = await db.shopSlugHistory.findUnique({ where: { normalizedSlug } });
    if (!slugRecord) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Shop not found.' });
    }
    if (slugRecord.slugStatus === 'RESERVED') {
      throw new ApiException({ status: 410, code: 'GONE', message: 'Shop unavailable.' });
    }

    const shop = await db.shop.findUnique({ where: { id: slugRecord.shopId } });
    if (!shop || !isShopPubliclyAccessibleByDirectUrl(shop.shopStatus)) {
      throw new ApiException({
        status: shop?.shopStatus === 'PERMANENTLY_DELETED' ? 410 : 404,
        code: shop?.shopStatus === 'PERMANENTLY_DELETED' ? 'GONE' : 'NOT_FOUND',
        message: 'Shop not available.',
      });
    }

    const sp = req.nextUrl.searchParams;
    const category = sp.get('category')?.trim();
    const tag = sp.get('tag')?.trim();
    const sort = sp.get('sort') ?? 'newest';
    const { limit, offset } = parsePaginationParams(req, `listPublicShopProducts:${shop.id}`);

    const products = await db.product.findMany({
      where: {
        shopId: shop.id,
        productStatus: 'PUBLISHED',
        ...(category ? { productCategory: { categoryKey: category } } : {}),
        ...(tag ? { tagAssignments: { some: { productTag: { tagKey: tag } } } } : {}),
      },
      include: {
        shop: { include: { profile: true, slugHistory: true } },
        productCategory: true,
        tagAssignments: { include: { productTag: true } },
        media: { include: { mediaAsset: true } },
      },
      orderBy:
        sort === 'price_asc'
          ? { basePrice: 'asc' }
          : sort === 'price_desc'
            ? { basePrice: 'desc' }
            : { publishedAt: 'desc' },
      skip: offset,
      take: limit + 1,
    });

    const mapped = products.map(toPublicProductSummary);
    const paged = buildPageResult(mapped, limit, offset, `listPublicShopProducts:${shop.id}`);

    return jsonSuccess(paged.items, {
      requestId,
      page: paged.page,
      cacheControl: 'public, max-age=30',
    });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{slug}/products');
  }
}
