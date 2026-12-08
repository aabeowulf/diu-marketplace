# DIU Marketplace — Independent Audit Remediation & Hardening Report

**Report Date:** 2026-12-08  
**Repository:** `https://github.com/aabeowulf/diu-marketplace`  
**Verified Branch:** `staging/live-acceptance` (`main` untouched at `c51e442`)  
**Verified Engineering Baseline Commit:** `4c0118252348ea6958e44e37e9d7487254ae27e2` (building on `2f207ae`)  
**Verified GitHub Actions CI Run:** `#48098932170` (`G1/G2` `4m17s` **success**, `G3` `4m42s` **success**, `G4` `1m46s` **success** with strict `set -o pipefail`)  
**Release Determination:** **CONDITIONALLY READY FOR PERSISTENT STAGING (CODE & CONTAINER STACK VERIFIED)** | **PRODUCTION RELEASE: `NO-GO`** *(Blocked solely on external institutional DIU OIDC provisioning, persistent cloud infrastructure, live UAT sign-offs, and branch protection verification)*

---

## 1. Executive Summary & Historical Reconciliation

An independent engineering validation of `staging/live-acceptance` against prior snapshot references (`89019e0`, `2f6d220`) established that **prior executive summaries claiming zero remaining defects were premature**. Direct inspection of live source code confirmed that findings **F-01 through F-11** remained open on `staging/live-acceptance @ 2f6d220`:

- **F-01 (IP Spoofing):** `extractClientIp()` blindly read the leftmost `X-Forwarded-For` slot.
- **F-02 (Custom PNG Codec):** [image-processor.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/integrations/image-processor.ts) decoded/encoded PNGs via custom JS scanline filters + unbounded `zlib.inflateSync()`.
- **F-03 (Unbounded Pre-Buffer Upload):** Quarantine upload sink called `await req.arrayBuffer()` before enforcing `MEDIA_MAX_UPLOAD_BYTES`.
- **F-04 (OIDC Prod Replay Fallback):** `consumeOidcTransactionOnce()` fell back silently to process-local `Map` even when `NODE_ENV === 'production'`.
- **F-05 (OpenAPI Drift):** `107` implemented HTTP endpoints existed across `92` route handlers vs `89` in OpenAPI `v1.2-draft`, alongside `3` duplicate `v1.1` YAML copies and no CI drift gate.
- **F-06 / F-10 (DB Drift & Verification):** Real PostgreSQL 16 constraint verification in CI relied on loose `>= 6` / `>= 10` counts rather than explicit check-constraint and partial-index name assertions.
- **F-07 (Outbox Scheduling):** Outbox worker lacked `scheduled_at` backoff filtering, jitter, permanent-vs-transient error classification, and stale `RUNNING` lock recovery.
- **F-08 (RBAC Misclassification):** `/api/v1/admin/roles` gated role directory visibility under `audit:read` instead of least-privilege `roles:read`.
- **F-09 (E2E Gaps):** Playwright E2E suite had `6` smoke/layout tests and lacked full multi-persona onboarding -> eligibility approval -> shop creation -> media upload -> publish -> moderation report -> negative RBAC coverage.
- **F-11 (Media Cache Staleness):** Approved public media route served `Cache-Control: public, max-age=3600` without `ETag` or revalidation.
- **F-12 (Bonus Discovery During Audit):** `.github/workflows/ci.yml` G4 piped `npx tsx --test ... | tee ci-logs/...` without `set -o pipefail`, which masked a subtest exit failure (`18 pass / 1 fail`) as green in Run `#48094111222`.

All **11 primary findings (F-01 through F-11)** and the **bonus CI integrity finding (F-12)** have been **remediated, regression-tested, and empirically verified** against local PGlite, Playwright Chromium, and GitHub Actions CI Run `#48098932170` (PostgreSQL 16.16, Redis 7.4.12, SeaweedFS 4.56 S3, Mailpit v1.34.1, ClamAV 1.5.5).

---

## 2. Master Finding Disposition Matrix

