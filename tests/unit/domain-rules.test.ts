import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import yaml from 'js-yaml';
import { NextRequest } from 'next/server';
import { hashPassword, requireValidIfMatchVersion, signCursor, verifyCursor, verifyPassword } from '../../src/lib/crypto';
import { parseStrictJson } from '../../src/lib/envelope';
import { getConfig, validateProductionEnvironment } from '../../src/lib/env';
import { ApiException } from '../../src/lib/errors';
import { redactObject } from '../../src/lib/logger';
import {
  canTransitionShopStatus,
  computeDiscoveryEligibility,
  mapD16StatusToD17Concept,
} from '../../src/domain/shop/lifecycle';
import {
  CreateProductRequestSchema,
  CreateShopInvitationRequestSchema,
  SetShopPublicLocationRequestSchema,
} from '../../src/lib/validation/schemas';
import { detectImageSignature } from '../../src/domain/media/pipeline';
import { computeNextRetryAt, isPermanentOutboxError } from '../../src/domain/outbox/worker';
import { extractClientIp } from '../../src/lib/rate-limit';

describe('Domain Security, Validation & State Rules', () => {
  it('hashes and verifies passwords using scrypt without plaintext storage', async () => {
    const hash = await hashPassword('CampusSecret#2026');
    assert.equal(hash.startsWith('scrypt$'), true);
    assert.equal(await verifyPassword('CampusSecret#2026', hash), true);
    assert.equal(await verifyPassword('WrongPassword', hash), false);
  });

  it('signs and detects tampering on opaque pagination cursors', () => {
    const cursor = signCursor({ scope: 'listPublicShops', offset: 20 });
    assert.deepEqual(verifyCursor<{ scope: string; offset: number }>(cursor), {
      scope: 'listPublicShops',
      offset: 20,
    });
    const tampered = cursor.slice(0, -3) + 'xxx';
    assert.equal(verifyCursor(tampered), null);
  });

  it('reconciles D-16 ShopStatus with D-17 conceptual states without dropping SUSPENDED (GAP-20)', () => {
    assert.equal(mapD16StatusToD17Concept('PUBLISHED'), 'Active');
    assert.equal(mapD16StatusToD17Concept('SUSPENDED'), 'Suspended (Restricted)');
    assert.equal(canTransitionShopStatus('DRAFT', 'PUBLISHED'), true);
    assert.equal(canTransitionShopStatus('PERMANENTLY_DELETED', 'PUBLISHED'), false);
    assert.equal(
      computeDiscoveryEligibility({ shopStatus: 'PUBLISHED', publishedProductCount: 0 }),
      false
    );
    assert.equal(
      computeDiscoveryEligibility({ shopStatus: 'PUBLISHED', publishedProductCount: 1 }),
      true
    );
    assert.equal(
      computeDiscoveryEligibility({ shopStatus: 'SUSPENDED', publishedProductCount: 5 }),
      false
    );
  });

  it('enforces strict product pricing invariants (DATA-015 & DATA-016) and rejects stock fields', () => {
    const catId = '11111111-1111-4111-8111-111111111111';
    assert.equal(
      CreateProductRequestSchema.safeParse({
        title: 'Test Item',
        categoryId: catId,
        priceMode: 'FIXED_PRICE',
      }).success,
      false
    );
    assert.equal(
      CreateProductRequestSchema.safeParse({
        title: 'Test Item',
        categoryId: catId,
        priceMode: 'PRICE_ON_REQUEST',
        price: '100.00',
      }).success,
      false
    );
    assert.equal(
      CreateProductRequestSchema.safeParse({
        title: 'Test Item',
        categoryId: catId,
        priceMode: 'FIXED_PRICE',
        price: '500.00',
        stockQuantity: 10,
      }).success,
      false
    );
  });

  it('blocks residential apartment numbers in public location and client expiresAt in invitations (GAP-06)', () => {
    assert.equal(
      SetShopPublicLocationRequestSchema.safeParse({
        locationType: 'PUBLIC_PICKUP_LANDMARK',
        label: 'Apartment 4B, Road 12',
      }).success,
      false
    );
    assert.equal(
      CreateShopInvitationRequestSchema.safeParse({
        email: 'peer@diu.edu.bd',
        role: 'EDITOR',
        expiresAt: '2030-01-01T00:00:00Z',
      }).success,
      false
    );
  });

  it('validates real image magic bytes and rejects non-image payloads', () => {
    const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
    assert.equal(detectImageSignature(pngSig).mime, 'image/png');
    assert.equal(
      detectImageSignature(Buffer.from('<svg><script>alert(1)</script></svg>')).mime,
      null
    );
  });

  it('implements all 89 operations defined in OpenAPI v1.2-draft', () => {
    const spec = yaml.load(
      fs.readFileSync(path.resolve(process.cwd(), 'DIU_Marketplace_API_Contract_OpenAPI_v1.2-draft.yaml'), 'utf8')
    ) as { paths: Record<string, Record<string, unknown>> };

    const expected: string[] = [];
    for (const [p, ops] of Object.entries(spec.paths)) {
      for (const m of Object.keys(ops)) {
        if (['get', 'post', 'put', 'patch', 'delete'].includes(m.toLowerCase())) {
          expected.push(`${m.toUpperCase()} ${p}`);
        }
      }
    }

    const walk = (dir: string, prefix = ''): string[] => {
      const routes: string[] = [];
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) routes.push(...walk(full, `${prefix}/${ent.name}`));
        else if (ent.name === 'route.ts') {
          const code = fs.readFileSync(full, 'utf8');
          const norm = (prefix || '/').replace(/\[([^\]]+)\]/g, '{$1}');
          for (const m of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
            if (new RegExp(`export\\s+async\\s+function\\s+${m}\\b`).test(code)) {
              routes.push(`${m} ${norm}`);
            }
          }
        }
      }
      return routes;
    };

    const normalize = (s: string) => s.replace(/\{[^}]+\}/g, '{param}');
    const implemented = new Set(walk(path.resolve(process.cwd(), 'src/app/api/v1')).map(normalize));
    const missing = expected.filter((op) => !implemented.has(normalize(op)));
    assert.equal(expected.length, 89);
    assert.deepEqual(missing, []);
  });

  it('rejects missing security secrets when NODE_ENV is production', () => {
    const prevEnv = process.env.NODE_ENV;
    const prevSess = process.env.SESSION_SECRET;
    const prevCsrf = process.env.CSRF_SECRET;
    try {
      Object.assign(process.env, { NODE_ENV: 'production' });
      delete process.env.SESSION_SECRET;
      delete process.env.CSRF_SECRET;
      assert.throws(() => getConfig(), /Missing required security environment variable/);
    } finally {
      Object.assign(process.env, { NODE_ENV: prevEnv });
      if (prevSess !== undefined) process.env.SESSION_SECRET = prevSess;
      if (prevCsrf !== undefined) process.env.CSRF_SECRET = prevCsrf;
    }
  });

  it('rejects staging defaults in validateProductionEnvironment and redacts secrets in logs', () => {
    const prev = {
      NODE_ENV: process.env.NODE_ENV,
      USE_PGLITE: process.env.USE_PGLITE,
      APP_URL: process.env.APP_URL,
      SESSION_SECRET: process.env.SESSION_SECRET,
      CSRF_SECRET: process.env.CSRF_SECRET,
      ALLOW_DEV_MFA_STUB: process.env.ALLOW_DEV_MFA_STUB,
    };
    try {
      Object.assign(process.env, {
        NODE_ENV: 'production',
        USE_PGLITE: 'true',
        APP_URL: 'http://example.invalid',
        SESSION_SECRET: 'staging-only-session-secret-0123456789',
        CSRF_SECRET: 'staging-only-csrf-secret-0123456789',
        ALLOW_DEV_MFA_STUB: 'true',
      });
      const check = validateProductionEnvironment();
      assert.equal(check.valid, false);
      assert.ok(check.errors.some((e) => e.includes('ALLOW_DEV_MFA_STUB')));
      assert.ok(check.errors.some((e) => e.includes('USE_PGLITE')));
      assert.ok(check.errors.some((e) => e.includes('SESSION_SECRET')));
    } finally {
      Object.entries(prev).forEach(([k, v]) => {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      });
    }

    const redacted = redactObject({
      accountId: 'acc-1',
      passwordHash: 'secret-hash',
      mfaTotpSecretRef: 'totp:BASE32',
      smtpPass: 'smtp-secret',
      s3SecretAccessKey: 's3-secret',
      bearerToken: 'tok-123',
      safeLabel: 'DIU Tech Corner',
    });
    assert.equal(redacted.accountId, 'acc-1');
    assert.equal(redacted.safeLabel, 'DIU Tech Corner');
    assert.equal(redacted.passwordHash, '[REDACTED]');
    assert.equal(redacted.mfaTotpSecretRef, '[REDACTED]');
    assert.equal(redacted.smtpPass, '[REDACTED]');
    assert.equal(redacted.s3SecretAccessKey, '[REDACTED]');
    assert.equal(redacted.bearerToken, '[REDACTED]');
  });

  it('rejects malformed password hashes, invalid If-Match headers, oversized JSON bodies, and unsafe prod configs', async () => {
    // Malformed scrypt hashes with non-hex or <16-byte keys must fail closed (never zero-byte timingSafeEqual pass)
    assert.equal(await verifyPassword('anything', 'scrypt$salt$zz'), false);
    assert.equal(await verifyPassword('anything', 'scrypt$salt$00'), false);
    assert.equal(await verifyPassword('', 'scrypt$salt$00'), false);

    // Invalid If-Match header format must fail closed with 412
    assert.equal(requireValidIfMatchVersion(null), null);
    assert.equal(requireValidIfMatchVersion('"v3"'), BigInt(3));
    assert.throws(
      () => requireValidIfMatchVersion('not-a-version'),
      (err: unknown) => err instanceof ApiException && err.status === 412 && err.code === 'ETAG_MISMATCH'
    );

    // redactObject handles circular references and scrubs embedded credentials/bearer tokens in error strings
    const circular: Record<string, unknown> = {
      msg: 'Failed connecting to https://admin:supersecret@db.internal:5432/app with Bearer tok_secret_123',
    };
    circular.self = circular;
    const scrubbed = redactObject(circular);
    assert.deepEqual(scrubbed.self, { circular: '[Circular]' });
    assert.equal(String(scrubbed.msg).includes('supersecret'), false);
    assert.equal(String(scrubbed.msg).includes('tok_secret_123'), false);

    // Streaming >128 KB JSON payload without Content-Length must reject 413
    const largePayload = JSON.stringify({ data: 'x'.repeat(140_000) });
    const streamReq = new NextRequest(new URL('http://localhost:3000/api/v1/shops'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(largePayload));
          controller.close();
        },
      }),
      duplex: 'half',
    } as unknown as ConstructorParameters<typeof NextRequest>[1]);
    await assert.rejects(
      () => parseStrictJson(streamReq),
      (err: unknown) => err instanceof ApiException && err.status === 413
    );

    // validateProductionEnvironment enforces S3 secret, CLAMAV_HOST, SMTP creds, and OIDC config when enabled
    const envKeys = [
      'NODE_ENV',
      'USE_PGLITE',
      'DATABASE_URL',
      'APP_URL',
      'SESSION_SECRET',
      'CSRF_SECRET',
      'RATE_LIMIT_BACKEND',
      'REDIS_URL',
      'MEDIA_STORAGE_BACKEND',
      'S3_ENDPOINT',
      'S3_ACCESS_KEY_ID',
      'S3_SECRET_ACCESS_KEY',
      'MEDIA_SCANNER_MODE',
      'CLAMAV_HOST',
      'EMAIL_ADAPTER_MODE',
      'SMTP_HOST',
      'SMTP_USER',
      'SMTP_PASS',
      'DIU_OIDC_ENABLED',
      'DIU_OIDC_ISSUER',
      'DIU_OIDC_CLIENT_ID',
      'DIU_OIDC_CLIENT_SECRET',
      'DIU_OIDC_REDIRECT_URI',
    ] as const;
    const backup = Object.fromEntries(envKeys.map((k) => [k, process.env[k]]));
    try {
      Object.assign(process.env, {
        NODE_ENV: 'production',
        USE_PGLITE: 'false',
        DATABASE_URL: 'postgresql://prod:prod@db.campus.local:5432/diu?sslmode=require',
        APP_URL: 'https://marketplace.diu.edu.bd',
        SESSION_SECRET: 'a'.repeat(32),
        CSRF_SECRET: 'b'.repeat(32),
        RATE_LIMIT_BACKEND: 'redis',
        REDIS_URL: 'rediss://redis.campus.local:6379',
        MEDIA_STORAGE_BACKEND: 's3',
        S3_ENDPOINT: 'https://s3.campus.local',
        S3_ACCESS_KEY_ID: 'prod-access-key',
        S3_SECRET_ACCESS_KEY: 'diu_staging_minio_secret_key',
        MEDIA_SCANNER_MODE: 'clamav',
        EMAIL_ADAPTER_MODE: 'smtp',
        SMTP_HOST: 'smtp.diu.edu.bd',
        SMTP_USER: 'mailer',
        SMTP_PASS: 'staging-only-smtp-pass',
        DIU_OIDC_ENABLED: 'true',
        DIU_OIDC_ISSUER: 'http://insecure.example.invalid',
        DIU_OIDC_CLIENT_ID: '',
        DIU_OIDC_CLIENT_SECRET: '',
        DIU_OIDC_REDIRECT_URI: 'http://insecure.example.invalid/cb',
      });
      delete process.env.CLAMAV_HOST;
      const check = validateProductionEnvironment();
      assert.equal(check.valid, false);
      assert.ok(check.errors.some((e) => e.includes('S3_SECRET_ACCESS_KEY')));
      assert.ok(check.errors.some((e) => e.includes('CLAMAV_HOST')));
      assert.ok(check.errors.some((e) => e.includes('SMTP_USER and SMTP_PASS')));
      assert.ok(check.errors.some((e) => e.includes('DIU_OIDC_ISSUER')));
      assert.ok(check.errors.some((e) => e.includes('DIU_OIDC_CLIENT_ID')));

      // F-01: TRUSTED_PROXY=true requires explicit TRUSTED_PROXY_HOPS & valid header
      process.env.TRUSTED_PROXY = 'true';
      process.env.TRUSTED_PROXY_HOPS = '0';
      process.env.TRUSTED_PROXY_HEADER = 'x-evil-header';
      const proxyCheck = validateProductionEnvironment();
      assert.equal(proxyCheck.valid, false);
      assert.ok(proxyCheck.errors.some((e) => e.includes('TRUSTED_PROXY_HOPS')));
      assert.ok(proxyCheck.errors.some((e) => e.includes('TRUSTED_PROXY_HEADER')));

      // F-01: unit verification of extractClientIp right-to-left hop peeling
      process.env.TRUSTED_PROXY = 'true';
      process.env.TRUSTED_PROXY_HOPS = '2';
      process.env.TRUSTED_PROXY_HEADER = 'x-forwarded-for';
      delete process.env.TRUSTED_PROXY_CIDRS;
      const peeled = extractClientIp(
        new NextRequest(new URL('http://localhost:3000/api/v1/health'), {
          headers: { 'x-forwarded-for': 'spoofed.ip, 203.0.113.9, 10.0.0.5' },
        })
      );
      assert.equal(peeled, '203.0.113.9');
    } finally {
      delete process.env.TRUSTED_PROXY;
      delete process.env.TRUSTED_PROXY_HOPS;
      delete process.env.TRUSTED_PROXY_HEADER;
      delete process.env.TRUSTED_PROXY_CIDRS;
      Object.entries(backup).forEach(([k, v]) => {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      });
    }
  });

  it('computes exponential outbox retry backoff with jitter and classifies permanent vs transient errors (F-07)', () => {
    const policy = {
      maxAttempts: 3,
      baseDelayMs: 5_000,
      maxDelayMs: 60_000,
      jitterRatio: 0.25,
      staleLockMs: 300_000,
    };
    const base = new Date('2026-01-01T00:00:00.000Z');
    const a1Min = computeNextRetryAt(1, policy, base, () => 0);
    const a1Max = computeNextRetryAt(1, policy, base, () => 1);
    const a2Min = computeNextRetryAt(2, policy, base, () => 0);
    assert.equal(a1Min.getTime() - base.getTime(), 5_000);
    assert.equal(a1Max.getTime() - base.getTime(), 6_250);
    assert.equal(a2Min.getTime() - base.getTime(), 10_000);

    // Permanent errors go straight to DEAD_LETTERED; 5xx/network errors remain retryable
    assert.equal(
      isPermanentOutboxError(
        new ApiException({ status: 400, code: 'BAD_REQUEST', message: 'Invalid recipient', retryable: false })
      ),
      true
    );
    assert.equal(isPermanentOutboxError(new Error('PERMANENT: unsupported template')), true);
    assert.equal(isPermanentOutboxError(new Error('ECONNREFUSED 127.0.0.1:2525')), false);
  });
});
