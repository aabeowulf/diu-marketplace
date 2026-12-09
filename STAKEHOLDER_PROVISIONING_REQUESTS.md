# DIU Marketplace — Stakeholder Provisioning Requests

**Target Environment:** Persistent Institutional Staging (pre-production acceptance gate; **NOT** production launch)  
**Verified Engineering Baseline:** `staging/live-acceptance @ d942ea2` (CI Run [`#48116042683`](https://github.com/aabeowulf/diu-marketplace/actions/runs/48116042683))  
**Security Rule:** Never return passwords, client secrets, database URIs, HMAC keys, or private access tokens via chat, email plaintext, or Git commits. Deliver credentials exclusively through the runtime Secret Manager or protected GitHub Environments (`staging` / `production`).

---

## `EXT-01` — DIU IT Services

**Subject:** Institutional OIDC Confidential Client Registration & Staging Test Accounts for DIU Marketplace (`staging`)

### Technical Integration Contract (Verified in `src/lib/integrations/oidc.ts`)
DIU Marketplace implements **Authorization Code + PKCE `S256`** (`code_challenge_method=S256`) with strict JWS verification:
1. **OIDC Issuer (`DIU_OIDC_ISSUER`):** Must be an `https://` origin (no trailing slash) serving `/.well-known/openid-configuration` within an `8s` HTTP timeout, whose JSON `issuer` matches `DIU_OIDC_ISSUER` exactly and exposes HTTPS `authorization_endpoint`, `token_endpoint`, and `jwks_uri`.
2. **Confidential Client Authentication:** Token exchange POSTs `application/x-www-form-urlencoded` with `client_id`, `client_secret`, `code`, `redirect_uri`, and `code_verifier` (`10s` HTTP timeout).
3. **Authorized HTTPS Callback URL (`DIU_OIDC_REDIRECT_URI`):** Register the exact staging callback:
   - `https://<STAGING_HOSTNAME>/api/v1/auth/oidc/callback`
   - *(HTTP non-HTTPS callbacks fail `validateProductionEnvironment()` when `DIU_OIDC_ENABLED=true`.)*
4. **Approved Scopes:** `openid profile email`.
5. **Cryptographic & Claim Rules:**
   - **Signing Algorithms:** Asymmetric JWS only (`RS256`, `RS384`, `RS512`, `PS256`, `PS384`, `PS512`, `ES256`, `ES384`, `ES512`) published on `jwks_uri` (`use: "sig"` + matching `kid`). Algorithm `none` and symmetric `HS*` are rejected. JWKS caches for 5 minutes with automatic single refresh upon unknown/rotated `kid`.
   - **Required Claims:** `iss`, `sub` (immutable `<= 255` chars), `aud` (plus `azp === DIU_OIDC_CLIENT_ID` when multi-audience or present), exact `nonce`, numeric `exp` (`<= 30s` clock skew), optional `nbf`/`iat` (`<= 60s` future skew), `email`, `email_verified` (boolean `true`), and `name`.
6. **Institutional Eligibility & Linking Safeguards (Must Be Preserved):**
   - **No Auto-Approval by Domain:** Even when `email` ends with `@diu.edu.bd` or `@s.diu.edu.bd`, OIDC login only creates a `SUBMITTED` `EligibilityCase` (`verificationRoute: "AUTHORIZED_INTEGRATION"`) and **never** auto-grants `ELIGIBLE` solely on email string matching.
   - **Anti-Pre-Hijacking Guard:** Linking a new OIDC `sub` to an existing local email fails closed with `409 CONFLICT` unless both IdP `email_verified === true` **and** existing `AccountEmail.verificationStatus === 'VERIFIED'`.
   - **Privileged MFA Boundary:** OIDC sessions start with `mfaVerified: false, stepUp: false`; moderators and admins still require TOTP MFA before accessing `/api/v1/admin/*`.

### Deliverables Requested from DIU IT Services
- [ ] Confidential `staging` OIDC registration returning `DIU_OIDC_ISSUER`, `DIU_OIDC_CLIENT_ID`, and `DIU_OIDC_CLIENT_SECRET` (via Secret Manager / GitHub `staging` Environment).
- [ ] Whitelisted callback `https://<STAGING_HOSTNAME>/api/v1/auth/oidc/callback`.
- [ ] Confirmation of active student/staff domains (currently `@diu.edu.bd` / `@s.diu.edu.bd`) and exact institutional claim mappings.
- [ ] Two non-privileged institutional test student accounts (verified `@diu.edu.bd` / `@s.diu.edu.bd`) for staging UAT execution.
- [ ] Written email/ID policy sign-off prior to production OIDC cutover.

### Verification Procedure (Run After Provisioning)
Execute [PERSISTENT_STAGING_EXECUTION_RUNBOOK.md](./PERSISTENT_STAGING_EXECUTION_RUNBOOK.md#5-phase-e--institutional-oidc-authentication-verification) (`UAT-04`): verify live authorize redirect, callback code exchange, real JWKS verification, claim extraction, replay blocking of `{state}:{nonce}` via Redis, and non-elevated `SUBMITTED` eligibility creation. Until then, **Live DIU OIDC remains `NOT TESTED`**.

---

## `EXT-02` — Infrastructure / Cloud Operations

**Subject:** Provision Dedicated Persistent Institutional Staging Environment (`staging`)

> **Honest Scope Note:** Do not invent a cloud vendor or public domain. Provision the topology below on the institution's authorized Linux / managed cloud platform and populate credentials directly into the runtime Secret Manager and GitHub `staging` Environment.

### Required Services, Network, Resources & Security Controls

| # | Component | Required Configuration & Sizing | Network / Firewall Ports | Security & Reliability Controls |
| :-: | :--- | :--- | :--- | :--- |
| 1 | **Persistent Linux Host / Compute** | Linux container host / VM (`>= 2 vCPU`, `>= 4 GB RAM`, `>= 30 GB SSD`) running Docker image targets built from [Dockerfile](./Dockerfile) (`--target runner` UID `1001 nextjs`, port `3000`) + recurring `npm run worker:outbox` (`systemd` timer or sidecar every `30s`) | Inbound **only** from Edge/LB to `3000/tcp` (or host proxy `443/tcp` -> `127.0.0.1:3000`); SSH restricted to admin CIDR/bastion | Zero `.env*` secrets baked into container image; `--target migrator` never left running as a daemon |
| 2 | **Managed PostgreSQL 16** | PostgreSQL `16.x` dedicated to `staging`, `>= 20 GB` storage, TLS (`?sslmode=require`), connection pool cap `max: 15` (`src/lib/db.ts`) | `5432/tcp` private VPC/subnet **only** from host/runner/migrator; block public internet ingress | **Separate migrator role** (DDL for `--target migrator` `0001`–`0004`) vs **least-privilege DML-only runtime role** (`runner`/`worker`); automated daily snapshots + **PITR** WAL archiving |
| 3 | **Redis 7+** | Redis `7.x`, `>= 512 MB` RAM, TLS (`rediss://`) or private VPC + `AUTH [user] password`, `3s` client socket timeout (`redis-rate-limit.ts`) | `6379/tcp` private subnet **only** from `runner`; no public exposure | Set **`maxmemory-policy noeviction`** so TOTP replay locks (`120s`) and OIDC `{state}:{nonce}` locks (`<= 15m`) cannot silently evict; outage fails MFA/OIDC closed (`503`) |
| 4 | **Private S3 / Cloudflare R2** | Two private buckets: `S3_BUCKET_QUARANTINE` + `S3_BUCKET_APPROVED`, path-style HTTPS endpoint (`S3_ENDPOINT`), region (`S3_REGION`) | Outbound `443/tcp` from `runner` to `S3_ENDPOINT` | Enable `BlockPublicAcls`, `IgnorePublicAcls`, `BlockPublicPolicy`, `RestrictPublicBuckets`; SSE-S3/KMS encryption; `1`–`7` day lifecycle expiry on `S3_BUCKET_QUARANTINE`; bucket-scoped IAM policy (see [INSTITUTIONAL_STAGING_PROVISIONING.md](./INSTITUTIONAL_STAGING_PROVISIONING.md#61-least-privilege-object-storage-iam-policy-template-s3_bucket_quarantine--s3_bucket_approved)) |
| 5 | **Dedicated ClamAV** | `clamav/clamav:1.5.5` (or higher patched stable), **`>= 2 GB` RAM** dedicated to `clamd`, automated `freshclam` updates | `3310/tcp` internal container/VPC network **only** from `runner` | `MEDIA_SCANNER_MODE=clamav`; healthcheck `clamdcheck.sh`; outage returns fail-closed `503 MEDIA_SCANNER_UNAVAILABLE` |
| 6 | **Authenticated TLS SMTP Relay** | Institutional relay / SES verified domain (`SMTP_FROM=no-reply@...`) with valid **SPF**, **DKIM**, and **DMARC** DNS records | Outbound `465/tcp` (`SMTP_SECURE=true`) or `587/tcp` (`SMTP_SECURE=false` + mandatory `STARTTLS` enforced in `smtp.ts`) | `smtp.ts` rejects unencrypted `AUTH PLAIN`; credentials stored solely in Secret Manager |
| 7 | **DNS & HTTPS Ingress** | Dedicated staging hostname (e.g., `staging-marketplace.<DIU_DOMAIN>`) w/ automated TLS `1.2+`/`1.3` certificate (`APP_URL=https://...`) | Inbound `443/tcp` (HTTP `80/tcp` -> `301` HTTPS redirect); optionally restrict staging to campus VPN/IP allowlist | Enforces `__Host-diu-session; Secure; HttpOnly; SameSite=Lax` cookie binding; reject HTTP origins |
| 8 | **Trusted Proxy Ingress** | Reverse proxy (`nginx`/ALB/Caddy) overwriting client `X-Real-IP` / `X-Forwarded-For` cleanly with `client_max_body_size 15m` | Edge -> `127.0.0.1:3000` (local/private network) | Set `TRUSTED_PROXY=true`, exact `TRUSTED_PROXY_HOPS` (`1..10`), `TRUSTED_PROXY_HEADER`, and optional `TRUSTED_PROXY_CIDRS` ([rate-limit.ts](./src/lib/rate-limit.ts)) |
| 9 | **GitHub `staging` Environment** | Protected GitHub Environment (`staging`) with required reviewers + separated secrets/variables (`production` stays separate) | GitHub Actions -> staging ingress / deploy target (when authorized) | Configure per [STAGING_ACCESS_AND_SECRETS_SETUP.md](./STAGING_ACCESS_AND_SECRETS_SETUP.md) |
| 10 | **Centralized Logging & Monitoring** | Ship JSON stdout/stderr from `runner`, `worker`, and `clamd`; poll `GET /api/v1/health` (`Cache-Control: no-store`) every `30s`–`60s` | Internal metrics/log forwarder egress | Verify `logger.ts` redaction active; alert on HTTP `5xx`, `deadLetterJobs > 0`, `outboxPending > 200`, Redis/ClamAV `503` spikes, disk/RAM saturation |

### Backup, Recovery & Validation Gate
- **Backup Policy:** Daily automated PostgreSQL snapshots + continuous WAL PITR; `S3_BUCKET_APPROVED` versioning; pre-migration `pg_dump` before any `--target migrator` invocation ([BACKUP_AND_RECOVERY.md](./BACKUP_AND_RECOVERY.md)).
- **Recovery Targets:** Record initial measured staging restore RTO and PITR RPO during `EXT-07` (do not claim SLA targets without drill telemetry).
- **Mandatory Validation Commands After Provisioning:**
  1. `NODE_ENV=production npm run verify:prod-env` -> must exit `0` (`{"valid":true,"errors":[]}`).
  2. `STAGING_SERVICES_LIVE=true RUN_PG_INTEGRATION_TESTS=true npm run test:pg` & `STAGING_SERVICES_LIVE=true npx tsx --test tests/integration/staging-services.test.ts` -> all pass against staging services.
  3. `curl -fsS https://<STAGING_HOSTNAME>/api/v1/health` -> `database:"postgresql"`, `rateLimitBackend:"redis"`, `mediaStorageBackend:"s3"`, `mediaScannerMode:"clamav"`, `emailAdapterMode:"smtp"`, `deadLetterJobs:0`.

---

## `EXT-03` — Security Administrator

**Subject:** Privileged Account MFA Provisioning, Runtime Guard Verification & Staging Seed Hygiene

### Required Security Controls
1. **Strict Disable of Dev MFA Stub:** Confirm `ALLOW_DEV_MFA_STUB` is **unset or `"false"`** in all persistent staging & production environments. (`validateProductionEnvironment()` fails exit `1` if `"true"`, and runtime rejects non-loopback `APP_URL` stub attempts with `403 MFA_REQUIRED`.)
2. **Real Human Admin TOTP Enrollment (`totp_enc:v1:`):**
   - Create dedicated named accounts for authorized human administrators holding `ELIGIBILITY_REVIEWER`, `MODERATOR`, `CONFIGURATION_ADMIN`, and `AUDITOR`.
   - Sign in, enroll RFC 6238 TOTP at `/dashboard/profile` (`POST /api/v1/me/mfa/totp/enroll` -> confirm code -> stored encrypted via AES-256-GCM using `SESSION_SECRET` as `totp_enc:v1:` in `AccountLocalCredential.mfaTotpSecretRef`), and record all **8 single-use emergency recovery codes** in the admin vault.
3. **Mandatory MFA & Step-Up Verification:**
   - Confirm `/api/v1/admin/*` denies access (`403`) until TOTP completes and step-up actions (e.g., `POST /api/v1/admin/accounts/{accountId}/mfa/reset`, `ADMIN_MFA_STEPUP_MINUTES=15`) enforce fresh verification + write immutable `AuditEvent` records (`ADMIN_MFA_RESET`).
   - Confirm `AUDITOR` without `roles:read` receives `403` on `GET /api/v1/admin/roles` while `CONFIGURATION_ADMIN` (`roles:read`) receives `200` (`F-08`).
4. **Authorized Cleanup of Synthetic Seed Accounts (Pre-Production Only):**
   - `prisma/seed.ts` creates 6 synthetic demo accounts (`admin.demo@diu.edu.bd`, `rafiq.cse@diu.edu.bd`, `nusrat.bba@diu.edu.bd`, `tanvir.swe@diu.edu.bd`, `farhana.eee@diu.edu.bd`, `sadia.new@diu.edu.bd`).
   - **Rule:** Never run `prisma/seed.ts` demo accounts into production. On dedicated staging, delete/deactivate synthetic test accounts **only when explicitly authorized** after UAT completes; never touch real user accounts or production records.

---

## `EXT-04` — Repository Administrator

**Subject:** Verify & Enforce GitHub Branch Protection & Environment Separation (`aabeowulf/diu-marketplace`)

> **Why Requested:** Automated CLI queries on `2026-12-08` returned `{"total_count":0,"environments":[]}` for `/environments` and `HTTP 403: Resource not accessible by personal access token` for secrets, variables, and `branches/main/protection`. Per project governance rules, branch protection cannot be marked verified from an `HTTP 403`.

### Checklist Required from Repository Administrator
- [ ] **Branch Protection (`main`):** Inspect `Settings -> Branches -> main` and capture screenshot/JSON readout verifying:
  - Required status checks before merging: `G1/G2 — Typecheck, Lint, Schema, Unit & PGlite Tests, Image Security Audit`, `G3 — Real PostgreSQL 16 + Redis 7 Migrator, Runner Container, Worker & Playwright E2E`, and `G4 — Full 5-Service Docker Compose Staging Acceptance (...)`.
  - **Require a pull request before merging** enabled (`>= 1` approval).
  - **Block force pushes** enabled (`allow_force_pushes: false`).
  - **Block deletions** enabled (`allow_deletions: false`).
- [ ] **Environment Separation (`staging` vs `production`):**
  - Create dedicated `staging` and `production` environments in `Settings -> Environments`.
  - Restrict `staging` deployment branch policy to `staging/live-acceptance` (or release tags) and `production` strictly to protected `main` / approved release tags with mandatory human reviewers so staging workflows can never accidentally touch production.
- [ ] Provide non-sensitive confirmation reference into `INSTITUTIONAL_ACTION_TRACKER.md`.

---

## `EXT-05` — Product / Campus QA

**Subject:** Execute 12-Scenario Human Institutional UAT & Concurrency Load Test (`staging`)

- Execute all 12 documented human test scenarios (`UAT-01` through `UAT-12`) across all `5` user roles (`Public Visitor`, `DIU Student`, `Verified Student Seller`, `Moderator`, `Administrator`) using [UAT_EXECUTION_PACKAGE.md](./UAT_EXECUTION_PACKAGE.md).
- Run a realistic multi-user concurrent load test against the persistent PostgreSQL 16 + Redis 7 staging host and record measured P50/P95/P99 latency, error rate, and DB/Redis saturation behavior.
- Collect tester screenshots/audit evidence and record signed outcomes in [UAT_ACCEPTANCE_REPORT.md](./UAT_ACCEPTANCE_REPORT.md) Section 2.
- **Constraint:** Automated Playwright (`8 passed`) does not substitute for human UAT; status remains **`PENDING`** until real testers complete execution on persistent staging.

---

## `EXT-06` — Legal / Project Owner

**Subject:** Ratify Provisional Operating Policies, Privacy Terms, Dependency Exception & Release Gate

Each unresolved decision below has an engineering default or template note; Legal & Project Owner must record explicit authoritative choices:

| Item | Code / Repo State Today | Discrepancy / Provisional Rule Requiring Decision | Approving Authority |
| :--- | :--- | :--- | :--- |
| **`ANALYTICS_RAW_TTL_DAYS`** | `src/lib/env.ts` defaults to `30` days; `.env.production.example` sets `14` days | Pick single authoritative TTL (`14` vs `30` days) for Privacy Policy disclosure and staging/prod config | Legal / Governance |
| **`GAP-02`: `ShopOwnershipTransfer`** | `src/domain/shop/ownership.ts`: eligible student transfer, former `OWNER` -> `MANAGER`, `OWNERSHIP_TRANSFER_EXPIRY_HOURS=72` | Ratify allowing shop transfers, former owner's default post-transfer role (`MANAGER` vs `EDITOR`/removal), & `72h` expiry | Legal / Product Owner |
| **`GAP-06`: Shop Team Invitations** | `src/app/api/v1/shops/[shopId]/invitations/route.ts`: `INVITATION_EXPIRY_HOURS=168` (`7d`), `SHOP_TEAM_MAX_MEMBERS=10` | Approve server-derived `168h` invite expiry and `10`-member/invite ceiling | Product Owner / Legal |
| **`GAP-20`: Shop Lifecycle States** | `src/domain/shop/lifecycle.ts`: `DRAFT`, `PUBLISHED`, `PAUSED`, `SUSPENDED`, `DELETION_PENDING`, `PERMANENTLY_DELETED` | Ratify public suspension visibility, moderation appeal rights, and notice copy | Legal / Trust & Safety |
| **`SHOP_DELETION_RECOVERY_DAYS` & `GRADUATION_GRACE_DAYS`** | `src/lib/env.ts` defaults: `30` days deletion recovery, `60` days post-graduation grace | Approve terms for soft-deleted shops and graduating student sellers | Legal / DIU Student Affairs |
| **`GAP-01` Evidence & `DATA-012` Anti-Doxxing** | `RestrictedEvidenceReference` server-isolated; `RESIDENTIAL_BLOCKLIST` blocks dorm/apartment labels (`422`) | Define student verification artifact purge schedule & ratify Seller Location Guidelines | Legal / Privacy Officer |
| **`migrator`-Only Dependency Exception** | `runner` image has `0` prod vulns; `migrator` CLI/build tree carries Prisma `devOptional` advisories `GHSA-ggr8-5vv4-36mx` (`deepmerge-ts`) & `GHSA-7589-6fvf-x4pw` (`effect`) | Sign off `migrator`-only isolated CLI exception until upstream `@prisma/config` updates | Security Admin / Project Owner |
| **Phase 10 Launch Authorization** | Production currently `NO-GO` | Explicit written `APPROVED: deploy to production` after Gates 3–8 pass | Project Owner |

---

## `EXT-07` — Infrastructure / SRE

**Subject:** Execute Operational Acceptance Drills & Record Measured Telemetry (`staging`)

Perform and document results (leaving zero metrics fabricated) using [BACKUP_AND_RECOVERY.md](./BACKUP_AND_RECOVERY.md), [ROLLBACK_RUNBOOK.md](./ROLLBACK_RUNBOOK.md), [OPERATIONS_RUNBOOK.md](./OPERATIONS_RUNBOOK.md), [INCIDENT_RESPONSE.md](./INCIDENT_RESPONSE.md), and [PERSISTENT_STAGING_EXECUTION_RUNBOOK.md](./PERSISTENT_STAGING_EXECUTION_RUNBOOK.md#4-operational--observability-drills-ext-07):
1. **PostgreSQL 16 Backup & PITR Restore Drill:** Execute logical `pg_dump` + managed PITR snapshot restore to an **isolated scratch DB** (`$RESTORE_DATABASE_URL`), verify `account`, `shop`, `product`, `eligibility_case`, `media_asset`, `audit_event`, `outbox_event` row counts, and record actual **RTO** & **RPO**.
2. **Application Rollback Drill:** Deploy test `runner` tag -> roll back digest cleanly via load balancer/service switch with zero DB disruption -> confirm `/api/v1/health` returns `200`.
3. **`worker:outbox` Restart & Recovery:** Interrupt worker mid-run / simulate transient SMTP error -> confirm `OUTBOX_STALE_LOCK_MS` & exponential backoff recovery (`JobExecution.scheduledAt`), then replay/clear test job via admin `/jobs` API.
4. **Dependency Outage & Alert Verification:** Temporarily disrupt staging Redis & ClamAV in controlled drill windows -> verify fail-closed `503` responses & monitoring alerts trigger (`deadLetterJobs > 0`, `5xx`/Redis/ClamAV `503`); test anonymous S3 `GET` returns `403` + `freshclam` signature freshness.
5. **Centralized Logging Verification:** Inspect centralized log sink during test auth/admin activity to confirm passwords, tokens, MFA secrets, and `rawStudentId` appear strictly redacted.

---

## `OPS-01` — Optional API Specification Cleanup

- **Identified Files (`3` identical `208,822`-byte `v1.1` files):**
  - `API_Contract_OpenAPI_v1.1.yaml`
  - `DIU_Marketplace_API_Contract_OpenAPI_v1.1 (1).yaml`
  - `DIU_Marketplace_API_Contract_OpenAPI_v1.1.yaml`
- **Authoritative Contract:** `DIU_Marketplace_API_Contract_OpenAPI_v1.2-draft.yaml` (`214,118` bytes; enforced by `npm run verify:openapi` across `107` HTTP ops).
- **Status:** **Preserved (`DEFERRED`).** Do not delete or archive these 3 historical files unless the Project Owner issues explicit deletion approval (`APPROVED: archive/remove v1.1 OpenAPI copies`).
