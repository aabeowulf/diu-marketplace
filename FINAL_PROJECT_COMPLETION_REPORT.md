# DIU Marketplace — Final Project Completion Report

**Report Date:** 2026-12-08  
**Repository:** `https://github.com/aabeowulf/diu-marketplace`  
**Active Branch:** `staging/live-acceptance` (`main` preserved untouched at `c51e442`)  
**Verified Engineering Baseline Commit:** `89019e091891c13257a3c3b076968abe3d348c6c` (GitHub Actions Run `#48017747567`)  
**Previous Live Staging Acceptance Baseline:** `4394da97d1c5a45ec82c9ad8ee220f826aa69368` (GitHub Actions Run `#47997020189`), `d7484af`  
**Overall Project Status:** **PARTIALLY COMPLETE** *(Application Engineering & Containerized CI Staging Acceptance: **PASSED** | External Institutional Provisioning, Human UAT, Governance Sign-Offs & Production Release: **PENDING EXTERNAL APPROVAL / BLOCKED / NO-GO**)*

---

## 1. Executive Summary

DIU Marketplace's core software platform, security controls, media sanitization pipeline, Retro-Futurist Editorial Commerce UI, hardened Docker targets (`migrator` / `runner`), and 5-service containerized CI verification (`PostgreSQL 16.16`, `Redis 7.4.12`, `SeaweedFS 4.56 S3`, `Mailpit v1.34.1`, `ClamAV 1.5.5`) are implemented, tested, and verified on an authorized GitHub Actions `ubuntu-latest` Linux runner (Runs `#47997020189` & `#48017747567`).

Because DIU IT institutional OIDC credentials (`sso.diu.edu.bd`), persistent cloud hosting (managed TLS PostgreSQL 16 + PITR, Redis TLS, AWS S3/Cloudflare R2 IAM, authenticated TLS SMTP relay, DNS/TLS ingress), human stakeholder UAT, and legal/governance approvals remain external prerequisites, **no production deployment was performed** and the Phase 9 release gate remains **`NO-GO`**.

---

## 2. Phase Gate Completion Matrix (Phases 0–10)

