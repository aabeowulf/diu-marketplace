# DIU Marketplace — Release Candidate `v1.0.0-rc.3`

**Candidate Version**: `v1.0.0-rc.3`  
**Release Date**: `2026-12-04`  
**Git Branch / Tags**: `main` -> annotated tag **`v1.0.0-rc.3`** (verified CI commit **`e0e080f`** / `e0e080f22991af2336e0595e07704e49b9f8f678` + RC3 release doc commit; prior tags **`v1.0.0-rc.1`** at `b930c26154873be21c41fb52cdfa890e98308b5e` and **`v1.0.0-rc.2`** at `adf10706b8f55579538eb2d52b633c18f5c79e2d` preserved untouched)  
**GitHub Actions Run ID**: [`47302804500`](https://github.com/aabeowulf/diu-marketplace/actions/runs/47302804500) (**G1/G2** & **G3** both `success`)  
**Canonical Package Manager & Lockfile**: `npm@11.19.1` (`package-lock.json` SHA-256: `BE09068492FA0F4A648137BDFB29A933B10721B76E42EBF08545FA3894E62720`)

---

## 1. Release Status Summary

| Category | Status | Scope / Basis |
| :--- | :--- | :--- |
| **Container CI Verified** | **VERIFIED** | GitHub Actions Run `47302804500` on commit `e0e080f` passed both `G1/G2` (`144938276109`) and `G3` (`144938276544`) end-to-end. |
| **Local Staging Verified** | **VERIFIED** | Full 5-container local Docker stack (`PostgreSQL 16.16`, `Redis 7`, `SeaweedFS S3`, `Mailpit`, `ClamAV`) verified `26/26` + `4/4` E2E on `a0a41a8`; host PGlite + compiled worker + `npm run verify:prod-env` verified cleanly on RC2/RC3. |
| **Production Infrastructure** | **PENDING** | Managed PostgreSQL 16+ (`sslmode=require`), Managed Redis 7+, private S3/R2 buckets, production ClamAV, and authenticated SMTP relay not provisioned. |
| **Institutional Approvals** | **PENDING** | DIU IT/OIDC client registration, Security Administrator TOTP + migrator exception sign-off, and Legal/Governance ratification pending. |
| **Public Production Deployment** | **NOT AUTHORIZED (`HOLD`)** | Do **not** expose publicly until all external infrastructure, credential, and governance gates in [PRODUCTION_HANDOFF_CHECKLIST.md](file:///F:/Projects/DIU%20Marketplace/PRODUCTION_HANDOFF_CHECKLIST.md) are signed off. |

---

## 2. Verified GitHub Actions CI Evidence (Run `47302804500` / Commit `e0e080f`)

| Gate / Step | Verified Output |
| :--- | :--- |
| **G1/G2 — Static, PGlite Tests, Builds & Image Audit** (`144938276109`) | Passed (`npm ci`, `npm audit --omit=dev --omit=optional` -> `found 0 vulnerabilities` on host & inside `runner`, `prisma validate`/`generate`, `typecheck`, `lint`, `npm test`, `npm run build`, `npm run build:worker`, `migrator` & `runner` image builds + security audit) |
| **Container Security Audit (`runner`)** | Non-root user `nextjs`, `NODE_ENV=production`, zero `.env*` leaks, `.prisma/client` + `.next/BUILD_ID` + `dist-worker/workers/run-once.js` + `public/` present, `prisma`/`@prisma/config`/`deepmerge-ts`/`effect`/`tsx`/`typescript`/`eslint`/`@playwright/test`/`prisma/` migrations absent |
| **Migrator Idempotency (`postgres:16-alpine`)** | Pass 1 applied `0001_initial_d16_schema` & `0002_d16_constraints_and_partial_indexes`; Pass 2 returned `No pending migrations to apply.` |
| **PostgreSQL 16.16 & Redis 7 Integration Suites** | Passed (`USE_PGLITE=false`, `RATE_LIMIT_BACKEND=redis`, `postgres-staging.test.ts` + `workflows-api.test.ts`) |
| **Real Prisma DB Query Inside `diu-ci-runner`** | `RUNNER_DB_QUERY=[{"pg_version":"16.16","account_count":8}]` |
| **Compiled Outbox Worker Inside `diu-ci-runner`** | `{"worker":"diu-marketplace-worker","outbox":{"processed":0,"succeeded":0,"failed":0},"aggregatedAnalyticsRows":0,"pausedGraduationShops":0,...}` (pure Node execution of `dist-worker/workers/run-once.js`, zero `tsx`) |
| **Live HTTP Smoke & Non-Loopback HTTPS MFA/Cookie Guard** | `{"smokeCheck":"PASS","baseUrl":"http://127.0.0.1:3000","database":"postgresql","rateLimitBackend":"redis","productsCount":4,"shopsCount":2,"adminMfaMode":"loopback_pass"}` and `HTTPS_FAIL_CLOSED_AND_COOKIE_CHECK=PASS` (`403` on dev MFA stub + `__Host-diu-session; Secure`) |
| **Docker-Based Playwright Chromium E2E** | **`4 passed (4.9s)`** against live `diu-ci-runner` backed by PostgreSQL 16.16 + Redis 7 (zero 404s, zero console errors) |
| **Container Log Leak Audit** | Passed (zero leaked secrets, tokens, `passwordHash`, or `rawStudentId`) |

---

## 3. Release Artifacts

- [RELEASE_MANIFEST.json](file:///F:/Projects/DIU%20Marketplace/RELEASE_MANIFEST.json)
- [PRODUCTION_HANDOFF_CHECKLIST.md](file:///F:/Projects/DIU%20Marketplace/PRODUCTION_HANDOFF_CHECKLIST.md)
- [FINAL_SECURITY_REVIEW.md](file:///F:/Projects/DIU%20Marketplace/FINAL_SECURITY_REVIEW.md)
- [DEPLOYMENT_GUIDE.md](file:///F:/Projects/DIU%20Marketplace/DEPLOYMENT_GUIDE.md)
- [ROLLBACK_RUNBOOK.md](file:///F:/Projects/DIU%20Marketplace/ROLLBACK_RUNBOOK.md)
- [PRODUCTION_GO_LIVE_CHECKLIST.md](file:///F:/Projects/DIU%20Marketplace/PRODUCTION_GO_LIVE_CHECKLIST.md)
- [PRODUCTION_ENVIRONMENT_TEMPLATE.md](file:///F:/Projects/DIU%20Marketplace/PRODUCTION_ENVIRONMENT_TEMPLATE.md)
- [KNOWN_LIMITATIONS.md](file:///F:/Projects/DIU%20Marketplace/KNOWN_LIMITATIONS.md)
