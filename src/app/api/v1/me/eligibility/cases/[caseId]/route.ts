import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireAuth } from '@/lib/auth/session';
import { assertUuid } from '@/lib/validation/parse';
import { ApiException } from '@/lib/errors';

/**
 * GET /api/v1/me/eligibility/cases/{caseId} — getMyEligibilityCase
 * Strictly excludes EligibilityReviewNote & storageObjectRef.
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ caseId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAuth(req);
    const { caseId } = await context.params;
    assertUuid(caseId, 'caseId');

    const db = getDb();
    const kase = await db.eligibilityCase.findFirst({
      where: { id: caseId, accountId: auth.accountId },
      include: {
        decisions: { orderBy: { decidedAt: 'desc' }, take: 1 },
        clarificationThread: { orderBy: { createdAt: 'asc' } },
        _count: { select: { evidenceReferences: true } },
      },
    });
    if (!kase) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Eligibility case not found.' });
    }

    return jsonSuccess(
      {
        id: kase.id,
        caseStatus: kase.caseStatus,
        isCurrent: kase.isCurrent,
        verificationRoute: kase.verificationRoute,
        openedAt: kase.openedAt.toISOString(),
        validUntil: kase.validUntil ? kase.validUntil.toISOString() : null,
        closedAt: kase.closedAt ? kase.closedAt.toISOString() : null,
        latestDecision: kase.decisions[0]
          ? {
              decision: kase.decisions[0].decision,
              reasonCode: kase.decisions[0].decisionReasonCode,
              decidedAt: kase.decisions[0].decidedAt.toISOString(),
            }
          : null,
        clarifications: kase.clarificationThread.map((m) => ({
          id: m.id,
          messageText: m.messageText,
          createdAt: m.createdAt.toISOString(),
        })),
        evidenceCount: kase._count.evidenceReferences,
      },
      { requestId }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/me/eligibility/cases/{caseId}');
  }
}
