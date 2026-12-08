import { z } from 'zod';

/**
 * Strict Zod schemas for all 43 Request DTOs defined in D-18 Appendix C & OpenAPI v1.2-draft.
 * Every schema uses `.strict()` to reject unknown fields (preventing mass assignment, D-18 §2.1 & §5.1).
 * Excluded domain fields (stock, quantity, checkout, payment, cart, shipping) are explicitly rejected.
 */

export const uuidSchema = z.string().uuid();
export const slugSchema = z
  .string()
  .trim()
  .min(3)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase alphanumeric with single hyphens.');

export const moneyStringSchema = z
  .string()
  .regex(/^[0-9]+(\.[0-9]{2})?$/, 'Money must be a positive decimal string with up to 2 decimals.')
  .refine((v) => Number.parseFloat(v) > 0, 'Amount must be greater than zero.');

export const currencyCodeSchema = z.string().regex(/^[A-Z]{3}$/, 'Must be 3-letter ISO-4217 code.');

export const priceModeSchema = z.enum(['FIXED_PRICE', 'PRICE_ON_REQUEST']);

// --- B. Authentication, Account & Eligibility ---

export const UpdateMyAccountRequestSchema = z
  .object({
    displayName: z.string().trim().min(2).max(120),
    locale: z.enum(['en', 'bn', 'en-BD', 'bn-BD']).optional(),
  })
  .strict();

export const AddMyEmailRequestSchema = z
  .object({
    email: z.string().trim().email().max(254),
  })
  .strict();

export const ConfirmEmailVerificationRequestSchema = z
  .object({
    token: z.string().trim().min(6).max(256),
  })
  .strict();

export const OpenEligibilityCaseRequestSchema = z
  .object({
    caseType: z.enum(['INSTITUTIONAL_EMAIL', 'AUTHORIZED_INTEGRATION', 'MANUAL_EXCEPTION']),
    evidenceReferences: z.array(z.string().trim().min(4).max(255)).max(5).optional(),
  })
  .strict();

export const SubmitEligibilityClarificationRequestSchema = z
  .object({
    message: z.string().trim().min(5).max(2000),
    evidenceReferences: z.array(z.string().trim().min(4).max(255)).max(5).optional(),
  })
  .strict();

// --- Isolated Local Dev Auth Adapter Requests ---

export const LocalRegisterRequestSchema = z
  .object({
    displayName: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(254),
    password: z.string().min(8).max(128),
    locale: z.enum(['en', 'bn']).optional(),
  })
  .strict();

export const LocalLoginRequestSchema = z
  .object({
    email: z.string().trim().email().max(254),
    password: z.string().min(1).max(128),
    clientType: z.enum(['BROWSER', 'NATIVE']).optional(),
    totpCode: z.string().trim().min(6).max(12).optional(),
    recoveryCode: z.string().trim().min(6).max(32).optional(),
  })
  .strict();

export const TotpEnrollRequestSchema = z
  .object({
    currentPassword: z.string().min(1).max(128).optional(),
  })
  .strict();

export const TotpConfirmRequestSchema = z
  .object({
    enrollmentToken: z.string().trim().min(20).max(1024),
    totpCode: z.string().trim().regex(/^\d{6}$/, '6-digit TOTP code is required.'),
  })
  .strict();

export const TotpDisableRequestSchema = z
  .object({
    currentPassword: z.string().min(1).max(128).optional(),
    totpCode: z.string().trim().regex(/^\d{6}$/).optional(),
    recoveryCode: z.string().trim().min(6).max(32).optional(),
  })
  .strict();

export const AdminMfaResetRequestSchema = z
  .object({
    reason: z.string().trim().min(4).max(500),
  })
  .strict();

export const PasswordResetRequestSchema = z
  .object({
    email: z.string().trim().email().max(254),
  })
  .strict();

export const PasswordResetConfirmSchema = z
  .object({
    email: z.string().trim().email().max(254),
    token: z.string().trim().min(8).max(256),
    newPassword: z.string().min(8).max(128),
  })
  .strict();

// --- C. Seller Dashboard & Shop Lifecycle ---

export const CreateShopRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    slug: slugSchema,
    categoryId: uuidSchema,
    description: z.string().trim().max(2000).optional(),
  })
  .strict();

