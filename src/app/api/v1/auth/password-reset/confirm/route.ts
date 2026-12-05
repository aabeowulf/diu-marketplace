import crypto from 'node:crypto';
import { NextRequest } from 'next/server';
import { ensurePgliteMigrated, getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { checkRateLimitDistributed } from '@/lib/rate-limit';
import { validateRequestBody } from '@/lib/validation/parse';
import { PasswordResetConfirmSchema } from '@/lib/validation/schemas';
import { hashPassword, sha256Hex } from '@/lib/crypto';
import { ApiException } from '@/lib/errors';
import { appendAuditEvent } from '@/lib/auth/session';

export async function POST(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    await checkRateLimitDistributed(req, 'auth');
    await ensurePgliteMigrated();
    const body = await validateRequestBody(req, PasswordResetConfirmSchema);
    const db = getDb();

    const emailRow = await db.accountEmail.findUnique({
      where: { emailNormalized: body.email.trim().toLowerCase() },
      include: { account: { include: { localCredential: true } } },
    });

    const cred = emailRow?.account.localCredential;
    const providedHash = sha256Hex(body.token);
    const hashMatches =
      Boolean(cred?.passwordResetHash) &&
      cred!.passwordResetHash!.length === providedHash.length &&
      crypto.timingSafeEqual(
        Buffer.from(cred!.passwordResetHash!, 'utf8'),
        Buffer.from(providedHash, 'utf8')
      );

    if (
      !emailRow ||
      emailRow.verificationStatus !== 'VERIFIED' ||
      !cred ||
      !hashMatches ||
      !cred.passwordResetExpires ||
      cred.passwordResetExpires <= new Date()
    ) {
      throw new ApiException({
        status: 400,
        code: 'BAD_REQUEST',
        message: 'Invalid or expired password reset token.',
      });
    }

    const newHash = await hashPassword(body.newPassword);
    await db.$transaction(async (tx) => {
      const claim = await tx.accountLocalCredential.updateMany({
        where: {
          accountId: emailRow.accountId,
          passwordResetHash: providedHash,
          passwordResetExpires: { gt: new Date() },
        },
        data: {
          passwordHash: newHash,
          passwordResetHash: null,
          passwordResetExpires: null,
        },
      });
      if (claim.count === 0) {
        throw new ApiException({
          status: 400,
          code: 'BAD_REQUEST',
          message: 'Invalid or expired password reset token.',
        });
      }
      // Revoke existing sessions on password change
      await tx.authSession.updateMany({
        where: { accountId: emailRow.accountId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: emailRow.accountId,
        actionKey: 'PASSWORD_RESET_COMPLETED',
        targetType: 'ACCOUNT',
        targetId: emailRow.accountId,
      });
    });

    return jsonSuccess({ accepted: true, status: 'PASSWORD_UPDATED' }, { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/auth/password-reset/confirm');
  }
}
