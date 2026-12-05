import {
  MediaAsset,
  MediaDerivative,
  Prisma,
  Product,
  ProductAttributeDefinition,
  ProductAttributeValue,
  ProductCategory,
  ProductMedia,
  ProductRevision,
  ProductTag,
  ProductTagAssignment,
  ProductVariant,
  Shop,
  ShopCategory,
  ShopContactMethod,
  ShopInvitation,
  ShopMembership,
  ShopOwnershipTransfer,
  ShopProfile,
  ShopPublicLocation,
  ShopSecondaryCategory,
  ShopSlugHistory,
} from '@prisma/client';
import { ApiException } from '../../lib/errors';
import {
  MediaAssetDTO,
  OwnershipTransferDTO,
  ProductManagementDTO,
  ProductRevisionDTO,
  PublicCategoryDTO,
  PublicMediaRefDTO,
  PublicProductDetailDTO,
  PublicProductSummaryDTO,
  PublicShopDetailDTO,
  PublicShopSummaryDTO,
  ShopInvitationDTO,
  ShopManagementDTO,
} from '../../lib/dto/allowlists';
import { mapD16StatusToD17Concept } from '../shop/lifecycle';

export function mediaUrlFor(mediaAssetId: string, kind: 'CARD' | 'THUMBNAIL' = 'CARD'): string {
  return `/api/v1/media/${mediaAssetId}/public?kind=${kind}`;
}

export function toPublicCategoryDto(cat: ShopCategory | ProductCategory): PublicCategoryDTO {
  return {
    id: cat.id,
    parentCategoryId: cat.parentCategoryId,
    categoryKey: cat.categoryKey,
    nameEn: cat.nameEn,
    nameBn: cat.nameBn,
    sortOrder: cat.sortOrder,
  };
}

export function toPublicMediaRef(
  pm: ProductMedia & { mediaAsset: MediaAsset }
): PublicMediaRefDTO | null {
  if (pm.mediaAsset.assetStatus !== 'READY') return null;
  return {
    mediaAssetId: pm.mediaAssetId,
    altText: pm.altText,
    isPrimary: pm.isPrimary,
    displayOrder: pm.displayOrder,
    url: mediaUrlFor(pm.mediaAssetId, 'CARD'),
    thumbnailUrl: mediaUrlFor(pm.mediaAssetId, 'THUMBNAIL'),
  };
}

export type HydratedPublicProduct = Product & {
  shop: Shop & {
    profile: ShopProfile | null;
    slugHistory: ShopSlugHistory[];
    contactMethods?: ShopContactMethod[];
    publicLocation?: ShopPublicLocation | null;
  };
  productCategory: ProductCategory;
  tagAssignments: Array<ProductTagAssignment & { productTag: ProductTag }>;
  media: Array<ProductMedia & { mediaAsset: MediaAsset }>;
  variants?: ProductVariant[];
  attributeValues?: Array<ProductAttributeValue & { attributeDefinition: ProductAttributeDefinition }>;
};

export function toPublicProductSummary(p: HydratedPublicProduct): PublicProductSummaryDTO {
  const currentSlug =
    p.shop.slugHistory.find((s) => s.isCurrent)?.slug ??
    p.shop.slugHistory[0]?.slug ??
    p.shop.id;
  const readyMedia = p.media
    .map(toPublicMediaRef)
    .filter((m): m is PublicMediaRefDTO => m !== null)
    .sort((a, b) => a.displayOrder - b.displayOrder);
  const primary = readyMedia.find((m) => m.isPrimary) ?? readyMedia[0] ?? null;

  return {
    id: p.id,
    shopId: p.shopId,
    shopSlug: currentSlug,
    shopName: p.shop.profile?.displayName ?? 'DIU Shop',
    title: p.title,
    shortDescription: p.shortDescription,
    priceMode: p.pricingMode,
    price: p.basePrice ? p.basePrice.toFixed(2) : null,
    currency: p.currencyCode,
    availabilityStatus: p.availabilityStatus,
    category: toPublicCategoryDto(p.productCategory),
    tags: p.tagAssignments
      .filter((t) => t.productTag.tagStatus === 'ACTIVE')
      .map((t) => ({
        id: t.productTag.id,
        tagKey: t.productTag.tagKey,
        nameEn: t.productTag.nameEn,
        nameBn: t.productTag.nameBn,
      })),
    primaryMedia: primary,
    publishedAt: p.publishedAt ? p.publishedAt.toISOString() : null,
  };
}

