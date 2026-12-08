import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { ensurePgliteMigrated, getDb } from '../src/lib/db';
import { hashPassword, sha256Hex } from '../src/lib/crypto';
import { getConfig } from '../src/lib/env';
import { ensureS3PrivateBuckets, getPrivateObject, putPrivateObject } from '../src/lib/integrations/storage';

const SEED_SHOP_TECH_ID = '00000000-0000-4000-8000-000000000001';
const SEED_SHOP_BOOKS_ID = '00000000-0000-4000-8000-000000000002';
const SEED_COMPLETION_EVENT_ID = '00000000-0000-4000-8000-000000000999';

interface SeedMediaSpec {
  key: 'keyboard' | 'headphones' | 'laptop' | 'book';
  id: string;
  shopId: string;
  label: string;
  altText: string;
  rgb: [number, number, number];
}

const SEED_MEDIA_SPECS: readonly SeedMediaSpec[] = [
  {
    key: 'keyboard',
    id: '00000000-0000-4000-8000-000000000101',
    shopId: SEED_SHOP_TECH_ID,
    label: 'mechanical-keyboard',
    altText: 'Keychron K2 wireless mechanical keyboard',
    rgb: [30, 41, 59],
  },
  {
    key: 'headphones',
    id: '00000000-0000-4000-8000-000000000102',
    shopId: SEED_SHOP_TECH_ID,
    label: 'wireless-headphones',
    altText: 'Sony wireless noise cancelling headphones',
    rgb: [234, 88, 12],
  },
  {
    key: 'laptop',
    id: '00000000-0000-4000-8000-000000000103',
    shopId: SEED_SHOP_TECH_ID,
    label: 'macbook-air',
    altText: 'MacBook Air M1 laptop',
    rgb: [51, 65, 85],
  },
  {
    key: 'book',
    id: '00000000-0000-4000-8000-000000000104',
    shopId: SEED_SHOP_BOOKS_ID,
    label: 'algorithms-book',
    altText: 'Algorithms textbook',
    rgb: [15, 118, 110],
  },
];

function createSamplePngBuffer(r: number, g: number, b: number): Buffer {
  // Deterministic minimal valid PNG (64x64 solid swatch) using raw zlib deflate
  const width = 64;
  const height = 64;
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 3 + 1);
    raw[rowStart] = 0;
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
  ihdr[8] = 8;
  ihdr[9] = 2;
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

function getSeedMediaKeys(spec: SeedMediaSpec) {
  return {
    origKey: `quarantine/${spec.shopId}/${spec.id}.png`,
    derivKey: `approved/${spec.shopId}/${spec.id}_card.png`,
    thumbKey: `approved/${spec.shopId}/${spec.id}_thumb.png`,
  };
}

const SEED_STUDIO_FILES: Record<SeedMediaSpec['key'], string> = {
  keyboard: 'keyboard.png',
  headphones: 'headphones.png',
  laptop: 'macbook.png',
  book: 'algorithms-book.png',
};

function loadSeedMediaBuffer(spec: SeedMediaSpec): Buffer {
  const assetPath = path.resolve(
    process.cwd(),
    'public',
    'images',
    'seed',
    SEED_STUDIO_FILES[spec.key]
  );
  try {
    if (fs.existsSync(assetPath)) {
      return fs.readFileSync(assetPath);
    }
  } catch {
    // Fall back to deterministic PNG generator
  }
  return createSamplePngBuffer(spec.rgb[0], spec.rgb[1], spec.rgb[2]);
}

async function ensureSeedMediaObjects(): Promise<Map<SeedMediaSpec['key'], { spec: SeedMediaSpec; pngBuf: Buffer; checksum: string }>> {
  const prepared = new Map<SeedMediaSpec['key'], { spec: SeedMediaSpec; pngBuf: Buffer; checksum: string }>();
  for (const spec of SEED_MEDIA_SPECS) {
    const pngBuf = loadSeedMediaBuffer(spec);
    const checksum = sha256Hex(pngBuf);
    const keys = getSeedMediaKeys(spec);

    await putPrivateObject('quarantine', keys.origKey, pngBuf, 'image/png');
    await putPrivateObject('approved', keys.derivKey, pngBuf, 'image/png');
    await putPrivateObject('approved', keys.thumbKey, pngBuf, 'image/png');

    prepared.set(spec.key, { spec, pngBuf, checksum });
  }
  return prepared;
}

