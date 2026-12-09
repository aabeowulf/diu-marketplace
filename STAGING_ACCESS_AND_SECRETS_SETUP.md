# DIU Marketplace — Staging Access, Environment & Secrets Setup Guide

**Target Scope:** GitHub `staging` / `production` Environments & External Secret Manager (`staging/live-acceptance @ d942ea2`)  
**Security Invariant:** Zero actual secret values exist in this file. Never store credentials in `.env*` committed to Git or print secrets in CI logs. All variables below are cross-checked against [src/lib/env.ts](./src/lib/env.ts), [scripts/verify-prod-env.ts](./scripts/verify-prod-env.ts), [src/domain/outbox/worker.ts](./src/domain/outbox/worker.ts), and [Dockerfile](./Dockerfile).

---

## 1. GitHub Environment Variables (`staging` — Non-Secret Config)

Configure these non-secret configuration values in `Settings -> Environments -> staging -> Environment variables`:

| Variable Name | Classification | Purpose | Required Format & `validateProductionEnvironment()` Rule | Owning Stakeholder | Verification Command |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `NODE_ENV` | Non-Secret Variable | Activates strict production runtime checks | Exact string `"production"` (`verify-prod-env` rejects anything else) | Cloud Ops (`EXT-02`) | `NODE_ENV=production npm run verify:prod-env` |
| `PORT` | Non-Secret Variable | Listening port inside `--target runner` | Integer string `"3000"` matching `Dockerfile` `EXPOSE 3000` | Cloud Ops (`EXT-02`) | `curl -fsS http://127.0.0.1:3000/api/v1/health` |
| `APP_URL` | Non-Secret Variable | Canonical HTTPS origin (`__Host-` cookie binding, OIDC origin) | `https://<STAGING_HOSTNAME>` (HTTPS required, no trailing `/`, not `example.invalid`) | Cloud Ops (`EXT-02`) | `npm run verify:prod-env` + inspect `Set-Cookie` |
| `NEXT_PUBLIC_APP_URL` | Non-Secret Variable | Client-facing canonical origin matching `APP_URL` | `https://<STAGING_HOSTNAME>` | Cloud Ops (`EXT-02`) | `npm run verify:prod-env` + CSP check |
| `USE_PGLITE` | Non-Secret Variable | Disables local embedded PGlite database | Must equal `"false"` | Cloud Ops (`EXT-02`) | `/api/v1/health` (`"database":"postgresql"`) |
| `AUTH_ADAPTER_MODE` | Non-Secret Variable | Selects active auth mode descriptor | `"oidc_institutional"` once OIDC cutover approved (or `"isolated_local_dev"` pre-OIDC) | DIU IT / SecAdmin (`EXT-01`/`EXT-03`) | `/api/v1/health` (`authAdapterMode`) |
| `DIU_OIDC_ENABLED` | Non-Secret Variable | Enables live DIU OIDC routes | `"false"` until DIU IT credentials arrive; `"true"` for live `UAT-04` | DIU IT (`EXT-01`) | `GET /api/v1/auth/oidc/login` (`503` vs `302`) |
| `DIU_OIDC_ISSUER` | Non-Secret Variable | HTTPS OIDC issuer base URL | `https://<DIU_IDP_HOST>` (no trailing `/`, not `example.invalid`) | DIU IT (`EXT-01`) | `curl -fsS "$DIU_OIDC_ISSUER/.well-known/openid-configuration"` |
| `DIU_OIDC_REDIRECT_URI` | Non-Secret Variable | Exact OIDC callback URL | `https://<STAGING_HOSTNAME>/api/v1/auth/oidc/callback` (HTTPS required) | DIU IT (`EXT-01`) | `npm run verify:prod-env` + IdP allowlist check |
| `MEDIA_STORAGE_BACKEND` | Non-Secret Variable | Selects S3/R2 private media storage | Must equal `"s3"` | Cloud Ops (`EXT-02`) | `/api/v1/health` (`"mediaStorageBackend":"s3"`) |
| `S3_ENDPOINT` | Non-Secret Variable | HTTPS path-style S3/R2 API endpoint | `https://<S3_OR_R2_HOST>` (non-empty HTTPS URL) | Cloud Ops (`EXT-02`) | `STAGING_SERVICES_LIVE=true npx tsx --test tests/integration/staging-services.test.ts` |
| `S3_REGION` | Non-Secret Variable | SigV4 signing region | `"us-east-1"`, `"auto"`, or cloud region matching bucket | Cloud Ops (`EXT-02`) | SigV4 S3 test (`200`/`404`, not `403 SignatureDoesNotMatch`) |
| `S3_BUCKET_QUARANTINE` | Non-Secret Variable | Private unapproved upload bucket name | Dedicated private bucket (`diu-staging-quarantine`) | Cloud Ops (`EXT-02`) | Anonymous HTTPS `GET` returns `403` |
| `S3_BUCKET_APPROVED` | Non-Secret Variable | Private sanitized image derivative bucket name | Dedicated private bucket (`diu-staging-approved`) | Cloud Ops (`EXT-02`) | Anonymous HTTPS `GET` returns `403` |
| `MEDIA_SCANNER_MODE` | Non-Secret Variable | Enforces ClamAV scanning | Must equal `"clamav"` | Cloud Ops (`EXT-02`) | `/api/v1/health` (`"mediaScannerMode":"clamav"`) |
| `IMAGE_PROCESSOR_MODE` | Non-Secret Variable | Enforces WASM/JS re-encoding & EXIF strip | `"strip_metadata"` | Cloud Ops (`EXT-02`) | `/api/v1/health` (`"imageProcessorMode":"strip_metadata"`) |
| `MEDIA_MAX_UPLOAD_BYTES` | Non-Secret Variable | Streaming upload hard limit (`F-03`) | Positive integer (template: `"5242880"`, default `5 MiB`; or `<= 10485760`) | Cloud Ops / SecAdmin | Chunked upload above cap returns `413` |
| `MEDIA_STORAGE_ROOT` | Non-Secret Variable | Local fallback scratch path (fixed in `Dockerfile`) | `"/var/app/private-media-quarantine"` | Cloud Ops (`EXT-02`) | `test -d /var/app/private-media-quarantine` in container |
| `CLAMAV_HOST` | Non-Secret Variable | Private `clamd` service hostname | Internal hostname/IP (`!= example.invalid`) | Cloud Ops (`EXT-02`) | `clamdcheck.sh` / EICAR upload returns `422` |
| `CLAMAV_PORT` | Non-Secret Variable | `clamd` TCP port | Integer `"3310"` | Cloud Ops (`EXT-02`) | TCP check to `$CLAMAV_HOST:$CLAMAV_PORT` |
| `EMAIL_ADAPTER_MODE` | Non-Secret Variable | Activates SMTP mail delivery | Must equal `"smtp"` | Cloud Ops (`EXT-02`) | `/api/v1/health` (`"emailAdapterMode":"smtp"`) |
| `SMTP_HOST` | Non-Secret Variable | Authenticated SMTP relay host | Valid internal/provider relay hostname (`!= example.invalid`) | Cloud Ops (`EXT-02`) | Outbox test verification email delivery |
| `SMTP_PORT` | Non-Secret Variable | SMTP TLS port | `"465"` (`SMTP_SECURE=true`) or `"587"` (`SMTP_SECURE=false` + `STARTTLS`) | Cloud Ops (`EXT-02`) | Outbox SMTP handshake log (zero plaintext `AUTH`) |
| `SMTP_FROM` | Non-Secret Variable | Envelope/header sender address | Authorized institutional sender matching SPF/DKIM/DMARC | Cloud Ops (`EXT-02`) | Delivered email header `SPF`/`DKIM=pass` check |
| `SMTP_SECURE` | Non-Secret Variable | Implicit TLS flag | `"true"` on port `465`, `"false"` on port `587` (`STARTTLS`) | Cloud Ops (`EXT-02`) | `npm run verify:prod-env` & live SMTP relay test |
| `RATE_LIMIT_BACKEND` | Non-Secret Variable | Enables distributed Redis limiter & locks | Must equal `"redis"` | Cloud Ops (`EXT-02`) | `/api/v1/health` (`"rateLimitBackend":"redis"`) |
| `RATE_LIMIT_PUBLIC_RPM` | Non-Secret Variable | Public route request quota/min/IP | Positive integer (template: `"90"` prod / `"120"` staging) | SecAdmin / Cloud Ops | Burst test triggers `429` |
| `RATE_LIMIT_AUTH_RPM` | Non-Secret Variable | Auth/password-reset/sensitive RPM | Positive integer (template: `"10"` prod / `"15"` staging) | SecAdmin / Cloud Ops | Auth flood triggers `429` |
| `TRUSTED_PROXY` | Non-Secret Variable | Enables reverse-proxy IP extraction (`F-01`) | `"true"` behind controlled ingress, else `"false"` | Cloud Ops (`EXT-02`) | `npm run verify:prod-env` (`valid: true`) |
| `TRUSTED_PROXY_HOPS` | Non-Secret Variable | Right-to-left trusted hop peel count | Required integer `1..10` whenever `TRUSTED_PROXY=true` | Cloud Ops (`EXT-02`) | `npm run verify:prod-env` rejects invalid/out-of-range hops |
| `TRUSTED_PROXY_HEADER` | Non-Secret Variable | Forwarding header inspected (`F-01`) | One of `"x-forwarded-for"`, `"x-real-ip"`, `"cf-connecting-ip"` | Cloud Ops (`EXT-02`) | Spoofed XFF test hits `429` consistently |
| `TRUSTED_PROXY_CIDRS` | Non-Secret Variable | Optional peer CIDR allowlist for forwarding headers | Comma-separated CIDRs (e.g. `127.0.0.1/32,10.0.0.0/8`) | Cloud Ops (`EXT-02`) | Direct peer mismatch ignores forwarded header |
| `ALLOW_DEV_MFA_STUB` | Non-Secret Variable | Local dev MFA bypass switch (forbidden) | **Unset or `"false"`** (`"true"` causes `exit 1`) | Security Admin (`EXT-03`) | Confirm `verify:prod-env` fails (`exit 1`) if `"true"` |
| `SESSION_TTL_HOURS` | Non-Secret Variable | Session idle/lifetime ceiling | Positive integer (`"72"` template / `"168"` default) | Security Admin (`EXT-03`) | Session row expiry inspection |
| `ADMIN_MFA_STEPUP_MINUTES` | Non-Secret Variable | Fresh MFA step-up window | Positive integer (`"15"`) | Security Admin (`EXT-03`) | Step-up required after expiry on admin MFA reset |

