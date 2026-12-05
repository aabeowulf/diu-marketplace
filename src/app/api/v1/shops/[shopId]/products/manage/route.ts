import { ProductStatus } from '@prisma/client';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireShopRole } from '@/lib/auth/session';
import { assertUuid, parseEnumParam } from '@/lib/validation/parse';
import { buildPageResult, parsePaginationParams } from '@/lib/pagination';
import { toProductManagementDto } from '@/domain/catalogue/projections';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ shopId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId } = await context.params;
    assertUuid(shopId, 'shopId');
    await requireShopRole(req, shopId, ['OWNER', 'MANAGER', 'EDITOR']);

    const status = parseEnumParam(
      req.nextUrl.searchParams.get('status'),
      ['DRAFT', 'PUBLISHED', 'ARCHIVED'] as const,
      'status'
    ) as ProductStatus | undefined;
    const db = getDb();
    const { limit, offset } = parsePaginationParams(req, `listManagedProducts:${shopId}`);

    const rows = await db.product.findMany({
      where: {
        shopId,
        ...(status ? { productStatus: status } : { productStatus: { not: 'ARCHIVED' } }),
      },
      include: {
        tagAssignments: { include: { productTag: true } },
        variants: true,
        media: { include: { mediaAsset: true } },
      },
      orderBy: { updatedAt: 'desc' },
      skip: offset,
      take: limit + 1,
    });

    const mapped = rows.map(toProductManagementDto);
    const paged = buildPageResult(mapped, limit, offset, `listManagedProducts:${shopId}`);
    return jsonSuccess(paged.items, { requestId, page: paged.page });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/products/manage');
  }
}
