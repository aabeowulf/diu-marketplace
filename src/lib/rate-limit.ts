import { NextRequest } from 'next/server';
import { ApiException } from './errors';
import { getConfig } from './env';
import { checkRedisRateLimit } from './integrations/redis-rate-limit';

interface BucketEntry {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, BucketEntry>();

export type RateLimitProfile = 'public' | 'auth' | 'report' | 'contact_click' | 'admin';

export function checkRateLimit(
  req: NextRequest,
  profile: RateLimitProfile,
  actorOrKey?: string
): void {
  // Allow automated test harnesses to test normal journeys without hitting IP throttle
  // unless explicitly testing rate limit behavior via x-enforce-rate-limit header.
  if (
    process.env.NODE_ENV === 'test' &&
    req.headers.get('x-enforce-rate-limit') !== 'true'
  ) {
    return;
  }

  const cfg = getConfig();
  const limits: Record<RateLimitProfile, { max: number; windowMs: number; code: 'RATE_LIMITED' | 'REPORT_RATE_LIMITED' }> = {
    public: { max: cfg.rateLimitPublicRpm, windowMs: 60_000, code: 'RATE_LIMITED' },
    auth: { max: cfg.rateLimitAuthRpm, windowMs: 60_000, code: 'RATE_LIMITED' },
    report: { max: 10, windowMs: 60_000, code: 'REPORT_RATE_LIMITED' },
    contact_click: { max: 30, windowMs: 60_000, code: 'RATE_LIMITED' },
    admin: { max: 60, windowMs: 60_000, code: 'RATE_LIMITED' },
  };

  const rule = limits[profile];
  const ip =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    req.headers.get('x-real-ip') ??
    'local';
  const bucketKey = `${profile}:${actorOrKey ?? ip}`;
  const now = Date.now();
  const existing = buckets.get(bucketKey);

  if (!existing || existing.resetAt <= now) {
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
  if (
    process.env.NODE_ENV === 'test' &&
    req.headers.get('x-enforce-rate-limit') !== 'true'
  ) {
    return;
  }

  const cfg = getConfig();
  if (cfg.rateLimitBackend === 'redis' && cfg.redisUrl) {
    const limits: Record<RateLimitProfile, { max: number; windowMs: number; code: 'RATE_LIMITED' | 'REPORT_RATE_LIMITED' }> = {
      public: { max: cfg.rateLimitPublicRpm, windowMs: 60_000, code: 'RATE_LIMITED' },
      auth: { max: cfg.rateLimitAuthRpm, windowMs: 60_000, code: 'RATE_LIMITED' },
      report: { max: 10, windowMs: 60_000, code: 'REPORT_RATE_LIMITED' },
      contact_click: { max: 30, windowMs: 60_000, code: 'RATE_LIMITED' },
      admin: { max: 60, windowMs: 60_000, code: 'RATE_LIMITED' },
    };
    const rule = limits[profile];
    const ip =
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
      req.headers.get('x-real-ip') ??
      'local';
    const bucketKey = `${profile}:${actorOrKey ?? ip}`;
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

export function resetRateLimitBuckets(): void {
  buckets.clear();
}
