# DIU Marketplace — Institutional Production Handoff Package

**Target Baseline**: `v1.0.0-rc.3` (CI-verified commit `e0e080f`, Release Handoff Tag `v1.0.0-rc.3` at `97df8fc`, Documentation Sync HEAD `30c1720`, CI Runs [`47305092890`](https://github.com/aabeowulf/diu-marketplace/actions/runs/47305092890) & [`47306206682`](https://github.com/aabeowulf/diu-marketplace/actions/runs/47306206682))  
**Canonical Package Manager & Lockfile**: `npm@11.19.1` (`package-lock.json` SHA-256: `BE09068492FA0F4A648137BDFB29A933B10721B76E42EBF08545FA3894E62720`)  
**Container Artifacts**: Hardened multi-stage [Dockerfile](file:///F:/Projects/DIU%20Marketplace/Dockerfile) (`--target migrator` for schema deployment; `--target runner` for web & compiled outbox worker)  
**Deployment Status**: **HOLD — External Infrastructure, Credentials & Institutional Approvals Pending**

---

## Executive Handoff Summary

Engineering verification (static analysis, `npm audit --omit=dev --omit=optional` = `0` vulnerabilities in `runner`, real PostgreSQL 16.16 + Redis 7 container tests, compiled outbox worker execution, fail-closed security guards, and `4/4` Dockerized Playwright E2E) is complete. Before opening `DIU Marketplace` to DIU students or public traffic, four institutional stakeholder teams must supply provisioning, credentials, and written sign-offs below.

> **Important Security & Honesty Notice**: Engineering has **not** fabricated any production credentials, connected to live DIU university services, or deployed publicly. Every item marked **Pending** below is a hard production prerequisite.

---

## 1. DIU IT — SSO / OIDC Integration Requirements

### Current Implementation State & Operational Boundaries
**Live DIU SSO is NOT operational.** Current status across four distinct layers:

1. **Implemented OIDC Adapter (`src/lib/integrations/oidc.ts`)**: Implements `.well-known/openid-configuration` discovery (`8s` timeout), PKCE `S256` (`code_challenge_method=S256`) authorization URL construction (`scope=openid profile email`), Authorization Code token exchange (`10s` timeout), and institutional email domain matching (`@diu.edu.bd`, `@s.diu.edu.bd`). When `DIU_OIDC_ENABLED` is `false` or credentials are absent, `assertOidcConfigured()` fails closed (`503 ELIGIBILITY_SOURCE_UNAVAILABLE`).
2. **Pending Institutional IdP Registration (DIU IT Prerequisite)**: DIU IT has not yet registered a confidential OIDC client, provisioned `DIU_OIDC_ISSUER` / `DIU_OIDC_CLIENT_ID` / `DIU_OIDC_CLIENT_SECRET`, whitelisted the callback redirect URI, or finalized student enrollment claim names.
3. **Unimplemented Live Login/Callback API Route Wiring**: `src/app/api/v1/auth/` currently contains only local dev adapter endpoints (`login`, `logout`, `register`, `session`, `password-reset/*`). Live `/api/v1/auth/oidc/login` and `/api/v1/auth/oidc/callback` HTTP route handlers are **not yet implemented** and cannot be activated by environment variables alone until DIU IT supplies live IdP metadata and claim contracts.
4. **Required Institutional Testing & Cutover Approval**: Following route wiring, end-to-end authentication and eligibility verification must be tested against DIU IT's sandbox/staging IdP and formally approved in writing before setting `DIU_OIDC_ENABLED=true` and disabling local registration routes.

### Required Configuration & Approvals from DIU IT
| Requirement | Exact Contract / Value Needed | Target Variable / Action |
| :--- | :--- | :--- |
| **Confidential OIDC Client Registration** | Authorization Code flow + **PKCE `S256`** enabled | Register client in DIU Identity Provider |
| **OIDC Issuer URL** | HTTPS discovery base serving `/.well-known/openid-configuration` (with `authorization_endpoint`, `token_endpoint`, `jwks_uri`) | `DIU_OIDC_ISSUER` |
| **Client Credentials** | Client ID + secret stored in cloud Secret Manager only | `DIU_OIDC_CLIENT_ID`, `DIU_OIDC_CLIENT_SECRET` |
| **Redirect URI Allowlist** | Exact production HTTPS callback URI | `DIU_OIDC_REDIRECT_URI=https://<APP_DOMAIN>/api/v1/auth/oidc/callback` |
| **Standard & Student Claims** | Confirm exact JWT/UserInfo claim names for immutable student subject (`sub`), `email`, `email_verified`, `name`, student ID / enrollment status (if auto-verifying `ELIGIBLE` status) | Map into `extractInstitutionalClaims()` & `EligibilityCase` trust rules |
| **Permitted Email Domains** | Confirm whether `@diu.edu.bd` and `@s.diu.edu.bd` cover all active student/alumni cohorts or require additional subdomains | Verify `institutionalDomainMatch` in [oidc.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/integrations/oidc.ts#L147-L148) |
| **Cutover Authorization** | Written IT approval to enable SSO and disable local dev registration/credential routes (`auth_adapter_*`) for students | `DIU_OIDC_ENABLED=true`, `AUTH_ADAPTER_MODE=oidc_institutional` |

---

## 2. Security Administrator — Secret Management, MFA & Vulnerability Exceptions

### A. Cryptographic Secrets & Runtime Guardrails
All production environments must pass `npm run verify:prod-env` ([env.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/env.ts#L143-L193)) with **exit code `0`** prior to startup:

| Control | Requirement Verified in Code | Security Admin Action |
| :--- | :--- | :--- |
| **Session & CSRF Signing Keys** | `validateProductionEnvironment()` rejects `< 32` chars or markers (`dev-only`, `replace`, `staging-only`, `playwright`, `CHANGE_`) | Generate independent 64-hex-char keys (`openssl rand -hex 32`) in Secret Manager: `SESSION_SECRET`, `CSRF_SECRET` |
| **HTTPS Strict Cookie Binding** | `shouldUseSecureSessionCookies()` enforces `__Host-diu-session` (`HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`) whenever `APP_URL` starts with `https://` | Set canonical `APP_URL=https://<APP_DOMAIN>` & `NEXT_PUBLIC_APP_URL=https://<APP_DOMAIN>` |
| **Dev MFA Bypass Disabled** | `ALLOW_DEV_MFA_STUB=true` causes `verify:prod-env` to fail (`exit 1`) and is **ignored at runtime** on any non-loopback `APP_URL` (`403 MFA_REQUIRED`) | Ensure `ALLOW_DEV_MFA_STUB` is **unset / `false`** across all deployed tasks |
| **Admin TOTP Enrollment** | Privileged accounts (`ELIGIBILITY_REVIEWER`, `MODERATOR`, `CONFIGURATION_ADMIN`, `AUDITOR`) require RFC 6238 6-digit TOTP verification (`totp:<base32>` prefix in `AccountLocalCredential.mfaTotpSecretRef`) unless hardware SSO MFA replaces local credentials | Enroll vaulted `totp:<base32>` secrets for every initial production admin account; purge all synthetic seeded local/staging accounts (`prisma/seed.ts`) prior to launch |
| **Log & DTO Redaction** | [logger.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/logger.ts) redacts `passwordHash`, `mfaTotpSecretRef`, `smtpPass`, `s3SecretAccessKey`, `bearerToken`, `devVerificationToken`, `devResetToken`, and `/password\|secret\|token\|cookie\|authorization\|credential\|privatekey\|apikey\|rawstudentid/i`; [allowlists.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/dto/allowlists.ts) isolates `EligibilityReviewNote` and quarantine paths | Confirm centralized log sink retention & verify zero secret/PII ingestion |

### B. Container Audit & Documented Vulnerability Exceptions (`v1.0.0-rc.3`)
- **Production Runtime Container (`Dockerfile` `runner` target)**: Verified in CI Run `47305092890` (`npm audit --omit=dev --omit=optional` inside built `runner` image): **`found 0 vulnerabilities`**. Runs non-root (`nextjs`, UID `1001`), `NODE_ENV=production`, zero `.env*` files, and excludes `prisma`, `@prisma/config`, `deepmerge-ts`, `effect`, `tsx`, `typescript`, `eslint`, `@playwright/test`, and `prisma/` migrations.
- **Resolved Production Dependency Advisory**: `GHSA-mrhx-c7xc-m3w5` (`zod <4.6.6`, `HIGH`) resolved via `zod@4.6.7` + `131,072`-byte JSON body cap (`413 PAYLOAD_TOO_LARGE`) in [envelope.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/envelope.ts).
- **Open Exceptions Requiring Security Administrator Sign-Off (Isolated to `migrator` / Build CLI ONLY)**:

| GHSA Identifier | Package & Version | Classification & Chain | Runtime Exposure (`runner`) | Mitigation & Residual Risk | Required Action |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`GHSA-ggr8-5vv4-36mx`** | `deepmerge-ts@7.1.5` (`<8.0.0`, CWE-674) | `devOptional` via `prisma@6.19.3 -> @prisma/config@6.19.3` (present **only** in `deps` / `migrator` image) | **None** (absent from `runner` image; zero imports in `src/`) | `migrator` runs trusted local `prisma/schema.prisma` migrations in an isolated one-shot job. | Sign RC3 `migrator`-only exception; track post-RC Prisma/Effect upgrade sprint. |
| **`GHSA-7589-6fvf-x4pw`** | `effect@3.21.0` (`<=3.22.0`, CWE-1333) | `devOptional` via `prisma@6.19.3 -> @prisma/config@6.19.3` (present **only** in `deps` / `migrator` image) | **None** (absent from `runner` image; zero imports in `src/`) | Excluded from `runner`; note `@prisma/config@7.10.1` still pins `effect@3.20.0`, so forcing Prisma 7.10.1 would break `pglite-prisma-adapter` and leave this CVE open. | Sign RC3 `migrator`-only exception; upgrade when upstream Prisma ships `effect >= 3.22.1`. |

---

## 3. Infrastructure Team — PostgreSQL, Redis, S3/R2, ClamAV & SMTP Requirements

| Component | Version / Mode & Verified Implementation | Required Production Provisioning & Network / Security Configuration | Required Env Vars |
| :--- | :--- | :--- | :--- |
| **Managed PostgreSQL** | **PostgreSQL 16+** (`@prisma/client@6.19.3`, `@prisma/adapter-pg@6.19.3`, `pg@8.16.0`, pool `max: 15`) | - Enforce TLS (`?sslmode=require&schema=public`).<br>- Create separate migration role (used strictly by `--target migrator` one-shot job running `npx prisma migrate deploy` for `0001_initial_d16_schema` & `0002_d16_constraints_and_partial_indexes`) and least-privilege DML-only runtime role for `runner` + `worker:outbox`.<br>- Enable daily snapshots + PITR and execute tested restore drill per [ROLLBACK_RUNBOOK.md](file:///F:/Projects/DIU%20Marketplace/ROLLBACK_RUNBOOK.md). | `USE_PGLITE=false`, `DATABASE_URL` |
| **Managed Redis** | **Redis 7+** ([redis-rate-limit.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/integrations/redis-rate-limit.ts): minimal TCP `net.connect` RESP2 `AUTH` + `INCR`/`PEXPIRE`, `3s` timeout) | - **Critical Network Note**: `redis-rate-limit.ts` opens plain TCP (`net.connect`), not native `rediss://` TLS sockets. Deploy Redis on an **isolated private VPC subnet** (or terminate TLS via local sidecar `stunnel`) with `requirepass`/ACL auth (`redis://:PASSWORD@host:6379`) and zero public internet exposure.<br>- Configure `RATE_LIMIT_PUBLIC_RPM=90`, `RATE_LIMIT_AUTH_RPM=10`. | `RATE_LIMIT_BACKEND=redis`, `REDIS_URL` |
| **S3 / Cloudflare R2 Storage** | **S3-compatible private buckets** ([storage.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/integrations/storage.ts): **path-style** AWS SigV4 `PUT`/`GET`/`DELETE` `${S3_ENDPOINT}/${bucket}/${key}`) | - Provision two **private** buckets (`S3_BUCKET_QUARANTINE`, `S3_BUCKET_APPROVED`) with `BlockPublicAcls`, `BlockPublicPolicy`, and zero anonymous read access.<br>- Confirm path-style S3 endpoint compatibility (R2 `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` or path-style S3).<br>- Add bucket lifecycle rule to expire unapproved/failed objects in `S3_BUCKET_QUARANTINE`.<br>- Optional post-launch enhancement: pair with dedicated pixel-resizing transcoder alongside built-in binary EXIF/`tEXt` stripping (`IMAGE_PROCESSOR_MODE=strip_metadata`). | `MEDIA_STORAGE_BACKEND=s3`, `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET_QUARANTINE`, `S3_BUCKET_APPROVED`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` |
| **ClamAV Daemon** | **ClamAV (`clamd` TCP `3310`)** ([clamav.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/integrations/clamav.ts): `zINSTREAM` `64 KB` chunked streaming, `15s` socket timeout, fail-closed `503`) | - Run `clamav/clamav:stable` (or managed AV daemon) on an internal private network reachable at `CLAMAV_HOST:CLAMAV_PORT`.<br>- Enable automated `freshclam` signature updates and memory sizing (`>= 2 GB` RAM for `clamd`).<br>- Never disable fail-closed mode except under emergency security incident protocol ([ROLLBACK_RUNBOOK.md](file:///F:/Projects/DIU%20Marketplace/ROLLBACK_RUNBOOK.md)). | `MEDIA_SCANNER_MODE=clamav`, `CLAMAV_HOST`, `CLAMAV_PORT` |
| **Institutional SMTP Relay** | **Authenticated SMTP** ([smtp.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/integrations/smtp.ts): supports port `587` `STARTTLS` when `SMTP_SECURE=false`, or implicit TLS port `465` when `SMTP_SECURE=true`, `AUTH PLAIN`, `10s` timeout) | - Provision institutional SMTP / Amazon SES credentials.<br>- Publish verified **SPF**, **DKIM**, and **DMARC** DNS records for `SMTP_FROM` domain.<br>- Schedule `npm run worker:outbox` (`node scripts/worker-run.mjs` -> `dist-worker/workers/run-once.js`) on a recurring cron/sidecar (e.g., every 15–60s) and alert on `GET /api/v1/health` -> `deadLetterJobs > 0`. | `EMAIL_ADAPTER_MODE=smtp`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_SECURE` |
| **Edge / Ingress & Migrations** | `runner` listens on port `3000`; `HEALTHCHECK` hits `GET /api/v1/health` | - Run `migrator` job **before** rolling `runner` / `worker` containers (`0` app migrations at runtime).<br>- Terminate TLS (`443 -> 3000`) behind WAF/CDN, forward `X-Forwarded-For` safely for IP rate limiting, and restrict ingress to HTTPS only. | `PORT=3000`, `APP_URL=https://...` |

---

## 4. Legal Team — Privacy, Retention & `GAP-02` / `GAP-20` Approvals

### A. Campus Marketplace Scope & Direct-Contact Boundary
- Confirm Terms of Service & Campus Disclaimer match `D-16` / `D-17` architecture:
  - DIU Marketplace is strictly a **campus-first discovery & direct-contact directory** for verified DIU students.
  - The platform explicitly excludes shopping carts, online checkout, payment processing, escrow, order tracking, refunds, shipping/courier fulfilment, and user ad-tracking profiles. All transactions occur peer-to-peer offline/off-platform directly via seller-published contacts (`WhatsApp`, `Phone`, campus location).

### B. Privacy, PII Handling & Unapproved Retention Policies (Pending Legal Sign-Off)
No retention or grace periods are legally approved yet. Existing defaults in code ([env.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/env.ts#L124-L129)) and sample templates ([.env.production.example](file:///F:/Projects/DIU%20Marketplace/.env.production.example#L38-L44), [PRODUCTION_ENVIRONMENT_TEMPLATE.md](file:///F:/Projects/DIU%20Marketplace/PRODUCTION_ENVIRONMENT_TEMPLATE.md)) are provisional engineering baselines requiring formal Legal Team decision:

| Policy / Data Domain | Implementation Default vs. Production Template | Legal Decision Required (Approval Pending) |
| :--- | :--- | :--- |
| **Raw Contact/Discovery Telemetry (`ANALYTICS_RAW_TTL_DAYS`)** | **Discrepancy noted**: [env.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/env.ts#L124) runtime default is **`30` days**, whereas [.env.production.example](file:///F:/Projects/DIU%20Marketplace/.env.production.example#L38) and [PRODUCTION_ENVIRONMENT_TEMPLATE.md](file:///F:/Projects/DIU%20Marketplace/PRODUCTION_ENVIRONMENT_TEMPLATE.md#L74) list **`14` days** as an unapproved illustrative example. Raw events use rotating `TelemetrySalt` hashing rather than cross-site visitor profiles. | **Pending Legal Approval**: Define and approve the authoritative raw telemetry TTL (`ANALYTICS_RAW_TTL_DAYS`) for Privacy Policy disclosure and explicitly inject it into production env before launch. |
| **Shop Soft-Delete Grace Window (`SHOP_DELETION_RECOVERY_DAYS`)** | Configurable default: `30` days ([deletion-requests/route.ts](file:///F:/Projects/DIU%20Marketplace/src/app/api/v1/shops/%5BshopId%5D/deletion-requests/route.ts)) between `DELETION_PENDING` and `PERMANENTLY_DELETED`. | **Pending Legal Approval**: Approve recovery window duration and permanent deletion notice in Terms/Privacy Policy. |
| **Graduation Eligibility Grace Period (`GRADUATION_GRACE_DAYS`)** | Configurable default: `60` days (`src/app/api/v1/admin/eligibility/cases/[caseId]/decision/route.ts` + `processExpiredGraduationTransitions()` in `ownership.ts`). After expiry, shop transitions to `PAUSED` unless transferred to an eligible student owner. | **Pending Legal Approval**: Approve post-graduation transition grace window for graduating student shop owners. |
| **Manual Eligibility Evidence & Moderation (`GAP-01`)** | `RestrictedEvidenceReference.storageObjectRef` (`T06`) and `EligibilityReviewNote` (`T07`) are server-isolated from applicant/public DTOs ([allowlists.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/dto/allowlists.ts)). Student IDs are redacted (`rawstudentid`) in logs. | **Pending Legal Approval**: Approve student verification evidence purge/retention schedule and moderation/appeal record retention (`Report`, `ModerationCase`, `Appeal`, `AuditEvent`). |
| **Campus Public Location Anti-Doxxing Rule (`DATA-012`)** | `SetShopPublicLocationRequestSchema` (`RESIDENTIAL_BLOCKLIST` in [schemas.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/validation/schemas.ts#L161-L176)) rejects residential apartment/flat/house/room identifiers in public shop location labels. | **Pending Legal Approval**: Confirm seller meetup location & anti-doxxing policy text in Seller Guidelines. |

### C. Formal Ratification of Isolated Provisional Decisions (`GAP-02`, `GAP-06`, `GAP-20`)

| Governance Item | Technical Implementation in RC3 | Legal / Institutional Sign-Off Required |
| :--- | :--- | :--- |
| **`GAP-02`: Shop Ownership Transfer (`ShopOwnershipTransfer`)** | Isolated provisional model + state machine ([ownership.ts](file:///F:/Projects/DIU%20Marketplace/src/domain/shop/ownership.ts)):<br>- Only active `OWNER` can initiate transfer to another **currently `ELIGIBLE` DIU student** who does not already own an active shop (`DATA-005`).<br>- Expiry is server-derived from `OWNERSHIP_TRANSFER_EXPIRY_HOURS` (configurable default: `72` hours).<br>- Former owner transitions to `MANAGER` role by default (pending formal ratification of `API-OD-07`). | 1. Ratify allowing student shop ownership transfers (`ShopOwnershipTransfer`) under university rules.<br>2. Approve former owner's default post-transfer role (`API-OD-07`: `MANAGER` vs `EDITOR`/removal).<br>3. Approve transfer expiry TTL (`OWNERSHIP_TRANSFER_EXPIRY_HOURS`). |
| **`GAP-06`: Shop Invitations & Server-Derived Expiration (`DATA-007`)** | Server-side invitation policy ([invitations/route.ts](file:///F:/Projects/DIU%20Marketplace/src/app/api/v1/shops/%5BshopId%5D/invitations/route.ts)):<br>- Rejects any client-supplied `expiresAt` (`DATA-007` / `GAP-06`); computes expiration strictly server-side from `INVITATION_EXPIRY_HOURS` (configurable default: `168` hours / 7 days).<br>- Enforces `SHOP_TEAM_MAX_MEMBERS` (configurable default: `10` active members/pending invites). | 1. Approve server-derived invitation expiration policy (`INVITATION_EXPIRY_HOURS`).<br>2. Ratify maximum shop membership/invitation team size (`SHOP_TEAM_MAX_MEMBERS`). |
| **`GAP-20`: Canonical `ShopStatus` Lifecycle** | Reconciled in [lifecycle.ts](file:///F:/Projects/DIU%20Marketplace/src/domain/shop/lifecycle.ts) preserving all 6 D-16 states (`DRAFT`, `PUBLISHED` [`Active`], `PAUSED`, `SUSPENDED` [`Restricted`], `DELETION_PENDING`, `PERMANENTLY_DELETED`).<br>- Only `PUBLISHED` shops with `>= 1` published product and zero blocking moderation restrictions appear in public discovery.<br>- `SUSPENDED` shops return inaccessible/restricted status to public URLs and preserve audit trail. | 1. Ratify `SUSPENDED` moderation enforcement vs `PAUSED` owner self-pause and `DELETION_PENDING` recovery.<br>2. Confirm policy disclosure for suspension, appeal rights (`POST /api/v1/reports/{reportId}/appeals`), and permanent shop removal. |

---

## Cross-Reference Index

- [RELEASE_CANDIDATE.md](file:///F:/Projects/DIU%20Marketplace/RELEASE_CANDIDATE.md) — `v1.0.0-rc.3` release & CI Run `47302804500` summary
- [RELEASE_MANIFEST.json](file:///F:/Projects/DIU%20Marketplace/RELEASE_MANIFEST.json) — Machine-readable artifact inventory & hashes
- [FINAL_SECURITY_REVIEW.md](file:///F:/Projects/DIU%20Marketplace/FINAL_SECURITY_REVIEW.md) — Dependency exception register & runtime controls
- [DEPLOYMENT_GUIDE.md](file:///F:/Projects/DIU%20Marketplace/DEPLOYMENT_GUIDE.md) — Container targets (`migrator` / `runner`), staging compose & CI workflow
- [PRODUCTION_ENVIRONMENT_TEMPLATE.md](file:///F:/Projects/DIU%20Marketplace/PRODUCTION_ENVIRONMENT_TEMPLATE.md) & [.env.production.example](file:///F:/Projects/DIU%20Marketplace/.env.production.example) — Secret Manager environment template
- [PRODUCTION_GO_LIVE_CHECKLIST.md](file:///F:/Projects/DIU%20Marketplace/PRODUCTION_GO_LIVE_CHECKLIST.md) — Pre-flight execution & cutover steps
- [ROLLBACK_RUNBOOK.md](file:///F:/Projects/DIU%20Marketplace/ROLLBACK_RUNBOOK.md) — Rollback & PostgreSQL/S3 recovery runbook
- [PRODUCTION_HANDOFF_CHECKLIST.md](file:///F:/Projects/DIU%20Marketplace/PRODUCTION_HANDOFF_CHECKLIST.md) — Role-by-role sign-off checklist
