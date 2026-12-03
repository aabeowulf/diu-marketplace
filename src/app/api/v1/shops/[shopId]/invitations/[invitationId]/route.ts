import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireShopRole } from '@/lib/auth/session';
import { assertUuid } from '@/lib/validation/parse';
import { ApiException } from '@/lib/errors';

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ shopId: string; invitationId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId, invitationId } = await context.params;
    assertUuid(shopId, 'shopId');
    assertUuid(invitationId, 'invitationId');
    const { auth, role } = await requireShopRole(req, shopId, ['OWNER']);

    const db = getDb();
    const inv = await db.shopInvitation.findFirst({ where: { id: invitationId, shopId } });
    if (!inv) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Invitation not found.' });
    }
    if (inv.invitationStatus !== 'PENDING') {
      throw new ApiException({ status: 409, code: 'TRANSITION_ALREADY_COMPLETED', message: 'Invitation is no longer pending.' });
    }

    await db.$transaction(async (tx) => {
      await tx.shopInvitation.update({
        where: { id: invitationId },
        data: { invitationStatus: 'REVOKED', respondedAt: new Date() },
      });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: role,
        actionKey: 'SHOP_INVITATION_REVOKED',
        targetType: 'SHOP_INVITATION',
        targetId: invitationId,
      });
    });

    return jsonSuccess({ accepted: true, status: 'INVITATION_REVOKED' }, { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/invitations/{invitationId}');
  }
}
