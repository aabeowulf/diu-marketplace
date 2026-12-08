# DIU Marketplace

**Campus-First Discovery & Direct-Contact Marketplace for Daffodil International University**  
Visual Identity: **Retro-Futurist Editorial Commerce** (`#1A120E`, `#3A2418`, `#6B4A2E`, `#A88462`, `#D5C4AE`, `#4A4A46`)

> DIU Marketplace is strictly a verified-student discovery and direct-contact storefront index. Online carts, payments, escrow, checkout, and stock/order fulfilment are excluded by architectural invariant.

---

## Current Engineering & Release Status

- **CI Containerized Staging Acceptance:** **PASSED** (`GitHub Actions Run #48100319640` on `staging/live-acceptance @ 6f165e1`: `G1/G2`, `G3`, `G4` w/ `set -o pipefail`)
- **Live DIU Institutional OIDC:** **NOT TESTED** (code & crypto/mock routes verified; real university IdP credentials unprovisioned)
- **External Production Services:** **NOT TESTED** (Managed PostgreSQL TLS+PITR, Redis TLS, Cloud S3/R2 IAM, Institutional TLS SMTP relay)
- **Persistent Institutional Staging:** **PENDING** ([INSTITUTIONAL_STAGING_PROVISIONING.md](./INSTITUTIONAL_STAGING_PROVISIONING.md))
- **Production Release Decision:** **NO-GO** ([RELEASE_READINESS_REPORT.md](./RELEASE_READINESS_REPORT.md))

---

## Architecture & Stack

- **Application:** Next.js `16.5.0` (App Router, `92` API route handlers implementing `107` HTTP operations — `89` OpenAPI v1.2-draft + `18` documented extensions verified via `npm run verify:openapi`, `18` UI pages, self-hosted fonts in `src/app/fonts/`)
- **Persistence:** Prisma `6.19.3` + PostgreSQL `16.x` (`0001`–`0004` migrations), with local PGlite fallback (`USE_PGLITE=true`) for development/automated local tests
- **Security & Auth:** Hybrid session (`__Host-diu-session` / `diu_session` + CSRF header) & Bearer tokens, `scrypt` password hashing, PKCE `S256` OIDC (`/api/v1/auth/oidc/{login,callback}`, Redis replay store fail-closed `503` in prod), RFC 6238 TOTP (`totp_enc:v1:` AES-256-GCM + 8 single-use recovery codes + Redis/PostgreSQL replay locks), trusted-proxy CIDR/hop-peeled IP rate limiting, server RBAC (`requireAdminCapability` including `roles:read`), strict DTO allowlists (`src/lib/dto/allowlists.ts`)
- **Media Safety:** Streaming upload limit (`req.body.getReader()` `413`), quarantine S3/local storage -> magic-byte check -> ClamAV `zINSTREAM` fail-closed scanning -> EXIF/XMP stripping + PNG (`@jsquash/png` WASM)/JPEG (`jpeg-js`)/WebP (`@jsquash/webp` WASM) `CARD` (`<= 1200px`) & `THUMBNAIL` (`<= 400px`) derivative generation -> `/api/v1/media/[mediaId]/public` (`max-age=60, must-revalidate` + `ETag`)
- **Background Worker:** Transactional outbox + retry/dead-letter handling (`src/workers/run-once.ts` -> `npm run worker:outbox`)

---

## Local Development & Verification

```bash
npm ci
npx prisma generate
npm run typecheck
npm run lint
npm run verify:openapi
npm test
npm run build
npm run build:worker
npm run test:e2e
```

Start local server with PGlite (`http://localhost:3000`):

```bash
USE_PGLITE=true ALLOW_DEV_MFA_STUB=true npm run dev
```

*(Or `npm run build` followed by `USE_PGLITE=true NODE_ENV=production APP_URL=http://localhost:3000 SESSION_SECRET=<32+-char-local> CSRF_SECRET=<32+-char-local> ALLOW_DEV_MFA_STUB=true npm run start`.)*

---

## Authoritative Project Documentation

- [DESIGN.md](./DESIGN.md) — Approved Retro-Futurist Editorial design system & tokens
- [AUTHENTICATION_AND_SECURITY.md](./AUTHENTICATION_AND_SECURITY.md) — Auth, OIDC, TOTP MFA, RBAC & security invariants
- [INSTITUTIONAL_STAGING_PROVISIONING.md](./INSTITUTIONAL_STAGING_PROVISIONING.md) — OIDC, infra, secret inventory & persistent staging spec
- [RELEASE_READINESS_REPORT.md](./RELEASE_READINESS_REPORT.md) — Audit & CI Run `#48100319640` verification ledger
- [FINAL_PROJECT_COMPLETION_REPORT.md](./FINAL_PROJECT_COMPLETION_REPORT.md) — Master Mission phase completion, 7-gate decision, & governance register
- [EVIDENCE_TO_REQUIREMENT_MATRIX.md](./EVIDENCE_TO_REQUIREMENT_MATRIX.md) — Complete requirement & finding traceability matrix (`COMPLETED`/`VERIFIED`/`PASSED`/`PENDING`/`BLOCKED`/`NOT TESTED`)
- [DIU_MARKETPLACE_INDEPENDENT_AUDIT.md](./DIU_MARKETPLACE_INDEPENDENT_AUDIT.md), [TECHNICAL_FINDINGS.md](./TECHNICAL_FINDINGS.md), [SECURITY_AUDIT.md](./SECURITY_AUDIT.md), [DATABASE_AUDIT.md](./DATABASE_AUDIT.md), [API_AUDIT_MATRIX.csv](./API_AUDIT_MATRIX.csv), [REMAINING_WORK_BACKLOG.md](./REMAINING_WORK_BACKLOG.md)
- [OPERATIONS_RUNBOOK.md](./OPERATIONS_RUNBOOK.md), [BACKUP_AND_RECOVERY.md](./BACKUP_AND_RECOVERY.md), [INCIDENT_RESPONSE.md](./INCIDENT_RESPONSE.md), [ROLLBACK_RUNBOOK.md](./ROLLBACK_RUNBOOK.md), [PRODUCTION_DEPLOYMENT_RUNBOOK.md](./PRODUCTION_DEPLOYMENT_RUNBOOK.md)
- [UAT_ACCEPTANCE_REPORT.md](./UAT_ACCEPTANCE_REPORT.md) — Role-based UAT ledger (automated vs pending institutional tester sign-off)
- Original Planning & Schema Docs: [API_DOCUMENTATION.md](./API_DOCUMENTATION.md), [DATABASE_SCHEMA.md](./DATABASE_SCHEMA.md), [DIU_Marketplace_Planning_Closure_Update_v1.2.md](./DIU_Marketplace_Planning_Closure_Update_v1.2.md) *(historically captured 2 December 2026 source bundle artifacts remain alongside the live implementation)*
