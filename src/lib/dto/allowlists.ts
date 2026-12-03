/**
 * Explicit Field-Level DTO Allowlists — Resolves Critical Blocker GAP-01 (D-18 Appendix E).
 *
 * SECURITY INVARIANT:
 * - Never serialize raw Prisma/DB models directly.
 * - Every public, applicant, seller, aggregate, and admin response passes through
 *   an explicit field allowlist projection.
 * - Applicant eligibility projections NEVER include `EligibilityReviewNote` or
 *   `RestrictedEvidenceReference.storageObjectRef`.
 * - Public projections NEVER include private account emails, member lists,
 *   residential details, moderation notes, or draft/archived content.
 *
 * NOTE: Exact field shapes are marked as provisional planning projections pending
 * formal Founder / Technical Owner / Security Reviewer sign-off on D-18 Appendix E.
 */

export interface PublicCategoryDTO {
  id: string;
  parentCategoryId: string | null;
  categoryKey: string;
  nameEn: string;
  nameBn: string | null;
  sortOrder: number;
}

export interface PublicProductCategoryDTO extends PublicCategoryDTO {
  attributes: Array<{
    id: string;
    attributeKey: string;
    labelEn: string;
    labelBn: string | null;
    valueType: string;
    isRequired: boolean;
  }>;
}

export interface PublicTagDTO {
  id: string;
  tagKey: string;
  nameEn: string;
  nameBn: string | null;
}

export interface PublicMediaRefDTO {
  mediaAssetId: string;
  altText: string;
  isPrimary: boolean;
  displayOrder: number;
  url: string; // Controlled public derivative endpoint (/api/v1/media/{id}/public or /storage/... only when READY)
  thumbnailUrl: string;
}

export interface PublicContactDTO {
  id: string;
  channelType: string;
  label: string | null;
  destination: string;
  validationStatus: string;
}

export interface PublicLocationDTO {
  locationType: string;
  label: string | null;
}

export interface PublicShopSummaryDTO {
  id: string;
  slug: string;
  displayName: string;
  tagline: string | null;
  brandColor: string | null;
  primaryCategory: PublicCategoryDTO | null;
  publishedProductCount: number;
  logoUrl: string | null;
  coverUrl: string | null;
  location: PublicLocationDTO | null;
}

export interface PublicProductSummaryDTO {
  id: string;
  shopId: string;
  shopSlug: string;
  shopName: string;
  title: string;
  shortDescription: string;
  priceMode: string;
  price: string | null;
  currency: string;
  availabilityStatus: string;
  category: PublicCategoryDTO;
  tags: PublicTagDTO[];
  primaryMedia: PublicMediaRefDTO | null;
  publishedAt: string | null;
}

export interface PublicProductDetailDTO extends PublicProductSummaryDTO {
  description: string | null;
  publishedVersion: number;
  variants: Array<{
    id: string;
    variantLabel: string;
    optionValues: Record<string, unknown>;
    priceOverride: string | null;
    displayOrder: number;
  }>;
  attributes: Array<{
    attributeKey: string;
    labelEn: string;
    value: string | number | boolean | Record<string, unknown> | null;
  }>;
  media: PublicMediaRefDTO[];
  shopContacts: PublicContactDTO[];
  shopLocation: PublicLocationDTO | null;
}

export interface PublicShopDetailDTO extends PublicShopSummaryDTO {
  description: string | null;
  secondaryCategories: PublicCategoryDTO[];
  contacts: PublicContactDTO[];
  products?: PublicProductSummaryDTO[];
}

// --- Applicant & Own-Account DTOs ---

export interface AccountDTO {
  id: string;
  displayName: string;
  accountStatus: string;
  preferredLocale: string | null;
  createdAt: string;
}

export interface AccountEmailDTO {
  id: string;
  email: string;
  verificationStatus: string;
  isPrimary: boolean;
  verifiedAt: string | null;
}

export interface SessionDTO {
  authenticated: boolean;
  account: AccountDTO;
  eligibilityStatus: string;
  adminRoles: string[];
  mfaVerified: boolean;
  csrfToken?: string;
}

/**
 * Applicant-only eligibility summary & case projections.
 * STRICTLY EXCLUDES EligibilityReviewNote and RestrictedEvidenceReference.storageObjectRef.
 */
