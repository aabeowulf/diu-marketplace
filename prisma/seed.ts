import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { ensurePgliteMigrated, getDb } from '../src/lib/db';
import { hashPassword, sha256Hex } from '../src/lib/crypto';
import { getConfig } from '../src/lib/env';
import { ensureS3PrivateBuckets, getPrivateObject, putPrivateObject } from '../src/lib/integrations/storage';

// Minimal valid 1x1 PNG bytes for safe synthetic local derivative seeding when needed,
// plus crisp static SVG/PNG campus product visuals generated in storage/media/approved.
function createSamplePngBuffer(r: number, g: number, b: number): Buffer {
  // Deterministic minimal valid PNG (8x8 solid swatch) using raw zlib deflate
  const width = 64;
  const height = 64;
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 3 + 1);
    raw[rowStart] = 0; // filter none
    for (let x = 0; x < width; x++) {
      const px = rowStart + 1 + x * 3;
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
    }
  }
  const compressed = zlib.deflateSync(raw);

  function crc32(buf: Buffer): number {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c ^= buf[i]!;
      for (let k = 0; k < 8; k++) {
        c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
      }
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function chunk(type: string, data: Buffer): Buffer {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const t = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.concat([t, data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(crcBuf), 0);
    return Buffer.concat([len, t, data, crc]);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', compressed),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export async function runSeed(): Promise<void> {
  await ensurePgliteMigrated();
  const db = getDb();
  const cfg = getConfig();

  if (cfg.mediaStorageBackend === 's3') {
    await ensureS3PrivateBuckets();
  }

  // Check idempotency: if admin roles already exist, skip duplicate seeding
  const existingRole = await db.adminRole.findUnique({
    where: { roleKey: 'ELIGIBILITY_REVIEWER' },
  });
  if (existingRole) {
    if (cfg.mediaStorageBackend === 's3') {
      const readyDerivs = await db.mediaDerivative.findMany({
        where: { mediaAsset: { assetStatus: 'READY' } },
      });
      const fallbackPng = createSamplePngBuffer(29, 78, 216);
      for (const d of readyDerivs) {
        const present = await getPrivateObject('approved', d.storageObjectKey);
        if (!present) {
          const localCandidate = path.resolve(process.cwd(), cfg.mediaStorageRoot, d.storageObjectKey);
          const bytes = fs.existsSync(localCandidate) ? fs.readFileSync(localCandidate) : fallbackPng;
          await putPrivateObject('approved', d.storageObjectKey, bytes, d.mimeType);
        }
      }
    }
    console.log('Seed already present; skipping.');
    return;
  }

  // 1. Seed 4 Admin Roles & Granular Permissions (T38–T40)
  const roles = [
    { key: 'ELIGIBILITY_REVIEWER', name: 'Eligibility Reviewer' },
    { key: 'MODERATOR', name: 'Moderator' },
    { key: 'CONFIGURATION_ADMIN', name: 'Configuration Administrator' },
    { key: 'AUDITOR', name: 'Auditor' },
  ];

  const roleRecords: Record<string, string> = {};
  for (const r of roles) {
    const created = await db.adminRole.create({
      data: { roleKey: r.key, roleName: r.name, isPrivileged: true, isActive: true },
    });
    roleRecords[r.key] = created.id;
  }

  const permissions = [
    { key: 'eligibility:read', desc: 'View eligibility cases', scope: 'ELIGIBILITY', role: 'ELIGIBILITY_REVIEWER' },
    { key: 'eligibility:decide', desc: 'Record checks & decisions', scope: 'ELIGIBILITY', role: 'ELIGIBILITY_REVIEWER' },
    { key: 'moderation:read', desc: 'View moderation cases & appeals', scope: 'MODERATION', role: 'MODERATOR' },
    { key: 'moderation:act', desc: 'Apply moderation actions & decide appeals', scope: 'MODERATION', role: 'MODERATOR' },
    { key: 'policy:manage', desc: 'List and update platform policies', scope: 'CONFIGURATION', role: 'CONFIGURATION_ADMIN' },
    { key: 'ops:jobs', desc: 'Inspect and replay dead-letter jobs', scope: 'CONFIGURATION', role: 'CONFIGURATION_ADMIN' },
    { key: 'analytics:platform', desc: 'View platform aggregate analytics', scope: 'CONFIGURATION', role: 'CONFIGURATION_ADMIN' },
    { key: 'audit:read', desc: 'Search append-only audit events', scope: 'AUDIT', role: 'AUDITOR' },
  ];

  for (const p of permissions) {
    const perm = await db.adminPermission.create({
      data: { permissionKey: p.key, description: p.desc, resourceScope: p.scope },
    });
    const roleId = roleRecords[p.role];
    if (roleId) {
      await db.adminRolePermission.create({
        data: { adminRoleId: roleId, adminPermissionId: perm.id },
      });
    }
  }

  // 2. Seed Shop Categories (T19)
  const shopCats = [
    { key: 'electronics-tech', en: 'Electronics & Tech', bn: 'ইলেকট্রনিক্স ও টেক', sort: 1 },
    { key: 'books-notes', en: 'Books & Study Notes', bn: 'বই ও নোটস', sort: 2 },
    { key: 'campus-fashion', en: 'Fashion & Apparel', bn: 'ফ্যাশন ও পোশাক', sort: 3 },
    { key: 'accessories', en: 'Accessories', bn: 'অ্যাক্সেসরিজ', sort: 4 },
    { key: 'stationery-craft', en: 'Stationery & Crafts', bn: 'স্টেশনারি ও ক্রাফট', sort: 5 },
    { key: 'dorm-living', en: 'Hostel & Living', bn: 'হোস্টেল ও লিভিং', sort: 6 },
  ];
  const shopCatMap: Record<string, string> = {};
  for (const c of shopCats) {
    const row = await db.shopCategory.create({
      data: { categoryKey: c.key, nameEn: c.en, nameBn: c.bn, sortOrder: c.sort },
    });
    shopCatMap[c.key] = row.id;
  }

  // 3. Seed Product Categories (T21) & Attribute Definitions (T22)
  const prodCats = [
    { key: 'electronics', en: 'Electronics', bn: 'ইলেকট্রনিক্স', sort: 1 },
    { key: 'books', en: 'Books', bn: 'বই', sort: 2 },
    { key: 'fashion', en: 'Fashion', bn: 'ফ্যাশন', sort: 3 },
    { key: 'accessories', en: 'Accessories', bn: 'অ্যাক্সেসরিজ', sort: 4 },
    { key: 'stationery', en: 'Stationery', bn: 'স্টেশনারি', sort: 5 },
    { key: 'home-living', en: 'Home & Living', bn: 'হোম ও লিভিং', sort: 6 },
  ];
  const prodCatMap: Record<string, string> = {};
  for (const c of prodCats) {
    const row = await db.productCategory.create({
      data: { categoryKey: c.key, nameEn: c.en, nameBn: c.bn, sortOrder: c.sort },
    });
    prodCatMap[c.key] = row.id;
  }

  await db.productAttributeDefinition.createMany({
    data: [
      {
        productCategoryId: prodCatMap['electronics']!,
        attributeKey: 'condition',
        labelEn: 'Condition',
        labelBn: 'অবস্থা',
        valueType: 'ENUM',
        isRequired: true,
        validationConfig: { enum: ['Brand New', 'Like New', 'Used - Good'] },
      },
      {
        productCategoryId: prodCatMap['electronics']!,
        attributeKey: 'warranty_note',
        labelEn: 'Warranty Info',
        labelBn: 'ওয়ারেন্টি তথ্য',
        valueType: 'TEXT',
        isRequired: false,
      },
      {
        productCategoryId: prodCatMap['books']!,
        attributeKey: 'department',
        labelEn: 'DIU Department',
        labelBn: 'বিভাগ',
        valueType: 'TEXT',
        isRequired: true,
      },
      {
        productCategoryId: prodCatMap['books']!,
        attributeKey: 'semester',
        labelEn: 'Semester',
        labelBn: 'সেমিস্টার',
        valueType: 'TEXT',
        isRequired: false,
      },
    ],
  });

  // 4. Seed Product Tags (T23)
  const tagDefs = [
    { key: 'campus-pickup', en: 'Campus Pickup', bn: 'ক্যাম্পাস পিকআপ' },
    { key: 'student-made', en: 'Student Made', bn: 'শিক্ষার্থীর তৈরি' },
    { key: 'like-new', en: 'Like New', bn: 'নতুনের মতো' },
    { key: 'negotiable', en: 'Negotiable', bn: 'আলোচনা সাপেক্ষ' },
    { key: 'cse-essential', en: 'CSE Essential', bn: 'সিএসই প্রয়োজনীয়' },
  ];
  const tagMap: Record<string, string> = {};
  for (const t of tagDefs) {
    const row = await db.productTag.create({
      data: { tagKey: t.key, nameEn: t.en, nameBn: t.bn },
    });
    tagMap[t.key] = row.id;
  }

  // 5. Seed Synthetic Local Dev Accounts (never real student data)
  const devPassword = process.env.SEED_DEV_PASSWORD ?? 'DiuMarket@2026!';
  const pwHash = await hashPassword(devPassword);

  const createAccount = async (opts: {
    displayName: string;
    email: string;
    eligible: boolean;
    adminRoleKeys?: string[];
  }) => {
    const acc = await db.account.create({
      data: { displayName: opts.displayName, preferredLocale: 'en' },
    });
    await db.accountEmail.create({
      data: {
        accountId: acc.id,
        emailOriginal: opts.email,
        emailNormalized: opts.email.toLowerCase(),
        verificationStatus: 'VERIFIED',
        isPrimary: true,
        verifiedAt: new Date(),
      },
    });
    await db.accountLocalCredential.create({
      data: {
        accountId: acc.id,
        passwordHash: pwHash,
        mfaEnabled: Boolean(opts.adminRoleKeys?.length),
      },
    });
    if (opts.eligible) {
      const kase = await db.eligibilityCase.create({
        data: {
          accountId: acc.id,
          caseStatus: 'ELIGIBLE',
          isCurrent: true,
          verificationRoute: 'INSTITUTIONAL_EMAIL',
          validFrom: new Date(),
          validUntil: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
          closedAt: new Date(),
        },
      });
      await db.eligibilityDecision.create({
        data: {
          eligibilityCaseId: kase.id,
          decision: 'ELIGIBLE',
          decisionReasonCode: 'SEED_SYNTHETIC_STUDENT',
          effectiveUntil: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
        },
      });
    }
    if (opts.adminRoleKeys) {
      for (const rk of opts.adminRoleKeys) {
        const rid = roleRecords[rk];
        if (rid) {
          await db.adminRoleAssignment.create({
            data: {
              accountId: acc.id,
              adminRoleId: rid,
              assignedByAccountId: acc.id,
            },
          });
        }
      }
    }
    return acc;
  };

  const adminAcc = await createAccount({
    displayName: 'Platform Steward (Admin)',
    email: 'admin.demo@diu.edu.bd',
    eligible: true,
    adminRoleKeys: ['ELIGIBILITY_REVIEWER', 'MODERATOR', 'CONFIGURATION_ADMIN', 'AUDITOR'],
  });

  const ownerAcc = await createAccount({
    displayName: 'Rafiq Hasan',
    email: 'rafiq.cse@diu.edu.bd',
    eligible: true,
  });

  const managerAcc = await createAccount({
    displayName: 'Nusrat Jahan',
    email: 'nusrat.bba@diu.edu.bd',
    eligible: true,
  });

  const editorAcc = await createAccount({
    displayName: 'Tanvir Ahmed',
    email: 'tanvir.swe@diu.edu.bd',
    eligible: true,
  });

  const owner2Acc = await createAccount({
    displayName: 'Farhana Akter',
    email: 'farhana.eee@diu.edu.bd',
    eligible: true,
  });

  const pendingStudent = await createAccount({
    displayName: 'Sadia Islam',
    email: 'sadia.new@diu.edu.bd',
    eligible: false,
  });

  await db.eligibilityCase.create({
    data: {
      accountId: pendingStudent.id,
      caseStatus: 'PENDING',
      isCurrent: true,
      verificationRoute: 'MANUAL_EXCEPTION',
    },
  });

  // 6. Seed Default Versioned Platform Policies (T42)
  const defaultPolicies = [
    { key: 'shop_team_max_members', value: { maxMembers: 10 } },
    { key: 'invitation_expiry_hours', value: { hours: 168 } },
    { key: 'ownership_transfer_expiry_hours', value: { hours: 72 } },
    { key: 'shop_deletion_recovery_days', value: { days: 30 } },
    { key: 'graduation_grace_days', value: { days: 60 } },
  ];
  for (const pol of defaultPolicies) {
    await db.platformPolicy.create({
      data: {
        policyKey: pol.key,
        scopeType: 'GLOBAL',
        policyValue: pol.value,
        version: 1,
        updatedByAccountId: adminAcc.id,
      },
    });
  }

  // 7. Helper to create clean local approved media assets in private storage
  const storageApprovedDir = path.resolve(process.cwd(), cfg.mediaStorageRoot, 'approved');
  const storageQuarantineDir = path.resolve(process.cwd(), cfg.mediaStorageRoot, 'quarantine');
  fs.mkdirSync(storageApprovedDir, { recursive: true });
  fs.mkdirSync(storageQuarantineDir, { recursive: true });

  const createReadyMedia = async (shopId: string, uploaderId: string, label: string, rgb: [number, number, number]) => {
    const pngBuf = createSamplePngBuffer(rgb[0], rgb[1], rgb[2]);
    const checksum = sha256Hex(pngBuf);
    const id = crypto.randomUUID();
    const origKey = `quarantine/${shopId}/${id}.png`;
    const derivKey = `approved/${shopId}/${id}_card.png`;
    const thumbKey = `approved/${shopId}/${id}_thumb.png`;
    await putPrivateObject('quarantine', origKey, pngBuf, 'image/png');
    await putPrivateObject('approved', derivKey, pngBuf, 'image/png');
    await putPrivateObject('approved', thumbKey, pngBuf, 'image/png');

    const asset = await db.mediaAsset.create({
      data: {
        id,
        uploadedByAccountId: uploaderId,
        shopId,
        storageProviderKey: cfg.mediaStorageBackend === 's3' ? 's3_compatible' : 'local_fs',
        bucketKey: origKey,
        originalFilename: `${label}.png`,
        declaredMimeType: 'image/png',
        detectedMimeType: 'image/png',
        fileSizeBytes: BigInt(pngBuf.length),
        sha256Checksum: checksum,
        widthPx: 64,
        heightPx: 64,
        assetStatus: 'READY',
        scanResult: 'CLEAN',
        approvedAt: new Date(),
      },
    });
    await db.mediaDerivative.createMany({
      data: [
        {
          mediaAssetId: asset.id,
          derivativeKind: 'CARD',
          storageObjectKey: derivKey,
          mimeType: 'image/png',
          fileSizeBytes: BigInt(pngBuf.length),
          widthPx: 64,
          heightPx: 64,
        },
        {
          mediaAssetId: asset.id,
          derivativeKind: 'THUMBNAIL',
          storageObjectKey: thumbKey,
          mimeType: 'image/png',
          fileSizeBytes: BigInt(pngBuf.length),
          widthPx: 64,
          heightPx: 64,
        },
      ],
    });
    return asset;
  };

  // 8. Seed Shop 1: DIU Tech Corner (with Owner, Manager, Editor, Contacts, Location, Products)
  const shop1 = await db.shop.create({
    data: {
      primaryCategoryId: shopCatMap['electronics-tech']!,
      shopStatus: 'PUBLISHED',
      createdByAccountId: ownerAcc.id,
      publishedAt: new Date(),
    },
  });
  await db.shopProfile.create({
    data: {
      shopId: shop1.id,
      displayName: 'DIU Tech Corner',
      tagline: 'Pre-loved laptops, peripherals & CSE study gear on campus',
      description:
        'Student-run campus tech desk at Daffodil Smart City. Inspect hardware in person near AB-4 before deciding — direct contact, zero middleman fees.',
      brandColor: '#EA580C',
    },
  });
  await db.shopSlugHistory.create({
    data: {
      shopId: shop1.id,
      slug: 'diu-tech-corner',
      normalizedSlug: 'diu-tech-corner',
      slugStatus: 'CURRENT',
      isCurrent: true,
    },
  });
  await db.shopMembership.createMany({
    data: [
      { shopId: shop1.id, accountId: ownerAcc.id, shopRole: 'OWNER', createdByAccountId: ownerAcc.id },
      { shopId: shop1.id, accountId: managerAcc.id, shopRole: 'MANAGER', createdByAccountId: ownerAcc.id },
      { shopId: shop1.id, accountId: editorAcc.id, shopRole: 'EDITOR', createdByAccountId: ownerAcc.id },
    ],
  });
  await db.shopSecondaryCategory.create({
    data: { shopId: shop1.id, shopCategoryId: shopCatMap['accessories']! },
  });
  const shop1Contact1 = await db.shopContactMethod.create({
    data: {
      shopId: shop1.id,
      channelType: 'WHATSAPP',
      displayLabel: 'WhatsApp Desk',
      destinationInput: '+8801700001122',
      destinationNormalized: '+8801700001122',
      validationStatus: 'VALID',
      isPublic: true,
      displayOrder: 0,
      validatedAt: new Date(),
    },
  });
  await db.shopContactMethod.create({
    data: {
      shopId: shop1.id,
      channelType: 'EMAIL',
      displayLabel: 'Shop Email',
      destinationInput: 'techcorner@diu.edu.bd',
      destinationNormalized: 'techcorner@diu.edu.bd',
      validationStatus: 'VALID',
      isPublic: true,
      displayOrder: 1,
      validatedAt: new Date(),
    },
  });
  await db.shopPublicLocation.create({
    data: {
      shopId: shop1.id,
      locationKind: 'PUBLIC_PICKUP_LANDMARK',
      publicLabel: 'Daffodil Smart City, AB-4 Main Gate',
      isVisible: true,
    },
  });

  const mediaKeyboard = await createReadyMedia(shop1.id, ownerAcc.id, 'mechanical-keyboard', [30, 41, 59]);
  const mediaHeadphones = await createReadyMedia(shop1.id, ownerAcc.id, 'wireless-headphones', [234, 88, 12]);
  const mediaLaptop = await createReadyMedia(shop1.id, ownerAcc.id, 'macbook-air', [51, 65, 85]);

  const prod1 = await db.product.create({
    data: {
      shopId: shop1.id,
      productCategoryId: prodCatMap['electronics']!,
      title: 'Keychron K2 Mechanical Keyboard (Red Switch)',
      shortDescription: 'Compact 75% wireless mechanical keyboard, lightly used for 1 semester.',
      description:
        'Clean hot-swappable Keychron K2 with original USB-C cable and Mac/Windows keycaps. Available for live typing test near Knowledge Tower.',
      pricingMode: 'FIXED_PRICE',
      basePrice: '4500.00',
      currencyCode: 'BDT',
      availabilityStatus: 'AVAILABLE',
      productStatus: 'PUBLISHED',
      publishedVersion: 1,
      publishedAt: new Date(),
      createdByAccountId: ownerAcc.id,
    },
  });
  await db.productMedia.create({
    data: {
      productId: prod1.id,
      mediaAssetId: mediaKeyboard.id,
      displayOrder: 0,
      altText: 'Keychron K2 wireless mechanical keyboard',
      isPrimary: true,
    },
  });
  await db.productTagAssignment.createMany({
    data: [
      { productId: prod1.id, productTagId: tagMap['campus-pickup']! },
      { productId: prod1.id, productTagId: tagMap['cse-essential']! },
    ],
  });
  await db.productVariant.createMany({
    data: [
      {
        productId: prod1.id,
        variantLabel: 'White Backlight / Gateron Red',
        optionValues: { Switch: 'Gateron Red', Backlight: 'White LED' },
        displayOrder: 0,
      },
      {
        productId: prod1.id,
        variantLabel: 'RGB Aluminum Frame',
        optionValues: { Switch: 'Gateron Brown', Frame: 'Aluminum' },
        priceOverride: '5200.00',
        displayOrder: 1,
      },
    ],
  });

  const prod2 = await db.product.create({
    data: {
      shopId: shop1.id,
      productCategoryId: prodCatMap['accessories']!,
      title: 'Sony WH-CH720N Wireless ANC Headphones',
      shortDescription: 'Noise-cancelling over-ear headphones ideal for hostel & library study.',
      description: 'Excellent battery life (30+ hours) and clean ear cushions. Includes 3.5mm audio cable.',
      pricingMode: 'FIXED_PRICE',
      basePrice: '8500.00',
      currencyCode: 'BDT',
      availabilityStatus: 'AVAILABLE',
      productStatus: 'PUBLISHED',
      publishedVersion: 1,
      publishedAt: new Date(),
      createdByAccountId: managerAcc.id,
    },
  });
  await db.productMedia.create({
    data: {
      productId: prod2.id,
      mediaAssetId: mediaHeadphones.id,
      displayOrder: 0,
      altText: 'Sony wireless noise cancelling headphones',
      isPrimary: true,
    },
  });

  const prod3 = await db.product.create({
    data: {
      shopId: shop1.id,
      productCategoryId: prodCatMap['electronics']!,
      title: 'MacBook Air M1 (8GB / 256GB) — Student Upgrade',
      shortDescription: '91% battery health, scratch-free body, original box & charger included.',
      description: 'Used carefully for Flutter and web labs. Contact for campus inspection.',
      pricingMode: 'PRICE_ON_REQUEST',
      basePrice: null,
      currencyCode: 'BDT',
      availabilityStatus: 'CONTACT_FOR_AVAILABILITY',
      productStatus: 'PUBLISHED',
      publishedVersion: 1,
      publishedAt: new Date(),
      createdByAccountId: ownerAcc.id,
    },
  });
  await db.productMedia.create({
    data: {
      productId: prod3.id,
      mediaAssetId: mediaLaptop.id,
      displayOrder: 0,
      altText: 'MacBook Air M1 laptop',
      isPrimary: true,
    },
  });

  // Pending Editor revision on prod1 to showcase WF-03
  await db.productRevision.create({
    data: {
      productId: prod1.id,
      submittedByAccountId: editorAcc.id,
      basePublishedVersion: 1,
      payloadSchemaVersion: 1,
      proposedSnapshot: {
        schemaVersion: 1,
        title: 'Keychron K2 Mechanical Keyboard (Hot-Swappable)',
        shortDescription: 'Compact 75% wireless mechanical keyboard with Mac/Windows keycaps.',
        priceMode: 'FIXED_PRICE',
        price: '4300.00',
        currency: 'BDT',
      },
      revisionStatus: 'PENDING',
    },
  });

  // 9. Seed Shop 2: Ashulia Book & Stationery Hub
  const shop2 = await db.shop.create({
    data: {
      primaryCategoryId: shopCatMap['books-notes']!,
      shopStatus: 'PUBLISHED',
      createdByAccountId: owner2Acc.id,
      publishedAt: new Date(),
    },
  });
  await db.shopProfile.create({
    data: {
      shopId: shop2.id,
      displayName: 'Ashulia Book & Stationery Hub',
      tagline: 'Printed lab manuals, semester textbooks & engineering kits',
      description: 'Curated semester textbooks, spiral-bound notes, and lab kits maintained by EEE seniors.',
      brandColor: '#0F766E',
    },
  });
  await db.shopSlugHistory.create({
    data: {
      shopId: shop2.id,
      slug: 'ashulia-book-hub',
      normalizedSlug: 'ashulia-book-hub',
      slugStatus: 'CURRENT',
      isCurrent: true,
    },
  });
  await db.shopMembership.create({
    data: { shopId: shop2.id, accountId: owner2Acc.id, shopRole: 'OWNER', createdByAccountId: owner2Acc.id },
  });
  await db.shopContactMethod.create({
    data: {
      shopId: shop2.id,
      channelType: 'WHATSAPP',
      displayLabel: 'Order & Inquiry WhatsApp',
      destinationInput: '+8801800003344',
      destinationNormalized: '+8801800003344',
      validationStatus: 'VALID',
      isPublic: true,
      displayOrder: 0,
      validatedAt: new Date(),
    },
  });
  await db.shopPublicLocation.create({
    data: {
      shopId: shop2.id,
      locationKind: 'CAMPUS_AREA',
      publicLabel: 'Central Library Plaza, DSC',
      isVisible: true,
    },
  });

  const mediaBook = await createReadyMedia(shop2.id, owner2Acc.id, 'algorithms-book', [15, 118, 110]);
  const prod4 = await db.product.create({
    data: {
      shopId: shop2.id,
      productCategoryId: prodCatMap['books']!,
      title: 'Introduction to Algorithms (CLRS 4th Ed Print)',
      shortDescription: 'Clean binding, no highlights, essential for CSE221 & CSE321.',
      description: 'Crisp high-quality campus print edition.',
      pricingMode: 'FIXED_PRICE',
      basePrice: '650.00',
      currencyCode: 'BDT',
      availabilityStatus: 'AVAILABLE',
      productStatus: 'PUBLISHED',
      publishedVersion: 1,
      publishedAt: new Date(),
      createdByAccountId: owner2Acc.id,
    },
  });
  await db.productMedia.create({
    data: {
      productId: prod4.id,
      mediaAssetId: mediaBook.id,
      displayOrder: 0,
      altText: 'Algorithms textbook',
      isPrimary: true,
    },
  });

  // 10. Seed sample analytics aggregates (T52-T53) & notification (T48)
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  await db.shopDailyAggregate.create({
    data: {
      shopId: shop1.id,
      metricDay: today,
      shopViewCount: BigInt(48),
      productViewCount: BigInt(112),
      contactClickCount: BigInt(19),
    },
  });
  await db.productDailyAggregate.create({
    data: {
      productId: prod1.id,
      metricDay: today,
      productViewCount: BigInt(54),
      contactClickCount: BigInt(11),
    },
  });

  await db.notification.create({
    data: {
      recipientAccountId: ownerAcc.id,
      notificationType: 'PRODUCT_REVISION',
      channelType: 'IN_APP',
      templateKey: 'revision_submitted_v1',
      relatedEntityType: 'PRODUCT',
      relatedEntityId: prod1.id,
      notificationStatus: 'SENT',
      safeTitle: 'New product revision awaiting your review',
      safeBody: 'Tanvir Ahmed proposed an update to Keychron K2 Mechanical Keyboard.',
      sentAt: new Date(),
    },
  });

  // Sample analytics contact event referencing shop1Contact1 so contact analytics stays consistent
  await db.analyticsEvent.create({
    data: {
      eventType: 'CONTACT_CLICK',
      shopId: shop1.id,
      contactMethodId: shop1Contact1.id,
      eventDay: today,
      trafficClass: 'HUMAN_LIKELY',
      aggregationStatus: 'AGGREGATED',
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
  });

  console.log('DIU Marketplace synthetic seed completed successfully.');
}

if (require.main === module) {
  runSeed()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
