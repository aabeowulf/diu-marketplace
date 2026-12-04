# DIU Marketplace — Production Handoff & Role Responsibility Checklist (`v1.0.0-rc.3`)

This checklist defines exact deliverables, credentials, permissions, and formal approvals required from each stakeholder group before deploying `v1.0.0-rc.3` (CI-verified commit `e0e080f22991af2336e0595e07704e49b9f8f678`, GitHub Actions Run `47302804500`, canonical `package-lock.json` SHA-256 `BE09068492FA0F4A648137BDFB29A933B10721B76E42EBF08545FA3894E62720`; prior tags `v1.0.0-rc.1` at `b930c26154873be21c41fb52cdfa890e98308b5e` and `v1.0.0-rc.2` at `adf107066550e2e286fe60da5206a6485d48fcaa` preserved untouched) to production.

> **Strict Policy**: Engineering must never generate placeholder or production credentials, assume institutional approvals, or enable production deployment on unprovisioned infrastructure.

---

## 1. Technical Infrastructure Owner

**Primary Mandate**: Runtime hosting, managed database & cache provisioning, backup/restore readiness, and release deployment mechanics.

- [ ] **Managed PostgreSQL 16+ Instance**:
  - Provision TLS-enforced instance (`?sslmode=require` in `DATABASE_URL`) with non-superuser least-privilege application role (DML only after migrations).
  - Configure automated daily snapshots + Point-in-Time Recovery (PITR) and verify restore drill per [ROLLBACK_RUNBOOK.md](./ROLLBACK_RUNBOOK.md).
- [ ] **Managed Redis 7+ Instance**:
  - Provision TLS/authenticated Redis (`REDIS_URL`) for distributed multi-replica rate limiting (`RATE_LIMIT_BACKEND=redis`).
- [ ] **ClamAV Daemon Service**:
  - Deploy isolated `clamav/clamav:stable` (or managed AV TCP `zINSTREAM` target) reachable at `CLAMAV_HOST:CLAMAV_PORT` with active `freshclam` signature updates.
- [ ] **Application Runtime & Background Workers**:
  - Set `APP_URL` to canonical `https://...` domain, `NODE_ENV=production`, and `USE_PGLITE=false`.
  - Run `npx prisma migrate deploy` (`0001_initial_d16_schema`, `0002_d16_constraints_and_partial_indexes`) and verify idempotency.
  - Schedule `npm run worker:outbox` sidecar/cron worker and wire alerts on `/api/v1/admin/jobs` dead-letter counts.
  - Deploy behind TLS load balancer/WAF with health probe pointing to `GET /api/v1/health`.

**Credentials / Config Supplied**: `DATABASE_URL`, `REDIS_URL`, `CLAMAV_HOST`, `CLAMAV_PORT`, `APP_URL`, database migration role credential (CI/deploy secret only).

---

## 2. DIU IT / SSO Administrator

**Primary Mandate**: University identity integration, institutional domain verification, and OAuth2/OIDC client governance.

- [ ] **OIDC Client Registration**:
  - Register DIU Marketplace confidential OAuth2/OIDC client supporting Authorization Code flow with PKCE `S256` (`src/lib/integrations/oidc.ts`).
  - Whitelist exact production callback redirect URI (`https://<APP_DOMAIN>/api/v1/auth/oidc/callback`).
- [ ] **Institutional Claims & Student Domains**:
  - Confirm authoritative student email domain rules (`@diu.edu.bd` / `@s.diu.edu.bd`) and verified student ID / enrollment status claim mapping.
- [ ] **Operational Cutover Approval**:
  - Implement live OIDC route handlers (`/api/v1/auth/oidc/login` and `/api/v1/auth/oidc/callback`) wired to the OIDC adapter (`src/lib/integrations/oidc.ts`) and institutional eligibility verification.
  - Complete successful sandbox/staging IdP authentication and eligibility acceptance testing prior to enabling `DIU_OIDC_ENABLED=true` or phasing out local `auth_adapter_*` staging fallback accounts.
  - Authorize enabling `DIU_OIDC_ENABLED=true` only after route wiring and sandbox/staging IdP verification sign-off.

**Credentials / Approvals Supplied**: `DIU_OIDC_ISSUER`, `DIU_OIDC_CLIENT_ID`, `DIU_OIDC_CLIENT_SECRET`, `DIU_OIDC_REDIRECT_URI`, `DIU_OIDC_ENABLED=true`, written IT integration sign-off.

---

## 3. Security Administrator

