import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireAdminCapability } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { DecideEligibilityCaseRequestSchema } from '@/lib/validation/schemas';
import { checkIdempotency } from '@/lib/idempotency';
import { getConfig } from '@/lib/env';
import { ApiException } from '@/lib/errors';
import { enqueueOutboxEvent } from '@/domain/outbox/worker';

/**
 * POST /api/v1/admin/eligibility/cases/{caseId}/decision — decideEligibilityCase (WF-01 & WF-07)
 * If an active Shop Owner is marked INELIGIBLE or EXPIRED, opens a 60-day OwnerEligibilityTransition.
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ caseId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAdminCapability(req, 'eligibility:decide');
    const { caseId } = await context.params;
    assertUuid(caseId, 'caseId');
    const body = await validateRequestBody(req, DecideEligibilityCaseRequestSchema);

    const idem = await checkIdempotency({
      req,
      operationKey: `decideEligibilityCase:${caseId}`,
      accountId: auth.accountId,
      body,
      required: true,
    });

    const db = getDb();
    if (idem.replayed && idem.existingResourceId) {
      const existing = await db.eligibilityDecision.findUnique({ where: { id: idem.existingResourceId } });
      if (existing) {
        return jsonSuccess(
          {
            id: existing.id,
            eligibilityCaseId: existing.eligibilityCaseId,
            decision: existing.decision,
            reasonCode: existing.decisionReasonCode,
            decidedAt: existing.decidedAt.toISOString(),
          },
          { requestId, status: 201 }
        );
      }
    }

    const kase = await db.eligibilityCase.findUnique({ where: { id: caseId } });
    if (!kase) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Eligibility case not found.' });
    }

    const cfg = getConfig();
    const now = new Date();
    const nextCaseStatus =
      body.decision === 'ELIGIBLE'
        ? 'ELIGIBLE'
        : body.decision === 'INELIGIBLE'
          ? 'INELIGIBLE'
          : body.decision === 'EXPIRED'
            ? 'EXPIRED'
            : 'EXCEPTION_REVIEW';

    const validUntil = body.validUntil
      ? new Date(body.validUntil)
      : body.decision === 'ELIGIBLE'
        ? new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000)
        : nextCaseStatus === 'EXCEPTION_REVIEW'
          ? kase.validUntil
          : null;

    const decision = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM account WHERE id = ${kase.accountId}::uuid FOR UPDATE`;
      const freshCase = await tx.eligibilityCase.findUnique({ where: { id: caseId } });
      if (!freshCase) {
        throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Eligibility case not found.' });
      }
      if (nextCaseStatus === 'ELIGIBLE' || nextCaseStatus === 'INELIGIBLE' || nextCaseStatus === 'EXPIRED') {
        await tx.eligibilityCase.updateMany({
          where: { accountId: freshCase.accountId, isCurrent: true, id: { not: caseId } },
          data: { isCurrent: false },
        });
      }

      await tx.eligibilityCase.update({
        where: { id: caseId },
        data: {
          caseStatus: nextCaseStatus,
          isCurrent: nextCaseStatus !== 'EXCEPTION_REVIEW' ? true : freshCase.isCurrent,
          validFrom: nextCaseStatus === 'ELIGIBLE' ? now : freshCase.validFrom,
          validUntil,
          closedAt: nextCaseStatus === 'EXCEPTION_REVIEW' ? null : now,
        },
      });

      const created = await tx.eligibilityDecision.create({
        data: {
          eligibilityCaseId: caseId,
          decision: body.decision,
          decisionReasonCode: body.reasonCode,
          decidedByAccountId: auth.accountId,
          effectiveUntil: validUntil,
        },
      });

      // WF-07: If owner lost eligibility, trigger 60-day grace transition without immediately shutting down shop
      if (nextCaseStatus === 'INELIGIBLE' || nextCaseStatus === 'EXPIRED') {
        const ownedMembership = await tx.shopMembership.findFirst({
          where: { accountId: kase.accountId, shopRole: 'OWNER', membershipStatus: 'ACTIVE' },
        });
        if (ownedMembership) {
          const openTrans = await tx.ownerEligibilityTransition.findFirst({
            where: { shopId: ownedMembership.shopId, transitionStatus: 'OPEN' },
          });
          if (!openTrans) {
            const deadline = new Date(now.getTime() + cfg.graduationGraceDays * 24 * 60 * 60 * 1000);
            await tx.ownerEligibilityTransition.create({
              data: {
                shopId: ownedMembership.shopId,
                ownerAccountId: kase.accountId,
                triggerType: 'INELIGIBILITY',
                triggerSource: 'ELIGIBILITY_REVIEWER_DECISION',
                graceDeadlineAt: deadline,
                transitionStatus: 'OPEN',
              },
            });
          }
        }
      }

      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: 'ELIGIBILITY_REVIEWER',
        actionKey: `ELIGIBILITY_DECISION_${body.decision}`,
        targetType: 'ELIGIBILITY_CASE',
        targetId: caseId,
        reasonCode: body.reasonCode,
      });

      await enqueueOutboxEvent(tx, {
        aggregateType: 'ELIGIBILITY_CASE',
        aggregateId: caseId,
        eventType: 'NotificationRequested',
        payloadMinimal: {
          recipientAccountId: kase.accountId,
          notificationType: 'ELIGIBILITY_NOTICE',
          templateKey: 'eligibility_decision_v1',
          relatedEntityType: 'ELIGIBILITY_CASE',
          relatedEntityId: caseId,
          safeTitle: `DIU Eligibility Update: ${nextCaseStatus}`,
          safeBody: `Your verification case status is now ${nextCaseStatus} (${body.reasonCode}).`,
          mandatory: true,
        },
      });

      if (idem.commitRecord) {
        await idem.commitRecord(tx, {
          statusCode: 201,
          resourceType: 'ELIGIBILITY_DECISION',
          resourceId: created.id,
        });
      }

      return created;
    });

    return jsonSuccess(
      {
        id: decision.id,
        eligibilityCaseId: decision.eligibilityCaseId,
        decision: decision.decision,
        reasonCode: decision.decisionReasonCode,
        validUntil: decision.effectiveUntil ? decision.effectiveUntil.toISOString() : null,
        decidedAt: decision.decidedAt.toISOString(),
      },
      { requestId, status: 201 }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/admin/eligibility/cases/{caseId}/decision');
  }
}