export function toPublicProductDetail(p: HydratedPublicProduct): PublicProductDetailDTO {
  const summary = toPublicProductSummary(p);
  const media = p.media
    .map(toPublicMediaRef)
    .filter((m): m is PublicMediaRefDTO => m !== null)
    .sort((a, b) => a.displayOrder - b.displayOrder);

  return {
    ...summary,
    description: p.description,
    publishedVersion: p.publishedVersion,
    variants: (p.variants ?? [])
      .filter((v) => v.isActive)
      .sort((a, b) => a.displayOrder - b.displayOrder)
      .map((v) => ({
        id: v.id,
        variantLabel: v.variantLabel,
        optionValues: v.optionValues as Record<string, unknown>,
        priceOverride: v.priceOverride ? v.priceOverride.toFixed(2) : null,
        displayOrder: v.displayOrder,
      })),
    attributes: (p.attributeValues ?? []).map((av) => ({
      attributeKey: av.attributeDefinition.attributeKey,
      labelEn: av.attributeDefinition.labelEn,
      value:
        av.valueText ??
        (av.valueNumber !== null ? Number(av.valueNumber) : null) ??
        av.valueBoolean ??
        (av.valueJson as Record<string, unknown> | null) ??
        null,
    })),
    media,
    shopContacts: (p.shop.contactMethods ?? [])
      .filter((c) => c.isPublic && c.validationStatus === 'VALID')
      .sort((a, b) => a.displayOrder - b.displayOrder)
      .map((c) => ({
        id: c.id,
        channelType: c.channelType,
        label: c.displayLabel,
        destination: c.destinationNormalized,
        validationStatus: c.validationStatus,
      })),
    shopLocation:
      p.shop.publicLocation && p.shop.publicLocation.isVisible
        ? {
            locationType: p.shop.publicLocation.locationKind,
            label: p.shop.publicLocation.publicLabel,
          }
        : null,
  };
}

export type HydratedPublicShop = Shop & {
  profile: ShopProfile | null;
  primaryCategory: ShopCategory | null;
  secondaryCategories?: Array<ShopSecondaryCategory & { shopCategory: ShopCategory }>;
  slugHistory: ShopSlugHistory[];
  contactMethods?: ShopContactMethod[];
  publicLocation: ShopPublicLocation | null;
  _count?: { products: number };
};

export function toPublicShopSummary(s: HydratedPublicShop, publishedProductCount: number): PublicShopSummaryDTO {
  const currentSlug = s.slugHistory.find((h) => h.isCurrent)?.slug ?? s.id;
  return {
    id: s.id,
    slug: currentSlug,
    displayName: s.profile?.displayName ?? 'DIU Shop',
    tagline: s.profile?.tagline ?? null,
    brandColor: s.profile?.brandColor ?? null,
    primaryCategory: s.primaryCategory ? toPublicCategoryDto(s.primaryCategory) : null,
    publishedProductCount,
    logoUrl: s.profile?.logoMediaAssetId ? mediaUrlFor(s.profile.logoMediaAssetId, 'THUMBNAIL') : null,
    coverUrl: s.profile?.coverMediaAssetId ? mediaUrlFor(s.profile.coverMediaAssetId, 'CARD') : null,
    location:
      s.publicLocation && s.publicLocation.isVisible
        ? {
            locationType: s.publicLocation.locationKind,
            label: s.publicLocation.publicLabel,
          }
        : null,
  };
}