**Primary Mandate**: Cryptographic secret lifecycle, admin MFA enforcement, vulnerability risk acceptance, and production security gates.

- [ ] **Secret Manager Provisioning**:
  - Generate independent, high-entropy `>= 32`-byte secrets for `SESSION_SECRET` and `CSRF_SECRET` inside Secret Manager (zero secrets in Git or build logs).
- [ ] **Admin MFA & Access Hygiene**:
  - Confirm `ALLOW_DEV_MFA_STUB` is **unset / `false`**.
  - Provision TOTP secrets (`totp:<base32>` in `mfaTotpSecretRef`) or hardware/SSO MFA for every initial production `SUPER_ADMIN` / `MODERATOR` / `ELIGIBILITY_REVIEWER` account.
  - Disable/delete any synthetic staging credentials prior to opening ingress.
- [ ] **Security Gate Sign-Off**:
  - Run `npm run verify:prod-env` inside target environment and confirm exit code `0`.
  - Formally review and sign off on documented security exceptions for the 4 `HIGH` `devOptional` CLI advisories under `prisma@6.19.3` (`GHSA-ggr8-5vv4-36mx`, `GHSA-7589-6fvf-x4pw`) isolated strictly to the `migrator` / build CLI context (excluded from the `runner` runtime container, where `npm audit --omit=dev --omit=optional` reports `0 vulnerabilities`), and track the post-RC Prisma/Effect upgrade sprint (see [FINAL_SECURITY_REVIEW.md](./FINAL_SECURITY_REVIEW.md)).
  - Approve public launch only after validating `GET /api/v1/admin/eligibility/cases` -> `401` and quarantine AV scan fail-closed enforcement.

**Credentials / Approvals Supplied**: `SESSION_SECRET`, `CSRF_SECRET`, enrolled admin TOTP references, written Security Gate + Dependency Exception sign-off.

---

## 4. SMTP and Cloud Infrastructure Owner

**Primary Mandate**: Outbound transactional email delivery and private object storage quarantine/approved isolation.

- [ ] **Private Object Storage (`S3` / Cloudflare `R2`)**:
  - Create two separate private buckets: `S3_BUCKET_QUARANTINE` and `S3_BUCKET_APPROVED`.
  - Enforce `BlockPublicAcls`, `BlockPublicPolicy`, and deny anonymous bucket reads so media is served strictly via `READY + CLEAN` `/api/v1/media/{id}/public`.
  - Configure lifecycle expiration rule on `S3_BUCKET_QUARANTINE` to purge failed/abandoned uploads automatically.
  - Optionally provision dedicated production pixel-resizing transcoder alongside built-in binary EXIF/`tEXt` stripping.
- [ ] **Authenticated Transactional SMTP / SES Relay**:
  - Provision `EMAIL_ADAPTER_MODE=smtp` (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`) on TLS (`587` STARTTLS / `465` SMTPS).
  - Verify SPF, DKIM, and DMARC DNS records for the sender domain (`SMTP_FROM`) and confirm bounce/complaint monitoring.

**Credentials / Config Supplied**: `MEDIA_STORAGE_BACKEND=s3`, `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET_QUARANTINE`, `S3_BUCKET_APPROVED`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`.

---

## 5. Legal / Institutional Reviewer

**Primary Mandate**: University governance compliance, marketplace liability boundaries, student privacy, and provisional feature ratification.

- [ ] **Terms of Service & Campus Boundary Notice**:
  - Review and approve public campus-only discovery & direct-contact marketplace disclaimer (confirming no payment escrow, order processing, or shipping liability).
- [ ] **Privacy & PII Retention Policy**:
  - Approve student PII handling (`StudentProfile`, `EligibilityCase`, `RestrictedEvidenceReference`, `Appeal` records, anonymized telemetry via `TelemetrySalt`).
  - Ratify soft-delete grace window (`SHOP_DELETION_RECOVERY_DAYS`) and audit-log retention duration.
- [ ] **Provisional Specification Governance**:
  - Formally ratify isolated `GAP-02` (`provisional_shop_ownership_transfer`), `GAP-06` (server-derived invitation TTL), and `GAP-20` (`SUSPENDED` / `PAUSED` / `DRAFT` `ShopStatus` mapping) or log policy adjustments via `/api/v1/admin/policies/{policyKey}`.

**Approvals Supplied**: Signed legal/compliance approval, ratified `SHOP_DELETION_RECOVERY_DAYS` & `PlatformPolicy` values, approved Terms/Privacy links.
