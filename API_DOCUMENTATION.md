# DIU Marketplace — API Documentation

All API routes are mounted under `/api/v1` and conform to `DIU_Marketplace_API_Contract_OpenAPI_v1.2-draft.yaml` (`GET /api/v1/openapi` serves the live specification).

---

## 1. Global Response & Error Envelope

- **Success**:
  ```json
  {
    "data": { ... },
    "meta": {
      "requestId": "uuid-or-header",
      "timestamp": "2026-12-03T00:00:00.000Z",
      "pagination": { "nextCursor": "...", "hasMore": true, "limit": 20 }
    }
  }
  ```
- **Error (RFC 7807 / D-18)**:
  ```json
  {
    "error": {
      "type": "/api/v1/errors/VALIDATION_FAILED",
      "title": "Validation Failed",
      "status": 422,
      "code": "VALIDATION_FAILED",
      "message": "...",
      "retryable": false,
      "requestId": "...",
      "details": []
    }
  }
  ```

---

## 2. Endpoint Domains (`89` Contract Operations + Support Routes)

### System & Contract Discovery
- `GET /api/v1/health` — Database connectivity and runtime status check.
- `GET /api/v1/openapi` — Serves `DIU_Marketplace_API_Contract_OpenAPI_v1.2-draft.yaml` as JSON/YAML.

### Domain A — Public Storefront & Discovery
- `GET /api/v1/shops`, `GET /api/v1/shops/{slug}`, `GET /api/v1/shops/{slug}/products`
- `GET /api/v1/products`, `GET /api/v1/products/{productId}`
- `GET /api/v1/categories/shops`, `GET /api/v1/categories/products`, `GET /api/v1/tags`

### Domain B — Authentication, Account, Emails & Student Eligibility
- `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/session`
- `POST /api/v1/auth/password-reset/request`, `POST /api/v1/auth/password-reset/confirm`
- `GET /api/v1/me`, `PATCH /api/v1/me`
- `GET /api/v1/me/emails`, `POST /api/v1/me/emails`, `POST /api/v1/me/emails/{emailId}/verification/resend`, `POST /api/v1/me/emails/{emailId}/verification/confirm`
- `GET /api/v1/me/eligibility`, `GET|POST /api/v1/me/eligibility/cases`, `GET /api/v1/me/eligibility/cases/{caseId}`, `POST /api/v1/me/eligibility/cases/{caseId}/clarifications`

### Domain C — Shop Management & Lifecycle
- `GET /api/v1/me/shops`, `POST /api/v1/shops`
- `GET /api/v1/shops/{shopId}/manage`, `PATCH /api/v1/shops/{shopId}/manage/profile`
- `POST /api/v1/shops/{shopId}/publish`, `POST .../pause`, `POST .../resume`
- `GET|POST /api/v1/shops/{shopId}/contacts`, `PATCH|DELETE /api/v1/shops/{shopId}/contacts/{contactId}`
- `PUT /api/v1/shops/{shopId}/public-location` (rejects private unit/apartment strings)
- `POST /api/v1/shops/{shopId}/slug-change`, `POST /api/v1/shops/{shopId}/deletion-requests`, `POST /api/v1/shops/{shopId}/restore`

### Domain D — Team Membership & Ownership Transfer
- `GET /api/v1/shops/{shopId}/members`, `PATCH|DELETE /api/v1/shops/{shopId}/members/{membershipId}`
- `GET|POST /api/v1/shops/{shopId}/invitations`, `DELETE /api/v1/shops/{shopId}/invitations/{invitationId}`
- `GET /api/v1/me/invitations`, `POST .../accept`, `POST .../decline`
- `GET|POST /api/v1/shops/{shopId}/ownership-transfers`, `POST .../{transferId}/accept`, `POST .../{transferId}/cancel` (**GAP-02** isolated workflow)

### Domain E — Product Authoring & Revisions
- `GET|POST /api/v1/shops/{shopId}/manage/products` (plus `/api/v1/shops/{shopId}/products/manage` compatibility route)
- `GET|PATCH /api/v1/shops/{shopId}/products/{productId}`
- `POST .../publish`, `POST .../unpublish`
- `GET|POST .../revisions`, `POST .../revisions/{revisionId}/approve`, `POST .../revisions/{revisionId}/reject`

### Domain F — Fail-Closed Media Pipeline
- `POST /api/v1/media/upload-intents`
- `PUT /api/v1/media/quarantine-upload/{mediaId}` (local quarantine sink)
- `POST /api/v1/media/{mediaId}/complete`, `GET|DELETE /api/v1/media/{mediaId}`, `GET /api/v1/media/{mediaId}/public` (`404` unless `assetStatus === 'READY'`)

### Domain G — Direct Contact & Privacy-Safe Analytics
- `POST /api/v1/shops/{shopId}/contact-clicks`
- `GET /api/v1/shops/{shopId}/analytics/summary`, `GET /api/v1/shops/{shopId}/analytics/products`

### Domain H — Notifications
- `GET /api/v1/me/notifications`, `POST .../{notificationId}/read`, `POST .../read-all`
- `GET|PATCH /api/v1/me/notification-preferences`

### Domain I — Moderation, Appeals, Policies, Audit & Jobs (Admin MFA Required)
- `POST /api/v1/reports`, `POST /api/v1/reports/{reportId}/appeals`
- `GET /api/v1/admin/moderation/cases`, `GET .../{caseId}`, `POST .../{caseId}/actions`, `POST .../{caseId}/close`
- `GET /api/v1/admin/moderation/appeals`, `POST .../{appealId}/decision`
- `GET /api/v1/admin/eligibility/cases`, `GET .../{caseId}`, `POST .../{caseId}/checks`, `POST .../{caseId}/decision`
- `GET /api/v1/admin/policies`, `PATCH /api/v1/admin/policies/{policyKey}`
- `GET /api/v1/admin/audit-events`, `GET /api/v1/admin/jobs`, `POST /api/v1/admin/jobs/{jobId}/replay`, `GET /api/v1/admin/analytics/platform`
- `GET|POST /api/v1/admin/roles`
