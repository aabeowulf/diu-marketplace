# DIU Marketplace — Production Environment Template

Supply **all** values below via your cloud Secret Manager / orchestrator environment injection. **NEVER** commit populated secrets to version control, and **NEVER** reuse staging or sample credentials.

```env
# ==============================================================================
# Core Runtime & Origin
# ==============================================================================
NODE_ENV=production
APP_URL=https://marketplace.YOUR_DOMAIN.edu.bd
NEXT_PUBLIC_APP_URL=https://marketplace.YOUR_DOMAIN.edu.bd

# ==============================================================================
# Managed PostgreSQL 16+ (TLS Required)
# ==============================================================================
USE_PGLITE=false
DATABASE_URL=postgresql://REPLACE_USER:REPLACE_PASSWORD@REPLACE_PG_HOST:5432/diu_marketplace_prod?sslmode=require&schema=public

# ==============================================================================
# Cryptography & Session Security
# Generate independent 64-hex-char secrets: `openssl rand -hex 32`
# ==============================================================================
SESSION_SECRET=REPLACE_WITH_64_HEX_CHARS_FROM_SECRET_MANAGER
CSRF_SECRET=REPLACE_WITH_64_HEX_CHARS_FROM_SECRET_MANAGER
SESSION_TTL_HOURS=72
ADMIN_MFA_STEPUP_MINUTES=15
# Leave unset or false in production; enforced non-loopback fail-closed in session.ts
# ALLOW_DEV_MFA_STUB=false

# ==============================================================================
# DIU Institutional SSO / OIDC (Required before institutional launch)
# ==============================================================================
AUTH_ADAPTER_MODE=oidc_institutional
DIU_OIDC_ENABLED=true
DIU_OIDC_ISSUER=https://sso.YOUR_DOMAIN.edu.bd
DIU_OIDC_CLIENT_ID=REPLACE_OIDC_CLIENT_ID
DIU_OIDC_CLIENT_SECRET=REPLACE_OIDC_CLIENT_SECRET
DIU_OIDC_REDIRECT_URI=https://marketplace.YOUR_DOMAIN.edu.bd/api/v1/auth/oidc/callback

# ==============================================================================
# Private S3 / R2 Object Storage & ClamAV Scanning (Fail-Closed)
# ==============================================================================
MEDIA_STORAGE_BACKEND=s3
S3_ENDPOINT=https://s3.YOUR_REGION.amazonaws.com
S3_REGION=ap-southeast-1
S3_BUCKET_QUARANTINE=diu-marketplace-prod-quarantine-private
S3_BUCKET_APPROVED=diu-marketplace-prod-approved-private
S3_ACCESS_KEY_ID=REPLACE_IAM_ACCESS_KEY_ID
S3_SECRET_ACCESS_KEY=REPLACE_IAM_SECRET_ACCESS_KEY
MEDIA_MAX_UPLOAD_BYTES=5242880
IMAGE_PROCESSOR_MODE=strip_metadata
MEDIA_SCANNER_MODE=clamav
CLAMAV_HOST=clamav.internal
CLAMAV_PORT=3310

# ==============================================================================
# Institutional SMTP Relay
# ==============================================================================
EMAIL_ADAPTER_MODE=smtp
SMTP_HOST=smtp.YOUR_DOMAIN.edu.bd
SMTP_PORT=587
SMTP_USER=REPLACE_SMTP_USERNAME
SMTP_PASS=REPLACE_SMTP_PASSWORD
SMTP_FROM=no-reply@marketplace.YOUR_DOMAIN.edu.bd
SMTP_SECURE=false

# ==============================================================================
# Distributed Redis Rate Limiting & Policy Governance
# ==============================================================================
RATE_LIMIT_BACKEND=redis
REDIS_URL=redis://:REPLACE_REDIS_PASSWORD@redis.internal:6379
RATE_LIMIT_PUBLIC_RPM=90
RATE_LIMIT_AUTH_RPM=10
ANALYTICS_RAW_TTL_DAYS=14
ANALYTICS_TIMEZONE=Asia/Dhaka
SHOP_DELETION_RECOVERY_DAYS=30
GRADUATION_GRACE_DAYS=60
OWNERSHIP_TRANSFER_EXPIRY_HOURS=72
INVITATION_EXPIRY_HOURS=168
SHOP_TEAM_MAX_MEMBERS=10
```

Run `npm run verify:prod-env` on the target host prior to starting Node processes to verify all required production variables fail closed cleanly if misconfigured.
