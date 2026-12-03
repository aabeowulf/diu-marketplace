# DIU Marketplace — Testing Guide (Real PostgreSQL 16 Staging & Local)

## 1. Executed Test Suites (`25` Automated Tests + `4` Playwright E2E Specs)

1. **`tests/unit/domain-rules.test.ts` (`8` tests)**: Password `scrypt`, signed pagination cursors, `GAP-20` lifecycle, `DATA-015`/`DATA-016` pricing + stock rejection, `DATA-012`/`GAP-06`, magic bytes, `89/89` OpenAPI parity, production secret validation.
2. **`tests/integration/adapters.test.ts` (`6` tests)**: Protocol & fail-closed behavior for PNG/JPEG EXIF stripping, ClamAV `zINSTREAM`, SMTP, Redis RESP2, S3 SigV4, and DIU OIDC PKCE `S256`.
3. **`tests/integration/postgres-staging.test.ts` (`4` tests)**: Real PostgreSQL 16 engine/UTC/JSONB/`NUMERIC(12,2)`, all `59` schema tables (`@@map`), partial unique indexes (`WHERE`) + CHECK constraints (`pg_constraint`), negative-price constraint violation + `$transaction` rollback isolation, concurrent queries + pool recovery.
4. **`tests/integration/staging-services.test.ts` (`5` tests — enabled with `STAGING_SERVICES_LIVE=true`)**: Executes directly against live Docker containers (`PostgreSQL 16.16`, `Redis 7`, `SeaweedFS S3`, `Mailpit SMTP + API`, `ClamAV clamd`).
5. **`tests/integration/workflows-api.test.ts` (`2` multi-step suites)**: Full 10-step campus marketplace lifecycle + auth/CSRF/IDOR/Admin-MFA/GAP-01/media-polyglot security boundary suite (supports both `USE_PGLITE=false` real PostgreSQL 16 and `PGlite`).
6. **`tests/e2e/marketplace.spec.ts` (`4` Playwright specs)**: Landing & zero console/HTTP errors on `/discover`, seller direct contact without cart/checkout, seller shop management workspace tabs, and Admin 2-step MFA login + `/admin` console.

---

## 2. Exact Staging Test Commands (`USE_PGLITE=false`)

```bash
# 1. Start PostgreSQL 16, Redis 7, SeaweedFS S3, Mailpit, and ClamAV
docker compose -f docker-compose.staging.yml --profile clamav up -d

# 2. Validate & apply migrations (idempotent)
export USE_PGLITE=false
export DATABASE_URL="postgresql://diu_staging:diu_staging_password@127.0.0.1:5432/diu_marketplace_staging?schema=public"
npx prisma generate
npx prisma migrate deploy
npx prisma migrate deploy

# 3. Seed & run all 25 tests against live Docker staging stack
export STAGING_SERVICES_LIVE=true
export REDIS_URL="redis://127.0.0.1:6379"
export RATE_LIMIT_BACKEND=redis
export MEDIA_STORAGE_BACKEND=s3
export S3_ENDPOINT="http://127.0.0.1:9000"
export S3_ACCESS_KEY_ID="diu_staging_minio"
export S3_SECRET_ACCESS_KEY="diu_staging_minio_secret_key"
export MEDIA_SCANNER_MODE=clamav
export CLAMAV_HOST="127.0.0.1"
export CLAMAV_PORT="3310"
export EMAIL_ADAPTER_MODE=smtp
export SMTP_HOST="127.0.0.1"
export SMTP_PORT="1025"

npm run db:seed
npx tsx --test tests/unit/*.test.ts tests/integration/*.test.ts
npm run worker:outbox
npm run build
npm run test:e2e
```
