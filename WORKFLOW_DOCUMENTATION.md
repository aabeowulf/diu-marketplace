# DIU Marketplace — Workflow Documentation (WF-01 to WF-17)

This document maps all 17 architectural workflows from `DIU_Marketplace_Workflow_Pipeline_Architecture_Specification_v1.0.docx` (D-17) to their implemented modules, database tables, and API endpoints.

---

## 1. Identity & Student Eligibility (`WF-01`, `WF-02`)

- **WF-01 Student Registration & Email Verification**:
  - `POST /api/v1/auth/register` -> creates `Account` (`T01`), `AccountEmail` (`T02`), `EligibilityProfile` (`T03`), local credential, and email verification challenge (`PENDING`), enqueuing `OutboxEvent` (`T49`).
  - `POST /api/v1/me/emails/{emailId}/verification/confirm` -> verifies institutional `@diu.edu.bd` / `@s.diu.edu.bd` address and triggers automatic eligibility re-evaluation.
- **WF-02 Eligibility Case Submission & Admin Adjudication**:
  - Student opens/clarifies case via `POST /api/v1/me/eligibility/cases` & `POST .../clarifications`.
  - Admin reviewers inspect `GET /api/v1/admin/eligibility/cases`, record checks (`.../checks`), and decide (`.../decision`: `ELIGIBLE` / `INELIGIBLE`), updating `EligibilityProfile` (`T03`), inserting `EligibilityDecision` (`T08`), writing `AuditEvent` (`T46`), and dispatching notifications (`T48`).
  - Reviewer-only `EligibilityReviewNote` (`T07`) and `RestrictedEvidenceReference.storageObjectRef` (`T06`) remain invisible to applicants (`GAP-01`).

---

## 2. Shop Lifecycle, Team & Ownership (`WF-03`, `WF-09`, `WF-10`, `WF-11`)

- **WF-03 Shop Creation, Publication & Lifecycle (`GAP-20`)**:
  - Eligible verified students create a `DRAFT` shop (`POST /api/v1/shops`), configure profile/contacts/public location (`PATCH .../manage/profile`, `POST .../contacts`, `PUT .../public-location`), upload verified logo/banner media (`READY`), and publish (`POST .../publish`) -> state `PUBLISHED` + updates `PublishedShopView` (`T31`).
  - Supports `POST .../pause` (`PAUSED`), `POST .../resume` (`PUBLISHED`), and `POST .../slug-change` (`ShopSlugHistory` `T11` recording redirects).
  - Canonical D-16 `ShopStatus` values (`DRAFT`, `PUBLISHED`, `PAUSED`, `SUSPENDED`, `DELETION_PENDING`, `PERMANENTLY_DELETED`) are enforced in `src/domain/shop/lifecycle.ts` without renaming `PUBLISHED` or removing `SUSPENDED`.
- **WF-09 Team Invitations & Role Management**:
  - Owners send role invitations (`MANAGER` / `EDITOR`) via `POST /api/v1/shops/{shopId}/invitations`. Expiry is computed **server-side** (`GAP-06`), rejecting client-provided `expiresAt`.
  - Invited students accept or decline via `/api/v1/me/invitations/{invitationId}/accept|decline`. Owners/Managers update or revoke roles via `/api/v1/shops/{shopId}/members/{membershipId}`.
- **WF-10 Ownership Transfer (`GAP-02` Isolated Aggregate)**:
  - Owner initiates transfer to an eligible shop member (`POST .../ownership-transfers`), creating `ShopOwnershipTransfer` (`PENDING_ACCEPTANCE`).
  - Target member accepts (`POST .../accept`), atomically swapping `OWNER`/`MANAGER` roles in `ShopMembership` (`T14`), recording immutable `ShopOwnershipHistory` (`T16`), writing `AuditEvent` (`T46`), and queueing outbox notifications.
