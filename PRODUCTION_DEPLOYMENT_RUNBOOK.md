# DIU Marketplace — Production Deployment Runbook (Gated Phases 9 & 10)

> **MANDATORY AUTHORIZATION GATE:** Production deployment is **FORBIDDEN** until Phase 9 passes `GO` and explicit written project-owner production release authorization is received.

---

## 1. Phase 9 Pre-Release Gate (Must Exit Zero Violations)

1. Confirm all external infrastructure & institutional approvals in [INSTITUTIONAL_STAGING_PROVISIONING.md](./INSTITUTIONAL_STAGING_PROVISIONING.md) and [RELEASE_READINESS_REPORT.md](./RELEASE_READINESS_REPORT.md) are **APPROVED / VERIFIED**:
   - Managed PostgreSQL 16 (TLS `sslmode=require` + PITR + restore drill passed)
   - Production Redis 7+ (`rediss://` / private VPC + `AUTH` + `noeviction`)
   - Private S3/R2 buckets (`BlockPublicAcls`/`BlockPublicPolicy` + path-style HTTPS + IAM keys)
   - Dedicated ClamAV (`1.5.5+`, `freshclam` active, `>= 2 GB` RAM)
   - Institutional TLS SMTP relay (SPF/DKIM/DMARC verified)
   - Live DIU OIDC sandbox/staging acceptance signed off (`DIU_OIDC_ENABLED=true` or explicitly deferred with approved local auth policy)
   - `ALLOW_DEV_MFA_STUB` **unset / `false`** and real `totp_enc:v1:` secrets enrolled for all initial Admin accounts
   - Legal ratification of retention & `GAP-02` / `GAP-06` / `GAP-20` settings recorded
2. Validate production environment strictly against actual cloud/Secret Manager values:
   ```bash
   NODE_ENV=production npm run verify:prod-env
   ```
   Must exit **`0`** (`{"valid":true,"errors":[]}`).

---

## 2. Phase 10 Controlled Production Cutover Procedure

Execute strictly after explicit authorization (`APPROVED: deploy to production — <target>`):

1. **Freeze & Record Artifacts:** Record exact approved release Git commit SHA and `--target migrator` / `--target runner` immutable image digests (`npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run build:worker`, `npm audit --omit=dev --omit=optional` clean).
2. **Pre-Migration Backup:** Capture a verified PostgreSQL 16 snapshot ([BACKUP_AND_RECOVERY.md](./BACKUP_AND_RECOVERY.md)) and record snapshot ID. Never run `prisma/seed.ts` demo student/admin passwords into production.
3. **Run One-Shot Schema Migration (`--target migrator`):**
   ```bash
   USE_PGLITE=false npx prisma migrate deploy
   USE_PGLITE=false npx prisma migrate deploy   # confirm "No pending migrations to apply."
   ```
4. **Deploy `--target runner` Web & `worker:outbox` Services:** Boot stateless non-root `runner` containers behind HTTPS TLS ingress (`APP_URL=https://...`) and start recurring `npm run worker:outbox`.
5. **Post-Deploy Verification Smoke Checks:**
   - `GET https://<PROD_DOMAIN>/api/v1/health` -> `200`, `database: "postgresql"`, `rateLimitBackend: "redis"`, `mediaStorageBackend: "s3"`, `emailAdapterMode: "smtp"`, `mediaScannerMode: "clamav"`, `deadLetterJobs: 0`.
   - Security headers verify strict production CSP (`default-src 'self'`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and `__Host-diu-session` + `Secure` cookies.
   - `GET /api/v1/admin/eligibility/cases` unauthenticated -> `401`.
   - Public discovery, shop page, product detail (verified zero cart/checkout), and contact-click tracking (`202`) pass cleanly; quarantine upload -> ClamAV -> `/api/v1/media/{id}/public` -> delete test asset passes; inspect logs for zero leaked secrets/PII.
   - Confirm immediate rollback target digest readiness ([ROLLBACK_RUNBOOK.md](./ROLLBACK_RUNBOOK.md)).
