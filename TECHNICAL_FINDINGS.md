# DIU Marketplace — Technical Findings & Engineering Verification Report

**Baseline Verified Commit:** `6f165e1` (code baseline `4c01182`, branch `staging/live-acceptance`) | **Verified CI Run:** `#48100319640` (preceded by `#48098932170`)

---

## 0. Historical Finding ID & Claim Conflict Reconciliation

To eliminate ambiguity across prior audit drafts (`2026-12-02` design closure, `89019e0`, `2f6d220`, and `6f165e1`):

| Identifier Family | Scope & Origin | Status on `staging/live-acceptance @ 6f165e1` | Resolution Notes |
| :--- | :--- | :--- | :--- |
| **`GAP-01` – `GAP-21`** | Planning/Architecture Closure (`DIU_Marketplace_Planning_Closure_Update_v1.2.md`, `2026-12-02`) | **IMPLEMENTED IN CODE** (`GAP-02`/`GAP-06`/`GAP-20` policy terms **PENDING LEGAL RATIFICATION**) | DTO isolation (`GAP-01`), provisional transfer (`GAP-02`), invite expiry & anti-doxxing (`GAP-06`), `SUSPENDED` lifecycle mapping (`GAP-20`), and WF-14–WF-17 ops/DR docs (`GAP-21`) exist cleanly in code/runbooks. |
| **`DATA-002` – `DATA-028`** | D-16 PostgreSQL Data Invariants | **VERIFIED** | Enforced via [0002](file:///F:/Projects/DIU%20Marketplace/prisma/migrations/0002_d16_constraints_and_partial_indexes/migration.sql) & [0003](file:///F:/Projects/DIU%20Marketplace/prisma/migrations/0003_policy_scope_uniqueness_and_nan_guards/migration.sql); explicit constraint/index names verified on `postgres:16.16` (`F-10`). |
| **`F-01` – `F-11`** | Independent Code & Security Audit (`staging/live-acceptance @ 2f6d220`) | **FIXED AND VERIFIED** (`F-06` **ALREADY FIXED — REVERIFIED**) | Reconciles earlier premature report claim (`FINAL_PROJECT_COMPLETION_REPORT.md @ 2f6d220`) that zero defects remained open; every `F-01`–`F-11` issue is now patched, regression-tested, and verified on CI `G1/G2`, `G3`, `G4`. |
| **`F-12`** | CI Integrity Audit Discovery (`Run #48094111222`) | **FIXED AND VERIFIED** | Discovered G4 `\| tee` masking `1` subtest failure without `pipefail`; fixed via `set -o pipefail` in [ci.yml](file:///F:/Projects/DIU%20Marketplace/.github/workflows/ci.yml) + `REDIS_URL` test isolation, confirmed `19/19` + `5/5` (`fail: 0`) in Runs `#48098932170` & `#48100319640`. |

---

## 1. Confirmed Findings & Implemented Remediations (F-01 through F-12)

### F-01 — Proxy-Spoofable Client IP Rate Limiting (`HIGH` — `FIXED AND VERIFIED`)
- **Root Cause:** [extractClientIp](file:///F:/Projects/DIU%20Marketplace/src/lib/rate-limit.ts#L102-L150) previously read `x-forwarded-for.split(',')[0]`, allowing trivial IP rotation bypass on `auth`, `contact_click`, `report`, and `public` rate limits by prepending arbitrary values in `X-Forwarded-For`.
- **Fix Implemented:**
  - Updated [src/lib/env.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/env.ts) with `trustedProxy`, `trustedProxyHops`, `trustedProxyHeader`, and `trustedProxyCidrs`, plus `validateProductionEnvironment()` enforcement requiring valid hops (`1..10`) and header mode when `TRUSTED_PROXY=true`.
  - Rewrote `extractClientIp()` in [src/lib/rate-limit.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/rate-limit.ts) to ignore forwarding headers completely unless `TRUSTED_PROXY=true`, normalize IPv4/IPv6/`::ffff:`/`[ip]:port` via `net.isIP`, enforce optional `TRUSTED_PROXY_CIDRS` fail-closed peer checks, and peel proxy hops right-to-left (`chain[chain.length - hops]`).
- **Verification:** Verified in [adapters.test.ts](file:///F:/Projects/DIU%20Marketplace/tests/integration/adapters.test.ts), [domain-rules.test.ts](file:///F:/Projects/DIU%20Marketplace/tests/unit/domain-rules.test.ts), and route-level `429` spoofing tests on `/api/v1/auth/password-reset/request` + `/api/v1/shops/[shopId]/contact-clicks` in [workflows-api.test.ts](file:///F:/Projects/DIU%20Marketplace/tests/integration/workflows-api.test.ts).

### F-02 — Custom PNG Parser & Unbounded `zlib.inflateSync` (`HIGH` — `FIXED AND VERIFIED`)
- **Root Cause:** [image-processor.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/integrations/image-processor.ts) implemented a custom JS PNG scanline decoder (`decodePngToRgba`) + encoder (`encodeCleanPngRgba`) backed by unbounded `zlib.inflateSync()` without `maxOutputLength`, processing timeouts, or WASM memory isolation.
- **Fix Implemented:**
  - Added `@jsquash/png@3.1.1` (Rust `libpng` compiled to WASM, `0` optional dependencies, `0` install scripts, `0` prod vulnerabilities; externalized in [next.config.ts](file:///F:/Projects/DIU%20Marketplace/next.config.ts)).
  - Removed `node:zlib`, `decodePngToRgba`, `encodeCleanPngRgba`, `paethPredictor`, `crc32`, and `pngChunk`.
  - Enforced `IHDR`-first header validation + `MAX_IMAGE_INPUT_BYTES` (`10 MB`), `4096px` / `16 MP` dimension caps before and after decoding, and `IMAGE_PROCESSING_TIMEOUT_MS` (`10,000 ms`) via `withProcessingTimeout()`.
- **Verification:**
  - Independent codec verification (`tsx -e`, Phase 1 closure check): `1600x800` -> `CARD` `[1200, 600]` & `THUMBNAIL` `[400, 200]` verified independently for all three formats: PNG (`@jsquash/png`), JPEG (`jpeg-js`), and WebP (`@jsquash/webp`).
  - Deterministic malformed corpus (empty, truncated, huge chunk length, non-IHDR-first, `5000px` IHDR bomb, corrupt JPEG, truncated WebP) + seeded PRNG fuzz campaign (`seed=0x5f3759df`, `250` mutations across PNG/JPEG/WebP): **250/250 handled cleanly (`57` valid / `193` rejected cleanly / `0` crashes)** in `3194ms` locally (`200.58 MB` RSS delta), `2000ms` (`210.25 MB` RSS delta) in CI `G1/G2` Run `#48100319640`, and `1387ms` (`169.43 MB` RSS delta) in CI `G4` Run `#48100319640`.

### F-03 — Pre-Validation Full-Body Buffering on Quarantine Upload (`MEDIUM-HIGH` — `FIXED AND VERIFIED`)
- **Root Cause:** [quarantine-upload/[mediaId]/route.ts](file:///F:/Projects/DIU%20Marketplace/src/app/api/v1/media/quarantine-upload/%5BmediaId%5D/route.ts) executed `await req.arrayBuffer()` unconditionally before checking payload byte length.
- **Fix Implemented:** Added `readBodyWithByteLimit(req, maxBytes)` enforcing early `Content-Length` bounds AND incremental `req.body.getReader()` chunk counting that invokes `reader.cancel()` and throws `413 PAYLOAD_TOO_LARGE` the moment streamed bytes exceed `MEDIA_MAX_UPLOAD_BYTES`.
- **Verification:** Spoofed `Content-Length`, multi-chunk streaming overflow without large `Content-Length`, and exact boundary payload tested in [workflows-api.test.ts](file:///F:/Projects/DIU%20Marketplace/tests/integration/workflows-api.test.ts).

### F-04 — OIDC Transaction Replay Store Production Memory Fallback (`HIGH` — `FIXED AND VERIFIED`)
- **Root Cause:** `consumeOidcTransactionOnce()` in [src/lib/integrations/oidc.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/integrations/oidc.ts) fell back silently to process-local `consumedOidcTxMemory` when Redis was not configured, even under `NODE_ENV=production`.
- **Fix Implemented:** Fail closed with HTTP `503` (`INTERNAL_ERROR`, `retryable: true`) in `NODE_ENV=production` whenever `rateLimitBackend !== 'redis' || !redisUrl`.
- **Verification:** Tested both with `REDIS_URL` cleared in `NODE_ENV=production` (throws `503`) and against live Redis 7 in CI `G4` ([adapters.test.ts](file:///F:/Projects/DIU%20Marketplace/tests/integration/adapters.test.ts)).

### F-05 — OpenAPI Contract Drift & Duplicate Spec Files (`MEDIUM` — `FIXED AND VERIFIED`)
- **Root Cause:** `DIU_Marketplace_API_Contract_OpenAPI_v1.2-draft.yaml` (`89` operations) trailed actual `src/app/api/v1/**/route.ts` (`92` files, `107` HTTP operations) by `18` auth/MFA/OIDC/media/health/openapi/products/ownership-transfers operations, while `3` byte-identical `v1.1` YAML copies (`208,822 B`) existed without drift checks.
- **Fix Implemented:** Preserved all `89` base OpenAPI `v1.2-draft` paths intact, created [scripts/check-openapi-drift.ts](file:///F:/Projects/DIU%20Marketplace/scripts/check-openapi-drift.ts) (`npm run verify:openapi`), explicitly catalogued all `18` platform extension endpoints, generated [API_AUDIT_MATRIX.csv](file:///F:/Projects/DIU%20Marketplace/API_AUDIT_MATRIX.csv) covering `107/107` routes, and wired `npm run verify:openapi` as a mandatory step in [ci.yml](file:///F:/Projects/DIU%20Marketplace/.github/workflows/ci.yml).
- **Historical Spec Artifact Disposition:** The `3` identical `v1.1` files (`API_Contract_OpenAPI_v1.1.yaml`, `DIU_Marketplace_API_Contract_OpenAPI_v1.1 (1).yaml`, `DIU_Marketplace_API_Contract_OpenAPI_v1.1.yaml`) are retained untouched to respect artifact preservation rules and are formally marked **superseded by `DIU_Marketplace_API_Contract_OpenAPI_v1.2-draft.yaml`**.

### F-06 — Policy Scope Uniqueness & `NaN` Guards (`MEDIUM` — `ALREADY FIXED — REVERIFIED`)
- **Finding Check:** Migration [0003_policy_scope_uniqueness_and_nan_guards](file:///F:/Projects/DIU%20Marketplace/prisma/migrations/0003_policy_scope_uniqueness_and_nan_guards/migration.sql) already exists and implements `NULLS NOT DISTINCT` on `platform_policy` and `<> 'NaN'::numeric` CHECK constraints.
- **Verification:** Re-verified on fresh PostgreSQL 16.16 in CI `G3` and `G4` (`Pass 1` + `Pass 2` idempotency + explicit `pg_constraint` / `pg_indexes` assertions).

### F-07 — Outbox Worker Retry Backoff, Jitter & Crash Recovery (`MEDIUM` — `FIXED AND VERIFIED`)
- **Root Cause:** [src/domain/outbox/worker.ts](file:///F:/Projects/DIU%20Marketplace/src/domain/outbox/worker.ts) claimed all `PENDING` events without joining `job_execution.scheduled_at`, dead-lettered blindly on `attemptNum % 3 === 0` without classifying permanent errors, never computed exponential backoff/jitter, and could orphan `RUNNING` rows indefinitely on worker crash.
- **Fix Implemented:**
  - Updated claim query to join `job_execution` with `FOR UPDATE OF o SKIP LOCKED`, filtering only `j.id IS NULL OR j.job_status = 'SUCCEEDED' OR (j.job_status IN ('QUEUED', 'RETRY_WAIT') AND j.scheduled_at <= NOW()) OR (j.job_status = 'RUNNING' AND j.started_at <= staleCutoff)`.
  - Added `computeNextRetryAt()` with configurable `OUTBOX_RETRY_BASE_MS`, `OUTBOX_RETRY_MAX_MS`, `OUTBOX_JITTER_RATIO`, `OUTBOX_MAX_ATTEMPTS`, `OUTBOX_STALE_LOCK_MS`, `isPermanentOutboxError()` classification, and stale `RUNNING` attempt timeout recovery (`STALE_WORKER_TIMEOUT`).
- **Verification:** Unit assertions in [domain-rules.test.ts](file:///F:/Projects/DIU%20Marketplace/tests/unit/domain-rules.test.ts) + PostgreSQL transaction backoff, future-schedule skip, and stale-lock recovery tests in [workflows-api.test.ts](file:///F:/Projects/DIU%20Marketplace/tests/integration/workflows-api.test.ts).

### F-08 — `/api/v1/admin/roles` Over-Broad `audit:read` Capability (`MEDIUM` — `FIXED AND VERIFIED`)
- **Root Cause:** `GET /api/v1/admin/roles` required `audit:read` (granting `AUDITOR` visibility into role assignments while blocking pure `CONFIGURATION_ADMIN` accounts if separated).
- **Fix Implemented:** Updated [admin/roles/route.ts](file:///F:/Projects/DIU%20Marketplace/src/app/api/v1/admin/roles/route.ts) to enforce `requireAdminCapability(req, 'roles:read')` and seeded `roles:read` mapped solely to `CONFIGURATION_ADMIN` in [prisma/seed.ts](file:///F:/Projects/DIU%20Marketplace/prisma/seed.ts). Note: pre-existing running DBs must re-run seed/additive upsert for `roles:read`.
- **Verification:** Confirmed `AUDITOR`-only admin (with MFA!) receives `403 ADMIN_CAPABILITY_REQUIRED` while `CONFIGURATION_ADMIN` receives `200` in [workflows-api.test.ts](file:///F:/Projects/DIU%20Marketplace/tests/integration/workflows-api.test.ts).

### F-09 — Expanded Browser E2E Coverage (`MEDIUM` — `FIXED AND VERIFIED`)
- **Fix Implemented:** Expanded [tests/e2e/marketplace.spec.ts](file:///F:/Projects/DIU%20Marketplace/tests/e2e/marketplace.spec.ts) from `6` to **`8` Playwright E2E journeys**, adding full dual-context onboarding (`register -> /dashboard/eligibility -> admin /admin MFA approval -> /dashboard/shops/new -> WHATSAPP contact + Ashulia campus landmark -> publish shop -> #pr-media PNG upload/sanitization -> product publish -> student /admin 403 block`) + 7 public route HTTP status checks, unknown-product `404`, and authenticated moderation report submission.
- **Verification:** `8 passed` locally (`41.9s`) and `8 passed` in CI `G3` (`12.3s`) against live `diu-ci-runner` + PostgreSQL 16.16 + Redis 7.

### F-10 — Exact Database Constraint & Index Assertions (`LOW-MEDIUM` — `FIXED AND VERIFIED`)
- **Fix Implemented:** Upgraded [postgres-staging.test.ts](file:///F:/Projects/DIU%20Marketplace/tests/integration/postgres-staging.test.ts) to verify every exact partial unique index name (`12` indexes from `0002`), `platform_policy_policy_key_scope_type_scope_id_version_key` (`NULLS NOT DISTINCT`), and all `10` named `CHECK` constraints with `NaN` guards on live PostgreSQL 16.16.

### F-11 — Public Media Cache TTL & ETag Validation (`LOW` — `FIXED AND VERIFIED`)
- **Root Cause:** Approved public media endpoint served `Cache-Control: public, max-age=3600` without `ETag` or revalidation, risking up to 1-hour stale CDN/browser caching after takedown.
- **Fix Implemented:** Updated [media/[mediaId]/public/route.ts](file:///F:/Projects/DIU%20Marketplace/src/app/api/v1/media/%5BmediaId%5D/public/route.ts) to emit `Cache-Control: public, max-age=60, must-revalidate`, deterministic `ETag`, and `304 Not Modified` handling (bounded revocation window <= `60s` for downstream caches, immediate `404` at origin).

### F-12 — Silent Test Failure Masking via Unchecked `| tee` Pipes in CI (`HIGH` — `FIXED AND VERIFIED`)
- **Discovery:** Initial Run `#48094111222` surfaced `fail 1` on `adapters.test.ts` inside `G4` yet exited `0` because bash piped `npx tsx --test ... | tee ci-logs/...` without `set -o pipefail`.
- **Fix Implemented:** Added `set -o pipefail` to all piped steps in `.github/workflows/ci.yml` (`G4`) and fixed `REDIS_URL` cleanup in `adapters.test.ts` so Run `#48098932170` passed authentically (`5/5` + `19/19`, `fail 0`).

---

## 2. Previously Unassessed Areas Verified

### UI / UX, States & Accessibility (`18` Page Routes)
- Verified `18/18` App Router `page.tsx` routes compile, load self-hosted fonts cleanly (`Bricolage Grotesque`, `Source Serif 4`, `Hanken Grotesk`, `JetBrains Mono` in `src/app/fonts/`), render zero horizontal overflow at `1440px`/`768px`/`390px`, pass `Ctrl+K` keyboard palette handling, expose `<main>` landmarks, and gracefully degrade (`Promise.allSettled` on `/admin`) when `roles:read` or unauthenticated states occur.
- Verified zero shopping carts, checkout flows, payment buttons, or inventory stock counters across public UI pages.

### Performance & Database Index Utilization
Measured locally against migrated PGlite PostgreSQL engine (`seed` loaded):
- `/api/v1/health`: p50 `8.52 ms`, p95 `32.33 ms`
- `/api/v1/shops`: p50 `18.58 ms`, p95 `54.00 ms` — `Bitmap Index Scan on shop_shop_status_primary_category_id_created_at_idx`
- `/api/v1/products`: p50 `22.22 ms`, p95 `68.96 ms` — `Index Scan using product_product_category_id_product_status_published_at_idx`
- `/api/v1/categories/products`: p50 `11.76 ms`, p95 `32.13 ms`
- Outbox worker claim SQL (`EXPLAIN`): `Index Scan using outbox_event_delivery_status_created_at_idx on outbox_event o`
*(Single-node embedded PostgreSQL measurements; multi-user sustained load testing against managed cloud PostgreSQL belongs in Persistent Staging Phase.)*
