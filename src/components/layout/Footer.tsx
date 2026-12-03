import Link from 'next/link';
import { Store } from 'lucide-react';

export function Footer() {
  return (
    <footer className="mt-16 border-t border-border bg-white">
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-4">
          <div className="md:col-span-2">
            <div className="flex items-center gap-2 text-ink">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 text-white">
                <Store className="h-4 w-4" />
              </span>
              <span className="font-bold">DIU Marketplace</span>
            </div>
            <p className="mt-3 max-w-md text-sm text-ink-muted">
              Campus-First Discovery & Direct-Contact Marketplace for Daffodil International University students. Zero middleman fees — inspect on campus and contact sellers directly.
            </p>
            <p className="mt-2 text-xs text-ink-faint">
              Discovery & Direct Contact only: no in-app cart, online checkout, payments, or courier tracking.
            </p>
          </div>
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-faint">
              Marketplace
            </h3>
            <ul className="mt-3 space-y-2 text-sm text-ink-muted">
              <li><Link href="/discover" className="hover:text-brand-600">Browse Products</Link></li>
              <li><Link href="/shops" className="hover:text-brand-600">Verified Campus Shops</Link></li>
              <li><Link href="/categories" className="hover:text-brand-600">Categories & Tags</Link></li>
              <li><Link href="/about" className="hover:text-brand-600">Trust & Platform Rules</Link></li>
            </ul>
          </div>
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-faint">
              Student Sellers
            </h3>
            <ul className="mt-3 space-y-2 text-sm text-ink-muted">
              <li><Link href="/auth/register" className="hover:text-brand-600">Register & Verify DIU ID</Link></li>
              <li><Link href="/dashboard" className="hover:text-brand-600">Seller Dashboard</Link></li>
              <li><Link href="/dashboard/shops/new" className="hover:text-brand-600">Create a Campus Shop</Link></li>
              <li><Link href="/api/v1/openapi" className="hover:text-brand-600">OpenAPI Specification</Link></li>
            </ul>
          </div>
        </div>
        <div className="mt-8 flex flex-col items-start justify-between gap-2 border-t border-border pt-6 text-xs text-ink-faint sm:flex-row sm:items-center">
          <p>DIU Marketplace — Campus First. Expand Later.</p>
          <p>Implementation baseline aligned with D-16 / D-17 / D-18 planning specifications.</p>
        </div>
      </div>
    </footer>
  );
}
