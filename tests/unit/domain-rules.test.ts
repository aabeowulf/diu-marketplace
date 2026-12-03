import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import yaml from 'js-yaml';
import { hashPassword, signCursor, verifyCursor, verifyPassword } from '../../src/lib/crypto';
import { getConfig, validateProductionEnvironment } from '../../src/lib/env';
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
});