export interface EligibilitySummaryDTO {
  currentStatus: string;
  isEligible: boolean;
  currentCaseId: string | null;
  verificationRoute: string | null;
  validUntil: string | null;
  nextAction: string;
}

export interface ApplicantEligibilityCaseDTO {
  id: string;
  caseStatus: string;
  isCurrent: boolean;
  verificationRoute: string;
  openedAt: string;
  validUntil: string | null;
  closedAt: string | null;
  latestDecision: {
    decision: string;
    reasonCode: string;
    decidedAt: string;
  } | null;
  clarifications: Array<{
    id: string;
    messageText: string;
    createdAt: string;
  }>;
  evidenceCount: number;
}

// --- Admin Eligibility Review DTO (Privileged Only) ---

export interface AdminEligibilityReviewCaseDTO extends ApplicantEligibilityCaseDTO {
  account: {
    id: string;
    displayName: string;
    emails: AccountEmailDTO[];
  };
  checks: Array<{
    id: string;
    checkMethod: string;
    checkResult: string;
    sourceCheckedAt: string;
    sourceResultCode: string | null;
  }>;
  reviewNotes: Array<{
    id: string;
    noteText: string;
    authorAccountId: string;
    createdAt: string;
  }>;
  evidenceMetadata: Array<{
    id: string;
    evidenceType: string;
    contentHash: string | null;
    receivedAt: string;
    reviewedAt: string | null;
  }>;
}

// --- Seller & Management DTOs ---

export interface ShopManagementDTO {
  id: string;
  slug: string;
  shopStatus: string;
  conceptualD17State: string;
  displayName: string;
  tagline: string | null;
  description: string | null;
  brandColor: string | null;
  primaryCategoryId: string | null;
  secondaryCategoryIds: string[];
  myRole: string;
  rowVersion: string;
  publishedAt: string | null;
  pausedAt: string | null;
  deletionRequestedAt: string | null;
  recoveryDeadlineAt: string | null;
  contacts: PublicContactDTO[];
  location: PublicLocationDTO | null;
}

export interface ShopMemberDTO {
  membershipId: string;
  accountId: string;
  displayName: string;
  role: string;
  membershipStatus: string;
  joinedAt: string;
}

export interface ShopInvitationDTO {
  id: string;
  shopId: string;
  shopName?: string;
  invitedAccountId: string | null;
  invitedRole: string;
  invitationStatus: string;
  createdAt: string;
  expiresAt: string;
}

export interface OwnershipTransferDTO {
  id: string;
  shopId: string;
  initiatorAccountId: string;
  targetAccountId: string;
  transferStatus: string;
  note: string | null;
  expiresAt: string;
  createdAt: string;
  respondedAt: string | null;
  completedAt: string | null;
  provisionalPendingApproval: true;
}

export interface ProductManagementDTO {
  id: string;
  shopId: string;
  categoryId: string;
  title: string;
  shortDescription: string;
  description: string | null;
  priceMode: string;
  price: string | null;
  currency: string;
  availabilityStatus: string;
  productStatus: string;
  publishedVersion: number;
  rowVersion: string;
  tags: string[];
  variants: Array<{
    id: string;
    variantLabel: string;
    optionValues: Record<string, unknown>;
    priceOverride: string | null;
    displayOrder: number;
    isActive: boolean;
  }>;
  media: PublicMediaRefDTO[];
  updatedAt: string;
}

export interface ProductRevisionDTO {
  id: string;
  productId: string;
  submittedByAccountId: string;
  basePublishedVersion: number;
  payloadSchemaVersion: number;
  proposedSnapshot: Record<string, unknown>;
  revisionStatus: string;
  submittedAt: string | null;
  decidedByAccountId: string | null;
  decidedAt: string | null;
  decisionReason: string | null;
  resultingPublishedVersion: number | null;
}

export interface MediaAssetDTO {
  id: string;
  shopId: string | null;
  assetStatus: string;
  scanResult: string | null;
  detectedMimeType: string | null;
  fileSizeBytes: string;
  widthPx: number | null;
  heightPx: number | null;
  approvedAt: string | null;
  derivatives: Array<{
    kind: string;
    mimeType: string;
    widthPx: number;
    heightPx: number;
    url: string;
  }>;
}
