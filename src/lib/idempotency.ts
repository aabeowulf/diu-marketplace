import { Prisma } from '@prisma/client';
import { NextRequest } from 'next/server';
import { getDb } from './db';
import { canonicalRequestFingerprint, sha256Hex } from './crypto';
import { ApiException } from './errors';

export interface IdempotencyCheckResult {
  replayed: boolean;
  existingStatus?: number;
  existingResourceType?: string | null;
  existingResourceId?: string | null;
  commitRecord?: (
    tx: Prisma.TransactionClient,
    result: { statusCode: number; resourceType?: string; resourceId?: string }
  ) => Promise<void>;
}

/**
 * Enforces D-18 §9 Idempotency-Key semantics backed by T50 (ApiIdempotencyRecord).
 * - Never persists raw caller key; stores SHA-256 hash.
 * - Same key + same canonical request fingerprint -> replay.
 * - Same key + different body -> 409 IDEMPOTENCY_KEY_REUSED.
 */
export async function checkIdempotency(opts: {
  req: NextRequest;
  operationKey: string;
  accountId: string | null;
  body: unknown;
  required?: boolean;
}): Promise<IdempotencyCheckResult> {
  const rawKey = opts.req.headers.get('idempotency-key');
  if (!rawKey || rawKey.trim().length < 8) {
    if (opts.required) {
      throw new ApiException({
        status: 400,
        code: 'IDEMPOTENCY_KEY_REQUIRED',
        message: 'Idempotency-Key header (minimum 8 characters) is required for this operation.',
      });
    }
    return { replayed: false };
  }

  if (opts.accountId === null) {
    // Avoid cross-visitor collisions on unauthenticated endpoints where no account boundary exists.
    return { replayed: false };
  }

  const keyHash = sha256Hex(rawKey.trim());
  const fingerprint = canonicalRequestFingerprint(
    opts.req.method,
    opts.operationKey,
    opts.body
  );

  const db = getDb();
  const now = new Date();
  const existing = await db.apiIdempotencyRecord.findFirst({
    where: {
      accountId: opts.accountId,
      operationKey: opts.operationKey,
      idempotencyKeyHash: keyHash,
    },
  });

  if (existing) {
    if (existing.expiresAt <= now) {
      await db.apiIdempotencyRecord.deleteMany({
        where: { id: existing.id, expiresAt: { lte: now } },
      });
    } else {
      if (existing.requestFingerprint !== fingerprint) {
        throw new ApiException({
          status: 409,
          code: 'IDEMPOTENCY_KEY_REUSED',
          message: 'Idempotency-Key was already used with a different request payload.',
        });
      }
      return {
        replayed: true,
        existingStatus: existing.responseStatusCode ?? 200,
        existingResourceType: existing.resultResourceType,
        existingResourceId: existing.resultResourceId,
      };
    }
  }

  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  return {
    replayed: false,
    commitRecord: async (tx, result) => {
      await tx.apiIdempotencyRecord.deleteMany({
        where: {
          accountId: opts.accountId,
          operationKey: opts.operationKey,
          idempotencyKeyHash: keyHash,
          expiresAt: { lte: new Date() },
        },
      });
      await tx.apiIdempotencyRecord.create({
        data: {
          accountId: opts.accountId,
          operationKey: opts.operationKey,
          idempotencyKeyHash: keyHash,
          requestFingerprint: fingerprint,
          responseStatusCode: result.statusCode,
          resultResourceType: result.resourceType ?? null,
          resultResourceId: result.resourceId ?? null,
          expiresAt,
        },
      });
    },
  };
}
