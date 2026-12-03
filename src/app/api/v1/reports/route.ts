import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireAuth } from '@/lib/auth/session';
import { checkRateLimitDistributed } from '@/lib/rate-limit';
import { validateRequestBody } from '@/lib/validation/parse';
import { CreateModerationReportRequestSchema } from '@/lib/validation/schemas';
import { checkIdempotency } from '@/lib/idempotency';
import { ApiException } from '@/lib/errors';
import { enqueueOutboxEvent } from '@/domain/outbox/worker';

/**
 * POST /api/v1/reports — createModerationReport (WF-08, DATA-020)
 */
export async function POST(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAuth(req);
    await checkRateLimitDistributed(req, 'report', auth.accountId);
    const body = await validateRequestBody(req, CreateModerationReportRequestSchema);

    const idem = await checkIdempotency({
      req,
      operationKey: 'createModerationReport',
      accountId: auth.accountId,
      body,
      required: true,
    });

    const db = getDb();
    if (idem.replayed && idem.existingResourceId) {
      const existing = await db.moderationReport.findUnique({ where: { id: idem.existingResourceId } });
      if (existing) {
        return jsonSuccess(
          {
            reportId: existing.id,
            caseId: existing.moderationCaseId,
            reportStatus: existing.reportStatus,
          },
          { requestId, status: 202 }
        );
      }
    }

    // Verify target exists
    if (body.targetType === 'SHOP') {
      const s = await db.shop.findUnique({ where: { id: body.targetId } });
      if (!s) throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Target shop not found.' });
    } else if (body.targetType === 'PRODUCT') {
      const p = await db.product.findUnique({ where: { id: body.targetId } });
      if (!p) throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Target product not found.' });
    } else if (body.targetType === 'CONTACT_METHOD') {
      const c = await db.shopContactMethod.findUnique({ where: { id: body.targetId } });
      if (!c) throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Target contact not found.' });
    } else if (body.targetType === 'MEDIA_ASSET') {
      const m = await db.mediaAsset.findUnique({ where: { id: body.targetId } });
      if (!m) throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Target media not found.' });
    }

    const targetFk = {
      targetShopId: body.targetType === 'SHOP' ? body.targetId : null,
      targetProductId: body.targetType === 'PRODUCT' ? body.targetId : null,
      targetContactMethodId: body.targetType === 'CONTACT_METHOD' ? body.targetId : null,
      targetMediaAssetId: body.targetType === 'MEDIA_ASSET' ? body.targetId : null,
    };

    const result = await db.$transaction(async (tx) => {
      // Group into an existing open moderation case for same target if present
      let modCase = await tx.moderationCase.findFirst({
        where: {
          ...targetFk,
          caseStatus: { in: ['QUEUED', 'IN_REVIEW', 'ESCALATED'] },
        },
      });
      if (!modCase) {
        modCase = await tx.moderationCase.create({
          data: {
            ...targetFk,
            caseStatus: 'QUEUED',
            priority: body.reasonCode === 'IMPERSONATION' || body.reasonCode === 'SPAM_OR_SCAM' ? 'S1' : 'S2',
          },
        });
      }

      const report = await tx.moderationReport.create({
        data: {
          reporterAccountId: auth.accountId,
          moderationCaseId: modCase.id,
          ...targetFk,
          reportReasonCode: body.reasonCode,
          reportDetails: body.details ?? null,
          reportStatus: 'LINKED_TO_CASE',
        },
      });

      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actionKey: 'MODERATION_REPORT_CREATED',
        targetType: body.targetType,
        targetId: body.targetId,
        reasonCode: body.reasonCode,
      });
      await enqueueOutboxEvent(tx, {
        aggregateType: 'MODERATION_CASE',
        aggregateId: modCase.id,
        eventType: 'ModerationReportCreated',
        payloadMinimal: { caseId: modCase.id, reportId: report.id },
      });
      if (idem.commitRecord) {
        await idem.commitRecord(tx, {
          statusCode: 202,
          resourceType: 'MODERATION_REPORT',
          resourceId: report.id,
        });
      }
      return { report, modCase };
    });

    return jsonSuccess(
      {
        reportId: result.report.id,
        caseId: result.modCase.id,
        reportStatus: result.report.reportStatus,
      },
      { requestId, status: 202 }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/reports');
  }
}
