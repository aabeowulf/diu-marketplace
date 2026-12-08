# DIU Marketplace — Independent Release Readiness Audit Report

**Audit Date:** 2026-12-08 (Master Mission Audit — CI Runs `#47997020189` & `#48017747567`)  
**Target Release Candidate:** DIU Marketplace v1.0.0 (`Retro-Futurist Editorial Marketplace` UI Transformation)  
**Audit Scope:** Containerized CI staging evidence (`staging/live-acceptance` @ `4394da9` Run `#47997020189` and hardened CI workflow @ `89019e0` Run `#48017747567` with pinned action SHAs, least-privilege `contents: read`, and two-pass migration idempotency) plus full operational/provisioning suite ([INSTITUTIONAL_STAGING_PROVISIONING.md](file:///F:/Projects/DIU%20Marketplace/INSTITUTIONAL_STAGING_PROVISIONING.md), [FINAL_PROJECT_COMPLETION_REPORT.md](file:///F:/Projects/DIU%20Marketplace/FINAL_PROJECT_COMPLETION_REPORT.md)).  
**Governance Rules:** Zero UI redesigns, zero OpenAPI DTO/auth boundary weakening, zero real secrets committed or requested in chat, and **no production deployment** were performed.

---

## Executive Release Determination

- **CI containerized staging acceptance:** **PASSED** (`GitHub Actions Runs #47997020189 & #48017747567`: `G1/G2`, `G3`, `G4`; `5/5` live container tests + `16/16` live Postgres/Redis/S3/ClamAV workflow/adapter tests)
- **Live DIU OIDC:** **NOT TESTED**
- **External production services:** **NOT TESTED**
- **Persistent institutional staging:** **PENDING**
- **Production release:** **NO-GO**

| Gate | Status | Summary |
| :--- | :--- | :--- |
| **Application Code & UI Transformation** | **PASSED** | `G1/G2` (`4m58s`) & local `typecheck`, `lint`, `build` (`54/54` routes), `build:worker`, `32/32` PGlite/adapter/domain tests, **`6/6`** Playwright E2E (`23.4s` locally post-hero update & full CI E2E in `G3`), `0` prod npm vulnerabilities (`npm audit --omit=dev --omit=optional`). |
| **Live 5-Service Docker Staging Stack (`G4`)** | **PASSED** (`ubuntu-latest` Runner) | Run `#47997020189` (`2m15s`) booted `postgres:16.16-alpine`, `redis:7.4.12-alpine`, `chrislusf/seaweedfs:4.56`, `axllent/mailpit:v1.34.1`, and `clamav/clamav:1.5.5`; all 5 containers reported `healthy` (`compose-ps.txt`). Dedicated `diu_marketplace_staging` DB verified before applying `0001..0004` + seed. |
| **Live External Integration Tests (`STAGING_SERVICES_LIVE=true`)** | **PASSED** (`5/5`) | Verified live PostgreSQL 16 + seeded catalog, live Redis 7 distributed rate limit, live Mailpit SMTP (`1025` -> `8025`), live SeaweedFS S3 SigV4 quarantine/strip/approved/delete roundtrip (`9000`), and live ClamAV `zINSTREAM` clean PNG + EICAR rejection (`3310`). |
| **TOTP, Redis MFA Replay & ClamAV/WebP Workflows (`G3` + `G4`)** | **PASSED** (`16/16`) | Executed `adapters.test.ts` (`12/12`) & `workflows-api.test.ts` (`4/4`) against live PostgreSQL 16 + Redis 7 + SeaweedFS S3 + ClamAV (`live-workflows-and-adapters.log`), verifying AES-256-GCM TOTP secrets, concurrent recovery codes, Redis MFA replay blocking, WebP/JPEG/PNG resizing + ClamAV scanning, and `G3` container worker + HTTPS cookie/fail-closed checks. |
| **OIDC Authentication & Institutional SSO** | **PASSED** (Code & Crypto) / **NOT TESTED** (Live DIU IdP) | PKCE S256, bounded JWKS cache + key rotation refresh, strict `azp`/`iss`/`aud`/`nonce`/`exp`/`nbf`/`iat`, atomic `consumeOidcTransactionOnce()`, verified-email hijack guard (`409`), and fail-closed `503` pass tests; live `sso.diu.edu.bd` credentials remain unprovisioned externally. |
| **Containerized Staging Acceptance Decision** | **PASSED** (CI Containers) / **BLOCKED** (Live Institutional OIDC & Prod Cutover) | All 5 containerized staging services & live integration tests **PASSED** on authorized Linux Docker CI (`ubuntu-latest` Run `#47997020189`). Live DIU institutional OIDC, authenticated external TLS SMTP relay, and persistent production cloud infrastructure remain unprovisioned (**NO-GO FOR PRODUCTION**). |

---

## 1. Git Diff & File Verification Evidence (`VERIFIED`)

An independent check via `git status --short` and `git diff --stat HEAD` confirmed the exact repository state:

- **37 Modified Tracked Files (after P1/P2 remediation):**
  - Config, Env & Seed: [next.config.ts](file:///F:/Projects/DIU%20Marketplace/next.config.ts), [prisma/seed.ts](file:///F:/Projects/DIU%20Marketplace/prisma/seed.ts), [.env.production.example](file:///F:/Projects/DIU%20Marketplace/.env.production.example), [scripts/verify-prod-env.ts](file:///F:/Projects/DIU%20Marketplace/scripts/verify-prod-env.ts)
  - Global Styles, Fonts, Chrome & Primitives: [src/app/layout.tsx](file:///F:/Projects/DIU%20Marketplace/src/app/layout.tsx), [src/app/globals.css](file:///F:/Projects/DIU%20Marketplace/src/app/globals.css), [src/app/icon.svg](file:///F:/Projects/DIU%20Marketplace/src/app/icon.svg), [Navbar.tsx](file:///F:/Projects/DIU%20Marketplace/src/components/layout/Navbar.tsx), [Footer.tsx](file:///F:/Projects/DIU%20Marketplace/src/components/layout/Footer.tsx), [DashboardShell.tsx](file:///F:/Projects/DIU%20Marketplace/src/components/layout/DashboardShell.tsx), [button.tsx](file:///F:/Projects/DIU%20Marketplace/src/components/ui/button.tsx), [card.tsx](file:///F:/Projects/DIU%20Marketplace/src/components/ui/card.tsx), [input.tsx](file:///F:/Projects/DIU%20Marketplace/src/components/ui/input.tsx), [states.tsx](file:///F:/Projects/DIU%20Marketplace/src/components/ui/states.tsx)
  - Marketplace Components: [ShopCard.tsx](file:///F:/Projects/DIU%20Marketplace/src/components/marketplace/ShopCard.tsx), [ProductCard.tsx](file:///F:/Projects/DIU%20Marketplace/src/components/marketplace/ProductCard.tsx), [ContactSellerPanel.tsx](file:///F:/Projects/DIU%20Marketplace/src/components/marketplace/ContactSellerPanel.tsx)
  - Seller Components: [ShopAnalyticsTab.tsx](file:///F:/Projects/DIU%20Marketplace/src/components/seller/ShopAnalyticsTab.tsx), [ShopProductsTab.tsx](file:///F:/Projects/DIU%20Marketplace/src/components/seller/ShopProductsTab.tsx), [ShopProfileTab.tsx](file:///F:/Projects/DIU%20Marketplace/src/components/seller/ShopProfileTab.tsx), [ShopTeamTab.tsx](file:///F:/Projects/DIU%20Marketplace/src/components/seller/ShopTeamTab.tsx)
  - Public Routes: [page.tsx](file:///F:/Projects/DIU%20Marketplace/src/app/page.tsx), [discover/page.tsx](file:///F:/Projects/DIU%20Marketplace/src/app/discover/page.tsx), [shops/page.tsx](file:///F:/Projects/DIU%20Marketplace/src/app/shops/page.tsx), [shops/[slug]/page.tsx](file:///F:/Projects/DIU%20Marketplace/src/app/shops/%5Bslug%5D/page.tsx), [products/[productId]/page.tsx](file:///F:/Projects/DIU%20Marketplace/src/app/products/%5BproductId%5D/page.tsx), [categories/page.tsx](file:///F:/Projects/DIU%20Marketplace/src/app/categories/page.tsx), [about/page.tsx](file:///F:/Projects/DIU%20Marketplace/src/app/about/page.tsx)
  - Auth, Dashboard & Admin Routes: [auth/login/page.tsx](file:///F:/Projects/DIU%20Marketplace/src/app/auth/login/page.tsx), [auth/register/page.tsx](file:///F:/Projects/DIU%20Marketplace/src/app/auth/register/page.tsx), [auth/forgot-password/page.tsx](file:///F:/Projects/DIU%20Marketplace/src/app/auth/forgot-password/page.tsx), [dashboard/page.tsx](file:///F:/Projects/DIU%20Marketplace/src/app/dashboard/page.tsx), [dashboard/eligibility/page.tsx](file:///F:/Projects/DIU%20Marketplace/src/app/dashboard/eligibility/page.tsx), [dashboard/profile/page.tsx](file:///F:/Projects/DIU%20Marketplace/src/app/dashboard/profile/page.tsx), [dashboard/shops/new/page.tsx](file:///F:/Projects/DIU%20Marketplace/src/app/dashboard/shops/new/page.tsx), [dashboard/shops/[shopId]/page.tsx](file:///F:/Projects/DIU%20Marketplace/src/app/dashboard/shops/%5BshopId%5D/page.tsx), [admin/page.tsx](file:///F:/Projects/DIU%20Marketplace/src/app/admin/page.tsx)
  - Tests: [tests/e2e/marketplace.spec.ts](file:///F:/Projects/DIU%20Marketplace/tests/e2e/marketplace.spec.ts)
- **Untracked Files / Directories:**
  - `src/app/fonts/` (`10` self-hosted `.woff2` files)
  - `src/components/marketplace/ProductGallery.tsx`
  - `public/images/seed/` (`6` studio `.png` product/shop plates)
  - [DESIGN.md](file:///F:/Projects/DIU%20Marketplace/DESIGN.md), [PRODUCT.md](file:///F:/Projects/DIU%20Marketplace/PRODUCT.md), `.impeccable/`
- **Protected Backend Paths Diff (`git diff HEAD -- src/app/api prisma/schema.prisma src/lib/auth.ts src/lib/security.ts src/lib/env.ts`):**
  - **0 bytes changed.** All API handlers, DTO allowlists, Prisma models/migrations, auth/session/CSRF/RBAC helpers remain identical to `HEAD`.

---

## 2. Self-Hosted Fonts & CSP Compatibility (`VERIFIED` / `PASSED`)

- **Font Assets Present in `src/app/fonts/`:**
  - `bricolage-grotesque-latin.woff2` (`41,236 B`), `bricolage-grotesque-latin-ext.woff2` (`18,740 B`)
  - `source-serif-4-latin.woff2` (`50,952 B`), `source-serif-4-latin-ext.woff2` (`42,040 B`)
  - `source-serif-4-italic-latin.woff2` (`51,720 B`), `source-serif-4-italic-latin-ext.woff2` (`44,356 B`)
  - `hanken-grotesk-latin.woff2` (`34,664 B`), `hanken-grotesk-latin-ext.woff2` (`19,572 B`)
  - `jetbrains-mono-latin.woff2` (`31,340 B`), `jetbrains-mono-latin-ext.woff2` (`11,596 B`)
- **`next/font/local` Wiring:** Confirmed in [src/app/layout.tsx](file:///F:/Projects/DIU%20Marketplace/src/app/layout.tsx#L7-L64) (`--font-display-loaded`, `--font-serif-loaded`, `--font-sans-loaded`, `--font-mono-loaded`), mapped in [src/app/globals.css](file:///F:/Projects/DIU%20Marketplace/src/app/globals.css#L32-L35). Zero Google Fonts CDN or external font links exist.
- **Live HTTP Security Headers (`NODE_ENV=production` against `next start`):**
  - `Content-Security-Policy`: `default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self';`
  - `X-Frame-Options`: `DENY`, `X-Content-Type-Options`: `nosniff`, `Referrer-Policy`: `strict-origin-when-cross-origin`, `Permissions-Policy`: `camera=(), microphone=(), geolocation=()`, `X-Powered-By`: omitted (`null`).
  - **Runtime Font Load:** Browser verification reported `6`–`10` loaded font faces across routes (`Bricolage Grotesque`, `Source Serif 4`, `Hanken Grotesk`, `JetBrains Mono`) with zero CSP errors.

---

## 3. Test Execution & Build Verification Results

Every check below reflects **actual post-edit tool execution outputs**:

| Suite / Command | Outcome | Measured Result & Conditions |
| :--- | :--- | :--- |
| **`npm run typecheck`** | **PASSED** | `tsc --noEmit` exited `0`. |
| **`npm run lint`** | **PASSED** | `eslint src prisma tests scripts` exited `0`. |
| **`npx prisma validate`** | **PASSED** | `The schema at prisma\schema.prisma is valid` (run with `DATABASE_URL`). |
| **`npm audit --omit=dev --omit=optional`** | **PASSED** | `found 0 vulnerabilities`. |
| **`npm test`** (`tests/unit/*.test.ts tests/integration/*.test.ts`) | **PASSED** (1 suite skipped) | **32 passed, 0 failed** across `4` active local suites (Adapters, PGlite Schema/Constraints/Seed, End-to-End API Workflows & 10-step Lifecycle, Domain Security & OpenAPI 89-op parity). `Live Docker Staging External Services` suite was **SKIPPED** (`STAGING_SERVICES_LIVE` unset). |
| **`STAGING_SERVICES_LIVE=true npx tsx --test tests/integration/staging-services.test.ts`** | **PASSED** (Linux CI) / **BLOCKED** (Local Host) | **`5` passed, `0` failed** in Run `#47997020189` (`ubuntu-latest`) against live `postgres:16.16-alpine`, `redis:7.4.12-alpine`, `chrislusf/seaweedfs:4.56`, `axllent/mailpit:v1.34.1`, and `clamav/clamav:1.5.5` (`30.85s` total). Local Windows host remains **BLOCKED** (Docker Desktop Linux Engine offline). |
| **`npm run build`** | **PASSED** | Next.js `16.5.0` compiled and statically generated **54/54 routes** cleanly (`23.4s` E2E against `npm run start` post-hero update; `G1/G2` & `G3` green on Linux CI). |
| **`npm run build:worker`** | **PASSED** | `tsc -p tsconfig.worker.json` exited `0`; live worker executed inside `runner` container in CI `G3`. |
| **`npm run test:e2e`** | **PASSED** | **6 passed (`23.4s`)** locally against `npm run start` (`USE_PGLITE=true`, `ALLOW_DEV_MFA_STUB=true`) and **PASSED** in CI `G3` against live `runner` + PostgreSQL 16 + Redis 7 containers. |
| **18-Route Multi-Viewport Playwright Audit (Post-Fix)** | **PASSED** | `18` routes tested across desktop (`1440x900`), tablet (`768x1024`), mobile (`390x844`): `totalOvf: 0`, `totalBrk: 0`, `totalAlt: 0`, `totalUnBtn: 0`, `totalUnInp: 0`, `totalLowC: 0`, `pageErrors: 0`, expected `403` only on admin pre-MFA login step 1. |
| **Production Env Validation (`npm run verify:prod-env`)** | **PASSED** | Missing `SESSION_SECRET`/`CSRF_SECRET` cleanly emits structured JSON `errors[]` (`exit 1`); `.env.production.example` reports zero missing Redis/S3 keys (only placeholder checks); valid synthetic prod config returns `{"valid":true,"errors":[]}`. |
| **Live Production CSP Headers (`next start`)** | **PASSED** | `NODE_ENV=production` `/` returns `200` with strict `default-src 'self'` CSP omitting dev-only `http://localhost:8400`, plus `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and `X-Powered-By: null`. |
| **Live PostgreSQL 16 Container Run (`G3` + `G4`)** | **PASSED** (Linux CI) | Migrations `0001..0004` + idempotent `prisma/seed.ts` + `postgres-staging.test.ts` + `workflows-api.test.ts` (`16/16` live adapter/workflow tests) passed against `postgres:16.16-alpine` on `ubuntu-latest` (`G3` `4m33s`, `G4` `2m15s`). |

---

## 4. Route, Visual & Functional Coverage Matrix

### Public Routes (`VERIFIED`)
- `/` (`home`), `/discover`, `/shops`, `/shops/diu-tech-corner`, `/products/[productId]`, `/categories`, `/about`:
  - Visually inspected captures across `.impeccable/review/{hero-repro,desktop,tablet,mobile,discover-desktop,shops-desktop}.png` and fresh full-page screenshots `audit-{shop-detail,product-detail,categories,about}.png`.
  - Original full-color DIU campus panorama renders cleanly at hero right (`bg-[#EBF2F8]`), studio product renders stay completely unobstructed, tabular BDT pricing (`৳ 650`, `৳ 4,500`, `৳ 8,500`, `Price on Request`) is legible, and verified shop badges + Ashulia pickup labels appear cleanly.
  - Zero cart, checkout, payment, or inventory stock-counter controls exist (`hasCartCheckout: false`).
  - Direct contact verified live: `GET /api/v1/shops/ashulia-book-hub` returns verified WhatsApp contact; `POST /api/v1/shops/:shopId/contact-clicks` returned **HTTP `202`** (`accepted: true`, aggregate click recorded).

### Authentication, Seller Dashboard & Admin Routes (`VERIFIED`)
- `/auth/login`, `/auth/register`, `/auth/forgot-password`: HTTP `200`, zero overflow (`1440x900` & `390x844`), zero unlabeled inputs. Step-1 admin login without TOTP correctly fails closed (`403`) before exposing the MFA field.
- `/dashboard`, `/dashboard/eligibility`, `/dashboard/invitations`, `/dashboard/notifications`, `/dashboard/profile`, `/dashboard/shops/new`, `/dashboard/shops/[shopId]`: All render HTTP `200` cleanly when authenticated as eligible owner `rafiq.cse@diu.edu.bd` (screenshots verified on `audit-dashboard.png` and `audit-dashboard-shop.png`).
- `/admin`: Unauthenticated `/api/v1/admin/eligibility/cases` returns HTTP `401` (`unauthAdminApiStatus: 401`), `/api/v1/me/shops` returns HTTP `401` (`unauthMeApiStatus: 401`). Authenticated two-step MFA login as `admin.demo@diu.edu.bd` renders Overview & RBAC capability families, Eligibility queue, Moderation, Policies, Audit Trail, and Jobs cleanly (`audit-admin.png`).
- Keyboard interaction: `Tab` moves focus cleanly to interactive chrome (`A`); `Ctrl+K` opens Quick Command Catalog Search modal dialog and `Escape` closes it.

---

## 5. Resolved Defects & Security Observations

### Resolved Code-Level Defects (`VERIFIED` / `PASSED`)

1. **[RESOLVED — P1 Accessibility / WCAG 3.3.2 & 4.1.2] Accessible Form Labels**
   - Added `<Label htmlFor="prof-new-email">` and `<Label htmlFor="prof-confirm-token">` (`sr-only`) in [src/app/dashboard/profile/page.tsx](file:///F:/Projects/DIU%20Marketplace/src/app/dashboard/profile/page.tsx#L162-L189).
   - Added explicit `aria-label` attributes to all 7 controls in Public Contact Methods, Coarse Campus Location, Shop Slug, and Deletion Confirmation inside [src/components/seller/ShopProfileTab.tsx](file:///F:/Projects/DIU%20Marketplace/src/components/seller/ShopProfileTab.tsx#L249-L306).
   - Post-fix 18-route Playwright accessibility check confirmed `totalUnInp: 0`.

2. **[RESOLVED — P1 Env Docs & Validator] `.env.production.example` & `scripts/verify-prod-env.ts`**
   - Updated [.env.production.example](file:///F:/Projects/DIU%20Marketplace/.env.production.example#L19-L51) with required Redis (`RATE_LIMIT_BACKEND`, `REDIS_URL`) and S3 (`MEDIA_STORAGE_BACKEND`, `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET_QUARANTINE`, `S3_BUCKET_APPROVED`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`) keys plus `IMAGE_PROCESSOR_MODE`, `SMTP_FROM`, `SMTP_SECURE`, and `DIU_OIDC_REDIRECT_URI` using non-invented placeholder conventions.
   - Updated [scripts/verify-prod-env.ts](file:///F:/Projects/DIU%20Marketplace/scripts/verify-prod-env.ts) to catch/report missing or short `SESSION_SECRET` / `CSRF_SECRET` alongside all `validateProductionEnvironment()` errors cleanly in JSON without changing `getConfig()`'s fail-closed runtime guard in [src/lib/env.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/env.ts).

3. **[RESOLVED — P2 Contrast] Navbar Translucent Subtext Contrast**
   - Updated [src/components/layout/Navbar.tsx](file:///F:/Projects/DIU%20Marketplace/src/components/layout/Navbar.tsx#L133-L145) from `bg-espresso/72` + `text-sand/85` (`3.86:1` over light canvas) to `bg-espresso/90 backdrop-blur-xl` + `text-sand` (`> 8:1` worst-case AA/AAA compliance). Post-fix 18-route contrast scan confirmed `totalLowC: 0`.

4. **[RESOLVED — P2 Interface Copy] Removed Internal Spec Identifier**
   - Changed `"Change Shop Slug (WF-12)"` to `"Change Shop Slug"` in [src/components/seller/ShopProfileTab.tsx](file:///F:/Projects/DIU%20Marketplace/src/components/seller/ShopProfileTab.tsx#L283).

5. **[VERIFIED — Config] Dev-Only CSP Exception & Stale Local Storage Note**
   - Verified [next.config.ts](file:///F:/Projects/DIU%20Marketplace/next.config.ts#L3-L5) gates `__impeccableLiveDev` strictly behind `process.env.NODE_ENV === 'development'`, leaving development tooling functional while production CSP strictly enforces `default-src 'self'` without localhost exceptions (confirmed on live `next start` HTTP headers).
   - `./storage/pglite` locally holds previously persisted test records (`3` shops / `7` accounts) and untracked `.impeccable/` review artifacts remain excluded from deployment artifacts.

### Security Observations (`VERIFIED`)
- Unauthenticated protected API checks return `401`; non-exempt CSRF/auth/admin checks tested in `tests/unit` + `tests/integration` pass `32/32` across active local suites.
- CSP preserves `script-src 'self' 'unsafe-inline' 'unsafe-eval'` (Next.js App Router runtime hydration requirement — acceptable baseline documented, consider nonce-based CSP hardening post-launch).
- Notice [playwright.config.ts](file:///F:/Projects/DIU%20Marketplace/playwright.config.ts#L61) sets `ALLOW_DEV_MFA_STUB: 'true'` strictly for local E2E; `validateProductionEnvironment()` strictly forbids `ALLOW_DEV_MFA_STUB=true` in production.

---

## 6. Unverified Requirements & Staging Blockers

### Unverified / Remaining External Dependencies
1. **Local Windows Workstation Docker Engine:** **BLOCKED** locally (`docker-desktop: Stopped`, no local Linux Docker daemon). Containerized execution was instead verified on the authorized GitHub Actions `ubuntu-latest` Linux Docker runner (Run `#47997020189`).
2. **Production OIDC SSO (`sso.diu.edu.bd`), Authenticated SMTP/SES TLS Relay, Cloud S3/R2 IAM & Live Hardware TOTP Admin Enrollment:** **NOT TESTED** against external live institutional/cloud endpoints (credentials and external hosts remain unprovisioned as documented in [KNOWN_LIMITATIONS.md](file:///F:/Projects/DIU%20Marketplace/KNOWN_LIMITATIONS.md)).

### Remaining External Requirements Before Shared Staging / Production Cutover
- **Zero containerized staging code or Docker Compose blockers remain** — CI Run `#47997020189` proved all 5 staging containers, migrations `0001..0004`, seed, `5/5` live external integration tests, and `16/16` live Postgres/Redis/S3/ClamAV workflow/adapter tests pass cleanly.
- **External Provisioning Still Required:** Provision real DIU institutional OIDC client credentials (`DIU_OIDC_ENABLED=true`, `DIU_OIDC_ISSUER`, `DIU_OIDC_CLIENT_ID`, `DIU_OIDC_CLIENT_SECRET`), authenticated TLS SMTP relay (`587`/`465` STARTTLS/SMTPS), cloud S3/R2 IAM buckets, managed TLS PostgreSQL 16 with PITR, and real admin `totp_enc:v1:` MFA enrollment with `ALLOW_DEV_MFA_STUB` disabled before any production cutover.

---

## 7. Staging Deployment Checklist & Environment Review

Use this checklist before promoting to shared staging or evaluating production cutover:

- [x] Start staging dependencies cleanly on authorized Linux Docker runner (`ubuntu-latest`, Run `#47997020189`, `docker compose -f docker-compose.staging.yml --profile clamav up -d`) and verify all 5 container healthchecks (`postgres`, `redis`, `s3`, `mailpit`, `clamav`).
- [ ] Populate non-default secrets (do **not** reuse values from `.env.staging.example`) on any persistent shared staging host: 64-char hex `SESSION_SECRET` & `CSRF_SECRET`, PostgreSQL credentials, and S3 credentials.
- [x] Run schema migration (`0001..0004`) & verify idempotency on `diu_marketplace_staging` (`USE_PGLITE=false npx prisma migrate deploy`, `prisma-migrate.log`).
- [x] Run staging seed (`USE_PGLITE=false npm run db:seed`, `prisma-seed.log`) cleanly inside isolated CI staging (never seed demo passwords into production).
- [x] Execute live Docker integration verification (`STAGING_SERVICES_LIVE=true npx tsx --test tests/integration/staging-services.test.ts`): **`5/5` PASSED** (`staging-services-live.log`).
- [x] Verify CI `runner` container `/api/v1/health`, `postgresql` + `redis` smoke checks, outbox worker, HTTPS `__Host-diu-session` cookie / fail-closed MFA checks, and Playwright E2E in `G3` (`4m33s`).
- [x] Verify live Postgres 16 + Redis 7 + SeaweedFS S3 + ClamAV `workflows-api.test.ts` & `adapters.test.ts` in `G4` (**`16/16` PASSED**, `live-workflows-and-adapters.log`).
- [x] Code-level P1/P2 audit defects resolved & re-verified:
  - Accessible labels added in `src/app/dashboard/profile/page.tsx` and `src/components/seller/ShopProfileTab.tsx` (`totalUnInp: 0`).
  - `Navbar` subtext contrast raised to `bg-espresso/90` + `text-sand` (`totalLowC: 0`).
  - `" (WF-12)"` removed from `ShopProfileTab.tsx`.
  - `.env.production.example` updated with required Redis & S3 keys (`RATE_LIMIT_BACKEND`, `REDIS_URL`, `MEDIA_STORAGE_BACKEND`, `S3_*`) and `scripts/verify-prod-env.ts` emits structured errors without uncaught exceptions.
  - Live `next start` (`NODE_ENV=production`) CSP header verified strict (`default-src 'self'`, no localhost exception).
- [ ] Satisfy all external production blockers in [PRODUCTION_GO_LIVE_CHECKLIST.md](file:///F:/Projects/DIU%20Marketplace/PRODUCTION_GO_LIVE_CHECKLIST.md) (`ALLOW_DEV_MFA_STUB` disabled, real admin TOTP secrets enrolled, `APP_URL=https://...`, TLS PostgreSQL PITR, real SMTP relay, DIU OIDC cutover, and `npm run verify:prod-env` exit `0`).

---

## 8. Staging Infrastructure Verification Phase Results

### 8.1 Authorized Linux Runner & Compose Execution Evidence (`PASSED` in CI Run `#47997020189`)
- **Authorized Linux Runner:** GitHub Actions `ubuntu-latest` on `aabeowulf/diu-marketplace` (branch `staging/live-acceptance`, commit `4394da9`), configured with job `live-staging-services-compose` (`G4`) in [.github/workflows/ci.yml](file:///F:/Projects/DIU%20Marketplace/.github/workflows/ci.yml).
- **Live 5-Service Container Health (`compose-ps.txt`):**
  - `diu-staging-postgres` (`postgres:16.16-alpine`): `Up 22 seconds (healthy)` on `5432`
  - `diu-staging-redis` (`redis:7.4.12-alpine`): `Up 22 seconds (healthy)` on `6379`
  - `diu-staging-s3` (`chrislusf/seaweedfs:4.56`): `Up 22 seconds (healthy)` on `9000`, `9333`
  - `diu-staging-mailpit` (`axllent/mailpit:v1.34.1`): `Up 22 seconds (healthy)` on `1025`, `8025`
  - `diu-staging-clamav` (`clamav/clamav:1.5.5`): `Up 22 seconds (healthy)` on `3310`
- **Dedicated DB Verification & Migration (`prisma-migrate.log` & `prisma-seed.log`):** Verified `127.0.0.1:5432/diu_marketplace_staging`, applied all 4 migrations (`0001_initial_d16_schema`, `0002_d16_constraints_and_partial_indexes`, `0003_policy_scope_uniqueness_and_nan_guards`, `0004_mfa_recovery_codes`), and completed synthetic seed cleanly.

### 8.2 Live Staging & Pre-Staging Security Verification Matrix

| Area / Integration | Verification Status | Observed Evidence |
| :--- | :--- | :--- |
| **1. Live 5-Service Integration (`staging-services.test.ts`)** | **PASSED** (`5/5`) | `STAGING_SERVICES_LIVE=true` on Run `#47997020189` (`staging-services-live.log`): Postgres 16 catalog query (`78.6ms`), Redis 7 rate limit (`18.3ms`), Mailpit SMTP `1025` -> API `8025` (`34.8ms`), SeaweedFS S3 `9000` quarantine/strip/approved/delete (`51.9ms`), ClamAV `3310` PNG clean + EICAR reject (`51.6ms`). |
| **2. Live Postgres/Redis/S3/ClamAV Workflows & Adapters** | **PASSED** (`16/16`) | `live-workflows-and-adapters.log` on Run `#47997020189`: `12/12` `adapters.test.ts` + `4/4` `workflows-api.test.ts` verified against live staging containers (WebP/PNG/JPEG resizing + ClamAV scan, TOTP AES-256-GCM + Redis replay lock + 4-way concurrent recovery code, admin MFA reset, OIDC PKCE/JWKS rotation/callback tx consumption). |
| **3. Container Build, Worker & Live E2E (`G1/G2` & `G3`)** | **PASSED** | `G1/G2` (`4m58s`) verified zero leaked dev/Prisma deps inside hardened `runner`; `G3` (`4m33s`) verified two-pass idempotent `migrator`, real container DB query + `npm run worker:outbox`, HTTPS fail-closed MFA + `__Host-diu-session` Secure cookie checks, container log PII scan, and Playwright E2E. |
| **4. OIDC Institutional SSO (`sso.diu.edu.bd`)** | **NOT TESTED** (External) | Client code/JWKS/PKCE/replay checks pass cleanly (`adapters.test.ts` + `workflows-api.test.ts`); real university SSO endpoints & credentials remain externally unprovisioned. |

### 8.3 Staging Acceptance Decision & Production Prerequisites
- **CONTAINERIZED STAGING ACCEPTANCE:** **PASSED** for the 5-service Docker Compose staging stack (`PostgreSQL 16.16`, `Redis 7.4.12`, `SeaweedFS 4.56`, `Mailpit v1.34.1`, `ClamAV 1.5.5`) on authorized GitHub Actions `ubuntu-latest` CI Run `#47997020189` (branch `staging/live-acceptance` @ `4394da9`, report baseline `5987421`).
- **PERSISTENT INSTITUTIONAL STAGING:** **PENDING** — external managed services, DNS/TLS ingress, and live DIU OIDC credentials are required before persistent staging acceptance.
- **PRODUCTION RELEASE:** **NO-GO** (see Section 9 and [INSTITUTIONAL_STAGING_PROVISIONING.md](file:///F:/Projects/DIU%20Marketplace/INSTITUTIONAL_STAGING_PROVISIONING.md)).

---

## 9. Institutional Staging Provisioning Checklist & Required Approvals

Full specification, GitHub Environment secret/variable inventory, and architecture constraints are documented in [INSTITUTIONAL_STAGING_PROVISIONING.md](file:///F:/Projects/DIU%20Marketplace/INSTITUTIONAL_STAGING_PROVISIONING.md).

### 9.1 Persistent Staging Provisioning Checklist
- [ ] **DIU OIDC Sandbox/Staging Registration (DIU IT):** Register confidential PKCE `S256` client, supply `DIU_OIDC_ISSUER`, `DIU_OIDC_CLIENT_ID`, `DIU_OIDC_CLIENT_SECRET`, allowlist `https://<STAGING_DOMAIN>/api/v1/auth/oidc/callback`, approve `openid profile email` scopes, verify `@diu.edu.bd` / `@s.diu.edu.bd` & `email_verified` claims, and verify non-auto-`ELIGIBLE` onboarding (`SUBMITTED` case + admin MFA step-up isolation).
- [ ] **Managed PostgreSQL 16 + PITR:** Provision isolated staging DB (`sslmode=require`, daily snapshots + tested restore drill, separate `migrator` DDL vs `runner` DML roles, pool `max: 15`, `USE_PGLITE=false`), run `npx prisma migrate deploy` (`0001..0004`), and prohibit synthetic demo seeds on production.
- [ ] **Production-Grade Redis 7+:** Provision private-subnet Redis with `AUTH`/ACL, `rediss://` TLS (or private VPC), and `maxmemory-policy noeviction` so `diu:mfa:totp:*` and `diu:oidc:tx:*` replay locks cannot be evicted.
- [ ] **Private S3 / R2 Object Storage & IAM:** Create private `S3_BUCKET_QUARANTINE` + `S3_BUCKET_APPROVED` buckets (`BlockPublicAcls` / `BlockPublicPolicy`), path-style HTTPS `S3_ENDPOINT`, least-privilege bucket IAM keys, and lifecycle expiry on unapproved quarantine rejects.
- [ ] **Authenticated TLS SMTP Relay:** Provision institutional SMTP/SES (`465` `SMTP_SECURE=true` or `587` `STARTTLS`), publish SPF/DKIM/DMARC records for `SMTP_FROM`, and schedule `npm run worker:outbox`.
- [ ] **ClamAV Operations:** Deploy internal `clamav/clamav:1.5.5` (`>= 2 GB` RAM, TCP `3310`, `MEDIA_SCANNER_MODE=clamav`) with automated `freshclam` signature updates and `clamdcheck.sh` monitoring.
- [ ] **GitHub Actions `staging` Environment Secrets & Validation:** Populate all Secret/Variable entries listed in [INSTITUTIONAL_STAGING_PROVISIONING.md §3](file:///F:/Projects/DIU%20Marketplace/INSTITUTIONAL_STAGING_PROVISIONING.md) in Secret Manager / GitHub `staging` Environment (`ALLOW_DEV_MFA_STUB` unset/`false`), and verify `NODE_ENV=production npm run verify:prod-env` exits `0`.
- [ ] **Persistent Host DNS, TLS, Observability & Live Acceptance:** Bind persistent HTTPS staging hostname, forward trusted proxy headers (`X-Forwarded-For`), verify `/api/v1/health` (`deadLetterJobs: 0`), enroll real `totp_enc:v1:` admin TOTP secrets, execute live DIU OIDC + SMTP + S3 + ClamAV acceptance tests, and inspect logs for zero PII/secret leakage.

### 9.2 Required External Stakeholders & Sign-Offs

| Stakeholder | Required Deliverable / Approval Before Cutover |
| :--- | :--- |
| **DIU IT / Identity Team** | Live OIDC Issuer URL, confidential staging/prod client credentials, callback allowlist, claim schema verification, and written OIDC cutover approval (`DIU_OIDC_ENABLED=true`). |
| **Infrastructure / Cloud Ops** | Managed PostgreSQL 16 (TLS + PITR), Redis 7 (`noeviction`), private path-style S3/R2 buckets + IAM keys, TLS SMTP relay + SPF/DKIM/DMARC, ClamAV (`freshclam`), and persistent staging DNS/TLS ingress. |
| **Security Administrator** | Generation of high-entropy `SESSION_SECRET`/`CSRF_SECRET`, `ALLOW_DEV_MFA_STUB=false` verification, hardware/app TOTP enrollment for all admin roles, `npm run verify:prod-env` exit `0`, and `migrator`-only dependency exception sign-off ([DIU_INSTITUTIONAL_PRODUCTION_HANDOFF.md](file:///F:/Projects/DIU%20Marketplace/DIU_INSTITUTIONAL_PRODUCTION_HANDOFF.md)). |
| **Legal / Platform Governance** | Written ratification of `ANALYTICS_RAW_TTL_DAYS` (14 vs 30 days), `SHOP_DELETION_RECOVERY_DAYS`, `GRADUATION_GRACE_DAYS`, `GAP-02` ownership transfers, `GAP-06` invitation TTLs, and `GAP-20` lifecycle disclosures. |
