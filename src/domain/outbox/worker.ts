import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import { ensurePgliteMigrated, getDb } from '../../lib/db';
import { getConfig } from '../../lib/env';
import { ApiException } from '../../lib/errors';
import { logEvent } from '../../lib/logger';
import { sendSmtpMail } from '../../lib/integrations/smtp';

/**
 * WF-13: Transactional Outbox & Idempotent Background Job Pipeline
 * Also executes WF-09 notification dispatch & WF-10 daily analytics aggregation.
 */

export interface OutboxRetryPolicy {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  jitterRatio: number;
  staleLockMs: number;
}

function parseBoundedInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  const n = raw ? Number.parseInt(raw, 10) : fallback;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(n, min), max);
}

export function getOutboxRetryPolicy(): OutboxRetryPolicy {
  const maxAttempts = parseBoundedInt(process.env.OUTBOX_MAX_ATTEMPTS, 3, 1, 20);
  const baseDelayMs = parseBoundedInt(process.env.OUTBOX_RETRY_BASE_MS, 5_000, 0, 3_600_000);
  const maxDelayMs = parseBoundedInt(process.env.OUTBOX_RETRY_MAX_MS, 300_000, baseDelayMs, 86_400_000);
  const rawJitter = process.env.OUTBOX_JITTER_RATIO ? Number(process.env.OUTBOX_JITTER_RATIO) : 0.25;
  const jitterRatio = Number.isFinite(rawJitter) ? Math.min(Math.max(rawJitter, 0), 0.5) : 0.25;
  const staleLockMs = parseBoundedInt(process.env.OUTBOX_STALE_LOCK_MS, 300_000, 1_000, 3_600_000);
  return { maxAttempts, baseDelayMs, maxDelayMs, jitterRatio, staleLockMs };
}

export function isPermanentOutboxError(err: unknown): boolean {
  if (err instanceof ApiException) {
    return !err.retryable && err.status >= 400 && err.status < 500;
  }
  if (err instanceof SyntaxError || err instanceof TypeError) {
    return true;
  }
  if (err instanceof Error) {
    return err.name === 'PermanentOutboxError' || err.message.startsWith('PERMANENT:');
  }
  return false;
}

export function computeNextRetryAt(
  attemptNum: number,
  policy: OutboxRetryPolicy = getOutboxRetryPolicy(),
  now: Date = new Date(),
  randomFn: () => number = () => crypto.randomInt(0, 10_000) / 10_000
): Date {
  const cycleAttempt = ((Math.max(1, attemptNum) - 1) % policy.maxAttempts) + 1;
  const expDelay = Math.min(policy.maxDelayMs, policy.baseDelayMs * 2 ** (cycleAttempt - 1));
  const boundedRandom = Math.min(Math.max(randomFn(), 0), 1);
  const jitterMs = Math.round(expDelay * policy.jitterRatio * boundedRandom);
  return new Date(now.getTime() + expDelay + jitterMs);
}

export async function enqueueOutboxEvent(
  tx: Prisma.TransactionClient,
  opts: {
    aggregateType: string;
    aggregateId: string;
    eventType: string;
    payloadMinimal: Record<string, unknown>;
  }
): Promise<string> {
  const eventKey = crypto.randomUUID();
  const row = await tx.outboxEvent.create({
    data: {
      eventKey,
      aggregateType: opts.aggregateType,
      aggregateId: opts.aggregateId,
      eventType: opts.eventType,
      payloadVersion: 1,
      payloadMinimal: opts.payloadMinimal as Prisma.InputJsonValue,
      deliveryStatus: 'PENDING',
    },
  });
  return row.id;
}

interface ClaimedOutboxWork {
  evId: string;
  eventType: string;
  payload: Record<string, unknown>;
  jobId: string;
  attemptId: string;
  attemptNum: number;
}