async function repairSeedOwnedMediaObjects(
  resolvedTechShopId: string,
  resolvedBooksShopId: string
): Promise<void> {
  const db = getDb();

  const specById = new Map(SEED_MEDIA_SPECS.map((s) => [s.id, s]));
  const specByAltText = new Map(SEED_MEDIA_SPECS.map((s) => [s.altText, s]));

  const [fixedSeedAssets, legacySeedLinks] = await Promise.all([
    db.mediaAsset.findMany({
      where: { id: { in: SEED_MEDIA_SPECS.map((s) => s.id) }, assetStatus: 'READY' },
      include: { derivatives: { select: { storageObjectKey: true } } },
    }),
    db.productMedia.findMany({
      where: {
        altText: { in: SEED_MEDIA_SPECS.map((s) => s.altText) },
        product: { shopId: { in: [resolvedTechShopId, resolvedBooksShopId] } },
        mediaAsset: { assetStatus: 'READY' },
      },
      include: {
        mediaAsset: { include: { derivatives: { select: { storageObjectKey: true } } } },
      },
    }),
  ]);

  const repairs = new Map<string, SeedMediaSpec>();
  for (const asset of fixedSeedAssets) {
    const spec = specById.get(asset.id);
    if (!spec) continue;
    for (const deriv of asset.derivatives) {
      repairs.set(deriv.storageObjectKey, spec);
    }
  }
  for (const link of legacySeedLinks) {
    if (specById.has(link.mediaAssetId)) continue;
    const spec = specByAltText.get(link.altText);
    if (!spec) continue;
    for (const deriv of link.mediaAsset.derivatives) {
      if (!repairs.has(deriv.storageObjectKey)) {
        repairs.set(deriv.storageObjectKey, spec);
      }
    }
  }

  for (const [objectKey, spec] of repairs.entries()) {
    const existing = await getPrivateObject('approved', objectKey);
    const expectedPng = loadSeedMediaBuffer(spec);
    if (!existing || (existing.length < 512 && expectedPng.length > 512)) {
      await putPrivateObject('approved', objectKey, expectedPng, 'image/png');
    }
  }
}

