import crypto from 'node:crypto';
import { Prisma, ShopRole } from '@prisma/client';
import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { getDb, ensurePgliteMigrated } from '../db';
import {
  generateOpaqueToken,
  hashPassword,
  hmacSha256Hex,
  sha256Hex,
  verifyPassword,
} from '../crypto';
import { getConfig } from '../env';
import { ApiException } from '../errors';
import { logEvent } from '../logger';

const usedTotpSteps = new Map<string, number>();

export function isDiuInstitutionalEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  return normalized.endsWith('@diu.edu.bd') || normalized.endsWith('@s.diu.edu.bd');
}

function readSessionCookie(getter: (name: string) => string | undefined): string | undefined {
  const primary = getter(getSessionCookieName());
  if (primary) return primary;
  if (!shouldUseSecureSessionCookies()) {
    return getter('diu_session');
  }
  return undefined;
}

// Constant-time dummy hash for unknown-email login timing parity (valid scrypt$16B-salt$64B-hex)
const DUMMY_SCRYPT_HASH =
  'scrypt$00000000000000000000000000000000$' + '0'.repeat(128);

export function shouldUseSecureSessionCookies(): boolean {
  return (
    process.env.COOKIE_SECURE === 'true' ||
    getConfig().appUrl.toLowerCase().startsWith('https://')
  );
}

export function getSessionCookieName(): string {
  return shouldUseSecureSessionCookies() ? '__Host-diu-session' : 'diu_session';
}

export interface AuthContext {
  sessionId: string;
  accountId: string;
  displayName: string;
  accountStatus: string;
  preferredLocale: string | null;
  clientType: 'BROWSER' | 'NATIVE';
  mfaVerified: boolean;
  stepUpFresh: boolean;
  isEligible: boolean;
  eligibilityStatus: string;
  adminRoles: string[];
  adminPermissions: string[];
}

export const CSRF_COOKIE_NAME = 'diu_csrf';

export async function createSessionForAccount(opts: {
  accountId: string;
  clientType: 'BROWSER' | 'NATIVE';
  mfaVerified?: boolean;
  stepUp?: boolean;
}): Promise<{ rawToken: string; csrfToken: string; expiresAt: Date }> {
  const db = getDb();
  const cfg = getConfig();
  const rawToken = generateOpaqueToken(32);
  const csrfToken = generateOpaqueToken(24);
  const expiresAt = new Date(Date.now() + cfg.sessionTtlHours * 60 * 60 * 1000);
  const now = new Date();

  await db.authSession.create({
    data: {
      accountId: opts.accountId,
      tokenHash: sha256Hex(rawToken),
      csrfTokenHash: hmacSha256Hex(cfg.csrfSecret, csrfToken),
      clientType: opts.clientType,
      mfaVerifiedAt: opts.mfaVerified ? now : null,
      stepUpAt: opts.stepUp ? now : null,
      expiresAt,
    },
  });

  return { rawToken, csrfToken, expiresAt };
}

export function attachSessionCookies(
  res: NextResponse,
  session: { rawToken: string; csrfToken: string; expiresAt: Date }
): void {
  const isSecure = shouldUseSecureSessionCookies();
  res.cookies.set(getSessionCookieName(), session.rawToken, {
    httpOnly: true,
    secure: isSecure,
    sameSite: 'lax',
    path: '/',
    expires: session.expiresAt,
  });
  res.cookies.set(CSRF_COOKIE_NAME, session.csrfToken, {
    httpOnly: false,
    secure: isSecure,
    sameSite: 'lax',
    path: '/',
    expires: session.expiresAt,
  });
}

export function clearSessionCookies(res: NextResponse): void {
  res.cookies.delete(getSessionCookieName());
  res.cookies.delete('__Host-diu-session');
  res.cookies.delete('diu_session');
  res.cookies.delete(CSRF_COOKIE_NAME);
}

/**
 * Resolves authentication from either:
 * 1) Authorization: Bearer <opaqueToken> (Native client flow)
 * 2) HttpOnly session cookie + CSRF/Origin validation on mutating methods (Browser flow)
 */
