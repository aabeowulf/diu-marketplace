# DIU Marketplace — Rollback & Disaster Recovery Runbook

## 1. Decision Triggers for Rollback

Trigger an immediate rollback if any of the following occur within the release verification window:
- Sustained HTTP `5xx` error rate > 1% on core discovery, auth, or shop routes
- Database connection pool exhaustion or migration lock blocking reads/writes
- Authentication, CSRF, RBAC, or MFA boundary regression
- Private quarantine media bytes accessible publicly or ClamAV scanner misconfiguration causing unapproved media exposure
- Runaway outbox failures (`deadLetterJobs` spiking)

---

## 2. Application & Worker Rollback (Zero-Data-Loss Code Revert)

Because the application runs as hardened stateless `runner` containers (Next.js `npm run start` + compiled Node `npm run worker:outbox`) decoupled from the `migrator` job and external PostgreSQL/S3/Redis:

1. **Drain Edge Traffic**: Switch load balancer target group / container service back to the previous verified `runner` image digest (`diu-marketplace:<previous-rc-tag>`, e.g., `v1.0.0-rc.1` vs `v1.0.0-rc.2`).
2. **Isolate Outbox Worker**: Pause the `worker` sidecar/cron (`node scripts/worker-run.mjs` / `dist-worker/workers/run-once.js`) during code rollback so in-flight jobs retry safely under the rolled-back handler.
3. **Verify Runtime Image Isolation**: Ensure no `migrator` target is left running in steady-state ingress pods; keep migrations as explicit one-shot deployment jobs only.
4. **Disable Risky Features Without Rebuilding**:
   - Emergency malware scanner circuit breaker: set `MEDIA_SCANNER_MODE=unavailable` — the pipeline fails closed (`503 MEDIA_SCANNER_UNAVAILABLE`) and keeps uploaded media locked in private quarantine until ClamAV recovers.
   - Emergency OIDC toggle: follow institutional security incident protocol before changing auth modes.
5. **Verify Rolled-Back Health**: Hit `/api/v1/health` and confirm HTTP `200` + expected database/storage/scanner modes.

---

## 3. Database Migration & Snapshot Restore (Disaster Recovery)

> **Invariant**: Never execute `prisma migrate reset`, `DROP TABLE`, or `TRUNCATE` in production, and never run migrations inside uncoordinated multi-replica web startup commands.

1. **Reverse Incompatible Application Code First**: Restore the previous `runner` container revision before altering data.
2. **Point-in-Time Recovery (PITR) / Pre-Deploy Snapshot Restore**:
   - Restore PostgreSQL 16 from the pre-deploy snapshot taken prior to running the `migrator` job:
     ```bash
     pg_restore --clean --if-exists --no-owner --dbname="$RESTORE_DATABASE_URL" pre_deploy_backup.dump
     ```
   - Verify row counts across `account`, `shop`, `product`, `audit_event`, and `media_asset` before repointing `DATABASE_URL`.
3. **Outbox & Dead-Letter Recovery**:
   - Re-enable `npm run worker:outbox` (executes `dist-worker/workers/run-once.js`).
   - Inspect dead-lettered jobs (`GET /api/v1/admin/jobs`) and replay idempotently after verifying root cause (`POST /api/v1/admin/jobs/{jobId}/replay`).

---

## 4. Object Storage & Secrets Compromise Recovery

- **Secret Leak Suspected**: Rotate `SESSION_SECRET`, `CSRF_SECRET`, `DATABASE_URL` password, `S3_SECRET_ACCESS_KEY`, `SMTP_PASS`, and `DIU_OIDC_CLIENT_SECRET` immediately in Secret Manager; rotating `SESSION_SECRET` and revoking active `auth_adapter_session` rows invalidates all sessions safely (`UPDATE auth_adapter_session SET revoked_at = NOW() WHERE revoked_at IS NULL`).
- **Quarantine Breach Suspected**: Quarantine buckets hold zero public ACLs (`BlockPublicAccess`); rotate IAM keys, audit `media_access_event` and S3 access logs, and purge unapproved quarantined objects.
