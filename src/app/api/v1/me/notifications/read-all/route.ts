import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireAuth } from '@/lib/auth/session';

export async function POST(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAuth(req);
    const db = getDb();
    const res = await db.notification.updateMany({
      where: { recipientAccountId: auth.accountId, readAt: null },
      data: { readAt: new Date() },
    });
    return jsonSuccess({ accepted: true, markedReadCount: res.count }, { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/me/notifications/read-all');
  }
}
