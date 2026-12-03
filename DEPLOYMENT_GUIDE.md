# DIU Marketplace — Staging & Production Deployment Guide

## 1. Verified Docker Staging Architecture (`docker-compose.staging.yml`)

Tested locally on Docker Desktop `29.9.2` (WSL2):
- `postgres`: `postgres:16-alpine` (`PostgreSQL 16.16`, port `5432`)
- `redis`: `redis:7-alpine` (port `6379`) — distributed rate limiting (`RATE_LIMIT_BACKEND=redis`)
- `s3`: `chrislusf/seaweedfs:latest` (S3 API port `9000`, Master port `9333`) — AWS SigV4 S3-compatible private quarantine & approved buckets *(replaced `minio/minio:latest` which returned Docker Hub pull-access denied)*
- `mailpit`: `axllent/mailpit:latest` (`1025` SMTP, `8025` Web UI/API) — staging SMTP verification
- `clamav` (`--profile clamav`): `clamav/clamav:stable` (port `3310`) — live `clamd` `zINSTREAM` scanning
- `app` & `worker` (`--profile app`): Production container build + periodic outbox worker

See `.env.staging.example` for staging variables and `.env.production.example` for production.

---

## 2. Reproducible Staging Verification Steps

```bash
# Start all backing staging containers (including ClamAV)
docker compose -f docker-compose.staging.yml --profile clamav up -d

# Deploy Prisma migrations cleanly (safe to re-run)
export USE_PGLITE=false
export DATABASE_URL="postgresql://diu_staging:diu_staging_password@127.0.0.1:5432/diu_marketplace_staging?schema=public"
npx prisma migrate deploy

# Seed and verify
npm run db:seed
STAGING_SERVICES_LIVE=true npx tsx --test tests/unit/*.test.ts tests/integration/*.test.ts
npm run worker:outbox
npm run build
npm run test:e2e
```

---

## 3. GitHub Actions CI Pipeline (`.github/workflows/ci.yml`)

- **`quality-and-tests`**: Schema validation, `tsc --noEmit`, `eslint`, unit/adapter tests, and Next.js build.
- **`postgres16-staging-integration`**: Boots `postgres:16-alpine` and `redis:7-alpine` service containers, verifies two-pass `prisma migrate deploy` idempotency, and runs PostgreSQL integration suites with `USE_PGLITE=false`.

---

## 4. Production Cutover Checklist

1. Provision managed TLS PostgreSQL (`sslmode=require`), managed Redis, private S3/R2 buckets, dedicated ClamAV service, and container image resizing workers.
2. Enable DIU institutional OIDC (`DIU_OIDC_ENABLED=true`) and institutional SMTP (`SMTP_SECURE=true` / `587` STARTTLS).
3. Inject 32+ byte random `SESSION_SECRET` & `CSRF_SECRET`, set `APP_URL=https://...`, remove `ALLOW_DEV_MFA_STUB`, and provision real `totp:<base32>` admin secrets.
