import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireAdminCapability } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { DecideModerationAppealRequestSchema } from '@/lib/validation/schemas';
import { checkIdempotency } from '@/lib/idempotency';
import { ApiException } from '@/lib/errors';
import { applyModerationTargetAction } from '@/domain/shop/lifecycle';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ appealId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAdminCapability(req, 'moderation:act');
    const { appealId } = await context.params;
    assertUuid(appealId, 'appealId');
    const body = await validateRequestBody(req, DecideModerationAppealRequestSchema);

    const idem = await checkIdempotency({
      req,
      operationKey: `decideModerationAppeal:${appealId}`,
      accountId: auth.accountId,
      body,
      required: true,
    });

    const db = getDb();
    const appeal = await db.moderationAppeal.findUnique({
      where: { id: appealId },
      include: { moderationCase: { include: { actions: true } } },
    });
    if (!appeal) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Appeal not found.' });
    }
    if (idem.replayed) {
      return jsonSuccess(
        {
          id: appeal.id,
          appealStatus: appeal.appealStatus,
          decisionReason: appeal.decisionReason,
          decidedAt: appeal.decidedAt?.toISOString() ?? null,
        },
        { requestId }
      );
    }
    if (appeal.appealStatus !== 'SUBMITTED' && appeal.appealStatus !== 'IN_REVIEW') {
      throw new ApiException({ status: 409, code: 'TRANSITION_ALREADY_COMPLETED', message: 'Appeal already decided.' });
    }

    const updated = await db.$transaction(async (tx) => {
      const claim = await tx.moderationAppeal.updateMany({
        where: { id: appealId, appealStatus: { in: ['SUBMITTED', 'IN_REVIEW'] } },
        data: {
          appealStatus: body.outcome,
          reviewedByAccountId: auth.accountId,
          decisionReason: body.reason,
          decidedAt: new Date(),
        },
      });
      if (claim.count === 0) {
        throw new ApiException({ status: 409, code: 'TRANSITION_ALREADY_COMPLETED', message: 'Appeal already decided.' });
      }
      const next = await tx.moderationAppeal.findUniqueOrThrow({ where: { id: appealId } });
      await tx.moderationCase.update({
        where: { id: appeal.moderationCaseId },
        data: { caseStatus: 'CLOSED', closedAt: new Date() },
      });
      if (body.outcome === 'OVERTURNED') {
        await applyModerationTargetAction(tx, appeal.moderationCase, 'RESTORE');
      }
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: 'MODERATOR',
        actionKey: `MODERATION_APPEAL_${body.outcome}`,
        targetType: 'MODERATION_APPEAL',
        targetId: appealId,
      });
      if (idem.commitRecord) {
        await idem.commitRecord(tx, {
          statusCode: 200,
          resourceType: 'MODERATION_APPEAL',
          resourceId: appealId,
        });
      }
      return next;
    });

    return jsonSuccess(
      {
        id: updated.id,
        caseId: updated.moderationCaseId,
        appealStatus: updated.appealStatus,
        decisionReason: updated.decisionReason,
        decidedAt: updated.decidedAt ? updated.decidedAt.toISOString() : null,
      },
      { requestId }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/admin/moderation/appeals/{appealId}/decision');
  }
}