export const UpdateShopRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    tagline: z.string().trim().max(160).nullable().optional(),
    brandColor: z
      .string()
      .regex(/^#[0-9A-Fa-f]{6}$/)
      .nullable()
      .optional(),
    categoryId: uuidSchema.optional(),
    secondaryCategoryIds: z.array(uuidSchema).max(3).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'PATCH body must contain at least one permitted field.',
  });

export const PublishShopRequestSchema = z
  .object({
    confirm: z.boolean().optional(),
  })
  .strict();

export const PauseShopRequestSchema = z
  .object({
    reason: z.string().trim().min(2).max(200).optional(),
  })
  .strict();

export const ResumeShopRequestSchema = z
  .object({
    confirm: z.boolean().optional(),
  })
  .strict();

export const AddShopContactRequestSchema = z
  .object({
    type: z.enum(['WHATSAPP', 'MESSENGER', 'INSTAGRAM', 'EMAIL', 'PHONE', 'WEBSITE']),
    value: z.string().trim().min(3).max(500),
    label: z.string().trim().max(80).optional(),
  })
  .strict();

export const UpdateShopContactRequestSchema = z
  .object({
    value: z.string().trim().min(3).max(500).optional(),
    label: z.string().trim().max(80).nullable().optional(),
    isPublic: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'PATCH body must contain at least one permitted field.',
  });

const RESIDENTIAL_BLOCKLIST = /\b(apt|apartment|flat\s*no|house\s*no|holding\s*no|bedroom)\b/i;

export const SetShopPublicLocationRequestSchema = z
  .object({
    locationType: z.enum(['ONLINE_ONLY', 'CAMPUS_AREA', 'PUBLIC_PICKUP_LANDMARK']),
    label: z
      .string()
      .trim()
      .min(2)
      .max(120)
      .refine(
        (v) => !RESIDENTIAL_BLOCKLIST.test(v),
        'Residential apartment/house numbers are prohibited for seller privacy.'
      ),
    area: z.string().trim().max(60).optional(),
  })
  .strict();

export const ChangeShopSlugRequestSchema = z
  .object({
    newSlug: slugSchema,
  })
  .strict();

export const RequestShopDeletionRequestSchema = z
  .object({
    confirmation: z.string().trim().min(4).max(64),
    reason: z.string().trim().max(250).optional(),
  })
  .strict();

export const RestoreShopRequestSchema = z
  .object({
    confirmation: z.string().trim().min(4).max(64),
  })
  .strict();

// --- D. Team & Ownership Governance ---

/**
 * GAP-06 enforcement: client-writable expiresAt is rejected or ignored in favor of server-derived policy.
 * Here we explicitly disallow client-controlled expiresAt override on policy-governed invitations.
 */
export const CreateShopInvitationRequestSchema = z
  .object({
    email: z.string().trim().email().max(254).optional(),
    accountId: uuidSchema.optional(),
    role: z.enum(['MANAGER', 'EDITOR']),
  })
  .strict()
  .refine((d) => Boolean(d.email) !== Boolean(d.accountId), {
    message: 'Provide either email or accountId (mutually exclusive).',
  });

export const AcceptShopInvitationRequestSchema = z
  .object({
    accept: z.literal(true),
  })
  .strict();

export const DeclineShopInvitationRequestSchema = z
  .object({
    reason: z.string().trim().max(250).optional(),
  })
  .strict();

export const ChangeMemberRoleRequestSchema = z
  .object({
    role: z.enum(['MANAGER', 'EDITOR']),
  })
  .strict();

