import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireAuth } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { SubmitModerationAppealRequestSchema } from '@/lib/validation/schemas';
import { checkIdempotency } from '@/lib/idempotency';
import { ApiException } from '@/lib/errors';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ reportId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAuth(req);
    const { reportId } = await context.params;
    assertUuid(reportId, 'reportId');
    const body = await validateRequestBody(req, SubmitModerationAppealRequestSchema);

    const idem = await checkIdempotency({
      req,
      operationKey: `submitModerationAppeal:${reportId}`,
      accountId: auth.accountId,
      body,
      required: true,
    });

    const db = getDb();
    if (idem.replayed && idem.existingResourceId) {
      const existing = await db.moderationAppeal.findUnique({ where: { id: idem.existingResourceId } });
      if (existing) {
        return jsonSuccess(
          {
            id: existing.id,
            caseId: existing.moderationCaseId,
            appealStatus: existing.appealStatus,
            submittedAt: existing.submittedAt.toISOString(),
          },
          { requestId, status: 202 }
        );
      }
    }

    // reportId can be either ModerationReport.id or ModerationCase.id for flexibility
    const report = await db.moderationReport.findUnique({ where: { id: reportId } });
    const caseId = report?.moderationCaseId ?? reportId;
    const modCase = await db.moderationCase.findUnique({ where: { id: caseId } });
    if (!modCase) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Moderation case not found.' });
    }
    if (modCase.caseStatus !== 'ACTIONED' && modCase.caseStatus !== 'ESCALATED') {
      throw new ApiException({
        status: 409,
        code: 'CONFLICT',
        message: `Moderation case in status ${modCase.caseStatus} is not eligible for appeal.`,
      });
    }

    // Verify appellant is affected shop owner/manager or case target owner
    let authorized = false;
    const checkShopOwner = async (shopId: string) => {
      const m = await db.shopMembership.findFirst({
        where: { shopId, accountId: auth.accountId, membershipStatus: 'ACTIVE', shopRole: { in: ['OWNER', 'MANAGER'] } },
      });
      return Boolean(m);
    };
    if (modCase.targetShopId) authorized = await checkShopOwner(modCase.targetShopId);
    else if (modCase.targetProductId) {
      const p = await db.product.findUnique({ where: { id: modCase.targetProductId } });
      if (p) authorized = await checkShopOwner(p.shopId);
    } else if (modCase.targetContactMethodId) {
      const c = await db.shopContactMethod.findUnique({ where: { id: modCase.targetContactMethodId } });
      if (c) authorized = await checkShopOwner(c.shopId);
    } else if (modCase.targetMediaAssetId) {
      const ma = await db.mediaAsset.findUnique({ where: { id: modCase.targetMediaAssetId } });
      if (ma?.shopId) authorized = await checkShopOwner(ma.shopId);
    }

    if (!authorized) {
      throw new ApiException({ status: 403, code: 'FORBIDDEN', message: 'Only affected shop owners/managers may submit an appeal.' });
    }

    const appeal = await db.$transaction(async (tx) => {
      const created = await tx.moderationAppeal.create({
        data: {
          moderationCaseId: modCase.id,
          appellantAccountId: auth.accountId,
          appealReason: body.grounds,
          appealStatus: 'SUBMITTED',
        },
      });
      if (body.supportingReferences?.length) {
        for (const ref of body.supportingReferences) {
          await tx.moderationAppealEvidence.create({
            data: { moderationAppealId: created.id, evidenceRefToken: ref },
          });
        }
      }
      await tx.moderationCase.update({
        where: { id: modCase.id },
        data: { caseStatus: 'APPEALED' },
      });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actionKey: 'MODERATION_APPEAL_SUBMITTED',
        targetType: 'MODERATION_APPEAL',
        targetId: created.id,
      });
      if (idem.commitRecord) {
        await idem.commitRecord(tx, {
          statusCode: 202,
          resourceType: 'MODERATION_APPEAL',
          resourceId: created.id,
        });
      }
      return created;
    });

    return jsonSuccess(
      {
        id: appeal.id,
        caseId: appeal.moderationCaseId,
        appealStatus: appeal.appealStatus,
        submittedAt: appeal.submittedAt.toISOString(),
      },
      { requestId, status: 202 }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/reports/{reportId}/appeals');
  }
}