export async function processPendingOutboxBatch(limit = 25): Promise<{
  processed: number;
  succeeded: number;
  failed: number;
}> {
  await ensurePgliteMigrated();
  const db = getDb();
  const policy = getOutboxRetryPolicy();
  const staleCutoff = new Date(Date.now() - policy.staleLockMs);

  // Atomically claim eligible PENDING outbox rows whose JobExecution schedule is due
  // or whose prior RUNNING lock went stale; use FOR UPDATE OF o SKIP LOCKED for concurrency.
  const claimed = await db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<
      Array<{ id: string; event_key: string; event_type: string; payload_minimal: Prisma.JsonValue }>
    >`
      SELECT o.id, o.event_key, o.event_type, o.payload_minimal
      FROM outbox_event o
      LEFT JOIN job_execution j ON j.idempotency_key = ('outbox:' || o.event_key)
      WHERE o.delivery_status = 'PENDING'
        AND (
          j.id IS NULL
          OR j.job_status = 'SUCCEEDED'
          OR (j.job_status IN ('QUEUED', 'RETRY_WAIT') AND j.scheduled_at <= NOW())
          OR (j.job_status = 'RUNNING' AND j.started_at IS NOT NULL AND j.started_at <= ${staleCutoff})
        )
      ORDER BY o.created_at ASC
      LIMIT ${limit}
      FOR UPDATE OF o SKIP LOCKED
    `;

    const work: ClaimedOutboxWork[] = [];
    const now = new Date();
    const claimStaleCutoff = new Date(now.getTime() - policy.staleLockMs);

    for (const row of rows) {
      const idempotencyKey = `outbox:${row.event_key}`;
      const existingJob = await tx.jobExecution.findUnique({ where: { idempotencyKey } });

      if (existingJob?.jobStatus === 'SUCCEEDED') {
        await tx.outboxEvent.update({
          where: { id: row.id },
          data: { deliveryStatus: 'DISPATCHED', dispatchedAt: now },
        });
        continue;
      }

      if (existingJob?.jobStatus === 'DEAD_LETTERED') {
        continue;
      }

      if (existingJob?.jobStatus === 'RUNNING') {
        if (!existingJob.startedAt || existingJob.startedAt.getTime() > claimStaleCutoff.getTime()) {
          continue;
        }
        await tx.jobExecutionAttempt.updateMany({
          where: { jobExecutionId: existingJob.id, attemptStatus: 'STARTED' },
          data: {
            attemptStatus: 'FAILED',
            finishedAt: now,
            errorCode: 'STALE_WORKER_TIMEOUT',
          },
        });
      }

      if (
        existingJob &&
        (existingJob.jobStatus === 'QUEUED' || existingJob.jobStatus === 'RETRY_WAIT') &&
        existingJob.scheduledAt > now
      ) {
        continue;
      }

      const attemptNum = existingJob ? existingJob.attemptCount + 1 : 1;
      const job = existingJob
        ? await tx.jobExecution.update({
            where: { id: existingJob.id },
            data: { jobStatus: 'RUNNING', attemptCount: attemptNum, startedAt: now },
          })
        : await tx.jobExecution.create({
            data: {
              outboxEventId: row.id,
              jobType: `EVENT_${row.event_type}`,
              idempotencyKey,
              jobStatus: 'RUNNING',
              attemptCount: 1,
              scheduledAt: now,
              startedAt: now,
            },
          });

      const attempt = await tx.jobExecutionAttempt.create({
        data: {
          jobExecutionId: job.id,
          attemptNumber: attemptNum,
          workerIdentity: 'outbox-worker',
          attemptStatus: 'STARTED',
        },
      });

      work.push({
        evId: row.id,
        eventType: row.event_type,
        payload: (row.payload_minimal ?? {}) as Record<string, unknown>,
        jobId: job.id,
        attemptId: attempt.id,
        attemptNum,
      });
    }

    return work;
  });

  let succeeded = 0;
  let failed = 0;

  for (const item of claimed) {
    try {
      await handleOutboxEvent(item.eventType, item.payload);

      await db.$transaction(async (tx) => {
        const now = new Date();
        await tx.jobExecutionAttempt.update({
          where: { id: item.attemptId },
          data: { attemptStatus: 'SUCCEEDED', finishedAt: now },
        });
        await tx.jobExecution.update({
          where: { id: item.jobId },
          data: { jobStatus: 'SUCCEEDED', completedAt: now },
        });
        await tx.outboxEvent.update({
          where: { id: item.evId },
          data: { deliveryStatus: 'DISPATCHED', dispatchedAt: now },
        });
      });
      succeeded++;
    } catch (err) {
      const permanent = isPermanentOutboxError(err);
      const nextStatus =
        permanent || item.attemptNum % policy.maxAttempts === 0 ? 'DEAD_LETTERED' : 'RETRY_WAIT';
      const errCode = err instanceof Error ? err.name.slice(0, 80) : 'WORKER_ERROR';
      const finishedAt = new Date();
      const nextScheduledAt =
        nextStatus === 'RETRY_WAIT' ? computeNextRetryAt(item.attemptNum, policy, finishedAt) : finishedAt;
      await db.$transaction(async (tx) => {
        await tx.jobExecutionAttempt.update({
          where: { id: item.attemptId },
          data: { attemptStatus: 'FAILED', finishedAt, errorCode: errCode },
        });
        await tx.jobExecution.update({
          where: { id: item.jobId },
          data: {
            jobStatus: nextStatus,
            lastErrorCode: errCode,
            scheduledAt: nextScheduledAt,
          },
        });
        if (nextStatus === 'DEAD_LETTERED') {
          await tx.outboxEvent.update({
            where: { id: item.evId },
            data: { deliveryStatus: 'DEAD_LETTERED' },
          });
        }
      });
      failed++;
    }
  }

  return { processed: claimed.length, succeeded, failed };
}

