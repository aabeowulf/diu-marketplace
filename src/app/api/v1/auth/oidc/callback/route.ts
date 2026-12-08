import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getConfig } from '@/lib/env';
import { ApiException } from '@/lib/errors';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { checkRateLimitDistributed } from '@/lib/rate-limit';
import {
  attachSessionCookies,
  authenticateViaOidcIdentity,
  shouldUseSecureSessionCookies,
} from '@/lib/auth/session';
import {
  assertOidcConfigured,
  consumeOidcTransactionOnce,
  exchangeOidcAuthorizationCode,
  extractInstitutionalClaims,
  fetchOidcDiscovery,
  verifyOidcIdToken,
  verifyOidcTransactionToken,
} from '@/lib/integrations/oidc';

const OIDC_TX_COOKIE_NAME = 'diu_oidc_tx';

function clearOidcTxCookie(res: NextResponse): void {
  res.cookies.set(OIDC_TX_COOKIE_NAME, '', {
    httpOnly: true,
    secure: shouldUseSecureSessionCookies(),
    sameSite: 'lax',
    path: '/api/v1/auth/oidc',
    maxAge: 0,
  });
}

function safeTimingEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

/**
 * GET /api/v1/auth/oidc/callback
 * Validates sealed OIDC transaction state/nonce/PKCE, verifies signed JWT ID Token,
 * links verified institutional identity safely (without auto-granting ELIGIBLE solely on email domain),
 * and issues standard browser session cookies without ever leaking tokens in errors or logs.
 */
export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  const wantsJson = req.headers.get('accept')?.includes('application/json');

  const respondError = (err: unknown) => {
    const res = wantsJson
      ? jsonError(err, requestId, '/api/v1/auth/oidc/callback')
      : NextResponse.redirect(
          new URL('/auth/login?error=oidc_failed', getConfig().appUrl),
          { status: 302 }
        );
    clearOidcTxCookie(res);
    res.headers.set('Cache-Control', 'no-store');
    res.headers.set('X-Request-ID', requestId);
    return res;
  };

  try {
    await checkRateLimitDistributed(req, 'auth');
    const creds = assertOidcConfigured();

    if (req.nextUrl.searchParams.get('error')) {
      throw new ApiException({
        status: 401,
        code: 'AUTH_REQUIRED',
        message: 'Institutional identity verification was cancelled or rejected.',
      });
    }

    const rawTxCookie = req.cookies.get(OIDC_TX_COOKIE_NAME)?.value;
    const tx = rawTxCookie ? verifyOidcTransactionToken(rawTxCookie) : null;
    const state = req.nextUrl.searchParams.get('state') ?? '';
    const code = req.nextUrl.searchParams.get('code') ?? '';

    if (!tx || !state || !code || code.length > 2048 || !safeTimingEqual(state, tx.state)) {
      throw new ApiException({
        status: 401,
        code: 'AUTH_REQUIRED',
        message: 'Invalid or expired OIDC authorization transaction.',
      });
    }

    if (!(await consumeOidcTransactionOnce(tx))) {
      throw new ApiException({
        status: 401,
        code: 'AUTH_REQUIRED',
        message: 'OIDC authorization transaction has already been consumed.',
      });
    }

    const discovery = await fetchOidcDiscovery(creds.issuer);
    const tokenRes = await exchangeOidcAuthorizationCode({
      discovery,
      code,
      codeVerifier: tx.codeVerifier,
    });

    if (!tokenRes.id_token || typeof tokenRes.id_token !== 'string') {
      throw new ApiException({
        status: 401,
        code: 'AUTH_REQUIRED',
        message: 'OIDC response did not contain a valid ID token.',
      });
    }

    const rawClaims = await verifyOidcIdToken({
      idToken: tokenRes.id_token,
      discovery,
      clientId: creds.clientId,
      expectedNonce: tx.nonce,
    });
    const claims = extractInstitutionalClaims(rawClaims);

    const authResult = await authenticateViaOidcIdentity({
      providerKey: 'diu_oidc',
      providerSubject: claims.sub,
      email: claims.email,
      emailVerified: claims.emailVerified,
      displayName: claims.displayName,
    });

    const redirectPath =
      tx.next && tx.next.startsWith('/') && !tx.next.startsWith('//') && !tx.next.startsWith('/\\')
        ? tx.next
        : '/dashboard';

    const res = wantsJson
      ? jsonSuccess(
          {
            authenticated: true,
            accountId: authResult.accountId,
            displayName: authResult.displayName,
            mfaStepUpRequired: authResult.hasAdminRoles,
            expiresAt: authResult.session.expiresAt.toISOString(),
          },
          { requestId }
        )
      : NextResponse.redirect(new URL(redirectPath, getConfig().appUrl), { status: 302 });

    clearOidcTxCookie(res);
    attachSessionCookies(res, authResult.session);
    res.headers.set('Cache-Control', 'no-store');
    return res;
  } catch (err) {
    return respondError(err);
  }
}