---

## 2. GitHub Environment Secrets (`staging` — Protected Credentials)

Configure strictly inside `Settings -> Environments -> staging -> Environment secrets` (masked automatically by GitHub Actions; never log or echo):

| Secret Name | Classification | Purpose | Required Format & Validation Rule | Owning Stakeholder | Verification Command |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `DATABASE_URL` | **Secret** | Runtime DML-only PostgreSQL 16 TLS URI for `runner` & `worker` | `postgresql://<RUNTIME_ROLE>:<PASS>@<HOST>:5432/<STAGING_DB>?sslmode=require&schema=public` (`sslmode=require` recommended; no `CHANGE_` placeholder) | Cloud Ops (`EXT-02`) | `NODE_ENV=production npm run verify:prod-env` + `/api/v1/health` |
| `SESSION_SECRET` | **Secret** | Session signing & AES-256-GCM TOTP encryption (`totp_enc:v1:`) | `>= 64` random hex chars (`openssl rand -hex 32`); zero markers (`dev-only`, `replace`, `staging-only`, `playwright`, `CHANGE_`) | Security Admin (`EXT-03`) | `npm run verify:prod-env` (`errors: []`) |
| `CSRF_SECRET` | **Secret** | Independent CSRF HMAC signing secret | Independent `>= 64` random hex chars (`openssl rand -hex 32`); zero weak markers | Security Admin (`EXT-03`) | `npm run verify:prod-env` + CSRF `403` check |
| `REDIS_URL` | **Secret** | Authenticated TLS Redis 7+ URI | `rediss://:<PASS>@<HOST>:6379` (or VPC `redis://:<PASS>@<HOST>:6379`) | Cloud Ops (`EXT-02`) | `/api/v1/health` + Redis TOTP/OIDC replay check |
| `DIU_OIDC_CLIENT_ID` | **Secret** *(or Env Var)* | Registered DIU OIDC client identifier | Non-empty, non-placeholder string required when `DIU_OIDC_ENABLED=true` | DIU IT (`EXT-01`) | `npm run verify:prod-env` (with OIDC enabled) + live login |
| `DIU_OIDC_CLIENT_SECRET` | **Secret** | Confidential OIDC client secret for token exchange | High-entropy secret without weak markers (`DIU_OIDC_ENABLED=true`) | DIU IT (`EXT-01`) | Live OIDC callback `POST` to `token_endpoint` |
| `S3_ACCESS_KEY_ID` | **Secret** | Least-privilege IAM access key for quarantine/approved buckets | Non-empty IAM key (`!= diu_staging_minio`) | Cloud Ops (`EXT-02`) | `npm run verify:prod-env` + live S3 upload/delete test |
| `S3_SECRET_ACCESS_KEY` | **Secret** | Least-privilege IAM secret key | Non-empty secret (`!= diu_staging_minio_secret_key` & zero weak markers) | Cloud Ops (`EXT-02`) | `npm run verify:prod-env` + live S3 signature check |
| `SMTP_USER` | **Secret** | SMTP relay username | Valid non-placeholder relay username | Cloud Ops (`EXT-02`) | `npm run verify:prod-env` + test inbox email |
| `SMTP_PASS` | **Secret** | SMTP relay password / API key | Valid non-placeholder credential (used only over TLS/STARTTLS) | Cloud Ops (`EXT-02`) | Live worker email delivery + zero `deadLetterJobs` |

