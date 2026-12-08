import crypto from 'node:crypto';
import { getConfig } from '../env';
import { ApiException } from '../errors';
import { sealJsonPayload, sha256Hex, unsealJsonPayload } from '../crypto';
import { claimRedisKeyOnce } from './redis-rate-limit';
import { isDiuInstitutionalEmail } from '../auth/session';

export interface OidcJsonWebKey {
  kty: string;
  kid?: string;
  use?: string;
  alg?: string;
  n?: string;
  e?: string;
  crv?: string;
  x?: string;
  y?: string;
}

export interface OidcJwksDocument {
  keys: OidcJsonWebKey[];
}

export interface OidcTransactionState {
  state: string;
  nonce: string;
  codeVerifier: string;
  next: string;
}

const OIDC_TX_PURPOSE = 'diu-oidc-tx-v1';
const OIDC_JWKS_CACHE_TTL_MS = 5 * 60 * 1000;
const OIDC_JWKS_FORCE_REFRESH_COOLDOWN_MS = 5 * 1000;
const MAX_JWKS_CACHE_ENTRIES = 16;
const MAX_LOCAL_TX_REPLAY_ENTRIES = 4096;

interface CachedJwksEntry {
  doc: OidcJwksDocument;
  expiresAt: number;
  lastForcedRefreshAt: number;
}

const jwksCache = new Map<string, CachedJwksEntry>();
const consumedOidcTxMemory = new Map<string, number>();

export function clearOidcJwksCache(): void {
  jwksCache.clear();
}

export function clearConsumedOidcTxMemoryForTests(): void {
  consumedOidcTxMemory.clear();
}

export function createOidcTransactionToken(tx: OidcTransactionState, ttlMs = 10 * 60 * 1000): string {
  return sealJsonPayload(OIDC_TX_PURPOSE, { ...tx }, ttlMs);
}

export function verifyOidcTransactionToken(token: string): (OidcTransactionState & { exp: number }) | null {
  const unsealed = unsealJsonPayload<OidcTransactionState>(OIDC_TX_PURPOSE, token);
  if (
    !unsealed ||
    typeof unsealed.state !== 'string' ||
    typeof unsealed.nonce !== 'string' ||
    typeof unsealed.codeVerifier !== 'string' ||
    typeof unsealed.next !== 'string'
  ) {
    return null;
  }
  return unsealed;
}

/**
 * Atomically marks an OIDC callback transaction (state + nonce) as consumed so a
 * captured `diu_oidc_tx` cookie / authorization response cannot be replayed.
 */
export async function consumeOidcTransactionOnce(
  tx: Pick<OidcTransactionState, 'state' | 'nonce'> & { exp?: number }
): Promise<boolean> {
  const cfg = getConfig();
  const txDigest = sha256Hex(`${tx.state}:${tx.nonce}`);
  const remainingMs =
    typeof tx.exp === 'number' && Number.isFinite(tx.exp)
      ? Math.min(Math.max(10_000, tx.exp - Date.now()), 15 * 60 * 1000)
      : 10 * 60 * 1000;

  if (cfg.rateLimitBackend === 'redis' && cfg.redisUrl) {
    try {
      return await claimRedisKeyOnce(`diu:oidc:tx:${txDigest}`, remainingMs);
    } catch {
      throw new ApiException({
        status: 503,
        code: 'INTERNAL_ERROR',
        message: 'OIDC transaction verification backend temporarily unavailable.',
        retryable: true,
      });
    }
  }

  if (cfg.nodeEnv === 'production') {
    throw new ApiException({
      status: 503,
      code: 'INTERNAL_ERROR',
      message: 'OIDC transaction replay protection requires Redis in production.',
      retryable: true,
    });
  }

  const now = Date.now();
  for (const [k, expiresAt] of consumedOidcTxMemory.entries()) {
    if (expiresAt <= now) consumedOidcTxMemory.delete(k);
  }
  if (consumedOidcTxMemory.has(txDigest)) {
    return false;
  }
  if (consumedOidcTxMemory.size >= MAX_LOCAL_TX_REPLAY_ENTRIES) {
    const oldestKey = consumedOidcTxMemory.keys().next().value;
    if (oldestKey) consumedOidcTxMemory.delete(oldestKey);
  }
  consumedOidcTxMemory.set(txDigest, now + remainingMs);
  return true;
}