export function toPublicShopDetail(
  s: HydratedPublicShop,
  publishedProducts: HydratedPublicProduct[],
  totalPublishedCount?: number
): PublicShopDetailDTO {
  const summary = toPublicShopSummary(s, totalPublishedCount ?? publishedProducts.length);
  return {
    ...summary,
    description: s.profile?.description ?? null,
    secondaryCategories: (s.secondaryCategories ?? []).map((sc) =>
      toPublicCategoryDto(sc.shopCategory)
    ),
    contacts: (s.contactMethods ?? [])
      .filter((c) => c.isPublic && c.validationStatus === 'VALID')
      .sort((a, b) => a.displayOrder - b.displayOrder)
      .map((c) => ({
        id: c.id,
        channelType: c.channelType,
        label: c.displayLabel,
        destination: c.destinationNormalized,
        validationStatus: c.validationStatus,
      })),
    products: publishedProducts.map(toPublicProductSummary),
  };
}

export function toShopManagementDto(
  shop: Shop & {
    profile: ShopProfile | null;
    slugHistory: ShopSlugHistory[];
    secondaryCategories: ShopSecondaryCategory[];
    contactMethods: ShopContactMethod[];
    publicLocation: ShopPublicLocation | null;
  },
  myRole: string
): ShopManagementDTO {
  const currentSlug = shop.slugHistory.find((s) => s.isCurrent)?.slug ?? shop.id;
  return {
    id: shop.id,
    slug: currentSlug,
    shopStatus: shop.shopStatus,
    conceptualD17State: mapD16StatusToD17Concept(shop.shopStatus),
    displayName: shop.profile?.displayName ?? 'Untitled Shop',
    tagline: shop.profile?.tagline ?? null,
    description: shop.profile?.description ?? null,
    brandColor: shop.profile?.brandColor ?? null,
    primaryCategoryId: shop.primaryCategoryId,
    secondaryCategoryIds: shop.secondaryCategories.map((sc) => sc.shopCategoryId),
    myRole,
    rowVersion: String(shop.rowVersion),
    publishedAt: shop.publishedAt ? shop.publishedAt.toISOString() : null,
    pausedAt: shop.pausedAt ? shop.pausedAt.toISOString() : null,
    deletionRequestedAt: shop.deletionRequestedAt
      ? shop.deletionRequestedAt.toISOString()
      : null,
    recoveryDeadlineAt: shop.recoveryDeadlineAt
      ? shop.recoveryDeadlineAt.toISOString()
      : null,
    contacts: shop.contactMethods
      .sort((a, b) => a.displayOrder - b.displayOrder)
      .map((c) => ({
        id: c.id,
        channelType: c.channelType,
        label: c.displayLabel,
        destination: c.destinationNormalized,
        validationStatus: c.validationStatus,
      })),
    location: shop.publicLocation
      ? {
          locationType: shop.publicLocation.locationKind,
          label: shop.publicLocation.publicLabel,
        }
      : null,
  };
}

export function toProductManagementDto(
  p: Product & {
    tagAssignments: Array<ProductTagAssignment & { productTag: ProductTag }>;
    variants: ProductVariant[];
    media: Array<ProductMedia & { mediaAsset: MediaAsset }>;
  }
): ProductManagementDTO {
  return {
    id: p.id,
    shopId: p.shopId,
    categoryId: p.productCategoryId,
    title: p.title,
    shortDescription: p.shortDescription,
    description: p.description,
    priceMode: p.pricingMode,
    price: p.basePrice ? p.basePrice.toFixed(2) : null,
    currency: p.currencyCode,
    availabilityStatus: p.availabilityStatus,
    productStatus: p.productStatus,
    publishedVersion: p.publishedVersion,
    rowVersion: String(p.rowVersion),
    tags: p.tagAssignments.map((t) => t.productTag.tagKey),
    variants: p.variants
      .sort((a, b) => a.displayOrder - b.displayOrder)
      .map((v) => ({
        id: v.id,
        variantLabel: v.variantLabel,
        optionValues: v.optionValues as Record<string, unknown>,
        priceOverride: v.priceOverride ? v.priceOverride.toFixed(2) : null,
        displayOrder: v.displayOrder,
        isActive: v.isActive,
      })),
    media: p.media
      .map(toPublicMediaRef)
      .filter((m): m is PublicMediaRefDTO => m !== null)
      .sort((a, b) => a.displayOrder - b.displayOrder),
    updatedAt: p.updatedAt.toISOString(),
  };
}

