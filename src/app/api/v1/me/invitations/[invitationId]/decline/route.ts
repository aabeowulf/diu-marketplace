import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireAuth } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { DeclineShopInvitationRequestSchema } from '@/lib/validation/schemas';
import { ApiException } from '@/lib/errors';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ invitationId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAuth(req);
    const { invitationId } = await context.params;
    assertUuid(invitationId, 'invitationId');
    const body = await validateRequestBody(req, DeclineShopInvitationRequestSchema);

    const db = getDb();
    const inv = await db.shopInvitation.findFirst({
      where: { id: invitationId, invitedAccountId: auth.accountId },
    });
    if (!inv) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Invitation not found.' });
    }
    if (inv.invitationStatus !== 'PENDING') {
      throw new ApiException({ status: 409, code: 'TRANSITION_ALREADY_COMPLETED', message: 'Invitation is no longer pending.' });
    }

    await db.$transaction(async (tx) => {
      await tx.shopInvitation.update({
        where: { id: inv.id },
        data: { invitationStatus: 'REJECTED', respondedAt: new Date() },
      });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actionKey: 'SHOP_INVITATION_DECLINED',
        targetType: 'SHOP_INVITATION',
        targetId: inv.id,
        reasonCode: body.reason ? 'INVITEE_DECLINED' : null,
      });
    });

    return jsonSuccess({ accepted: true, status: 'INVITATION_DECLINED' }, { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/me/invitations/{invitationId}/decline');
  }
}
