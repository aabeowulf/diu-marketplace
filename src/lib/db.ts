import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { PGlite } from '@electric-sql/pglite';
import { Pool } from 'pg';
import { getConfig } from './env';

const globalForDb = globalThis as unknown as {
  prisma?: PrismaClient;
  pglite?: PGlite;
  pgPool?: Pool;
  schemaBootstrapped?: Promise<void>;
};

function createPrismaInstance(): PrismaClient {
  const cfg = getConfig();

  if (cfg.usePglite) {
    const dataDir =
      process.env.NODE_ENV === 'test' || cfg.pgliteDataDir === 'memory://'
        ? undefined
        : path.resolve(process.cwd(), cfg.pgliteDataDir);
    if (dataDir) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const pglite = globalForDb.pglite ?? new PGlite(dataDir);
    globalForDb.pglite = pglite;
    const adapter = new PrismaPGlite(pglite);
    return new PrismaClient({
      adapter: adapter as unknown as NonNullable<
        ConstructorParameters<typeof PrismaClient>[0]
      >['adapter'],
    });
  }

  const pool =
    globalForDb.pgPool ??
    new Pool({
      connectionString: cfg.databaseUrl,
      max: 15,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
  if (!globalForDb.pgPool) {
    pool.on('error', (err) => {
      console.error('[db] Unexpected idle PostgreSQL pool client error:', err.message);
    });
  }
  globalForDb.pgPool = pool;
  const adapter = new PrismaPg(pool);
  return new PrismaClient({ adapter });
}

export async function verifyDatabaseConnection(): Promise<{ engine: 'postgresql' | 'pglite' }> {
  const cfg = getConfig();
  if (cfg.usePglite) {
    await ensurePgliteMigrated();
  }
  const db = getDb();
  await db.$queryRaw`SELECT 1`;
  return { engine: cfg.usePglite ? 'pglite' : 'postgresql' };
}

export function getDb(): PrismaClient {
  if (!globalForDb.prisma) {
    globalForDb.prisma = createPrismaInstance();
  }
  return globalForDb.prisma;
}

export function getPGliteInstance(): PGlite | undefined {
  return globalForDb.pglite;
}

/**
 * Applies SQL migrations automatically when running in local PGlite mode
 * so `next dev`, `next start`, and integration tests start against a genuine
 * PostgreSQL schema without requiring an external Docker daemon.
 */
export async function ensurePgliteMigrated(): Promise<void> {
  const cfg = getConfig();
  if (!cfg.usePglite) return;

  getDb();
  if (!globalForDb.schemaBootstrapped) {
    globalForDb.schemaBootstrapped = (async () => {
      const pglite = globalForDb.pglite;
      if (!pglite) return;

      const check = await pglite.query<{ exists: string | null }>(
        `SELECT to_regclass('public.account') AS exists;`
      );
      const migrationsDir = path.resolve(process.cwd(), 'prisma', 'migrations');
      if (!fs.existsSync(migrationsDir)) return;

      const folders = fs
        .readdirSync(migrationsDir, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .sort();

      if (check.rows[0]?.exists) {
        // Apply additive 0004+ migrations idempotently to pre-existing local PGlite volumes
        const mfaCheck = await pglite.query<{ exists: string | null }>(
          `SELECT to_regclass('public.auth_adapter_mfa_recovery_code') AS exists;`
        );
        if (!mfaCheck.rows[0]?.exists) {
          const sql0004 = path.join(migrationsDir, '0004_mfa_recovery_codes', 'migration.sql');
          if (fs.existsSync(sql0004)) {
            await pglite.exec(fs.readFileSync(sql0004, 'utf8').replace(/^\uFEFF/, ''));
          }
        }
        return;
      }

      for (const folder of folders) {
        const sqlPath = path.join(migrationsDir, folder, 'migration.sql');
        if (fs.existsSync(sqlPath)) {
          const sql = fs.readFileSync(sqlPath, 'utf8').replace(/^\uFEFF/, '');
          await pglite.exec(sql);
        }
      }
    })();
  }
  await globalForDb.schemaBootstrapped;
}

export async function resetTestDatabase(): Promise<void> {
  if (globalForDb.prisma) {
    await globalForDb.prisma.$disconnect();
    globalForDb.prisma = undefined;
  }
  if (globalForDb.pgPool) {
    await globalForDb.pgPool.end();
    globalForDb.pgPool = undefined;
  }
  if (globalForDb.pglite) {
    await globalForDb.pglite.close();
    globalForDb.pglite = undefined;
  }
  globalForDb.schemaBootstrapped = undefined;
}
