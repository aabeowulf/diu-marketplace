import Link from 'next/link';
import { MapPin, ShieldCheck, Store } from 'lucide-react';
import { Badge, Card, CardBody } from '../ui/card';
import type { PublicShopSummaryDTO } from '@/lib/dto/allowlists';

export function ShopCard({ shop }: { shop: PublicShopSummaryDTO }) {
  return (
    <Link href={`/shops/${shop.slug}`} className="group block">
      <Card className="h-full transition-all hover:border-brand-300 hover:shadow-md">
        <CardBody className="flex h-full flex-col justify-between gap-4 p-5">
          <div>
            <div className="flex items-start justify-between gap-3">
              <div
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white"
                style={{ backgroundColor: shop.brandColor ?? '#EA580C' }}
              >
                <Store className="h-5 w-5" />
              </div>
              <Badge tone="success">
                <ShieldCheck className="h-3 w-3" />
                Verified DIU
              </Badge>
            </div>
            <h3 className="mt-3 text-base font-bold text-ink group-hover:text-brand-700">
              {shop.displayName}
            </h3>
            {shop.tagline && (
              <p className="mt-1 line-clamp-2 text-sm text-ink-muted">{shop.tagline}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-ink-muted">
            <span className="flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5 text-ink-faint" />
              {shop.location?.label ?? 'Daffodil Smart City'}
            </span>
            <Badge tone="neutral">{shop.publishedProductCount} products</Badge>
          </div>
        </CardBody>
      </Card>
    </Link>
  );
}
