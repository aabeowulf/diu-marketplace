# DIU Marketplace — Institutional Staging Provisioning Specification

**Document Scope:** Transition from verified ephemeral CI Docker staging ([GitHub Actions Run `#48100319640`](https://github.com/aabeowulf/diu-marketplace/actions/runs/48100319640), `staging/live-acceptance @ 6f165e1`, superseding `#47997020189` and `#48017747567`) to a **persistent institutional staging environment** (`staging`) prior to any production cutover evaluation.  
**Governance & Security Boundaries:**
- Zero application code, UI design, Prisma schema, or security boundary weakening is permitted for provisioning convenience.
- Real credentials, private keys, or client secrets MUST **NEVER** be pasted into chat, committed to Git, or logged in CI output. Store secrets exclusively in GitHub Environment Secrets (`staging` / `production`) and your runtime Secret Manager.
- Mocked OIDC, local Mailpit SMTP, and SeaweedFS CI tests validate code paths only; they do **not** substitute for live institutional DIU OIDC or external relay acceptance testing.

---

## 1. DIU OIDC Institutional Provisioning Requirements

Verified against [src/lib/integrations/oidc.ts](./src/lib/integrations/oidc.ts), [src/app/api/v1/auth/oidc/login/route.ts](./src/app/api/v1/auth/oidc/login/route.ts), [src/app/api/v1/auth/oidc/callback/route.ts](./src/app/api/v1/auth/oidc/callback/route.ts), and [src/lib/auth/session.ts](./src/lib/auth/session.ts).

### 1.1 Provider Registration Contract

| Parameter | Exact Technical Requirement Verified in Code | Target Config / Action |
| :--- | :--- | :--- |
| **Client Type & Flow** | Confidential OIDC Client supporting Authorization Code flow with **PKCE `S256`** (`code_challenge_method=S256`) enforced. | DIU IT registers separate `staging` and `production` OIDC clients. |
| **OIDC Issuer URL** | Strict `https://` origin (no trailing slash) serving `/.well-known/openid-configuration` (`8s` HTTP timeout) with HTTPS `authorization_endpoint`, `token_endpoint`, and `jwks_uri`. `doc.issuer` must match `DIU_OIDC_ISSUER`. | Set `DIU_OIDC_ISSUER` (e.g., `https://<DIU_IDP_ORIGIN>`) |
| **Client ID & Secret** | Non-empty `client_id` and confidential `client_secret` (sent via `application/x-www-form-urlencoded` POST to `token_endpoint` with `10s` timeout). | Store in Secret Manager / GitHub `staging` Secrets as `DIU_OIDC_CLIENT_ID` & `DIU_OIDC_CLIENT_SECRET`. |
| **Authorized Callback URL** | Exact HTTPS URL matching `${APP_URL}/api/v1/auth/oidc/callback` (HTTP non-HTTPS callbacks fail `validateProductionEnvironment()` when `DIU_OIDC_ENABLED=true`). | Whitelist `https://<STAGING_DOMAIN>/api/v1/auth/oidc/callback` in IdP & set `DIU_OIDC_REDIRECT_URI`. |
| **Allowed Scopes** | `openid profile email` (sent explicitly in `buildOidcAuthorizationUrl()`). | Permit `openid`, `profile`, and `email` scopes on the registered client. |
| **ID Token Algorithms & Keys** | JWS signed using asymmetric `RS256`/`RS384`/`RS512`, `PS256`/`PS384`/`PS512`, or `ES256`/`ES384`/`ES512` (never `none` or symmetric `HS*`), published on `jwks_uri` with `use: "sig"` and matching `kid`. Code maintains a 5-min TTL JWKS cache with automatic single refresh on rotated/unknown `kid`. | Confirm DIU IdP publishes active & rotated signing keys cleanly via HTTPS `jwks_uri`. |
| **Required Claims** | Standard `iss`, `sub` (immutable <= 255 chars), `aud` (+ `azp === DIU_OIDC_CLIENT_ID` when present or multi-audience), exact `nonce`, numeric `exp` (<= 30s skew), `nbf`/`iat` (<= 60s future skew), `email`, `email_verified` (`boolean === true`), and `name`. | Verify DIU IdP claim mappings against a real sandbox/staging test login. |

### 1.2 Institutional Account Verification & Trust Rules
- **No Auto-Elevation on Email Domain (`authenticateViaOidcIdentity()`):** Even when `email` matches `@diu.edu.bd` or `@s.diu.edu.bd` (`isDiuInstitutionalEmail()`), signing in via OIDC for the first time creates a `SUBMITTED` `EligibilityCase` (`verificationRoute: "AUTHORIZED_INTEGRATION"`) and **never** auto-grants `ELIGIBLE` solely from email claims.
- **Anti-Pre-Hijacking Guard (`409 CONFLICT`):** Linking an OIDC `sub` to an existing local email record succeeds **only** if both `claims.email_verified === true` AND the local `AccountEmail.verificationStatus === 'VERIFIED'`.
- **Mandatory Admin MFA Isolation:** OIDC sessions initialize with `mfaVerified: false, stepUp: false`; privileged accounts (`ELIGIBILITY_REVIEWER`, `MODERATOR`, `CONFIGURATION_ADMIN`, `AUDITOR`) still cannot access `/api/v1/admin/*` without completing local TOTP MFA verification.
- **Replay Defense:** `consumeOidcTransactionOnce()` consumes `{state}:{nonce}` once via Redis `SET NX PX` before invoking `token_endpoint`. Multi-instance staging MUST run `RATE_LIMIT_BACKEND=redis` with live `REDIS_URL`.

---

## 2. External Infrastructure Provisioning Requirements

Verified against [src/lib/env.ts](./src/lib/env.ts), [src/lib/integrations/redis-rate-limit.ts](./src/lib/integrations/redis-rate-limit.ts), [src/lib/integrations/storage.ts](./src/lib/integrations/storage.ts), [src/lib/integrations/smtp.ts](./src/lib/integrations/smtp.ts), [src/lib/integrations/clamav.ts](./src/lib/integrations/clamav.ts), and [Dockerfile](./Dockerfile).

| Component | Required Provisioning Specification | Security, Network & Operational Rules |
| :--- | :--- | :--- |
| **Managed PostgreSQL 16 (TLS + PITR)** | PostgreSQL `16.x` with enforced TLS (`sslmode=require`), automated daily snapshots, and Point-in-Time Recovery (PITR). Dedicated staging database strictly separated from local/production DBs (`USE_PGLITE=false`). | - Create separate privileged **migration role** (used solely by one-shot `--target migrator` running `npx prisma migrate deploy` for `0001`–`0004`) and least-privilege DML-only runtime role for `runner` + `worker:outbox`.<br>- Pool ceiling verified in `db.ts`: `max: 15`.<br>- Take a verified pre-migration snapshot before every migration run.<br>- **Seed & Permissions Note (`F-08`):** Ensure `roles:read` permission (`CONFIGURATION_ADMIN`) is seeded cleanly; **never** seed `prisma/seed.ts` demo student/admin accounts or passwords into production. |
| **Production-Grade Redis 7+** | Persistent/HA Redis `7.x` dedicated to `staging` (`RATE_LIMIT_BACKEND=redis`). | - Client (`redis-rate-limit.ts`) natively supports `rediss://` TLS (`tls.connect`) and `AUTH [user] password` on `3s` socket timeout.<br>- Configure `maxmemory-policy noeviction` (or strict headroom alerting) so `diu:mfa:totp:*` (`120s`) replay locks and `diu:oidc:tx:*` (`<=15m`) single-use OIDC locks are **never** evicted.<br>- Keep off public internet (VPC private subnet + ACL/password). Redis outage fails TOTP & OIDC callback checks closed (`503`). |
| **Private S3 / Cloudflare R2 + IAM** | Two dedicated **private** buckets (`S3_BUCKET_QUARANTINE`, `S3_BUCKET_APPROVED`) behind an HTTPS **path-style** endpoint (`S3_ENDPOINT`). | - Block all public access (`BlockPublicAcls`, `IgnorePublicAcls`, `BlockPublicPolicy`, `RestrictPublicBuckets`).<br>- Confirm path-style addressing (`${S3_ENDPOINT}/${bucket}/${key}` per `storage.ts` SigV4 signer).<br>- Restrict IAM policy to `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject`, `s3:ListBucket` **only** on the two staging buckets (rejecting `diu_staging_minio` defaults).<br>- Attach lifecycle rule expiring orphaned `S3_BUCKET_QUARANTINE` objects after `1`–`7` days; encrypt objects at rest (SSE-S3/KMS). |
| **Authenticated SMTP Relay with TLS** | Institutional SMTP / Amazon SES relay (`EMAIL_ADAPTER_MODE=smtp`) with verified domain DNS (`SPF`, `DKIM`, `DMARC`) for `SMTP_FROM`. | - Port `465` with `SMTP_SECURE=true` (implicit TLS) OR port `587` with `SMTP_SECURE=false` (automatic mandatory `STARTTLS` upgrade enforced in `smtp.ts`).<br>- `smtp.ts` explicitly rejects `AUTH PLAIN` over unencrypted TCP (`!usingTls`).<br>- Schedule `npm run worker:outbox` every 15–60s (`scripts/worker-run.mjs` -> `dist-worker/workers/run-once.js`) and alert when `/api/v1/health` -> `deadLetterJobs > 0`. |
| **ClamAV Update & Scanning Ops** | Dedicated internal `clamav/clamav:1.5.5` container/service (TCP `3310`, private network only) with `MEDIA_SCANNER_MODE=clamav`. | - Allocate `>= 2 GB` RAM for `clamd` signature memory.<br>- Enable automated `freshclam` signature updates and monitor `clamdcheck.sh` health probe.<br>- Confirm container pipeline sanitizes PNG (`@jsquash/png` WASM), JPEG (`jpeg-js`), and WebP (`@jsquash/webp` WASM) (`CARD <= 1200px`, `THUMBNAIL <= 400px` resize + EXIF/XMP/`tEXt` strip, `10s` timeout, `10 MB` cap) and rejects EICAR/`clamd` outage fail-closed (`422` / `503`). |

---

## 3. GitHub Actions Environment-Secret & Variable Inventory

Configure a protected GitHub Environment named **`staging`** (`Settings -> Environments -> staging` with required reviewers). Supply **only** via GitHub Environment Secrets/Variables or cloud Secret Manager — **never print, echo, or commit real values**.

| Name | GitHub Type | Purpose | Required Format & Constraints | Validation Method |
| :--- | :--- | :--- | :--- | :--- |
| `APP_URL` | Variable | Canonical public origin (`__Host-` cookie binding, OIDC redirect origin) | `https://<STAGING_HOSTNAME>` (no trailing `/`, non-loopback HTTPS required) | `npm run verify:prod-env`; inspect `Set-Cookie` has `__Host-diu-session` + `Secure` |
| `NEXT_PUBLIC_APP_URL` | Variable | Client-facing canonical origin matching `APP_URL` | Must equal `APP_URL` (`https://<STAGING_HOSTNAME>`) | `npm run verify:prod-env` & browser CSP check |
| `DATABASE_URL` | **Secret** | PostgreSQL 16 TLS runtime/staging connection string | `postgresql://<USER>:<PASS>@<HOST>:5432/<STAGING_DB>?sslmode=require&schema=public` | `verifyDatabaseConnection()`, `prisma migrate deploy`, `validateProductionEnvironment()` |
| `SESSION_SECRET` | **Secret** | HMAC/AES key for sessions, TOTP secret encryption (`totp_enc:v1:`), sealed tokens | `>= 64` hex chars (`openssl rand -hex 32`), zero placeholder substrings (`dev-only`, `replace`, `staging-only`, `CHANGE_`) | `npm run verify:prod-env` (`valid: true`) |
| `CSRF_SECRET` | **Secret** | Double-submit / HMAC CSRF token signing key | Independent `>= 64` hex chars (`openssl rand -hex 32`) | `npm run verify:prod-env` + CSRF `403` negative check |
| `REDIS_URL` | **Secret** | Distributed rate limiter, TOTP step lock & OIDC tx lock URI | `rediss://:<PASS>@<HOST>:6379` (or private VPC `redis://...`) | `/api/v1/health` (`rateLimitBackend: "redis"`) + `staging-services.test.ts` |
| `DIU_OIDC_ENABLED` | Variable | Feature flag activating live OIDC routes | `"false"` until DIU IT completes sandbox test; `"true"` once provisioned | `GET /api/v1/auth/oidc/login` returns `503` when `false`, `302`/`200` when `true` |
| `DIU_OIDC_ISSUER` | Variable | DIU IdP base HTTPS issuer URL | `https://<DIU_SSO_HOST>` (`/.well-known/openid-configuration` reachable) | `fetchOidcDiscovery()` + `npm run verify:prod-env` |
| `DIU_OIDC_CLIENT_ID` | **Secret** / Variable | Registered confidential client ID for `staging` | Non-placeholder string assigned by DIU IT | Live sandbox authorize + token exchange verification |
| `DIU_OIDC_CLIENT_SECRET` | **Secret** | Confidential client secret for OIDC code exchange | High-entropy secret assigned by DIU IT (never logged) | `POST` to `token_endpoint` during live staging OIDC test |
| `DIU_OIDC_REDIRECT_URI` | Variable | Registered OIDC callback URI | `https://<STAGING_HOSTNAME>/api/v1/auth/oidc/callback` | IdP allowlist check + `npm run verify:prod-env` |
| `S3_ENDPOINT` | Variable | HTTPS path-style S3/R2 API endpoint | `https://<S3_OR_R2_HOST>` | `putPrivateObject()` / `getPrivateObject()` SigV4 test |
| `S3_REGION` | Variable | S3 signing region (`us-east-1` or R2 `auto`) | Valid region string matching `s3Endpoint` | `signedS3Request()` returns `200`/`404` (not `403 SignatureDoesNotMatch`) |
| `S3_BUCKET_QUARANTINE` | Variable | Private quarantine bucket name | Existing private bucket (`diu-staging-quarantine`) | IAM write/read/delete test + verify anonymous HTTP `GET` returns `403` |
| `S3_BUCKET_APPROVED` | Variable | Private approved derivative bucket name | Existing private bucket (`diu-staging-approved`) | Derivative publish check + verify anonymous HTTP `GET` returns `403` |
| `S3_ACCESS_KEY_ID` | **Secret** | Least-privilege IAM access key ID | Not `diu_staging_minio`, scoped strictly to quarantine + approved buckets | `npm run verify:prod-env` (`valid: true`) + S3 integration test |
| `S3_SECRET_ACCESS_KEY` | **Secret** | Least-privilege IAM secret access key | Not `diu_staging_minio_secret_key` or placeholder | `npm run verify:prod-env` + live S3 upload/delete test |
| `CLAMAV_HOST` / `CLAMAV_PORT` | Variable | Private `clamd` hostname and TCP port | Internal host + `3310` (`MEDIA_SCANNER_MODE=clamav`) | `clamdcheck.sh` + clean PNG vs EICAR scan check |
| `SMTP_HOST` / `SMTP_PORT` | Variable | Authenticated SMTP relay host and TLS port | `<RELAY_HOST>`, `"465"` (`SMTP_SECURE=true`) or `"587"` (`SMTP_SECURE=false` + `STARTTLS`) | `sendSmtpMail()` verification to authorized internal inbox |
| `SMTP_USER` / `SMTP_PASS` | **Secret** | SMTP relay `AUTH PLAIN` credentials | Real non-placeholder credentials (required over TLS only) | Outbox test email delivery + zero `deadLetterJobs` |
| `SMTP_FROM` / `SMTP_SECURE` | Variable | Verified sender address & implicit TLS flag | Valid SPF/DKIM/DMARC sender (e.g. `no-reply@diu.edu.bd`); `"true"` for port 465 | SPF/DKIM pass header inspection on delivered test email |
| `ALLOW_DEV_MFA_STUB` | Variable | Local QA stub switch (strictly forbidden outside local dev) | **Unset or `"false"`** in all persistent staging & production environments | `npm run verify:prod-env` fails (`exit 1`) if `"true"` |
| `TRUSTED_PROXY` / `TRUSTED_PROXY_HOPS` / `TRUSTED_PROXY_HEADER` / `TRUSTED_PROXY_CIDRS` | Variable | Trusted reverse-proxy IP extraction configuration (`F-01`) | `TRUSTED_PROXY=true` only behind controlled ingress; `TRUSTED_PROXY_HOPS` (`1..10`); `TRUSTED_PROXY_HEADER` (`x-forwarded-for`, `x-real-ip`, or `cf-connecting-ip`); optional `TRUSTED_PROXY_CIDRS` peer allowlist | `validateProductionEnvironment()` fails (`exit 1`) on invalid hops/header; right-to-left hop peeling prevents XFF spoofing |
| `OUTBOX_MAX_ATTEMPTS` / `OUTBOX_RETRY_BASE_MS` / `OUTBOX_RETRY_MAX_MS` / `OUTBOX_JITTER_RATIO` / `OUTBOX_STALE_LOCK_MS` | Variable | Exponential outbox retry backoff, jitter & stale lock recovery (`F-07`) | Defaults: `3`, `5000`, `300000`, `0.25`, `300000` | `worker.ts` respects `JobExecution.scheduledAt` & recovers stale `RUNNING` locks |
| `STAGING_SSH_HOST` / `STAGING_SSH_USER` / `STAGING_SSH_KEY` *(if CI pushes to VPS)* | **Secret** | Optional deploy-to-persistent-staging SSH credentials (if not using managed PaaS) | Dedicated non-root deploy key scoped to staging host only | Approved deployment workflow only |

> Runtime baseline env checks (`NODE_ENV=production`, `USE_PGLITE=false`, `RATE_LIMIT_BACKEND=redis`, `MEDIA_STORAGE_BACKEND=s3`, `MEDIA_SCANNER_MODE=clamav`, `EMAIL_ADAPTER_MODE=smtp`, `IMAGE_PROCESSOR_MODE=strip_metadata`) must also be verified with `NODE_ENV=production npm run verify:prod-env` returning `{"valid":true,"errors":[]}` before startup.

---

## 4. Persistent Institutional Staging Readiness (Beyond Ephemeral CI)

Ephemeral GitHub Actions `ubuntu-latest` containers validate code & protocol behavior per run, but do **not** provide persistent URLs, live DIU IT whitelisting, real TLS termination, or multi-day soak telemetry. Before promoting to persistent institutional staging:

1. **DNS & TLS Ingress:**
   - Allocate stable DNS record (e.g., `staging-marketplace.diu.edu.bd`) behind HTTPS reverse proxy/WAF terminating TLS 1.2+/1.3 and forwarding traffic to `--target runner` port `3000`.
   - Restrict ingress if staging is internal-only (VPN / university IP allowlist or edge Basic/Access protection) so search engines and uninvited public traffic do not index staging data.
   - Ensure trusted reverse-proxy configuration sets `TRUSTED_PROXY=true`, exact `TRUSTED_PROXY_HOPS` (`1..10`), `TRUSTED_PROXY_HEADER`, and optional `TRUSTED_PROXY_CIDRS`, and strip untrusted client forwarding headers at the edge proxy so clients cannot spoof rate-limit IPs ([rate-limit.ts](./src/lib/rate-limit.ts)).
2. **Process Topology & Health Checks:**
   - Run one-shot `--target migrator` (`npx prisma migrate deploy`) before rolling `--target runner` containers.
   - Keep `worker:outbox` (`node scripts/worker-run.mjs`) running continuously or on a `<= 60s` scheduler so password-reset, email-verification, and notification jobs drain continuously.
   - Monitor `GET /api/v1/health` (`database: "postgresql"`, `rateLimitBackend: "redis"`, `mediaStorageBackend: "s3"`, `emailAdapterMode: "smtp"`, `mediaScannerMode: "clamav"`, `deadLetterJobs: 0`) and `clamdcheck.sh`.
3. **Database Isolation & Backups:**
   - Confirm staging `DATABASE_URL` points **strictly** to the dedicated staging DB, with daily automated snapshots + PITR enabled, and perform one tested restore drill ([BACKUP_AND_RECOVERY.md](./BACKUP_AND_RECOVERY.md) / [ROLLBACK_RUNBOOK.md](./ROLLBACK_RUNBOOK.md)) prior to pilot launch.
4. **Centralized Logging, Alerting & Security Hygiene:**
   - Ship `runner`, `worker`, and `clamd` stdout/stderr JSON logs to centralized retention (`logger.ts` automatically redacts passwords, tokens, MFA secrets, and `rawStudentId`), alerting on `5xx` spikes, auth failure bursts, ClamAV `503`s, Redis `503` failures, and `deadLetterJobs > 0`.
   - Confirm `ALLOW_DEV_MFA_STUB` is **unset/`false`** and enroll real RFC 6238 TOTP secrets (`totp_enc:v1:`) for all staging admin test accounts via `/dashboard/profile`.

---

## 5. Empirically Verified Workspace & Access Blocker Status (`staging/live-acceptance @ 591091f`)

Before claiming persistent staging provisioning, workspace access checks on `2026-12-08` established the following **genuine external infrastructure blockers** (none fabricated, bypassed, or simulated):

| Check Performed | Empirical Result Observed | Implication / Owner Required |
| :--- | :--- | :--- |
| `gh api repos/aabeowulf/diu-marketplace/environments` | `{"total_count":0,"environments":[]}` | No GitHub `staging` or `production` deployment environments exist yet (**Repository Admin / DevOps**). |
| `gh secret list` / `gh variable list` | `HTTP 403: Resource not accessible by personal access token` | Current automation PAT cannot read or write GitHub Actions Environment secrets or variables (**Repository Admin**). |
| `gh api repos/aabeowulf/diu-marketplace/branches/main/protection` | `HTTP 403` under current PAT scope | `main` branch protection rules remain `UNVERIFIED` externally (**Repository Admin** — `EXT-04`). |
| Workspace cloud accounts, CLIs & SSH config | `list_plugin_accounts`: none; `NO_SSH_CONFIG`; no `aws`/`gcloud`/`az`/`vercel`/`doctl`/`flyctl` CLI configured; no live `.env.staging`/`.env.production` | No authorized persistent Linux host or managed cloud credentials exist in the local workspace (**Infrastructure / Cloud Ops** — `EXT-02`). |
| Local Windows container daemon | `failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine` | Persistent staging cannot be hosted from this Windows workstation; CI Run [`#48108821014`](https://github.com/aabeowulf/diu-marketplace/actions/runs/48108821014) (`G1/G2`, `G3`, `G4`) remains the verified containerized staging proof. |
| DIU Institutional Identity Provider | `DIU_OIDC_ENABLED=false` (awaiting `DIU_OIDC_ISSUER`, `DIU_OIDC_CLIENT_ID`, `DIU_OIDC_CLIENT_SECRET`) | Live DIU OIDC remains `NOT TESTED` until **DIU IT Services** issues staging IdP client credentials and test student accounts (`EXT-01`). |

---

## 6. Actionable Provisioning Request Package (Cloud Ops, DIU IT & Security Admin)

Operators provisioning the persistent staging host must apply the exact configurations below, then run the post-provisioning verification gate before inviting human UAT testers.

### 6.1 Least-Privilege Object Storage IAM Policy Template (`S3_BUCKET_QUARANTINE` + `S3_BUCKET_APPROVED`)

Scope application IAM permissions strictly to the quarantine and approved buckets (never `*` resources, never public bucket policies):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "QuarantineBucketRWDeleteAfterScan",
      "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject", "s3:HeadObject"],
      "Resource": ["arn:aws:s3:::REPLACE_S3_BUCKET_QUARANTINE/*"]
    },
    {
      "Sid": "ApprovedBucketWriteRead",
      "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject", "s3:HeadObject"],
      "Resource": ["arn:aws:s3:::REPLACE_S3_BUCKET_APPROVED/*"]
    },
    {
      "Sid": "BucketMetadataCheck",
      "Effect": "Allow",
      "Action": ["s3:ListBucket"],
      "Resource": [
        "arn:aws:s3:::REPLACE_S3_BUCKET_QUARANTINE",
        "arn:aws:s3:::REPLACE_S3_BUCKET_APPROVED"
      ]
    }
  ]
}
```

### 6.2 Edge Reverse Proxy & `TRUSTED_PROXY` Ingress Alignment (`F-01`)

Terminate HTTPS TLS 1.2+/1.3 at the edge proxy (`nginx` / Caddy / ALB), overwrite untrusted forwarding headers from the client, and match `TRUSTED_PROXY=true`, `TRUSTED_PROXY_HOPS`, `TRUSTED_PROXY_HEADER`, and `TRUSTED_PROXY_CIDRS` in the staging runtime env:

```nginx
server {
  listen 443 ssl http2;
  server_name staging-marketplace.diu.edu.bd;

  client_max_body_size 15m;

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $remote_addr;
  }
}
```

> Match a single edge proxy setting with `TRUSTED_PROXY=true`, `TRUSTED_PROXY_HOPS=1`, `TRUSTED_PROXY_HEADER=x-real-ip` (or `x-forwarded-for`), and `TRUSTED_PROXY_CIDRS=127.0.0.1/32` (or your ingress subnet CIDR).

### 6.3 Continuous Background Outbox Worker (`worker:outbox`)

Run `npm run worker:outbox` (`node scripts/worker-run.mjs`) via a `systemd` timer/service alongside `--target runner` so verification emails, password resets, and notifications drain continuously with exponential retry (`OUTBOX_MAX_ATTEMPTS`, `OUTBOX_RETRY_BASE_MS`, `OUTBOX_RETRY_MAX_MS`, `OUTBOX_JITTER_RATIO`, `OUTBOX_STALE_LOCK_MS`):

```ini
# /etc/systemd/system/diu-marketplace-outbox.service
[Unit]
Description=DIU Marketplace Outbox Worker
After=network-online.target

