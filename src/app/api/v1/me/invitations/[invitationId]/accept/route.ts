import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireEligible } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { AcceptShopInvitationRequestSchema } from '@/lib/validation/schemas';
import { getConfig } from '@/lib/env';
import { ApiException } from '@/lib/errors';
import { toShopMemberDto } from '@/domain/catalogue/projections';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ invitationId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireEligible(req);
    const { invitationId } = await context.params;
    assertUuid(invitationId, 'invitationId');
    await validateRequestBody(req, AcceptShopInvitationRequestSchema);

    const db = getDb();
    const cfg = getConfig();

    const membership = await db.$transaction(async (tx) => {
      const inv = await tx.shopInvitation.findFirst({
        where: { id: invitationId, invitedAccountId: auth.accountId },
      });
      if (!inv) {
        throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Invitation not found.' });
      }
      await tx.$queryRaw`SELECT id FROM shop WHERE id = ${inv.shopId}::uuid FOR UPDATE`;
      if (inv.invitationStatus !== 'PENDING') {
        throw new ApiException({ status: 409, code: 'TRANSITION_ALREADY_COMPLETED', message: 'Invitation is no longer pending.' });
      }
      if (inv.expiresAt <= new Date()) {
        await tx.shopInvitation.update({ where: { id: inv.id }, data: { invitationStatus: 'EXPIRED' } });
        throw new ApiException({ status: 410, code: 'GONE', message: 'Invitation has expired.' });
      }

      const activeCount = await tx.shopMembership.count({
        where: { shopId: inv.shopId, membershipStatus: 'ACTIVE' },
      });
      if (activeCount >= cfg.shopTeamMaxMembers) {
        throw new ApiException({ status: 409, code: 'TEAM_CAP_REACHED', message: 'Shop team cap reached.' });
      }

      const existing = await tx.shopMembership.findFirst({
        where: { shopId: inv.shopId, accountId: auth.accountId, membershipStatus: 'ACTIVE' },
      });
      if (existing) {
        throw new ApiException({ status: 409, code: 'CONFLICT', message: 'Already an active member of this shop.' });
      }

      await tx.shopInvitation.update({
        where: { id: inv.id },
        data: { invitationStatus: 'ACCEPTED', respondedAt: new Date() },
      });

      const created = await tx.shopMembership.create({
        data: {
          shopId: inv.shopId,
          accountId: auth.accountId,
          shopRole: inv.invitedRole,
          membershipStatus: 'ACTIVE',
          createdByAccountId: inv.invitedByAccountId,
        },
        include: { account: { select: { displayName: true } } },
      });

      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: inv.invitedRole,
        actionKey: 'SHOP_INVITATION_ACCEPTED',
        targetType: 'SHOP_MEMBERSHIP',
        targetId: created.id,
      });

      return created;
    });

    return jsonSuccess(toShopMemberDto(membership), { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/me/invitations/{invitationId}/accept');
  }
}
