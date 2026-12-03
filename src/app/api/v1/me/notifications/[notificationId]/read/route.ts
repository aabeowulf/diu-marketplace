import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireAuth } from '@/lib/auth/session';
import { assertUuid } from '@/lib/validation/parse';
import { ApiException } from '@/lib/errors';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ notificationId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAuth(req);
    const { notificationId } = await context.params;
    assertUuid(notificationId, 'notificationId');

    const db = getDb();
    const existing = await db.notification.findFirst({
      where: { id: notificationId, recipientAccountId: auth.accountId },
    });
    if (!existing) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Notification not found.' });
    }

    const updated = await db.notification.update({
      where: { id: notificationId },
      data: { readAt: existing.readAt ?? new Date() },
    });

    return jsonSuccess(
      {
        id: updated.id,
        readAt: updated.readAt ? updated.readAt.toISOString() : null,
      },
      { requestId }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/me/notifications/{notificationId}/read');
  }
}
