import { processPendingOutboxBatch, aggregatePendingAnalytics } from '../domain/outbox/worker';
import { processExpiredGraduationTransitions } from '../domain/shop/ownership';
import { getDb } from '../lib/db';

async function main(): Promise<void> {
  process.env.USE_PGLITE = process.env.USE_PGLITE ?? 'true';
  const outbox = await processPendingOutboxBatch(50);
  const aggregated = await aggregatePendingAnalytics();
  const pausedShops = await processExpiredGraduationTransitions();
  console.log(
    JSON.stringify({
      worker: 'diu-marketplace-worker',
      outbox,
      aggregatedAnalyticsRows: aggregated,
      pausedGraduationShops: pausedShops,
      completedAt: new Date().toISOString(),
    })
  );
  await getDb().$disconnect();
}

main().catch((err) => {
  console.error('Worker execution failed:', err);
  process.exit(1);
});
