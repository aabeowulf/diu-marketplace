import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireShopRole } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { SetShopPublicLocationRequestSchema } from '@/lib/validation/schemas';
import { ApiException } from '@/lib/errors';

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ shopId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId } = await context.params;
    assertUuid(shopId, 'shopId');
    const { auth, role } = await requireShopRole(req, shopId, ['OWNER', 'MANAGER']);
    const body = await validateRequestBody(req, SetShopPublicLocationRequestSchema);

    const combinedLabel = body.area ? `${body.label} (${body.area})` : body.label;
    const db = getDb();
    const saved = await db.$transaction(async (tx) => {
      const row = await tx.shopPublicLocation.upsert({
        where: { shopId },
        create: {
          shopId,
          locationKind: body.locationType,
          publicLabel: combinedLabel.slice(0, 160),
          isVisible: true,
        },
        update: {
          locationKind: body.locationType,
          publicLabel: combinedLabel.slice(0, 160),
          isVisible: true,
        },
      });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: role,
        actionKey: 'SHOP_PUBLIC_LOCATION_SET',
        targetType: 'SHOP',
        targetId: shopId,
      });
      return row;
    });

    return jsonSuccess(
      { locationType: saved.locationKind, label: saved.publicLabel, isVisible: saved.isVisible },
      { requestId }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/public-location');
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ shopId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId } = await context.params;
    assertUuid(shopId, 'shopId');
    const { auth, role } = await requireShopRole(req, shopId, ['OWNER', 'MANAGER']);

    const db = getDb();
    const existing = await db.shopPublicLocation.findUnique({ where: { shopId } });
    if (!existing) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Public location not set.' });
    }

    await db.$transaction(async (tx) => {
      await tx.shopPublicLocation.delete({ where: { shopId } });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: role,
        actionKey: 'SHOP_PUBLIC_LOCATION_REMOVED',
        targetType: 'SHOP',
        targetId: shopId,
      });
    });

    return jsonSuccess({ accepted: true, status: 'LOCATION_REMOVED' }, { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/public-location');
  }
}