- **WF-11 Recoverable Deletion & Restore**:
  - `POST .../deletion-requests` moves shop to `DELETION_PENDING` (`ShopDeletionRequest` `T18` with grace window) and hides public listings from `PublishedShopView` / `PublishedProductView`.
  - `POST .../restore` restores shop cleanly prior to permanent purge.

---

## 3. Media Safety & Product Catalogue (`WF-04`, `WF-05`, `WF-06`, `WF-07`)

- **WF-04 Fail-Closed Media Quarantine Pipeline (`src/domain/media/pipeline.ts`)**:
  - `POST /api/v1/media/upload-intents` -> returns signed capability `uploadToken` + `uploadUrl` and inserts `MediaAsset` (`UPLOAD_INTENT`).
  - `PUT /api/v1/media/quarantine-upload/{mediaId}` -> writes private bytes to quarantine storage (`QUARANTINED`).
  - `POST /api/v1/media/{mediaId}/complete` -> runs magic-byte signature validation (`VALIDATE`), malware check (`MALWARE_SCAN`), and derivative generation (`DERIVATIVE_RENDER`), transitioning to `READY` (or `REJECTED`/`503` fail-closed). Public `/public` endpoint returns `404` for every non-`READY` status.
- **WF-05 / WF-06 Product Authoring, Revision Approval & Publishing**:
  - Products carry `pricingMode` (`FIXED`, `RANGE`, `CONTACT_FOR_PRICE`) obeying `DATA-015` & `DATA-016`, variants (`ProductVariant` `T28` without stock counts), attributes, tags, and verified `READY` image attachments.
  - Submitting revisions (`POST .../revisions`) queues moderator review; moderators approve/reject (`POST .../approve|reject`).
  - Publishing (`POST .../publish`) materializes public snapshots in `PublishedProductView` (`T32`) & `PublishedProductSearchIndex` (`T33`).
- **WF-07 Direct Buyer-to-Seller Contact & Daily Analytics**:
  - Public storefront displays verified seller channels (`ContactSellerPanel.tsx`).
  - Clicking a contact channel calls `POST /api/v1/shops/{shopId}/contact-clicks`, incrementing `ContactClickEvent` (`T51`), `ShopDailyMetric` (`T52`), and `ProductDailyMetric` (`T53`) without building visitor tracking profiles.

---

## 4. Trust, Moderation, Notifications & Resilience (`WF-08`, `WF-12`–`WF-17`)

- **WF-08 Reports, Moderation Cases & Appeals**:
  - Students submit abuse/policy reports (`POST /api/v1/reports`) creating `UserReport` (`T42`) & `ModerationCase` (`T43`).
  - Trust moderators execute actions (`WARN`, `HIDE`, `UNHIDE`, `SUSPEND_SHOP`, `UNSUSPEND_SHOP`, `DISMISS`) updating live shop/product public visibility immediately.
  - Affected sellers file appeals (`POST /api/v1/reports/{reportId}/appeals`); moderators adjudicate (`POST /api/v1/admin/moderation/appeals/{appealId}/decision`), restoring hidden/suspended visibility when `OVERTURNED`.
- **WF-12 / WF-13 Notifications, Outbox & Background Jobs**:
  - Domain mutations append transactional `OutboxEvent` (`T49`) rows processed idempotently by `src/domain/outbox/worker.ts` (`npm run worker:outbox`), creating user `NotificationMessage` (`T48`) entries respecting `NotificationPreference` (`T47`).
  - Admins inspect and replay `BackgroundJob` (`T50`) tasks via `GET /api/v1/admin/jobs` and `POST /api/v1/admin/jobs/{jobId}/replay`.
- **WF-14 – WF-17 Optimistic Concurrency, Idempotency & Fail-Closed Degraded Modes**:
  - `If-Match` / `version` optimistic concurrency checks prevent stale overwrites (`409` / `412`).
  - `Idempotency-Key` guarantees safe retries on critical mutations.
  - Scanner outage (`MEDIA_SCANNER_MODE=unavailable`) fails closed on quarantine completion while keeping already-approved public media unaffected.
