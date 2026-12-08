import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { checkRateLimitDistributed } from '@/lib/rate-limit';
import { shouldUseSecureSessionCookies } from '@/lib/auth/session';
import {
  assertOidcConfigured,
  buildOidcAuthorizationUrl,
  createOidcTransactionToken,
  fetchOidcDiscovery,
  generatePkcePair,
} from '@/lib/integrations/oidc';

const OIDC_TX_COOKIE_NAME = 'diu_oidc_tx';

function sanitizeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) {
    return '/dashboard';
  }
  return raw;
}

/**
 * GET /api/v1/auth/oidc/login
 * Initiates PKCE S256 Authorization Code flow against configured DIU OIDC Issuer.
 * Fails closed (503) when DIU_OIDC_ENABLED is false or issuer metadata is invalid.
 */
export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    await checkRateLimitDistributed(req, 'auth');
    const creds = assertOidcConfigured();
    const discovery = await fetchOidcDiscovery(creds.issuer);

    const state = crypto.randomBytes(24).toString('base64url');
    const nonce = crypto.randomBytes(24).toString('base64url');
    const { codeVerifier, codeChallenge } = generatePkcePair();
    const nextPath = sanitizeNextPath(req.nextUrl.searchParams.get('next'));

    const sealedTx = createOidcTransactionToken({
      state,
      nonce,
      codeVerifier,
      next: nextPath,
    });

    const authorizationUrl = buildOidcAuthorizationUrl({
      discovery,
      clientId: creds.clientId,
      redirectUri: creds.redirectUri,
      state,
      nonce,
      codeChallenge,
    });

    const wantsJson =
      req.nextUrl.searchParams.get('mode') === 'json' ||
      req.headers.get('accept')?.includes('application/json');

    const res = wantsJson
      ? jsonSuccess({ authorizationUrl, expiresInSeconds: 600 }, { requestId })
      : NextResponse.redirect(authorizationUrl, { status: 302 });

    res.cookies.set(OIDC_TX_COOKIE_NAME, sealedTx, {
      httpOnly: true,
      secure: shouldUseSecureSessionCookies(),
      sameSite: 'lax',
      path: '/api/v1/auth/oidc',
      maxAge: 600,
    });
    res.headers.set('Cache-Control', 'no-store');
    res.headers.set('X-Request-ID', requestId);
    return res;
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/auth/oidc/login');
  }
}
