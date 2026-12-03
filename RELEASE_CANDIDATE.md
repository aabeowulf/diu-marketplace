# DIU Marketplace — Release Candidate `v1.0.0-rc.1`

**Candidate Version**: `1.0.0-rc.1`  
**Release Date**: `2026-12-03`  
**Workspace**: `F:/Projects/DIU Marketplace`  
**VCS Tag Status**: No `.git` repository exists in workspace (`Test-Path .git === false`); Git RC tag creation skipped per release policy.

---

## 1. Release Scope & Architectural Baseline

- **Product Boundary**: Campus-First Discovery & Direct-Contact Marketplace for Daffodil International University (*"Campus First. Expand Later."*). Explicitly excludes shopping carts, checkout, online payments, refunds, orders, courier fulfilment, per-variant stock counts, and visitor tracking profiles.
- **Specification Traceability**:
  - `D-16` 53 logical tables (`T01`–`T53`) + 6 isolated provisional/auth tables (`60` total PostgreSQL base tables including `_prisma_migrations`).
  - `D-17` 17 workflows (`WF-01`–`WF-17`), isolated `GAP-02` `ShopOwnershipTransfer`, server-derived `GAP-06` invite expiry, and `GAP-20` reconciled `ShopStatus`.
  - `D-18` / OpenAPI v1.2-draft: `89/89` spec operations implemented (`0` missing) + `11` health/OpenAPI/adapter endpoints (`100` HTTP route handlers total).
- **Hardening Applied for RC1**:
  - Removed unused `vitest` / `@vitejs/plugin-react` dev packages (`npm audit` reduced to `0 critical, 0 moderate, 0 low, 5 high` transitive/semver advisories).
  - Enforced loopback-only scope for `ALLOW_DEV_MFA_STUB=true` in `NODE_ENV=production` (`src/lib/auth/session.ts`) and added `validateProductionEnvironment()` / `npm run verify:prod-env` (`src/lib/env.ts`, `scripts/verify-prod-env.ts`).
  - Expanded structured log redaction (`src/lib/logger.ts`) to match exact keys and `/password|secret|token|cookie|authorization|credential|privatekey|apikey|rawstudentid/i`.

---

## 2. Final Verification Evidence (Observed Post-Hardening)

| Gate | Environment | Observed Result |
| :--- | :--- | :--- |
| **Schema & Migrations** | `PostgreSQL 16.16` (`USE_PGLITE=false`) | `npx prisma generate` ok; `npx prisma migrate deploy` idempotent (`No pending migrations to apply.`) |
| **Static Analysis** | TypeScript 5.8 + ESLint 9 | `npm run typecheck` (`0` errors); `npm run lint` (`0` errors, `0` warnings) |
| **Unit, Adapter, Staging & API Suites** | Live `postgres:16-alpine`, `redis:7-alpine`, `chrislusf/seaweedfs`, `axllent/mailpit`, `clamav/clamav:stable` | **`26 pass, 0 fail`** across `5` suites (`adapters` 6, `postgres-staging` 4, `staging-services` 5, `workflows-api` 2, `domain-rules` 9) |
| **Production Next.js Build** | `USE_PGLITE=false`, WASM SWC + `--webpack` | `48/48` routes compiled cleanly |
| **Playwright Chromium E2E** | Live `next start` backed by Docker PostgreSQL 16.16 + S3 + Redis + Mailpit + ClamAV | **`4/4 passed (1.1m)`** |

---

## 3. Release Artifacts & Handoff Package

- [RELEASE_CANDIDATE.md](file:///F:/Projects/DIU%20Marketplace/RELEASE_CANDIDATE.md)
- [PRODUCTION_GO_LIVE_CHECKLIST.md](file:///F:/Projects/DIU%20Marketplace/PRODUCTION_GO_LIVE_CHECKLIST.md)
- [PRODUCTION_ENVIRONMENT_TEMPLATE.md](file:///F:/Projects/DIU%20Marketplace/PRODUCTION_ENVIRONMENT_TEMPLATE.md)
- [ROLLBACK_RUNBOOK.md](file:///F:/Projects/DIU%20Marketplace/ROLLBACK_RUNBOOK.md)
- [FINAL_SECURITY_REVIEW.md](file:///F:/Projects/DIU%20Marketplace/FINAL_SECURITY_REVIEW.md)
