import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireAdminCapability } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { ApplyModerationActionRequestSchema } from '@/lib/validation/schemas';
import { checkIdempotency } from '@/lib/idempotency';
import { ApiException } from '@/lib/errors';
import { applyModerationTargetAction } from '@/domain/shop/lifecycle';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ caseId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAdminCapability(req, 'moderation:act');
    const { caseId } = await context.params;
    assertUuid(caseId, 'caseId');
    const body = await validateRequestBody(req, ApplyModerationActionRequestSchema);

    const idem = await checkIdempotency({
      req,
      operationKey: `applyModerationAction:${caseId}`,
      accountId: auth.accountId,
      body,
      required: true,
    });

    const db = getDb();
    if (idem.replayed && idem.existingResourceId) {
      const existing = await db.moderationAction.findUnique({ where: { id: idem.existingResourceId } });
      if (existing) {
        return jsonSuccess(
          {
            id: existing.id,
            caseId: existing.moderationCaseId,
            actionType: existing.actionType,
            reasonCode: existing.reasonCode,
            effectiveAt: existing.effectiveAt.toISOString(),
          },
          { requestId, status: 201 }
        );
      }
    }

    const modCase = await db.moderationCase.findUnique({ where: { id: caseId } });
    if (!modCase) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Moderation case not found.' });
    }

    const action = await db.$transaction(async (tx) => {
      const currentCase = await tx.moderationCase.findUnique({ where: { id: caseId } });
      if (!currentCase) {
        throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Moderation case not found.' });
      }
      if (currentCase.caseStatus === 'CLOSED' || currentCase.caseStatus === 'DISMISSED') {
        throw new ApiException({ status: 409, code: 'TRANSITION_ALREADY_COMPLETED', message: 'Moderation case is already closed.' });
      }

      await applyModerationTargetAction(tx, currentCase, body.actionType, body.targetVersion);

      const created = await tx.moderationAction.create({
        data: {
          moderationCaseId: caseId,
          adminAccountId: auth.accountId,
          actionType: body.actionType,
          reasonCode: body.reasonCode,
          actionNote: body.explanation,
        },
      });
      await tx.moderationCase.update({
        where: { id: caseId },
        data: {
          assignedAdminAccountId: auth.accountId,
          caseStatus: body.actionType === 'ESCALATE' ? 'ESCALATED' : 'ACTIONED',
        },
      });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: 'MODERATOR',
        actionKey: `MODERATION_ACTION_${body.actionType}`,
        targetType: 'MODERATION_CASE',
        targetId: caseId,
        reasonCode: body.reasonCode,
      });
      if (idem.commitRecord) {
        await idem.commitRecord(tx, {
          statusCode: 201,
          resourceType: 'MODERATION_ACTION',
          resourceId: created.id,
        });
      }
      return created;
    });

    return jsonSuccess(
      {
        id: action.id,
        caseId: action.moderationCaseId,
        actionType: action.actionType,
        reasonCode: action.reasonCode,
        effectiveAt: action.effectiveAt.toISOString(),
      },
      { requestId, status: 201 }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/admin/moderation/cases/{caseId}/actions');
  }
}
