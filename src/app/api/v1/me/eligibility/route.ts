import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireAuth } from '@/lib/auth/session';

/**
 * GET /api/v1/me/eligibility — getMyEligibility
 * Applicant self-service summary only; never returns reviewer notes or restricted evidence refs.
 */
export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAuth(req);
    const db = getDb();
    const currentCase = await db.eligibilityCase.findFirst({
      where: { accountId: auth.accountId, isCurrent: true },
      orderBy: { openedAt: 'desc' },
    });

    const status = currentCase?.caseStatus ?? 'NOT_STARTED';
    let nextAction = 'Open a DIU student eligibility verification case to unlock shop ownership.';
    if (status === 'ELIGIBLE' && auth.isEligible) {
      nextAction = 'Verified DIU student eligibility is active.';
    } else if (status === 'PENDING' || status === 'SUBMITTED' || status === 'EXCEPTION_REVIEW') {
      nextAction = 'Your case is pending Eligibility Reviewer verification.';
    } else if (status === 'INELIGIBLE' || status === 'EXPIRED') {
      nextAction = 'Submit a new verification case or clarification.';
    }

    return jsonSuccess(
      {
        currentStatus: status,
        isEligible: auth.isEligible,
        currentCaseId: currentCase?.id ?? null,
        verificationRoute: currentCase?.verificationRoute ?? null,
        validUntil: currentCase?.validUntil ? currentCase.validUntil.toISOString() : null,
        nextAction,
      },
      { requestId }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/me/eligibility');
  }
}