export function toProductRevisionDto(r: ProductRevision): ProductRevisionDTO {
  return {
    id: r.id,
    productId: r.productId,
    submittedByAccountId: r.submittedByAccountId,
    basePublishedVersion: r.basePublishedVersion,
    payloadSchemaVersion: r.payloadSchemaVersion,
    proposedSnapshot: r.proposedSnapshot as Record<string, unknown>,
    revisionStatus: r.revisionStatus,
    submittedAt: r.submittedAt ? r.submittedAt.toISOString() : null,
    decidedByAccountId: r.decidedByAccountId,
    decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
    decisionReason: r.decisionReason,
    resultingPublishedVersion: r.resultingPublishedVersion,
  };
}

export function toMediaAssetDto(
  asset: MediaAsset & { derivatives: MediaDerivative[] }
): MediaAssetDTO {
  return {
    id: asset.id,
    shopId: asset.shopId,
    assetStatus: asset.assetStatus,
    scanResult: asset.scanResult,
    detectedMimeType: asset.detectedMimeType,
    fileSizeBytes: String(asset.fileSizeBytes),
    widthPx: asset.widthPx,
    heightPx: asset.heightPx,
    approvedAt: asset.approvedAt ? asset.approvedAt.toISOString() : null,
    derivatives:
      asset.assetStatus === 'READY'
        ? asset.derivatives.map((d) => ({
            kind: d.derivativeKind,
            mimeType: d.mimeType,
            widthPx: d.widthPx,
            heightPx: d.heightPx,
            url: mediaUrlFor(
              asset.id,
              d.derivativeKind === 'THUMBNAIL' ? 'THUMBNAIL' : 'CARD'
            ),
          }))
        : [],
  };
}

export function toInvitationDto(
  inv: ShopInvitation & { shop?: { profile: ShopProfile | null } }
): ShopInvitationDTO {
  return {
    id: inv.id,
    shopId: inv.shopId,
    shopName: inv.shop?.profile?.displayName,
    invitedAccountId: inv.invitedAccountId,
    invitedRole: inv.invitedRole,
    invitationStatus: inv.invitationStatus,
    createdAt: inv.createdAt.toISOString(),
    expiresAt: inv.expiresAt.toISOString(),
  };
}

export function toOwnershipTransferDto(tr: ShopOwnershipTransfer): OwnershipTransferDTO {
  return {
    id: tr.id,
    shopId: tr.shopId,
    initiatorAccountId: tr.initiatorAccountId,
    targetAccountId: tr.targetAccountId,
    transferStatus: tr.transferStatus,
    note: tr.note,
    expiresAt: tr.expiresAt.toISOString(),
    createdAt: tr.createdAt.toISOString(),
    respondedAt: tr.respondedAt ? tr.respondedAt.toISOString() : null,
    completedAt: tr.completedAt ? tr.completedAt.toISOString() : null,
    provisionalPendingApproval: true,
  };
}

export function toShopMemberDto(
  m: ShopMembership & { account: { displayName: string } }
) {
  return {
    membershipId: m.id,
    accountId: m.accountId,
    displayName: m.account.displayName,
    role: m.shopRole,
    membershipStatus: m.membershipStatus,
    joinedAt: m.joinedAt.toISOString(),
  };
}

export async function verifyApprovedShopMediaIds(
  tx: Prisma.TransactionClient,
  shopId: string,
  mediaAssetIds: string[]
): Promise<string[]> {
  const uniqueIds = Array.from(new Set(mediaAssetIds));
  if (uniqueIds.length === 0) return [];
  const validAssets = await tx.mediaAsset.count({
    where: {
      id: { in: uniqueIds },
      shopId,
      assetStatus: 'READY',
    },
  });
  if (validAssets !== uniqueIds.length) {
    throw new ApiException({
      status: 409,
      code: 'MEDIA_NOT_APPROVED',
      message: 'All attached media assets must belong to this shop and pass safety scanning (READY).',
    });
  }
  return uniqueIds;
}

