import net from 'node:net';
import { NextRequest } from 'next/server';
import { ApiException } from './errors';
import { getConfig } from './env';
import { checkRedisRateLimit } from './integrations/redis-rate-limit';

interface BucketEntry {
  count: number;
  resetAt: number;
}

const MAX_MEMORY_BUCKETS = 5000;
const buckets = new Map<string, BucketEntry>();

export type RateLimitProfile = 'public' | 'auth' | 'report' | 'contact_click' | 'admin';

function shouldBypassRateLimitInTests(req: NextRequest): boolean {
  return (
    process.env.NODE_ENV === 'test' &&
    req.headers.get('x-enforce-rate-limit') !== 'true'
  );
}

function getRateLimitRule(profile: RateLimitProfile): {
  max: number;
  windowMs: number;
  code: 'RATE_LIMITED' | 'REPORT_RATE_LIMITED';
} {
  const cfg = getConfig();
  const limits: Record<
    RateLimitProfile,
    { max: number; windowMs: number; code: 'RATE_LIMITED' | 'REPORT_RATE_LIMITED' }
  > = {
    public: { max: cfg.rateLimitPublicRpm, windowMs: 60_000, code: 'RATE_LIMITED' },
    auth: { max: cfg.rateLimitAuthRpm, windowMs: 60_000, code: 'RATE_LIMITED' },
    report: { max: 10, windowMs: 60_000, code: 'REPORT_RATE_LIMITED' },
    contact_click: { max: 30, windowMs: 60_000, code: 'RATE_LIMITED' },
    admin: { max: 60, windowMs: 60_000, code: 'RATE_LIMITED' },
  };
  return limits[profile];
}

function normalizeIpCandidate(raw: string | undefined | null): string | null {
  if (!raw) return null;
  let candidate = raw.trim();
  if (!candidate || candidate.length > 64) return null;

  // Handle "[2001:db8::1]:443"
  if (candidate.startsWith('[')) {
    const endBracket = candidate.indexOf(']');
    if (endBracket <= 1) return null;
    candidate = candidate.slice(1, endBracket);
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(candidate)) {
    // Handle "203.0.113.5:54321"
    candidate = candidate.slice(0, candidate.lastIndexOf(':'));
  }

  // Normalize IPv6-mapped IPv4 (::ffff:203.0.113.5)
  if (candidate.toLowerCase().startsWith('::ffff:')) {
    const mapped = candidate.slice(7);
    if (net.isIPv4(mapped)) {
      candidate = mapped;
    }
  }

  return net.isIP(candidate) !== 0 ? candidate : null;
}

function ipv4ToUint32(ip: string): number {
  return ip
    .split('.')
    .reduce((acc, octet) => ((acc << 8) | Number.parseInt(octet, 10)) >>> 0, 0);
}

