import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireAdminCapability } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { RecordEligibilityCheckRequestSchema } from '@/lib/validation/schemas';
import { checkIdempotency } from '@/lib/idempotency';
import { ApiException } from '@/lib/errors';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ caseId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAdminCapability(req, 'eligibility:decide');
    const { caseId } = await context.params;
    assertUuid(caseId, 'caseId');
    const body = await validateRequestBody(req, RecordEligibilityCheckRequestSchema);

    const idem = await checkIdempotency({
      req,
      operationKey: `recordEligibilityCheck:${caseId}`,
      accountId: auth.accountId,
      body,
      required: true,
    });

    const db = getDb();
    if (idem.replayed && idem.existingResourceId) {
      const existing = await db.eligibilityCheck.findUnique({ where: { id: idem.existingResourceId } });
      if (existing) {
        return jsonSuccess(
          {
            id: existing.id,
            eligibilityCaseId: existing.eligibilityCaseId,
            checkMethod: existing.checkMethod,
            checkResult: existing.checkResult,
            sourceCheckedAt: existing.sourceCheckedAt.toISOString(),
          },
          { requestId, status: 201 }
        );
      }
    }

    const kase = await db.eligibilityCase.findUnique({ where: { id: caseId } });
    if (!kase) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Eligibility case not found.' });
    }

    const created = await db.$transaction(async (tx) => {
      const ck = await tx.eligibilityCheck.create({
        data: {
          eligibilityCaseId: caseId,
          checkMethod: body.sourceType,
          checkResult: body.outcome,
          sourceCheckedAt: new Date(body.checkedAt),
          sourceResultCode: body.reference ?? null,
          checkedByAccountId: auth.accountId,
        },
      });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: 'ELIGIBILITY_REVIEWER',
        actionKey: 'ELIGIBILITY_CHECK_RECORDED',
        targetType: 'ELIGIBILITY_CASE',
        targetId: caseId,
      });
      if (idem.commitRecord) {
        await idem.commitRecord(tx, {
          statusCode: 201,
          resourceType: 'ELIGIBILITY_CHECK',
          resourceId: ck.id,
        });
      }
      return ck;
    });

    return jsonSuccess(
      {
        id: created.id,
        eligibilityCaseId: created.eligibilityCaseId,
        checkMethod: created.checkMethod,
        checkResult: created.checkResult,
        sourceCheckedAt: created.sourceCheckedAt.toISOString(),
      },
      { requestId, status: 201 }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/admin/eligibility/cases/{caseId}/checks');
  }
}
