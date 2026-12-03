# DIU Marketplace — Known Limitations & Remaining External Dependencies

## 1. Local Staging Verified vs External Institutional Integrations

All core platform code, PostgreSQL 16.16 schema & migrations, and 5 local staging containers (`postgres:16-alpine`, `redis:7-alpine`, `chrislusf/seaweedfs:latest` S3, `axllent/mailpit`, `clamav/clamav:stable`) have been verified running live on Docker Desktop.

The following items remain **unverified external institutional/production dependencies**:

1. **DIU SSO / OAuth2 Identity Directory (`DIU_OIDC_ENABLED`)**:
   - PKCE `S256` client adapter ([oidc.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/integrations/oidc.ts)) has been tested against spec rules and fails closed when disabled/misconfigured, but **live university OIDC issuer (`sso.diu.edu.bd`) endpoints and student claims have not been connected**.
   - Local credential/session tables (`auth_adapter_*`) remain active for dev/staging until OIDC cutover.
2. **Institutional SMTP / SES Relay**:
   - Real SMTP protocol delivery was verified end-to-end against `axllent/mailpit` (`1025`). Authenticated TLS relay credentials (`587`/`465` STARTTLS/SMTPS) for `@diu.edu.bd` outbound mail remain unprovisioned.
3. **Production Cloud S3 / Cloudflare R2 & Image Pixel Resizing**:
   - AWS SigV4 private bucket operations (`quarantine` + `approved`) were verified live against `chrislusf/seaweedfs:latest` (`9000`). Production AWS S3 / R2 bucket IAM policies and containerized pixel-resizing workers (replacing local binary-only `tEXt`/EXIF chunk stripping in [image-processor.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/integrations/image-processor.ts)) remain to be wired in cloud infra.
4. **S3 Presigned Direct Browser Upload**:
   - Local/staging flows authenticate uploads through `/api/v1/media/upload-intents` -> `/api/v1/media/quarantine-upload/{mediaId}` capability tokens (which persist to `s3` or `local_fs` backend); direct client-to-S3 presigned PUT URLs can be swapped behind `uploadUrl` without changing `/complete`.
5. **Production Admin MFA Provisioning (`ALLOW_DEV_MFA_STUB`)**:
   - Production fail-closed rejection without `totp:<base32>` secrets is verified (`403 MFA_REQUIRED`). E2E tests in local staging used `ALLOW_DEV_MFA_STUB=true`; production admins must enroll hardware/app TOTP secrets (`totp:...`).
6. **Governance Ratification**:
   - `GAP-02` (`provisional_shop_ownership_transfer`), `GAP-20` canonical lifecycle rules, and retention periods (`SHOP_DELETION_RECOVERY_DAYS`) remain configurable pending formal legal/institutional sign-off.
