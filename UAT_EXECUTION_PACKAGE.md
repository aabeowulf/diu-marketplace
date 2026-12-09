# DIU Marketplace — Institutional Human UAT Execution Package

**Owner:** Product / Campus QA (`EXT-05`)  
**Linked Ledger:** [UAT_ACCEPTANCE_REPORT.md](./UAT_ACCEPTANCE_REPORT.md) (`UAT-01`–`UAT-12` step-by-step definitions)  
**Target Environment:** Persistent Institutional Staging (`https://<STAGING_HOSTNAME>`)  
**Current Execution Status:** **`PENDING`** *(Automated CI Playwright `8 passed` validates code only and MUST NOT substitute for human institutional UAT.)*

---

## 1. Pre-UAT Entry Checklist

Confirm **all** conditions below before issuing staging accounts to human testers:
- [ ] **Phase D Passed:** Persistent staging passes `NODE_ENV=production npm run verify:prod-env` and `/api/v1/health` returns `"postgresql"`, `"redis"`, `"s3"`, `"clamav"`, `"smtp"`, `deadLetterJobs: 0` ([PERSISTENT_STAGING_EXECUTION_RUNBOOK.md](./PERSISTENT_STAGING_EXECUTION_RUNBOOK.md)).
- [ ] **Real Admin MFA Enforced:** `ALLOW_DEV_MFA_STUB` is unset/`"false"` and designated Moderator/Admin testers have enrolled real authenticator TOTP (`totp_enc:v1:`) via `/dashboard/profile` (`EXT-03`).
- [ ] **DIU IT Accounts Provisioned (`UAT-04`):** Either `EXT-01` live DIU OIDC test student accounts are active **or** `UAT-04` is formally flagged `NOT TESTED` pending DIU IT sandbox credentials.
- [ ] **Clean Evidence Folder Assigned:** Testers save full-page screenshots, browser network/console exports, audit event IDs, and delivered SMTP message headers referencing each `Test ID`.

---

## 2. Five-Role Tester Cohort & Access Scope

| Role Cohort | Authorized Tester Organization | Required Test Credentials / Access | Scenarios Owned |
| :--- | :--- | :--- | :--- |
| **Public Visitor** | Campus QA / Student Cohort | Unauthenticated desktop + mobile browser | `UAT-01`, `UAT-02`, `UAT-12` (partial) |
| **DIU Student** | DIU Student Cohort / QA | Institutional `@diu.edu.bd` / `@s.diu.edu.bd` test account | `UAT-03`, `UAT-04`, `UAT-12` |
| **Verified Student Seller** | Pilot Student Merchant Representative | Approved eligible student account -> seller onboarding | `UAT-06`, `UAT-07`, `UAT-08` |
| **Moderator** | Trust & Safety / Student Affairs | `ELIGIBILITY_REVIEWER` + `MODERATOR` roles w/ real TOTP | `UAT-05`, `UAT-09`, `UAT-11` |
| **Administrator** | DIU IT / Security Operations | `CONFIGURATION_ADMIN` / `AUDITOR` roles w/ real TOTP | `UAT-10`, `UAT-11` |

---

## 3. Phase F — Human UAT Execution Worksheet (`UAT-01`–`UAT-12`)

