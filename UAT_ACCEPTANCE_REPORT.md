# DIU Marketplace — User Acceptance Testing (UAT) Ledger

Tracks functional verification across all five required user roles, strictly distinguishing **automated runtime verification executed by engineering** from **human institutional stakeholder UAT sign-off**.

---

## 1. Role-Based Acceptance Matrix

| Test ID | Role | Journey Verified | Automated Evidence (`PASSED`) | Human Institutional UAT Status |
| :--- | :--- | :--- | :--- | :--- |
| **UAT-VIS-01** | Public Visitor | Landing `/` hero, categories (`IDX 01–05`), `/discover` filter/search, `/shops`, `/shops/[slug]`, `/products/[productId]`, `/categories`, `/about`, direct seller contacts, contact-click telemetry (`202`), zero cart/checkout/stock controls | Playwright E2E `8/8` (`marketplace.spec.ts`), `18`-route WCAG/contrast audit (`totalUnInp: 0, totalLowC: 0, totalOvf: 0`), `workflows-api.test.ts` (`5/5`) | **PENDING EXTERNAL TESTER SIGN-OFF** |
| **UAT-STU-01** | DIU Student | Registration, email verification, local login/logout/password-reset, session expiry/revocation, OIDC fail-closed (`503` incl. prod missing Redis) + mocked PKCE/JWKS callback flow (`SUBMITTED` eligibility case creation), TOTP enroll/confirm/8 recovery codes | `workflows-api.test.ts` (`5/5` on Postgres 16 + PGlite), `adapters.test.ts` (`14/14`), Playwright E2E #7, CI `G3` HTTPS cookie check | **PENDING EXTERNAL TESTER SIGN-OFF** (Requires live DIU OIDC test student) |
| **UAT-SEL-01** | Verified Student Seller | Eligibility approval -> Create shop -> Configure public Ashulia pickup zone (residential blocker `422` enforced) & WhatsApp/phone contacts -> Streaming quarantine upload -> ClamAV scan + EXIF/XMP strip + PNG/JPEG/WebP WASM `CARD`/`THUMBNAIL` generation -> Publish product -> Team invitations (`server-derived expiresAt`) -> Analytics (`contactClicks` deduplication) | `workflows-api.test.ts` (`5/5` 10-step lifecycle + streaming cap + cache headers), `staging-services.test.ts` (`5/5` live S3 + ClamAV), Playwright E2E #3 & #7 (`8/8`) | **PENDING EXTERNAL TESTER SIGN-OFF** |
| **UAT-MOD-01** | Moderator | Eligibility queue filtering & adjudication (`/api/v1/admin/eligibility/*`), shop & product moderation hide/restrict/suspend & restore (`/api/v1/admin/moderation/*`), appeal handling, immutable audit trail logging, strict PII/evidence isolation (`GAP-01`) | `workflows-api.test.ts` (`5/5`), `verify` `requireAdminCapability` across `18` admin handlers, Playwright E2E #7 & #8 | **PENDING EXTERNAL TESTER SIGN-OFF** |
| **UAT-ADM-01** | Administrator | Mandatory MFA login (`403 MFA_REQUIRED` pre-MFA, fail-closed non-loopback production stub rejection), Redis `SET NX PX` atomic TOTP replay blocking (`503` on Redis outage), concurrent recovery code locking (`Promise.all`), admin MFA reset (`requireStepUp: true` + `ADMIN_MFA_RESET` audit), `roles:read` RBAC boundary, job backoff/dead-letter replay | `workflows-api.test.ts` (`5/5`, incl. `AUDITOR` `403` vs `CONFIGURATION_ADMIN` `200` on `/api/v1/admin/roles`), CI `G3` HTTPS non-loopback fail-closed MFA check, Playwright E2E #4 & #7 | **PENDING EXTERNAL TESTER SIGN-OFF** |

---

## 2. Human Institutional UAT Sign-Off Register (Unexecuted — External Prerequisite)

| Tester Role | Organization / Assignee | Environment Target | Date | Outcome | Sign-Off Reference |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Public Visitor & DIU Student Tester | DIU Student Cohort / QA Representative | Persistent Institutional Staging *(Pending)* | — | **NOT TESTED** | Pending external provisioning |
| Verified Student Seller Tester | Pilot Student Merchant Representative | Persistent Institutional Staging *(Pending)* | — | **NOT TESTED** | Pending external provisioning |
| Moderation Reviewer Tester | Trust & Safety / Student Affairs | Persistent Institutional Staging *(Pending)* | — | **NOT TESTED** | Pending external provisioning |
| Platform Administrator Tester | DIU IT / Security Operations | Persistent Institutional Staging *(Pending)* | — | **NOT TESTED** | Pending external provisioning |
