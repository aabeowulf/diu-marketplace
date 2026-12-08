import Link from 'next/link';
import { MessageSquare, Package, ShieldCheck, Tag } from 'lucide-react';
import { Badge } from '../ui/card';
import type { PublicProductSummaryDTO } from '@/lib/dto/allowlists';

export function ProductCard({
  product,
  featured = false,
  indexNumber,
}: {
  product: PublicProductSummaryDTO;
  featured?: boolean;
  indexNumber?: number;
}) {
  const isPriceOnRequest =
    product.priceMode === 'PRICE_ON_REQUEST' || !product.price;
  const priceDisplay = isPriceOnRequest
    ? 'Price on Request'
    : `৳ ${Number(product.price).toLocaleString('en-BD')}`;
  const priceModeLabel = isPriceOnRequest ? 'PRICE ON REQUEST' : 'FIXED BDT';

  if (featured) {
    return (
      <div className="group grid grid-cols-1 overflow-hidden rounded-[18px] border border-sand bg-surface shadow-[0_6px_24px_-8px_rgba(26,18,14,0.1)] transition-all duration-200 hover:-translate-y-0.5 hover:border-roast hover:shadow-[0_20px_38px_-14px_rgba(26,18,14,0.18)] md:col-span-2 md:grid-cols-12">
        {/* Unobstructed 7-Col Product Showcase Photography */}
        <Link
          href={`/products/${product.id}`}
          className="relative aspect-[4/3] overflow-hidden border-b border-sand bg-subtle md:col-span-7 md:aspect-auto md:border-b-0 md:border-r"
        >
          {product.primaryMedia ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={product.primaryMedia.url}
              alt={product.primaryMedia.altText || product.title}
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-earthy">
              <Package className="h-12 w-12 stroke-[1.5]" />
            </div>
          )}
        </Link>

        {/* Right Editorial Spotlight Specification Panel */}
        <div className="flex flex-col justify-between p-5 sm:p-6 md:col-span-5">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs font-semibold tracking-wider text-earthy uppercase">
                {indexNumber ? `DROP #${String(indexNumber).padStart(2, '0')}` : 'SPOTLIGHT'} ·{' '}
                {product.category.nameEn}
              </span>
              <span className="inline-flex items-center gap-1 rounded-[6px] border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-950">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
                Verified Shop
              </span>
            </div>

            <Link
              href={`/shops/${product.shopSlug}`}
              className="mt-2.5 inline-block text-sm font-semibold text-earthy hover:underline"
            >
              {product.shopName}
            </Link>

            <Link href={`/products/${product.id}`} className="block">
              <h3 className="font-display mt-1 text-xl font-extrabold leading-snug text-espresso group-hover:text-earthy">
                {product.title}
              </h3>
            </Link>

            {product.shortDescription && (
              <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-graphite">
                {product.shortDescription}
              </p>
            )}
          </div>

          <div className="mt-5 space-y-3 border-t border-sand/70 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="block font-mono text-xs font-semibold text-earthy">
                  {priceModeLabel}
                </span>
                <span className="tabular-price text-2xl font-extrabold text-espresso">
                  {priceDisplay}
                </span>
              </div>
              {product.tags.slice(0, 1).map((t) => (
                <Badge key={t.id} tone="brand">
                  <Tag className="h-3 w-3" />
                  {t.nameEn}
                </Badge>
              ))}
            </div>

            <Link
              href={`/products/${product.id}#contact`}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[10px] border border-roast bg-espresso px-4 text-sm font-semibold text-[#FCF9F4] transition-colors duration-150 hover:bg-roast active:translate-y-[1px]"
            >
              <MessageSquare className="h-4 w-4 text-sand" />
              Contact Seller Directly
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="group flex flex-col overflow-hidden rounded-[18px] border border-sand bg-surface shadow-[0_2px_10px_-3px_rgba(26,18,14,0.06)] transition-all duration-200 hover:-translate-y-0.5 hover:border-roast hover:shadow-[0_16px_32px_-12px_rgba(26,18,14,0.16)]">
      {/* Unobstructed 4:3 Photography Frame */}
      <Link
        href={`/products/${product.id}`}
        className="relative aspect-[4/3] w-full overflow-hidden border-b border-sand bg-subtle"
      >
        {product.primaryMedia ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={product.primaryMedia.url}
            alt={product.primaryMedia.altText || product.title}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-earthy">
            <Package className="h-10 w-10 stroke-[1.5]" />
          </div>
        )}
      </Link>

      <div className="flex flex-1 flex-col justify-between gap-3 p-4">
        <div>
          <div className="flex items-center justify-between gap-2 text-xs">
            <Link
              href={`/shops/${product.shopSlug}`}
              className="truncate font-semibold text-earthy hover:underline"
            >
              {product.shopName}
            </Link>
            <span className="shrink-0 font-mono text-xs font-medium text-graphite">
              {indexNumber ? `#${String(indexNumber).padStart(2, '0')} · ` : ''}
              {product.category.nameEn}
            </span>
          </div>

          <Link href={`/products/${product.id}`} className="block">
            <h3 className="font-display mt-1.5 line-clamp-2 text-base font-bold leading-snug text-espresso group-hover:text-earthy">
              {product.title}
            </h3>
          </Link>

          {product.shortDescription && (
            <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-graphite">
              {product.shortDescription}
            </p>
          )}
        </div>

        <div className="space-y-3 border-t border-sand/70 pt-3">
          <div className="flex items-end justify-between gap-2">
            <div>
              <span className="block font-mono text-xs font-semibold text-earthy">
                {priceModeLabel}
              </span>
              <span className="tabular-price text-lg font-extrabold text-espresso">
                {priceDisplay}
              </span>
            </div>
            {product.tags.slice(0, 1).map((t) => (
              <Badge key={t.id} tone="brand">
                <Tag className="h-3 w-3" />
                {t.nameEn}
              </Badge>
            ))}
          </div>

          <Link
            href={`/products/${product.id}#contact`}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-[10px] border border-roast bg-espresso px-3 text-xs font-semibold text-[#FCF9F4] transition-colors duration-150 hover:bg-roast active:translate-y-[1px]"
          >
            <MessageSquare className="h-3.5 w-3.5 text-sand" />
            Contact Seller
          </Link>
        </div>
      </div>
    </div>
  );
}