export const InitiateOwnershipTransferRequestSchema = z
  .object({
    targetMembershipId: uuidSchema.optional(),
    targetAccountId: uuidSchema.optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine((d) => Boolean(d.targetMembershipId) !== Boolean(d.targetAccountId), {
    message: 'Provide either targetMembershipId or targetAccountId (mutually exclusive).',
  });

export const AcceptOwnershipTransferRequestSchema = z
  .object({
    accept: z.literal(true),
  })
  .strict();

export const CancelOwnershipTransferRequestSchema = z
  .object({
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

// --- E. Product Catalogue & Revisions ---

export const ProductVariantInputSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    options: z.record(z.string().trim().min(1).max(60), z.string().trim().min(1).max(120)),
    price: moneyStringSchema.optional(),
    currency: currencyCodeSchema.optional(),
  })
  .strict();

const baseProductFields = {
  title: z.string().trim().min(2).max(160),
  shortDescription: z.string().trim().min(2).max(280).optional(),
  description: z.string().trim().max(4000).optional(),
  categoryId: uuidSchema,
  priceMode: priceModeSchema,
  price: moneyStringSchema.nullable().optional(),
  currency: currencyCodeSchema.optional(),
  availabilityStatus: z
    .enum(['AVAILABLE', 'UNAVAILABLE', 'SEASONAL', 'CONTACT_FOR_AVAILABILITY'])
    .optional(),
  tags: z.array(z.string().trim().min(1).max(80)).max(15).optional(),
  attributes: z
    .record(
      z.string().trim().min(1).max(80),
      z.union([z.string(), z.number(), z.boolean(), z.record(z.string(), z.unknown())])
    )
    .optional(),
  variants: z.array(ProductVariantInputSchema).max(25).optional(),
  mediaAssetIds: z.array(uuidSchema).max(8).optional(),
};

export const CreateProductRequestSchema = z
  .object(baseProductFields)
  .strict()
  .superRefine((val, ctx) => {
    if (val.priceMode === 'FIXED_PRICE' && !val.price) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['price'],
        message: 'A FIXED_PRICE product requires a positive price.',
      });
    }
    if (val.priceMode === 'PRICE_ON_REQUEST' && val.price !== undefined && val.price !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['price'],
        message: 'PRICE_ON_REQUEST products cannot carry a numeric price.',
      });
    }
  });

export const UpdateProductDraftRequestSchema = z
  .object({
    title: baseProductFields.title.optional(),
    shortDescription: baseProductFields.shortDescription.nullable().optional(),
    description: baseProductFields.description.nullable().optional(),
    categoryId: uuidSchema.optional(),
    priceMode: priceModeSchema.optional(),
    price: moneyStringSchema.nullable().optional(),
    currency: currencyCodeSchema.optional(),
    availabilityStatus: baseProductFields.availabilityStatus,
    tags: baseProductFields.tags,
    attributes: baseProductFields.attributes,
    variants: baseProductFields.variants,
    mediaAssetIds: baseProductFields.mediaAssetIds,
  })
  .strict()
  .refine((d) => Object.keys(d).length > 0, {
    message: 'PATCH body must contain at least one permitted field.',
  });

export const PublishProductRequestSchema = z
  .object({
    confirm: z.literal(true),
  })
  .strict();

export const UnpublishProductRequestSchema = z
  .object({
    reason: z.string().trim().max(250).optional(),
  })
  .strict();

export const ProductRevisionSnapshotInputSchema = z
  .object({
    schemaVersion: z.number().int().min(1).max(10).default(1),
    title: baseProductFields.title.optional(),
    shortDescription: baseProductFields.shortDescription.optional(),
    description: baseProductFields.description.nullable().optional(),
    categoryId: uuidSchema.optional(),
    priceMode: priceModeSchema.optional(),
    price: moneyStringSchema.nullable().optional(),
    currency: currencyCodeSchema.optional(),
    availabilityStatus: baseProductFields.availabilityStatus,
    tags: baseProductFields.tags,
    attributes: baseProductFields.attributes,
    variants: baseProductFields.variants,
    mediaAssetIds: baseProductFields.mediaAssetIds,
  })
  .strict();

export const SubmitProductRevisionRequestSchema = z
  .object({
    proposedSnapshot: ProductRevisionSnapshotInputSchema,
    basePublishedVersion: z.number().int().min(0),
  })
  .strict();

export const ApproveProductRevisionRequestSchema = z
  .object({
    decisionReason: z.string().trim().min(2).max(500),
  })
  .strict();

export const RejectProductRevisionRequestSchema = z
  .object({
    decisionReason: z.string().trim().min(2).max(500),
  })
  .strict();

// --- F. Media & Asset Safety ---

export const CreateMediaUploadIntentRequestSchema = z
  .object({
    shopId: uuidSchema,
    fileName: z.string().trim().min(1).max(255),
    contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
    sizeBytes: z.number().int().min(1).max(5 * 1024 * 1024),
    checksum: z.string().regex(/^[a-fA-F0-9]{64}$/).optional(),
  })
  .strict();

