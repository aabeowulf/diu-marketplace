import { NextRequest } from 'next/server';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { checkRateLimitDistributed } from '@/lib/rate-limit';
import { validateRequestBody } from '@/lib/validation/parse';
import { LocalLoginRequestSchema } from '@/lib/validation/schemas';
import { attachSessionCookies, loginLocalAccount } from '@/lib/auth/session';

/**
 * Isolated Local Development Auth Adapter — Login
 * Supports BROWSER (HttpOnly cookie + X-CSRF-Token) and NATIVE (Bearer token).
 */
export async function POST(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    await checkRateLimitDistributed(req, 'auth');
    const body = await validateRequestBody(req, LocalLoginRequestSchema);
    const result = await loginLocalAccount(body);
    const isNative = body.clientType === 'NATIVE';

    const res = jsonSuccess(
      {
        authenticated: true,
        accountId: result.accountId,
        displayName: result.displayName,
        clientType: isNative ? 'NATIVE' : 'BROWSER',
        ...(isNative
          ? { bearerToken: result.session.rawToken }
          : { csrfToken: result.session.csrfToken }),
        expiresAt: result.session.expiresAt.toISOString(),
      },
      { requestId }
    );

    if (!isNative) {
      attachSessionCookies(res, result.session);
    }
    return res;
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/auth/login');
  }
}
