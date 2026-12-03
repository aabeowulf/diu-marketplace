import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireShopRole } from '@/lib/auth/session';
import { assertUuid } from '@/lib/validation/parse';
import { buildPageResult, parsePaginationParams } from '@/lib/pagination';
import { toShopMemberDto } from '@/domain/catalogue/projections';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ shopId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId } = await context.params;
    assertUuid(shopId, 'shopId');
    await requireShopRole(req, shopId, ['OWNER', 'MANAGER']);

    const db = getDb();
    const { limit, offset } = parsePaginationParams(req, `listShopMembers:${shopId}`);
    const rows = await db.shopMembership.findMany({
      where: { shopId, membershipStatus: 'ACTIVE' },
      include: { account: { select: { displayName: true } } },
      orderBy: [{ shopRole: 'asc' }, { joinedAt: 'asc' }],
      skip: offset,
      take: limit + 1,
    });

    const paged = buildPageResult(rows.map(toShopMemberDto), limit, offset, `listShopMembers:${shopId}`);
    return jsonSuccess(paged.items, { requestId, page: paged.page });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/members');
  }
}
