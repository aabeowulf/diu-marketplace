import { ShopRole, ShopStatus } from '@prisma/client';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireAuth } from '@/lib/auth/session';
import { buildPageResult, parsePaginationParams } from '@/lib/pagination';
import { toShopManagementDto } from '@/domain/catalogue/projections';

/**
 * GET /api/v1/me/shops — listMyShops
 */
export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAuth(req);
    const db = getDb();
    const roleFilter = req.nextUrl.searchParams.get('role') as ShopRole | null;
    const statusFilter = req.nextUrl.searchParams.get('status') as ShopStatus | null;
    const { limit, offset } = parsePaginationParams(req, `listMyShops:${auth.accountId}`);

    const memberships = await db.shopMembership.findMany({
      where: {
        accountId: auth.accountId,
        membershipStatus: 'ACTIVE',
        ...(roleFilter ? { shopRole: roleFilter } : {}),
        ...(statusFilter ? { shop: { shopStatus: statusFilter } } : {}),
      },
      include: {
        shop: {
          include: {
            profile: true,
            slugHistory: true,
            secondaryCategories: true,
            contactMethods: true,
            publicLocation: true,
          },
        },
      },
      orderBy: { joinedAt: 'desc' },
      skip: offset,
      take: limit + 1,
    });

    const mapped = memberships.map((m) => toShopManagementDto(m.shop, m.shopRole));
    const paged = buildPageResult(mapped, limit, offset, `listMyShops:${auth.accountId}`);

    return jsonSuccess(paged.items, { requestId, page: paged.page });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/me/shops');
  }
}