| ID | Area | Severity | Previous Status on `2f6d220` | Final Disposition | Verification Proof (`4c01182` / Run `#48098932170`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **F-01** | Security / Rate Limit | HIGH | **OPEN** | **FIXED AND VERIFIED** | [rate-limit.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/rate-limit.ts), [env.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/env.ts), `adapters.test.ts` (#13), `workflows-api.test.ts` (#5), `domain-rules.test.ts` |
| **F-02** | Media / Memory / DoS | HIGH | **OPEN** | **FIXED AND VERIFIED** | [image-processor.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/integrations/image-processor.ts) (`@jsquash/png` WASM, 10MB cap, 10s timeout), `adapters.test.ts` (#14 corpus + 250-input fuzz: `57 passed / 193 rejected / 0 crashes`) |
| **F-03** | Upload / Streaming | MEDIUM-HIGH | **OPEN** | **FIXED AND VERIFIED** | [quarantine-upload/[mediaId]/route.ts](file:///F:/Projects/DIU%20Marketplace/src/app/api/v1/media/quarantine-upload/%5BmediaId%5D/route.ts) (`req.body.getReader()` chunk abort), `workflows-api.test.ts` (#5) |
| **F-04** | Auth / OIDC Replay | HIGH | **OPEN** | **FIXED AND VERIFIED** | [oidc.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/integrations/oidc.ts) (prod Redis fail-closed `503`), `adapters.test.ts` (#12 live Redis isolated check) |
| **F-05** | API / Documentation | MEDIUM | **OPEN** | **FIXED AND VERIFIED** | [scripts/check-openapi-drift.ts](file:///F:/Projects/DIU%20Marketplace/scripts/check-openapi-drift.ts), [API_AUDIT_MATRIX.csv](file:///F:/Projects/DIU%20Marketplace/API_AUDIT_MATRIX.csv), CI `G1/G2` (`107/107` ops, `0` drift) |
| **F-06** | Database / Migration | MEDIUM | **OPEN** | **ALREADY FIXED — REVERIFIED** | Existing `0003` + [postgres-staging.test.ts](file:///F:/Projects/DIU%20Marketplace/tests/integration/postgres-staging.test.ts) against `postgres:16.16` (`Pass 1 + Pass 2: No pending migrations to apply`) |
| **F-07** | Reliability / Outbox | MEDIUM | **OPEN** | **FIXED AND VERIFIED** | [worker.ts](file:///F:/Projects/DIU%20Marketplace/src/domain/outbox/worker.ts) (`FOR UPDATE OF o SKIP LOCKED`, `scheduled_at`, jitter, stale lock recovery), `domain-rules.test.ts` & `workflows-api.test.ts` |
| **F-08** | RBAC / Least Privilege | MEDIUM | **OPEN** | **FIXED AND VERIFIED** | [admin/roles/route.ts](file:///F:/Projects/DIU%20Marketplace/src/app/api/v1/admin/roles/route.ts), [seed.ts](file:///F:/Projects/DIU%20Marketplace/prisma/seed.ts) (`roles:read`), `workflows-api.test.ts` (`AUDITOR` `403` vs `CONFIGURATION_ADMIN` `200`) |
| **F-09** | E2E Coverage | MEDIUM | **OPEN** | **FIXED AND VERIFIED** | [tests/e2e/marketplace.spec.ts](file:///F:/Projects/DIU%20Marketplace/tests/e2e/marketplace.spec.ts) (`8/8` Playwright tests passing locally `41.9s` & CI `G3` `12.3s`) |
| **F-10** | Database Verification | LOW-MEDIUM | **OPEN** | **FIXED AND VERIFIED** | [postgres-staging.test.ts](file:///F:/Projects/DIU%20Marketplace/tests/integration/postgres-staging.test.ts) verifying exact `12` partial unique indexes, `NULLS NOT DISTINCT`, and `10` CHECK constraint names on `postgres:16.16` |
| **F-11** | Media Caching / Revoke | LOW | **OPEN** | **FIXED AND VERIFIED** | [media/[mediaId]/public/route.ts](file:///F:/Projects/DIU%20Marketplace/src/app/api/v1/media/%5BmediaId%5D/public/route.ts) (`max-age=60, must-revalidate`, `ETag`, `304`), `workflows-api.test.ts` |
| **F-12** | CI Integrity (`| tee`) | HIGH | **NEWLY DETECTED** | **FIXED AND VERIFIED** | [.github/workflows/ci.yml](file:///F:/Projects/DIU%20Marketplace/.github/workflows/ci.yml) (`set -o pipefail` across G4 `| tee` steps), CI Run `#48098932170` (`5/5` + `19/19` `fail: 0`) |

---

## 3. Repository, Branch & Governance Verification

- **`main` Branch:** Preserved untouched at `c51e442` (`git merge` intentionally never executed).
- **`main` Branch Protection:** Querying `gh api repos/aabeowulf/diu-marketplace/branches/main/protection` returned `HTTP 403` because the configured PAT lacks repository admin read scope. Branch protection on `main` is therefore explicitly recorded as **`UNVERIFIED`**.
- **UI & Business Invariant Preservation:** Zero visual redesigns executed; all retro-futurist editorial palette tokens (`#1A120E`, `#3A2418`, `#6B4A2E`, `#A88462`, `#D5C4AE`, `#4A4A46`), direct-contact marketplace invariants (zero carts, checkout, payments, or stock counts), and backwards-compatible OpenAPI/Prisma contracts remain intact.

---

## 4. Accompanying Audit Bundle

1. [DIU_MARKETPLACE_INDEPENDENT_AUDIT.md](file:///F:/Projects/DIU%20Marketplace/DIU_MARKETPLACE_INDEPENDENT_AUDIT.md) — Executive findings synthesis & governance disposition.
2. [TECHNICAL_FINDINGS.md](file:///F:/Projects/DIU%20Marketplace/TECHNICAL_FINDINGS.md) — Engineering root causes, patch details, UI/Accessibility & Performance checks, and reproduction evidence.
3. [SECURITY_AUDIT.md](file:///F:/Projects/DIU%20Marketplace/SECURITY_AUDIT.md) — Threat model, RBAC/MFA/OIDC/CSRF/upload security audit, fuzzing bounds, and dependency vulnerability status.
4. [API_AUDIT_MATRIX.csv](file:///F:/Projects/DIU%20Marketplace/API_AUDIT_MATRIX.csv) — Verified `107`-row route inventory (`89` OpenAPI `v1.2-draft` + `18` documented platform extensions, `0` drift).
5. [DATABASE_AUDIT.md](file:///F:/Projects/DIU%20Marketplace/DATABASE_AUDIT.md) — PostgreSQL `16.16` schema, `0001`–`0004` migrations, exact CHECK constraints, partial unique indexes, and query `EXPLAIN` plans.
6. [REMAINING_WORK_BACKLOG.md](file:///F:/Projects/DIU%20Marketplace/REMAINING_WORK_BACKLOG.md) — External prerequisites gating persistent institutional staging and Phase 10 production go-live.
7. [RELEASE_READINESS_REPORT.md](file:///F:/Projects/DIU%20Marketplace/RELEASE_READINESS_REPORT.md) — Updated staging acceptance & release readiness determination (`NO-GO FOR PRODUCTION`).
