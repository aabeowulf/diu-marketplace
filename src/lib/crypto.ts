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
