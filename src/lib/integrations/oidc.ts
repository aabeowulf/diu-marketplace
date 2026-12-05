import crypto from 'node:crypto';
import { getConfig } from '../env';
import { ApiException } from '../errors';
import { isDiuInstitutionalEmail } from '../auth/session';

export interface OidcDiscoveryDocument {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint?: string;
  jwks_uri: string;
}

export interface OidcTokenResponse {
  access_token: string;
  id_token?: string;
  token_type: string;
  expires_in?: number;
}

export interface InstitutionalIdentityClaims {
  sub: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  institutionalDomainMatch: boolean;
}

export function assertOidcConfigured(): {
  issuer: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
} {
  const cfg = getConfig();
  if (!cfg.diuOidcEnabled) {
    throw new ApiException({
      status: 503,
      code: 'ELIGIBILITY_SOURCE_UNAVAILABLE',
      message: 'DIU institutional OIDC/SSO integration is not enabled.',
    });
  }
  if (!cfg.diuOidcIssuer || !cfg.diuOidcClientId || !cfg.diuOidcClientSecret) {
    throw new ApiException({
      status: 503,
      code: 'ELIGIBILITY_SOURCE_UNAVAILABLE',
      message: 'DIU OIDC issuer, client ID, or client secret is missing.',
    });
  }
  return {
    issuer: cfg.diuOidcIssuer.replace(/\/$/, ''),
    clientId: cfg.diuOidcClientId,
    clientSecret: cfg.diuOidcClientSecret,
    redirectUri: cfg.diuOidcRedirectUri,
  };
}

export function generatePkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto
    .createHash('sha256')
    .update(codeVerifier)
    .digest('base64url');
  return { codeVerifier, codeChallenge };
}

export async function fetchOidcDiscovery(issuer: string): Promise<OidcDiscoveryDocument> {
  const normalizedIssuer = issuer.replace(/\/$/, '');
  const parsedIssuer = new URL(normalizedIssuer);
  if (parsedIssuer.protocol !== 'https:') {
    throw new ApiException({
      status: 503,
      code: 'ELIGIBILITY_SOURCE_UNAVAILABLE',
      message: 'OIDC issuer must use HTTPS.',
    });
  }
  const url = `${normalizedIssuer}/.well-known/openid-configuration`;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    throw new ApiException({
      status: 503,
      code: 'ELIGIBILITY_SOURCE_UNAVAILABLE',
      message: `Unable to fetch OIDC discovery document (${res.status}).`,
    });
  }
  const doc = (await res.json()) as Partial<OidcDiscoveryDocument>;
  if (!doc.authorization_endpoint || !doc.token_endpoint || !doc.jwks_uri) {
    throw new ApiException({
      status: 503,
      code: 'ELIGIBILITY_SOURCE_UNAVAILABLE',
      message: 'Incomplete OIDC discovery metadata.',
    });
  }
  if (doc.issuer && doc.issuer.replace(/\/$/, '') !== normalizedIssuer) {
    throw new ApiException({
      status: 503,
      code: 'ELIGIBILITY_SOURCE_UNAVAILABLE',
      message: 'OIDC discovery issuer mismatch.',
    });
  }
  for (const endpoint of [doc.authorization_endpoint, doc.token_endpoint, doc.jwks_uri]) {
    if (new URL(endpoint).protocol !== 'https:') {
      throw new ApiException({
        status: 503,
        code: 'ELIGIBILITY_SOURCE_UNAVAILABLE',
        message: 'OIDC discovery endpoints must use HTTPS.',
      });
    }
  }
  return doc as OidcDiscoveryDocument;
}

export function buildOidcAuthorizationUrl(opts: {
  discovery: OidcDiscoveryDocument;
  clientId: string;
  redirectUri: string;
  state: string;
  nonce: string;
  codeChallenge: string;
}): string {
  const u = new URL(opts.discovery.authorization_endpoint);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('client_id', opts.clientId);
  u.searchParams.set('redirect_uri', opts.redirectUri);
  u.searchParams.set('scope', 'openid profile email');
  u.searchParams.set('state', opts.state);
  u.searchParams.set('nonce', opts.nonce);
  u.searchParams.set('code_challenge', opts.codeChallenge);
  u.searchParams.set('code_challenge_method', 'S256');
  return u.toString();
}

export async function exchangeOidcAuthorizationCode(opts: {
  discovery: OidcDiscoveryDocument;
  code: string;
  codeVerifier: string;
}): Promise<OidcTokenResponse> {
  const creds = assertOidcConfigured();
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: opts.code,
    redirect_uri: creds.redirectUri,
    client_id: creds.clientId,
    client_secret: creds.clientSecret,
    code_verifier: opts.codeVerifier,
  });

  const res = await fetch(opts.discovery.token_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    throw new ApiException({
      status: 502,
      code: 'ELIGIBILITY_SOURCE_UNAVAILABLE',
      message: `OIDC token exchange failed (${res.status}).`,
    });
  }
  return (await res.json()) as OidcTokenResponse;
}

export function extractInstitutionalClaims(claims: Record<string, unknown>): InstitutionalIdentityClaims {
  const email = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : '';
  const sub = typeof claims.sub === 'string' ? claims.sub : '';
  const emailVerified = claims.email_verified === true;
  const displayName =
    typeof claims.name === 'string' && claims.name.trim()
      ? claims.name.trim()
      : email.split('@')[0] || 'DIU Student';

  const institutionalDomainMatch = isDiuInstitutionalEmail(email);

  return {
    sub,
    email,
    emailVerified,
    displayName,
    institutionalDomainMatch,
  };
}
