import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireShopRole } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { ResumeShopRequestSchema } from '@/lib/validation/schemas';
import { makeEtag, parseIfMatchVersion } from '@/lib/crypto';
import { ApiException } from '@/lib/errors';
import { toShopManagementDto } from '@/domain/catalogue/projections';
import { enqueueOutboxEvent } from '@/domain/outbox/worker';
import { activeEligibilityWhere } from '@/domain/shop/lifecycle';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ shopId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId } = await context.params;
    assertUuid(shopId, 'shopId');
    const { auth, role } = await requireShopRole(req, shopId, ['OWNER', 'MANAGER']);
    await validateRequestBody(req, ResumeShopRequestSchema);

    const db = getDb();
    const shop = await db.shop.findUniqueOrThrow({
      where: { id: shopId },
      include: {
        contactMethods: { where: { isPublic: true, validationStatus: 'VALID' } },
        memberships: { where: { shopRole: 'OWNER', membershipStatus: 'ACTIVE' } },
      },
    });
    const ifMatch = parseIfMatchVersion(req.headers.get('if-match'));
    if (ifMatch !== null && ifMatch !== shop.rowVersion) {
      throw new ApiException({ status: 412, code: 'ETAG_MISMATCH', message: 'Stale shop version.' });
    }
    if (shop.shopStatus !== 'PAUSED') {
      throw new ApiException({ status: 409, code: 'CONFLICT', message: 'Shop is not paused.' });
    }
    if (shop.contactMethods.length === 0) {
      throw new ApiException({ status: 422, code: 'VALIDATION_FAILED', message: 'Valid public contact required to resume.' });
    }
    const ownerId = shop.memberships[0]?.accountId;
    const ownerElig = ownerId
      ? await db.eligibilityCase.findFirst({ where: { accountId: ownerId, ...activeEligibilityWhere() } })
      : null;
    if (!ownerElig) {
      throw new ApiException({ status: 403, code: 'ELIGIBILITY_REQUIRED', message: 'Owner eligibility required to resume shop.' });
    }

    const updated = await db.$transaction(async (tx) => {
      const next = await tx.shop.update({
        where: { id: shopId },
        data: { shopStatus: 'PUBLISHED', pausedAt: null, rowVersion: { increment: 1 } },
        include: {
          profile: true,
          slugHistory: true,
          secondaryCategories: true,
          contactMethods: true,
          publicLocation: true,
        },
      });
      await tx.shopLifecycleEvent.create({
        data: {
          shopId,
          fromStatus: 'PAUSED',
          toStatus: 'PUBLISHED',
          actorAccountId: auth.accountId,
          reasonCode: 'SHOP_RESUMED',
        },
      });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: role,
        actionKey: 'SHOP_RESUMED',
        targetType: 'SHOP',
        targetId: shopId,
      });
      await enqueueOutboxEvent(tx, {
        aggregateType: 'SHOP',
        aggregateId: shopId,
        eventType: 'ShopResumed',
        payloadMinimal: { shopId },
      });
      return next;
    });

    return jsonSuccess(toShopManagementDto(updated, role), {
      requestId,
      etag: makeEtag(updated.rowVersion),
    });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/resume');
  }
}
