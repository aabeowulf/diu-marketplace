import { NextRequest } from 'next/server';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { disableTotpEnrollment, requireAuth } from '@/lib/auth/session';
import { checkRateLimitDistributed } from '@/lib/rate-limit';
import { validateRequestBody } from '@/lib/validation/parse';
import { TotpDisableRequestSchema } from '@/lib/validation/schemas';

export async function POST(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    await checkRateLimitDistributed(req, 'auth');
    const auth = await requireAuth(req);
    const body = await validateRequestBody(req, TotpDisableRequestSchema);
    const result = await disableTotpEnrollment({
      accountId: auth.accountId,
      currentPassword: body.currentPassword,
      totpCode: body.totpCode,
      recoveryCode: body.recoveryCode,
    });
    return jsonSuccess(result, { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/me/mfa/totp/disable');
  }
}
