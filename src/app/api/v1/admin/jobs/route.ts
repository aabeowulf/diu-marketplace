import { JobExecutionStatus } from '@prisma/client';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireAdminCapability } from '@/lib/auth/session';
import { buildPageResult, parsePaginationParams } from '@/lib/pagination';
import { parseEnumParam } from '@/lib/validation/parse';

export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    await requireAdminCapability(req, 'ops:jobs');
    const status = parseEnumParam(
      req.nextUrl.searchParams.get('status'),
      ['QUEUED', 'RUNNING', 'SUCCEEDED', 'RETRY_WAIT', 'FAILED', 'DEAD_LETTERED'] as const,
      'status'
    ) as JobExecutionStatus | undefined;
    const { limit, offset } = parsePaginationParams(req, 'listOperationalJobs');

    const db = getDb();
    const rows = await db.jobExecution.findMany({
      where: { ...(status ? { jobStatus: status } : {}) },
      include: { attempts: { orderBy: { attemptNumber: 'desc' }, take: 3 } },
      orderBy: { scheduledAt: 'desc' },
      skip: offset,
      take: limit + 1,
    });

    const mapped = rows.map((j) => ({
      id: j.id,
      jobType: j.jobType,
      jobStatus: j.jobStatus,
      attemptCount: j.attemptCount,
      scheduledAt: j.scheduledAt.toISOString(),
      completedAt: j.completedAt ? j.completedAt.toISOString() : null,
      lastErrorCode: j.lastErrorCode,
      recentAttempts: j.attempts.map((a) => ({
        attemptNumber: a.attemptNumber,
        attemptStatus: a.attemptStatus,
        errorCode: a.errorCode,
      })),
    }));

    const paged = buildPageResult(mapped, limit, offset, 'listOperationalJobs');
    return jsonSuccess(paged.items, { requestId, page: paged.page });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/admin/jobs');
  }
}
