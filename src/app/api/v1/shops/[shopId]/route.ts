import { NextRequest } from 'next/server';
import { ensurePgliteMigrated, getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { checkRateLimitDistributed } from '@/lib/rate-limit';
import { ApiException } from '@/lib/errors';
import { toPublicShopDetail } from '@/domain/catalogue/projections';
import { isShopPubliclyAccessibleByDirectUrl } from '@/domain/shop/lifecycle';

/**
 * GET /api/v1/shops/{slug} — Public shop storefront (getPublicShop)
 * Note: Folder segment is named `[shopId]` to align Next.js App Router dynamic segment naming
 * across `/shops/[shopId]/manage` etc., while resolving `slug` cleanly.
 * Empty published shops ARE accessible by direct URL (WF-02 / DATA-011).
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

    const slugRecord = await db.shopSlugHistory.findUnique({
      where: { normalizedSlug },
    });
    if (!slugRecord) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Shop not found.' });
    }
    if (slugRecord.slugStatus === 'RESERVED') {
      throw new ApiException({ status: 410, code: 'GONE', message: 'This shop is no longer available.' });
    }

    const shop = await db.shop.findUnique({
      where: { id: slugRecord.shopId },
      include: {
        profile: true,
        primaryCategory: true,
        secondaryCategories: { include: { shopCategory: true } },
        slugHistory: true,
        contactMethods: { where: { isPublic: true, validationStatus: 'VALID' } },
        publicLocation: true,
      },
    });

    if (!shop) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Shop not found.' });
    }
    if (shop.shopStatus === 'PERMANENTLY_DELETED') {
      throw new ApiException({ status: 410, code: 'GONE', message: 'This shop has been permanently deleted.' });
    }
    if (!isShopPubliclyAccessibleByDirectUrl(shop.shopStatus)) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Shop not found.' });
    }

    const includeProducts = req.nextUrl.searchParams.get('include') !== 'none';
    const rawLimit = Number.parseInt(req.nextUrl.searchParams.get('limit') ?? '20', 10);
    const takeLimit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 100) : 20;

    const [publishedProducts, totalPublishedCount] = await Promise.all([
      includeProducts
        ? db.product.findMany({
            where: { shopId: shop.id, productStatus: 'PUBLISHED' },
            include: {
              shop: { include: { profile: true, slugHistory: true } },
              productCategory: true,
              tagAssignments: { include: { productTag: true } },
              media: { include: { mediaAsset: true } },
            },
            orderBy: { publishedAt: 'desc' },
            take: takeLimit,
          })
        : Promise.resolve([]),
      db.product.count({ where: { shopId: shop.id, productStatus: 'PUBLISHED' } }),
    ]);

    const dto = toPublicShopDetail(shop, publishedProducts, totalPublishedCount);
    const currentSlug = shop.slugHistory.find((s) => s.isCurrent)?.slug ?? normalizedSlug;

    return jsonSuccess(
      {
        ...dto,
        redirectFromSlug: slugRecord.slugStatus === 'REDIRECT' ? normalizedSlug : null,
        canonicalSlug: currentSlug,
      },
      { requestId, cacheControl: 'public, max-age=30' }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{slug}');
  }
}
