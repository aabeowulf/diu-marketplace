import Link from 'next/link';
import { notFound } from 'next/navigation';
import { MapPin, Package, ShieldCheck, Store, Tag } from 'lucide-react';
import { ensurePgliteMigrated, getDb } from '@/lib/db';
import { toPublicProductDetail } from '@/domain/catalogue/projections';
import { ContactSellerPanel } from '@/components/marketplace/ContactSellerPanel';
import { Badge, Card, CardBody } from '@/components/ui/card';

export const dynamic = 'force-dynamic';

export default async function ProductDetailPage({
  params,
}: {
  params: Promise<{ productId: string }>;
}) {
  await ensurePgliteMigrated();
  const { productId } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(productId)) {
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
          contactMethods: { where: { isPublic: true, validationStatus: 'VALID' } },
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
      where: { shopId_metricDay: { shopId: product.shopId, metricDay: today } },
      create: { shopId: product.shopId, metricDay: today, productViewCount: BigInt(1) },
      update: { productViewCount: { increment: 1 } },
    }),
    db.productDailyAggregate.upsert({
      where: { productId_metricDay: { productId: product.id, metricDay: today } },
      create: { productId: product.id, metricDay: today, productViewCount: BigInt(1) },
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
      <nav className="mb-4 text-xs text-ink-faint" aria-label="Breadcrumb">
        <Link href="/" className="hover:text-brand-600">Home</Link> /{' '}
        <Link href="/discover" className="hover:text-brand-600">Discover</Link> /{' '}
        <Link href={`/shops/${dto.shopSlug}`} className="hover:text-brand-600">
          {dto.shopName}
        </Link>{' '}
        / <span className="text-ink">{dto.title}</span>
      </nav>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Media & Details */}
        <div className="space-y-6 lg:col-span-7">
          <Card className="overflow-hidden">
            <div className="aspect-[16/10] w-full bg-subtle">
              {dto.media[0] ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={dto.media[0].url}
                  alt={dto.media[0].altText || dto.title}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full items-center justify-center text-ink-faint">
                  <Package className="h-14 w-14" />
                </div>
              )}
            </div>
            {dto.media.length > 1 && (
              <div className="flex gap-2 border-t border-border p-3 overflow-x-auto">
                {dto.media.map((m) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    key={m.mediaAssetId}
                    src={m.thumbnailUrl}
                    alt={m.altText}
                    className="h-16 w-20 rounded-lg border border-border object-cover"
                  />
                ))}
              </div>
            )}
          </Card>

          <Card>
            <CardBody className="space-y-4 p-6">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="brand">{dto.category.nameEn}</Badge>
                <Badge tone="neutral">{dto.availabilityStatus.replaceAll('_', ' ')}</Badge>
                {dto.tags.map((t) => (
                  <Badge key={t.id} tone="info">
                    <Tag className="h-3 w-3" />
                    {t.nameEn}
                  </Badge>
                ))}
              </div>

              <h1 className="text-2xl font-bold text-ink">{dto.title}</h1>
              <p className="text-2xl font-extrabold text-brand-600">{priceDisplay}</p>
              <p className="text-sm font-medium text-ink-muted">{dto.shortDescription}</p>
              {dto.description && (
                <div className="border-t border-border pt-4 text-sm leading-relaxed text-ink-muted whitespace-pre-line">
                  {dto.description}
                </div>
              )}

              {dto.variants.length > 0 && (
                <div className="border-t border-border pt-4">
                  <h2 className="text-sm font-bold text-ink">Options & Variants</h2>
                  <p className="text-xs text-ink-faint">
                    Price overrides only — confirm availability directly with seller.
                  </p>
                  <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {dto.variants.map((v) => (
                      <div
                        key={v.id}
                        className="flex items-center justify-between rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
                      >
                        <span className="font-medium text-ink">{v.variantLabel}</span>
                        <span className="font-semibold text-brand-700">
                          {v.priceOverride ? `৳ ${Number(v.priceOverride).toLocaleString('en-BD')}` : 'Base price'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {dto.attributes.length > 0 && (
                <div className="border-t border-border pt-4">
                  <h2 className="text-sm font-bold text-ink">Specifications</h2>
                  <dl className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {dto.attributes.map((a) => (
                      <div key={a.attributeKey} className="rounded-lg bg-canvas px-3 py-2">
                        <dt className="text-xs text-ink-faint">{a.labelEn}</dt>
                        <dd className="text-sm font-medium text-ink">{String(a.value ?? '—')}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}
            </CardBody>
          </Card>
        </div>

        {/* Shop Card + Direct Contact */}
        <aside className="space-y-4 lg:col-span-5">
          <Card>
            <CardBody className="flex items-center justify-between gap-4 p-5">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-600 text-white">
                  <Store className="h-5 w-5" />
                </div>
                <div>
                  <Link
                    href={`/shops/${dto.shopSlug}`}
                    className="text-base font-bold text-ink hover:text-brand-600"
                  >
                    {dto.shopName}
                  </Link>
                  <div className="flex items-center gap-2 text-xs text-ink-muted">
                    <span className="inline-flex items-center gap-1 text-emerald-700">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Verified DIU Shop
                    </span>
                    {dto.shopLocation?.label && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3 w-3" />
                        {dto.shopLocation.label}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <Link
                href={`/shops/${dto.shopSlug}`}
                className="text-xs font-semibold text-brand-600 hover:underline"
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
        </aside>
      </div>
    </div>
  );
}
