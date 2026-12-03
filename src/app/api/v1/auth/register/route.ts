import { NextRequest } from 'next/server';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { checkRateLimitDistributed } from '@/lib/rate-limit';
import { validateRequestBody } from '@/lib/validation/parse';
import { LocalRegisterRequestSchema } from '@/lib/validation/schemas';
import {
  attachSessionCookies,
  createSessionForAccount,
  registerLocalAccount,
} from '@/lib/auth/session';

/**
 * Isolated Local Development Auth Adapter — Registration
 * Clearly separated from institutional OIDC integration (API-OD-01 pending).
 */
export async function POST(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    await checkRateLimitDistributed(req, 'auth');
    const body = await validateRequestBody(req, LocalRegisterRequestSchema);
    const created = await registerLocalAccount(body);
    const session = await createSessionForAccount({
      accountId: created.account.id,
      clientType: 'BROWSER',
      mfaVerified: false,
    });

    const res = jsonSuccess(
      {
        account: {
          id: created.account.id,
          displayName: created.account.displayName,
          accountStatus: created.account.accountStatus,
          preferredLocale: created.account.preferredLocale,
          createdAt: created.account.createdAt.toISOString(),
        },
        emailId: created.emailId,
        csrfToken: session.csrfToken,
        devVerificationToken: created.devVerificationToken,
        authAdapterMode: 'isolated_local_dev',
      },
      { requestId, status: 201 }
    );
    attachSessionCookies(res, session);
    return res;
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/auth/register');
  }
}
