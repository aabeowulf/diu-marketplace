import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { clearSessionCookies, requireAuth } from '@/lib/auth/session';

/**
 * POST /api/v1/auth/logout — logoutCurrentSession
 */
export async function POST(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAuth(req);
    const db = getDb();
    await db.authSession.update({
      where: { id: auth.sessionId },
      data: { revokedAt: new Date() },
    });
    const res = jsonSuccess({ accepted: true, status: 'LOGGED_OUT' }, { requestId });
    clearSessionCookies(res);
    return res;
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/auth/logout');
  }
}
