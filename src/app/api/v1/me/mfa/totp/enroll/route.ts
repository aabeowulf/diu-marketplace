import { NextRequest } from 'next/server';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireAuth, startTotpEnrollment } from '@/lib/auth/session';
import { checkRateLimitDistributed } from '@/lib/rate-limit';
import { validateRequestBody } from '@/lib/validation/parse';
import { TotpEnrollRequestSchema } from '@/lib/validation/schemas';

export async function POST(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    await checkRateLimitDistributed(req, 'auth');
    const auth = await requireAuth(req);
    const body = await validateRequestBody(req, TotpEnrollRequestSchema);
    const result = await startTotpEnrollment({
      accountId: auth.accountId,
      currentPassword: body.currentPassword,
    });
    return jsonSuccess(result, { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/me/mfa/totp/enroll');
  }
}
