export interface AppConfig {
  nodeEnv: string;
  appUrl: string;
  databaseUrl: string;
  usePglite: boolean;
  pgliteDataDir: string;
  sessionSecret: string;
  csrfSecret: string;
  sessionTtlHours: number;
  adminMfaStepUpMinutes: number;
  authAdapterMode: string;
  diuOidcEnabled: boolean;
  diuOidcIssuer: string;
  diuOidcClientId: string;
  diuOidcClientSecret: string;
  diuOidcRedirectUri: string;
  mediaStorageBackend: 'local_fs' | 's3';
  mediaStorageRoot: string;
  mediaMaxUploadBytes: number;
  mediaScannerMode: string;
  imageProcessorMode: string;
  clamavHost: string;
  clamavPort: number;
  s3Endpoint: string;
  s3Region: string;
  s3BucketQuarantine: string;
  s3BucketApproved: string;
  s3AccessKeyId: string;
  s3SecretAccessKey: string;
  emailAdapterMode: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPass: string;
  smtpFrom: string;
  smtpSecure: boolean;
  rateLimitBackend: 'memory' | 'redis';
  redisUrl: string;
  rateLimitPublicRpm: number;
  rateLimitAuthRpm: number;
  trustedProxy: boolean;
  trustedProxyHops: number;
  trustedProxyHeader: 'x-forwarded-for' | 'x-real-ip' | 'cf-connecting-ip';
  trustedProxyCidrs: string[];
  analyticsRawTtlDays: number;
  analyticsTimezone: string;
  // Provisional configurable policy defaults (pending Founder / Legal sign-off)
  shopDeletionRecoveryDays: number;
  graduationGraceDays: number;
  ownershipTransferExpiryHours: number;
  invitationExpiryHours: number;
  shopTeamMaxMembers: number;
}

