import Link from 'next/link';
import { notFound } from 'next/navigation';
import { MapPin, ShieldCheck, Store, Tag } from 'lucide-react';
import { ensurePgliteMigrated, getDb } from '@/lib/db';
import { toPublicProductDetail } from '@/domain/catalogue/projections';
import { ContactSellerPanel } from '@/components/marketplace/ContactSellerPanel';
import { ProductGallery } from '@/components/marketplace/ProductGallery';
import { Badge, Card, CardBody } from '@/components/ui/card';

export const dynamic = 'force-dynamic';

export default async function ProductDetailPage({
  params,
}: {
  params: Promise<{ productId: string }>;
}) {
  await ensurePgliteMigrated();
  const { productId } = await params;
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      productId
    )
  ) {
    notFound();
  }

  const db = getDb();
  const product = await db.product.findUnique({
    where: { id: productId },
    include: {
      shop: {
        include: {
          profile: true,
          slugHistory: true,
          contactMethods: {
            where: { isPublic: true, validationStatus: 'VALID' },
          },
          publicLocation: true,
        },
      },
      productCategory: true,
      tagAssignments: { include: { productTag: true } },
      media: { include: { mediaAsset: true } },
      variants: { where: { isActive: true } },
      attributeValues: { include: { attributeDefinition: true } },
    },
  });

  if (
    !product ||
    product.productStatus !== 'PUBLISHED' ||
    product.shop.shopStatus !== 'PUBLISHED'
  ) {
    notFound();
  }

  // Record privacy-minimized daily product view count
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  await Promise.all([
    db.shopDailyAggregate.upsert({
      where: {
        shopId_metricDay: { shopId: product.shopId, metricDay: today },
      },
      create: {
        shopId: product.shopId,
        metricDay: today,
        productViewCount: BigInt(1),
      },
      update: { productViewCount: { increment: 1 } },
    }),
    db.productDailyAggregate.upsert({
      where: {
        productId_metricDay: { productId: product.id, metricDay: today },
      },
      create: {
        productId: product.id,
        metricDay: today,
        productViewCount: BigInt(1),
      },
      update: { productViewCount: { increment: 1 } },
    }),
  ]).catch(() => undefined);

  const dto = toPublicProductDetail(product);
  const priceDisplay =
    dto.priceMode === 'PRICE_ON_REQUEST' || !dto.price
      ? 'Price on Request'
      : `৳ ${Number(dto.price).toLocaleString('en-BD')} (${dto.currency})`;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <nav
        className="mb-5 flex flex-wrap items-center gap-1.5 font-mono text-xs text-ink-faint"
        aria-label="Breadcrumb"
      >
        <Link href="/" className="hover:text-brand-700">
          Home
        </Link>
        <span>/</span>
        <Link href="/discover" className="hover:text-brand-700">
          Discover
        </Link>
        <span>/</span>
        <Link href={`/shops/${dto.shopSlug}`} className="hover:text-brand-700">
          {dto.shopName}
        </Link>
        <span>/</span>
        <span className="truncate font-semibold text-ink">{dto.title}</span>
      </nav>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Media & Details */}
        <div className="space-y-6 lg:col-span-7">
          <ProductGallery title={dto.title} media={dto.media} />

          <Card className="border-border">
            <CardBody className="space-y-5 p-6">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="brand">{dto.category.nameEn}</Badge>
                <Badge tone="neutral">
                  {dto.availabilityStatus.replaceAll('_', ' ')}
                </Badge>
                {dto.tags.map((t) => (
                  <Badge key={t.id} tone="info">
                    <Tag className="h-3 w-3" />
                    {t.nameEn}
                  </Badge>
                ))}
              </div>

              <div className="space-y-2 border-b border-sand/70 pb-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold tracking-wider text-earthy uppercase">
                    {dto.priceMode === 'PRICE_ON_REQUEST' || !dto.price
                      ? 'PRICE ON REQUEST'
                      : 'FIXED PRICE · BDT'}
                  </span>
                </div>
                <h1 className="font-display text-2xl font-extrabold tracking-tight text-espresso sm:text-3xl">
                  {dto.title}
                </h1>
                <p className="tabular-price text-2xl font-extrabold text-earthy sm:text-3xl">
                  {priceDisplay}
                </p>
              </div>

              {dto.shortDescription && (
                <p className="text-base font-medium leading-relaxed text-espresso">
                  {dto.shortDescription}
                </p>
              )}

              {dto.description && (
                <div className="whitespace-pre-line border-t border-sand/70 pt-4 text-base leading-relaxed text-graphite">
                  {dto.description}
                </div>
              )}

              {dto.variants.length > 0 && (
                <div className="border-t border-border pt-4">
                  <h2 className="font-display text-sm font-bold text-ink">
                    Options &amp; Variants
                  </h2>
                  <p className="text-xs text-ink-faint">
                    Price overrides only — confirm live availability directly with the seller.
                  </p>
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {dto.variants.map((v) => (
                      <div
                        key={v.id}
                        className="flex items-center justify-between rounded-[6px] border border-border bg-canvas px-3 py-2 text-sm"
                      >
                        <span className="font-medium text-ink">
                          {v.variantLabel}
                        </span>
                        <span className="tabular-price font-semibold text-brand-700">
                          {v.priceOverride
                            ? `৳ ${Number(v.priceOverride).toLocaleString('en-BD')}`
                            : 'Base price'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {dto.attributes.length > 0 && (
                <div className="border-t border-border pt-4">
                  <h2 className="font-display text-sm font-bold text-ink">
                    Listing Specifications
                  </h2>
                  <dl className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {dto.attributes.map((a) => (
                      <div
                        key={a.attributeKey}
                        className="rounded-[6px] border border-border bg-canvas px-3 py-2"
                      >
                        <dt className="font-mono text-xs uppercase tracking-wide text-ink-faint">
                          {a.labelEn}
                        </dt>
                        <dd className="mt-0.5 text-sm font-semibold text-ink">
                          {String(a.value ?? '—')}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}
            </CardBody>
          </Card>
        </div>

        {/* Shop Header + Direct Contact */}
        <aside className="space-y-4 lg:col-span-5">
          <div className="sticky top-24 space-y-4">
            <Card className="border-sand">
              <CardBody className="flex items-center justify-between gap-4 p-5">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] border border-roast bg-espresso text-sand">
                    <Store className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <Link
                      href={`/shops/${dto.shopSlug}`}
                      className="block truncate font-display text-base font-bold text-ink hover:text-brand-700"
                    >
                      {dto.shopName}
                    </Link>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                      <span className="inline-flex items-center gap-1 font-medium text-emerald-800">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Verified DIU Shop
                      </span>
                      {dto.shopLocation?.label && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3 w-3 text-brand-700" />
                          {dto.shopLocation.label}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <Link
                  href={`/shops/${dto.shopSlug}`}
                  className="shrink-0 rounded-[6px] border border-border bg-canvas px-3 py-1.5 text-xs font-semibold text-ink hover:border-obsidian"
                >
                  Visit Shop
                </Link>
              </CardBody>
            </Card>

            <ContactSellerPanel
              shopId={dto.shopId}
              shopName={dto.shopName}
              productId={dto.id}
              surface="PRODUCT_PAGE"
              contacts={dto.shopContacts}
            />
          </div>
        </aside>
      </div>
    </div>
  );
}