function isIpAllowedByCidrs(ip: string, cidrs: string[]): boolean {
  if (cidrs.length === 0) return true;
  for (const entry of cidrs) {
    const [rawNet, rawPrefix] = entry.split('/');
    const normNet = normalizeIpCandidate(rawNet);
    if (!normNet) continue;
    if (!rawPrefix) {
      if (normNet === ip) return true;
      continue;
    }
    if (net.isIPv4(ip) && net.isIPv4(normNet)) {
      const prefix = Number.parseInt(rawPrefix, 10);
      if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) continue;
      const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
      if ((ipv4ToUint32(ip) & mask) === (ipv4ToUint32(normNet) & mask)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Extracts client IP safely without trusting arbitrary leftmost X-Forwarded-For spoofing.
 * When TRUSTED_PROXY=true, walks right-to-left using TRUSTED_PROXY_HOPS (so a client
 * prepending fake IPs to X-Forwarded-For cannot change the proxy-appended client slot).
 */
export function extractClientIp(req: NextRequest): string {
  const peerIp = normalizeIpCandidate((req as unknown as { ip?: string }).ip);

  if (process.env.TRUSTED_PROXY === 'true') {
    const rawHops = process.env.TRUSTED_PROXY_HOPS?.trim();
    const hops = rawHops ? Number.parseInt(rawHops, 10) : 1;
    if (!Number.isInteger(hops) || hops < 1 || hops > 10) {
      return peerIp ?? 'untrusted_proxy_client';
    }

    const cidrs = (process.env.TRUSTED_PROXY_CIDRS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (cidrs.length > 0 && (!peerIp || !isIpAllowedByCidrs(peerIp, cidrs))) {
      return peerIp ?? 'untrusted_proxy_client';
    }

    const headerMode = process.env.TRUSTED_PROXY_HEADER ?? 'x-forwarded-for';
    if (headerMode === 'cf-connecting-ip') {
      return normalizeIpCandidate(req.headers.get('cf-connecting-ip')) ?? peerIp ?? 'untrusted_proxy_client';
    }
    if (headerMode === 'x-real-ip') {
      return normalizeIpCandidate(req.headers.get('x-real-ip')) ?? peerIp ?? 'untrusted_proxy_client';
    }

    const rawXff = req.headers.get('x-forwarded-for');
    if (rawXff) {
      const chain = rawXff
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part.length > 0);
      if (chain.length >= hops) {
        const targetRaw = chain[chain.length - hops];
        const valid = normalizeIpCandidate(targetRaw);
        if (valid) return valid;
      }
    }

    return peerIp ?? 'untrusted_proxy_client';
  }

  if (process.env.NODE_ENV === 'test' && req.headers.get('x-enforce-rate-limit') === 'true') {
    const testIp = normalizeIpCandidate(req.headers.get('x-real-ip'));
    if (testIp) return testIp;
  }

  return peerIp ?? 'direct_unattributed';
}

function pruneMemoryBuckets(now: number): void {
  if (buckets.size < MAX_MEMORY_BUCKETS) return;
  for (const [k, entry] of buckets.entries()) {
    if (entry.resetAt <= now || buckets.size >= MAX_MEMORY_BUCKETS) {
      buckets.delete(k);
    }
    if (buckets.size < MAX_MEMORY_BUCKETS * 0.8) break;
  }
}

export function checkRateLimit(
  req: NextRequest,
  profile: RateLimitProfile,
  actorOrKey?: string
): void {
  if (shouldBypassRateLimitInTests(req)) return;

  const rule = getRateLimitRule(profile);
  const bucketKey = `${profile}:${actorOrKey ?? extractClientIp(req)}`;
  const now = Date.now();
  const existing = buckets.get(bucketKey);

  if (!existing || existing.resetAt <= now) {
    pruneMemoryBuckets(now);
    buckets.set(bucketKey, { count: 1, resetAt: now + rule.windowMs });
    return;
  }

  if (existing.count >= rule.max) {
    const retryAfter = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    throw new ApiException({
      status: 429,
      code: rule.code,
      message: 'Too many requests. Please wait before retrying.',
      retryable: true,
      retryAfterSeconds: retryAfter,
    });
  }

  existing.count += 1;
}

export async function checkRateLimitDistributed(
  req: NextRequest,
  profile: RateLimitProfile,
  actorOrKey?: string
): Promise<void> {
  if (shouldBypassRateLimitInTests(req)) return;

  const cfg = getConfig();
  if (cfg.rateLimitBackend === 'redis' && cfg.redisUrl) {
    const rule = getRateLimitRule(profile);
    const bucketKey = `${profile}:${actorOrKey ?? extractClientIp(req)}`;
    const res = await checkRedisRateLimit(bucketKey, rule.max, rule.windowMs);
    if (!res.allowed) {
      throw new ApiException({
        status: 429,
        code: rule.code,
        message: 'Too many requests. Please wait before retrying.',
        retryable: true,
        retryAfterSeconds: res.retryAfterSeconds,
      });
    }
    return;
  }

  checkRateLimit(req, profile, actorOrKey);
}
