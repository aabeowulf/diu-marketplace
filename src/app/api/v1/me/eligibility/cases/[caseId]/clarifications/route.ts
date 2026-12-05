import { Prisma } from '@prisma/client';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireAuth, appendAuditEvent } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { SubmitEligibilityClarificationRequestSchema } from '@/lib/validation/schemas';
import { checkIdempotency } from '@/lib/idempotency';
import { sha256Hex } from '@/lib/crypto';
import { ApiException } from '@/lib/errors';

/**
 * POST /api/v1/me/eligibility/cases/{caseId}/clarifications — submitEligibilityClarification
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ caseId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAuth(req);
    const { caseId } = await context.params;
    assertUuid(caseId, 'caseId');
    const body = await validateRequestBody(req, SubmitEligibilityClarificationRequestSchema);

    const idem = await checkIdempotency({
      req,
      operationKey: `submitEligibilityClarification:${caseId}`,
      accountId: auth.accountId,
      body,
      required: true,
    });

    const db = getDb();
    const kase = await db.eligibilityCase.findFirst({
      where: { id: caseId, accountId: auth.accountId },
    });
    if (!kase) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Eligibility case not found.' });
    }
    if (kase.caseStatus === 'WITHDRAWN' || kase.caseStatus === 'ELIGIBLE') {
      throw new ApiException({ status: 409, code: 'CONFLICT', message: 'Cannot submit clarifications on closed/approved case.' });
    }
    const otherOpenCase = await db.eligibilityCase.findFirst({
      where: {
        accountId: auth.accountId,
        id: { not: kase.id },
        caseStatus: { in: ['SUBMITTED', 'PENDING', 'EXCEPTION_REVIEW'] },
      },
    });
    if (otherOpenCase) {
      throw new ApiException({
        status: 409,
        code: 'CONFLICT',
        message: 'Another active eligibility case is already open for this account.',
      });
    }

    if (!idem.replayed) {
      await db.$transaction(async (tx) => {
        await tx.eligibilityClarification.create({
          data: {
            eligibilityCaseId: kase.id,
            authorAccountId: auth.accountId,
            messageText: body.message,
            evidenceRefTokens: (body.evidenceReferences ?? []) as Prisma.InputJsonValue,
          },
        });
        if (body.evidenceReferences?.length) {
          for (const refToken of body.evidenceReferences) {
            await tx.restrictedEvidenceReference.create({
              data: {
                eligibilityCaseId: kase.id,
                storageObjectRef: `restricted/token/${sha256Hex(refToken)}`,
                evidenceType: 'CLARIFICATION_TOKEN',
                contentHash: sha256Hex(refToken),
              },
            });
          }
        }
        await tx.eligibilityCase.update({
          where: { id: kase.id },
          data: { caseStatus: 'EXCEPTION_REVIEW' },
        });
        await appendAuditEvent(tx, {
          actorType: 'ACCOUNT',
          actorAccountId: auth.accountId,
          actionKey: 'ELIGIBILITY_CLARIFICATION_SUBMITTED',
          targetType: 'ELIGIBILITY_CASE',
          targetId: kase.id,
        });
        if (idem.commitRecord) {
          await idem.commitRecord(tx, {
            statusCode: 202,
            resourceType: 'ELIGIBILITY_CASE',
            resourceId: kase.id,
          });
        }
      });
    }

    const updated = await db.eligibilityCase.findUniqueOrThrow({
      where: { id: kase.id },
      include: {
        decisions: { orderBy: { decidedAt: 'desc' }, take: 1 },
        clarificationThread: { orderBy: { createdAt: 'asc' } },
        _count: { select: { evidenceReferences: true } },
      },
    });

    return jsonSuccess(
      {
        id: updated.id,
        caseStatus: updated.caseStatus,
        isCurrent: updated.isCurrent,
        verificationRoute: updated.verificationRoute,
        openedAt: updated.openedAt.toISOString(),
        validUntil: updated.validUntil ? updated.validUntil.toISOString() : null,
        closedAt: updated.closedAt ? updated.closedAt.toISOString() : null,
        latestDecision: updated.decisions[0]
          ? {
              decision: updated.decisions[0].decision,
              reasonCode: updated.decisions[0].decisionReasonCode,
              decidedAt: updated.decisions[0].decidedAt.toISOString(),
            }
          : null,
        clarifications: updated.clarificationThread.map((m) => ({
          id: m.id,
          messageText: m.messageText,
          createdAt: m.createdAt.toISOString(),
        })),
        evidenceCount: updated._count.evidenceReferences,
      },
      { requestId, status: 202 }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/me/eligibility/cases/{caseId}/clarifications');
  }
}