[Service]
Type=oneshot
User=nextjs
WorkingDirectory=/srv/diu-marketplace
EnvironmentFile=/etc/diu-marketplace/staging.env
ExecStart=/usr/bin/node scripts/worker-run.mjs

# /etc/systemd/system/diu-marketplace-outbox.timer
[Unit]
Description=Run DIU Marketplace Outbox Worker every 30 seconds

[Timer]
OnBootSec=15s
OnUnitActiveSec=30s
AccuracySec=5s

[Install]
WantedBy=timers.target
```

### 6.4 Real Admin TOTP Enrollment & Security Gate (`EXT-03`)

1. Set `ALLOW_DEV_MFA_STUB=false` (or omit) in staging and production env files (`scripts/verify-prod-env.ts` blocks `ALLOW_DEV_MFA_STUB=true` with exit code `1`).
2. Each human admin signs in with dedicated non-demo credentials, visits `/dashboard/profile`, generates a TOTP secret (`/api/v1/me/mfa/totp/enroll` -> stored as encrypted `totp_enc:v1:` via AES-256-GCM), confirms an RFC 6238 code (`/api/v1/me/mfa/totp/confirm`), and records their 8 single-use recovery codes offline.
3. Verify Redis-backed TOTP replay rejection (`SET NX PX`, fail-closed `503` if Redis is down), `roles:read` RBAC separation (`/api/v1/admin/roles`), and removal/deactivation of synthetic demo accounts prior to production launch.

### 6.5 Post-Provisioning Live Verification Gate (Execute Before Opening Human UAT)

```bash
# 1. Fail-closed runtime topology & secret validation (must print {"valid":true,"errors":[]} and exit 0)
NODE_ENV=production npm run verify:prod-env

# 2. Database migration safety + idempotency against dedicated staging DB
npx prisma migrate deploy
npx prisma migrate deploy   # Pass 2 must report: No pending migrations to apply.

# 3. Live 5-service adapter & PostgreSQL 16 integration verification against staging endpoints
STAGING_SERVICES_LIVE=true RUN_PG_INTEGRATION_TESTS=true npm run test:pg
STAGING_SERVICES_LIVE=true npx tsx --test tests/integration/staging-services.test.ts

# 4. Endpoint health & anonymous private-bucket rejection checks
curl -fsS https://staging-marketplace.diu.edu.bd/api/v1/health
# Confirm: database="postgresql", rateLimitBackend="redis", mediaStorageBackend="s3",
#          mediaScannerMode="clamav", emailAdapterMode="smtp", deadLetterJobs=0

# 5. Live Postgres backup & restore drill to scratch DB (never overwrite live staging data)
pg_dump --format=custom --no-owner "$DATABASE_URL" > /tmp/staging-backup.dump
pg_restore --list /tmp/staging-backup.dump | head -n 20
```

