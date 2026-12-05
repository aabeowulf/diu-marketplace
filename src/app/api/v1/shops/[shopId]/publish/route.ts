import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireShopRole } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { PublishShopRequestSchema } from '@/lib/validation/schemas';
import { makeEtag, parseIfMatchVersion } from '@/lib/crypto';
import { ApiException } from '@/lib/errors';
import { toShopManagementDto } from '@/domain/catalogue/projections';
import { enqueueOutboxEvent } from '@/domain/outbox/worker';
import { activeEligibilityWhere } from '@/domain/shop/lifecycle';

/**
 * POST /api/v1/shops/{shopId}/publish — publishShop (WF-02, DATA-010)
 * Requires: Owner/Manager, valid public contact, primary category, eligible owner, not suspended/deleted.
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ shopId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId } = await context.params;
    assertUuid(shopId, 'shopId');
    const { auth, role } = await requireShopRole(req, shopId, ['OWNER', 'MANAGER']);
    await validateRequestBody(req, PublishShopRequestSchema);

    const db = getDb();
    const shop = await db.shop.findUniqueOrThrow({
      where: { id: shopId },
      include: {
        profile: true,
        contactMethods: { where: { isPublic: true, validationStatus: 'VALID' } },
        memberships: { where: { shopRole: 'OWNER', membershipStatus: 'ACTIVE' } },
      },
    });

    const ifMatch = parseIfMatchVersion(req.headers.get('if-match'));
    if (ifMatch !== null && ifMatch !== shop.rowVersion) {
      throw new ApiException({ status: 412, code: 'ETAG_MISMATCH', message: 'Stale shop version.' });
    }

    if (shop.shopStatus === 'SUSPENDED' || shop.shopStatus === 'DELETION_PENDING' || shop.shopStatus === 'PERMANENTLY_DELETED') {
      throw new ApiException({
        status: 409,
        code: 'SHOP_NOT_ACTIVE',
        message: `Cannot publish shop from state ${shop.shopStatus}.`,
      });
    }
    if (!shop.primaryCategoryId || !shop.profile?.displayName) {
      throw new ApiException({
        status: 422,
        code: 'VALIDATION_FAILED',
        message: 'Shop profile name and primary category are required before publication.',
      });
    }
    if (shop.contactMethods.length === 0) {
      throw new ApiException({
        status: 422,
        code: 'VALIDATION_FAILED',
        message: 'At least one valid public contact method is required before publishing.',
      });
    }
    const ownerId = shop.memberships[0]?.accountId;
    const ownerElig = ownerId
      ? await db.eligibilityCase.findFirst({
          where: { accountId: ownerId, ...activeEligibilityWhere() },
        })
      : null;
    if (!ownerElig) {
      throw new ApiException({
        status: 403,
        code: 'ELIGIBILITY_REQUIRED',
        message: 'Shop Owner must hold current DIU eligibility to publish.',
      });
    }

    const updated = await db.$transaction(async (tx) => {
      const next = await tx.shop.update({
        where: { id: shopId },
        data: {
          shopStatus: 'PUBLISHED',
          publishedAt: shop.publishedAt ?? new Date(),
          pausedAt: null,
          rowVersion: { increment: 1 },
        },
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
          fromStatus: shop.shopStatus,
          toStatus: 'PUBLISHED',
          actorAccountId: auth.accountId,
          reasonCode: 'OWNER_OR_MANAGER_PUBLISHED',
        },
      });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: role,
        actionKey: 'SHOP_PUBLISHED',
        targetType: 'SHOP',
        targetId: shopId,
      });
      await enqueueOutboxEvent(tx, {
        aggregateType: 'SHOP',
        aggregateId: shopId,
        eventType: 'ShopPublished',
        payloadMinimal: { shopId },
      });
      return next;
    });

    return jsonSuccess(toShopManagementDto(updated, role), {
      requestId,
      etag: makeEtag(updated.rowVersion),
    });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/publish');
  }
}
