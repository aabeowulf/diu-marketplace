import { NextRequest } from 'next/server';
import { ensurePgliteMigrated, getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { checkRateLimitDistributed } from '@/lib/rate-limit';
import { buildPageResult, parsePaginationParams } from '@/lib/pagination';
import { assertUuid } from '@/lib/validation/parse';

export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    await checkRateLimitDistributed(req, 'public');
    await ensurePgliteMigrated();
    const db = getDb();
    const parentId = req.nextUrl.searchParams.get('parentId');
    if (parentId) assertUuid(parentId, 'parentId');

    const { limit, offset } = parsePaginationParams(req, 'listProductCategories');
    const rows = await db.productCategory.findMany({
      where: {
        categoryStatus: 'ACTIVE',
        ...(parentId ? { parentCategoryId: parentId } : {}),
      },
      include: {
        attributeDefinitions: { where: { isActive: true } },
      },
      orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
      skip: offset,
      take: limit + 1,
    });

    const mapped = rows.map((c) => ({
      id: c.id,
      parentCategoryId: c.parentCategoryId,
      categoryKey: c.categoryKey,
      nameEn: c.nameEn,
      nameBn: c.nameBn,
      sortOrder: c.sortOrder,
      attributes: c.attributeDefinitions.map((a) => ({
        id: a.id,
        attributeKey: a.attributeKey,
        labelEn: a.labelEn,
        labelBn: a.labelBn,
        valueType: a.valueType,
        isRequired: a.isRequired,
      })),
    }));

    const paged = buildPageResult(mapped, limit, offset, 'listProductCategories');
    return jsonSuccess(paged.items, { requestId, page: paged.page, cacheControl: 'public, max-age=120' });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/categories/products');
  }
}