| Phase | Name | Machine-Readable Status | Verification Basis & Key Blocker |
| :--- | :--- | :--- | :--- |
| **Phase 0** | Project Forensic Audit & Baseline | **VERIFIED** | Audited git branches (`staging/live-acceptance` vs `main`), `92` API route handlers, `18` UI pages, `4` migrations (`0001`–`0004`), Runs `#47997020189` & `#48017747567`, and reconciled stale doc conflicts in `README.md`, `AUTHENTICATION_AND_SECURITY.md`, `KNOWN_LIMITATIONS.md`, `DEPLOYMENT_GUIDE.md`, and `DIU_INSTITUTIONAL_PRODUCTION_HANDOFF.md`. (`main` branch protection HTTP `403` under current PAT — unverified via API.) |
| **Phase 1** | Application Completeness & Functional Acceptance | **PASSED** (Automated) | `54/54` Next.js build routes, `6/6` Playwright E2E journeys, `4/4` API workflow suites (`workflows-api.test.ts`), and `10/10` domain/OpenAPI parity checks pass cleanly; marketplace excludes carts/checkout/payments/stock. |
| **Phase 2** | Authentication & Security Completion | **PASSED** (Code & Crypto) / **NOT TESTED** (Live DIU IdP) | PKCE `S256` OIDC routes, JWKS cache + key-rotation refresh, strict `azp`/`nbf`/`iat`, `consumeOidcTransactionOnce()`, AES-256-GCM TOTP (`totp_enc:v1:`), Redis `SET NX PX` replay locks (fail-closed `503`), concurrent recovery codes, RBAC (`18/18` admin handlers checked), CSRF, DTO allowlists (`GAP-01`), and headers verified. Live DIU SSO unprovisioned. |
| **Phase 3** | Database & Media Pipeline Acceptance | **PASSED** (CI Containers) | Migrations `0001`–`0004` idempotent (2 passes in `G3` & `G4`), `postgres:16.16-alpine` + `redis:7.4.12-alpine` + `seaweedfs:4.56` + `mailpit:v1.34.1` + `clamav:1.5.5` verified (`5/5` live container tests + `16/16` live adapter/workflow tests + PNG/JPEG/WebP resize & EICAR reject). |
| **Phase 4** | Persistent Institutional Staging | **BLOCKED / PENDING** | Persistent Linux host/VPS, domain DNS/TLS, managed DB PITR, cloud S3/R2, TLS SMTP relay, and live DIU OIDC credentials are unprovisioned; documented in [INSTITUTIONAL_STAGING_PROVISIONING.md](./INSTITUTIONAL_STAGING_PROVISIONING.md). |
| **Phase 5** | GitHub Actions & CI/CD Hardening | **PASSED** | Hardened [.github/workflows/ci.yml](./.github/workflows/ci.yml) with `permissions: contents: read`, workflow `concurrency`, immutable action commit SHAs (`checkout@11d5960a...`, `setup-node@49933ea5...`, `upload-artifact@ea165f8d...`), two-pass migration idempotency in `G4`, and artifact log capture (`Run #48017747567` all `3` jobs green). |
| **Phase 6** | User Acceptance Testing | **PENDING EXTERNAL APPROVAL** | Automated journeys for all `5` roles verified in Playwright/API suites ([UAT_ACCEPTANCE_REPORT.md](./UAT_ACCEPTANCE_REPORT.md)); live human stakeholder UAT sign-off unexecuted pending persistent staging. |
| **Phase 7** | Performance, Accessibility & Operations | **COMPLETED** (Local Measured + Ops Docs) | Measured 20-concurrent route benchmark (`0` HTTP errors locally under `USE_PGLITE=true`), `prefers-reduced-motion` + WCAG keyboard/label/alt/landmark check (`7/7` routes `0` errors), and delivered [OPERATIONS_RUNBOOK.md](./OPERATIONS_RUNBOOK.md), [BACKUP_AND_RECOVERY.md](./BACKUP_AND_RECOVERY.md), [INCIDENT_RESPONSE.md](./INCIDENT_RESPONSE.md). External multi-user PostgreSQL load test pending persistent staging. |
| **Phase 8** | Institutional Governance & Approval | **PENDING EXTERNAL APPROVAL** | Stakeholder deliverables registered across DIU IT, Infrastructure/Cloud Ops, Security Admin, and Legal; zero formal institutional approvals obtained yet. |
| **Phase 9** | Production Readiness Gate | **NO-GO** | Code/CI checks pass, but live DIU OIDC, persistent staging, external managed infrastructure, UAT sign-offs, and institutional governance approvals block production cutover. |
| **Phase 10** | Controlled Production Release | **BLOCKED / NOT STARTED** | Strict cutover steps documented in [PRODUCTION_DEPLOYMENT_RUNBOOK.md](./PRODUCTION_DEPLOYMENT_RUNBOOK.md); awaiting Phase 9 `GO` and explicit owner authorization. |

### Requirement-to-Evidence Matrix (Phase 0 Baseline)

