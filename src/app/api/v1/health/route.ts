import { NextRequest } from 'next/server';
import { ensurePgliteMigrated, getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { getConfig } from '@/lib/env';
import { checkRateLimitDistributed } from '@/lib/rate-limit';

export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    await checkRateLimitDistributed(req, 'public');
    await ensurePgliteMigrated();
    const db = getDb();
    await db.$queryRaw`SELECT 1`;
    const [pendingOutbox, deadLetterJobs] = await Promise.all([
      db.outboxEvent.count({ where: { deliveryStatus: 'PENDING' } }),
      db.jobExecution.count({ where: { jobStatus: 'DEAD_LETTERED' } }),
    ]);
    const cfg = getConfig();
    return jsonSuccess(
      {
        status: 'ok',
        database: cfg.usePglite ? 'pglite_local' : 'postgresql',
        authAdapterMode: cfg.authAdapterMode,
        diuOidcEnabled: cfg.diuOidcEnabled,
        mediaStorageBackend: cfg.mediaStorageBackend,
        mediaScannerMode: cfg.mediaScannerMode,
        imageProcessorMode: cfg.imageProcessorMode,
        emailAdapterMode: cfg.emailAdapterMode,
        rateLimitBackend: cfg.rateLimitBackend,
        outboxPending: pendingOutbox,
        deadLetterJobs,
        timestamp: new Date().toISOString(),
      },
      { requestId, cacheControl: 'no-store' }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/health');
  }
}