async function fetchOidcJwksInternal(
  jwksUri: string,
  opts?: { forceRefresh?: boolean }
): Promise<{ doc: OidcJwksDocument; fromCache: boolean }> {
  const parsed = new URL(jwksUri);
  if (parsed.protocol !== 'https:') {
    throw new ApiException({
      status: 503,
      code: 'ELIGIBILITY_SOURCE_UNAVAILABLE',
      message: 'OIDC JWKS URI must use HTTPS.',
    });
  }

  const now = Date.now();
  const cached = jwksCache.get(jwksUri);
  if (!opts?.forceRefresh && cached && cached.expiresAt > now) {
    return { doc: cached.doc, fromCache: true };
  }
  if (
    opts?.forceRefresh &&
    cached &&
    now - cached.lastForcedRefreshAt < OIDC_JWKS_FORCE_REFRESH_COOLDOWN_MS
  ) {
    return { doc: cached.doc, fromCache: true };
  }

  const res = await fetch(jwksUri, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    throw new ApiException({
      status: 503,
      code: 'ELIGIBILITY_SOURCE_UNAVAILABLE',
      message: `Unable to fetch OIDC JWKS (${res.status}).`,
    });
  }
  const doc = (await res.json()) as Partial<OidcJwksDocument>;
  if (!Array.isArray(doc.keys) || doc.keys.length === 0) {
    throw new ApiException({
      status: 503,
      code: 'ELIGIBILITY_SOURCE_UNAVAILABLE',
      message: 'OIDC JWKS contains no verification keys.',
    });
  }

  const normalized: OidcJwksDocument = { keys: doc.keys };
  if (!jwksCache.has(jwksUri) && jwksCache.size >= MAX_JWKS_CACHE_ENTRIES) {
    const oldest = jwksCache.keys().next().value;
    if (oldest) jwksCache.delete(oldest);
  }
  jwksCache.set(jwksUri, {
    doc: normalized,
    expiresAt: now + OIDC_JWKS_CACHE_TTL_MS,
    lastForcedRefreshAt: opts?.forceRefresh ? now : cached?.lastForcedRefreshAt ?? 0,
  });
  return { doc: normalized, fromCache: false };
}

export async function fetchOidcJwks(
  jwksUri: string,
  opts?: { forceRefresh?: boolean }
): Promise<OidcJwksDocument> {
  const { doc } = await fetchOidcJwksInternal(jwksUri, opts);
  return doc;
}

function selectVerificationKeys(
  jwks: OidcJwksDocument,
  kid: string | undefined,
  alg: string
): OidcJsonWebKey[] {
  const family = alg.startsWith('ES') ? 'EC' : 'RSA';
  return jwks.keys.filter((k) => {
    if (k.use && k.use !== 'sig') return false;
    if (k.kty !== family) return false;
    if (kid && k.kid && k.kid !== kid) return false;
    if (kid && !k.kid) return false;
    return true;
  });
}

function verifyJwsWithJwk(
  signingInput: string,
  signature: Buffer,
  alg: string,
  jwk: OidcJsonWebKey
): boolean {
  const hashMap: Record<string, string> = {
    RS256: 'RSA-SHA256',
    RS384: 'RSA-SHA384',
    RS512: 'RSA-SHA512',
    PS256: 'RSA-SHA256',
    PS384: 'RSA-SHA384',
    PS512: 'RSA-SHA512',
    ES256: 'SHA256',
    ES384: 'SHA384',
    ES512: 'SHA512',
  };
  const digest = hashMap[alg];
  if (!digest) return false;

  const publicKey = crypto.createPublicKey({
    key: jwk as unknown as crypto.JsonWebKey,
    format: 'jwk',
  });

  if (alg.startsWith('PS')) {
    return crypto.verify(
      digest,
      Buffer.from(signingInput, 'utf8'),
      {
        key: publicKey,
        padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
        saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST,
      },
      signature
    );
  }

  if (alg.startsWith('ES')) {
    return crypto.verify(
      digest,
      Buffer.from(signingInput, 'utf8'),
      { key: publicKey, dsaEncoding: 'ieee-p1363' },
      signature
    );
  }

  return crypto.verify(digest, Buffer.from(signingInput, 'utf8'), publicKey, signature);
}

/**
 * Cryptographically verifies an OIDC ID Token (JWKS signature, alg, iss, aud, azp, nonce, exp, nbf, sub).
 * Fails closed on any missing or invalid claim/signature without echoing raw token content.
 */
