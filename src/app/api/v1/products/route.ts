import { NextRequest } from 'next/server';
import { ensurePgliteMigrated, getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { checkRateLimitDistributed } from '@/lib/rate-limit';
import { buildPageResult, parsePaginationParams } from '@/lib/pagination';
import { toPublicProductSummary } from '@/domain/catalogue/projections';
import { ApiException } from '@/lib/errors';

/**
 * GET /api/v1/products — Public product discovery & search helper across eligible shops
 */
export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    await checkRateLimitDistributed(req, 'public');
    await ensurePgliteMigrated();
    const db = getDb();
    const sp = req.nextUrl.searchParams;
    const q = sp.get('q')?.trim() ?? '';
    const category = sp.get('category')?.trim() ?? '';
    const tag = sp.get('tag')?.trim() ?? '';
    const priceMode = sp.get('priceMode')?.trim() ?? '';
    const sort = sp.get('sort') ?? 'newest';

    if (q.length > 120) {
      throw new ApiException({ status: 400, code: 'BAD_REQUEST', message: 'Query q too long.' });
    }
    const { limit, offset } = parsePaginationParams(req, 'listPublicProducts');

    const products = await db.product.findMany({
      where: {
        productStatus: 'PUBLISHED',
        shop: { shopStatus: 'PUBLISHED' },
        ...(category ? { productCategory: { categoryKey: category } } : {}),
        ...(tag ? { tagAssignments: { some: { productTag: { tagKey: tag } } } } : {}),
        ...(priceMode === 'FIXED_PRICE' || priceMode === 'PRICE_ON_REQUEST'
          ? { pricingMode: priceMode }
          : {}),
        ...(q
          ? {
              OR: [
                { title: { contains: q, mode: 'insensitive' } },
                { shortDescription: { contains: q, mode: 'insensitive' } },
                { description: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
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
    const paged = buildPageResult(mapped, limit, offset, 'listPublicProducts');

    return jsonSuccess(paged.items, {
      requestId,
      page: paged.page,
      cacheControl: 'public, max-age=30',
    });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/products');
  }
}
