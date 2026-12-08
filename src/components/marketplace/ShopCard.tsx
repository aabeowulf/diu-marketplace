import Link from 'next/link';
import { ArrowUpRight, MapPin, ShieldCheck, Store } from 'lucide-react';
import type { PublicShopSummaryDTO } from '@/lib/dto/allowlists';

function getShopCoverFallback(shop: PublicShopSummaryDTO): string {
  const key = `${shop.slug} ${shop.primaryCategory?.categoryKey ?? ''}`.toLowerCase();
  if (key.includes('book') || key.includes('stationery') || key.includes('study')) {
    return '/images/seed/shop-books.png';
  }
  return '/images/seed/shop-tech.png';
}

export function ShopCard({
  shop,
  stepIndex,
  className = '',
}: {
  shop: PublicShopSummaryDTO;
  stepIndex?: number;
  className?: string;
}) {
  const indexLabel =
    stepIndex !== undefined ? String(stepIndex + 1).padStart(2, '0') : null;
  const coverSrc = shop.coverUrl || getShopCoverFallback(shop);

  return (
    <Link
      href={`/shops/${shop.slug}`}
      className={`group flex h-full flex-col overflow-hidden rounded-[18px] border border-sand bg-surface shadow-[0_2px_10px_-3px_rgba(26,18,14,0.06)] transition-all duration-200 hover:-translate-y-0.5 hover:border-roast hover:shadow-[0_18px_36px_-14px_rgba(26,18,14,0.16)] ${className}`}
    >
      {/* Retro Archival Top Header Strip — Keeps Storefront Photo Unobstructed */}
      <div className="flex items-center justify-between border-b border-sand/80 bg-subtle px-4 py-2.5">
        <span className="font-mono text-xs font-semibold tracking-wider text-earthy">
          {indexLabel ? `FOLIO ${indexLabel}` : 'STOREFRONT'}
        </span>
        <span className="inline-flex items-center gap-1 rounded-[6px] border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-950">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
          Verified DIU
        </span>
      </div>

      {/* Unobstructed Showcase Cover Photography */}
      <div className="relative aspect-[16/10] w-full overflow-hidden border-b border-sand/70 bg-subtle">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={coverSrc}
          alt={`${shop.displayName} storefront showcase`}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
      </div>

      {/* Editorial Body */}
      <div className="flex flex-1 flex-col justify-between p-5">
        <div>
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              {shop.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={shop.logoUrl}
                  alt={`${shop.displayName} logo`}
                  className="h-11 w-11 shrink-0 rounded-[10px] border border-sand object-cover"
                />
              ) : (
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] border border-roast bg-espresso text-sand">
                  <Store className="h-5 w-5" />
                </span>
              )}
              <div className="min-w-0">
                <h3 className="font-display text-lg font-bold leading-snug text-espresso group-hover:text-earthy">
                  {shop.displayName}
                </h3>
                <p className="mt-0.5 text-xs font-medium text-graphite">
                  {shop.primaryCategory?.nameEn ?? 'Student Storefront'} ·{' '}
                  <span className="font-mono text-earthy">@{shop.slug}</span>
                </p>
              </div>
            </div>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-sand bg-canvas text-espresso transition-colors group-hover:border-roast group-hover:bg-espresso group-hover:text-[#FCF9F4]">
              <ArrowUpRight className="h-4 w-4" />
            </span>
          </div>

          {shop.tagline && (
            <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-graphite">
              {shop.tagline}
            </p>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-sand/70 pt-3 text-xs">
          <span className="flex items-center gap-1.5 truncate font-medium text-espresso">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-earthy" />
            <span className="truncate">
              {shop.location?.label ?? 'Daffodil Smart City'}
            </span>
          </span>
          <span className="tabular-price rounded-[6px] border border-sand bg-canvas px-2.5 py-0.5 text-xs font-semibold text-espresso">
            {shop.publishedProductCount}{' '}
            {shop.publishedProductCount === 1 ? 'listing' : 'listings'}
          </span>
        </div>
      </div>
    </Link>
  );
}
