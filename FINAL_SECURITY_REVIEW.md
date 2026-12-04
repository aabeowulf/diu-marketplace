# DIU Marketplace — Final Release Candidate Security Review (`v1.0.0-rc.3`)

## 1. Executive Summary

Independent code, dependency, container-packaging, and live CI container security review finalized for Release Candidate **`v1.0.0-rc.3`** (verified CI commit **`e0e080f`** / `e0e080f22991af2336e0595e07704e49b9f8f678`, GitHub Actions Run [`47302804500`](https://github.com/aabeowulf/diu-marketplace/actions/runs/47302804500); prior tags `v1.0.0-rc.1` at `b930c26154873be21c41fb52cdfa890e98308b5e` and `v1.0.0-rc.2` at `adf107066550e2e286fe60da5206a6485d48fcaa` preserved untouched).

- **Critical / Moderate / Low Dependencies**: `0 critical`, `0 moderate`, `0 low`.
- **Production Runtime Image (`Dockerfile` `runner` / `npm ci --omit=dev --omit=optional`)**: **`found 0 vulnerabilities`** verified inside the built `diu-marketplace:ci-runner` container during CI Run `47302804500` (`.prisma/client` preserved; `prisma`, `@prisma/config`, `deepmerge-ts`, `effect`, `tsx`, `typescript`, `eslint`, `@playwright/test`, `prisma/` migrations, and non-example `.env*` files verified absent; non-root `nextjs` user enforced; `MEDIA_STORAGE_ROOT=/var/app/private-media-quarantine`).
- **Live CI Container Verification (Run `47302804500`)**: Both `G1/G2` (`144938276109`) and `G3` (`144938276544`) passed end-to-end: `migrator` two-pass idempotency on PostgreSQL 16.16, `RUNNER_DB_QUERY` + compiled outbox worker inside `diu-ci-runner`, `ci-smoke-http.mjs`, non-loopback `https://marketplace.diu.edu.bd` fail-closed MFA (`403`) + `__Host-diu-session; Secure` check (`HTTPS_FAIL_CLOSED_AND_COOKIE_CHECK=PASS`), `4/4` Playwright E2E (`4.9s`), and zero secret/PII leaks in `docker logs`.
- **Resolved Production Advisory (`zod` `HIGH`)**: `GHSA-mrhx-c7xc-m3w5` (`zod <4.6.6` CWE-770) resolved via `zod@4.6.7` + `128 KB` JSON body cap (`413 PAYLOAD_TOO_LARGE`) in [envelope.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/envelope.ts).

---

## 2. Empirical Resolution of Dependency Classification & Container Hardening

1. **Why `npm audit --omit=dev` Flagged `4 high` Advisories Previously**:
   - Production package `@prisma/client@6.19.3` declares optional peer `prisma: "*"` (`peerDependenciesMeta.prisma.optional: true`), while root `devDependencies` declares `prisma@6.19.3`.
   - `package-lock.json` classifies `prisma`, `@prisma/config`, `deepmerge-ts`, and `effect` as `devOptional: true`, which `npm audit --omit=dev` retains.
   - `npm audit --omit=dev --omit=optional` excludes those CLI/optional-peer nodes and reports **`found 0 vulnerabilities`**.
2. **Elimination of Lockfile Drift**:
   - Conflicting `pnpm-lock.yaml` and `pnpm-workspace.yaml` were removed; `"packageManager": "npm@11.19.1"` is declared in [package.json](file:///F:/Projects/DIU%20Marketplace/package.json), and clean `npm ci` eliminated historical `.pnpm` symlinks (`npm ls` shows zero `ELSPROBLEMS`).
3. **Elimination of `devOptional` Dependencies from Production Runtime Image ([Dockerfile](file:///F:/Projects/DIU%20Marketplace/Dockerfile))**:
   - Previously, `Dockerfile` copied all `/app/node_modules` from `builder` into `runner`.
   - In `v1.0.0-rc.2`, `prod-deps` runs `npm ci --omit=dev --omit=optional --ignore-scripts` and copies ONLY `node_modules/.prisma` generated during `builder`. Database migrations run separately via the **`migrator`** target (`npx prisma migrate deploy`), and the outbox worker runs compiled `dist-worker/workers/run-once.js` cleanly via `node scripts/worker-run.mjs` without `tsx`.
   - Verified empirically both locally and in GitHub Actions Run `47302804500` (`diu-marketplace:ci-runner` passes `npm audit --omit=dev --omit=optional` -> `0 vulnerabilities`, executes real `RUNNER_DB_QUERY` on PostgreSQL 16.16, and executes compiled `worker:outbox` without `tsx`).

---

## 3. Security Exception Register (Migrator / Build Tooling Only — NOT in `runner` Image)

| GHSA Identifier | Affected Package & Version | Dependency Classification | Runtime Exposure | Mitigation | Residual Risk | Responsible Reviewer | Required Approval |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`GHSA-ggr8-5vv4-36mx`** | `deepmerge-ts@7.1.5` (`<8.0.0`, CWE-674) | `devOptional` via `prisma@6.19.3 -> @prisma/config@6.19.3` (in `deps` / `migrator` target ONLY) | **Zero exposure** in `runner` web/worker container (absent on disk and never imported by `src/`). | `Dockerfile` excludes from `runner`; `migrator` runs trusted `prisma/schema.prisma` only during controlled deployments. | Build/CI/migrator CLI tooling only until Prisma v7+/Effect upgrade. | Security Administrator & Technical Infrastructure Owner | Signed Security Exception for `migrator` / CI tooling |
| **`GHSA-7589-6fvf-x4pw`** | `effect@3.21.0` (`<=3.22.0`, CWE-1333) | `devOptional` via `prisma@6.19.3 -> @prisma/config@6.19.3` (in `deps` / `migrator` target ONLY) | **Zero exposure** in `runner` web/worker container (`effect` absent on disk and never imported by `src/`). | Excluded from `runner`; `@prisma/config@7.10.1` itself still pins `effect@3.20.0`. | Build/CI/migrator CLI tooling only until Prisma ships `effect >= 3.22.1`. | Security Administrator & Technical Infrastructure Owner | Signed Security Exception for `migrator` / CI tooling |
| **`GHSA-ggr8-5vv4-36mx` / `GHSA-7589-6fvf-x4pw` (npm chain)** | `@prisma/config@6.19.3` & `prisma@6.19.3` | `devDependencies` / `devOptional` in `package-lock.json` (in `deps` / `migrator` target ONLY) | **Zero exposure** in `runner` web/worker container. | Never run `npm audit fix --force`; isolate migrations in `migrator` container/job. | Flagged in full `npm audit` / `migrator` image scans until Prisma v7+/v8+ upgrade. | Security Administrator & Technical Infrastructure Owner | Signed Security Exception for `migrator` / CI tooling |

---

## 4. Prisma v7 Upgrade Assessment & Post-RC Plan

- Upgrading to `prisma@7.10.1` breaks `prisma/schema.prisma` (`datasource url = env(...)` -> `prisma.config.ts`), `@prisma/client@7.x` + `@prisma/adapter-pg@7.x`, and `pglite-prisma-adapter` (`0.6.0` -> `>=0.7.2`), **while still shipping `effect@3.20.0` (`GHSA-7589-6fvf-x4pw`) inside `@prisma/config@7.10.1`**.
- Post-RC sprint plan: target a Prisma release where `@prisma/config` resolves `deepmerge-ts >= 8.0.0` AND `effect >= 3.22.1`, add `prisma.config.ts`, update all Prisma + adapter packages together, and re-run PostgreSQL 16 + PGlite + Playwright E2E + container image verification.

---

## 5. Verified Application Security Controls

| Domain | Control & File | Verified Behavior |
| :--- | :--- | :--- |
| **Authentication & Sessions** | `src/lib/crypto.ts`, `src/lib/auth/session.ts` | `scrypt` salted password hashing; SHA-256 session & reset tokens; `__Host-diu-session` + `Secure` cookies enforced when `APP_URL` uses `https://`. |
| **Admin MFA Hardening** | `src/lib/auth/session.ts` | RFC 6238 HMAC-SHA1 TOTP (`totp:<base32>`); `ALLOW_DEV_MFA_STUB=true` ignored outside loopback hosts in `NODE_ENV=production` (`403 MFA_REQUIRED`). |
| **Payload Cap & Zod v4 Validation** | `src/lib/envelope.ts`, `src/lib/validation/parse.ts` | `128 KB` JSON cap (`413 PAYLOAD_TOO_LARGE`) before parsing + strict `zod@4.6.7` schemas. |
| **CSRF, RBAC & IDOR Concealment** | `src/lib/auth/session.ts`, `src/app/api/v1/**` | Double-submit `X-CSRF-Token` + Origin checks (`403 CSRF_INVALID`); capability checks (`403`); concealed `404` for non-member cross-shop mutations. |
| **Media Quarantine & Fail-Closed AV** | `src/domain/media/pipeline.ts`, `src/lib/integrations/clamav.ts` | Private quarantine buckets, magic bytes, ClamAV `zINSTREAM` fail-closed (`503`), polyglot checks, binary EXIF/`tEXt` stripping, `READY + CLEAN` `/public` gate (`404` otherwise). |
| **Production Env & Log Redaction** | `src/lib/env.ts`, `src/lib/logger.ts` | `validateProductionEnvironment()` (`npm run verify:prod-env`) fails closed on unsafe defaults; logger redacts secrets, tokens, cookies, and `rawstudentid`. |
