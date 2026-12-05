import { NextRequest } from 'next/server';
import { ensurePgliteMigrated, getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { checkRateLimitDistributed } from '@/lib/rate-limit';
import { buildPageResult, parsePaginationParams } from '@/lib/pagination';
import { toPublicCategoryDto } from '@/domain/catalogue/projections';

export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    await checkRateLimitDistributed(req, 'public');
    await ensurePgliteMigrated();
    const db = getDb();
    const { limit, offset } = parsePaginationParams(req, 'listShopCategories');

    const rows = await db.shopCategory.findMany({
      where: { categoryStatus: 'ACTIVE' },
      orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
      skip: offset,
      take: limit + 1,
    });
    const paged = buildPageResult(rows.map(toPublicCategoryDto), limit, offset, 'listShopCategories');
    return jsonSuccess(paged.items, { requestId, page: paged.page, cacheControl: 'public, max-age=120' });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/categories/shops');
  }
}
