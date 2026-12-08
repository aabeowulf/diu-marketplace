# DIU Marketplace — Staging & Production Deployment Guide

## 1. Hardened Container Architecture ([Dockerfile](./Dockerfile))

DIU Marketplace uses a canonical `npm@11.19.1` workflow (`package-lock.json`) and separates build, migration, and runtime responsibilities into isolated multi-stage targets:

1. **`migrator` target (`--target migrator`)**:
   - Contains full `deps`, `prisma/schema.prisma`, `prisma/migrations/` (`0001_initial_d16_schema`, `0002_d16_constraints_and_partial_indexes`), and `prisma` CLI.
   - Executed strictly as a pre-rollout job/container (`npx prisma migrate deploy`) before starting/updating application instances.
2. **`runner` target (`--target runner`, default)**:
   - Installs runtime packages via `npm ci --omit=dev --omit=optional --ignore-scripts` (`90` packages, `found 0 vulnerabilities` under `npm audit --omit=dev --omit=optional`).
   - Copies **only** the generated `node_modules/.prisma` client, `.next` production build, `public/`, compiled outbox worker `dist-worker/workers/run-once.js`, and runtime scripts (`scripts/next-run.mjs`, `scripts/worker-run.mjs`).
   - Runs as non-root user `nextjs` (`uid 1001`) with **zero** `prisma` CLI, `@prisma/config`, `deepmerge-ts`, `effect`, `tsx`, or test frameworks on disk.

---

## 2. Docker Staging Topology (`docker-compose.staging.yml`)

- `postgres`: `postgres:16.16-alpine` (`PostgreSQL 16.16`, port `5432`)
- `redis`: `redis:7.4.12-alpine` (port `6379`) — distributed rate limiting (`RATE_LIMIT_BACKEND=redis`) & TOTP/OIDC replay locks
- `s3`: `chrislusf/seaweedfs:4.56` (S3 API port `9000`, Master port `9333`) — AWS SigV4 private quarantine & approved buckets
- `mailpit`: `axllent/mailpit:v1.34.1` (`1025` SMTP, `8025` Web UI/API) — staging SMTP verification
- `clamav` (`--profile clamav` / mandatory in `--profile app`): `clamav/clamav:1.5.5` (port `3310`) — live `clamd` `zINSTREAM` scanning
- `migrate`, `app`, & `worker` (`--profile app`): Runs isolated `migrator` job first (`service_completed_successfully`), then launches hardened `runner` web & compiled outbox worker containers.

See [.env.staging.example](./.env.staging.example) for staging variables and [.env.production.example](./.env.production.example) for production.

---

## 3. Reproducible Build & Staging Verification Commands

```bash
# 1. Clean dependency install, production audit, build & worker compile
npm ci
npm audit --omit=dev --omit=optional
npx prisma generate
npm run typecheck
npm run lint
npm run build
npm run build:worker

# 2. Build hardened migrator and runtime runner images & verify zero devOptional deps in runner
docker build --target migrator -t diu-marketplace:migrator .
docker build --target runner -t diu-marketplace:runner .
docker run --rm --entrypoint sh diu-marketplace:runner -c "
  test ! -d node_modules/prisma &&
  test ! -d node_modules/@prisma/config &&
  test ! -d node_modules/deepmerge-ts &&
  test ! -d node_modules/effect &&
  test -d node_modules/.prisma/client &&
  test -f dist-worker/workers/run-once.js &&
  npm audit --omit=dev --omit=optional
"

# 3. Boot Docker staging backing services + isolated migrator + hardened app/worker
docker compose -f docker-compose.staging.yml --profile clamav --profile app up -d --build
```

---

## 4. GitHub Actions CI Pipeline (`.github/workflows/ci.yml`)

Triggers: `push` (`main`, `develop`), `pull_request` (`main`, `develop`), and manual `workflow_dispatch`.

- **`quality-and-tests`**: Runs `npm ci`, `npm audit --omit=dev --omit=optional`, `prisma validate` / `generate`, `typecheck`, `lint`, `npm test` (PGlite suite), `npm run build`, `npm run build:worker`, builds `migrator` & `runner`, and asserts inside `runner` that `prisma`, `@prisma/config`, `deepmerge-ts`, `effect`, `tsx`, `typescript`, `eslint`, `@playwright/test`, `prisma/` migrations, and non-example `.env*` files are absent, user is non-root `nextjs`, `NODE_ENV=production`, `.prisma/client` & `dist-worker/workers/run-once.js` are present, and `npm audit --omit=dev --omit=optional` reports `0` vulnerabilities.
- **`postgres16-staging-integration`**: Boots `postgres:16-alpine` and `redis:7-alpine`, builds `migrator` & `runner`, runs two-pass idempotent `migrator` `npx prisma migrate deploy`, runs PostgreSQL 16 integration suites (`postgres-staging.test.ts`, `workflows-api.test.ts`), seeds staging data, boots `runner` against PostgreSQL 16 + Redis 7, executes a live Prisma `SELECT` query + compiled `npm run worker:outbox` inside `runner`, runs [ci-smoke-http.mjs](./scripts/ci-smoke-http.mjs) + HTTPS non-loopback fail-closed MFA/cookie verification, runs Playwright Chromium E2E (`PLAYWRIGHT_SKIP_WEBSERVER=true`) against the running container, and scans container logs for leaked secrets/PII.

### Triggering CI Remotely (Authorized Step)

```bash
git remote add origin <AUTHORIZED_GITHUB_REPO_URL>
git push -u origin main
git push origin v1.0.0-rc.1 v1.0.0-rc.2
# Push to main triggers CI automatically, or run manually:
gh workflow run ci.yml --ref main
```

---

## 5. Production Cutover Prerequisites

1. Provision managed TLS PostgreSQL (`sslmode=require`), managed Redis 7+, private S3/R2 buckets (`BlockPublicAcls` / `BlockPublicPolicy`), dedicated ClamAV service (`freshclam`), and image resizing workers.
2. Run `migrator` container (`npx prisma migrate deploy`) in a pre-deploy job after capturing a verified DB snapshot.
3. Complete sandbox/staging DIU IdP testing on the existing `/api/v1/auth/oidc/login` and `/api/v1/auth/oidc/callback` routes and obtain written approval before enabling DIU institutional OIDC (`DIU_OIDC_ENABLED=true`) or removing local fallback login; configure institutional SMTP (`465` implicit TLS or `587` `STARTTLS` + SPF/DKIM/DMARC), `>=32`-byte random `SESSION_SECRET`/`CSRF_SECRET`, `APP_URL=https://...`, and real `totp_enc:v1:` admin secrets; confirm `npm run verify:prod-env` exits `0`.
