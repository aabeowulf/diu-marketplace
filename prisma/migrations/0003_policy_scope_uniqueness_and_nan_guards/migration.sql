-- =============================================================================
-- Additive Migration 0003:
-- 1. Include scope_id in platform_policy uniqueness (with PostgreSQL 16
--    NULLS NOT DISTINCT so GLOBAL policies with NULL scope_id stay unique
--    while category-scoped policies can share versions across scope_id values).
-- 2. Reject PostgreSQL numeric 'NaN' in product base_price and product_variant
--    price_override CHECK constraints (DATA-015 / DATA-016).
-- Applied additively to preserve 0001/0002 migration checksums.
-- =============================================================================

DROP INDEX IF EXISTS "platform_policy_policy_key_scope_type_version_key";

CREATE UNIQUE INDEX IF NOT EXISTS "platform_policy_policy_key_scope_type_scope_id_version_key"
  ON "platform_policy"("policy_key", "scope_type", "scope_id", "version")
  NULLS NOT DISTINCT;

ALTER TABLE "product" DROP CONSTRAINT IF EXISTS "chk_product_price_mode";
ALTER TABLE "product"
  ADD CONSTRAINT "chk_product_price_mode"
  CHECK (
    (
      "pricing_mode" = 'FIXED_PRICE'
      AND "base_price" IS NOT NULL
      AND "base_price" > 0
      AND "base_price" <> 'NaN'::numeric
    )
    OR
    ("pricing_mode" = 'PRICE_ON_REQUEST' AND "base_price" IS NULL)
  );

ALTER TABLE "product_variant" DROP CONSTRAINT IF EXISTS "chk_product_variant_price_positive";
ALTER TABLE "product_variant"
  ADD CONSTRAINT "chk_product_variant_price_positive"
  CHECK (
    "price_override" IS NULL
    OR ("price_override" > 0 AND "price_override" <> 'NaN'::numeric)
  );