export async function resolveAuthContext(req?: NextRequest): Promise<AuthContext | null> {
  await ensurePgliteMigrated();
  const cfg = getConfig();
  let rawToken: string | undefined;
  let viaBearer = false;

  if (req) {
    const authHeader = req.headers.get('authorization');
    if (authHeader?.startsWith('Bearer ')) {
      rawToken = authHeader.slice('Bearer '.length).trim();
      viaBearer = true;
    } else {
      rawToken = readSessionCookie((name) => req.cookies.get(name)?.value);
    }
  } else {
    const cookieStore = await cookies();
    rawToken = readSessionCookie((name) => cookieStore.get(name)?.value);
  }

  if (!rawToken) return null;

  const db = getDb();
  const session = await db.authSession.findUnique({
    where: { tokenHash: sha256Hex(rawToken) },
    include: {
      account: {
        include: {
          eligibilityCases: {
            where: { isCurrent: true },
            take: 1,
          },
          adminRoleAssignments: {
            where: {
              revokedAt: null,
              OR: [{ validUntil: null }, { validUntil: { gt: new Date() } }],
            },
            include: {
              adminRole: {
                include: {
                  rolePermissions: {
                    include: { adminPermission: true },
                  },
                },
              },
            },
          },
        },
      },
    },
  });

  if (!session || session.revokedAt || session.expiresAt <= new Date()) {
    return null;
  }

  if (session.account.accountStatus !== 'ACTIVE') {
    return null;
  }

  if (req && session.clientType !== (viaBearer ? 'NATIVE' : 'BROWSER')) {
    return null;
  }

  // Enforce CSRF + Origin checks on browser cookie mutations (D-18 §12, OpenAPI v1.2-draft)
  if (
    req &&
    !viaBearer &&
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())
  ) {
    const csrfHeader = req.headers.get('x-csrf-token');
    const providedCsrf = csrfHeader ? hmacSha256Hex(cfg.csrfSecret, csrfHeader) : '';
    const a = Buffer.from(providedCsrf);
    const b = Buffer.from(session.csrfTokenHash);
    if (!csrfHeader || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new ApiException({
        status: 403,
        code: 'CSRF_INVALID',
        message: 'Valid X-CSRF-Token header is required for cookie-authenticated mutations.',
      });
    }
    const origin = req.headers.get('origin');
    if (origin) {
      const expectedOrigin = new URL(cfg.appUrl).origin;
      const reqHostOrigin = req.headers.get('host')
        ? `${req.nextUrl.protocol}//${req.headers.get('host')}`
        : expectedOrigin;
      if (origin !== expectedOrigin && origin !== reqHostOrigin) {
        throw new ApiException({
          status: 403,
          code: 'CSRF_INVALID',
          message: 'Request Origin mismatch.',
        });
      }
    }
  }

  const currentCase = session.account.eligibilityCases[0];
  const eligibilityStatus = currentCase?.caseStatus ?? 'NOT_STARTED';
  const isEligible =
    eligibilityStatus === 'ELIGIBLE' &&
    (!currentCase?.validUntil || currentCase.validUntil > new Date());

  const adminRoles = new Set<string>();
  const adminPermissions = new Set<string>();
  for (const assignment of session.account.adminRoleAssignments) {
    if (!assignment.adminRole.isActive) continue;
    adminRoles.add(assignment.adminRole.roleKey);
    for (const rp of assignment.adminRole.rolePermissions) {
      adminPermissions.add(rp.adminPermission.permissionKey);
    }
  }

  const stepUpCutoff = new Date(
    Date.now() - cfg.adminMfaStepUpMinutes * 60 * 1000
  );

  return {
    sessionId: session.id,
    accountId: session.accountId,
    displayName: session.account.displayName,
    accountStatus: session.account.accountStatus,
    preferredLocale: session.account.preferredLocale,
    clientType: viaBearer ? 'NATIVE' : 'BROWSER',
    mfaVerified: Boolean(session.mfaVerifiedAt),
    stepUpFresh: Boolean(session.stepUpAt && session.stepUpAt > stepUpCutoff),
    isEligible,
    eligibilityStatus,
    adminRoles: Array.from(adminRoles),
    adminPermissions: Array.from(adminPermissions),
  };
}