async function handleOutboxEvent(
  eventType: string,
  payload: Record<string, unknown>
): Promise<void> {
  const db = getDb();

  if (eventType === 'NotificationRequested' && typeof payload.recipientAccountId === 'string') {
    const recipientAccountId = payload.recipientAccountId;
    const notificationType = String(payload.notificationType ?? 'GENERAL');
    const pref = await db.notificationPreference.findFirst({
      where: {
        accountId: recipientAccountId,
        notificationType,
        channelType: 'IN_APP',
      },
    });
    if (pref && !pref.isEnabled && !payload.mandatory) {
      return;
    }

    await db.$transaction(async (tx) => {
      const notif = await tx.notification.create({
        data: {
          recipientAccountId,
          notificationType,
          channelType: 'IN_APP',
          templateKey: String(payload.templateKey ?? 'generic_v1'),
          relatedEntityType:
            typeof payload.relatedEntityType === 'string' ? payload.relatedEntityType : null,
          relatedEntityId:
            typeof payload.relatedEntityId === 'string' ? payload.relatedEntityId : null,
          notificationStatus: 'SENT',
          safeTitle: String(payload.safeTitle ?? 'DIU Marketplace Update'),
          safeBody: String(payload.safeBody ?? ''),
          sentAt: new Date(),
        },
      });
      await tx.notificationDelivery.create({
        data: {
          notificationId: notif.id,
          providerKey: 'in_app_store',
          deliveryStatus: 'DELIVERED',
          attemptNumber: 1,
        },
      });
    });
    return;
  }

  if (eventType === 'EmailDispatchRequested' && typeof payload.to === 'string') {
    const cfg = getConfig();
    if (cfg.emailAdapterMode === 'smtp') {
      await sendSmtpMail({
        to: payload.to,
        subject: String(payload.subject ?? 'DIU Marketplace Notification'),
        text: String(payload.text ?? ''),
      });
    } else {
      logEvent('info', 'Captured email in outbox_dev_sink (non-SMTP mode)', {
        toDomain: payload.to.split('@')[1] ?? 'unknown',
      });
    }
    return;
  }

  if (eventType === 'AnalyticsEventRecorded') {
    await aggregatePendingAnalytics();
    return;
  }

  logEvent('info', 'Processed outbox domain event', { eventType });
}

/**
 * WF-10: Atomic & concurrency-safe daily analytics aggregator (no visitor identity stored).
 */
