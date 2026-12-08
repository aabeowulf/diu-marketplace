import crypto from 'node:crypto';
import { getConfig } from './env';
import { ApiException } from './errors';

const SCRYPT_KEYLEN = 64;
const SCRYPT_COST = 16384;

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, SCRYPT_KEYLEN, { N: SCRYPT_COST }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexKey] = parts;
  if (!salt || !hexKey || hexKey.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hexKey)) {
    return false;
  }
  const expected = Buffer.from(hexKey, 'hex');
  if (expected.length < 16) return false;
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, expected.length, { N: SCRYPT_COST }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function hmacSha256Hex(secret: string, value: string | Buffer): string {
  return crypto.createHmac('sha256', secret).update(value).digest('hex');
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function sha256Hex(value: string | Buffer): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function canonicalRequestFingerprint(method: string, path: string, body: unknown): string {
  const stableJson = JSON.stringify(sortKeysDeep(body ?? null));
  return sha256Hex(`${method.toUpperCase()}:${path}:${stableJson}`);
}

function sortKeysDeep(val: unknown): unknown {
  if (Array.isArray(val)) return val.map(sortKeysDeep);
  if (val && typeof val === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const k of Object.keys(val as Record<string, unknown>).sort()) {
      sorted[k] = sortKeysDeep((val as Record<string, unknown>)[k]);
    }
    return sorted;
  }
  return val;
}

/**
 * Integrity-protected opaque cursor bound to the operation/filter context (D-18 §8).
 */
export function signCursor(payload: Record<string, unknown>): string {
  const secret = getConfig().sessionSecret;
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyCursor<T extends Record<string, unknown>>(cursor: string): T | null {
  const dot = cursor.indexOf('.');
  if (dot <= 0) return null;
  const encoded = cursor.slice(0, dot);
  const sig = cursor.slice(dot + 1);
  if (!encoded || !sig) return null;
  const secret = getConfig().sessionSecret;
  const expected = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

export function makeEtag(version: number | bigint | string): string {
  return `"v${String(version)}"`;
}

export function parseIfMatchVersion(headerVal: string | null): bigint | null {
  if (!headerVal) return null;
  const cleaned = headerVal.trim().replace(/^W\//i, '').replace(/^"|"$/g, '');
  const numeric = cleaned.startsWith('v') ? cleaned.slice(1) : cleaned;
  if (!/^\d+$/.test(numeric)) return null;
  return BigInt(numeric);
}

export function requireValidIfMatchVersion(headerVal: string | null): bigint | null {
  if (headerVal === null) return null;
  const parsed = parseIfMatchVersion(headerVal);
  if (parsed === null) {
    throw new ApiException({
      status: 412,
      code: 'ETAG_MISMATCH',
      message: 'Invalid If-Match ETag header format.',
    });
  }
  return parsed;
}

function deriveScopedAesKey(purpose: string): Buffer {
  const secret = getConfig().sessionSecret;
  return Buffer.from(
    crypto.hkdfSync('sha256', Buffer.from(secret, 'utf8'), Buffer.from('diu-marketplace-v1', 'utf8'), Buffer.from(purpose, 'utf8'), 32)
  );
}

/**
 * Authenticates & encrypts sensitive short-lived payloads or MFA TOTP secrets via AES-256-GCM.
 */
export function sealJsonPayload(purpose: string, payload: Record<string, unknown>, ttlMs: number): string {
  const key = deriveScopedAesKey(purpose);
  const iv = crypto.randomBytes(12);
  const body = JSON.stringify({ ...payload, exp: Date.now() + ttlMs });
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(body, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${ciphertext.toString('base64url')}`;
}

export function unsealJsonPayload<T extends object>(purpose: string, token: string): (T & { exp: number }) | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0]!, 'base64url');
    const tag = Buffer.from(parts[1]!, 'base64url');
    const ciphertext = Buffer.from(parts[2]!, 'base64url');
    if (iv.length !== 12 || tag.length !== 16) return null;
    const key = deriveScopedAesKey(purpose);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(plain) as T & { exp?: unknown };
    if (typeof parsed.exp !== 'number' || Date.now() > parsed.exp) return null;
    return parsed as T & { exp: number };
  } catch {
    return null;
  }
}

export function encryptTotpSecret(base32Secret: string): string {
  const cleaned = base32Secret.replace(/=+$/g, '').replace(/\s+/g, '').toUpperCase();
  const key = deriveScopedAesKey('mfa-totp-secret');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(cleaned, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `totp_enc:v1:${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

export function decryptTotpSecret(storedRef: string): string | null {
  if (!storedRef) return null;
  if (storedRef.startsWith('totp:')) {
    return storedRef.slice(5);
  }
  if (!storedRef.startsWith('totp_enc:v1:')) {
    return null;
  }
  const parts = storedRef.split(':');
  if (parts.length !== 5) return null;
  try {
    const iv = Buffer.from(parts[2]!, 'hex');
    const tag = Buffer.from(parts[3]!, 'hex');
    const ciphertext = Buffer.from(parts[4]!, 'hex');
    if (iv.length !== 12 || tag.length !== 16) return null;
    const key = deriveScopedAesKey('mfa-totp-secret');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}
