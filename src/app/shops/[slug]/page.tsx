import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { MapPin, ShieldCheck, Store } from 'lucide-react';
import { ensurePgliteMigrated, getDb } from '@/lib/db';
import { toPublicShopDetail } from '@/domain/catalogue/projections';
import { isShopPubliclyAccessibleByDirectUrl } from '@/domain/shop/lifecycle';
import { ProductCard } from '@/components/marketplace/ProductCard';
import { ContactSellerPanel } from '@/components/marketplace/ContactSellerPanel';
import { Badge } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/states';

export const dynamic = 'force-dynamic';

export default async function ShopDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  await ensurePgliteMigrated();
  const db = getDb();
  const { slug } = await params;
  const normalizedSlug = slug.trim().toLowerCase();

  const slugRecord = await db.shopSlugHistory.findUnique({
    where: { normalizedSlug },
  });
  if (!slugRecord || slugRecord.slugStatus === 'RESERVED') {
    notFound();
  }

  const shop = await db.shop.findUnique({
    where: { id: slugRecord.shopId },
    include: {
      profile: true,
      primaryCategory: true,
      secondaryCategories: { include: { shopCategory: true } },
      slugHistory: true,
      contactMethods: { where: { isPublic: true, validationStatus: 'VALID' } },
      publicLocation: true,
    },
  });

  if (!shop || !isShopPubliclyAccessibleByDirectUrl(shop.shopStatus)) {
    notFound();
  }

  const currentSlug =
    shop.slugHistory.find((s) => s.isCurrent)?.slug ?? normalizedSlug;
  if (slugRecord.slugStatus === 'REDIRECT' && currentSlug !== normalizedSlug) {
    redirect(`/shops/${currentSlug}`);
  }

  const publishedProducts = await db.product.findMany({
    where: { shopId: shop.id, productStatus: 'PUBLISHED' },
    include: {
      shop: { include: { profile: true, slugHistory: true } },
      productCategory: true,
      tagAssignments: { include: { productTag: true } },
      media: { include: { mediaAsset: true } },
    },
    orderBy: { publishedAt: 'desc' },
  });

  // Record privacy-minimized SHOP_VIEW event (no visitor ID/IP/fingerprint)
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  await db.shopDailyAggregate
    .upsert({
      where: { shopId_metricDay: { shopId: shop.id, metricDay: today } },
      create: { shopId: shop.id, metricDay: today, shopViewCount: BigInt(1) },
      update: { shopViewCount: { increment: 1 } },
    })
    .catch(() => undefined);

  const dto = toPublicShopDetail(shop, publishedProducts);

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
        <Link href="/shops" className="hover:text-brand-700">
          Shops
        </Link>
        <span>/</span>
        <span className="font-semibold text-ink">{dto.displayName}</span>
      </nav>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        <div className="space-y-8 lg:col-span-8">
          {/* Editorial Archival Storefront Dossier Header */}
          <div className="overflow-hidden rounded-[18px] border border-sand bg-surface shadow-[0_4px_18px_-6px_rgba(26,18,14,0.1)]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sand/70 bg-subtle/80 px-5 py-2.5 font-mono text-xs font-semibold text-earthy">
              <span>ARCHIVE FOLIO · @{dto.slug}</span>
              {dto.primaryCategory && (
                <span>{dto.primaryCategory.nameEn}</span>
              )}
            </div>

            {dto.coverUrl && (
              <div className="aspect-[21/7] w-full border-b border-sand/70 bg-subtle">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={dto.coverUrl}
                  alt={`${dto.displayName} banner`}
                  className="h-full w-full object-cover"
                />
              </div>
            )}

            <div className="p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-4">
                  {dto.logoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={dto.logoUrl}
                      alt={`${dto.displayName} logo`}
                      className="h-16 w-16 shrink-0 rounded-[12px] border border-sand object-cover bg-subtle"
                    />
                  ) : (
                    <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-[12px] border border-roast bg-espresso text-sand">
                      <Store className="h-8 w-8" />
                    </div>
                  )}

                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h1 className="font-display text-2xl font-bold tracking-tight text-ink sm:text-3xl">
                          {dto.displayName}
                        </h1>
                        <Badge tone="success">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          Verified DIU Shop
                        </Badge>
                      </div>
                      {dto.tagline && (
                        <p className="mt-1 text-sm font-medium text-ink-muted">
                          {dto.tagline}
                        </p>
                      )}
                      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                        {dto.primaryCategory && (
                          <Badge tone="brand">
                            {dto.primaryCategory.nameEn}
                          </Badge>
                        )}
                        {dto.secondaryCategories.map((sc) => (
                          <Badge key={sc.id} tone="neutral">
                            {sc.nameEn}
                          </Badge>
                        ))}
                        {dto.location?.label && (
                          <span className="inline-flex items-center gap-1 rounded-[4px] border border-border bg-canvas px-2 py-0.5 text-ink">
                            <MapPin className="h-3.5 w-3.5 text-brand-700" />
                            {dto.location.label}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {dto.description && (
                  <p className="mt-5 border-t border-border pt-4 text-sm leading-relaxed text-ink-muted">
                    {dto.description}
                  </p>
                )}
              </div>
            </div>

          <div>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-ink">
                Published Products
              </h2>
              <span className="tabular-price rounded-[5px] border border-border bg-surface px-2.5 py-1 text-xs font-semibold text-ink">
                {dto.products?.length ?? 0} total
              </span>
            </div>
            {!dto.products || dto.products.length === 0 ? (
              <EmptyState
                title="This shop has no published products yet"
                description="Active shops with 0 listings are reachable by direct URL, and enter marketplace discovery automatically once a product is published."
              />
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {dto.products.map((p) => (
                  <ProductCard key={p.id} product={p} />
                ))}
              </div>
            )}
          </div>
        </div>

        <aside className="lg:col-span-4">
          <div className="sticky top-24">
            <ContactSellerPanel
              shopId={dto.id}
              shopName={dto.displayName}
              surface="SHOP_PAGE"
              contacts={dto.contacts}
            />
          </div>
        </aside>
      </div>
    </div>
  );
}