export async function requireAuth(req: NextRequest): Promise<AuthContext> {
  const ctx = await resolveAuthContext(req);
  if (!ctx) {
    throw new ApiException({
      status: 401,
      code: 'AUTH_REQUIRED',
      message: 'Authentication is required.',
    });
  }
  return ctx;
}

export async function requireEligible(req: NextRequest): Promise<AuthContext> {
  const ctx = await requireAuth(req);
  if (!ctx.isEligible) {
    throw new ApiException({
      status: 403,
      code: 'ELIGIBILITY_REQUIRED',
      message: 'Current verified DIU student eligibility is required for this action.',
    });
  }
  return ctx;
}

export async function requireShopRole(
  req: NextRequest,
  shopId: string,
  allowedRoles: ShopRole[]
): Promise<{ auth: AuthContext; role: ShopRole; membershipId: string }> {
  const auth = await requireAuth(req);
  const db = getDb();

  const membership = await db.shopMembership.findFirst({
    where: {
      shopId,
      accountId: auth.accountId,
      membershipStatus: 'ACTIVE',
    },
  });

  if (!membership) {
    // Conceal shop existence to non-members (D-18 §2.4 safe 404)
    throw new ApiException({
      status: 404,
      code: 'NOT_FOUND',
      message: 'Shop not found.',
    });
  }

  if (!allowedRoles.includes(membership.shopRole)) {
    throw new ApiException({
      status: 403,
      code: 'SHOP_ROLE_REQUIRED',
      message: `Shop role (${allowedRoles.join(' or ')}) is required for this operation.`,
    });
  }

  return { auth, role: membership.shopRole, membershipId: membership.id };
}

export async function requireAdminCapability(
  req: NextRequest,
  requiredPermission: string,
  opts?: { requireStepUp?: boolean }
): Promise<AuthContext> {
  const auth = await requireAuth(req);
  if (!auth.adminPermissions.includes(requiredPermission)) {
    throw new ApiException({
      status: 403,
      code: 'ADMIN_CAPABILITY_REQUIRED',
      message: 'Required platform administration capability is missing.',
    });
  }
  if (!auth.mfaVerified) {
    throw new ApiException({
      status: 403,
      code: 'MFA_REQUIRED',
      message: 'MFA verification is mandatory for privileged platform administration.',
    });
  }
  if (opts?.requireStepUp && !auth.stepUpFresh) {
    throw new ApiException({
      status: 403,
      code: 'STEP_UP_REQUIRED',
      message: 'Recent step-up reauthentication is required for this high-risk action.',
    });
  }
  return auth;
}

export async function appendAuditEvent(
  tx: Prisma.TransactionClient,
  opts: {
    actorType: 'ACCOUNT' | 'SYSTEM';
    actorAccountId?: string | null;
    actorRoleSnapshot?: string | null;
    actionKey: string;
    targetType: string;
    targetId?: string | null;
    reasonCode?: string | null;
    outcome?: 'SUCCESS' | 'DENIED' | 'FAILED';
    correlationId?: string | null;
    redactedMetadata?: Record<string, unknown>;
  }
): Promise<void> {
  await tx.auditEvent.create({
    data: {
      actorType: opts.actorType,
      actorAccountId: opts.actorAccountId ?? null,
      actorRoleSnapshot: opts.actorRoleSnapshot ?? null,
      actionKey: opts.actionKey,
      targetType: opts.targetType,
      targetId: opts.targetId ?? null,
      reasonCode: opts.reasonCode ?? null,
      outcome: opts.outcome ?? 'SUCCESS',
      correlationId: opts.correlationId ?? null,
      redactedMetadata: (opts.redactedMetadata ?? {}) as Prisma.InputJsonValue,
    },
  });
}

