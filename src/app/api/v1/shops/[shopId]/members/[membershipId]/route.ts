import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireShopRole } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { ChangeMemberRoleRequestSchema } from '@/lib/validation/schemas';
import { ApiException } from '@/lib/errors';
import { toShopMemberDto } from '@/domain/catalogue/projections';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ shopId: string; membershipId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId, membershipId } = await context.params;
    assertUuid(shopId, 'shopId');
    assertUuid(membershipId, 'membershipId');
    const { auth, role } = await requireShopRole(req, shopId, ['OWNER']);
    const body = await validateRequestBody(req, ChangeMemberRoleRequestSchema);

    const db = getDb();
    const target = await db.shopMembership.findFirst({
      where: { id: membershipId, shopId, membershipStatus: 'ACTIVE' },
    });
    if (!target) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Membership not found.' });
    }
    if (target.shopRole === 'OWNER') {
      throw new ApiException({
        status: 409,
        code: 'CONFLICT',
        message: 'Cannot demote or replace Owner through role update; use ownership transfer.',
      });
    }

    const updated = await db.$transaction(async (tx) => {
      const m = await tx.shopMembership.update({
        where: { id: membershipId },
        data: { shopRole: body.role },
        include: { account: { select: { displayName: true } } },
      });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: role,
        actionKey: 'SHOP_MEMBER_ROLE_CHANGED',
        targetType: 'SHOP_MEMBERSHIP',
        targetId: membershipId,
        redactedMetadata: { newRole: body.role },
      });
      return m;
    });

    return jsonSuccess(toShopMemberDto(updated), { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/members/{membershipId}');
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ shopId: string; membershipId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId, membershipId } = await context.params;
    assertUuid(shopId, 'shopId');
    assertUuid(membershipId, 'membershipId');
    const { auth, role } = await requireShopRole(req, shopId, ['OWNER']);

    const db = getDb();
    const target = await db.shopMembership.findFirst({
      where: { id: membershipId, shopId, membershipStatus: 'ACTIVE' },
    });
    if (!target) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Membership not found.' });
    }
    if (target.shopRole === 'OWNER') {
      throw new ApiException({ status: 409, code: 'CONFLICT', message: 'Cannot remove active Shop Owner.' });
    }

    await db.$transaction(async (tx) => {
      await tx.shopMembership.update({
        where: { id: membershipId },
        data: { membershipStatus: 'REMOVED', endedAt: new Date() },
      });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: role,
        actionKey: 'SHOP_MEMBER_REMOVED',
        targetType: 'SHOP_MEMBERSHIP',
        targetId: membershipId,
      });
    });

    return jsonSuccess({ accepted: true, status: 'MEMBER_REMOVED' }, { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/members/{membershipId}');
  }
}
