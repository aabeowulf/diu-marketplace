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

function extractClientIp(req: NextRequest): string {
  if (process.env.TRUSTED_PROXY === 'true') {
    const forwarded = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
    const realIp = req.headers.get('x-real-ip')?.trim();
    return forwarded || realIp || 'local';
  }
  if (process.env.NODE_ENV === 'test' && req.headers.get('x-enforce-rate-limit') === 'true') {
    const testIp = req.headers.get('x-real-ip')?.trim();
    if (testIp) return testIp;
  }
  const reqIp = (req as unknown as { ip?: string }).ip?.trim();
  return reqIp || 'local';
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
