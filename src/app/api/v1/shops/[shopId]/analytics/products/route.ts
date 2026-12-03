import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireShopRole } from '@/lib/auth/session';
import { assertUuid } from '@/lib/validation/parse';
import { buildPageResult, parsePaginationParams } from '@/lib/pagination';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ shopId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId } = await context.params;
    assertUuid(shopId, 'shopId');
    await requireShopRole(req, shopId, ['OWNER', 'MANAGER']);

    const { limit, offset } = parsePaginationParams(req, `getProductAnalytics:${shopId}`);
    const db = getDb();

    const products = await db.product.findMany({
      where: { shopId, productStatus: { not: 'ARCHIVED' } },
      include: { dailyAggregates: true },
      orderBy: { updatedAt: 'desc' },
      skip: offset,
      take: limit + 1,
    });

    const mapped = products.map((p) => {
      const views = p.dailyAggregates.reduce((sum, d) => sum + Number(d.productViewCount), 0);
      const clicks = p.dailyAggregates.reduce((sum, d) => sum + Number(d.contactClickCount), 0);
      return {
        productId: p.id,
        title: p.title,
        productStatus: p.productStatus,
        productViews: views,
        contactClicks: clicks,
      };
    });

    const paged = buildPageResult(mapped, limit, offset, `getProductAnalytics:${shopId}`);
    return jsonSuccess(paged.items, { requestId, page: paged.page });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/analytics/products');
  }
}
