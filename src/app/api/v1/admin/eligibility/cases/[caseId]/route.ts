import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireAdminCapability } from '@/lib/auth/session';
import { assertUuid } from '@/lib/validation/parse';
import { ApiException } from '@/lib/errors';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ caseId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    await requireAdminCapability(req, 'eligibility:read');
    const { caseId } = await context.params;
    assertUuid(caseId, 'caseId');

    const db = getDb();
    const kase = await db.eligibilityCase.findUnique({
      where: { id: caseId },
      include: {
        account: { include: { emails: true } },
        checks: { orderBy: { createdAt: 'desc' } },
        decisions: { orderBy: { decidedAt: 'desc' } },
        reviewNotes: { orderBy: { createdAt: 'desc' } },
        clarificationThread: { orderBy: { createdAt: 'asc' } },
        evidenceReferences: true,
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
        account: {
          id: kase.account.id,
          displayName: kase.account.displayName,
          emails: kase.account.emails.map((e) => ({
            id: e.id,
            email: e.emailOriginal,
            verificationStatus: e.verificationStatus,
            isPrimary: e.isPrimary,
            verifiedAt: e.verifiedAt ? e.verifiedAt.toISOString() : null,
          })),
        },
        checks: kase.checks.map((ck) => ({
          id: ck.id,
          checkMethod: ck.checkMethod,
          checkResult: ck.checkResult,
          sourceCheckedAt: ck.sourceCheckedAt.toISOString(),
          sourceResultCode: ck.sourceResultCode,
        })),
        decisions: kase.decisions.map((d) => ({
          id: d.id,
          decision: d.decision,
          reasonCode: d.decisionReasonCode,
          decidedAt: d.decidedAt.toISOString(),
        })),
        reviewNotes: kase.reviewNotes.map((n) => ({
          id: n.id,
          noteText: n.noteText,
          authorAccountId: n.authorAccountId,
          createdAt: n.createdAt.toISOString(),
        })),
        clarifications: kase.clarificationThread.map((m) => ({
          id: m.id,
          messageText: m.messageText,
          createdAt: m.createdAt.toISOString(),
        })),
        // Privileged metadata only; never exposes raw storageObjectRef
        evidenceMetadata: kase.evidenceReferences.map((ev) => ({
          id: ev.id,
          evidenceType: ev.evidenceType,
          contentHash: ev.contentHash,
          receivedAt: ev.receivedAt.toISOString(),
          reviewedAt: ev.reviewedAt ? ev.reviewedAt.toISOString() : null,
        })),
      },
      { requestId }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/admin/eligibility/cases/{caseId}');
  }
}