| Req ID | Source Document | Implementation | Verification Evidence | Gap / Dependency | Priority | Acceptance Criteria |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `REQ-CAT-01` | `DESIGN.md`, `PRODUCT.md` | Public discovery, `/`–`/about`, `/api/v1/shops`, `/api/v1/products`, direct contact only | `Playwright 6/6`, `OpenAPI 89-op parity` | External UAT sign-off | P1 | Zero carts/checkout; contact click `202` |
| `REQ-AUTH-01` | `AUTHENTICATION_AND_SECURITY.md` | `oidc/{login,callback}`, `oidc.ts`, `session.ts`, PKCE `S256` + JWKS + `consumeOidcTransactionOnce` | `adapters.test.ts` (12/12), `workflows-api.test.ts` (4/4), CI `G4` | DIU IT live SSO client | P0 | Real student login creates `SUBMITTED` case |
| `REQ-MFA-01` | `AUTHENTICATION_AND_SECURITY.md` | AES-256-GCM TOTP (`totp_enc:v1:`), 8 single-use recovery codes, Redis `SET NX PX` replay lock, `adminResetUserMfa` | `workflows-api.test.ts` (concurrent `Promise.all`, fail-closed `503`), CI `G3` HTTPS check | Real admin enrollment in staging/prod | P0 | `ALLOW_DEV_MFA_STUB=false` + enrolled admins |
| `REQ-MED-01` | `DEPLOYMENT_GUIDE.md` | Quarantine upload -> magic bytes -> ClamAV `zINSTREAM` -> PNG/JPEG/`@jsquash/webp` resize & EXIF strip -> `/public` | `staging-services.test.ts` (`5/5`), `adapters.test.ts` (`1600x800` WebP/PNG/JPEG) | Cloud S3/R2 IAM buckets | P0 | Infected EICAR `422`; outage `503`; private S3 `403` |
| `REQ-INF-01` | `INSTITUTIONAL_STAGING_PROVISIONING.md` | `Dockerfile` (`migrator`/`runner`), `docker-compose.staging.yml`, `.github/workflows/ci.yml` | CI Runs `#47997020189` & `#48017747567` (`G1/G2`, `G3`, `G4` `success`) | Persistent VPS/cloud + PITR/TLS | P0 | Persistent `/api/v1/health` `200` + `verify:prod-env` `0` |

---

## 3. Architecture & Implementation Summary

- **Frontend / Web Tier:** Next.js `16.5.0` App Router (`React 19.1`), Retro-Futurist Editorial Commerce UI (`#1A120E`, `#3A2418`, `#6B4A2E`, `#A88462`, `#D5C4AE`, `#4A4A46`), self-hosted font faces (`src/app/fonts/`), `18` UI pages (`page.tsx`).
- **Backend / API Tier:** `92` Next.js route handlers implementing `89` operations aligned with `DIU_Marketplace_API_Contract_OpenAPI_v1.2-draft.yaml`, Zod `.strict()` schemas ([src/lib/validation/schemas.ts](./src/lib/validation/schemas.ts)), field allowlists ([src/lib/dto/allowlists.ts](./src/lib/dto/allowlists.ts)), and fail-closed `ApiException` envelopes ([src/lib/envelope.ts](./src/lib/envelope.ts)).
- **Data & Background Tier:** Prisma `6.19.3` + PostgreSQL `16` (`pg@8.16.0`, pool max `15`, migrations `0001`–`0004`) plus compiled standalone worker (`src/workers/run-once.ts` -> `dist-worker/workers/run-once.js`) consuming transactional outbox events (`FOR UPDATE SKIP LOCKED`, 3-attempt dead-letter transition).
- **Container & Build Isolation:** Multi-stage [Dockerfile](./Dockerfile) cleanly isolates `--target migrator` (Prisma CLI + migrations) from `--target runner` (UID `1001 nextjs`, `npm ci --omit=dev --omit=optional --ignore-scripts`, `0` Prisma CLI/devDependencies).

---

## 4. Completed Functionality

- **Public Marketplace:** Full-bleed atmospheric DIU campus hero (`src/app/page.tsx`), `IDX / 01`–`05` categories, `/discover` filter/search, `/shops`, `/shops/[slug]`, `/products/[productId]` (`ProductGallery`), `/categories`, `/about`, seller direct contacts (`WhatsApp`/phone), Ashulia pickup metadata, contact-click tracking (`202`), zero cart/checkout/stock fields.
- **Authentication & Accounts:** Registration, verification, `scrypt` password login, password reset, session cookie/Bearer hybrid auth, PKCE `S256` OIDC endpoints (`/api/v1/auth/oidc/{login,callback}`), self-service TOTP enroll/confirm/disable + recovery codes (`/api/v1/me/mfa/totp/*`, `/dashboard/profile`), admin step-up MFA reset (`/api/v1/admin/accounts/[accountId]/mfa/reset`).
- **Seller Workspace:** Eligibility submission (`/dashboard/eligibility`), shop creation/profile/publication/pause/delete/transfer (`/dashboard/shops/*`), product revisions & publishing, multi-format quarantine media upload, team invitations with server-derived expiration (`GAP-06`), analytics summary (`contactClicks`).
- **Platform Administration:** `/admin` console + `18` `/api/v1/admin/*` handlers gated by `requireAdminCapability()`, eligibility review, shop/product moderation & appeals (`GAP-20`), policy management, audit log inspection (`AuditEvent`), and dead-letter job replay.