export async function aggregatePendingAnalytics(): Promise<number> {
  await ensurePgliteMigrated();
  const db = getDb();

  return db.$transaction(async (tx) => {
    const pending = await tx.$queryRaw<
      Array<{
        id: string;
        event_type: string;
        shop_id: string;
        product_id: string | null;
        event_day: Date;
        traffic_class: string;
      }>
    >`
      SELECT id, event_type, shop_id, product_id, event_day, traffic_class
      FROM analytics_event
      WHERE aggregation_status = 'PENDING'
      ORDER BY occurred_at ASC
      LIMIT 200
      FOR UPDATE SKIP LOCKED
    `;

    if (pending.length === 0) return 0;

    const botIds: string[] = [];
    const humanIds: string[] = [];
    const shopGroups = new Map<
      string,
      { shopId: string; metricDay: Date; shopViews: bigint; productViews: bigint; contactClicks: bigint }
    >();
    const prodGroups = new Map<
      string,
      { productId: string; metricDay: Date; productViews: bigint; contactClicks: bigint }
    >();

    for (const ev of pending) {
      if (ev.traffic_class === 'BOT') {
        botIds.push(ev.id);
        continue;
      }
      humanIds.push(ev.id);

      const sv = ev.event_type === 'SHOP_VIEW' ? BigInt(1) : BigInt(0);
      const pv = ev.event_type === 'PRODUCT_VIEW' ? BigInt(1) : BigInt(0);
      const cc = ev.event_type === 'CONTACT_CLICK' ? BigInt(1) : BigInt(0);

      const dayKey = ev.event_day.toISOString();
      const sKey = `${ev.shop_id}|${dayKey}`;
      const existingShop = shopGroups.get(sKey);
      if (existingShop) {
        existingShop.shopViews += sv;
        existingShop.productViews += pv;
        existingShop.contactClicks += cc;
      } else {
        shopGroups.set(sKey, {
          shopId: ev.shop_id,
          metricDay: ev.event_day,
          shopViews: sv,
          productViews: pv,
          contactClicks: cc,
        });
      }

      if (ev.product_id) {
        const pKey = `${ev.product_id}|${dayKey}`;
        const existingProd = prodGroups.get(pKey);
        if (existingProd) {
          existingProd.productViews += pv;
          existingProd.contactClicks += cc;
        } else {
          prodGroups.set(pKey, {
            productId: ev.product_id,
            metricDay: ev.event_day,
            productViews: pv,
            contactClicks: cc,
          });
        }
      }
    }

    for (const sg of shopGroups.values()) {
      await tx.shopDailyAggregate.upsert({
        where: { shopId_metricDay: { shopId: sg.shopId, metricDay: sg.metricDay } },
        create: {
          shopId: sg.shopId,
          metricDay: sg.metricDay,
          shopViewCount: sg.shopViews,
          productViewCount: sg.productViews,
          contactClickCount: sg.contactClicks,
        },
        update: {
          shopViewCount: { increment: sg.shopViews },
          productViewCount: { increment: sg.productViews },
          contactClickCount: { increment: sg.contactClicks },
        },
      });
    }

    for (const pg of prodGroups.values()) {
      await tx.productDailyAggregate.upsert({
        where: { productId_metricDay: { productId: pg.productId, metricDay: pg.metricDay } },
        create: {
          productId: pg.productId,
          metricDay: pg.metricDay,
          productViewCount: pg.productViews,
          contactClickCount: pg.contactClicks,
        },
        update: {
          productViewCount: { increment: pg.productViews },
          contactClickCount: { increment: pg.contactClicks },
        },
      });
    }

    if (botIds.length > 0) {
      await tx.analyticsEvent.updateMany({
        where: { id: { in: botIds } },
        data: { aggregationStatus: 'EXCLUDED' },
      });
    }
    if (humanIds.length > 0) {
      await tx.analyticsEvent.updateMany({
        where: { id: { in: humanIds } },
        data: { aggregationStatus: 'AGGREGATED' },
      });
    }

    return humanIds.length;
  });
}
