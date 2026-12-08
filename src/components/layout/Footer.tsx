import Link from 'next/link';
import { Store } from 'lucide-react';

export function Footer() {
  return (
    <footer className="aurora-espresso retro-grid-dark mt-20 border-t border-roast text-sand">
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-12">
          <div className="md:col-span-6">
            <div className="flex items-center gap-3 text-[#FCF9F4]">
              <span className="flex h-10 w-10 items-center justify-center rounded-[12px] border border-sand/45 bg-gradient-to-br from-leather to-earthy text-espresso">
                <Store className="h-5 w-5 stroke-[2.2]" />
              </span>
              <div>
                <span className="font-display block text-lg font-extrabold tracking-tight">
                  DIU Marketplace
                </span>
                <span className="block font-mono text-xs tracking-[0.14em] text-leather uppercase">
                  Archive Vol. 01 · Daffodil Smart City
                </span>
              </div>
            </div>
            <p className="mt-4 max-w-md text-base leading-relaxed text-sand/90">
              Editorial campus discovery and verified direct contact for Daffodil International University students. Inspect items directly in public Ashulia zones with zero platform fees.
            </p>
            <div className="mt-4 inline-flex rounded-[8px] border border-sand/25 bg-roast/60 px-3 py-1.5 font-mono text-xs tracking-wider text-sand">
              DIRECT CONTACT ONLY // NO CARTS, CHECKOUT, OR ONLINE PAYMENTS
            </div>
          </div>

          <div className="md:col-span-3">
            <h3 className="font-mono text-xs font-semibold uppercase tracking-[0.14em] text-leather">
              Archive Index
            </h3>
            <ul className="mt-4 space-y-3 text-sm font-medium text-sand">
              <li>
                <Link href="/discover" className="hover:text-[#FCF9F4] hover:underline">
                  Browse Listings
                </Link>
              </li>
              <li>
                <Link href="/shops" className="hover:text-[#FCF9F4] hover:underline">
                  Verified Campus Shops
                </Link>
              </li>
              <li>
                <Link href="/categories" className="hover:text-[#FCF9F4] hover:underline">
                  Categories &amp; Tags
                </Link>
              </li>
              <li>
                <Link href="/about" className="hover:text-[#FCF9F4] hover:underline">
                  Campus Rules &amp; Safety
                </Link>
              </li>
            </ul>
          </div>

          <div className="md:col-span-3">
            <h3 className="font-mono text-xs font-semibold uppercase tracking-[0.14em] text-leather">
              Student Sellers
            </h3>
            <ul className="mt-4 space-y-3 text-sm font-medium text-sand">
              <li>
                <Link href="/auth/register" className="hover:text-[#FCF9F4] hover:underline">
                  Register &amp; Verify Email
                </Link>
              </li>
              <li>
                <Link href="/dashboard/eligibility" className="hover:text-[#FCF9F4] hover:underline">
                  Student Eligibility
                </Link>
              </li>
              <li>
                <Link href="/dashboard" className="hover:text-[#FCF9F4] hover:underline">
                  Seller Workspace
                </Link>
              </li>
              <li>
                <Link href="/dashboard/shops/new" className="hover:text-[#FCF9F4] hover:underline">
                  Launch a Campus Shop
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-col items-start justify-between gap-3 border-t border-sand/20 pt-6 text-xs text-sand/85 sm:flex-row sm:items-center">
          <p className="font-medium">DIU Marketplace — Campus First. Expand Later.</p>
          <p className="font-mono">
            23.876°N · 90.320°E // Daffodil Smart City, Ashulia
          </p>
        </div>
      </div>
    </footer>
  );
}
