-- =============================================================================
-- D-16 Section 6 & 7: Partial Unique Indexes and Row CHECK Constraints
-- Enforces DATA-002 through DATA-028 at the PostgreSQL database boundary.
-- =============================================================================

-- DATA-002: At most one primary verified email per account
CREATE UNIQUE INDEX IF NOT EXISTS "uq_account_email_primary_verified"
  ON "account_email" ("account_id")
  WHERE "is_primary" = true AND "verification_status" = 'VERIFIED';

-- DATA-003: At most one current eligibility case per account
CREATE UNIQUE INDEX IF NOT EXISTS "uq_eligibility_case_current"
  ON "eligibility_case" ("account_id")
  WHERE "is_current" = true;

-- DATA-003: At most one open non-current re-verification case per account
CREATE UNIQUE INDEX IF NOT EXISTS "uq_eligibility_case_open_recheck"
  ON "eligibility_case" ("account_id")
  WHERE "is_current" = false AND "case_status" IN ('SUBMITTED', 'PENDING', 'EXCEPTION_REVIEW');

-- DATA-004: At most one active OWNER membership per shop
CREATE UNIQUE INDEX IF NOT EXISTS "uq_shop_membership_active_owner_per_shop"
  ON "shop_membership" ("shop_id")
  WHERE "shop_role" = 'OWNER' AND "membership_status" = 'ACTIVE';

-- DATA-005: At most one active OWNER membership per account (one owned shop invariant)
CREATE UNIQUE INDEX IF NOT EXISTS "uq_shop_membership_active_owner_per_account"
  ON "shop_membership" ("account_id")
  WHERE "shop_role" = 'OWNER' AND "membership_status" = 'ACTIVE';

-- DATA-006: At most one active membership row per (shop_id, account_id)
CREATE UNIQUE INDEX IF NOT EXISTS "uq_shop_membership_active_account_shop"
  ON "shop_membership" ("shop_id", "account_id")
  WHERE "membership_status" = 'ACTIVE';

-- DATA-007: At most one pending invitation per (shop_id, invited_account_id)
CREATE UNIQUE INDEX IF NOT EXISTS "uq_shop_invitation_pending_account"
  ON "shop_invitation" ("shop_id", "invited_account_id")
  WHERE "invitation_status" = 'PENDING' AND "invited_account_id" IS NOT NULL;

-- DATA-013: At most one current slug per shop
CREATE UNIQUE INDEX IF NOT EXISTS "uq_shop_slug_history_current"
  ON "shop_slug_history" ("shop_id")
  WHERE "is_current" = true;

-- DATA-015: Product price semantics (FIXED_PRICE > 0; PRICE_ON_REQUEST -> base_price IS NULL)
ALTER TABLE "product"
  ADD CONSTRAINT "chk_product_price_mode"
  CHECK (
    ("pricing_mode" = 'FIXED_PRICE' AND "base_price" IS NOT NULL AND "base_price" > 0)
    OR
    ("pricing_mode" = 'PRICE_ON_REQUEST' AND "base_price" IS NULL)
  );

-- DATA-016: Variant price override positive when present
ALTER TABLE "product_variant"
  ADD CONSTRAINT "chk_product_variant_price_positive"
  CHECK ("price_override" IS NULL OR "price_override" > 0);

-- DATA-017: At most one PENDING revision per product
CREATE UNIQUE INDEX IF NOT EXISTS "uq_product_revision_pending"
  ON "product_revision" ("product_id")
  WHERE "revision_status" = 'PENDING';

-- ProductMedia: At most one primary image per product
CREATE UNIQUE INDEX IF NOT EXISTS "uq_product_media_primary"
  ON "product_media" ("product_id")
  WHERE "is_primary" = true;

-- MediaAsset & MediaDerivative positive file sizes
ALTER TABLE "media_asset"
  ADD CONSTRAINT "chk_media_asset_size_positive" CHECK ("file_size_bytes" > 0);

ALTER TABLE "media_derivative"
  ADD CONSTRAINT "chk_media_derivative_size_positive" CHECK ("file_size_bytes" > 0);

-- DATA-020: ModerationReport & ModerationCase exactly-one-target invariant
ALTER TABLE "moderation_report"
  ADD CONSTRAINT "chk_moderation_report_exactly_one_target"
  CHECK (
    (CASE WHEN "target_shop_id" IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN "target_product_id" IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN "target_contact_method_id" IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN "target_media_asset_id" IS NOT NULL THEN 1 ELSE 0 END) = 1
  );

ALTER TABLE "moderation_case"
  ADD CONSTRAINT "chk_moderation_case_exactly_one_target"
  CHECK (
    (CASE WHEN "target_shop_id" IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN "target_product_id" IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN "target_contact_method_id" IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN "target_media_asset_id" IS NOT NULL THEN 1 ELSE 0 END) = 1
  );

-- DATA-021: At most one non-revoked assignment per (account_id, admin_role_id)
CREATE UNIQUE INDEX IF NOT EXISTS "uq_admin_role_assignment_active"
  ON "admin_role_assignment" ("account_id", "admin_role_id")
  WHERE "revoked_at" IS NULL;

-- DATA-028: AnalyticsEvent shape by event_type
ALTER TABLE "analytics_event"
  ADD CONSTRAINT "chk_analytics_event_shape"
  CHECK (
    ("event_type" = 'SHOP_VIEW' AND "product_id" IS NULL AND "contact_method_id" IS NULL)
    OR ("event_type" = 'PRODUCT_VIEW' AND "product_id" IS NOT NULL AND "contact_method_id" IS NULL)
    OR ("event_type" = 'CONTACT_CLICK' AND "contact_method_id" IS NOT NULL)
  );

-- Daily aggregate non-negative counters
ALTER TABLE "shop_daily_aggregate"
  ADD CONSTRAINT "chk_shop_daily_aggregate_non_negative"
  CHECK ("shop_view_count" >= 0 AND "product_view_count" >= 0 AND "contact_click_count" >= 0);

ALTER TABLE "product_daily_aggregate"
  ADD CONSTRAINT "chk_product_daily_aggregate_non_negative"
  CHECK ("product_view_count" >= 0 AND "contact_click_count" >= 0);

-- JobExecution non-negative attempt count
ALTER TABLE "job_execution"
  ADD CONSTRAINT "chk_job_execution_attempt_non_negative"
  CHECK ("attempt_count" >= 0);

-- PROVISIONAL (GAP-02): At most one PENDING ownership transfer per shop
CREATE UNIQUE INDEX IF NOT EXISTS "uq_provisional_ownership_transfer_pending"
  ON "provisional_shop_ownership_transfer" ("shop_id")
  WHERE "transfer_status" = 'PENDING';
