import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireShopRole } from '@/lib/auth/session';
import { assertUuid } from '@/lib/validation/parse';
import { toShopManagementDto } from '@/domain/catalogue/projections';
import { makeEtag } from '@/lib/crypto';

/**
 * GET /api/v1/shops/{shopId}/manage — getManagedShop
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ shopId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId } = await context.params;
    assertUuid(shopId, 'shopId');
    const { role } = await requireShopRole(req, shopId, ['OWNER', 'MANAGER', 'EDITOR']);

    const db = getDb();
    const shop = await db.shop.findUniqueOrThrow({
      where: { id: shopId },
      include: {
        profile: true,
        slugHistory: true,
        secondaryCategories: true,
        contactMethods: true,
        publicLocation: true,
      },
    });

    return jsonSuccess(toShopManagementDto(shop, role), {
      requestId,
      etag: makeEtag(shop.rowVersion),
    });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/manage');
  }
}