export async function verifyOidcIdToken(opts: {
  idToken: string;
  discovery: OidcDiscoveryDocument;
  clientId: string;
  expectedNonce: string;
  jwksOverride?: OidcJwksDocument;
}): Promise<Record<string, unknown>> {
  const segments = opts.idToken.split('.');
  if (segments.length !== 3) {
    throw new ApiException({
      status: 401,
      code: 'AUTH_REQUIRED',
      message: 'Invalid OIDC ID token format.',
    });
  }

  let header: { alg?: unknown; kid?: unknown };
  let claims: Record<string, unknown>;
  try {
    header = JSON.parse(Buffer.from(segments[0]!, 'base64url').toString('utf8'));
    claims = JSON.parse(Buffer.from(segments[1]!, 'base64url').toString('utf8'));
  } catch {
    throw new ApiException({
      status: 401,
      code: 'AUTH_REQUIRED',
      message: 'Malformed OIDC ID token encoding.',
    });
  }

  const alg = typeof header.alg === 'string' ? header.alg : '';
  const supportedAlgs = new Set(['RS256', 'RS384', 'RS512', 'PS256', 'PS384', 'PS512', 'ES256', 'ES384', 'ES512']);
  if (!supportedAlgs.has(alg)) {
    throw new ApiException({
      status: 401,
      code: 'AUTH_REQUIRED',
      message: 'Unsupported OIDC ID token signing algorithm.',
    });
  }

  const kid = typeof header.kid === 'string' ? header.kid : undefined;
  const sigBytes = Buffer.from(segments[2]!, 'base64url');
  const signingInput = `${segments[0]}.${segments[1]}`;

  const tryVerifyAgainstJwks = (jwks: OidcJwksDocument): boolean => {
    const candidates = selectVerificationKeys(jwks, kid, alg);
    for (const jwk of candidates) {
      try {
        if (verifyJwsWithJwk(signingInput, sigBytes, alg, jwk)) {
          return true;
        }
      } catch {
        // Try next matching candidate key
      }
    }
    return false;
  };

  let sigValid = false;
  if (opts.jwksOverride) {
    sigValid = tryVerifyAgainstJwks(opts.jwksOverride);
  } else {
    const initial = await fetchOidcJwksInternal(opts.discovery.jwks_uri);
    sigValid = tryVerifyAgainstJwks(initial.doc);
    // Support seamless IdP key rotation / unknown `kid`: force one cache-bypass JWKS refresh if served from cache
    if (!sigValid && initial.fromCache) {
      const refreshed = await fetchOidcJwksInternal(opts.discovery.jwks_uri, { forceRefresh: true });
      if (!refreshed.fromCache) {
        sigValid = tryVerifyAgainstJwks(refreshed.doc);
      }
    }
  }

  if (!sigValid) {
    throw new ApiException({
      status: 401,
      code: 'AUTH_REQUIRED',
      message: 'OIDC ID token signature verification failed.',
    });
  }

  const expectedIss = opts.discovery.issuer.replace(/\/$/, '');
  const actualIss = typeof claims.iss === 'string' ? claims.iss.replace(/\/$/, '') : '';
  if (!actualIss || actualIss !== expectedIss) {
    throw new ApiException({
      status: 401,
      code: 'AUTH_REQUIRED',
      message: 'OIDC token issuer mismatch.',
    });
  }

  const aud = claims.aud;
  const azpOk = claims.azp === undefined || (typeof claims.azp === 'string' && claims.azp === opts.clientId);
  const validAud =
    azpOk &&
    ((typeof aud === 'string' && aud === opts.clientId) ||
      (Array.isArray(aud) &&
        aud.includes(opts.clientId) &&
        (aud.length === 1 || claims.azp === opts.clientId)));
  if (!validAud) {
    throw new ApiException({
      status: 401,
      code: 'AUTH_REQUIRED',
      message: 'OIDC token audience mismatch.',
    });
  }

  const actualNonce = typeof claims.nonce === 'string' ? claims.nonce : '';
  const a = Buffer.from(actualNonce, 'utf8');
  const b = Buffer.from(opts.expectedNonce, 'utf8');
  if (!actualNonce || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new ApiException({
      status: 401,
      code: 'AUTH_REQUIRED',
      message: 'OIDC nonce mismatch.',
    });
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof claims.exp !== 'number' || !Number.isFinite(claims.exp) || claims.exp <= nowSec - 30) {
    throw new ApiException({
      status: 401,
      code: 'AUTH_REQUIRED',
      message: 'OIDC ID token has expired.',
    });
  }
  if (
    claims.nbf !== undefined &&
    (typeof claims.nbf !== 'number' || !Number.isFinite(claims.nbf) || claims.nbf > nowSec + 60)
  ) {
    throw new ApiException({
      status: 401,
      code: 'AUTH_REQUIRED',
      message: 'OIDC ID token is not valid yet.',
    });
  }
  if (
    claims.iat !== undefined &&
    (typeof claims.iat !== 'number' || !Number.isFinite(claims.iat) || claims.iat > nowSec + 60)
  ) {
    throw new ApiException({
      status: 401,
      code: 'AUTH_REQUIRED',
      message: 'OIDC ID token issue time is invalid.',
    });
  }
  if (typeof claims.sub !== 'string' || !claims.sub.trim() || claims.sub.length > 255) {
    throw new ApiException({
      status: 401,
      code: 'AUTH_REQUIRED',
      message: 'OIDC ID token subject claim is invalid.',
    });
  }

  return claims;
}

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
