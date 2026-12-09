# DIU Marketplace — Persistent Institutional Staging Execution Runbook

**Covers:** Mission Phase D (Persistent Staging Verification), Phase E (Institutional OIDC Verification), & `EXT-07` Operational Acceptance Drills  
**Prerequisite Gates:** `EXT-02` infrastructure provisioned and `STAGING_ACCESS_AND_SECRETS_SETUP.md` variables/secrets populated in staging host Secret Manager / runtime environment.  
**Non-Destructive Rule:** Never run `prisma migrate reset`, never drop/truncate staging or production databases, never connect to production databases from staging hosts, and never mark any step `PASSED` without captured command output.

---

## 1. Pre-Execution Target Identity & Safety Verification (Phase D Steps 1–3)

Run these identity checks **before** touching the database or starting services:

```bash
# 1. Confirm host identity, DNS resolution, and non-root service account
hostname
dig +short "<STAGING_HOSTNAME>"
id nextjs || true

# 2. Verify dedicated staging PostgreSQL target identity & TLS encryption (NEVER production!)
psql "$MIGRATOR_DATABASE_URL" -c "SELECT current_database() AS db, current_user AS role, inet_server_addr() AS host, ssl_is_used() AS tls_active, version();"
# Confirm: db contains 'staging', tls_active = true, PostgreSQL 16.x

# 3. Verify Redis TLS/AUTH & maxmemory eviction policy
redis-cli -u "$REDIS_URL" PING                  # Expect: PONG
redis-cli -u "$REDIS_URL" CONFIG GET maxmemory-policy   # Expect: noeviction

# 4. Verify runtime configuration invariants (must exit 0; never set ALLOW_DEV_MFA_STUB=true)
NODE_ENV=production npm run verify:prod-env
# Expected output: {"valid":true,"errors":[],...}
```

---

## 2. Database Backup, Migration & Process Boot (Phase D Steps 4–7)

1. **Capture Pre-Migration Logical Backup ([BACKUP_AND_RECOVERY.md](./BACKUP_AND_RECOVERY.md)):**
   ```bash
   pg_dump --format=custom --no-owner --dbname="$MIGRATOR_DATABASE_URL" --file="/var/backups/diu-staging/pre_migrate_$(date -u +%Y%m%dT%H%M%SZ).dump"
   ls -lh /var/backups/diu-staging/
   ```
2. **Execute One-Shot `--target migrator` (Two-Pass Idempotency Check):**
   ```bash
   USE_PGLITE=false DATABASE_URL="$MIGRATOR_DATABASE_URL" npx prisma migrate deploy
   USE_PGLITE=false DATABASE_URL="$MIGRATOR_DATABASE_URL" npx prisma migrate deploy
   # Pass 2 MUST print: "No pending migrations to apply."
   ```
3. **Seed Dedicated Staging Reference Data (ONLY on Staging — Never Production):**
   ```bash
   # Seeds roles (incl. roles:read), categories, and UAT test baseline strictly on dedicated staging
   USE_PGLITE=false DATABASE_URL="$MIGRATOR_DATABASE_URL" npm run db:seed
   ```
   *(Before moving to production or post-UAT cleanup if requested by Security Admin `EXT-03`, revoke/remove synthetic demo users.)*
