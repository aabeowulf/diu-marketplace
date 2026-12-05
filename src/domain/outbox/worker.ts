import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import { ensurePgliteMigrated, getDb } from '../../lib/db';
import { getConfig } from '../../lib/env';
import { logEvent } from '../../lib/logger';
import { sendSmtpMail } from '../../lib/integrations/smtp';

/**
 * WF-13: Transactional Outbox & Idempotent Background Job Pipeline
 * Also executes WF-09 notification dispatch & WF-10 daily analytics aggregation.
 */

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

  // Atomically claim PENDING outbox rows with row-level locks so concurrent workers never race
  const claimed = await db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<
      Array<{ id: string; event_key: string; event_type: string; payload_minimal: Prisma.JsonValue }>
    >`
      SELECT id, event_key, event_type, payload_minimal
      FROM outbox_event
      WHERE delivery_status = 'PENDING'
      ORDER BY created_at ASC
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    `;

    const work: ClaimedOutboxWork[] = [];
    const now = new Date();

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

      if (existingJob?.jobStatus === 'RUNNING' || existingJob?.jobStatus === 'DEAD_LETTERED') {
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
      // Every 3rd attempt in a dispatch/replay cycle transitions to DEAD_LETTERED while preserving monotonic attemptNumber
      const nextStatus = item.attemptNum % 3 === 0 ? 'DEAD_LETTERED' : 'RETRY_WAIT';
      const errCode = err instanceof Error ? err.name.slice(0, 80) : 'WORKER_ERROR';
      await db.$transaction(async (tx) => {
        await tx.jobExecutionAttempt.update({
          where: { id: item.attemptId },
          data: { attemptStatus: 'FAILED', finishedAt: new Date(), errorCode: errCode },
        });
        await tx.jobExecution.update({
          where: { id: item.jobId },
          data: { jobStatus: nextStatus, lastErrorCode: errCode },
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
