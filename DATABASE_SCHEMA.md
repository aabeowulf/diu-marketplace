# DIU Marketplace — Database Schema Documentation

## 1. Overview & D-16 Conformance

The database schema (`prisma/schema.prisma`) implements all **53 authoritative logical tables (`T01`–`T53`)** defined in `DIU_Marketplace_Complete_Data_Structure_ERD_Data_Dictionary_v1.0.docx`, preserving exact UUID primary keys, UTC timestamps (`TIMESTAMPTZ`), `NUMERIC(12,2)` monetary columns, foreign key constraints, and explicit data integrity checks (`DATA-001` through `DATA-030`).

Additional provisional and local-adapter tables are explicitly separated and prefixed so future governance review can approve or swap them cleanly.

---

## 2. Six Authoritative Schema Domains (T01–T53)

### Domain 1 — Identity & Eligibility (`T01`–`T08`)
- `T01` `account`: Core identity record (`id`, `displayName`, `accountStatus`, `preferredLocale`, MFA/auth linkage).
- `T02` `account_email`: Multi-email support with `diuVerified` / verified timestamps and institutional domain flags.
- `T03` `eligibility_profile`: Derived student verification summary (`VERIFIED`, `PENDING`, `INELIGIBLE`, `SUSPENDED`).
- `T04` `eligibility_case`: Applicant-initiated verification workflow cases (`INSTITUTIONAL_EMAIL`, `STUDENT_ID_DOCUMENT`, `MANUAL_REVIEW`).
- `T05` `eligibility_verification_check`: Automated/reviewer verification step results.
- `T06` `restricted_evidence_reference`: Private object references for ID cards/proof (isolated from public/applicant DTOs per `GAP-01`).
- `T07` `eligibility_review_note`: Internal moderator notes (`GAP-01` protected — never serialized to applicant endpoints).
- `T08` `eligibility_decision`: Formal immutable eligibility adjudication history.

### Domain 2 — Shop, Team & Lifecycle (`T09`–`T18`)
- `T09` `shop`: Core shop entity (`shopStatus`, canonical D-16 states `DRAFT`, `PUBLISHED`, `PAUSED`, `SUSPENDED`, `DELETION_PENDING`, `PERMANENTLY_DELETED`, `version`).
- `T10` `shop_profile`: Display title, tagline, narrative description, logo/banner media refs.
- `T11` `shop_slug_history`: Historical slugs redirecting safely to canonical active shop slugs.
- `T12` `shop_contact_channel`: Direct buyer-to-seller contact endpoints (`PHONE`, `WHATSAPP`, `MESSENGER`, `EMAIL`, `INSTAGRAM`).
- `T13` `shop_public_location`: Campus-first public pickup/meetup metadata (`campusZone`, `buildingOrArea`, `meetupNotes`; strictly forbids private residential apartment numbers per `DATA-012`).
- `T14` `shop_membership`: Team roles (`OWNER`, `MANAGER`, `EDITOR`) and membership status.
- `T15` `shop_invitation`: Role invitations with **server-derived** `expiresAt` (`GAP-06`, rejecting client timestamps).
- `T16` `shop_ownership_history`: Immutable ledger of shop ownership handoffs.
- `T17` `shop_lifecycle_event`: Audit log of `DRAFT` / `PUBLISHED` / `PAUSED` / `SUSPENDED` / `DELETION_PENDING` / `PERMANENTLY_DELETED` transitions (`GAP-20`).
- `T18` `shop_deletion_request`: Recoverable shop deletion requests with grace period & confirmation tracking.

### Domain 3 — Taxonomy, Catalogue & Revisions (`T19`–`T33`)
- `T19` `shop_category` & `T20` `shop_category_assignment`
- `T21` `product_category` & `T22` `product_category_attribute_def`
- `T23` `tag` & `T24` `product_tag_assignment`
- `T25` `product`: Logical product shell (linking to `shopId`, `currentRevisionId`, `productStatus`). **Zero inventory/stock/cart columns.**
- `T26` `product_revision`: Immutable/versioned submission (`DRAFT`, `PENDING_REVIEW`, `APPROVED`, `REJECTED`) carrying title, description, `pricingMode`, `fixedPriceBdt`, `minPriceBdt`, `maxPriceBdt` (`DATA-015` / `DATA-016` enforced).
- `T27` `product_attribute_value`: Typed EAV values bound to `product_revision`.
- `T28` `product_variant`: Variant options (`label`, `skuCode`, `priceDeltaBdt`, `isDefault`, `isActive`) — strictly excludes stock quantity.
- `T29` `product_media_attachment`: Ordered images bound to `product_revision`.
- `T30` `revision_moderation_decision`: Admin/reviewer approval or rejection decisions with reason codes.
- `T31` `published_shop_view`: Denormalized read-optimized public snapshot of `PUBLISHED` shops.
- `T32` `published_product_view`: Denormalized read-optimized public snapshot of `PUBLISHED` products + `APPROVED` revisions.
- `T33` `published_product_search_index`: Tokenized keyword search index for discovery queries.

