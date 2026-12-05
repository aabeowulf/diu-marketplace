import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireAuth } from '@/lib/auth/session';
import { assertUuid } from '@/lib/validation/parse';
import { checkRateLimitDistributed } from '@/lib/rate-limit';
import { ApiException } from '@/lib/errors';
import { generateOpaqueToken, sha256Hex } from '@/lib/crypto';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ emailId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAuth(req);
    await checkRateLimitDistributed(req, 'auth', auth.accountId);
    const { emailId } = await context.params;
    assertUuid(emailId, 'emailId');

    const db = getDb();
    const emailRow = await db.accountEmail.findFirst({
      where: { id: emailId, accountId: auth.accountId },
    });
    if (!emailRow) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Email not found.' });
    }
    if (emailRow.verificationStatus === 'VERIFIED') {
      return jsonSuccess({ accepted: true, status: 'ALREADY_VERIFIED' }, { requestId, status: 202 });
    }

    const rawToken = generateOpaqueToken(24);
    await db.emailVerificationChallenge.create({
      data: {
        accountEmailId: emailRow.id,
        tokenHash: sha256Hex(rawToken),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });

    return jsonSuccess(
      {
        accepted: true,
        status: 'VERIFICATION_RESENT',
        ...(process.env.NODE_ENV !== 'production' ? { devVerificationToken: rawToken } : {}),
      },
      { requestId, status: 202 }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/me/emails/{emailId}/verification/resend');
  }
}