---

## 3. External Secret-Manager & Host/Policy Values

Managed directly in the host/cloud Secret Manager or one-shot CI deploy secrets — kept **outside** the web application container environment unless explicitly needed:

| Name | Classification | Storage Tier | Purpose | Format & Rule | Owner | Verification |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `MIGRATOR_DATABASE_URL` | **Secret** | One-shot CI deploy secret / Secret Manager | Privileged schema-owner DB role used **only** by `--target migrator` (`npx prisma migrate deploy`), never exposed to `runner` | `postgresql://<MIGRATOR_ROLE>:<PASS>@<HOST>:5432/<STAGING_DB>?sslmode=require` | Cloud Ops (`EXT-02`) | Pass 1 + Pass 2 `prisma migrate deploy` |
| `RESTORE_DATABASE_URL` | **Secret** | SRE Secrets / Vault | Isolated scratch DB URI for `EXT-07` restore drills | Clean isolated PostgreSQL 16 DB URI (never staging/prod live) | SRE (`EXT-07`) | `pg_restore` drill verification |
| `STAGING_SSH_HOST` / `USER` / `KEY` *(if VPS)* | **Secret** / Config | GitHub `staging` Secrets *(if deploy via SSH)* | Authorized staging deploy transport | Dedicated non-root deploy key scoped to staging host only | Cloud Ops (`EXT-04`/`EXT-02`) | Approved staging workflow run |
| `OUTBOX_MAX_ATTEMPTS` | Non-Secret | Host / Worker Env | Max transient retry attempts before `DEAD_LETTERED` | Integer bounded `1..20` (default `3` per `worker.ts`) | SRE (`EXT-07`) | Worker retry unit/staging log |
| `OUTBOX_RETRY_BASE_MS` | Non-Secret | Host / Worker Env | Initial exponential backoff base delay | Bounded integer ms (default `5000`) | SRE (`EXT-07`) | Worker `scheduledAt` diff check |
| `OUTBOX_RETRY_MAX_MS` | Non-Secret | Host / Worker Env | Maximum backoff cap | Bounded integer `>= OUTBOX_RETRY_BASE_MS` (default `300000`) | SRE (`EXT-07`) | Worker backoff ceiling test |
| `OUTBOX_JITTER_RATIO` | Non-Secret | Host / Worker Env | Random backoff jitter proportion | Bounded float (default `0.25`) | SRE (`EXT-07`) | Worker jitter variance check |
| `OUTBOX_STALE_LOCK_MS` | Non-Secret | Host / Worker Env | Stale `RUNNING` job reclaim window | Integer ms `>= 1000` (default `300000`) | SRE (`EXT-07`) | Worker crash-recovery check |
| `ANALYTICS_RAW_TTL_DAYS` | Governance Config | Host / App Env | Retention days for hashed contact/discovery raw telemetry | Positive integer (**pending Legal resolution**: `env.ts` `30` vs `.env.production.example` `14`) | Legal (`EXT-06`) | Legal sign-off + config readout |
| `ANALYTICS_TIMEZONE` | Non-Secret | Host / App Env | Daily aggregation timezone | IANA string `"Asia/Dhaka"` | Product / Ops | Worker aggregation timestamps |
| `SHOP_DELETION_RECOVERY_DAYS` | Governance Config | Host / App Env | Soft-delete recovery period | Positive integer (`"30"` default, pending `EXT-06`) | Legal (`EXT-06`) | Deletion recovery policy audit |
| `GRADUATION_GRACE_DAYS` | Governance Config | Host / App Env | Post-graduation shop pause delay | Positive integer (`"60"` default, pending `EXT-06`) | Legal (`EXT-06`) | Graduation transition check |
| `OWNERSHIP_TRANSFER_EXPIRY_HOURS` | Governance Config | Host / App Env | Server-derived ownership transfer TTL (`GAP-02`) | Positive integer (`"72"` default, pending `EXT-06`) | Legal (`EXT-06`) | Transfer payload expiry audit |
| `INVITATION_EXPIRY_HOURS` | Governance Config | Host / App Env | Server-derived shop invite TTL (`GAP-06`) | Positive integer (`"168"` default, pending `EXT-06`) | Legal (`EXT-06`) | Invite route `expiresAt` audit |
| `SHOP_TEAM_MAX_MEMBERS` | Governance Config | Host / App Env | Active team + invite ceiling | Positive integer (`"10"` default, pending `EXT-06`) | Legal (`EXT-06`) | Invite limit rejection test |