### Domain 4 — Media & Asset Safety (`T34`–`T37`)
- `T34` `media_asset`: Quarantine bucket key, upload actor, detected MIME, SHA-256 checksum, `assetStatus` (`UPLOAD_INTENT`, `QUARANTINED`, `VALIDATING`, `SCANNING`, `PROCESSING`, `READY`, `REJECTED`, `FAILED`), `scanResult`.
- `T35` `media_processing_job`: Stage execution history (`VALIDATE`, `MALWARE_SCAN`, `DERIVATIVE_RENDER`).
- `T36` `media_derivative`: Safe resized/stripped public output derivatives (`THUMBNAIL`, `STANDARD`, `ORIGINAL_STRIPPED`).
- `T37` `media_quarantine_retention`: Quarantine retention & purge tracking metadata.

### Domain 5 — Trust, Administration & Policy (`T38`–`T46`)
- `T38` `admin_role` & `T39` `admin_role_assignment`: RBAC roles (`ELIGIBILITY_REVIEWER`, `TRUST_MODERATOR`, `POLICY_ADMIN`, `SUPER_ADMIN`).
- `T40` `platform_policy` & `T41` `platform_policy_version`: Dynamic platform governance policies & rate/threshold rules.
- `T42` `user_report`: Student reports against shops/products.
- `T43` `moderation_case`: Triage cases (`OPEN`, `IN_REVIEW`, `ACTION_TAKEN`, `CLOSED`).
- `T44` `moderation_action`: Enforcement actions (`WARN`, `HIDE`, `UNHIDE`, `SUSPEND_SHOP`, `UNSUSPEND_SHOP`, `DISMISS`).
- `T45` `moderation_appeal`: User/seller appeals against moderation decisions (`PENDING`, `UPHELD`, `OVERTURNED`).
- `T46` `audit_event`: Append-only security & administrative audit trail.

### Domain 6 — Operations, Notifications & Analytics (`T47`–`T53`)
- `T47` `notification_preference`: Per-account channel settings (`EMAIL`, `IN_APP`).
- `T48` `notification_message`: In-app/outbound user notifications with read timestamps.
- `T49` `outbox_event`: Transactional outbox for reliable async event processing (`PENDING`, `PROCESSED`, `FAILED`).
- `T50` `background_job`: Retryable background worker tasks & dead-letter/replay controls.
- `T51` `contact_click_event`: Aggregatable direct-contact click log (`PHONE`, `WHATSAPP`, `MESSENGER`, `EMAIL`, `INSTAGRAM`) without visitor tracking profiles.
- `T52` `shop_daily_metric`: Aggregated per-shop daily metrics (`contactClicks`, `productViews`).
- `T53` `product_daily_metric`: Aggregated per-product daily metrics (`contactClicks`, `productViews`).

---

## 3. Isolated Provisional & Local Adapter Models

Marked clearly in `prisma/schema.prisma`:
- `provisional_shop_ownership_transfer` (**GAP-02**): Isolated state-machine aggregate tracking multi-step `PENDING_ACCEPTANCE` -> `COMPLETED` / `CANCELLED` / `DECLINED` / `EXPIRED` ownership transfers before appending to `T16` (`shop_ownership_history`).
- `provisional_eligibility_clarification`: Applicant clarification messages attached to `T04` cases.
- `provisional_moderation_appeal_evidence`: Evidence attachments for `T45` appeals.
- `local_dev_account_credential`, `local_dev_auth_session`, `local_dev_email_verification`: Isolated local identity/session store replaceable by external DIU SSO/OAuth provider.

---

## 4. Migrations & Constraint Enforcement

1. `prisma/migrations/0001_initial_d16_schema/migration.sql`: Creates all PostgreSQL enums, 59 tables (53 D-16 + 6 isolated), primary keys, foreign keys, and lookup indexes.
2. `prisma/migrations/0002_d16_constraints_and_partial_indexes/migration.sql`: Enforces:
   - Single active primary email per account (partial unique index).
   - Single active `OWNER` per shop (partial unique index on `shop_membership`).
   - Pricing mode invariants `DATA-015` & `DATA-016` (`CHECK` constraints guaranteeing fixed prices only when `FIXED`, and `min <= max` only when `RANGE`).
   - Status/enum check constraints (`DATA-002`–`DATA-028`).
