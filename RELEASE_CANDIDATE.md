# DIU Marketplace — Release Candidate `v1.0.0-rc.1`

**Candidate Version**: `v1.0.0-rc.1`  
**Release Date**: `2026-12-03`  
**Workspace**: `F:/Projects/DIU Marketplace`  
**Git Branch / Tag**: `main` -> annotated tag `v1.0.0-rc.1` (code commit `a0a41a8ad0d114f13e778af9a972c2eca7712514`, local repository initialized with secret/storage/DB `.gitignore` exclusions; not pushed remotely)  
**Lockfile SHA-256 (`package-lock.json`)**: `BE09068492FA0F4A648137BDFB29A933B10721B76E42EBF08545FA3894E62720`

---

## 1. Release Scope & Architectural Baseline

- **Product Boundary**: Campus-First Discovery & Direct-Contact Marketplace for Daffodil International University (*"Campus First. Expand Later."*). Explicitly excludes shopping carts, checkout, online payments, refunds, orders, courier fulfilment, per-variant stock counts, and visitor tracking profiles.
- **Specification Traceability**:
  - `D-16` 53 logical tables (`T01`–`T53`) + 6 isolated provisional/auth tables (`60` total PostgreSQL base tables including `_prisma_migrations`).
  - `D-17` 17 workflows (`WF-01`–`WF-17`), isolated `GAP-02` `ShopOwnershipTransfer`, server-derived `GAP-06` invite expiry, and `GAP-20` reconciled `ShopStatus`.
  - `D-18` / OpenAPI v1.2-draft: `89/89` spec operations implemented (`0` missing) + `11` health/OpenAPI/adapter endpoints (`100` HTTP route handlers total).
- **Hardening Applied for RC1**:
  - Resolved `zod` `HIGH` advisory `GHSA-mrhx-c7xc-m3w5` (`CWE-770`) by upgrading `zod@3.25.76` -> `zod@4.6.7`, updating `z.record(z.string(), z.unknown())` schema calls in [schemas.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/validation/schemas.ts), and adding a strict `131,072`-byte (`128 KB`) raw JSON request body cap in [envelope.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/envelope.ts).
  - Removed unused `vitest` / `@vitejs/plugin-react` dev packages (`npm audit` reduced to `0 critical, 0 moderate, 0 low, 4 high` Prisma v6 CLI/migration advisories documented in [FINAL_SECURITY_REVIEW.md](file:///F:/Projects/DIU%20Marketplace/FINAL_SECURITY_REVIEW.md)).
  - Enforced loopback-only scope for `ALLOW_DEV_MFA_STUB=true` in `NODE_ENV=production` (`src/lib/auth/session.ts`) and added `validateProductionEnvironment()` / `npm run verify:prod-env` (`src/lib/env.ts`, `scripts/verify-prod-env.ts`).
  - Expanded structured log redaction (`src/lib/logger.ts`) to match exact keys and `/password|secret|token|cookie|authorization|credential|privatekey|apikey|rawstudentid/i`.
  - Hardened [.gitignore](file:///F:/Projects/DIU%20Marketplace/.gitignore) to exclude `.env`, `.env.*` (except sanitized `*.example`), keys/certs (`*.pem`, `*.key`, `*.crt`, `*.p12`, `*.pfx`), local DB/backup artifacts (`*.db`, `*.sqlite*`, `*.dump`, `*.sql.bak`), and runtime directories (`storage/`, `logs/`, `.next/`, `node_modules/`).

---

## 2. Final Verification Evidence (Observed Post-`zod@4.6.7` Upgrade)

| Gate | Environment | Observed Result |
| :--- | :--- | :--- |
| **Dependency Audit** | `npm audit` / `npm audit --omit=dev` | `0 critical, 0 moderate, 0 low, 4 high` (`prisma@6.19.3` CLI transitive advisories only; `zod` `GHSA-mrhx-c7xc-m3w5` resolved) |
| **Prod Env Guard** | `npm run verify:prod-env` (local staging env) | Fail-closed exit `1` rejecting non-prod `NODE_ENV`, HTTP `APP_URL`, missing secrets, staging S3 key |
| **Schema & Migrations** | `PostgreSQL 16.16` (`USE_PGLITE=false`) | `0001_initial_d16_schema`, `0002_d16_constraints_and_partial_indexes` verified & idempotent |
| **Static Analysis** | TypeScript 5.8.3 + ESLint 9.26.0 | `npm run typecheck` (`0` errors); `npm run lint` (`0` errors, `0` warnings) |
| **Unit, Adapter, Staging & API Suites** | Live `postgres:16-alpine`, `redis:7-alpine`, `chrislusf/seaweedfs`, `axllent/mailpit`, `clamav/clamav:stable` | **`26 pass, 0 fail, 0 skipped`** across `5` suites (`adapters` 6, `postgres-staging` 4, `staging-services` 5, `workflows-api` 2, `domain-rules` 9) in `38.89s` |
| **Production Next.js Build** | `USE_PGLITE=false`, WASM SWC + `--webpack` | Compiled cleanly (`48s` webpack, `44s` TypeScript); all routes built |
| **Playwright Chromium E2E** | Live `next start` backed by Docker PostgreSQL 16.16 + S3 + Redis + Mailpit + ClamAV | **`4/4 passed (28.7s)`** |

---

## 3. Release Artifacts & Handoff Package

- [RELEASE_MANIFEST.json](file:///F:/Projects/DIU%20Marketplace/RELEASE_MANIFEST.json)
- [PRODUCTION_HANDOFF_CHECKLIST.md](file:///F:/Projects/DIU%20Marketplace/PRODUCTION_HANDOFF_CHECKLIST.md)
- [RELEASE_CANDIDATE.md](file:///F:/Projects/DIU%20Marketplace/RELEASE_CANDIDATE.md)
- [PRODUCTION_GO_LIVE_CHECKLIST.md](file:///F:/Projects/DIU%20Marketplace/PRODUCTION_GO_LIVE_CHECKLIST.md)
- [PRODUCTION_ENVIRONMENT_TEMPLATE.md](file:///F:/Projects/DIU%20Marketplace/PRODUCTION_ENVIRONMENT_TEMPLATE.md)
- [ROLLBACK_RUNBOOK.md](file:///F:/Projects/DIU%20Marketplace/ROLLBACK_RUNBOOK.md)
- [FINAL_SECURITY_REVIEW.md](file:///F:/Projects/DIU%20Marketplace/FINAL_SECURITY_REVIEW.md)
- [KNOWN_LIMITATIONS.md](file:///F:/Projects/DIU%20Marketplace/KNOWN_LIMITATIONS.md)