---

## 4. Repository Administrator Setup Guide (`EXT-04`)

Automated workspace CLI queries on `2026-12-08` returned `{"total_count":0,"environments":[]}` for `/environments` and `HTTP 403` for Secrets, Variables, and `branches/main/protection`. A **Repository Administrator** must execute this setup directly in GitHub UI or using an admin-scoped token:

### Option A — GitHub Web UI (Recommended)
1. Navigate to `https://github.com/aabeowulf/diu-marketplace/settings/environments`.
2. Click **New environment** -> create **`staging`**:
   - Set **Deployment branches and tags** -> **Selected branches** -> allow only `staging/live-acceptance`.
   - Optionally add **Required reviewers** for staging deploys.
   - Add all **Variables** (Section 1) and **Secrets** (Section 2) above.
3. Click **New environment** -> create **`production`**:
   - Set **Deployment branches and tags** -> **Selected branches** -> allow only `main`.
   - Enable **Required reviewers** (Security Admin + Project Owner + Cloud Ops) and keep **Prevent self-review** enabled.
   - Leave secrets unpopulated or populated strictly with isolated production values **only** when Phase 9 passes.
4. Navigate to `https://github.com/aabeowulf/diu-marketplace/settings/branches` -> verify/enforce `main` rule:
   - Require a pull request before merging (`>= 1` approval).
   - Require status checks to pass: `G1/G2 — ...`, `G3 — ...`, `G4 — ...`.
   - Do **not** allow force pushes; do **not** allow deletions.

### Option B — Scoped `gh` CLI Template (Run by Repository Admin Only)
```bash
# Requires repo-admin authenticated gh session (never use weak/public PATs or commit values)
gh api -X PUT repos/aabeowulf/diu-marketplace/environments/staging
gh api -X PUT repos/aabeowulf/diu-marketplace/environments/production

# Populate staging variables & secrets interactively (prompts securely without shell history)
gh variable set APP_URL --env staging --body "https://<STAGING_HOSTNAME>"
gh secret set SESSION_SECRET --env staging   # paste 64-hex random string when prompted
gh secret set CSRF_SECRET --env staging      # paste independent 64-hex random string when prompted

# Verify main branch protection status
gh api repos/aabeowulf/diu-marketplace/branches/main/protection
```