export async function syncProductChildRecords(
  tx: Prisma.TransactionClient,
  opts: {
    productId: string;
    shopId: string;
    categoryId: string;
    productTitle: string;
    replace?: boolean;
    variants?: Array<{ name: string; options: Record<string, unknown>; price?: string | null }>;
    tags?: string[];
    mediaAssetIds?: string[];
    attributes?: Record<string, string | number | boolean | Record<string, unknown>>;
  }
): Promise<void> {
  if (opts.variants !== undefined) {
    if (opts.replace) {
      await tx.productVariant.deleteMany({ where: { productId: opts.productId } });
    }
    if (opts.variants.length > 0) {
      await tx.productVariant.createMany({
        data: opts.variants.map((v, i) => ({
          productId: opts.productId,
          variantLabel: v.name,
          optionValues: v.options as Prisma.InputJsonValue,
          priceOverride: v.price ?? null,
          displayOrder: i,
        })),
      });
    }
  }

  if (opts.tags !== undefined) {
    if (opts.replace) {
      await tx.productTagAssignment.deleteMany({ where: { productId: opts.productId } });
    }
    const uniqueTags = Array.from(new Set(opts.tags));
    if (uniqueTags.length > 0) {
      const tagRows = await tx.productTag.findMany({
        where: { tagKey: { in: uniqueTags }, tagStatus: 'ACTIVE' },
      });
      if (tagRows.length > 0) {
        await tx.productTagAssignment.createMany({
          data: tagRows.map((t) => ({ productId: opts.productId, productTagId: t.id })),
          skipDuplicates: true,
        });
      }
    }
  }

  if (opts.mediaAssetIds !== undefined) {
    const uniqueMedia = await verifyApprovedShopMediaIds(tx, opts.shopId, opts.mediaAssetIds);
    if (opts.replace) {
      await tx.productMedia.deleteMany({ where: { productId: opts.productId } });
    }
    if (uniqueMedia.length > 0) {
      await tx.productMedia.createMany({
        data: uniqueMedia.map((mediaAssetId, i) => ({
          productId: opts.productId,
          mediaAssetId,
          displayOrder: i,
          altText: opts.productTitle.slice(0, 180),
          isPrimary: i === 0,
        })),
      });
    }
  }

  if (opts.attributes !== undefined) {
    const entries = Object.entries(opts.attributes);
    if (entries.length > 0) {
      const defs = await tx.productAttributeDefinition.findMany({
        where: {
          productCategoryId: opts.categoryId,
          attributeKey: { in: entries.map(([k]) => k) },
        },
      });
      const defByKey = new Map(defs.map((d) => [d.attributeKey, d]));
      for (const [key, val] of entries) {
        const def = defByKey.get(key);
        if (!def) continue;
        await tx.productAttributeValue.upsert({
          where: {
            productId_attributeDefinitionId: {
              productId: opts.productId,
              attributeDefinitionId: def.id,
            },
          },
          create: {
            productId: opts.productId,
            attributeDefinitionId: def.id,
            valueText: typeof val === 'string' ? val : null,
            valueNumber: typeof val === 'number' ? val : null,
            valueBoolean: typeof val === 'boolean' ? val : null,
            valueJson:
              typeof val === 'object' && val !== null
                ? (val as Prisma.InputJsonValue)
                : Prisma.JsonNull,
          },
          update: {
            valueText: typeof val === 'string' ? val : null,
            valueNumber: typeof val === 'number' ? val : null,
            valueBoolean: typeof val === 'boolean' ? val : null,
            valueJson:
              typeof val === 'object' && val !== null
                ? (val as Prisma.InputJsonValue)
                : Prisma.JsonNull,
          },
        });
      }
    }
  }
}