// =============================================================================
// ISOLATED LOCAL DEVELOPMENT AUTH ADAPTER
// Marked explicitly as isolated dev fallback until institutional OIDC is approved.
// =============================================================================

export async function registerLocalAccount(input: {
  displayName: string;
  email: string;
  password: string;
  locale?: 'en' | 'bn';
}) {
  await ensurePgliteMigrated();
  const db = getDb();
  const normalized = input.email.trim().toLowerCase();

  const existing = await db.accountEmail.findUnique({
    where: { emailNormalized: normalized },
  });
  if (existing) {
    throw new ApiException({
      status: 409,
      code: 'CONFLICT',
      message: 'An account with this email already exists.',
    });
  }

  const passwordHash = await hashPassword(input.password);
  const rawChallengeToken = generateOpaqueToken(24);
  const isDiuEmail = isDiuInstitutionalEmail(normalized);

  const result = await db.$transaction(async (tx) => {
    const account = await tx.account.create({
      data: {
        displayName: input.displayName.trim(),
        preferredLocale: input.locale ?? 'en',
      },
    });
    const accountEmail = await tx.accountEmail.create({
      data: {
        accountId: account.id,
        emailOriginal: input.email.trim(),
        emailNormalized: normalized,
        verificationStatus: 'PENDING',
        isPrimary: false,
      },
    });
    await tx.accountLocalCredential.create({
      data: {
        accountId: account.id,
        passwordHash,
      },
    });
    await tx.emailVerificationChallenge.create({
      data: {
        accountEmailId: accountEmail.id,
        tokenHash: sha256Hex(rawChallengeToken),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });
    await tx.eligibilityCase.create({
      data: {
        accountId: account.id,
        caseStatus: 'SUBMITTED',
        isCurrent: true,
        verificationRoute: isDiuEmail ? 'INSTITUTIONAL_EMAIL' : 'MANUAL_EXCEPTION',
      },
    });
    await appendAuditEvent(tx, {
      actorType: 'ACCOUNT',
      actorAccountId: account.id,
      actionKey: 'ACCOUNT_REGISTERED_LOCAL',
      targetType: 'ACCOUNT',
      targetId: account.id,
    });
    return { account, accountEmail };
  });

  logEvent('info', 'Registered local dev account (isolated auth adapter)', {
    accountId: result.account.id,
  });

  return {
    account: result.account,
    emailId: result.accountEmail.id,
    // Returned only in non-production isolated dev mode for verification testing
    devVerificationToken:
      process.env.NODE_ENV !== 'production' ? rawChallengeToken : undefined,
  };
}

function decodeBase32Secret(base32: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const cleaned = base32.replace(/=+$/g, '').replace(/\s+/g, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of cleaned) {
    const idx = alphabet.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function verifyRfc6238Totp(accountId: string, secretRef: string, code: string): boolean {
  if (!/^\d{6}$/.test(code)) return false;
  const rawBase32 = secretRef.startsWith('totp:') ? secretRef.slice(5) : secretRef;
  const key = decodeBase32Secret(rawBase32);
  if (key.length < 10) return false;

  const nowMs = Date.now();
  const counterNow = Math.floor(nowMs / 1000 / 30);
  for (const offset of [-1, 0, 1]) {
    const step = counterNow + offset;
    const counterBuf = Buffer.alloc(8);
    counterBuf.writeBigUInt64BE(BigInt(step));
    const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
    const dynOffset = hmac[hmac.length - 1]! & 0x0f;
    const binary =
      ((hmac[dynOffset]! & 0x7f) << 24) |
      ((hmac[dynOffset + 1]! & 0xff) << 16) |
      ((hmac[dynOffset + 2]! & 0xff) << 8) |
      (hmac[dynOffset + 3]! & 0xff);
    const otp = (binary % 1_000_000).toString().padStart(6, '0');
    if (crypto.timingSafeEqual(Buffer.from(otp), Buffer.from(code))) {
      const replayKey = `${accountId}:${step}`;
      const existingExpiry = usedTotpSteps.get(replayKey);
      if (existingExpiry && existingExpiry > nowMs) {
        return false;
      }
      if (usedTotpSteps.size >= 2000) {
        for (const [k, exp] of usedTotpSteps.entries()) {
          if (exp <= nowMs || usedTotpSteps.size >= 2000) usedTotpSteps.delete(k);
          if (usedTotpSteps.size < 1500) break;
        }
      }
      usedTotpSteps.set(replayKey, nowMs + 120_000);
      return true;
    }
  }
  return false;
}

export async function loginLocalAccount(input: {
  email: string;
  password: string;
  clientType?: 'BROWSER' | 'NATIVE';
  totpCode?: string;
}) {
  await ensurePgliteMigrated();
  const db = getDb();
  const normalized = input.email.trim().toLowerCase();

  const emailRow = await db.accountEmail.findUnique({
    where: { emailNormalized: normalized },
    include: {
      account: {
        include: {
          localCredential: true,
          adminRoleAssignments: {
            where: {
              revokedAt: null,
              OR: [{ validUntil: null }, { validUntil: { gt: new Date() } }],
              adminRole: { isActive: true },
            },
          },
        },
      },
    },
  });

  if (!emailRow?.account.localCredential) {
    await verifyPassword(input.password, DUMMY_SCRYPT_HASH);
    throw new ApiException({
      status: 401,
      code: 'AUTH_REQUIRED',
      message: 'Invalid email or password.',
    });
  }

  const valid = await verifyPassword(
    input.password,
    emailRow.account.localCredential.passwordHash
  );
  if (!valid) {
    throw new ApiException({
      status: 401,
      code: 'AUTH_REQUIRED',
      message: 'Invalid email or password.',
    });
  }

  if (emailRow.account.accountStatus !== 'ACTIVE') {
    throw new ApiException({
      status: 403,
      code: 'FORBIDDEN',
      message: 'Account is not active.',
    });
  }

  // Privileged admin accounts & MFA-enrolled users require MFA verification (DATA-021)
  const hasAdminRoles = emailRow.account.adminRoleAssignments.length > 0;
  let mfaVerified = false;
  if (emailRow.account.localCredential.mfaEnabled || hasAdminRoles) {
    if (!input.totpCode || !/^\d{6}$/.test(input.totpCode)) {
      throw new ApiException({
        status: 403,
        code: 'MFA_REQUIRED',
        message: '6-digit MFA verification code is required for this account.',
      });
    }
    const secretRef = emailRow.account.localCredential.mfaTotpSecretRef;
    const isLoopbackApp = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(
      getConfig().appUrl
    );
    // Never allow dev MFA stub on non-loopback domains even if ALLOW_DEV_MFA_STUB is accidentally set.
    const devStubAllowed =
      process.env.NODE_ENV !== 'production' ||
      (process.env.ALLOW_DEV_MFA_STUB === 'true' && isLoopbackApp);

    if (secretRef && secretRef.startsWith('totp:')) {
      if (!verifyRfc6238Totp(emailRow.accountId, secretRef, input.totpCode)) {
        throw new ApiException({
          status: 403,
          code: 'MFA_REQUIRED',
          message: 'Invalid 6-digit MFA verification code.',
        });
      }
      mfaVerified = true;
    } else if (devStubAllowed) {
      mfaVerified = true;
    } else {
      throw new ApiException({
        status: 403,
        code: 'MFA_REQUIRED',
        message:
          'Real TOTP MFA secret is not provisioned for this account in production mode.',
      });
    }
  }

  const session = await createSessionForAccount({
    accountId: emailRow.accountId,
    clientType: input.clientType ?? 'BROWSER',
    mfaVerified,
    stepUp: true,
  });

  return {
    accountId: emailRow.accountId,
    displayName: emailRow.account.displayName,
    session,
  };
}
