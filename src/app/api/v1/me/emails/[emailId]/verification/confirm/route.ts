import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireAuth } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { ConfirmEmailVerificationRequestSchema } from '@/lib/validation/schemas';
import { sha256Hex } from '@/lib/crypto';
import { checkRateLimitDistributed } from '@/lib/rate-limit';
import { ApiException } from '@/lib/errors';

/**
 * POST /api/v1/me/emails/{emailId}/verification/confirm — confirmEmailVerification
 * NOTE (WF-01 / D-18 §4.1): Proves control of email ONLY; never grants DIU eligibility automatically.
 */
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
    const body = await validateRequestBody(req, ConfirmEmailVerificationRequestSchema);

    const db = getDb();
    const emailRow = await db.accountEmail.findFirst({
      where: { id: emailId, accountId: auth.accountId },
    });
    if (!emailRow) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Email not found.' });
    }

    const latestPending = await db.emailVerificationChallenge.findFirst({
      where: { accountEmailId: emailRow.id, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });

    const challenge = await db.emailVerificationChallenge.findUnique({
      where: { tokenHash: sha256Hex(body.token) },
    });
    if (!challenge || challenge.accountEmailId !== emailRow.id) {
      if (latestPending) {
        await db.emailVerificationChallenge.update({
          where: { id: latestPending.id },
          data: { attemptCount: { increment: 1 } },
        });
      }
      throw new ApiException({ status: 400, code: 'BAD_REQUEST', message: 'Invalid verification token.' });
    }
    if (challenge.consumedAt || challenge.expiresAt <= new Date() || challenge.attemptCount >= 10) {
      throw new ApiException({ status: 410, code: 'GONE', message: 'Verification token expired or exhausted.' });
    }

    const updated = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM account WHERE id = ${auth.accountId}::uuid FOR UPDATE`;
      const claim = await tx.emailVerificationChallenge.updateMany({
        where: { id: challenge.id, consumedAt: null },
        data: { consumedAt: new Date() },
      });
      if (claim.count === 0) {
        throw new ApiException({ status: 410, code: 'GONE', message: 'Verification token already used.' });
      }
      const hasPrimary = await tx.accountEmail.findFirst({
        where: { accountId: auth.accountId, isPrimary: true, verificationStatus: 'VERIFIED' },
      });
      return tx.accountEmail.update({
        where: { id: emailRow.id },
        data: {
          verificationStatus: 'VERIFIED',
          verifiedAt: new Date(),
          isPrimary: !hasPrimary,
        },
      });
    });

    return jsonSuccess(
      {
        id: updated.id,
        email: updated.emailOriginal,
        verificationStatus: updated.verificationStatus,
        isPrimary: updated.isPrimary,
        verifiedAt: updated.verifiedAt ? updated.verifiedAt.toISOString() : null,
        note: 'Email control verified. DIU student eligibility requires separate eligibility review.',
      },
      { requestId }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/me/emails/{emailId}/verification/confirm');
  }
}
