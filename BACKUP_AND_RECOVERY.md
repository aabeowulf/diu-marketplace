# DIU Marketplace — Backup & Recovery Plan

Supplements [ROLLBACK_RUNBOOK.md](./ROLLBACK_RUNBOOK.md) with operational backup scheduling and verified recovery procedures.

---

## 1. Backup Scope & Schedules

| Store | Required Strategy | Retention & Isolation Rules |
| :--- | :--- | :--- |
| **PostgreSQL 16 (Staging & Production)** | Managed automated daily snapshots + continuous Point-in-Time Recovery (PITR) WAL archiving; explicit pre-migration logical backup before every `--target migrator` run | Store backups in encrypted secondary region/vault. Strictly separate staging snapshots from production snapshots. |
| **Private S3 / R2 (`S3_BUCKET_APPROVED`)** | Bucket versioning + cross-region/replication policy for approved product & shop assets | Never enable public bucket ACLs (`BlockPublicAcls`, `BlockPublicPolicy`). |
| **Private S3 / R2 (`S3_BUCKET_QUARANTINE`)** | No long-term backup required; attach lifecycle expiration rule (`1`–`7` days) for orphaned/rejected uploads | Prevents unbounded storage growth from failed or scanned-out uploads. |
| **Redis 7+ (`RATE_LIMIT_BACKEND=redis`)** | Ephemeral distributed state (`rate-limit`, `120s` TOTP step replay locks, `<= 15m` OIDC tx locks). RDB `save 60 1` or managed replication with `maxmemory-policy noeviction` | **Do not enable aggressive key eviction (`allkeys-lru`)** so active TOTP/OIDC replay keys persist cleanly for their TTL. |

---

## 2. Pre-Migration Backup Gate (Mandatory Invariant)

Before executing `npx prisma migrate deploy` on any persistent staging or production database:

```bash
pg_dump --format=custom --no-owner --dbname="$DATABASE_URL" --file="pre_migrate_$(date -u +%Y%m%dT%H%M%SZ).dump"
```

Verify the backup file is non-empty and confirm `DATABASE_URL` points to the exact target environment host and database name before running `--target migrator`.

---

## 3. Restoration & Verification Drill Procedure

1. Provision an isolated clean target PostgreSQL 16 database (`$RESTORE_DATABASE_URL`). Never restore unverified dumps directly over an active database.
2. Restore the snapshot cleanly:
   ```bash
   pg_restore --clean --if-exists --no-owner --dbname="$RESTORE_DATABASE_URL" pre_migrate_backup.dump
   ```
3. Verify schema integrity & row counts (`account`, `shop`, `product`, `eligibility_case`, `media_asset`, `audit_event`, `outbox_event`).
4. Run an independent `--target runner` verification query + `GET /api/v1/health` against `$RESTORE_DATABASE_URL` + restored `S3_BUCKET_APPROVED`.
5. Record the drill date, RTO/RPO measured times, and verifier sign-off in your operational evidence log before any production go-live decision.
