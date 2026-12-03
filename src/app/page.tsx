import Link from 'next/link';
import {
  ArrowRight,
  BookOpen,
  GraduationCap,
  Laptop,
  Package,
  Search,
  ShieldCheck,
  Sparkles,
  Store,
  Users,
  Zap,
} from 'lucide-react';
import { ensurePgliteMigrated, getDb } from '@/lib/db';
import { toPublicCategoryDto, toPublicProductSummary, toPublicShopSummary } from '@/domain/catalogue/projections';
import { ProductCard } from '@/components/marketplace/ProductCard';
import { ShopCard } from '@/components/marketplace/ShopCard';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardBody } from '@/components/ui/card';

export const dynamic = 'force-dynamic';

export default async function LandingPage() {
  await ensurePgliteMigrated();
  const db = getDb();

  const [categories, rawProducts, rawShops] = await Promise.all([
    db.productCategory.findMany({
      where: { categoryStatus: 'ACTIVE' },
      orderBy: { sortOrder: 'asc' },
      take: 8,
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
  const featuredShops = rawShops.map((s) => toPublicShopSummary(s, s._count.products));

  const categoryIcon = (key: string) => {
    if (key.includes('electronics')) return <Laptop className="h-5 w-5 text-brand-600" />;
    if (key.includes('book')) return <BookOpen className="h-5 w-5 text-brand-600" />;
    return <Package className="h-5 w-5 text-brand-600" />;
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      {/* Hero Banner with actual supplied DIU campus building image */}
      <section className="overflow-hidden rounded-2xl border border-border bg-white shadow-xs">
        <div className="grid grid-cols-1 lg:grid-cols-12">
          <div className="flex flex-col justify-center p-6 sm:p-10 lg:col-span-6">
            <div className="mb-4 inline-flex w-fit items-center gap-2 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
              <GraduationCap className="h-3.5 w-3.5" />
              DIU Student Marketplace • Campus First. Expand Later.
            </div>
            <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
              Find What You Need at{' '}
              <span className="text-brand-600">DIU Marketplace</span>
            </h1>
            <p className="mt-3 text-base text-ink-muted">
              Discover products, connect directly with verified Daffodil International University student sellers, and meet safely on campus.
            </p>

            <form action="/discover" method="GET" className="mt-6 flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-ink-faint" />
                <input
                  type="search"
                  name="q"
                  placeholder="Search keyboards, textbooks, laptops, campus shops..."
                  aria-label="Search products and shops"
                  className="h-11 w-full rounded-lg border border-border bg-canvas pl-10 pr-3 text-sm text-ink placeholder:text-ink-faint focus:border-brand-600 focus:bg-white focus:outline-none"
                />
              </div>
              <Button type="submit" size="lg">
                Search
                <ArrowRight className="h-4 w-4" />
              </Button>
            </form>

            <div className="mt-6 grid grid-cols-3 gap-3 border-t border-border pt-5">
              <div className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <div>
                  <p className="text-xs font-bold text-ink">Verified</p>
                  <p className="text-[11px] text-ink-muted">DIU Students</p>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <Users className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
                <div>
                  <p className="text-xs font-bold text-ink">Campus Trust</p>
                  <p className="text-[11px] text-ink-muted">Peer Community</p>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <Zap className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div>
                  <p className="text-xs font-bold text-ink">Direct Contact</p>
                  <p className="text-[11px] text-ink-muted">No Middleman</p>
                </div>
              </div>
            </div>
          </div>

          <div className="relative min-h-[260px] bg-subtle lg:col-span-6 lg:min-h-[380px]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/diu-campus-building.png"
              alt="Daffodil International University Campus"
              className="h-full w-full object-cover"
            />
            <div className="absolute bottom-3 right-3 rounded-lg bg-slate-900/75 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-xs">
              Daffodil Smart City, Ashulia
            </div>
          </div>
        </div>
      </section>

      {/* Explore Categories */}
      <section className="mt-10">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold text-ink">Explore Categories</h2>
          <Link
            href="/categories"
            className="inline-flex items-center gap-1 text-sm font-semibold text-brand-600 hover:text-brand-700"
          >
            All categories
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {categories.map((c) => {
            const dto = toPublicCategoryDto(c);
            return (
              <Link
                key={dto.id}
                href={`/discover?category=${encodeURIComponent(dto.categoryKey)}`}
                className="flex flex-col items-center justify-center gap-2 rounded-xl border border-border bg-white p-4 text-center transition-all hover:border-brand-300 hover:bg-brand-50/40"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-50">
                  {categoryIcon(dto.categoryKey)}
                </span>
                <span className="text-sm font-semibold text-ink">{dto.nameEn}</span>
                {dto.nameBn && (
                  <span className="text-[11px] text-ink-faint">{dto.nameBn}</span>
                )}
              </Link>
            );
          })}
        </div>
      </section>

      {/* Featured Products + Seller Onboarding Side Cards */}
      <section className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-9">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-xl font-bold text-ink">Featured Campus Listings</h2>
              <p className="text-sm text-ink-muted">
                Published items from eligible student-run shops
              </p>
            </div>
            <Link href="/discover">
              <Button variant="secondary" size="sm">
                View all
              </Button>
            </Link>
          </div>

          {featuredProducts.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-border bg-white p-8 text-center text-sm text-ink-muted">
              No published products yet. Sign in as a verified DIU student to publish the first listing!
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {featuredProducts.map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
          )}
        </div>

        <aside className="space-y-4 lg:col-span-3">
          <Card className="border-brand-200 bg-brand-50/60">
            <CardBody className="space-y-3">
              <Badge tone="brand">
                <ShieldCheck className="h-3.5 w-3.5" />
                Verified Community
              </Badge>
              <h3 className="text-base font-bold text-ink">
                A Trusted Platform for DIU Students
              </h3>
              <p className="text-sm text-ink-muted">
                Shop owners verify DIU student eligibility, media passes mandatory safety checks, and every public storefront shows verified contact methods.
              </p>
              <Link href="/about" className="block">
                <Button variant="secondary" size="sm" className="w-full">
                  Learn More
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </Link>
            </CardBody>
          </Card>

          <Card>
            <CardBody className="space-y-3">
              <Badge tone="success">
                <Sparkles className="h-3.5 w-3.5" />
                Zero Fees
              </Badge>
              <h3 className="text-base font-bold text-ink">
                Start Your Shop on DIU Marketplace
              </h3>
              <p className="text-sm text-ink-muted">
                Create your campus shop draft, invite up to 9 teammates with Manager or Editor roles, and publish your catalogue directly.
              </p>
              <Link href="/dashboard/shops/new" className="block">
                <Button size="sm" className="w-full">
                  <Store className="h-4 w-4" />
                  Create Shop
                </Button>
              </Link>
            </CardBody>
          </Card>
        </aside>
      </section>

      {/* Active Campus Shops */}
      <section className="mt-12">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-bold text-ink">Discover Campus Shops</h2>
            <p className="text-sm text-ink-muted">
              Active student-owned shops with published products
            </p>
          </div>
          <Link
            href="/shops"
            className="inline-flex items-center gap-1 text-sm font-semibold text-brand-600 hover:text-brand-700"
          >
            Browse all shops
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {featuredShops.map((shop) => (
            <ShopCard key={shop.id} shop={shop} />
          ))}
        </div>
      </section>
    </div>
  );
}
