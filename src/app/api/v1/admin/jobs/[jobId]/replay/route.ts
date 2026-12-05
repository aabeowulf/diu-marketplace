import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireAdminCapability } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { ReplayDeadLetterJobRequestSchema } from '@/lib/validation/schemas';
import { ApiException } from '@/lib/errors';
import { processPendingOutboxBatch } from '@/domain/outbox/worker';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAdminCapability(req, 'ops:jobs', { requireStepUp: true });
    const { jobId } = await context.params;
    assertUuid(jobId, 'jobId');
    const body = await validateRequestBody(req, ReplayDeadLetterJobRequestSchema);

    const db = getDb();
    const job = await db.jobExecution.findUnique({ where: { id: jobId } });
    if (!job) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Job execution not found.' });
    }
    if (job.jobStatus !== 'DEAD_LETTERED' && job.jobStatus !== 'FAILED') {
      throw new ApiException({ status: 409, code: 'JOB_NOT_REPLAYABLE', message: 'Only failed or dead-letter jobs can be replayed.' });
    }

    await db.$transaction(async (tx) => {
      const claimed = await tx.jobExecution.updateMany({
        where: { id: jobId, jobStatus: { in: ['DEAD_LETTERED', 'FAILED'] } },
        data: { jobStatus: 'QUEUED', scheduledAt: new Date() },
      });
      if (claimed.count === 0) {
        throw new ApiException({
          status: 409,
          code: 'JOB_NOT_REPLAYABLE',
          message: 'Only failed or dead-letter jobs can be replayed.',
        });
      }
      if (job.outboxEventId) {
        await tx.outboxEvent.update({
          where: { id: job.outboxEventId },
          data: { deliveryStatus: 'PENDING' },
        });
      }
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: 'CONFIGURATION_ADMIN',
        actionKey: 'DEAD_LETTER_JOB_REPLAYED',
        targetType: 'JOB_EXECUTION',
        targetId: jobId,
        reasonCode: body.reason.slice(0, 80),
        redactedMetadata: body.approvalReference ? { hasApprovalRef: true } : {},
      });
    });

    await processPendingOutboxBatch(10);

    const refreshed = await db.jobExecution.findUniqueOrThrow({ where: { id: jobId } });
    return jsonSuccess(
      {
        id: refreshed.id,
        jobStatus: refreshed.jobStatus,
        attemptCount: refreshed.attemptCount,
      },
      { requestId, status: 202 }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/admin/jobs/{jobId}/replay');
  }
}
