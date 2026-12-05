import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireAuth } from '@/lib/auth/session';
import { validateRequestBody } from '@/lib/validation/parse';
import { AddMyEmailRequestSchema } from '@/lib/validation/schemas';
import { checkRateLimitDistributed } from '@/lib/rate-limit';
import { generateOpaqueToken, sha256Hex } from '@/lib/crypto';
import { ApiException } from '@/lib/errors';

/**
 * GET /api/v1/me/emails — listMyEmails
 * POST /api/v1/me/emails — addMyEmail
 */
export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAuth(req);
    const db = getDb();
    const rows = await db.accountEmail.findMany({
      where: { accountId: auth.accountId },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
    });
    return jsonSuccess(
      rows.map((e) => ({
        id: e.id,
        email: e.emailOriginal,
        verificationStatus: e.verificationStatus,
        isPrimary: e.isPrimary,
        verifiedAt: e.verifiedAt ? e.verifiedAt.toISOString() : null,
      })),
      { requestId }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/me/emails');
  }
}

export async function POST(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAuth(req);
    await checkRateLimitDistributed(req, 'auth', auth.accountId);
    const body = await validateRequestBody(req, AddMyEmailRequestSchema);
    const db = getDb();
    const normalized = body.email.trim().toLowerCase();

    const existing = await db.accountEmail.findUnique({
      where: { emailNormalized: normalized },
    });
    if (existing) {
      // Anti-enumeration safe conflict
      throw new ApiException({
        status: 409,
        code: 'CONFLICT',
        message: 'Email cannot be added to this account.',
      });
    }

    const rawToken = generateOpaqueToken(24);
    const emailRow = await db.$transaction(async (tx) => {
      const created = await tx.accountEmail.create({
        data: {
          accountId: auth.accountId,
          emailOriginal: body.email.trim(),
          emailNormalized: normalized,
          verificationStatus: 'PENDING',
          isPrimary: false,
        },
      });
      await tx.emailVerificationChallenge.create({
        data: {
          accountEmailId: created.id,
          tokenHash: sha256Hex(rawToken),
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
      });
      return created;
    });

    return jsonSuccess(
      {
        id: emailRow.id,
        email: emailRow.emailOriginal,
        verificationStatus: emailRow.verificationStatus,
        isPrimary: emailRow.isPrimary,
        ...(process.env.NODE_ENV !== 'production' ? { devVerificationToken: rawToken } : {}),
      },
      { requestId, status: 201 }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/me/emails');
  }
}