---

## 5. Database & API Verification

- **Schema & Migrations Verified:** `0001_initial_d16_schema`, `0002_d16_constraints_and_partial_indexes`, `0003_policy_scope_uniqueness_and_nan_guards`, `0004_mfa_recovery_codes`.
- **CI PostgreSQL 16 Verification (`Run #48017747567`):**
  - `G3` ran `--target migrator` Pass 1 + Pass 2 cleanly against `postgres:16-alpine`, ran `postgres-staging.test.ts` + `workflows-api.test.ts`, ran live `PrismaPg` SQL inside `runner` container, and executed `npm run worker:outbox`.
  - `G4` verified dedicated target `127.0.0.1:5432/diu_marketplace_staging`, applied `0001`–`0004` (`prisma-migrate.log`), confirmed Pass 2 `No pending migrations to apply.`, and completed `npm run db:seed` (`prisma-seed.log`).
- **OpenAPI Parity:** `domain-security.test.ts` verified all `89` OpenAPI v1.2-draft operations map cleanly; `18/18` `/api/v1/admin/*` route handlers verified enforcing `requireAdminCapability(...)`.

---

## 6. Security Assessment

- **Runtime Controls Verified:** Server RBAC + `mfaVerified` admin checks; `requireShopRole` `404` IDOR concealment; CSRF enforcement on cookie mutations; `scrypt` password hashing (`N=16384`); `__Host-diu-session` + `Secure` enforced under HTTPS (`G3` verified); AES-256-GCM `totp_enc:v1:` secrets; 4-way concurrent recovery code single-use lock (`Promise.all`); fail-closed `503` on Redis outage for MFA; OIDC JWKS key rotation + unknown-`kid` refresh + strict `azp`/`nbf`/`iat`/`nonce` + atomic `consumeOidcTransactionOnce()`; residential pickup blocker (`DATA-012`); `GAP-01` DTO isolation; structured log redaction (`logger.ts`); strict production CSP headers (`default-src 'self'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `X-Powered-By: null`).
- **Dependency Hygiene:** `npm audit --omit=dev --omit=optional` -> **`0` vulnerabilities** locally and inside CI `runner` (`G1/G2`). (`GHSA-ggr8-5vv4-36mx` / `GHSA-7589-6fvf-x4pw` remain isolated strictly to Prisma `devOptional` packages in `migrator`, absent from `runner`.)

---

## 7. Automated Testing Evidence

- **Local Latest Suite (`task-4053` + `task-4127` + `task-4289`):**
  - `npm run typecheck`: exit `0`
  - `npm run lint`: exit `0`
  - `npm audit --omit=dev --omit=optional`: `0 vulnerabilities`
  - `npm test`: **`32` passed, `0` failed** across 4 local suites (`1` live-Docker suite skipped locally when `STAGING_SERVICES_LIVE` unset)
  - `npm run build`: `54/54` routes compiled; `npm run build:worker`: exit `0`
  - `npm run test:e2e`: **`6` passed (`23.4s`)** against local production server (`npm run start`)
- **Live Docker CI Staging Suite (`Run #48017747567`, commit `89019e0`):**
  - `staging-services-live.log` (`STAGING_SERVICES_LIVE=true`): **`5` passed, `0` failed** (`30.66s`) — Postgres 16 (`57.7ms`), Redis 7 (`13.9ms`), Mailpit (`24.7ms`), SeaweedFS S3 (`49.2ms`), ClamAV (`19.5ms`).
  - `live-workflows-and-adapters.log` (`USE_PGLITE=false`, live Postgres 16 + Redis 7 + S3 + ClamAV): **`16` passed, `0` failed** (`12/12` `adapters.test.ts` + `4/4` `workflows-api.test.ts`, `5.48s`).

---

## 8. GitHub Actions Evidence

- **Hardened Workflow ([.github/workflows/ci.yml](./.github/workflows/ci.yml)):** Top-level `permissions: contents: read`, workflow `concurrency`, and immutable commit SHAs (`actions/checkout@11d5960a326750d5838078e36cf38b85af677262`, `actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020`, `actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02`).
- **Latest Verified Passing Run (`#48017747567` on `staging/live-acceptance` @ `89019e091891c13257a3c3b076968abe3d348c6c`):**
  - `G1/G2`: `success` (`5m15s`)
  - `G3`: `success` (`5m8s`)
  - `G4`: `success` (`2m14s`)
  - Uploaded & verified `live-staging-acceptance-logs`: `compose-ps.txt` shows all `5` pinned containers `healthy`. *(Prior baseline Run `#47997020189` @ `4394da9` also passed `3/3` jobs.)*

---

## 9. Persistent Staging Status

**Status: `PENDING` / `NOT PROVISIONED`.** CI containers in Run `#48017747567` are ephemeral and torn down after completion. Persistent Linux hosting, DNS, TLS termination, GitHub `staging` Environment secrets, managed DB/Redis/S3/SMTP/ClamAV endpoints, and monitoring remain pending external provisioning per [INSTITUTIONAL_STAGING_PROVISIONING.md](./INSTITUTIONAL_STAGING_PROVISIONING.md).

---

## 10. Institutional OIDC Status

**Status: `NOT TESTED` (Live IdP Unprovisioned); Code/Crypto `PASSED`.** OIDC PKCE `S256` endpoints and cryptographic/replay hardening are complete and verified against mocked/local keys. Real DIU SSO testing requires DIU IT registration (`DIU_OIDC_ISSUER`, `DIU_OIDC_CLIENT_ID`, `DIU_OIDC_CLIENT_SECRET`, HTTPS `DIU_OIDC_REDIRECT_URI`).

---

## 11. External Infrastructure Status

| Service | Ephemeral CI Docker Staging | External Persistent / Production Service |
| :--- | :--- | :--- |
| PostgreSQL 16 | **PASSED** (`postgres:16.16-alpine`) | **NOT TESTED** (TLS + PITR + restore drill pending) |
| Redis 7+ | **PASSED** (`redis:7.4.12-alpine`) | **NOT TESTED** (`rediss://` / VPC + `noeviction` pending) |
| Object Storage | **PASSED** (`chrislusf/seaweedfs:4.56`) | **NOT TESTED** (Private Cloud S3/R2 + IAM pending) |
| SMTP | **PASSED** (`axllent/mailpit:v1.34.1`) | **NOT TESTED** (Authenticated TLS relay + SPF/DKIM/DMARC pending) |
| ClamAV | **PASSED** (`clamav/clamav:1.5.5`) | **NOT TESTED** (Dedicated persistent `clamd` + `freshclam` pending) |

---

## 12. Accessibility and Performance Assessment

- **WCAG 2.1 AA / Accessibility (Observed via Playwright `reducedMotion: 'reduce'` across 7 core routes):** `reducedMatches: true`, `unlabeledInputs: 0`, `imgsWithoutAlt: 0`, `h1Count: 1`, `overflowX: false`, `hasLandmarkMain: true`, keyboard `Tab` focus `A` cleanly verified (`task-4289`). Prior full 18-route multi-viewport audit confirmed `totalLowC: 0`, `totalOvf: 0`, `totalUnInp: 0`.
- **Concurrent Latency Measurement (`20` concurrent requests x `5` routes on local single-process `next start` + `USE_PGLITE=true`):**
  - `/`: `20/20` OK, `p50: 1345.1ms`, `p95: 1422.8ms`
  - `/api/v1/health`: `20/20` OK, `p50: 305.8ms`, `p95: 307.3ms`
  - `/api/v1/shops`: `20/20` OK, `p50: 303.1ms`, `p95: 304.1ms`
  - `/api/v1/products`: `20/20` OK, `p50: 421.0ms`, `p95: 422.2ms`
  - `/discover`: `20/20` OK, `p50: 76.0ms`, `p95: 76.5ms`
  *(Note: Local PGlite runs in-process WASM SQL inside Node's event loop; multi-user PostgreSQL 16 concurrency load testing must execute on persistent staging before production launch.)*

---

## 13. UAT Results

- **Automated Role Coverage (`5/5` roles):** **PASSED** across automated E2E + API workflow suites.
- **Human Institutional Tester UAT:** **`PENDING EXTERNAL APPROVAL` / `NOT TESTED`** — recorded transparently in [UAT_ACCEPTANCE_REPORT.md](./UAT_ACCEPTANCE_REPORT.md).

---

## 14. Stakeholder Approval Register

| Approver Role | Approval Scope | Date | Reference | Status |
| :--- | :--- | :--- | :--- | :--- |
| DIU IT / Identity Team | OIDC sandbox/prod registration, claim mappings, cutover auth | — | [INSTITUTIONAL_STAGING_PROVISIONING.md](./INSTITUTIONAL_STAGING_PROVISIONING.md) | **PENDING EXTERNAL APPROVAL** |
| Infrastructure / Cloud Ops | Managed PG16 TLS+PITR, Redis, S3/R2, ClamAV, SMTP, DNS/TLS host | — | [DEPLOYMENT_GUIDE.md](./DEPLOYMENT_GUIDE.md) | **PENDING EXTERNAL APPROVAL** |
| Security Administrator | Production secrets, `ALLOW_DEV_MFA_STUB=false`, Admin TOTP, `migrator` exception | — | [DIU_INSTITUTIONAL_PRODUCTION_HANDOFF.md](./DIU_INSTITUTIONAL_PRODUCTION_HANDOFF.md) | **PENDING EXTERNAL APPROVAL** |
| Legal / Platform Governance | Retention (`14` vs `30` days), `GAP-02`, `GAP-06`, `GAP-20` ratification | — | [DIU_INSTITUTIONAL_PRODUCTION_HANDOFF.md](./DIU_INSTITUTIONAL_PRODUCTION_HANDOFF.md) | **PENDING EXTERNAL APPROVAL** |
| Project Owner | UAT sign-off & Phase 10 production launch authorization | — | [PRODUCTION_DEPLOYMENT_RUNBOOK.md](./PRODUCTION_DEPLOYMENT_RUNBOOK.md) | **PENDING EXTERNAL APPROVAL** |

---

## 15. Outstanding Defects

- **Zero critical/high application code defects** remain open in locally or CI-tested scope.
- **Repository Configuration Note:** `main` branch protection settings returned `HTTP 403` via the local PAT and could not be independently read/verified via CLI; project owner must verify GitHub branch protection rules directly in repository settings.
- **Local Workstation Constraint:** Docker Desktop Linux Engine remains unable to boot on this RAM-constrained Windows workstation (container verification executed cleanly on `ubuntu-latest` CI instead).

---

## 16. External Dependencies

1. Confidential DIU OIDC client & endpoints (`DIU_OIDC_ISSUER`, client ID/secret, allowlisted HTTPS redirect URI).
2. Persistent staging & production hosting (Linux container runtime, HTTPS WAF/ingress, DNS).
3. Managed PostgreSQL 16 (`?sslmode=require`, PITR, separate DDL/DML roles).
4. Private Redis 7+ (`rediss://`/VPC, `AUTH`, `noeviction`).
5. Private S3/R2 buckets (`BlockPublicAccess`, path-style HTTPS, IAM keys, lifecycle rules).
6. Institutional TLS SMTP relay (SPF/DKIM/DMARC verified).
7. Dedicated ClamAV service (`>= 2 GB` RAM, `freshclam`).
8. Human institutional UAT testers & written stakeholder sign-offs.

---

## 17. Production Readiness Decision

### **Decision: `NO-GO`**

Production deployment is **NOT authorized** until: (1) external infrastructure and DIU OIDC credentials are provisioned on persistent staging, (2) backup restore drill, persistent staging smoke tests, and human UAT pass cleanly, (3) all Stakeholder Approval Register items transition from **PENDING** to approved, (4) `NODE_ENV=production npm run verify:prod-env` exits `0` against actual production environment configuration, and (5) explicit project-owner launch authorization is granted under [PRODUCTION_DEPLOYMENT_RUNBOOK.md](./PRODUCTION_DEPLOYMENT_RUNBOOK.md).

---

## 18. Deployment History

- **Production Deployments Executed:** **None** (`0` production deployments; strict compliance with zero unauthorized production deployment rule).
- **CI Containerized Staging Verification Runs Executed:** GitHub Actions Run `#47997020189` (`staging/live-acceptance` @ `4394da9`, `success`) and Run `#48017747567` (`staging/live-acceptance` @ `89019e0`, `success`).

---

## 19. Remaining Action Register

1. Project Owner / GitHub Admin: Verify GitHub branch protection rules on `main` & create protected `staging` / `production` GitHub Environments; supply real secrets exclusively through Secret Manager / GitHub Environment Secrets.
2. Infrastructure / Cloud Ops: Provision persistent staging & production PostgreSQL 16 (TLS+PITR), Redis (`noeviction`), private path-style S3/R2 buckets, ClamAV (`freshclam`), TLS SMTP relay, DNS/TLS ingress, and monitoring/alerts ([INSTITUTIONAL_STAGING_PROVISIONING.md](./INSTITUTIONAL_STAGING_PROVISIONING.md), [OPERATIONS_RUNBOOK.md](./OPERATIONS_RUNBOOK.md)).
3. Infrastructure + Security Admin: Execute backup restore drill ([BACKUP_AND_RECOVERY.md](./BACKUP_AND_RECOVERY.md)), enroll real admin `totp_enc:v1:` secrets (`ALLOW_DEV_MFA_STUB` disabled), and verify `NODE_ENV=production npm run verify:prod-env` exits `0`.
4. DIU IT: Register staging/production OIDC PKCE `S256` clients and verify real student sign-in end-to-end against `/api/v1/auth/oidc/{login,callback}`.
5. Legal & Project Owner: Ratify `GAP-02`, `GAP-06`, `GAP-20`, retention TTLs, execute human UAT ([UAT_ACCEPTANCE_REPORT.md](./UAT_ACCEPTANCE_REPORT.md)), and authorize merging `staging/live-acceptance` -> `main` and running Phase 10 ([PRODUCTION_DEPLOYMENT_RUNBOOK.md](./PRODUCTION_DEPLOYMENT_RUNBOOK.md)).

---

## 20. Maintenance and Operational Handover

- **Operational Playbooks:** [OPERATIONS_RUNBOOK.md](./OPERATIONS_RUNBOOK.md) (health endpoint polling, `worker:outbox` & dead-letter triage, log redaction, audit policy), [BACKUP_AND_RECOVERY.md](./BACKUP_AND_RECOVERY.md) (PITR/snapshots & restore drill), [INCIDENT_RESPONSE.md](./INCIDENT_RESPONSE.md) (P0/P1 secret compromise, OIDC kill-switch, admin MFA reset, malware/ClamAV outage), [ROLLBACK_RUNBOOK.md](./ROLLBACK_RUNBOOK.md), and [PRODUCTION_DEPLOYMENT_RUNBOOK.md](./PRODUCTION_DEPLOYMENT_RUNBOOK.md).
- **Artifact & Code Inventory:** Multi-stage container targets in [Dockerfile](./Dockerfile), pinned compose staging template in [docker-compose.staging.yml](./docker-compose.staging.yml), and hardened CI pipeline in [.github/workflows/ci.yml](./.github/workflows/ci.yml).
