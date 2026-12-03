-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "AccountStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'CLOSED');

-- CreateEnum
CREATE TYPE "EmailVerificationStatus" AS ENUM ('PENDING', 'VERIFIED', 'REVOKED');

-- CreateEnum
CREATE TYPE "EligibilityCaseStatus" AS ENUM ('SUBMITTED', 'PENDING', 'EXCEPTION_REVIEW', 'ELIGIBLE', 'INELIGIBLE', 'EXPIRED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "VerificationRoute" AS ENUM ('INSTITUTIONAL_EMAIL', 'AUTHORIZED_INTEGRATION', 'MANUAL_EXCEPTION');

-- CreateEnum
CREATE TYPE "EligibilityCheckMethod" AS ENUM ('EMAIL_DOMAIN', 'AUTHORIZED_SOURCE', 'MANUAL_REVIEW');

-- CreateEnum
CREATE TYPE "EligibilityCheckResult" AS ENUM ('MATCH', 'NO_MATCH', 'UNAVAILABLE', 'INCONCLUSIVE');

-- CreateEnum
CREATE TYPE "EligibilityDecisionValue" AS ENUM ('ELIGIBLE', 'INELIGIBLE', 'NEEDS_MORE_INFORMATION', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ShopStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'PAUSED', 'SUSPENDED', 'DELETION_PENDING', 'PERMANENTLY_DELETED');

-- CreateEnum
CREATE TYPE "ShopRole" AS ENUM ('OWNER', 'MANAGER', 'EDITOR');

-- CreateEnum
CREATE TYPE "MembershipStatus" AS ENUM ('ACTIVE', 'REMOVED', 'TRANSFERRED_OUT');

-- CreateEnum
CREATE TYPE "InvitationRole" AS ENUM ('MANAGER', 'EDITOR');

-- CreateEnum
CREATE TYPE "InvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED', 'REVOKED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "OwnershipTransferStatus" AS ENUM ('PENDING', 'ACCEPTED', 'COMPLETED', 'CANCELLED', 'EXPIRED', 'REJECTED');

-- CreateEnum
CREATE TYPE "TransitionTriggerType" AS ENUM ('GRADUATION', 'INELIGIBILITY', 'OTHER_APPROVED');

-- CreateEnum
CREATE TYPE "TransitionStatus" AS ENUM ('OPEN', 'TRANSFERRED', 'EXTENDED', 'PAUSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SlugStatus" AS ENUM ('CURRENT', 'REDIRECT', 'RESERVED');

-- CreateEnum
CREATE TYPE "ContactChannelType" AS ENUM ('WHATSAPP', 'MESSENGER', 'INSTAGRAM', 'EMAIL', 'PHONE', 'WEBSITE');

-- CreateEnum
CREATE TYPE "ContactValidationStatus" AS ENUM ('PENDING', 'VALID', 'INVALID', 'REVOKED');

-- CreateEnum
CREATE TYPE "PublicLocationKind" AS ENUM ('ONLINE_ONLY', 'CAMPUS_AREA', 'PUBLIC_PICKUP_LANDMARK');

-- CreateEnum
CREATE TYPE "TaxonomyStatus" AS ENUM ('ACTIVE', 'RETIRED');

-- CreateEnum
CREATE TYPE "AttributeValueType" AS ENUM ('TEXT', 'NUMBER', 'BOOLEAN', 'ENUM', 'JSON');

-- CreateEnum
CREATE TYPE "PricingMode" AS ENUM ('FIXED_PRICE', 'PRICE_ON_REQUEST');

-- CreateEnum
CREATE TYPE "AvailabilityStatus" AS ENUM ('AVAILABLE', 'UNAVAILABLE', 'SEASONAL', 'CONTACT_FOR_AVAILABILITY');

-- CreateEnum
CREATE TYPE "ProductStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "RevisionStatus" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "MediaAssetStatus" AS ENUM ('UPLOADED', 'QUARANTINED', 'SCANNING', 'PROCESSING', 'READY', 'REJECTED', 'DELETION_PENDING', 'DELETED');

-- CreateEnum
CREATE TYPE "MediaScanResult" AS ENUM ('PENDING', 'CLEAN', 'MALICIOUS', 'ERROR');

-- CreateEnum
CREATE TYPE "MediaDerivativeKind" AS ENUM ('THUMBNAIL', 'CARD', 'DETAIL', 'OPTIMIZED_ORIGINAL');

-- CreateEnum
CREATE TYPE "MediaPipelineStage" AS ENUM ('VALIDATE', 'MALWARE_SCAN', 'REENCODE', 'DERIVE', 'PUBLISH', 'DELETE');

-- CreateEnum
CREATE TYPE "MediaProcessingStatus" AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'REJECTED');

-- CreateEnum
CREATE TYPE "MediaAccessAction" AS ENUM ('VIEW', 'DOWNLOAD', 'SCAN', 'TRANSFORM', 'DELETE');

-- CreateEnum
CREATE TYPE "ReportStatus" AS ENUM ('RECEIVED', 'LINKED_TO_CASE', 'DUPLICATE', 'DISMISSED');

-- CreateEnum
CREATE TYPE "ModerationCaseStatus" AS ENUM ('QUEUED', 'IN_REVIEW', 'ACTIONED', 'DISMISSED', 'ESCALATED', 'APPEALED', 'CLOSED');

-- CreateEnum
CREATE TYPE "ModerationPriority" AS ENUM ('S0', 'S1', 'S2', 'S3');

-- CreateEnum
CREATE TYPE "ModerationActionType" AS ENUM ('HIDE', 'RESTRICT', 'REMOVE', 'RESTORE', 'WARN', 'REQUEST_INFORMATION', 'ESCALATE');

-- CreateEnum
CREATE TYPE "AppealStatus" AS ENUM ('SUBMITTED', 'IN_REVIEW', 'UPHELD', 'OVERTURNED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "PolicyScopeType" AS ENUM ('GLOBAL', 'SHOP_CATEGORY', 'PRODUCT_CATEGORY');

-- CreateEnum
CREATE TYPE "AuditActorType" AS ENUM ('ACCOUNT', 'SYSTEM');

-- CreateEnum
CREATE TYPE "AuditOutcome" AS ENUM ('SUCCESS', 'DENIED', 'FAILED');

-- CreateEnum
CREATE TYPE "OutboxDeliveryStatus" AS ENUM ('PENDING', 'DISPATCHED', 'FAILED', 'DEAD_LETTERED');

-- CreateEnum
CREATE TYPE "JobExecutionStatus" AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'RETRY_WAIT', 'FAILED', 'DEAD_LETTERED');

-- CreateEnum
CREATE TYPE "JobAttemptStatus" AS ENUM ('STARTED', 'SUCCEEDED', 'FAILED', 'TIMED_OUT');

-- CreateEnum
CREATE TYPE "NotificationChannelType" AS ENUM ('EMAIL', 'IN_APP', 'PUSH');

-- CreateEnum
CREATE TYPE "NotificationStatus" AS ENUM ('QUEUED', 'SENT', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "NotificationDeliveryStatus" AS ENUM ('QUEUED', 'ACCEPTED', 'DELIVERED', 'BOUNCED', 'FAILED');

-- CreateEnum
CREATE TYPE "AnalyticsEventType" AS ENUM ('SHOP_VIEW', 'PRODUCT_VIEW', 'CONTACT_CLICK');

-- CreateEnum
CREATE TYPE "TrafficClass" AS ENUM ('HUMAN_LIKELY', 'BOT', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "AnalyticsAggregationStatus" AS ENUM ('PENDING', 'AGGREGATED', 'EXCLUDED');

-- CreateTable
CREATE TABLE "account" (
    "id" UUID NOT NULL,
    "display_name" VARCHAR(120) NOT NULL,
    "account_status" "AccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "preferred_locale" VARCHAR(20) DEFAULT 'en',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "closed_at" TIMESTAMPTZ(6),

    CONSTRAINT "account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "account_email" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "email_original" VARCHAR(254) NOT NULL,
    "email_normalized" VARCHAR(254) NOT NULL,
    "verification_status" "EmailVerificationStatus" NOT NULL DEFAULT 'PENDING',
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "verified_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "account_email_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "external_identity_link" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "provider_key" VARCHAR(80) NOT NULL,
    "provider_subject" VARCHAR(255) NOT NULL,
    "linked_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),

    CONSTRAINT "external_identity_link_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eligibility_case" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "case_status" "EligibilityCaseStatus" NOT NULL DEFAULT 'SUBMITTED',
    "is_current" BOOLEAN NOT NULL DEFAULT false,
    "verification_route" "VerificationRoute" NOT NULL,
    "source_reference" VARCHAR(255),
    "opened_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "valid_from" TIMESTAMPTZ(6),
    "valid_until" TIMESTAMPTZ(6),
    "next_recheck_at" TIMESTAMPTZ(6),
    "closed_at" TIMESTAMPTZ(6),

    CONSTRAINT "eligibility_case_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eligibility_check" (
    "id" UUID NOT NULL,
    "eligibility_case_id" UUID NOT NULL,
    "check_method" "EligibilityCheckMethod" NOT NULL,
    "check_result" "EligibilityCheckResult" NOT NULL,
    "source_checked_at" TIMESTAMPTZ(6) NOT NULL,
    "source_result_code" VARCHAR(100),
    "checked_by_account_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "eligibility_check_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eligibility_decision" (
    "id" UUID NOT NULL,
    "eligibility_case_id" UUID NOT NULL,
    "decision" "EligibilityDecisionValue" NOT NULL,
    "decision_reason_code" VARCHAR(80) NOT NULL,
    "decision_note_ref" VARCHAR(255),
    "decided_by_account_id" UUID,
    "decided_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effective_until" TIMESTAMPTZ(6),

    CONSTRAINT "eligibility_decision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "restricted_evidence_reference" (
    "id" UUID NOT NULL,
    "eligibility_case_id" UUID NOT NULL,
    "storage_object_ref" VARCHAR(500) NOT NULL,
    "evidence_type" VARCHAR(80) NOT NULL,
    "content_hash" CHAR(64),
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_at" TIMESTAMPTZ(6),
    "purge_after" TIMESTAMPTZ(6),
    "purged_at" TIMESTAMPTZ(6),

    CONSTRAINT "restricted_evidence_reference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eligibility_review_note" (
    "id" UUID NOT NULL,
    "eligibility_case_id" UUID NOT NULL,
    "author_account_id" UUID NOT NULL,
    "note_text" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "redacted_at" TIMESTAMPTZ(6),

    CONSTRAINT "eligibility_review_note_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop" (
    "id" UUID NOT NULL,
    "primary_category_id" UUID,
    "shop_status" "ShopStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_account_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "published_at" TIMESTAMPTZ(6),
    "paused_at" TIMESTAMPTZ(6),
    "deletion_requested_at" TIMESTAMPTZ(6),
    "recovery_deadline_at" TIMESTAMPTZ(6),
    "permanently_deleted_at" TIMESTAMPTZ(6),
    "row_version" BIGINT NOT NULL DEFAULT 1,

    CONSTRAINT "shop_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_profile" (
    "shop_id" UUID NOT NULL,
    "display_name" VARCHAR(120) NOT NULL,
    "tagline" VARCHAR(160),
    "description" TEXT,
    "content_language_code" VARCHAR(35) DEFAULT 'en',
    "logo_media_asset_id" UUID,
    "cover_media_asset_id" UUID,
    "brand_color" CHAR(7),
    "public_sections_config" JSONB NOT NULL DEFAULT '{}',
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "shop_profile_pkey" PRIMARY KEY ("shop_id")
);

-- CreateTable
CREATE TABLE "shop_membership" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "shop_role" "ShopRole" NOT NULL,
    "membership_status" "MembershipStatus" NOT NULL DEFAULT 'ACTIVE',
    "joined_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMPTZ(6),
    "created_by_account_id" UUID NOT NULL,

    CONSTRAINT "shop_membership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_invitation" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "invited_account_id" UUID,
    "invited_email_hash" CHAR(64),
    "invited_by_account_id" UUID NOT NULL,
    "invitation_token_hash" CHAR(64) NOT NULL,
    "invited_role" "InvitationRole" NOT NULL,
    "invitation_status" "InvitationStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "responded_at" TIMESTAMPTZ(6),

    CONSTRAINT "shop_invitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_ownership_history" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "previous_owner_account_id" UUID,
    "new_owner_account_id" UUID NOT NULL,
    "initiated_by_account_id" UUID NOT NULL,
    "effective_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason_code" VARCHAR(80) NOT NULL,

    CONSTRAINT "shop_ownership_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "owner_eligibility_transition" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "owner_account_id" UUID NOT NULL,
    "trigger_type" "TransitionTriggerType" NOT NULL,
    "trigger_source" VARCHAR(100) NOT NULL,
    "triggered_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "grace_deadline_at" TIMESTAMPTZ(6) NOT NULL,
    "transition_status" "TransitionStatus" NOT NULL DEFAULT 'OPEN',
    "resolved_at" TIMESTAMPTZ(6),
    "resolution_reason" VARCHAR(100),

    CONSTRAINT "owner_eligibility_transition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_lifecycle_event" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "from_status" VARCHAR(40),
    "to_status" VARCHAR(40) NOT NULL,
    "actor_account_id" UUID,
    "reason_code" VARCHAR(80) NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "correlation_id" UUID,

    CONSTRAINT "shop_lifecycle_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_slug_history" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "normalized_slug" VARCHAR(80) NOT NULL,
    "slug_status" "SlugStatus" NOT NULL DEFAULT 'CURRENT',
    "redirect_to_slug_id" UUID,
    "is_current" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "released_at" TIMESTAMPTZ(6),

    CONSTRAINT "shop_slug_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_contact_method" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "channel_type" "ContactChannelType" NOT NULL,
    "display_label" VARCHAR(80),
    "destination_input" VARCHAR(500) NOT NULL,
    "destination_normalized" VARCHAR(500) NOT NULL,
    "validation_status" "ContactValidationStatus" NOT NULL DEFAULT 'VALID',
    "is_public" BOOLEAN NOT NULL DEFAULT true,
    "display_order" SMALLINT NOT NULL DEFAULT 0,
    "validated_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_contact_method_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_public_location" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "location_kind" "PublicLocationKind" NOT NULL,
    "public_label" VARCHAR(160),
    "is_visible" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "shop_public_location_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_category" (
    "id" UUID NOT NULL,
    "parent_category_id" UUID,
    "category_key" VARCHAR(80) NOT NULL,
    "name_en" VARCHAR(120) NOT NULL,
    "name_bn" VARCHAR(120),
    "category_status" "TaxonomyStatus" NOT NULL DEFAULT 'ACTIVE',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_secondary_category" (
    "shop_id" UUID NOT NULL,
    "shop_category_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_secondary_category_pkey" PRIMARY KEY ("shop_id","shop_category_id")
);

-- CreateTable
CREATE TABLE "product_category" (
    "id" UUID NOT NULL,
    "parent_category_id" UUID,
    "category_key" VARCHAR(80) NOT NULL,
    "name_en" VARCHAR(120) NOT NULL,
    "name_bn" VARCHAR(120),
    "category_status" "TaxonomyStatus" NOT NULL DEFAULT 'ACTIVE',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_attribute_definition" (
    "id" UUID NOT NULL,
    "product_category_id" UUID NOT NULL,
    "attribute_key" VARCHAR(80) NOT NULL,
    "label_en" VARCHAR(120) NOT NULL,
    "label_bn" VARCHAR(120),
    "value_type" "AttributeValueType" NOT NULL,
    "is_required" BOOLEAN NOT NULL DEFAULT false,
    "validation_config" JSONB,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "product_attribute_definition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_tag" (
    "id" UUID NOT NULL,
    "tag_key" VARCHAR(80) NOT NULL,
    "name_en" VARCHAR(100) NOT NULL,
    "name_bn" VARCHAR(100),
    "tag_status" "TaxonomyStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_tag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_tag_assignment" (
    "product_id" UUID NOT NULL,
    "product_tag_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_tag_assignment_pkey" PRIMARY KEY ("product_id","product_tag_id")
);

-- CreateTable
CREATE TABLE "product" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "product_category_id" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "short_description" VARCHAR(280) NOT NULL,
    "content_language_code" VARCHAR(35) DEFAULT 'en',
    "description" TEXT,
    "pricing_mode" "PricingMode" NOT NULL,
    "base_price" DECIMAL(12,2),
    "currency_code" CHAR(3) NOT NULL DEFAULT 'BDT',
    "availability_status" "AvailabilityStatus" NOT NULL DEFAULT 'AVAILABLE',
    "product_status" "ProductStatus" NOT NULL DEFAULT 'DRAFT',
    "published_version" INTEGER NOT NULL DEFAULT 0,
    "published_at" TIMESTAMPTZ(6),
    "archived_at" TIMESTAMPTZ(6),
    "created_by_account_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" BIGINT NOT NULL DEFAULT 1,

    CONSTRAINT "product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_variant" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "variant_label" VARCHAR(120) NOT NULL,
    "option_values" JSONB NOT NULL,
    "price_override" DECIMAL(12,2),
    "display_order" SMALLINT NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_variant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_attribute_value" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "attribute_definition_id" UUID NOT NULL,
    "value_text" TEXT,
    "value_number" DECIMAL(18,4),
    "value_boolean" BOOLEAN,
    "value_json" JSONB,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "product_attribute_value_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_revision" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "submitted_by_account_id" UUID NOT NULL,
    "base_published_version" INTEGER NOT NULL,
    "payload_schema_version" INTEGER NOT NULL DEFAULT 1,
    "proposed_snapshot" JSONB NOT NULL,
    "revision_status" "RevisionStatus" NOT NULL DEFAULT 'PENDING',
    "submitted_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
    "decided_by_account_id" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "decision_reason" VARCHAR(500),
    "resulting_published_version" INTEGER,

    CONSTRAINT "product_revision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_asset" (
    "id" UUID NOT NULL,
    "uploaded_by_account_id" UUID NOT NULL,
    "shop_id" UUID,
    "storage_provider_key" VARCHAR(80) NOT NULL,
    "bucket_key" VARCHAR(500) NOT NULL,
    "original_filename" VARCHAR(255),
    "declared_mime_type" VARCHAR(120),
    "detected_mime_type" VARCHAR(120),
    "file_size_bytes" BIGINT NOT NULL,
    "sha256_checksum" CHAR(64) NOT NULL,
    "width_px" INTEGER,
    "height_px" INTEGER,
    "asset_status" "MediaAssetStatus" NOT NULL DEFAULT 'QUARANTINED',
    "scan_result" "MediaScanResult" DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approved_at" TIMESTAMPTZ(6),
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "media_asset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_derivative" (
    "id" UUID NOT NULL,
    "media_asset_id" UUID NOT NULL,
    "derivative_kind" "MediaDerivativeKind" NOT NULL,
    "storage_object_key" VARCHAR(500) NOT NULL,
    "mime_type" VARCHAR(120) NOT NULL,
    "file_size_bytes" BIGINT NOT NULL,
    "width_px" INTEGER NOT NULL,
    "height_px" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_derivative_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_processing_job" (
    "id" UUID NOT NULL,
    "media_asset_id" UUID NOT NULL,
    "job_execution_id" UUID,
    "pipeline_stage" "MediaPipelineStage" NOT NULL,
    "processing_status" "MediaProcessingStatus" NOT NULL DEFAULT 'QUEUED',
    "scanner_name" VARCHAR(120),
    "scanner_signature_version" VARCHAR(120),
    "started_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "failure_code" VARCHAR(100),

    CONSTRAINT "media_processing_job_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_access_event" (
    "id" UUID NOT NULL,
    "media_asset_id" UUID NOT NULL,
    "actor_account_id" UUID,
    "access_purpose" VARCHAR(80) NOT NULL,
    "access_action" "MediaAccessAction" NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "correlation_id" UUID,

    CONSTRAINT "media_access_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_media" (
    "product_id" UUID NOT NULL,
    "media_asset_id" UUID NOT NULL,
    "display_order" SMALLINT NOT NULL DEFAULT 0,
    "alt_text" VARCHAR(180) NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_media_pkey" PRIMARY KEY ("product_id","media_asset_id")
);

-- CreateTable
CREATE TABLE "moderation_report" (
    "id" UUID NOT NULL,
    "reporter_account_id" UUID,
    "moderation_case_id" UUID,
    "target_shop_id" UUID,
    "target_product_id" UUID,
    "target_contact_method_id" UUID,
    "target_media_asset_id" UUID,
    "report_reason_code" VARCHAR(80) NOT NULL,
    "report_details" TEXT,
    "report_status" "ReportStatus" NOT NULL DEFAULT 'RECEIVED',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "moderation_report_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "moderation_case" (
    "id" UUID NOT NULL,
    "target_shop_id" UUID,
    "target_product_id" UUID,
    "target_contact_method_id" UUID,
    "target_media_asset_id" UUID,
    "assigned_admin_account_id" UUID,
    "case_status" "ModerationCaseStatus" NOT NULL DEFAULT 'QUEUED',
    "priority" "ModerationPriority" NOT NULL DEFAULT 'S2',
    "opened_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMPTZ(6),

    CONSTRAINT "moderation_case_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "moderation_action" (
    "id" UUID NOT NULL,
    "moderation_case_id" UUID NOT NULL,
    "admin_account_id" UUID NOT NULL,
    "action_type" "ModerationActionType" NOT NULL,
    "reason_code" VARCHAR(80) NOT NULL,
    "action_note" TEXT,
    "effective_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6),

    CONSTRAINT "moderation_action_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "moderation_appeal" (
    "id" UUID NOT NULL,
    "moderation_case_id" UUID NOT NULL,
    "appellant_account_id" UUID NOT NULL,
    "appeal_reason" TEXT NOT NULL,
    "appeal_status" "AppealStatus" NOT NULL DEFAULT 'SUBMITTED',
    "reviewed_by_account_id" UUID,
    "decision_reason" VARCHAR(500),
    "submitted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_at" TIMESTAMPTZ(6),

    CONSTRAINT "moderation_appeal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_role" (
    "id" UUID NOT NULL,
    "role_key" VARCHAR(60) NOT NULL,
    "role_name" VARCHAR(120) NOT NULL,
    "is_privileged" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "admin_role_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_permission" (
    "id" UUID NOT NULL,
    "permission_key" VARCHAR(100) NOT NULL,
    "description" VARCHAR(255) NOT NULL,
    "resource_scope" VARCHAR(60) NOT NULL,

    CONSTRAINT "admin_permission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_role_permission" (
    "admin_role_id" UUID NOT NULL,
    "admin_permission_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_role_permission_pkey" PRIMARY KEY ("admin_role_id","admin_permission_id")
);

-- CreateTable
CREATE TABLE "admin_role_assignment" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "admin_role_id" UUID NOT NULL,
    "assigned_by_account_id" UUID NOT NULL,
    "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "valid_until" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),

    CONSTRAINT "admin_role_assignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_policy" (
    "id" UUID NOT NULL,
    "policy_key" VARCHAR(100) NOT NULL,
    "scope_type" "PolicyScopeType" NOT NULL DEFAULT 'GLOBAL',
    "scope_id" UUID,
    "policy_value" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "effective_from" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effective_until" TIMESTAMPTZ(6),
    "updated_by_account_id" UUID NOT NULL,

    CONSTRAINT "platform_policy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_event" (
    "id" UUID NOT NULL,
    "actor_type" "AuditActorType" NOT NULL,
    "actor_account_id" UUID,
    "actor_role_snapshot" VARCHAR(80),
    "action_key" VARCHAR(120) NOT NULL,
    "target_type" VARCHAR(80) NOT NULL,
    "target_id" UUID,
    "reason_code" VARCHAR(80),
    "outcome" "AuditOutcome" NOT NULL DEFAULT 'SUCCESS',
    "correlation_id" UUID,
    "event_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "redacted_metadata" JSONB,

    CONSTRAINT "audit_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbox_event" (
    "id" UUID NOT NULL,
    "event_key" UUID NOT NULL,
    "aggregate_type" VARCHAR(80) NOT NULL,
    "aggregate_id" UUID NOT NULL,
    "event_type" VARCHAR(120) NOT NULL,
    "payload_version" INTEGER NOT NULL DEFAULT 1,
    "payload_minimal" JSONB NOT NULL,
    "delivery_status" "OutboxDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dispatched_at" TIMESTAMPTZ(6),

    CONSTRAINT "outbox_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_execution" (
    "id" UUID NOT NULL,
    "outbox_event_id" UUID,
    "job_type" VARCHAR(100) NOT NULL,
    "idempotency_key" VARCHAR(180) NOT NULL,
    "job_status" "JobExecutionStatus" NOT NULL DEFAULT 'QUEUED',
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "scheduled_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "last_error_code" VARCHAR(100),

    CONSTRAINT "job_execution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_execution_attempt" (
    "id" UUID NOT NULL,
    "job_execution_id" UUID NOT NULL,
    "attempt_number" SMALLINT NOT NULL,
    "worker_identity" VARCHAR(120),
    "attempt_status" "JobAttemptStatus" NOT NULL,
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(6),
    "error_code" VARCHAR(100),

    CONSTRAINT "job_execution_attempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preference" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "notification_type" VARCHAR(100) NOT NULL,
    "channel_type" "NotificationChannelType" NOT NULL,
    "is_enabled" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "notification_preference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification" (
    "id" UUID NOT NULL,
    "recipient_account_id" UUID NOT NULL,
    "notification_type" VARCHAR(100) NOT NULL,
    "channel_type" "NotificationChannelType" NOT NULL,
    "template_key" VARCHAR(100) NOT NULL,
    "related_entity_type" VARCHAR(80),
    "related_entity_id" UUID,
    "notification_status" "NotificationStatus" NOT NULL DEFAULT 'QUEUED',
    "safe_title" VARCHAR(160),
    "safe_body" VARCHAR(500),
    "read_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(6),

    CONSTRAINT "notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_delivery" (
    "id" UUID NOT NULL,
    "notification_id" UUID NOT NULL,
    "provider_key" VARCHAR(80) NOT NULL,
    "provider_message_ref" VARCHAR(255),
    "delivery_status" "NotificationDeliveryStatus" NOT NULL DEFAULT 'QUEUED',
    "attempt_number" SMALLINT NOT NULL DEFAULT 1,
    "attempted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "failure_code" VARCHAR(100),

    CONSTRAINT "notification_delivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "api_idempotency_record" (
    "id" UUID NOT NULL,
    "account_id" UUID,
    "operation_key" VARCHAR(160) NOT NULL,
    "idempotency_key_hash" CHAR(64) NOT NULL,
    "request_fingerprint" CHAR(64) NOT NULL,
    "result_resource_type" VARCHAR(80),
    "result_resource_id" UUID,
    "response_status_code" SMALLINT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "api_idempotency_record_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analytics_event" (
    "id" UUID NOT NULL,
    "event_type" "AnalyticsEventType" NOT NULL,
    "shop_id" UUID NOT NULL,
    "product_id" UUID,
    "contact_method_id" UUID,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "event_day" DATE NOT NULL,
    "traffic_class" "TrafficClass" NOT NULL DEFAULT 'HUMAN_LIKELY',
    "aggregation_status" "AnalyticsAggregationStatus" NOT NULL DEFAULT 'PENDING',
    "expires_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "analytics_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_daily_aggregate" (
    "shop_id" UUID NOT NULL,
    "metric_day" DATE NOT NULL,
    "shop_view_count" BIGINT NOT NULL DEFAULT 0,
    "product_view_count" BIGINT NOT NULL DEFAULT 0,
    "contact_click_count" BIGINT NOT NULL DEFAULT 0,
    "aggregation_version" INTEGER NOT NULL DEFAULT 1,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "shop_daily_aggregate_pkey" PRIMARY KEY ("shop_id","metric_day")
);

-- CreateTable
CREATE TABLE "product_daily_aggregate" (
    "product_id" UUID NOT NULL,
    "metric_day" DATE NOT NULL,
    "product_view_count" BIGINT NOT NULL DEFAULT 0,
    "contact_click_count" BIGINT NOT NULL DEFAULT 0,
    "aggregation_version" INTEGER NOT NULL DEFAULT 1,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "product_daily_aggregate_pkey" PRIMARY KEY ("product_id","metric_day")
);

-- CreateTable
CREATE TABLE "provisional_shop_ownership_transfer" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "initiator_account_id" UUID NOT NULL,
    "target_account_id" UUID NOT NULL,
    "target_membership_id" UUID,
    "transfer_status" "OwnershipTransferStatus" NOT NULL DEFAULT 'PENDING',
    "note" VARCHAR(500),
    "cancel_reason" VARCHAR(500),
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" BIGINT NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "responded_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),

    CONSTRAINT "provisional_shop_ownership_transfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provisional_eligibility_clarification" (
    "id" UUID NOT NULL,
    "eligibility_case_id" UUID NOT NULL,
    "author_account_id" UUID NOT NULL,
    "message_text" TEXT NOT NULL,
    "evidence_ref_tokens" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "provisional_eligibility_clarification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provisional_moderation_appeal_evidence" (
    "id" UUID NOT NULL,
    "moderation_appeal_id" UUID NOT NULL,
    "evidence_ref_token" VARCHAR(255) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "provisional_moderation_appeal_evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_adapter_local_credential" (
    "account_id" UUID NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "mfa_enabled" BOOLEAN NOT NULL DEFAULT false,
    "mfa_totp_secret_ref" VARCHAR(255),
    "password_reset_hash" CHAR(64),
    "password_reset_expires" TIMESTAMPTZ(6),
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "auth_adapter_local_credential_pkey" PRIMARY KEY ("account_id")
);

-- CreateTable
CREATE TABLE "auth_adapter_session" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "csrf_token_hash" CHAR(64) NOT NULL,
    "client_type" VARCHAR(20) NOT NULL DEFAULT 'BROWSER',
    "mfa_verified_at" TIMESTAMPTZ(6),
    "step_up_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_adapter_session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_adapter_email_challenge" (
    "id" UUID NOT NULL,
    "account_email_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "attempt_count" SMALLINT NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "consumed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_adapter_email_challenge_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "account_email_email_normalized_key" ON "account_email"("email_normalized");

-- CreateIndex
CREATE INDEX "account_email_account_id_idx" ON "account_email"("account_id");

-- CreateIndex
CREATE INDEX "external_identity_link_account_id_idx" ON "external_identity_link"("account_id");

-- CreateIndex
CREATE UNIQUE INDEX "external_identity_link_provider_key_provider_subject_key" ON "external_identity_link"("provider_key", "provider_subject");

-- CreateIndex
CREATE INDEX "eligibility_case_account_id_opened_at_idx" ON "eligibility_case"("account_id", "opened_at" DESC);

-- CreateIndex
CREATE INDEX "eligibility_check_eligibility_case_id_idx" ON "eligibility_check"("eligibility_case_id");

-- CreateIndex
CREATE INDEX "eligibility_decision_eligibility_case_id_idx" ON "eligibility_decision"("eligibility_case_id");

-- CreateIndex
CREATE INDEX "restricted_evidence_reference_eligibility_case_id_idx" ON "restricted_evidence_reference"("eligibility_case_id");

-- CreateIndex
CREATE INDEX "eligibility_review_note_eligibility_case_id_idx" ON "eligibility_review_note"("eligibility_case_id");

-- CreateIndex
CREATE INDEX "shop_shop_status_primary_category_id_created_at_idx" ON "shop"("shop_status", "primary_category_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "shop_membership_shop_id_membership_status_idx" ON "shop_membership"("shop_id", "membership_status");

-- CreateIndex
CREATE INDEX "shop_membership_account_id_membership_status_idx" ON "shop_membership"("account_id", "membership_status");

-- CreateIndex
CREATE UNIQUE INDEX "shop_invitation_invitation_token_hash_key" ON "shop_invitation"("invitation_token_hash");

-- CreateIndex
CREATE INDEX "shop_invitation_invited_account_id_expires_at_idx" ON "shop_invitation"("invited_account_id", "expires_at");

-- CreateIndex
CREATE INDEX "shop_invitation_shop_id_invitation_status_idx" ON "shop_invitation"("shop_id", "invitation_status");

-- CreateIndex
CREATE INDEX "shop_ownership_history_shop_id_effective_at_idx" ON "shop_ownership_history"("shop_id", "effective_at" DESC);

-- CreateIndex
CREATE INDEX "owner_eligibility_transition_shop_id_transition_status_idx" ON "owner_eligibility_transition"("shop_id", "transition_status");

-- CreateIndex
CREATE INDEX "owner_eligibility_transition_grace_deadline_at_idx" ON "owner_eligibility_transition"("grace_deadline_at");

-- CreateIndex
CREATE INDEX "shop_lifecycle_event_shop_id_occurred_at_idx" ON "shop_lifecycle_event"("shop_id", "occurred_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "shop_slug_history_normalized_slug_key" ON "shop_slug_history"("normalized_slug");

-- CreateIndex
CREATE INDEX "shop_slug_history_shop_id_is_current_idx" ON "shop_slug_history"("shop_id", "is_current");

-- CreateIndex
CREATE INDEX "shop_contact_method_shop_id_is_public_display_order_idx" ON "shop_contact_method"("shop_id", "is_public", "display_order");

-- CreateIndex
CREATE UNIQUE INDEX "shop_contact_method_shop_id_channel_type_destination_normal_key" ON "shop_contact_method"("shop_id", "channel_type", "destination_normalized");

-- CreateIndex
CREATE UNIQUE INDEX "shop_public_location_shop_id_key" ON "shop_public_location"("shop_id");

-- CreateIndex
CREATE UNIQUE INDEX "shop_category_category_key_key" ON "shop_category"("category_key");

-- CreateIndex
CREATE UNIQUE INDEX "product_category_category_key_key" ON "product_category"("category_key");

-- CreateIndex
CREATE UNIQUE INDEX "product_attribute_definition_product_category_id_attribute__key" ON "product_attribute_definition"("product_category_id", "attribute_key");

-- CreateIndex
CREATE UNIQUE INDEX "product_tag_tag_key_key" ON "product_tag"("tag_key");

-- CreateIndex
CREATE INDEX "product_shop_id_product_status_updated_at_idx" ON "product"("shop_id", "product_status", "updated_at" DESC);

-- CreateIndex
CREATE INDEX "product_product_category_id_product_status_published_at_idx" ON "product"("product_category_id", "product_status", "published_at" DESC);

-- CreateIndex
CREATE INDEX "product_variant_product_id_display_order_idx" ON "product_variant"("product_id", "display_order");

-- CreateIndex
CREATE UNIQUE INDEX "product_attribute_value_product_id_attribute_definition_id_key" ON "product_attribute_value"("product_id", "attribute_definition_id");

-- CreateIndex
CREATE INDEX "product_revision_product_id_submitted_at_idx" ON "product_revision"("product_id", "submitted_at" DESC);

-- CreateIndex
CREATE INDEX "media_asset_shop_id_asset_status_created_at_idx" ON "media_asset"("shop_id", "asset_status", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "media_asset_storage_provider_key_bucket_key_key" ON "media_asset"("storage_provider_key", "bucket_key");

-- CreateIndex
CREATE UNIQUE INDEX "media_derivative_storage_object_key_key" ON "media_derivative"("storage_object_key");

-- CreateIndex
CREATE INDEX "media_derivative_media_asset_id_idx" ON "media_derivative"("media_asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "media_processing_job_job_execution_id_key" ON "media_processing_job"("job_execution_id");

-- CreateIndex
CREATE INDEX "media_processing_job_processing_status_started_at_idx" ON "media_processing_job"("processing_status", "started_at");

-- CreateIndex
CREATE INDEX "media_access_event_media_asset_id_occurred_at_idx" ON "media_access_event"("media_asset_id", "occurred_at" DESC);

-- CreateIndex
CREATE INDEX "media_access_event_actor_account_id_occurred_at_idx" ON "media_access_event"("actor_account_id", "occurred_at" DESC);

-- CreateIndex
CREATE INDEX "moderation_report_moderation_case_id_idx" ON "moderation_report"("moderation_case_id");

-- CreateIndex
CREATE INDEX "moderation_case_case_status_priority_opened_at_idx" ON "moderation_case"("case_status", "priority", "opened_at");

-- CreateIndex
CREATE INDEX "moderation_case_assigned_admin_account_id_case_status_idx" ON "moderation_case"("assigned_admin_account_id", "case_status");

-- CreateIndex
CREATE INDEX "moderation_action_moderation_case_id_idx" ON "moderation_action"("moderation_case_id");

-- CreateIndex
CREATE INDEX "moderation_appeal_moderation_case_id_idx" ON "moderation_appeal"("moderation_case_id");

-- CreateIndex
CREATE UNIQUE INDEX "admin_role_role_key_key" ON "admin_role"("role_key");

-- CreateIndex
CREATE UNIQUE INDEX "admin_permission_permission_key_key" ON "admin_permission"("permission_key");

-- CreateIndex
CREATE INDEX "admin_role_assignment_account_id_revoked_at_valid_until_idx" ON "admin_role_assignment"("account_id", "revoked_at", "valid_until");

-- CreateIndex
CREATE UNIQUE INDEX "platform_policy_policy_key_scope_type_version_key" ON "platform_policy"("policy_key", "scope_type", "version");

-- CreateIndex
CREATE INDEX "audit_event_event_at_idx" ON "audit_event"("event_at" DESC);

-- CreateIndex
CREATE INDEX "audit_event_actor_account_id_event_at_idx" ON "audit_event"("actor_account_id", "event_at" DESC);

-- CreateIndex
CREATE INDEX "audit_event_target_type_target_id_event_at_idx" ON "audit_event"("target_type", "target_id", "event_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "outbox_event_event_key_key" ON "outbox_event"("event_key");

-- CreateIndex
CREATE INDEX "outbox_event_delivery_status_created_at_idx" ON "outbox_event"("delivery_status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "job_execution_idempotency_key_key" ON "job_execution"("idempotency_key");

-- CreateIndex
CREATE INDEX "job_execution_job_status_scheduled_at_idx" ON "job_execution"("job_status", "scheduled_at");

-- CreateIndex
CREATE INDEX "job_execution_attempt_job_execution_id_started_at_idx" ON "job_execution_attempt"("job_execution_id", "started_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "job_execution_attempt_job_execution_id_attempt_number_key" ON "job_execution_attempt"("job_execution_id", "attempt_number");

-- CreateIndex
CREATE UNIQUE INDEX "notification_preference_account_id_notification_type_channe_key" ON "notification_preference"("account_id", "notification_type", "channel_type");

-- CreateIndex
CREATE INDEX "notification_recipient_account_id_created_at_idx" ON "notification"("recipient_account_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "notification_notification_status_created_at_idx" ON "notification"("notification_status", "created_at");

-- CreateIndex
CREATE INDEX "notification_delivery_notification_id_idx" ON "notification_delivery"("notification_id");

-- CreateIndex
CREATE INDEX "api_idempotency_record_expires_at_idx" ON "api_idempotency_record"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "api_idempotency_record_account_id_operation_key_idempotency_key" ON "api_idempotency_record"("account_id", "operation_key", "idempotency_key_hash");

-- CreateIndex
CREATE INDEX "analytics_event_event_day_event_type_shop_id_idx" ON "analytics_event"("event_day", "event_type", "shop_id");

-- CreateIndex
CREATE INDEX "shop_daily_aggregate_metric_day_idx" ON "shop_daily_aggregate"("metric_day" DESC);

-- CreateIndex
CREATE INDEX "product_daily_aggregate_metric_day_idx" ON "product_daily_aggregate"("metric_day" DESC);

-- CreateIndex
CREATE INDEX "provisional_shop_ownership_transfer_shop_id_transfer_status_idx" ON "provisional_shop_ownership_transfer"("shop_id", "transfer_status");

-- CreateIndex
CREATE INDEX "provisional_shop_ownership_transfer_target_account_id_trans_idx" ON "provisional_shop_ownership_transfer"("target_account_id", "transfer_status");

-- CreateIndex
CREATE INDEX "provisional_eligibility_clarification_eligibility_case_id_c_idx" ON "provisional_eligibility_clarification"("eligibility_case_id", "created_at");

-- CreateIndex
CREATE INDEX "provisional_moderation_appeal_evidence_moderation_appeal_id_idx" ON "provisional_moderation_appeal_evidence"("moderation_appeal_id");

-- CreateIndex
CREATE UNIQUE INDEX "auth_adapter_session_token_hash_key" ON "auth_adapter_session"("token_hash");

-- CreateIndex
CREATE INDEX "auth_adapter_session_account_id_revoked_at_expires_at_idx" ON "auth_adapter_session"("account_id", "revoked_at", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "auth_adapter_email_challenge_token_hash_key" ON "auth_adapter_email_challenge"("token_hash");

-- CreateIndex
CREATE INDEX "auth_adapter_email_challenge_account_email_id_expires_at_idx" ON "auth_adapter_email_challenge"("account_email_id", "expires_at");

-- AddForeignKey
ALTER TABLE "account_email" ADD CONSTRAINT "account_email_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "external_identity_link" ADD CONSTRAINT "external_identity_link_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eligibility_case" ADD CONSTRAINT "eligibility_case_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eligibility_check" ADD CONSTRAINT "eligibility_check_eligibility_case_id_fkey" FOREIGN KEY ("eligibility_case_id") REFERENCES "eligibility_case"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eligibility_check" ADD CONSTRAINT "eligibility_check_checked_by_account_id_fkey" FOREIGN KEY ("checked_by_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eligibility_decision" ADD CONSTRAINT "eligibility_decision_eligibility_case_id_fkey" FOREIGN KEY ("eligibility_case_id") REFERENCES "eligibility_case"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eligibility_decision" ADD CONSTRAINT "eligibility_decision_decided_by_account_id_fkey" FOREIGN KEY ("decided_by_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "restricted_evidence_reference" ADD CONSTRAINT "restricted_evidence_reference_eligibility_case_id_fkey" FOREIGN KEY ("eligibility_case_id") REFERENCES "eligibility_case"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eligibility_review_note" ADD CONSTRAINT "eligibility_review_note_eligibility_case_id_fkey" FOREIGN KEY ("eligibility_case_id") REFERENCES "eligibility_case"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eligibility_review_note" ADD CONSTRAINT "eligibility_review_note_author_account_id_fkey" FOREIGN KEY ("author_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop" ADD CONSTRAINT "shop_primary_category_id_fkey" FOREIGN KEY ("primary_category_id") REFERENCES "shop_category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop" ADD CONSTRAINT "shop_created_by_account_id_fkey" FOREIGN KEY ("created_by_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_profile" ADD CONSTRAINT "shop_profile_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_profile" ADD CONSTRAINT "shop_profile_logo_media_asset_id_fkey" FOREIGN KEY ("logo_media_asset_id") REFERENCES "media_asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_profile" ADD CONSTRAINT "shop_profile_cover_media_asset_id_fkey" FOREIGN KEY ("cover_media_asset_id") REFERENCES "media_asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_membership" ADD CONSTRAINT "shop_membership_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_membership" ADD CONSTRAINT "shop_membership_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_membership" ADD CONSTRAINT "shop_membership_created_by_account_id_fkey" FOREIGN KEY ("created_by_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_invitation" ADD CONSTRAINT "shop_invitation_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_invitation" ADD CONSTRAINT "shop_invitation_invited_account_id_fkey" FOREIGN KEY ("invited_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_invitation" ADD CONSTRAINT "shop_invitation_invited_by_account_id_fkey" FOREIGN KEY ("invited_by_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_ownership_history" ADD CONSTRAINT "shop_ownership_history_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_ownership_history" ADD CONSTRAINT "shop_ownership_history_previous_owner_account_id_fkey" FOREIGN KEY ("previous_owner_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_ownership_history" ADD CONSTRAINT "shop_ownership_history_new_owner_account_id_fkey" FOREIGN KEY ("new_owner_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_ownership_history" ADD CONSTRAINT "shop_ownership_history_initiated_by_account_id_fkey" FOREIGN KEY ("initiated_by_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owner_eligibility_transition" ADD CONSTRAINT "owner_eligibility_transition_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owner_eligibility_transition" ADD CONSTRAINT "owner_eligibility_transition_owner_account_id_fkey" FOREIGN KEY ("owner_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_lifecycle_event" ADD CONSTRAINT "shop_lifecycle_event_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_lifecycle_event" ADD CONSTRAINT "shop_lifecycle_event_actor_account_id_fkey" FOREIGN KEY ("actor_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_slug_history" ADD CONSTRAINT "shop_slug_history_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_slug_history" ADD CONSTRAINT "shop_slug_history_redirect_to_slug_id_fkey" FOREIGN KEY ("redirect_to_slug_id") REFERENCES "shop_slug_history"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_contact_method" ADD CONSTRAINT "shop_contact_method_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_public_location" ADD CONSTRAINT "shop_public_location_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_category" ADD CONSTRAINT "shop_category_parent_category_id_fkey" FOREIGN KEY ("parent_category_id") REFERENCES "shop_category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_secondary_category" ADD CONSTRAINT "shop_secondary_category_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_secondary_category" ADD CONSTRAINT "shop_secondary_category_shop_category_id_fkey" FOREIGN KEY ("shop_category_id") REFERENCES "shop_category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_category" ADD CONSTRAINT "product_category_parent_category_id_fkey" FOREIGN KEY ("parent_category_id") REFERENCES "product_category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_attribute_definition" ADD CONSTRAINT "product_attribute_definition_product_category_id_fkey" FOREIGN KEY ("product_category_id") REFERENCES "product_category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_tag_assignment" ADD CONSTRAINT "product_tag_assignment_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_tag_assignment" ADD CONSTRAINT "product_tag_assignment_product_tag_id_fkey" FOREIGN KEY ("product_tag_id") REFERENCES "product_tag"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product" ADD CONSTRAINT "product_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product" ADD CONSTRAINT "product_product_category_id_fkey" FOREIGN KEY ("product_category_id") REFERENCES "product_category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product" ADD CONSTRAINT "product_created_by_account_id_fkey" FOREIGN KEY ("created_by_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_variant" ADD CONSTRAINT "product_variant_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_attribute_value" ADD CONSTRAINT "product_attribute_value_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_attribute_value" ADD CONSTRAINT "product_attribute_value_attribute_definition_id_fkey" FOREIGN KEY ("attribute_definition_id") REFERENCES "product_attribute_definition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_revision" ADD CONSTRAINT "product_revision_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_revision" ADD CONSTRAINT "product_revision_submitted_by_account_id_fkey" FOREIGN KEY ("submitted_by_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_revision" ADD CONSTRAINT "product_revision_decided_by_account_id_fkey" FOREIGN KEY ("decided_by_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_asset" ADD CONSTRAINT "media_asset_uploaded_by_account_id_fkey" FOREIGN KEY ("uploaded_by_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_asset" ADD CONSTRAINT "media_asset_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_derivative" ADD CONSTRAINT "media_derivative_media_asset_id_fkey" FOREIGN KEY ("media_asset_id") REFERENCES "media_asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_processing_job" ADD CONSTRAINT "media_processing_job_media_asset_id_fkey" FOREIGN KEY ("media_asset_id") REFERENCES "media_asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_processing_job" ADD CONSTRAINT "media_processing_job_job_execution_id_fkey" FOREIGN KEY ("job_execution_id") REFERENCES "job_execution"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_access_event" ADD CONSTRAINT "media_access_event_media_asset_id_fkey" FOREIGN KEY ("media_asset_id") REFERENCES "media_asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_access_event" ADD CONSTRAINT "media_access_event_actor_account_id_fkey" FOREIGN KEY ("actor_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_media" ADD CONSTRAINT "product_media_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_media" ADD CONSTRAINT "product_media_media_asset_id_fkey" FOREIGN KEY ("media_asset_id") REFERENCES "media_asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_report" ADD CONSTRAINT "moderation_report_reporter_account_id_fkey" FOREIGN KEY ("reporter_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_report" ADD CONSTRAINT "moderation_report_moderation_case_id_fkey" FOREIGN KEY ("moderation_case_id") REFERENCES "moderation_case"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_report" ADD CONSTRAINT "moderation_report_target_shop_id_fkey" FOREIGN KEY ("target_shop_id") REFERENCES "shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_report" ADD CONSTRAINT "moderation_report_target_product_id_fkey" FOREIGN KEY ("target_product_id") REFERENCES "product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_report" ADD CONSTRAINT "moderation_report_target_contact_method_id_fkey" FOREIGN KEY ("target_contact_method_id") REFERENCES "shop_contact_method"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_report" ADD CONSTRAINT "moderation_report_target_media_asset_id_fkey" FOREIGN KEY ("target_media_asset_id") REFERENCES "media_asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_case" ADD CONSTRAINT "moderation_case_target_shop_id_fkey" FOREIGN KEY ("target_shop_id") REFERENCES "shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_case" ADD CONSTRAINT "moderation_case_target_product_id_fkey" FOREIGN KEY ("target_product_id") REFERENCES "product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_case" ADD CONSTRAINT "moderation_case_target_contact_method_id_fkey" FOREIGN KEY ("target_contact_method_id") REFERENCES "shop_contact_method"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_case" ADD CONSTRAINT "moderation_case_target_media_asset_id_fkey" FOREIGN KEY ("target_media_asset_id") REFERENCES "media_asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_case" ADD CONSTRAINT "moderation_case_assigned_admin_account_id_fkey" FOREIGN KEY ("assigned_admin_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_action" ADD CONSTRAINT "moderation_action_moderation_case_id_fkey" FOREIGN KEY ("moderation_case_id") REFERENCES "moderation_case"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_action" ADD CONSTRAINT "moderation_action_admin_account_id_fkey" FOREIGN KEY ("admin_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_appeal" ADD CONSTRAINT "moderation_appeal_moderation_case_id_fkey" FOREIGN KEY ("moderation_case_id") REFERENCES "moderation_case"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_appeal" ADD CONSTRAINT "moderation_appeal_appellant_account_id_fkey" FOREIGN KEY ("appellant_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_appeal" ADD CONSTRAINT "moderation_appeal_reviewed_by_account_id_fkey" FOREIGN KEY ("reviewed_by_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_role_permission" ADD CONSTRAINT "admin_role_permission_admin_role_id_fkey" FOREIGN KEY ("admin_role_id") REFERENCES "admin_role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_role_permission" ADD CONSTRAINT "admin_role_permission_admin_permission_id_fkey" FOREIGN KEY ("admin_permission_id") REFERENCES "admin_permission"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_role_assignment" ADD CONSTRAINT "admin_role_assignment_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_role_assignment" ADD CONSTRAINT "admin_role_assignment_admin_role_id_fkey" FOREIGN KEY ("admin_role_id") REFERENCES "admin_role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_role_assignment" ADD CONSTRAINT "admin_role_assignment_assigned_by_account_id_fkey" FOREIGN KEY ("assigned_by_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_policy" ADD CONSTRAINT "platform_policy_updated_by_account_id_fkey" FOREIGN KEY ("updated_by_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_event" ADD CONSTRAINT "audit_event_actor_account_id_fkey" FOREIGN KEY ("actor_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_execution" ADD CONSTRAINT "job_execution_outbox_event_id_fkey" FOREIGN KEY ("outbox_event_id") REFERENCES "outbox_event"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_execution_attempt" ADD CONSTRAINT "job_execution_attempt_job_execution_id_fkey" FOREIGN KEY ("job_execution_id") REFERENCES "job_execution"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preference" ADD CONSTRAINT "notification_preference_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification" ADD CONSTRAINT "notification_recipient_account_id_fkey" FOREIGN KEY ("recipient_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_delivery" ADD CONSTRAINT "notification_delivery_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notification"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_idempotency_record" ADD CONSTRAINT "api_idempotency_record_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analytics_event" ADD CONSTRAINT "analytics_event_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analytics_event" ADD CONSTRAINT "analytics_event_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analytics_event" ADD CONSTRAINT "analytics_event_contact_method_id_fkey" FOREIGN KEY ("contact_method_id") REFERENCES "shop_contact_method"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_daily_aggregate" ADD CONSTRAINT "shop_daily_aggregate_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_daily_aggregate" ADD CONSTRAINT "product_daily_aggregate_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provisional_shop_ownership_transfer" ADD CONSTRAINT "provisional_shop_ownership_transfer_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provisional_shop_ownership_transfer" ADD CONSTRAINT "provisional_shop_ownership_transfer_initiator_account_id_fkey" FOREIGN KEY ("initiator_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provisional_shop_ownership_transfer" ADD CONSTRAINT "provisional_shop_ownership_transfer_target_account_id_fkey" FOREIGN KEY ("target_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provisional_shop_ownership_transfer" ADD CONSTRAINT "provisional_shop_ownership_transfer_target_membership_id_fkey" FOREIGN KEY ("target_membership_id") REFERENCES "shop_membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provisional_eligibility_clarification" ADD CONSTRAINT "provisional_eligibility_clarification_eligibility_case_id_fkey" FOREIGN KEY ("eligibility_case_id") REFERENCES "eligibility_case"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provisional_eligibility_clarification" ADD CONSTRAINT "provisional_eligibility_clarification_author_account_id_fkey" FOREIGN KEY ("author_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provisional_moderation_appeal_evidence" ADD CONSTRAINT "provisional_moderation_appeal_evidence_moderation_appeal_i_fkey" FOREIGN KEY ("moderation_appeal_id") REFERENCES "moderation_appeal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_adapter_local_credential" ADD CONSTRAINT "auth_adapter_local_credential_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_adapter_session" ADD CONSTRAINT "auth_adapter_session_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_adapter_email_challenge" ADD CONSTRAINT "auth_adapter_email_challenge_account_email_id_fkey" FOREIGN KEY ("account_email_id") REFERENCES "account_email"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