function intEnv(key: string, fallback: number): number {
  const raw = process.env[key];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function getSecretEnv(key: string, devFallback: string): string {
  const val = process.env[key];
  if (val && val.length >= 16) return val;
  if (process.env.NODE_ENV === 'production') {
    throw new Error(`Missing required security environment variable: ${key}`);
  }
  return devFallback;
}

export function getConfig(): AppConfig {
  return {
    nodeEnv: process.env.NODE_ENV ?? 'development',
    appUrl: process.env.APP_URL ?? 'http://localhost:3000',
    databaseUrl:
      process.env.DATABASE_URL ??
      'postgresql://diu_dev:diu_dev_password@localhost:5432/diu_marketplace?schema=public',
    usePglite:
      process.env.USE_PGLITE === 'true' ||
      (!process.env.DATABASE_URL && process.env.NODE_ENV !== 'production'),
    pgliteDataDir: process.env.PGLITE_DATA_DIR ?? './storage/pglite',
    sessionSecret: getSecretEnv(
      'SESSION_SECRET',
      'dev-only-session-secret-replace-before-staging-0001'
    ),
    csrfSecret: getSecretEnv(
      'CSRF_SECRET',
      'dev-only-csrf-secret-replace-before-staging-0002'
    ),
    sessionTtlHours: intEnv('SESSION_TTL_HOURS', 168),
    adminMfaStepUpMinutes: intEnv('ADMIN_MFA_STEPUP_MINUTES', 15),
    authAdapterMode: process.env.AUTH_ADAPTER_MODE ?? 'isolated_local_dev',
    diuOidcEnabled: process.env.DIU_OIDC_ENABLED === 'true',
    diuOidcIssuer: process.env.DIU_OIDC_ISSUER ?? '',
    diuOidcClientId: process.env.DIU_OIDC_CLIENT_ID ?? '',
    diuOidcClientSecret: process.env.DIU_OIDC_CLIENT_SECRET ?? '',
    diuOidcRedirectUri:
      process.env.DIU_OIDC_REDIRECT_URI ??
      `${process.env.APP_URL ?? 'http://localhost:3000'}/api/v1/auth/oidc/callback`,
    mediaStorageBackend: process.env.MEDIA_STORAGE_BACKEND === 's3' ? 's3' : 'local_fs',
    mediaStorageRoot: process.env.MEDIA_STORAGE_ROOT ?? './storage/media',
    mediaMaxUploadBytes: intEnv('MEDIA_MAX_UPLOAD_BYTES', 5 * 1024 * 1024),
    mediaScannerMode:
      process.env.MEDIA_SCANNER_MODE ?? 'local_signature_and_magic_verifier',
    imageProcessorMode: process.env.IMAGE_PROCESSOR_MODE ?? 'strip_metadata',
    clamavHost: process.env.CLAMAV_HOST ?? '127.0.0.1',
    clamavPort: intEnv('CLAMAV_PORT', 3310),
    s3Endpoint: process.env.S3_ENDPOINT ?? '',
    s3Region: process.env.S3_REGION ?? 'us-east-1',
    s3BucketQuarantine: process.env.S3_BUCKET_QUARANTINE ?? 'diu-media-quarantine',
    s3BucketApproved: process.env.S3_BUCKET_APPROVED ?? 'diu-media-approved',
    s3AccessKeyId: process.env.S3_ACCESS_KEY_ID ?? '',
    s3SecretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? '',
    emailAdapterMode: process.env.EMAIL_ADAPTER_MODE ?? 'outbox_dev_sink',
    smtpHost: process.env.SMTP_HOST ?? '',
    smtpPort: intEnv('SMTP_PORT', 587),
    smtpUser: process.env.SMTP_USER ?? '',
    smtpPass: process.env.SMTP_PASS ?? '',
    smtpFrom: process.env.SMTP_FROM ?? 'no-reply@diu.edu.bd',
    smtpSecure: process.env.SMTP_SECURE === 'true',
    rateLimitBackend:
      process.env.RATE_LIMIT_BACKEND === 'redis' || Boolean(process.env.REDIS_URL)
        ? 'redis'
        : 'memory',
    redisUrl: process.env.REDIS_URL ?? '',
    rateLimitPublicRpm: intEnv('RATE_LIMIT_PUBLIC_RPM', 120),
    rateLimitAuthRpm: intEnv('RATE_LIMIT_AUTH_RPM', 15),
    trustedProxy: process.env.TRUSTED_PROXY === 'true',
    trustedProxyHops: intEnv('TRUSTED_PROXY_HOPS', 1),
    trustedProxyHeader:
      process.env.TRUSTED_PROXY_HEADER === 'x-real-ip' ||
      process.env.TRUSTED_PROXY_HEADER === 'cf-connecting-ip'
        ? process.env.TRUSTED_PROXY_HEADER
        : 'x-forwarded-for',
    trustedProxyCidrs: (process.env.TRUSTED_PROXY_CIDRS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    analyticsRawTtlDays: intEnv('ANALYTICS_RAW_TTL_DAYS', 30),
    analyticsTimezone: process.env.ANALYTICS_TIMEZONE ?? 'Asia/Dhaka',
    shopDeletionRecoveryDays: intEnv('SHOP_DELETION_RECOVERY_DAYS', 30),
    graduationGraceDays: intEnv('GRADUATION_GRACE_DAYS', 60),
    ownershipTransferExpiryHours: intEnv('OWNERSHIP_TRANSFER_EXPIRY_HOURS', 72),
    invitationExpiryHours: intEnv('INVITATION_EXPIRY_HOURS', 168),
    shopTeamMaxMembers: intEnv('SHOP_TEAM_MAX_MEMBERS', 10),
  };
}

export interface ProductionEnvCheckResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

/**
 * Validates strict production readiness invariants before deploying outside local staging.
 */
export function validateProductionEnvironment(): ProductionEnvCheckResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const cfg = getConfig();

  if (cfg.nodeEnv !== 'production') {
    errors.push('NODE_ENV must be set to "production".');
  }
  if (cfg.usePglite) {
    errors.push('USE_PGLITE must be "false" in production.');
  }
  if (!process.env.DATABASE_URL || process.env.DATABASE_URL.includes('CHANGE_')) {
    errors.push('DATABASE_URL must be explicitly set with production credentials.');
  } else if (!process.env.DATABASE_URL.includes('sslmode=require')) {
    warnings.push('DATABASE_URL does not specify sslmode=require.');
  }
  if (!cfg.appUrl.startsWith('https://') || cfg.appUrl.includes('example.invalid')) {
    errors.push('APP_URL must be an explicit HTTPS production origin.');
  }
  const weakMarkers = ['dev-only', 'replace', 'staging-only', 'playwright', 'CHANGE_'];
  for (const [name, val] of [
    ['SESSION_SECRET', cfg.sessionSecret],
    ['CSRF_SECRET', cfg.csrfSecret],
  ] as const) {
    if (val.length < 32 || weakMarkers.some((m) => val.includes(m))) {
      errors.push(`${name} must be a >= 32-character non-placeholder random secret.`);
    }
  }
  if (process.env.ALLOW_DEV_MFA_STUB === 'true') {
    errors.push('ALLOW_DEV_MFA_STUB must NEVER be enabled in production.');
  }
  if (cfg.rateLimitBackend !== 'redis' || !cfg.redisUrl) {
    errors.push('RATE_LIMIT_BACKEND=redis and REDIS_URL are required for multi-instance production.');
  }
  if (process.env.TRUSTED_PROXY === 'true') {
    const rawHops = process.env.TRUSTED_PROXY_HOPS;
    const parsedHops = rawHops ? Number.parseInt(rawHops, 10) : Number.NaN;
    if (!rawHops || !/^\d+$/.test(rawHops.trim()) || parsedHops < 1 || parsedHops > 10) {
      errors.push('TRUSTED_PROXY=true requires TRUSTED_PROXY_HOPS to be an explicit integer between 1 and 10.');
    }
    const rawHeader = process.env.TRUSTED_PROXY_HEADER;
    if (
      rawHeader &&
      !['x-forwarded-for', 'x-real-ip', 'cf-connecting-ip'].includes(rawHeader)
    ) {
      errors.push(
        'TRUSTED_PROXY_HEADER must be one of "x-forwarded-for", "x-real-ip", or "cf-connecting-ip".'
      );
    }
  }
  if (cfg.mediaStorageBackend !== 's3' || !cfg.s3Endpoint || !cfg.s3AccessKeyId || !cfg.s3SecretAccessKey) {
    errors.push('MEDIA_STORAGE_BACKEND=s3 with S3 credentials is required in production.');
  } else {
    if (cfg.s3AccessKeyId === 'diu_staging_minio') {
      errors.push('S3_ACCESS_KEY_ID must not use local staging defaults.');
    }
    if (
      cfg.s3SecretAccessKey === 'diu_staging_minio_secret_key' ||
      weakMarkers.some((m) => cfg.s3SecretAccessKey.includes(m))
    ) {
      errors.push('S3_SECRET_ACCESS_KEY must not use staging defaults or placeholders.');
    }
  }
  if (cfg.mediaScannerMode !== 'clamav') {
    errors.push('MEDIA_SCANNER_MODE must be "clamav" in production.');
  } else if (!process.env.CLAMAV_HOST || process.env.CLAMAV_HOST.includes('example.invalid')) {
    errors.push('CLAMAV_HOST must be explicitly set when MEDIA_SCANNER_MODE=clamav.');
  }
  if (cfg.emailAdapterMode !== 'smtp' || !cfg.smtpHost || cfg.smtpHost.includes('example.invalid')) {
    errors.push('EMAIL_ADAPTER_MODE=smtp with valid SMTP_HOST is required in production.');
  } else if (
    weakMarkers.some((m) => cfg.smtpUser.includes(m)) ||
    weakMarkers.some((m) => cfg.smtpPass.includes(m))
  ) {
    errors.push('SMTP_USER and SMTP_PASS must not contain placeholder values.');
  }
  if (!cfg.diuOidcEnabled) {
    warnings.push('DIU_OIDC_ENABLED is false; local auth adapter remains active pending institutional OIDC approval.');
  } else {
    if (!cfg.diuOidcIssuer.startsWith('https://') || cfg.diuOidcIssuer.includes('example.invalid')) {
      errors.push('DIU_OIDC_ISSUER must be an explicit HTTPS issuer origin when DIU_OIDC_ENABLED=true.');
    }
    if (!cfg.diuOidcClientId || weakMarkers.some((m) => cfg.diuOidcClientId.includes(m))) {
      errors.push('DIU_OIDC_CLIENT_ID must be configured cleanly when DIU_OIDC_ENABLED=true.');
    }
    if (!cfg.diuOidcClientSecret || weakMarkers.some((m) => cfg.diuOidcClientSecret.includes(m))) {
      errors.push('DIU_OIDC_CLIENT_SECRET must be configured cleanly when DIU_OIDC_ENABLED=true.');
    }
    if (!cfg.diuOidcRedirectUri.startsWith('https://') || cfg.diuOidcRedirectUri.includes('example.invalid')) {
      errors.push('DIU_OIDC_REDIRECT_URI must be an HTTPS callback URL when DIU_OIDC_ENABLED=true.');
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}
