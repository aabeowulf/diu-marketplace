import { NextRequest } from 'next/server';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { confirmTotpEnrollment, requireAuth } from '@/lib/auth/session';
import { checkRateLimitDistributed } from '@/lib/rate-limit';
import { validateRequestBody } from '@/lib/validation/parse';
import { TotpConfirmRequestSchema } from '@/lib/validation/schemas';

export async function POST(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    await checkRateLimitDistributed(req, 'auth');
    const auth = await requireAuth(req);
    const body = await validateRequestBody(req, TotpConfirmRequestSchema);
    const result = await confirmTotpEnrollment({
      accountId: auth.accountId,
      sessionId: auth.sessionId,
      enrollmentToken: body.enrollmentToken,
      totpCode: body.totpCode,
    });
    return jsonSuccess(result, { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/me/mfa/totp/confirm');
  }
}
