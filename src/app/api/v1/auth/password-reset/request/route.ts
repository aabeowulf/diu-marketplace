import { NextRequest } from 'next/server';
import { ensurePgliteMigrated, getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { checkRateLimitDistributed } from '@/lib/rate-limit';
import { validateRequestBody } from '@/lib/validation/parse';
import { PasswordResetRequestSchema } from '@/lib/validation/schemas';
import { generateOpaqueToken, sha256Hex } from '@/lib/crypto';
import { appendAuditEvent } from '@/lib/auth/session';

/**
 * Isolated Local Auth Adapter — Password recovery request (anti-enumeration safe).
 */
export async function POST(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    await checkRateLimitDistributed(req, 'auth');
    await ensurePgliteMigrated();
    const body = await validateRequestBody(req, PasswordResetRequestSchema);
    const db = getDb();
    const emailRow = await db.accountEmail.findUnique({
      where: { emailNormalized: body.email.trim().toLowerCase() },
      include: { account: { include: { localCredential: true } } },
    });

    let devResetToken: string | undefined;
    if (emailRow?.verificationStatus === 'VERIFIED' && emailRow.account.localCredential) {
      const raw = generateOpaqueToken(24);
      await db.$transaction(async (tx) => {
        await tx.accountLocalCredential.update({
          where: { accountId: emailRow.accountId },
          data: {
            passwordResetHash: sha256Hex(raw),
            passwordResetExpires: new Date(Date.now() + 30 * 60 * 1000),
          },
        });
        await appendAuditEvent(tx, {
          actorType: 'ACCOUNT',
          actorAccountId: emailRow.accountId,
          actionKey: 'PASSWORD_RESET_REQUESTED',
          targetType: 'ACCOUNT',
          targetId: emailRow.accountId,
        });
      });
      if (process.env.NODE_ENV !== 'production') {
        devResetToken = raw;
      }
    }

    return jsonSuccess(
      {
        accepted: true,
        status: 'IF_ACCOUNT_EXISTS_INSTRUCTIONS_ISSUED',
        ...(devResetToken ? { devResetToken } : {}),
      },
      { requestId, status: 202 }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/auth/password-reset/request');
  }
}
