import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireAuth, appendAuditEvent } from '@/lib/auth/session';
import { buildPageResult, parsePaginationParams } from '@/lib/pagination';
import { checkIdempotency } from '@/lib/idempotency';
import { validateRequestBody } from '@/lib/validation/parse';
import { OpenEligibilityCaseRequestSchema } from '@/lib/validation/schemas';
import { sha256Hex } from '@/lib/crypto';
import { ApiException } from '@/lib/errors';

/**
 * GET /api/v1/me/eligibility/cases — listMyEligibilityCases
 * POST /api/v1/me/eligibility/cases — openEligibilityCase
 */
export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAuth(req);
    const db = getDb();
    const { limit, offset } = parsePaginationParams(req, `listMyEligibilityCases:${auth.accountId}`);

    const cases = await db.eligibilityCase.findMany({
      where: { accountId: auth.accountId },
      include: {
        decisions: { orderBy: { decidedAt: 'desc' }, take: 1 },
        clarificationThread: { orderBy: { createdAt: 'asc' } },
        _count: { select: { evidenceReferences: true } },
      },
      orderBy: { openedAt: 'desc' },
      skip: offset,
      take: limit + 1,
    });

    const mapped = cases.map((c) => ({
      id: c.id,
      caseStatus: c.caseStatus,
      isCurrent: c.isCurrent,
      verificationRoute: c.verificationRoute,
      openedAt: c.openedAt.toISOString(),
      validUntil: c.validUntil ? c.validUntil.toISOString() : null,
      closedAt: c.closedAt ? c.closedAt.toISOString() : null,
      latestDecision: c.decisions[0]
        ? {
            decision: c.decisions[0].decision,
            reasonCode: c.decisions[0].decisionReasonCode,
            decidedAt: c.decisions[0].decidedAt.toISOString(),
          }
        : null,
      clarifications: c.clarificationThread.map((m) => ({
        id: m.id,
        messageText: m.messageText,
        createdAt: m.createdAt.toISOString(),
      })),
      evidenceCount: c._count.evidenceReferences,
    }));

    const paged = buildPageResult(mapped, limit, offset, `listMyEligibilityCases:${auth.accountId}`);
    return jsonSuccess(paged.items, { requestId, page: paged.page });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/me/eligibility/cases');
  }
}

export async function POST(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAuth(req);
    const body = await validateRequestBody(req, OpenEligibilityCaseRequestSchema);
    const idem = await checkIdempotency({
      req,
      operationKey: 'openEligibilityCase',
      accountId: auth.accountId,
      body,
      required: true,
    });

    const db = getDb();
    if (idem.replayed && idem.existingResourceId) {
      const existing = await db.eligibilityCase.findUnique({
        where: { id: idem.existingResourceId },
        include: {
          decisions: { orderBy: { decidedAt: 'desc' }, take: 1 },
          clarificationThread: true,
          _count: { select: { evidenceReferences: true } },
        },
      });
      if (existing) {
        return jsonSuccess(
          {
            id: existing.id,
            caseStatus: existing.caseStatus,
            isCurrent: existing.isCurrent,
            verificationRoute: existing.verificationRoute,
            openedAt: existing.openedAt.toISOString(),
            validUntil: existing.validUntil ? existing.validUntil.toISOString() : null,
            closedAt: existing.closedAt ? existing.closedAt.toISOString() : null,
            latestDecision: null,
            clarifications: [],
            evidenceCount: existing._count.evidenceReferences,
          },
          { requestId, status: 201 }
        );
      }
    }

    // DATA-003: At most one open non-current re-verification case, or reuse open current case
    const existingOpen = await db.eligibilityCase.findFirst({
      where: {
        accountId: auth.accountId,
        caseStatus: { in: ['SUBMITTED', 'PENDING', 'EXCEPTION_REVIEW'] },
      },
    });
    if (existingOpen) {
      throw new ApiException({
        status: 409,
        code: 'CONFLICT',
        message: 'An active eligibility verification case is already open.',
      });
    }

    const hasCurrent = await db.eligibilityCase.findFirst({
      where: { accountId: auth.accountId, isCurrent: true },
    });

    const created = await db.$transaction(async (tx) => {
      const kase = await tx.eligibilityCase.create({
        data: {
          accountId: auth.accountId,
          caseStatus: body.caseType === 'MANUAL_EXCEPTION' ? 'EXCEPTION_REVIEW' : 'PENDING',
          isCurrent: !hasCurrent,
          verificationRoute: body.caseType,
        },
      });

      if (body.evidenceReferences?.length) {
        for (const refToken of body.evidenceReferences) {
          await tx.restrictedEvidenceReference.create({
            data: {
              eligibilityCaseId: kase.id,
              storageObjectRef: `restricted/token/${sha256Hex(refToken)}`,
              evidenceType: 'APPLICANT_SUBMITTED_TOKEN',
              contentHash: sha256Hex(refToken),
            },
          });
        }
      }

      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actionKey: 'ELIGIBILITY_CASE_OPENED',
        targetType: 'ELIGIBILITY_CASE',
        targetId: kase.id,
      });

      if (idem.commitRecord) {
        await idem.commitRecord(tx, {
          statusCode: 201,
          resourceType: 'ELIGIBILITY_CASE',
          resourceId: kase.id,
        });
      }

      return tx.eligibilityCase.findUniqueOrThrow({
        where: { id: kase.id },
        include: { _count: { select: { evidenceReferences: true } } },
      });
    });

    return jsonSuccess(
      {
        id: created.id,
        caseStatus: created.caseStatus,
        isCurrent: created.isCurrent,
        verificationRoute: created.verificationRoute,
        openedAt: created.openedAt.toISOString(),
        validUntil: null,
        closedAt: null,
        latestDecision: null,
        clarifications: [],
        evidenceCount: created._count.evidenceReferences,
      },
      { requestId, status: 201 }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/me/eligibility/cases');
  }
}