export const CompleteMediaUploadRequestSchema = z
  .object({
    uploadToken: z.string().trim().min(16).max(1024),
    checksum: z.string().regex(/^[a-fA-F0-9]{64}$/).optional(),
  })
  .strict();

// --- G. Direct Contact & Analytics ---

export const RecordContactClickRequestSchema = z
  .object({
    contactMethodId: uuidSchema,
    context: z
      .object({
        surface: z.enum(['SHOP_PAGE', 'PRODUCT_PAGE', 'DISCOVERY_CARD']).optional(),
        productId: uuidSchema.optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

// --- H. Notifications & Preferences ---

export const UpdateNotificationPreferencesRequestSchema = z
  .object({
    channels: z
      .array(
        z.object({
          channel: z.enum(['EMAIL', 'IN_APP']),
          enabled: z.boolean(),
        }).strict()
      )
      .min(1),
    categories: z
      .array(
        z.object({
          category: z.enum([
            'TEAM_INVITATION',
            'OWNERSHIP_TRANSFER',
            'PRODUCT_REVISION',
            'MODERATION_UPDATE',
            'ELIGIBILITY_NOTICE',
          ]),
          enabled: z.boolean(),
        }).strict()
      )
      .min(1),
  })
  .strict();

// --- I. Moderation & Platform Administration ---

export const CreateModerationReportRequestSchema = z
  .object({
    targetType: z.enum(['SHOP', 'PRODUCT', 'CONTACT_METHOD', 'MEDIA_ASSET']),
    targetId: uuidSchema,
    reasonCode: z.enum([
      'PROHIBITED_ITEM',
      'MISLEADING_PRICE',
      'IMPERSONATION',
      'HARASSMENT_OR_ABUSE',
      'SPAM_OR_SCAM',
      'UNSAFE_CONTACT',
      'INAPPROPRIATE_MEDIA',
      'OTHER',
    ]),
    details: z.string().trim().max(1000).optional(),
  })
  .strict();

export const ApplyModerationActionRequestSchema = z
  .object({
    actionType: z.enum([
      'HIDE',
      'RESTRICT',
      'REMOVE',
      'RESTORE',
      'WARN',
      'REQUEST_INFORMATION',
      'ESCALATE',
    ]),
    reasonCode: z.string().trim().min(2).max(80),
    explanation: z.string().trim().min(4).max(2000),
    targetVersion: z.number().int().min(0),
  })
  .strict();

export const CloseModerationCaseRequestSchema = z
  .object({
    outcome: z.enum(['ACTIONED', 'DISMISSED', 'ESCALATED', 'CLOSED']),
    reason: z.string().trim().min(2).max(250),
  })
  .strict();

export const SubmitModerationAppealRequestSchema = z
  .object({
    grounds: z.string().trim().min(10).max(2000),
    supportingReferences: z.array(z.string().trim().min(4).max(255)).max(5).optional(),
  })
  .strict();

export const DecideModerationAppealRequestSchema = z
  .object({
    outcome: z.enum(['UPHELD', 'OVERTURNED']),
    reason: z.string().trim().min(4).max(500),
  })
  .strict();

export const RecordEligibilityCheckRequestSchema = z
  .object({
    sourceType: z.enum(['EMAIL_DOMAIN', 'AUTHORIZED_SOURCE', 'MANUAL_REVIEW']),
    outcome: z.enum(['MATCH', 'NO_MATCH', 'UNAVAILABLE', 'INCONCLUSIVE']),
    checkedAt: z.string().datetime({ offset: true }),
    reference: z.string().trim().max(100).optional(),
  })
  .strict();

export const DecideEligibilityCaseRequestSchema = z
  .object({
    decision: z.enum(['ELIGIBLE', 'INELIGIBLE', 'NEEDS_MORE_INFORMATION', 'EXPIRED']),
    reasonCode: z.string().trim().min(2).max(80),
    validUntil: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

export const UpdatePlatformPolicyRequestSchema = z
  .object({
    value: z.record(z.string(), z.unknown()),
    effectiveAt: z.string().datetime({ offset: true }),
    changeReason: z.string().trim().min(4).max(500),
  })
  .strict();

export const ReplayDeadLetterJobRequestSchema = z
  .object({
    reason: z.string().trim().min(4).max(250),
    approvalReference: z.string().trim().max(120).optional(),
  })
  .strict();