export async function runSeed(): Promise<void> {
  await ensurePgliteMigrated();
  const db = getDb();
  const cfg = getConfig();

  if (cfg.mediaStorageBackend === 's3') {
    await ensureS3PrivateBuckets();
  }

  // Verify final seed completion markers rather than just the initial role row,
  // recognizing both fixed-ID seeds (explicit SEED_COMPLETION_EVENT_ID) and legacy
  // pre-fixed-ID completed seeds without accepting arbitrary non-seed events.
  const [techById, booksById, techSlug, booksSlug] = await Promise.all([
    db.shop.findUnique({ where: { id: SEED_SHOP_TECH_ID }, select: { id: true } }),
    db.shop.findUnique({ where: { id: SEED_SHOP_BOOKS_ID }, select: { id: true } }),
    db.shopSlugHistory.findFirst({
      where: { normalizedSlug: 'diu-tech-corner', isCurrent: true },
      select: { shopId: true },
    }),
    db.shopSlugHistory.findFirst({
      where: { normalizedSlug: 'ashulia-book-hub', isCurrent: true },
      select: { shopId: true },
    }),
  ]);
  const resolvedTechShopId = techById?.id ?? techSlug?.shopId ?? null;
  const resolvedBooksShopId = booksById?.id ?? booksSlug?.shopId ?? null;

  let seedComplete = false;
  if (resolvedTechShopId && resolvedBooksShopId) {
    const sentinelById = await db.analyticsEvent.findUnique({
      where: { id: SEED_COMPLETION_EVENT_ID },
      select: { id: true },
    });
    if (sentinelById) {
      seedComplete = true;
    } else if (
      resolvedTechShopId !== SEED_SHOP_TECH_ID &&
      resolvedBooksShopId !== SEED_SHOP_BOOKS_ID
    ) {
      const [legacySentinel, legacyNotification] = await Promise.all([
        db.analyticsEvent.findFirst({
          where: {
            shopId: resolvedTechShopId,
            eventType: 'CONTACT_CLICK',
            trafficClass: 'HUMAN_LIKELY',
            aggregationStatus: 'AGGREGATED',
            contactMethod: {
              shopId: resolvedTechShopId,
              displayLabel: 'WhatsApp Desk',
              channelType: 'WHATSAPP',
            },
          },
          select: { id: true },
        }),
        db.notification.findFirst({
          where: {
            templateKey: 'revision_submitted_v1',
            relatedEntityType: 'PRODUCT',
          },
          select: { id: true },
        }),
      ]);
      seedComplete = Boolean(legacySentinel && legacyNotification);
    }
  }

  if (seedComplete && resolvedTechShopId && resolvedBooksShopId) {
    await repairSeedOwnedMediaObjects(resolvedTechShopId, resolvedBooksShopId);
    console.log('Seed already present; skipping.');
    return;
  }

  // Fail fast on incomplete partial seed state BEFORE uploading seed media objects.
  const existingPartialRole = await db.adminRole.findUnique({
    where: { roleKey: 'ELIGIBILITY_REVIEWER' },
    select: { id: true },
  });
  if (existingPartialRole || resolvedTechShopId || resolvedBooksShopId) {
    throw new Error(
      'Detected incomplete partial seed state (fixtures exist without final completion sentinel). Reset database before re-seeding.'
    );
  }

  // Upload deterministic seed PNGs before opening the atomic DB transaction so
  // any storage failure aborts before committing database fixtures.
  const preparedMedia = await ensureSeedMediaObjects();
  const devPassword = process.env.SEED_DEV_PASSWORD ?? 'DiuMarket@2026!';
  const pwHash = await hashPassword(devPassword);

  await db.$transaction(
    async (tx) => {
      // Clean up any partial pre-existing non-transactional seed leftovers if present
      const existingRole = await tx.adminRole.findUnique({
        where: { roleKey: 'ELIGIBILITY_REVIEWER' },
      });
      if (existingRole) {
        throw new Error(
          'Detected incomplete partial seed state (ELIGIBILITY_REVIEWER exists without final fixtures). Reset database before re-seeding.'
        );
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
        const created = await tx.adminRole.create({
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
        { key: 'roles:read', desc: 'View administrative role definitions', scope: 'CONFIGURATION', role: 'CONFIGURATION_ADMIN' },
        { key: 'ops:jobs', desc: 'Inspect and replay dead-letter jobs', scope: 'CONFIGURATION', role: 'CONFIGURATION_ADMIN' },
        { key: 'analytics:platform', desc: 'View platform aggregate analytics', scope: 'CONFIGURATION', role: 'CONFIGURATION_ADMIN' },
        { key: 'audit:read', desc: 'Search append-only audit events', scope: 'AUDIT', role: 'AUDITOR' },
      ];

      for (const p of permissions) {
        const perm = await tx.adminPermission.create({
          data: { permissionKey: p.key, description: p.desc, resourceScope: p.scope },
        });
        const roleId = roleRecords[p.role];
        if (roleId) {
          await tx.adminRolePermission.create({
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
        const row = await tx.shopCategory.create({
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
        const row = await tx.productCategory.create({
          data: { categoryKey: c.key, nameEn: c.en, nameBn: c.bn, sortOrder: c.sort },
        });
        prodCatMap[c.key] = row.id;
      }

      const attrDefs = [
        {
          catKey: 'electronics',
          attributeKey: 'condition',
          labelEn: 'Condition',
          labelBn: 'অবস্থা',
          valueType: 'ENUM' as const,
          isRequired: true,
          validationConfig: { enum: ['Brand New', 'Like New', 'Used - Good'] },
        },
        {
          catKey: 'electronics',
          attributeKey: 'warranty_note',
          labelEn: 'Warranty Info',
          labelBn: 'ওয়ারেন্টি তথ্য',
          valueType: 'TEXT' as const,
          isRequired: false,
        },
        {
          catKey: 'books',
          attributeKey: 'department',
          labelEn: 'DIU Department',
          labelBn: 'বিভাগ',
          valueType: 'TEXT' as const,
          isRequired: true,
        },
        {
          catKey: 'books',
          attributeKey: 'semester',
          labelEn: 'Semester',
          labelBn: 'সেমিস্টার',
          valueType: 'TEXT' as const,
          isRequired: false,
        },
      ];
      const attrDefMap: Record<string, string> = {};
      for (const def of attrDefs) {
        const createdDef = await tx.productAttributeDefinition.create({
          data: {
            productCategoryId: prodCatMap[def.catKey]!,
            attributeKey: def.attributeKey,
            labelEn: def.labelEn,
            labelBn: def.labelBn,
            valueType: def.valueType,
            isRequired: def.isRequired,
            validationConfig: def.validationConfig,
          },
        });
        attrDefMap[`${def.catKey}:${def.attributeKey}`] = createdDef.id;
      }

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
        const row = await tx.productTag.create({
          data: { tagKey: t.key, nameEn: t.en, nameBn: t.bn },
        });
        tagMap[t.key] = row.id;
      }

      // 5. Seed Synthetic Local Dev Accounts (never real student data)
      const createAccount = async (opts: {
        displayName: string;
        email: string;
        eligible: boolean;
        adminRoleKeys?: string[];
      }) => {
        const acc = await tx.account.create({
          data: { displayName: opts.displayName, preferredLocale: 'en' },
        });
        await tx.accountEmail.create({
          data: {
            accountId: acc.id,
            emailOriginal: opts.email,
            emailNormalized: opts.email.toLowerCase(),
            verificationStatus: 'VERIFIED',
            isPrimary: true,
            verifiedAt: new Date(),
          },
        });
        await tx.accountLocalCredential.create({
          data: {
            accountId: acc.id,
            passwordHash: pwHash,
            mfaEnabled: Boolean(opts.adminRoleKeys?.length),
          },
        });
        if (opts.eligible) {
          const kase = await tx.eligibilityCase.create({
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
          await tx.eligibilityDecision.create({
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
              await tx.adminRoleAssignment.create({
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

      await tx.eligibilityCase.create({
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
        await tx.platformPolicy.create({
          data: {
            policyKey: pol.key,
            scopeType: 'GLOBAL',
            policyValue: pol.value,
            version: 1,
            updatedByAccountId: adminAcc.id,
          },
        });
      }

      // 7. Record MediaAsset & MediaDerivative rows for prepared deterministic PNGs
      const createReadyMediaRow = async (mediaKey: SeedMediaSpec['key'], uploaderId: string) => {
        const entry = preparedMedia.get(mediaKey)!;
        const { spec, pngBuf, checksum } = entry;
        const keys = getSeedMediaKeys(spec);

        const asset = await tx.mediaAsset.create({
          data: {
            id: spec.id,
            uploadedByAccountId: uploaderId,
            shopId: spec.shopId,
            storageProviderKey: cfg.mediaStorageBackend === 's3' ? 's3_compatible' : 'local_fs',
            bucketKey: keys.origKey,
            originalFilename: `${spec.label}.png`,
            declaredMimeType: 'image/png',
            detectedMimeType: 'image/png',
            fileSizeBytes: BigInt(pngBuf.length),
            sha256Checksum: checksum,
            widthPx: 800,
            heightPx: 600,
            assetStatus: 'READY',
            scanResult: 'CLEAN',
            approvedAt: new Date(),
          },
        });
        await tx.mediaDerivative.createMany({
          data: [
            {
              mediaAssetId: asset.id,
              derivativeKind: 'CARD',
              storageObjectKey: keys.derivKey,
              mimeType: 'image/png',
              fileSizeBytes: BigInt(pngBuf.length),
              widthPx: 800,
              heightPx: 600,
            },
            {
              mediaAssetId: asset.id,
              derivativeKind: 'THUMBNAIL',
              storageObjectKey: keys.thumbKey,
              mimeType: 'image/png',
              fileSizeBytes: BigInt(pngBuf.length),
              widthPx: 800,
              heightPx: 600,
            },
          ],
        });
        return asset;
      };

      // 8. Seed Shop 1: DIU Tech Corner
      const shop1 = await tx.shop.create({
        data: {
          id: SEED_SHOP_TECH_ID,
          primaryCategoryId: shopCatMap['electronics-tech']!,
          shopStatus: 'PUBLISHED',
          createdByAccountId: ownerAcc.id,
          publishedAt: new Date(),
        },
      });
      await tx.shopProfile.create({
        data: {
          shopId: shop1.id,
          displayName: 'DIU Tech Corner',
          tagline: 'Pre-loved laptops, peripherals & CSE study gear on campus',
          description:
            'Student-run campus tech desk at Daffodil Smart City. Inspect hardware in person near AB-4 before deciding — direct contact, zero middleman fees.',
          brandColor: '#EA580C',
        },
      });
      await tx.shopSlugHistory.create({
        data: {
          shopId: shop1.id,
          slug: 'diu-tech-corner',
          normalizedSlug: 'diu-tech-corner',
          slugStatus: 'CURRENT',
          isCurrent: true,
        },
      });
      await tx.shopMembership.createMany({
        data: [
          { shopId: shop1.id, accountId: ownerAcc.id, shopRole: 'OWNER', createdByAccountId: ownerAcc.id },
          { shopId: shop1.id, accountId: managerAcc.id, shopRole: 'MANAGER', createdByAccountId: ownerAcc.id },
          { shopId: shop1.id, accountId: editorAcc.id, shopRole: 'EDITOR', createdByAccountId: ownerAcc.id },
        ],
      });
      await tx.shopSecondaryCategory.create({
        data: { shopId: shop1.id, shopCategoryId: shopCatMap['accessories']! },
      });
      const shop1Contact1 = await tx.shopContactMethod.create({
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
      await tx.shopContactMethod.create({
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
      await tx.shopPublicLocation.create({
        data: {
          shopId: shop1.id,
          locationKind: 'PUBLIC_PICKUP_LANDMARK',
          publicLabel: 'Daffodil Smart City, AB-4 Main Gate',
          isVisible: true,
        },
      });

      const mediaKeyboard = await createReadyMediaRow('keyboard', ownerAcc.id);
      const mediaHeadphones = await createReadyMediaRow('headphones', managerAcc.id);
      const mediaLaptop = await createReadyMediaRow('laptop', ownerAcc.id);

      // Populate required category attributes before setting productStatus = PUBLISHED
      const prod1 = await tx.product.create({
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
          productStatus: 'DRAFT',
          publishedVersion: 0,
          createdByAccountId: ownerAcc.id,
        },
      });
      await tx.productAttributeValue.create({
        data: {
          productId: prod1.id,
          attributeDefinitionId: attrDefMap['electronics:condition']!,
          valueText: 'Like New',
        },
      });
      await tx.productMedia.create({
        data: {
          productId: prod1.id,
          mediaAssetId: mediaKeyboard.id,
          displayOrder: 0,
          altText: 'Keychron K2 wireless mechanical keyboard',
          isPrimary: true,
        },
      });
      await tx.productTagAssignment.createMany({
        data: [
          { productId: prod1.id, productTagId: tagMap['campus-pickup']! },
          { productId: prod1.id, productTagId: tagMap['cse-essential']! },
        ],
      });
      await tx.productVariant.createMany({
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
      await tx.product.update({
        where: { id: prod1.id },
        data: { productStatus: 'PUBLISHED', publishedVersion: 1, publishedAt: new Date() },
      });

      const prod2 = await tx.product.create({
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
      await tx.productMedia.create({
        data: {
          productId: prod2.id,
          mediaAssetId: mediaHeadphones.id,
          displayOrder: 0,
          altText: 'Sony wireless noise cancelling headphones',
          isPrimary: true,
        },
      });

      const prod3 = await tx.product.create({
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
          productStatus: 'DRAFT',
          publishedVersion: 0,
          createdByAccountId: ownerAcc.id,
        },
      });
      await tx.productAttributeValue.create({
        data: {
          productId: prod3.id,
          attributeDefinitionId: attrDefMap['electronics:condition']!,
          valueText: 'Like New',
        },
      });
      await tx.productMedia.create({
        data: {
          productId: prod3.id,
          mediaAssetId: mediaLaptop.id,
          displayOrder: 0,
          altText: 'MacBook Air M1 laptop',
          isPrimary: true,
        },
      });
      await tx.product.update({
        where: { id: prod3.id },
        data: { productStatus: 'PUBLISHED', publishedVersion: 1, publishedAt: new Date() },
      });

      // Pending Editor revision on prod1 to showcase WF-03
      await tx.productRevision.create({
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
      const shop2 = await tx.shop.create({
        data: {
          id: SEED_SHOP_BOOKS_ID,
          primaryCategoryId: shopCatMap['books-notes']!,
          shopStatus: 'PUBLISHED',
          createdByAccountId: owner2Acc.id,
          publishedAt: new Date(),
        },
      });
      await tx.shopProfile.create({
        data: {
          shopId: shop2.id,
          displayName: 'Ashulia Book & Stationery Hub',
          tagline: 'Printed lab manuals, semester textbooks & engineering kits',
          description: 'Curated semester textbooks, spiral-bound notes, and lab kits maintained by EEE seniors.',
          brandColor: '#0F766E',
        },
      });
      await tx.shopSlugHistory.create({
        data: {
          shopId: shop2.id,
          slug: 'ashulia-book-hub',
          normalizedSlug: 'ashulia-book-hub',
          slugStatus: 'CURRENT',
          isCurrent: true,
        },
      });
      await tx.shopMembership.create({
        data: { shopId: shop2.id, accountId: owner2Acc.id, shopRole: 'OWNER', createdByAccountId: owner2Acc.id },
      });
      await tx.shopContactMethod.create({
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
      await tx.shopPublicLocation.create({
        data: {
          shopId: shop2.id,
          locationKind: 'CAMPUS_AREA',
          publicLabel: 'Central Library Plaza, DSC',
          isVisible: true,
        },
      });

      const mediaBook = await createReadyMediaRow('book', owner2Acc.id);
      const prod4 = await tx.product.create({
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
          productStatus: 'DRAFT',
          publishedVersion: 0,
          createdByAccountId: owner2Acc.id,
        },
      });
      await tx.productAttributeValue.create({
        data: {
          productId: prod4.id,
          attributeDefinitionId: attrDefMap['books:department']!,
          valueText: 'CSE',
        },
      });
      await tx.productMedia.create({
        data: {
          productId: prod4.id,
          mediaAssetId: mediaBook.id,
          displayOrder: 0,
          altText: 'Algorithms textbook',
          isPrimary: true,
        },
      });
      await tx.product.update({
        where: { id: prod4.id },
        data: { productStatus: 'PUBLISHED', publishedVersion: 1, publishedAt: new Date() },
      });

      // 10. Seed sample analytics aggregates (T52-T53) & notification (T48)
      const today = new Date();
      today.setUTCHours(0, 0, 0, 0);
      await tx.shopDailyAggregate.create({
        data: {
          shopId: shop1.id,
          metricDay: today,
          shopViewCount: BigInt(48),
          productViewCount: BigInt(112),
          contactClickCount: BigInt(19),
        },
      });
      await tx.productDailyAggregate.create({
        data: {
          productId: prod1.id,
          metricDay: today,
          productViewCount: BigInt(54),
          contactClickCount: BigInt(11),
        },
      });

      await tx.notification.create({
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

      // Sample analytics contact event referencing shop1Contact1 (acts as final completion sentinel)
      await tx.analyticsEvent.create({
        data: {
          id: SEED_COMPLETION_EVENT_ID,
          eventType: 'CONTACT_CLICK',
          shopId: shop1.id,
          contactMethodId: shop1Contact1.id,
          eventDay: today,
          trafficClass: 'HUMAN_LIKELY',
          aggregationStatus: 'AGGREGATED',
          expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        },
      });
    },
    { timeout: 30_000 }
  );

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
