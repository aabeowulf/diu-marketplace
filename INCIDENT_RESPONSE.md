# DIU Marketplace — Security & Reliability Incident Response Runbook

Grounded in implemented controls in [session.ts](./src/lib/auth/session.ts), [oidc.ts](./src/lib/integrations/oidc.ts), [pipeline.ts](./src/domain/media/pipeline.ts), and [ROLLBACK_RUNBOOK.md](./ROLLBACK_RUNBOOK.md).

---

## 1. Severity Classification

| Severity | Definition | Initial Response Target |
| :--- | :--- | :--- |
| **P0 / Critical** | Suspected credential leak (`SESSION_SECRET`, DB, S3, OIDC secret), auth/RBAC/MFA bypass, public exposure of quarantine/restricted eligibility evidence, or full DB corruption | Immediate (< 15 min) containment + stakeholder escalation |
| **P1 / High** | Sustained outage of Postgres, Redis (blocking MFA/OIDC fail-closed), ClamAV (blocking uploads), SMTP outbox, or > 1% `5xx` error rate | Immediate triage (< 30 min) |
| **P2 / Medium** | Single-component degradation (`deadLetterJobs` rising, elevated API latency, non-critical UI defect) | Next active operational window |

---

## 2. Incident Playbooks

### A. Credential / Session Compromise (`P0`)
1. Rotate compromised secrets immediately in Secret Manager (`SESSION_SECRET`, `CSRF_SECRET`, `DATABASE_URL` password, `S3_SECRET_ACCESS_KEY`, `SMTP_PASS`, `DIU_OIDC_CLIENT_SECRET`).
2. Invalidate all active sessions atomically in PostgreSQL:
   ```sql
   UPDATE auth_adapter_session SET revoked_at = NOW() WHERE revoked_at IS NULL;
   ```
3. Inspect `audit_event` (`GET /api/v1/admin/audit-events`) and centralized logs for unauthorized admin or eligibility actions.

### B. DIU Institutional OIDC Disruption or Misconfiguration (`P1`)
1. Toggle `DIU_OIDC_ENABLED=false` across app instances (`assertOidcConfigured()` immediately fails closed on `/api/v1/auth/oidc/{login,callback}` with `503 ELIGIBILITY_SOURCE_UNAVAILABLE`).
2. Coordinate with DIU IT to confirm `/.well-known/openid-configuration`, rotated JWKS keys, client secrets, and claim mappings before re-enabling.

### C. Admin Account Lockout / Lost Authenticator (`P1`)
1. Authorized operator holding `ops:jobs` capability + fresh MFA step-up executes `POST /api/v1/admin/accounts/{accountId}/mfa/reset` with an audited `reason`.
2. Verify `adminResetUserMfa()` revokes existing sessions, records `ADMIN_MFA_RESET` in `audit_event`, and provides single-use emergency recovery codes so the target admin re-enrolls a fresh hardware/app TOTP secret (`totp_enc:v1:`).

### D. Malware Upload / ClamAV Outage (`P1`)
1. Confirm `MEDIA_SCANNER_MODE=clamav` remains fail-closed (`503 MEDIA_SCANNER_UNAVAILABLE` if `clamd` is down — **never** downgrade production to skip AV scanning).
2. Restart/update `clamav` + `freshclam`; inspect `media_asset` & `media_processing_job` (`REJECTED`, `scanResult: INFECTED` or `ERROR`); delete any suspicious orphaned objects from `S3_BUCKET_QUARANTINE`.
3. Confirm anonymous requests to `S3_BUCKET_QUARANTINE` & `S3_BUCKET_APPROVED` still return `403`.
