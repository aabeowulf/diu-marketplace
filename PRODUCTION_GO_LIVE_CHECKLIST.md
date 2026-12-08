# DIU Marketplace — Production Go-Live & Migration Runbook

This checklist governs transition from the verified local Docker staging build to an authorized production environment. Do **not** skip gates or deploy without written sign-off where marked external.

---

## 1. Pre-Flight Code & Dependency Gates

- [ ] `npm run typecheck` (`0` errors)
- [ ] `npm run lint` (`0` errors, `0` warnings)
- [ ] `npm run verify:openapi` (`107` HTTP ops parity across `89` OpenAPI v1.2-draft + `18` extensions & `API_AUDIT_MATRIX.csv`, `0` drift)
- [ ] `npx tsx --test tests/unit/*.test.ts tests/integration/*.test.ts` & `npm run test:e2e` (all tests pass against target PostgreSQL 16+)
- [ ] `npm run build` completes without errors
- [ ] `npm audit --omit=dev` reviewed against vulnerability policy (see [FINAL_SECURITY_REVIEW.md](./FINAL_SECURITY_REVIEW.md))
- [ ] Verify zero `TODO`/`FIXME` blockers and zero test/dev credentials in tracked files

---

## 2. Infrastructure & Credential Prerequisites (External Blockers)

- [ ] Provision **Managed PostgreSQL 16+** instance with TLS (`sslmode=require`), automated daily point-in-time recovery (PITR) backups, and tested restore snapshot
- [ ] Provision **Managed Redis 7+** for distributed multi-replica rate limiting (`RATE_LIMIT_BACKEND=redis`)
- [ ] Provision **Private S3 / R2 Buckets** (`S3_BUCKET_QUARANTINE` + `S3_BUCKET_APPROVED`) with public access **blocked** (`BlockPublicAcls` / `BlockPublicPolicy`), IAM least-privilege keys, and lifecycle cleanup for expired quarantine rejects
- [ ] Provision **ClamAV Daemon** (`clamav/clamav:stable` or equivalent managed AV service) with live signature auto-updates (`freshclam`)
- [ ] Built-in WASM/JS image sanitizer verified in `runner` (`@jsquash/png` WASM, `jpeg-js`, `@jsquash/webp` WASM `CARD <= 1200px` & `THUMBNAIL <= 400px` resize + EXIF/XMP strip)
- [ ] Provision **Institutional SMTP / SES Credentials** verified for SPF, DKIM, and DMARC
- [ ] Provision **DIU OIDC / SSO Client Registration** & obtain institutional IT authorization for `@diu.edu.bd` / `@s.diu.edu.bd` trust

---

## 3. Security & Governance Sign-Off

- [ ] Inject independent >= 32-byte `SESSION_SECRET` & `CSRF_SECRET` from Secret Manager
- [ ] Confirm `ALLOW_DEV_MFA_STUB` is **unset / `false`** (non-loopback production fails closed automatically)
- [ ] Enroll hardware/TOTP MFA secrets (`totp_enc:v1:...` AES-256-GCM via `/dashboard/profile` or encrypted credential setup) for every Admin account and confirm `ALLOW_DEV_MFA_STUB` is disabled
- [ ] Set `APP_URL=https://...` so `__Host-diu-session` + `Secure` cookies and TLS-only origins enforce cleanly
- [ ] Obtain legal/product ratification on isolated provisional elements (`GAP-02` `provisional_shop_ownership_transfer`, `GAP-20` lifecycle states, `SHOP_DELETION_RECOVERY_DAYS`)
- [ ] Run `npm run verify:prod-env` on the deployment environment and confirm exit code `0`

---

## 4. Staging-to-Production Migration Runbook

1. **Snapshot / Backup First**: Take an explicit pre-migration snapshot (`pg_dump --format=custom` or cloud RDS snapshot) and record its snapshot ID before any schema step.
2. **Validate Env**: `npm run verify:prod-env` (must exit `0`).
3. **Maintenance / Deploy Hold**: Put edge load balancer in maintenance / pre-launch page before initial schema rollout.
4. **Apply Database Migrations**:
   ```bash
   export USE_PGLITE=false
   npx prisma generate
   npx prisma migrate deploy
   ```
   Verify idempotency immediately: re-run `npx prisma migrate deploy` and confirm `No pending migrations to apply.`
5. **Seed Initial Taxonomy & Admin Roles (Non-Demo Production Seed)**:
   - Run **only** production reference roles/permissions/categories/policies (do **NOT** run synthetic demo user passwords/accounts into live production!).
6. **Verify Health & Boundaries**:
   - Check `GET /api/v1/health` -> `database: "postgresql"`, `mediaScannerMode: "clamav"`, `rateLimitBackend: "redis"`, `mediaStorageBackend: "s3"`, `emailAdapterMode: "smtp"`.
   - Confirm `GET /api/v1/admin/eligibility/cases` returns `401` unauthenticated.
   - Confirm test quarantine PNG upload strips EXIF, passes ClamAV, and serves `200` on `/api/v1/media/{id}/public` while rejecting EICAR with `422`.
7. **Start Outbox Worker**: Ensure `npm run worker:outbox` scheduled sidecar/cron is running and monitor `deadLetterJobs` (`GET /api/v1/admin/jobs`).
8. **Enable Public Ingress & Monitor**: Open TLS ingress behind WAF/CDN, watch error logs, 5xx rates, DB pool utilization, and Redis/ClamAV latency for 60 minutes.
