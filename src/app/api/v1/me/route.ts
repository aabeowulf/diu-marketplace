import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireAuth } from '@/lib/auth/session';
import { validateRequestBody } from '@/lib/validation/parse';
import { UpdateMyAccountRequestSchema } from '@/lib/validation/schemas';
import { makeEtag, requireValidIfMatchVersion } from '@/lib/crypto';
import { ApiException } from '@/lib/errors';

/**
 * GET /api/v1/me — getMyAccount
 * PATCH /api/v1/me — updateMyAccount
 */
export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAuth(req);
    const db = getDb();
    const account = await db.account.findUniqueOrThrow({ where: { id: auth.accountId } });
    return jsonSuccess(
      {
        id: account.id,
        displayName: account.displayName,
        accountStatus: account.accountStatus,
        preferredLocale: account.preferredLocale,
        createdAt: account.createdAt.toISOString(),
      },
      { requestId, etag: makeEtag(account.updatedAt.getTime()) }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/me');
  }
}

export async function PATCH(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAuth(req);
    const body = await validateRequestBody(req, UpdateMyAccountRequestSchema);
    const db = getDb();

    const account = await db.account.findUniqueOrThrow({ where: { id: auth.accountId } });
    const expected = requireValidIfMatchVersion(req.headers.get('if-match'));
    if (expected !== null && expected !== BigInt(account.updatedAt.getTime())) {
      throw new ApiException({
        status: 412,
        code: 'ETAG_MISMATCH',
        message: 'Account version has changed; refresh before updating.',
      });
    }

    const updated = await db.account.update({
      where: { id: auth.accountId },
      data: {
        displayName: body.displayName,
        ...(body.locale ? { preferredLocale: body.locale } : {}),
      },
    });

    return jsonSuccess(
      {
        id: updated.id,
        displayName: updated.displayName,
        accountStatus: updated.accountStatus,
        preferredLocale: updated.preferredLocale,
        createdAt: updated.createdAt.toISOString(),
      },
      { requestId, etag: makeEtag(updated.updatedAt.getTime()) }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/me');
  }
}