Follow exact steps defined in [UAT_ACCEPTANCE_REPORT.md Section 3](./UAT_ACCEPTANCE_REPORT.md#3-comprehensive-institutional-uat-test-case-package-uat-01uat-12). **Record observed results truthfully; do not copy automated CI assertions as human results.**

| Test ID | Tester Role | Actual Execution (Operator / Date) | Expected Outcome | Observed Outcome | Evidence Reference (Screenshot / Audit ID / Header) | Defect ID | Sign-Off Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`UAT-01`** | Public Visitor | *Pending tester assignment* | `/`, `/categories`, `/discover`, `/shops`, `/shops/[slug]`, `/products/[productId]`, `/about` render cleanly desktop/mobile; zero carts, checkout, or payment UI. | *Not yet executed on persistent staging* | Pending | — | **PENDING** |
| **`UAT-02`** | Public Visitor | *Pending tester assignment* | Direct seller contact (WhatsApp/Phone) works; `/api/v1/products/[productId]/contact-clicks` returns `202` with no PII exposure. | *Not yet executed on persistent staging* | Pending | — | **PENDING** |
| **`UAT-03`** | DIU Student | *Pending tester assignment* | Registration email arrives via TLS SMTP (`SPF`/`DKIM`/`DMARC` pass), password reset & `__Host-diu-session; Secure` login/logout succeed. | *Not yet executed on persistent staging* | Pending | — | **PENDING** |
| **`UAT-04`** | DIU Student | *Pending DIU IT (`EXT-01`)* | Real DIU IdP PKCE `S256` authorize/callback, JWKS signature, `SUBMITTED` eligibility creation (no auto-elevation), & callback replay rejection succeed. | *Blocked / Not yet executed (`EXT-01`)* | Pending (`EXT-01`) | — | **NOT TESTED** |
| **`UAT-05`** | Moderator | *Pending tester assignment* | Moderator reviews eligibility case, logs verification check, approves student; `AuditEvent` written; applicant PII isolated cleanly. | *Not yet executed on persistent staging* | Pending | — | **PENDING** |
| **`UAT-06`** | Verified Student Seller | *Pending tester assignment* | Residential pickup address rejected (`422`); approved public Ashulia zone + contact methods save cleanly & publish shop. | *Not yet executed on persistent staging* | Pending | — | **PENDING** |
| **`UAT-07`** | Verified Student Seller | *Pending tester assignment* | Clean PNG/JPEG/WebP sanitizes to EXIF-free `CARD`/`THUMBNAIL` (`ETag`/`max-age=60`); EICAR fails `422`; oversized upload fails `413`; raw S3 URL returns `403`. | *Not yet executed on persistent staging* | Pending | — | **PENDING** |
| **`UAT-08`** | Verified Student Seller | *Pending tester assignment* | Shop co-member invite uses server `expiresAt` (`<= SHOP_TEAM_MAX_MEMBERS`), join succeeds, deduplicated `/dashboard/analytics` updates cleanly. | *Not yet executed on persistent staging* | Pending | — | **PENDING** |
| **`UAT-09`** | Moderator | *Pending tester assignment* | Report -> case hide removes product from `/discover`; seller appeal -> moderator decision restores/resolves with full audit history. | *Not yet executed on persistent staging* | Pending | — | **PENDING** |
| **`UAT-10`** | Administrator | *Pending Security Admin (`EXT-03`)* | `ALLOW_DEV_MFA_STUB=false`, real RFC 6238 `totp_enc:v1:` enroll + 8 recovery codes, Redis TOTP replay rejected, step-up `ADMIN_MFA_RESET` logged. | *Not yet executed on persistent staging* | Pending (`EXT-03`) | — | **PENDING** |
| **`UAT-11`** | Admin & Moderator | *Pending tester assignment* | `AUDITOR` receives `403` on `/api/v1/admin/roles`; `CONFIGURATION_ADMIN` receives `200` on `/roles` & `/jobs` (`roles:read` least privilege). | *Not yet executed on persistent staging* | Pending | — | **PENDING** |
| **`UAT-12`** | Negative Security | *Pending tester assignment* | Regular student gets `401`/`403` on `/admin` & admin APIs; missing CSRF header gets `403`; auth flood hits `429` despite spoofed `X-Forwarded-For` (`TRUSTED_PROXY`). | *Not yet executed on persistent staging* | Pending | — | **PENDING** |

---

## 4. Concurrent Staging Load Test Capture (`EXT-05`)

Before completing `EXT-05`, QA & SRE must capture real concurrency telemetry against persistent PostgreSQL 16 + Redis 7 (not local PGlite):
- **Target Scope:** Public discovery (`/discover`, `/api/v1/products`, `/api/v1/shops`), `/api/v1/health`, contact-click burst (`429` verification), & concurrent media upload/ClamAV throughput.
- **Recorded Metrics:** Concurrent virtual users (`___`), Test duration (`___`), P50/P95/P99 latency (`___`), HTTP `5xx` rate (`___`), PostgreSQL active connections (`<= 15`), Redis latency & `0` evictions (`noeviction`).
- **Status:** **`PENDING`** *(not fabricated; execute against live staging host).*

---

## 5. Final QA Acceptance Decision Block

- **Human UAT Execution Complete?** `[ ] YES  [x] NO (PENDING EXTERNAL PROVISIONING)`
- **Any Open P0/P1 UAT Defects?** `[ ] YES  [x] N/A — Unexecuted`
- **QA Lead Name & Signature:** *Pending execution* | **Date:** `—`
- **Engineering Reference Parity:** Sync final results into Section 2 of [UAT_ACCEPTANCE_REPORT.md](./UAT_ACCEPTANCE_REPORT.md) & [INSTITUTIONAL_ACTION_TRACKER.md](./INSTITUTIONAL_ACTION_TRACKER.md).
