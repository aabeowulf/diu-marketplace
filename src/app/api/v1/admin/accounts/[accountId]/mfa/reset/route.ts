import { NextRequest } from 'next/server';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { adminResetUserMfa, requireAdminCapability } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { AdminMfaResetRequestSchema } from '@/lib/validation/schemas';
import { checkRateLimitDistributed } from '@/lib/rate-limit';

/**
 * POST /api/v1/admin/accounts/{accountId}/mfa/reset
 * Administrative MFA reset requiring ops:jobs capability and fresh step-up verification.
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ accountId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    await checkRateLimitDistributed(req, 'admin');
    const auth = await requireAdminCapability(req, 'ops:jobs', { requireStepUp: true });
    const { accountId } = await context.params;
    assertUuid(accountId, 'accountId');
    const body = await validateRequestBody(req, AdminMfaResetRequestSchema);

    const result = await adminResetUserMfa({
      adminAccountId: auth.accountId,
      targetAccountId: accountId,
      reason: body.reason,
    });
    return jsonSuccess(result, { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/admin/accounts/{accountId}/mfa/reset');
  }
}