4. **Boot Application (`--target runner`) & Continuous Background Worker (`worker:outbox`):**
   - Start `--target runner` on internal port `3000` behind TLS HTTPS reverse proxy (`TRUSTED_PROXY=true`, `TRUSTED_PROXY_HOPS`, `TRUSTED_PROXY_HEADER`, `TRUSTED_PROXY_CIDRS` configured per [INSTITUTIONAL_STAGING_PROVISIONING.md](./INSTITUTIONAL_STAGING_PROVISIONING.md#62-edge-reverse-proxy--trusted_proxy-ingress-alignment-f-01)).
   - Enable `diu-marketplace-outbox.timer` / daemon running `npm run worker:outbox` (`node scripts/worker-run.mjs`).

---

## 3. Live External Integration & Security Verification (Phase D Steps 8–13)

Execute all checks below against the persistent staging deployment:

```bash
# 1. Health & Runtime Topology Probe (no-store JSON)
curl -fsS "https://<STAGING_HOSTNAME>/api/v1/health" | jq .
# Confirm: database="postgresql", rateLimitBackend="redis", mediaStorageBackend="s3",
#          mediaScannerMode="clamav", imageProcessorMode="strip_metadata",
#          emailAdapterMode="smtp", deadLetterJobs=0

# 2. Live PostgreSQL 16 + Redis + S3 + ClamAV + SMTP automated integration suites
STAGING_SERVICES_LIVE=true RUN_PG_INTEGRATION_TESTS=true npm run test:pg
STAGING_SERVICES_LIVE=true npx tsx --test tests/integration/staging-services.test.ts

# 3. Anonymous private bucket rejection check (must return HTTP 403)
curl -s -o /dev/null -w "%{http_code}\n" "${S3_ENDPOINT}/${S3_BUCKET_QUARANTINE}/"
curl -s -o /dev/null -w "%{http_code}\n" "${S3_ENDPOINT}/${S3_BUCKET_APPROVED}/"

# 4. Security headers, strict cookie flags & unauthenticated admin isolation
curl -sI "https://<STAGING_HOSTNAME>/" | findstr /I "content-security-policy x-frame-options x-content-type-options strict-transport-security"
curl -s -o /dev/null -w "%{http_code}\n" "https://<STAGING_HOSTNAME>/api/v1/admin/eligibility/cases"  # Expect: 401
```

Confirm interactively or via API:
- Public `/` -> `/discover` -> `/shops` -> `/products/[productId]` renders & tracks `contact-clicks` (`202`) with zero carts/checkout.
- Oversized chunked image upload (`> MEDIA_MAX_UPLOAD_BYTES`) rejects with `413`.
- Malicious EICAR test upload rejects fail-closed with `422`; clean PNG/JPEG/WebP strips EXIF/XMP and serves `CARD` (`<=1200px`) / `THUMBNAIL` (`<=400px`) with `ETag` and `Cache-Control: public, max-age=60, must-revalidate`.
- Real staging email triggers `outbox_event` -> `worker:outbox` -> authenticated TLS SMTP relay -> verify delivered message headers show `SPF=pass`, `DKIM=pass`, `DMARC=pass`.

---

## 4. Operational & Observability Drills (`EXT-07`)

Execute and record empirical outcomes in the Execution Ledger (Section 6) — **never fabricate results**:

1. **PostgreSQL Backup & PITR Restore Drill:**
   - Capture row counts (`account`, `shop`, `product`, `eligibility_case`, `media_asset`, `audit_event`, `outbox_event`) on staging.
   - Restore latest automated snapshot / `pg_dump` to isolated `$RESTORE_DATABASE_URL` (`pg_restore --clean --if-exists --no-owner --dbname="$RESTORE_DATABASE_URL" ...`).
   - Verify matching table counts and healthy `/api/v1/health` against scratch DB; record measured **RTO** and **RPO**.
2. **Stateless Container Rollback Drill:**
   - Switch ingress / runner container to previous verified RC digest -> verify `GET /api/v1/health` returns `200` cleanly -> switch forward cleanly.
3. **`worker:outbox` Restart & Transient Failure Backoff:**
   - Temporarily misconfigure/interrupt worker or SMTP during controlled test -> verify job enters `RETRY_WAIT` with advancing `JobExecution.scheduledAt`, stale lock recovers after `OUTBOX_STALE_LOCK_MS`, and restoring SMTP drains cleanly without `deadLetterJobs` stuck.
4. **Fail-Closed Dependency & Monitoring Alert Checks:**
   - Briefly stop/block staging Redis -> verify MFA login & OIDC callback return **`503`** (zero silent bypass) and Redis alert fires.
   - Briefly stop `clamav` -> verify upload completion returns **`503 MEDIA_SCANNER_UNAVAILABLE`** and ClamAV alert fires; verify `freshclam` DB timestamp is `< 24h` old.
   - Inspect centralized log sink for auth/admin operations -> confirm passwords, tokens, `mfaTotpSecretRef`, and `rawStudentId` appear strictly `[REDACTED]`.

---

## 5. Phase E — Institutional OIDC Authentication Verification (`EXT-01`)

Execute **only** after DIU IT supplies staging OIDC credentials (`DIU_OIDC_ISSUER`, `DIU_OIDC_CLIENT_ID`, `DIU_OIDC_CLIENT_SECRET`, callback allowlist, and test student accounts):

1. Enable `DIU_OIDC_ENABLED=true` on staging and re-run `NODE_ENV=production npm run verify:prod-env` (`valid: true`).
2. Verify discovery endpoint (`${DIU_OIDC_ISSUER}/.well-known/openid-configuration`) and `jwks_uri` reachability from inside `runner`.
3. Initiate `GET /api/v1/auth/oidc/login` -> confirm PKCE `code_challenge_method=S256`, `scope=openid profile email`, `state`, and `nonce` in authorization redirect.
4. Authenticate with real institutional test student (`@diu.edu.bd` / `@s.diu.edu.bd`) on DIU IdP -> verify `/api/v1/auth/oidc/callback`:
   - Signature verified against live DIU JWKS (`RS*`/`PS*`/`ES*`, matching `kid`).
   - Strict validation of `iss`, `aud`, `azp`, `nonce`, `exp`, `nbf`/`iat`, `email_verified === true`.
   - New OIDC identity creates `EligibilityCase` with `status: "SUBMITTED"` (`verificationRoute: "AUTHORIZED_INTEGRATION"`), **never** auto-elevating to `ELIGIBLE`.
   - Unverified existing local email rejects linking with `409 CONFLICT` (anti-pre-hijacking check).
   - Privileged account signing in via OIDC still fails admin access (`403 MFA_REQUIRED`) until TOTP MFA is verified.
5. Replay the exact captured callback URL/cookie `{state}:{nonce}` once -> confirm Redis rejects the replay immediately.

*(Until Steps 1–5 above succeed against live DIU IT infrastructure, **Live DIU OIDC remains `NOT TESTED`**.)*

---

## 6. Persistent Staging Execution Ledger (Complete During Execution)

| Phase / Drill ID | Check / Procedure | Target Owner | Scheduled Date | Observed Outcome & Key Metrics | Evidence Link / Log ID | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `PD-01` | Target Host, DB Identity, TLS & `verify:prod-env` (`0`) | Cloud Ops | — | Pending `EXT-02` | — | **PENDING** |
| `PD-02` | Two-pass `prisma migrate deploy` + Staging Seed | Cloud Ops | — | Pending `EXT-02` | — | **PENDING** |
| `PD-03` | Live `test:pg` + `staging-services.test.ts` + `/api/v1/health` | Cloud Ops / QA | — | Pending `EXT-02` | — | **PENDING** |
| `PD-04` | TLS SMTP Relay (`SPF`/`DKIM`/`DMARC`) + S3 Private `403` + ClamAV EICAR `422` | Cloud Ops / SRE | — | Pending `EXT-02` | — | **PENDING** |
| `PE-01` | Live DIU OIDC PKCE `S256` / JWKS / Claims / Replay / Eligibility (`EXT-01`) | DIU IT / SecAdmin | — | Pending `EXT-01` | — | **NOT TESTED** |
| `OP-01` | PostgreSQL 16 Backup & Scratch PITR Restore Drill (RTO / RPO) | SRE (`EXT-07`) | — | Pending `EXT-07` | — | **PENDING** |
| `OP-02` | Stateless `runner` Rollback & `worker:outbox` Recovery Drill | SRE (`EXT-07`) | — | Pending `EXT-07` | — | **PENDING** |
| `OP-03` | Redis/ClamAV `503` Fail-Closed + Dead-Letter Alert + Log Redaction Check | SRE / SecAdmin | — | Pending `EXT-07` | — | **PENDING** |
