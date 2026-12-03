import Link from 'next/link';
import { MessageSquare, Package, Tag } from 'lucide-react';
import { Badge, Card, CardBody } from '../ui/card';
import type { PublicProductSummaryDTO } from '@/lib/dto/allowlists';

export function ProductCard({ product }: { product: PublicProductSummaryDTO }) {
  const priceDisplay =
    product.priceMode === 'PRICE_ON_REQUEST' || !product.price
      ? 'Price on Request'
      : `৳ ${Number(product.price).toLocaleString('en-BD')}`;

  return (
    <Card className="group flex flex-col overflow-hidden transition-all hover:border-brand-300 hover:shadow-md">
      <Link
        href={`/products/${product.id}`}
        className="relative aspect-[4/3] w-full overflow-hidden bg-subtle"
      >
        {product.primaryMedia ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={product.primaryMedia.url}
            alt={product.primaryMedia.altText || product.title}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-ink-faint">
            <Package className="h-10 w-10" />
          </div>
        )}
        <span className="absolute left-3 top-3">
          <Badge tone="neutral" className="bg-white/95 backdrop-blur-xs">
            {product.category.nameEn}
          </Badge>
        </span>
      </Link>

      <CardBody className="flex flex-1 flex-col justify-between gap-3 p-4">
        <div>
          <Link
            href={`/shops/${product.shopSlug}`}
            className="text-xs font-medium text-brand-600 hover:underline"
          >
            {product.shopName}
          </Link>
          <Link href={`/products/${product.id}`}>
            <h3 className="mt-1 line-clamp-2 text-sm font-semibold text-ink group-hover:text-brand-700">
              {product.title}
            </h3>
          </Link>
          <p className="mt-1 line-clamp-2 text-xs text-ink-muted">
            {product.shortDescription}
          </p>
        </div>

        <div className="space-y-2.5 pt-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-base font-bold text-ink">{priceDisplay}</span>
            {product.tags.slice(0, 1).map((t) => (
              <Badge key={t.id} tone="brand">
                <Tag className="h-3 w-3" />
                {t.nameEn}
              </Badge>
            ))}
          </div>

          <Link
            href={`/products/${product.id}#contact`}
            className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-brand-200 bg-brand-50 px-3 text-xs font-semibold text-brand-700 transition-colors hover:bg-brand-100"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            Contact Seller
          </Link>
        </div>
      </CardBody>
    </Card>
  );
}
