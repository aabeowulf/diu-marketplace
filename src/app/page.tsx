import Link from 'next/link';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Home,
  Laptop,
  MapPin,
  MessageSquare,
  Package,
  Search,
  ShieldCheck,
  Sparkles,
  Store,
  Zap,
} from 'lucide-react';
import { ensurePgliteMigrated, getDb } from '@/lib/db';
import {
  toPublicCategoryDto,
  toPublicProductSummary,
  toPublicShopSummary,
} from '@/domain/catalogue/projections';
import { ProductCard } from '@/components/marketplace/ProductCard';
import { ShopCard } from '@/components/marketplace/ShopCard';
import { Button } from '@/components/ui/button';

export const dynamic = 'force-dynamic';

export default async function LandingPage() {
  await ensurePgliteMigrated();
  const db = getDb();

  const [categories, rawProducts, rawShops] = await Promise.all([
    db.productCategory.findMany({
      where: { categoryStatus: 'ACTIVE' },
      orderBy: { sortOrder: 'asc' },
      take: 5,
    }),
    db.product.findMany({
      where: { productStatus: 'PUBLISHED', shop: { shopStatus: 'PUBLISHED' } },
      include: {
        shop: { include: { profile: true, slugHistory: true } },
        productCategory: true,
        tagAssignments: { include: { productTag: true } },
        media: { include: { mediaAsset: true } },
      },
      orderBy: { publishedAt: 'desc' },
      take: 8,
    }),
    db.shop.findMany({
      where: {
        shopStatus: 'PUBLISHED',
        products: { some: { productStatus: 'PUBLISHED' } },
      },
      include: {
        profile: true,
        primaryCategory: true,
        slugHistory: { where: { isCurrent: true } },
        contactMethods: { where: { isPublic: true, validationStatus: 'VALID' } },
        publicLocation: true,
        _count: { select: { products: { where: { productStatus: 'PUBLISHED' } } } },
      },
      orderBy: { publishedAt: 'desc' },
      take: 4,
    }),
  ]);

  const featuredProducts = rawProducts.map(toPublicProductSummary);
  const featuredShops = rawShops.map((s) =>
    toPublicShopSummary(s, s._count.products)
  );

  const categoryIcon = (key: string, highlight = false) => {
    const color = highlight ? 'text-sand' : 'text-earthy';
    if (key.includes('electronics')) return <Laptop className={`h-5 w-5 ${color}`} />;
    if (key.includes('book')) return <BookOpen className={`h-5 w-5 ${color}`} />;
    if (key.includes('fashion')) return <Sparkles className={`h-5 w-5 ${color}`} />;
    if (key.includes('home')) return <Home className={`h-5 w-5 ${color}`} />;
    return <Package className={`h-5 w-5 ${color}`} />;
  };

  return (
    <div className="bg-canvas pb-4">
      {/* 1 & 2. FULL-BLEED ATMOSPHERIC DIU CAMPUS HERO */}
      <section className="aurora-hero relative overflow-hidden border-b border-roast bg-[#1A120E] text-[#FCF9F4]">
        {/* Full-bleed DIU Campus Illustration backdrop */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/diu-campus-building.png"
          alt="Daffodil International University Campus"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-right opacity-55"
        />

        {/* Warm Deep Espresso & Bronze Atmospheric Scrim preserving left contrast & architectural depth */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[#261811]/45 mix-blend-multiply"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(90deg,rgba(26,18,14,0.92)_0%,rgba(26,18,14,0.78)_44%,rgba(26,18,14,0.48)_100%),linear-gradient(180deg,rgba(26,18,14,0.38)_0%,transparent_28%,transparent_72%,rgba(26,18,14,0.82)_100%)]"
        />

        <div className="relative z-10 mx-auto max-w-7xl px-4 pb-16 pt-12 sm:px-6 sm:pb-20 sm:pt-14 lg:px-8 lg:pb-20 lg:pt-16">
          <div className="max-w-[500px]">
            <h1 className="font-display text-4xl font-extrabold leading-[1.03] tracking-tight text-[#FCF9F4] sm:text-5xl lg:text-[56px]">
              Find What You
              <br />
              Need at
              <br />
              <span className="font-editorial-serif font-semibold italic text-sand">
                Marketplace.
              </span>
            </h1>

            {/* Archival Issue Badge Below Heading */}
            <div className="mt-8 sm:mt-9">
              <span className="inline-flex items-center gap-2 rounded-full border border-sand/20 bg-[#221610]/85 px-4 py-1.5 font-mono text-xs font-semibold tracking-wider text-sand">
                <span className="h-2 w-2 rounded-full bg-leather" />
                VOL. 01 · ISSUE 26
              </span>
            </div>

            {/* Selective Frosted-Glass Command Search Dock */}
            <form
              action="/discover"
              method="GET"
              className="glass-espresso mt-5 flex flex-col gap-2 rounded-[18px] p-1.5 sm:flex-row sm:items-center sm:rounded-full"
            >
              <div className="relative flex flex-1 items-center">
                <Search className="pointer-events-none ml-3.5 h-4 w-4 shrink-0 text-sand/80" />
                <input
                  type="search"
                  name="q"
                  placeholder="Keychron, MacBook, CLRS books..."
                  aria-label="Search products and shops"
                  className="h-11 w-full bg-transparent pl-2.5 pr-3 text-base text-[#FCF9F4] placeholder:text-sand/75 focus:outline-none sm:text-sm"
                />
              </div>
              <Button
                type="submit"
                size="md"
                variant="bronze"
                className="shrink-0 rounded-full px-5"
              >
                Search
                <ArrowRight className="h-4 w-4" />
              </Button>
            </form>

            {/* Campus Zone Quick Filters */}
            <div className="mt-6 flex flex-wrap items-center gap-2.5">
              <Link
                href="/discover"
                className="inline-flex items-center gap-1.5 pr-1 font-mono text-xs font-semibold text-sand/90 transition-colors hover:text-[#FCF9F4]"
              >
                <MapPin className="h-3.5 w-3.5 text-sand/75" />
                All Campus Zones
              </Link>
              {['Knowledge Tower', 'AB-4', 'Food Court'].map((zone) => (
                <Link
                  key={zone}
                  href={`/discover?q=${encodeURIComponent(zone)}`}
                  className="rounded-full border border-sand/25 bg-[#221610]/70 px-3.5 py-1.5 font-mono text-xs font-medium text-sand transition-colors hover:border-sand hover:text-[#FCF9F4]"
                >
                  {zone}
                </Link>
              ))}
            </div>
          </div>

          {/* Archival Plate Coordinate Footer */}
          <div className="mt-14 flex flex-wrap items-center justify-between gap-2 font-mono text-xs tracking-wider text-sand/80 sm:mt-16">
            <span>+ PLATE 01 // DAFFODIL INTERNATIONAL UNIVERSITY</span>
            <span>ORIGINAL ARCHIVAL VIEW · SMART CITY</span>
          </div>
        </div>
      </section>

      {/* 4. REDESIGNED STEPPED RETRO-FUTURIST GLASS CATEGORY INDEX (01–05 + ALL) */}
      <section className="relative z-20 mx-auto -mt-9 max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="glass-sand flex overflow-x-auto rounded-[18px] lg:grid lg:grid-cols-6">
          {categories.map((c, idx) => {
            const dto = toPublicCategoryDto(c);
            const isLead = idx === 0;
            return (
              <Link
                key={dto.id}
                href={`/discover?category=${encodeURIComponent(dto.categoryKey)}`}
                className={`group flex min-w-[175px] flex-1 flex-col justify-between gap-4 border-r border-sand/70 p-4 transition-all last:border-r-0 lg:min-w-0 ${
                  isLead
                    ? 'bg-roast text-[#FCF9F4] shadow-[inset_0_2px_0_rgba(213,196,174,0.45)] hover:bg-espresso'
                    : 'text-espresso hover:bg-surface/90'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span
                    className={`font-mono text-xs font-semibold tracking-wider ${
                      isLead ? 'text-sand' : 'text-earthy'
                    }`}
                  >
                    IDX / {String(idx + 1).padStart(2, '0')}
                  </span>
                  {categoryIcon(dto.categoryKey, isLead)}
                </div>
                <div>
                  <p
                    className={`font-display text-base font-bold leading-snug ${
                      isLead ? 'text-[#FCF9F4]' : 'text-espresso'
                    }`}
                  >
                    {dto.nameEn}
                  </p>
                  {dto.nameBn && (
                    <p
                      className={`mt-0.5 text-xs font-medium ${
                        isLead ? 'text-sand/90' : 'text-graphite'
                      }`}
                    >
                      {dto.nameBn}
                    </p>
                  )}
                </div>
              </Link>
            );
          })}

          <Link
            href="/categories"
            className="group flex min-w-[165px] flex-1 flex-col justify-between gap-4 bg-subtle/60 p-4 text-espresso transition-colors hover:bg-sand/45 lg:min-w-0"
          >
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs font-semibold tracking-wider text-earthy">
                ARCHIVE
              </span>
              <ArrowRight className="h-4 w-4 text-earthy transition-transform group-hover:translate-x-0.5" />
            </div>
            <div>
              <p className="font-display text-base font-bold text-espresso">Browse All</p>
              <p className="mt-0.5 text-xs font-medium text-graphite">Full Taxonomy</p>
            </div>
          </Link>
        </div>
      </section>

      {/* 5. EDITORIAL FEATURED STUDENT STOREFRONTS (Asymmetric Feature + Companion Folio) */}
      <section className="mx-auto mt-16 max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-start">
          <div className="space-y-5 lg:col-span-4">
            <h2 className="font-display text-3xl font-extrabold leading-tight tracking-tight text-espresso sm:text-4xl">
              Top Student Shops{' '}
              <span className="font-editorial-serif font-semibold italic text-earthy">
                at DIU
              </span>
            </h2>

            <p className="border-l-2 border-leather pl-4 text-base leading-relaxed text-graphite">
              Verified student-owned storefronts curating course textbooks, hardware, and everyday gear at Daffodil Smart City.
            </p>

            <div className="rounded-[12px] border border-sand bg-surface p-3.5 font-mono text-xs text-espresso">
              02 // CURATED STOREFRONTS · ON-CAMPUS HANDOFF
            </div>

            <div>
              <Link href="/shops">
                <Button variant="secondary" size="md" className="rounded-full px-6">
                  Explore Storefronts
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-12 lg:col-span-8">
            {featuredShops.map((shop, i) => (
              <ShopCard
                key={shop.id}
                shop={shop}
                stepIndex={i}
                className={
                  featuredShops.length === 2
                    ? i === 0
                      ? 'md:col-span-7'
                      : 'md:col-span-5'
                    : 'md:col-span-6'
                }
              />
            ))}
          </div>
        </div>
      </section>

      {/* 6. ASYMMETRIC FEATURED CAMPUS PRODUCT CATALOGUE */}
      <section className="mx-auto mt-16 max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-sand pb-5">
          <div>
            <h2 className="font-display text-3xl font-extrabold tracking-tight text-espresso sm:text-4xl">
              Featured Campus Listings
            </h2>
            <p className="mt-1.5 text-base text-graphite">
              Clear BDT fixed and request pricing from verified DIU sellers — inspect in person before deciding.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden rounded-[8px] border border-sand bg-subtle px-3 py-1 font-mono text-xs font-semibold text-earthy sm:inline-flex">
              03 // CATALOGUE DROPS
            </span>
            <Link href="/discover" className="shrink-0">
              <Button variant="secondary" size="md" className="rounded-full whitespace-nowrap px-5">
                View All Listings
                <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
          </div>
        </div>

        {featuredProducts.length === 0 ? (
          <div className="mt-6 rounded-[18px] border border-dashed border-sand bg-surface p-10 text-center text-base text-graphite">
            No published products yet. Sign in as a verified DIU student to publish the first listing!
          </div>
        ) : (
          <div
            className={`mt-7 grid grid-cols-1 gap-6 sm:grid-cols-2 ${
              featuredProducts.length === 4 ? 'lg:grid-cols-3' : 'lg:grid-cols-4'
            }`}
          >
            {featuredProducts.map((p, idx) => {
              const isSpotlight =
                (featuredProducts.length === 4 && (idx === 0 || idx === 3)) ||
                (featuredProducts.length === 3 && idx === 0);
              return (
                <ProductCard
                  key={p.id}
                  product={p}
                  featured={isSpotlight}
                  indexNumber={idx + 1}
                />
              );
            })}
          </div>
        )}
      </section>

      {/* 7 & 8. VERIFIED SELLER TRUST SECTION & CURATED QUICK INDEX */}
      <section className="mx-auto mt-16 max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="aurora-espresso relative overflow-hidden rounded-[22px] border border-roast p-6 text-[#FCF9F4] shadow-[0_22px_48px_-18px_rgba(26,18,14,0.48)] sm:p-9 lg:col-span-8">
            <div className="relative z-10 flex flex-col justify-between gap-8 md:flex-row md:items-center">
              <div className="max-w-md space-y-4">
                <h2 className="font-display text-3xl font-extrabold leading-tight tracking-tight text-[#FCF9F4] sm:text-4xl">
                  Verified Sellers.{' '}
                  <span className="font-editorial-serif font-semibold italic text-sand">
                    Trusted Community.
                  </span>
                </h2>

                <p className="text-base leading-relaxed text-sand/95">
                  Verify your DIU eligibility, collaborate with up to 9 student teammates, and publish straight to campus buyers without platform commissions.
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Link href="/dashboard/shops/new">
                    <Button size="md" variant="bronze" className="rounded-full px-6">
                      Create Shop
                      <ArrowRight className="h-4 w-4" />
                    </Button>
                  </Link>
                  <Link href="/about">
                    <Button
                      size="md"
                      className="glass-espresso rounded-full px-5 text-[#FCF9F4] hover:border-sand"
                    >
                      Learn More
                    </Button>
                  </Link>
                  <span className="glass-espresso inline-flex items-center gap-2 rounded-full px-3 py-1 font-mono text-xs font-semibold tracking-wider text-sand">
                    <Store className="h-3.5 w-3.5 text-leather" />
                    04 // VERIFIED COMMUNITY
                  </span>
                </div>
              </div>

              {/* Translucent Glass Trust Panels */}
              <div className="flex shrink-0 flex-col gap-3">
                <div className="glass-espresso flex items-center gap-3 rounded-[14px] px-4 py-3 text-sm font-medium text-[#FCF9F4]">
                  <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-400" />
                  <div>
                    <span className="font-bold">Verified</span>{' '}
                    <span className="text-sand">DIU Student Sellers</span>
                  </div>
                </div>
                <div className="glass-espresso flex items-center gap-3 rounded-[14px] px-4 py-3 text-sm font-medium text-[#FCF9F4]">
                  <MessageSquare className="h-5 w-5 shrink-0 text-leather" />
                  <div>
                    <span className="font-bold">Direct Contact</span>{' '}
                    <span className="text-sand">Zero Middleman</span>
                  </div>
                </div>
                <div className="glass-espresso flex items-center gap-3 rounded-[14px] px-4 py-3 text-sm font-medium text-[#FCF9F4]">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-leather" />
                  <div>
                    <span className="font-bold">Campus Pickup</span>{' '}
                    <span className="text-sand">Ashulia Meetup Zones</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="retro-halftone flex flex-col justify-between rounded-[22px] border border-sand bg-surface p-6 shadow-[0_4px_16px_-6px_rgba(26,18,14,0.08)] lg:col-span-4">
            <div className="rounded-[14px] border border-sand bg-surface/95 p-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-display text-xl font-bold text-espresso">
                  <Zap className="h-5 w-5 text-earthy" />
                  <span>Quick Index</span>
                </div>
                <ArrowUpRight className="h-4 w-4 text-earthy" />
              </div>

              <ul className="mt-4 divide-y divide-sand/70">
                {[
                  { href: '/dashboard/shops/new', label: 'Join as a Seller' },
                  { href: '/categories', label: 'Browse Categories' },
                  { href: '/discover', label: 'Explore Campus Listings' },
                  { href: '/about', label: 'About & Safety Rules' },
                ].map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="group flex items-center justify-between py-3 text-sm font-semibold text-espresso transition-colors hover:text-earthy"
                    >
                      <span>{link.label}</span>
                      <ArrowRight className="h-4 w-4 text-earthy transition-transform group-hover:translate-x-0.5" />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-4 rounded-[12px] border border-sand bg-surface px-4 py-2.5 font-mono text-xs font-semibold text-roast">
              ASHULIA CAMPUS FIRST // ZERO FEES
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
