import { ensurePgliteMigrated, getDb } from '../src/lib/db';

async function main(): Promise<void> {
  process.env.USE_PGLITE = 'true';
  await ensurePgliteMigrated();
  const db = getDb();
  const counts = await db.account.count();
  console.log(`PGlite schema bootstrapped successfully. Existing accounts: ${counts}`);
  await db.$disconnect();
}

main().catch((err) => {
  console.error('Failed to bootstrap PGlite:', err);
  process.exit(1);
});
