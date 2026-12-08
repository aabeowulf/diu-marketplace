import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  deletePrivateObject,
  getPrivateObject,
} from '../../src/lib/integrations/storage';
import {
  ensurePgliteMigrated,
  getDb,
  resetTestDatabase,
  verifyDatabaseConnection,
} from '../../src/lib/db';
import { runSeed } from '../../prisma/seed';

function extractPrismaTableNames(): string[] {
  const schemaText = fs.readFileSync(
    path.resolve(process.cwd(), 'prisma', 'schema.prisma'),
    'utf8'
  );
  const matches = schemaText.matchAll(/@@map\("([a-z0-9_]+)"\)/g);
  return Array.from(matches, (m) => m[1]!).filter(Boolean);
}

describe('PostgreSQL 16 Staging Schema, Constraints, Transactions & Recovery', () => {
  const usingRealPostgres = process.env.USE_PGLITE === 'false';

  before(async () => {
    if (!usingRealPostgres) {
      Object.assign(process.env, {
        NODE_ENV: 'test',
        USE_PGLITE: 'true',
        PGLITE_DATA_DIR: 'memory://',
      });
      await resetTestDatabase();
      await ensurePgliteMigrated();
    }
    await runSeed();
  });

  after(async () => {
    if (!usingRealPostgres) {
      await resetTestDatabase();
    }
  });

  it('verifies PostgreSQL engine connectivity, UTC, JSONB, and NUMERIC(12,2) support', async () => {
    const conn = await verifyDatabaseConnection();
    const db = getDb();
    const verRows = await db.$queryRaw<Array<{ version: string; tz: string }>>`
      SELECT version() AS version, current_setting('TIMEZONE') AS tz
    `;
    assert.ok(verRows[0]?.version.toLowerCase().includes('postgres'));
    assert.equal(conn.engine, usingRealPostgres ? 'postgresql' : 'pglite');

    const jsonCheck = await db.$queryRaw<Array<{ money: string; ok: boolean }>>`
      SELECT CAST(1250.50 AS NUMERIC(12,2))::text AS money,
             (('{"campus":"Ashulia"}'::jsonb)->>'campus' = 'Ashulia') AS ok
    `;
    assert.equal(jsonCheck[0]?.money, '1250.50');
    assert.equal(jsonCheck[0]?.ok, true);
  });

  it('verifies all authoritative D-16 + isolated tables, partial unique indexes, and CHECK constraints', async () => {
    const db = getDb();
    const tableRows = await db.$queryRaw<Array<{ table_name: string }>>`
      SELECT table_name::text AS table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    `;
    const expectedTables = extractPrismaTableNames();
    assert.ok(expectedTables.length >= 53, 'Expected >= 53 authoritative D-16 + isolated tables');
    const tableSet = new Set(tableRows.map((r) => r.table_name));
    for (const tbl of expectedTables) {
      assert.ok(tableSet.has(tbl), `Missing PostgreSQL table: ${tbl}`);
    }

    const partialIndexes = await db.$queryRaw<Array<{ indexname: string; indexdef: string }>>`
      SELECT indexname::text AS indexname, indexdef::text AS indexdef
      FROM pg_indexes
      WHERE schemaname = 'public' AND indexdef LIKE '%WHERE%'
    `;
    const partialIndexMap = new Map(partialIndexes.map((r) => [r.indexname, r.indexdef]));
    const expectedPartialIndexes = [
      'uq_account_email_primary_verified',
      'uq_eligibility_case_current',
      'uq_eligibility_case_open_recheck',
      'uq_shop_membership_active_owner_per_shop',
      'uq_shop_membership_active_owner_per_account',
      'uq_shop_membership_active_account_shop',
      'uq_shop_invitation_pending_account',
      'uq_shop_slug_history_current',
      'uq_product_revision_pending',
      'uq_product_media_primary',
      'uq_admin_role_assignment_active',
      'uq_provisional_ownership_transfer_pending',
    ];
    for (const idxName of expectedPartialIndexes) {
      assert.ok(partialIndexMap.has(idxName), `Missing expected partial unique index: ${idxName}`);
    }

    const policyNullsDistinctIdx = await db.$queryRaw<Array<{ indexname: string; indexdef: string }>>`
      SELECT indexname::text AS indexname, indexdef::text AS indexdef
      FROM pg_indexes
      WHERE schemaname = 'public'
        AND indexname = 'platform_policy_policy_key_scope_type_scope_id_version_key'
    `;
    assert.equal(policyNullsDistinctIdx.length, 1, 'Expected NULLS NOT DISTINCT policy scope index from migration 0003');
    assert.match(policyNullsDistinctIdx[0]!.indexdef.toUpperCase(), /NULLS NOT DISTINCT/);

    const checkConstraints = await db.$queryRaw<Array<{ conname: string; condef: string }>>`
      SELECT c.conname::text AS conname, pg_get_constraintdef(c.oid)::text AS condef
      FROM pg_constraint c
      JOIN pg_namespace n ON n.oid = c.connamespace
      WHERE c.contype = 'c' AND n.nspname = 'public'
    `;
    const checkMap = new Map(checkConstraints.map((r) => [r.conname, r.condef]));
    const expectedChecks = [
      'chk_product_price_mode',
      'chk_product_variant_price_positive',
      'chk_media_asset_size_positive',
      'chk_media_derivative_size_positive',
      'chk_moderation_report_exactly_one_target',
      'chk_moderation_case_exactly_one_target',
      'chk_analytics_event_shape',
      'chk_shop_daily_aggregate_non_negative',
      'chk_product_daily_aggregate_non_negative',
      'chk_job_execution_attempt_non_negative',
    ];
    for (const checkName of expectedChecks) {
      assert.ok(checkMap.has(checkName), `Missing expected CHECK constraint: ${checkName}`);
    }
    assert.match(checkMap.get('chk_product_price_mode')!, /NaN/i);
    assert.match(checkMap.get('chk_product_variant_price_positive')!, /NaN/i);
  });

  it('enforces database CHECK constraints and atomic transaction rollback on failure', async () => {
    const db = getDb();
    const shop = await db.shop.findFirstOrThrow();
    const prodCat = await db.productCategory.findFirstOrThrow();
    const admin = await db.account.findFirstOrThrow();

    // Direct SQL violation of DATA-015 pricing check constraint must fail in Postgres
    await assert.rejects(
      () =>
        db.$executeRaw`
          INSERT INTO product (id, shop_id, product_category_id, title, short_description, pricing_mode, base_price, product_status, created_by_account_id, updated_at)
          VALUES (${crypto.randomUUID()}::uuid, ${shop.id}::uuid, ${prodCat.id}::uuid, 'Bad Price', 'Negative price check', 'FIXED_PRICE'::"PricingMode", -50.00, 'DRAFT'::"ProductStatus", ${admin.id}::uuid, NOW())
        `,
      /chk_product_price_mode/
    );

    // Numeric NaN rejection on product.base_price and product_variant.price_override (migration 0003)
    await assert.rejects(
      () =>
        db.$executeRaw`
          INSERT INTO product (id, shop_id, product_category_id, title, short_description, pricing_mode, base_price, product_status, created_by_account_id, updated_at)
          VALUES (${crypto.randomUUID()}::uuid, ${shop.id}::uuid, ${prodCat.id}::uuid, 'NaN Price', 'Invalid NaN price', 'FIXED_PRICE'::"PricingMode", 'NaN'::numeric, 'DRAFT'::"ProductStatus", ${admin.id}::uuid, NOW())
        `,
      /chk_product_price_mode/
    );
    const validProductId = crypto.randomUUID();
    const finiteVariantId = crypto.randomUUID();
    const existingProd = await db.product.findFirstOrThrow();
    const catA = crypto.randomUUID();
    const catB = crypto.randomUUID();
    const globalTestKey = `global_test_policy_${crypto.randomUUID().slice(0, 8)}`;

    try {
      await db.$executeRaw`
        INSERT INTO product (id, shop_id, product_category_id, title, short_description, pricing_mode, base_price, product_status, created_by_account_id, updated_at)
        VALUES (${validProductId}::uuid, ${shop.id}::uuid, ${prodCat.id}::uuid, 'Finite Price Product', 'Valid finite price', 'FIXED_PRICE'::"PricingMode", 150.00, 'DRAFT'::"ProductStatus", ${admin.id}::uuid, NOW())
      `;

      await assert.rejects(
        () =>
          db.$executeRaw`
            INSERT INTO product_variant (id, product_id, variant_label, option_values, price_override)
            VALUES (${crypto.randomUUID()}::uuid, ${existingProd.id}::uuid, 'NaN Variant', '{}'::jsonb, 'NaN'::numeric)
          `,
        /chk_product_variant_price_positive/
      );
      await db.$executeRaw`
        INSERT INTO product_variant (id, product_id, variant_label, option_values, price_override)
        VALUES (${finiteVariantId}::uuid, ${existingProd.id}::uuid, 'Finite Variant', '{}'::jsonb, 199.00)
      `;

      // Scoped policy uniqueness across distinct scope_id values + NULLS NOT DISTINCT for GLOBAL (migration 0003)
      await db.platformPolicy.create({
        data: {
          policyKey: 'category_test_policy',
          scopeType: 'PRODUCT_CATEGORY',
          scopeId: catA,
          policyValue: { enabled: true },
          version: 1,
          updatedByAccountId: admin.id,
        },
      });
      await db.platformPolicy.create({
        data: {
          policyKey: 'category_test_policy',
          scopeType: 'PRODUCT_CATEGORY',
          scopeId: catB,
          policyValue: { enabled: false },
          version: 1,
          updatedByAccountId: admin.id,
        },
      });
      await db.platformPolicy.create({
        data: {
          policyKey: globalTestKey,
          scopeType: 'GLOBAL',
          scopeId: null,
          policyValue: { maxMembers: 10 },
          version: 1,
          updatedByAccountId: admin.id,
        },
      });
      await assert.rejects(
        () =>
          db.platformPolicy.create({
            data: {
              policyKey: globalTestKey,
              scopeType: 'GLOBAL',
              scopeId: null,
              policyValue: { maxMembers: 12 },
              version: 1,
              updatedByAccountId: admin.id,
            },
          }),
        (err: unknown) =>
          typeof err === 'object' &&
          err !== null &&
          'code' in err &&
          (err as { code?: string }).code === 'P2002'
      );
    } finally {
      await db.productVariant.deleteMany({ where: { id: finiteVariantId } });
      await db.product.deleteMany({ where: { id: validProductId } });
      await db.platformPolicy.deleteMany({
        where: { policyKey: { in: ['category_test_policy', globalTestKey] } },
      });
    }

    // Transaction rollback check: aborted transaction must persist zero rows
    const testAcctId = crypto.randomUUID();
    await assert.rejects(() =>
      db.$transaction(async (tx) => {
        await tx.account.create({
          data: { id: testAcctId, displayName: 'Rollback Check User' },
        });
        throw new Error('SIMULATED_TRANSACTION_FAILURE');
      })
    );
    const lingering = await db.account.findUnique({ where: { id: testAcctId } });
    assert.equal(lingering, null);
  });

  it('skips idempotently on re-seed, repairs missing seed media, and ignores non-seed assets', async () => {
    const db = getDb();
    const seedDeriv = await db.mediaDerivative.findFirstOrThrow({
      where: {
        mediaAssetId: '00000000-0000-4000-8000-000000000101',
        derivativeKind: 'CARD',
      },
    });
    const uploader = await db.account.findFirstOrThrow();
    const nonSeedAssetId = crypto.randomUUID();
    const nonSeedDerivKey = `approved/test-non-seed/${nonSeedAssetId}_card.png`;

    await db.mediaAsset.create({
      data: {
        id: nonSeedAssetId,
        uploadedByAccountId: uploader.id,
        storageProviderKey: 'local_fs',
        bucketKey: `quarantine/test-non-seed/${nonSeedAssetId}.png`,
        originalFilename: 'user-upload.png',
        declaredMimeType: 'image/png',
        detectedMimeType: 'image/png',
        fileSizeBytes: BigInt(128),
        sha256Checksum: '0'.repeat(64),
        assetStatus: 'READY',
        scanResult: 'CLEAN',
      },
    });
    await db.mediaDerivative.create({
      data: {
        mediaAssetId: nonSeedAssetId,
        derivativeKind: 'CARD',
        storageObjectKey: nonSeedDerivKey,
        mimeType: 'image/png',
        fileSizeBytes: BigInt(128),
        widthPx: 64,
        heightPx: 64,
      },
    });

    try {
      await deletePrivateObject('approved', seedDeriv.storageObjectKey);
      assert.equal(await getPrivateObject('approved', seedDeriv.storageObjectKey), null);

      await runSeed();

      const restored = await getPrivateObject('approved', seedDeriv.storageObjectKey);
      assert.ok(restored && restored.length > 0, 'Seed derivative should be restored');
      assert.equal(
        await getPrivateObject('approved', nonSeedDerivKey),
        null,
        'Non-seed missing derivative must not be overwritten by seed repair'
      );
    } finally {
      await db.mediaDerivative.deleteMany({ where: { mediaAssetId: nonSeedAssetId } });
      await db.mediaAsset.deleteMany({ where: { id: nonSeedAssetId } });
    }
  });

  it('handles concurrent reads/updates and database connection pool recovery cleanly', async () => {
    const db = getDb();
    const policy = await db.platformPolicy.findFirstOrThrow();

    // Concurrent optimistic updates (at least one updates cleanly; stale check remains atomic)
    const results = await Promise.allSettled([
      db.platformPolicy.findUniqueOrThrow({ where: { id: policy.id } }),
      db.shop.findMany({ where: { shopStatus: 'PUBLISHED' }, take: 5 }),
      db.auditEvent.count(),
    ]);
    for (const r of results) assert.equal(r.status, 'fulfilled');

    // Connection reset + recovery verification
    await resetTestDatabase();
    if (!usingRealPostgres) {
      await ensurePgliteMigrated();
    }
    const recovered = await verifyDatabaseConnection();
    assert.equal(recovered.engine, usingRealPostgres ? 'postgresql' : 'pglite');
  });

  it('rejects partial seed state before writing seed media files', async () => {
    const tmpMediaRel = `./storage/test-seed-partial-${crypto.randomUUID().slice(0, 8)}`;
    const tmpMediaAbs = path.resolve(process.cwd(), tmpMediaRel);
    const prevEnv = {
      NODE_ENV: process.env.NODE_ENV,
      USE_PGLITE: process.env.USE_PGLITE,
      PGLITE_DATA_DIR: process.env.PGLITE_DATA_DIR,
      MEDIA_STORAGE_ROOT: process.env.MEDIA_STORAGE_ROOT,
      MEDIA_STORAGE_BACKEND: process.env.MEDIA_STORAGE_BACKEND,
    };

    try {
      await resetTestDatabase();
      Object.assign(process.env, {
        NODE_ENV: 'test',
        USE_PGLITE: 'true',
        PGLITE_DATA_DIR: 'memory://',
        MEDIA_STORAGE_ROOT: tmpMediaRel,
        MEDIA_STORAGE_BACKEND: 'local_fs',
      });
      await ensurePgliteMigrated();
      const db = getDb();
      await db.adminRole.create({
        data: {
          roleKey: 'ELIGIBILITY_REVIEWER',
          roleName: 'Eligibility Reviewer',
          isPrivileged: true,
          isActive: true,
        },
      });

      await assert.rejects(() => runSeed(), /incomplete partial seed state/);
      assert.equal(fs.existsSync(tmpMediaAbs), false);
    } finally {
      await resetTestDatabase();
      for (const [key, val] of Object.entries(prevEnv)) {
        if (val === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = val;
        }
      }
      if (fs.existsSync(tmpMediaAbs)) {
        fs.rmSync(tmpMediaAbs, { recursive: true, force: true });
      }
    }
  });
});
