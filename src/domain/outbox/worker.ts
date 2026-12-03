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

export async function processPendingOutboxBatch(limit = 25): Promise<{
  processed: number;
  succeeded: number;
  failed: number;
}> {
  await ensurePgliteMigrated();
  const db = getDb();

  const events = await db.outboxEvent.findMany({
    where: { deliveryStatus: 'PENDING' },
    orderBy: { createdAt: 'asc' },
    take: limit,
  });

  let succeeded = 0;
  let failed = 0;

  for (const ev of events) {
    const idempotencyKey = `outbox:${ev.eventKey}`;
    const existingJob = await db.jobExecution.findUnique({
      where: { idempotencyKey },
    });
    if (existingJob?.jobStatus === 'SUCCEEDED') {
      await db.outboxEvent.update({
        where: { id: ev.id },
        data: { deliveryStatus: 'DISPATCHED', dispatchedAt: new Date() },
      });
      succeeded++;
      continue;
    }

    const job =
      existingJob ??
      (await db.jobExecution.create({
        data: {
          outboxEventId: ev.id,
          jobType: `EVENT_${ev.eventType}`,
          idempotencyKey,
          jobStatus: 'RUNNING',
          attemptCount: 1,
          startedAt: new Date(),
        },
      }));

    const attemptNum = existingJob ? existingJob.attemptCount + 1 : 1;
    if (existingJob) {
      await db.jobExecution.update({
        where: { id: job.id },
        data: { jobStatus: 'RUNNING', attemptCount: attemptNum, startedAt: new Date() },
      });
    }

    const attempt = await db.jobExecutionAttempt.create({
      data: {
        jobExecutionId: job.id,
        attemptNumber: attemptNum,
        workerIdentity: 'local-outbox-worker-1',
        attemptStatus: 'STARTED',
      },
    });

    try {
      await handleOutboxEvent(ev.eventType, ev.payloadMinimal as Record<string, unknown>);

      await db.$transaction(async (tx) => {
        await tx.jobExecutionAttempt.update({
          where: { id: attempt.id },
          data: { attemptStatus: 'SUCCEEDED', finishedAt: new Date() },
        });
        await tx.jobExecution.update({
          where: { id: job.id },
          data: { jobStatus: 'SUCCEEDED', completedAt: new Date() },
        });
        await tx.outboxEvent.update({
          where: { id: ev.id },
          data: { deliveryStatus: 'DISPATCHED', dispatchedAt: new Date() },
        });
      });
      succeeded++;
    } catch (err) {
      const nextStatus = attemptNum >= 3 ? 'DEAD_LETTERED' : 'RETRY_WAIT';
      const errCode = err instanceof Error ? err.name.slice(0, 80) : 'WORKER_ERROR';
      await db.$transaction(async (tx) => {
        await tx.jobExecutionAttempt.update({
          where: { id: attempt.id },
          data: { attemptStatus: 'FAILED', finishedAt: new Date(), errorCode: errCode },
        });
        await tx.jobExecution.update({
          where: { id: job.id },
          data: { jobStatus: nextStatus, lastErrorCode: errCode },
        });
        if (nextStatus === 'DEAD_LETTERED') {
          await tx.outboxEvent.update({
            where: { id: ev.id },
            data: { deliveryStatus: 'DEAD_LETTERED' },
          });
        }
      });
      failed++;
    }
  }

  return { processed: events.length, succeeded, failed };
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

    const notif = await db.notification.create({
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
    await db.notificationDelivery.create({
      data: {
        notificationId: notif.id,
        providerKey: 'in_app_store',
        deliveryStatus: 'DELIVERED',
        attemptNumber: 1,
      },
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
 * WF-10: Idempotent daily analytics aggregator (no visitor identity stored).
 */
export async function aggregatePendingAnalytics(): Promise<number> {
  await ensurePgliteMigrated();
  const db = getDb();

  const pending = await db.analyticsEvent.findMany({
    where: { aggregationStatus: 'PENDING' },
    take: 200,
  });

  if (pending.length === 0) return 0;

  let aggregatedCount = 0;
  await db.$transaction(async (tx) => {
    for (const ev of pending) {
      if (ev.trafficClass === 'BOT') {
        await tx.analyticsEvent.update({
          where: { id: ev.id },
          data: { aggregationStatus: 'EXCLUDED' },
        });
        continue;
      }

      const shopViewInc = ev.eventType === 'SHOP_VIEW' ? BigInt(1) : BigInt(0);
      const prodViewInc = ev.eventType === 'PRODUCT_VIEW' ? BigInt(1) : BigInt(0);
      const clickInc = ev.eventType === 'CONTACT_CLICK' ? BigInt(1) : BigInt(0);

      await tx.shopDailyAggregate.upsert({
        where: { shopId_metricDay: { shopId: ev.shopId, metricDay: ev.eventDay } },
        create: {
          shopId: ev.shopId,
          metricDay: ev.eventDay,
          shopViewCount: shopViewInc,
          productViewCount: prodViewInc,
          contactClickCount: clickInc,
        },
        update: {
          shopViewCount: { increment: shopViewInc },
          productViewCount: { increment: prodViewInc },
          contactClickCount: { increment: clickInc },
        },
      });

      if (ev.productId) {
        await tx.productDailyAggregate.upsert({
          where: { productId_metricDay: { productId: ev.productId, metricDay: ev.eventDay } },
          create: {
            productId: ev.productId,
            metricDay: ev.eventDay,
            productViewCount: prodViewInc,
            contactClickCount: clickInc,
          },
          update: {
            productViewCount: { increment: prodViewInc },
            contactClickCount: { increment: clickInc },
          },
        });
      }

      await tx.analyticsEvent.update({
        where: { id: ev.id },
        data: { aggregationStatus: 'AGGREGATED' },
      });
      aggregatedCount++;
    }
  });

  return aggregatedCount;
}
