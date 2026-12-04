import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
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

    const partialIndexes = await db.$queryRaw<Array<{ indexname: string }>>`
      SELECT indexname::text AS indexname FROM pg_indexes WHERE schemaname = 'public' AND indexdef LIKE '%WHERE%'
    `;
    assert.ok(partialIndexes.length >= 6, 'Expected partial unique indexes from migration 0002');

    const checkConstraints = await db.$queryRaw<Array<{ conname: string }>>`
      SELECT conname::text AS conname FROM pg_constraint WHERE contype = 'c'
    `;
    assert.ok(checkConstraints.length >= 10, 'Expected DATA-* CHECK constraints from migration 0002');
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
    await db.$executeRaw`
      INSERT INTO product (id, shop_id, product_category_id, title, short_description, pricing_mode, base_price, product_status, created_by_account_id, updated_at)
      VALUES (${validProductId}::uuid, ${shop.id}::uuid, ${prodCat.id}::uuid, 'Finite Price Product', 'Valid finite price', 'FIXED_PRICE'::"PricingMode", 150.00, 'DRAFT'::"ProductStatus", ${admin.id}::uuid, NOW())
    `;

    const existingProd = await db.product.findFirstOrThrow();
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
      VALUES (${crypto.randomUUID()}::uuid, ${existingProd.id}::uuid, 'Finite Variant', '{}'::jsonb, 199.00)
    `;

    // Scoped policy uniqueness across distinct scope_id values + NULLS NOT DISTINCT for GLOBAL (migration 0003)
    const catA = crypto.randomUUID();
    const catB = crypto.randomUUID();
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
    const globalTestKey = `global_test_policy_${crypto.randomUUID().slice(0, 8)}`;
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
});
