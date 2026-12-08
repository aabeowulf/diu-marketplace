# DIU Marketplace — Known Limitations & Remaining External Dependencies

## 1. Local Staging Verified vs External Institutional Integrations

All core platform code, PostgreSQL `16.16` schema & migrations (`0001`–`0004`), and all 5 pinned staging containers (`postgres:16.16-alpine`, `redis:7.4.12-alpine`, `chrislusf/seaweedfs:4.56` S3, `axllent/mailpit:v1.34.1`, `clamav/clamav:1.5.5`) passed live containerized CI in GitHub Actions Run `#47997020189` (`ubuntu-latest`).

The following items remain **unverified external institutional/production dependencies**:

1. **DIU SSO / OAuth2 Identity Directory (`DIU_OIDC_ENABLED`)**:
   - PKCE `S256` adapter ([oidc.ts](./src/lib/integrations/oidc.ts)) and live route handlers ([oidc/login](./src/app/api/v1/auth/oidc/login/route.ts), [oidc/callback](./src/app/api/v1/auth/oidc/callback/route.ts)) are implemented and pass cryptographic, JWKS key-rotation, `azp`/`nbf`/`iat`, replay-block, and mocked-HTTP callback tests, failing closed (`503`) when disabled.
   - **Live university OIDC issuer (`sso.diu.edu.bd`) endpoints and student claims remain unprovisioned externally.**
2. **Institutional SMTP / SES Relay**:
   - Real SMTP protocol delivery was verified end-to-end against `axllent/mailpit:v1.34.1` (`1025`). Authenticated TLS relay credentials (`587` `STARTTLS` / `465` implicit TLS) for `@diu.edu.bd` outbound mail remain unprovisioned.
3. **Production Cloud S3 / Cloudflare R2**:
   - AWS SigV4 private bucket operations (`quarantine` + `approved`) were verified live against `chrislusf/seaweedfs:4.56` (`9000`), and pixel resizing (`CARD <= 1200px`, `THUMBNAIL <= 400px`) is implemented in [image-processor.ts](./src/lib/integrations/image-processor.ts) for PNG, JPEG (`jpeg-js`), and WebP (`@jsquash/webp` WASM). Production AWS S3 / Cloudflare R2 bucket IAM provisioning remains external.
4. **S3 Presigned Direct Browser Upload**:
   - Local/staging flows authenticate uploads through `/api/v1/media/upload-intents` -> `/api/v1/media/quarantine-upload/{mediaId}` capability tokens (which persist to `s3` or `local_fs` backend); direct client-to-S3 presigned PUT URLs can be swapped behind `uploadUrl` without changing `/complete`.
5. **Production Admin MFA Provisioning (`ALLOW_DEV_MFA_STUB`)**:
   - Production fail-closed rejection without `totp:<base32>` secrets is verified (`403 MFA_REQUIRED`). E2E tests in local staging used `ALLOW_DEV_MFA_STUB=true`; production admins must enroll hardware/app TOTP secrets (`totp:...`).
6. **Governance Ratification**:
   - `GAP-02` (`provisional_shop_ownership_transfer`), `GAP-20` canonical lifecycle rules, and retention periods (`SHOP_DELETION_RECOVERY_DAYS`) remain configurable pending formal legal/institutional sign-off.
