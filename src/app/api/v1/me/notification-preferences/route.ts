import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireAuth } from '@/lib/auth/session';
import { validateRequestBody } from '@/lib/validation/parse';
import { UpdateNotificationPreferencesRequestSchema } from '@/lib/validation/schemas';

export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAuth(req);
    const db = getDb();
    const prefs = await db.notificationPreference.findMany({
      where: { accountId: auth.accountId },
    });
    return jsonSuccess(
      {
        preferences: prefs.map((p) => ({
          notificationType: p.notificationType,
          channelType: p.channelType,
          isEnabled: p.isEnabled,
        })),
        mandatorySecurityNoticesNote: 'Essential security and eligibility notices cannot be muted.',
      },
      { requestId }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/me/notification-preferences');
  }
}

export async function PUT(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAuth(req);
    const body = await validateRequestBody(req, UpdateNotificationPreferencesRequestSchema);
    const db = getDb();

    await db.$transaction(async (tx) => {
      for (const ch of body.channels) {
        for (const cat of body.categories) {
          const isMandatory = cat.category === 'ELIGIBILITY_NOTICE';
          await tx.notificationPreference.upsert({
            where: {
              accountId_notificationType_channelType: {
                accountId: auth.accountId,
                notificationType: cat.category,
                channelType: ch.channel,
              },
            },
            create: {
              accountId: auth.accountId,
              notificationType: cat.category,
              channelType: ch.channel,
              isEnabled: isMandatory ? true : ch.enabled && cat.enabled,
            },
            update: {
              isEnabled: isMandatory ? true : ch.enabled && cat.enabled,
            },
          });
        }
      }
    });

    const updated = await db.notificationPreference.findMany({
      where: { accountId: auth.accountId },
    });
    return jsonSuccess(
      {
        preferences: updated.map((p) => ({
          notificationType: p.notificationType,
          channelType: p.channelType,
          isEnabled: p.isEnabled,
        })),
      },
      { requestId }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/me/notification-preferences');
  }
}
