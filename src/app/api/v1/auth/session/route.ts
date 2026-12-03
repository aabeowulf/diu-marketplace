import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { CSRF_COOKIE_NAME, requireAuth } from '@/lib/auth/session';

/**
 * GET /api/v1/auth/session — getCurrentSession
 */
export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAuth(req);
    const db = getDb();
    const account = await db.account.findUniqueOrThrow({
      where: { id: auth.accountId },
    });

    return jsonSuccess(
      {
        authenticated: true,
        account: {
          id: account.id,
          displayName: account.displayName,
          accountStatus: account.accountStatus,
          preferredLocale: account.preferredLocale,
          createdAt: account.createdAt.toISOString(),
        },
        eligibilityStatus: auth.eligibilityStatus,
        isEligible: auth.isEligible,
        adminRoles: auth.adminRoles,
        mfaVerified: auth.mfaVerified,
        csrfToken: req.cookies.get(CSRF_COOKIE_NAME)?.value,
      },
      { requestId }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/auth/session');
  }
}
