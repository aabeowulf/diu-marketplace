export type ApiErrorCode =
  | 'AUTH_REQUIRED'
  | 'AUTH_EXPIRED'
  | 'SESSION_REVOKED'
  | 'MFA_REQUIRED'
  | 'STEP_UP_REQUIRED'
  | 'CSRF_INVALID'
  | 'FORBIDDEN'
  | 'SHOP_ROLE_REQUIRED'
  | 'ADMIN_CAPABILITY_REQUIRED'
  | 'RESOURCE_SCOPE_DENIED'
  | 'NOT_FOUND'
  | 'GONE'
  | 'SHOP_RECOVERY_EXPIRED'
  | 'ELIGIBILITY_REQUIRED'
  | 'ELIGIBILITY_PENDING'
  | 'ELIGIBILITY_EXPIRED'
  | 'ELIGIBILITY_REVIEW_REQUIRED'
  | 'BAD_REQUEST'
  | 'VALIDATION_FAILED'
  | 'INVALID_SLUG'
  | 'INVALID_PRICE_MODE'
  | 'INVALID_CATEGORY_ATTRIBUTES'
  | 'SHOP_NOT_ACTIVE'
  | 'SHOP_DELETION_PENDING'
  | 'SHOP_PAUSED'
  | 'SHOP_NOT_DISCOVERABLE'
  | 'PRODUCT_NOT_PUBLISHED'
  | 'VERSION_CONFLICT'
  | 'ETAG_MISMATCH'
  | 'PRECONDITION_REQUIRED'
  | 'REVISION_ALREADY_PENDING'
  | 'TRANSITION_ALREADY_COMPLETED'
  | 'IDEMPOTENCY_KEY_REQUIRED'
  | 'IDEMPOTENCY_KEY_REUSED'
  | 'SHOP_ALREADY_OWNED'
  | 'SLUG_TAKEN'
  | 'INVITATION_ALREADY_EXISTS'
  | 'TEAM_CAP_REACHED'
  | 'MEDIA_SCAN_PENDING'
  | 'MEDIA_REJECTED'
  | 'MEDIA_NOT_APPROVED'
  | 'UPLOAD_EXPIRED'
  | 'PAYLOAD_TOO_LARGE'
  | 'RATE_LIMITED'
  | 'INVITATION_COOLDOWN'
  | 'REPORT_RATE_LIMITED'
  | 'ELIGIBILITY_SOURCE_UNAVAILABLE'
  | 'MEDIA_SCANNER_UNAVAILABLE'
  | 'NOTIFICATION_PROVIDER_UNAVAILABLE'
  | 'JOB_NOT_REPLAYABLE'
  | 'JOB_ALREADY_RUNNING'
  | 'LEGAL_HOLD_ACTIVE'
  | 'CONFLICT'
  | 'INTERNAL_ERROR';

export interface ApiErrorDetail {
  path: string;
  code: string;
  message: string;
}

export class ApiException extends Error {
  public readonly status: number;
  public readonly code: ApiErrorCode;
  public readonly details: ApiErrorDetail[] | null;
  public readonly retryable: boolean;
  public readonly retryAfterSeconds?: number;

  constructor(opts: {
    status: number;
    code: ApiErrorCode;
    message: string;
    details?: ApiErrorDetail[] | null;
    retryable?: boolean;
    retryAfterSeconds?: number;
  }) {
    super(opts.message);
    this.status = opts.status;
    this.code = opts.code;
    this.details = opts.details ?? null;
    this.retryable = opts.retryable ?? opts.status >= 500;
    this.retryAfterSeconds = opts.retryAfterSeconds;
  }
}

export function serializeApiError(err: unknown, requestId: string): {
  status: number;
  body: {
    error: {
      code: string;
      message: string;
      details: ApiErrorDetail[] | null;
      retryable: boolean;
      requestId: string;
      timestamp: string;
    };
  };
  retryAfterSeconds?: number;
} {
  if (err instanceof ApiException) {
    return {
      status: err.status,
      retryAfterSeconds: err.retryAfterSeconds,
      body: {
        error: {
          code: err.code,
          message: err.message,
          details: err.details,
          retryable: err.retryable,
          requestId,
          timestamp: new Date().toISOString(),
        },
      },
    };
  }

  if (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 'P2002'
  ) {
    return {
      status: 409,
      body: {
        error: {
          code: 'CONFLICT',
          message: 'A conflicting resource record already exists.',
          details: null,
          retryable: false,
          requestId,
          timestamp: new Date().toISOString(),
        },
      },
    };
  }

  return {
    status: 500,
    body: {
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected server error occurred.',
        details: null,
        retryable: true,
        requestId,
        timestamp: new Date().toISOString(),
      },
    },
  };
}
