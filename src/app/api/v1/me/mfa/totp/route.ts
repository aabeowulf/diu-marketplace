import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireAuth } from '@/lib/auth/session';

/**
 * GET /api/v1/me/mfa/totp
 * Returns safe MFA status flags (never returning secrets or recovery code hashes).
 */
export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAuth(req);
    const db = getDb();
    const [cred, recoveryCount] = await Promise.all([
      db.accountLocalCredential.findUnique({ where: { accountId: auth.accountId } }),
      db.authMfaRecoveryCode.count({
        where: { accountId: auth.accountId, consumedAt: null },
      }),
    ]);

    return jsonSuccess(
      {
        mfaEnabled: Boolean(cred?.mfaEnabled),
        hasSecretProvisioned: Boolean(cred?.mfaTotpSecretRef),
        activeRecoveryCodesCount: recoveryCount,
        isAdminMandatory: auth.adminRoles.length > 0,
      },
      { requestId }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/me/mfa/totp');
  }
}
