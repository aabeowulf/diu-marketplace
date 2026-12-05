import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireAdminCapability } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { CloseModerationCaseRequestSchema } from '@/lib/validation/schemas';
import { ApiException } from '@/lib/errors';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ caseId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAdminCapability(req, 'moderation:act');
    const { caseId } = await context.params;
    assertUuid(caseId, 'caseId');
    const body = await validateRequestBody(req, CloseModerationCaseRequestSchema);

    const db = getDb();
    const kase = await db.moderationCase.findUnique({ where: { id: caseId } });
    if (!kase) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Moderation case not found.' });
    }

    const updated = await db.$transaction(async (tx) => {
      const next = await tx.moderationCase.update({
        where: { id: caseId },
        data: {
          caseStatus: body.outcome,
          closedAt: body.outcome === 'ESCALATED' ? null : new Date(),
        },
      });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: 'MODERATOR',
        actionKey: 'MODERATION_CASE_CLOSED',
        targetType: 'MODERATION_CASE',
        targetId: caseId,
        reasonCode: body.reason.slice(0, 80),
      });
      return next;
    });

    return jsonSuccess(
      {
        id: updated.id,
        caseStatus: updated.caseStatus,
        closedAt: updated.closedAt ? updated.closedAt.toISOString() : null,
      },
      { requestId }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/admin/moderation/cases/{caseId}/close');
  }
}
