import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireAuth } from '@/lib/auth/session';
import { validateRequestBody } from '@/lib/validation/parse';
import { UpdateMyAccountRequestSchema } from '@/lib/validation/schemas';
import { makeEtag, parseIfMatchVersion } from '@/lib/crypto';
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
      { requestId, etag: makeEtag(Math.floor(account.updatedAt.getTime() / 1000)) }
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
    const ifMatchHeader = req.headers.get('if-match');
    if (ifMatchHeader) {
      const expected = parseIfMatchVersion(ifMatchHeader);
      const currentVer = BigInt(Math.floor(account.updatedAt.getTime() / 1000));
      if (expected !== null && expected !== currentVer) {
        throw new ApiException({
          status: 412,
          code: 'ETAG_MISMATCH',
          message: 'Account version has changed; refresh before updating.',
        });
      }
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
      { requestId, etag: makeEtag(Math.floor(updated.updatedAt.getTime() / 1000)) }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/me');
  }
}
