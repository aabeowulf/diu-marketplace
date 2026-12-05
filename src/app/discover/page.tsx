'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Search, SlidersHorizontal } from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import type { PublicProductSummaryDTO } from '@/lib/dto/allowlists';
import { ProductCard } from '@/components/marketplace/ProductCard';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/ui/states';

interface CategoryItem {
  id: string;
  categoryKey: string;
  nameEn: string;
}

interface TagItem {
  id: string;
  tagKey: string;
  nameEn: string;
}

function DiscoverContent() {
  const router = useRouter();
  const sp = useSearchParams();

  const [q, setQ] = useState(sp.get('q') ?? '');
  const [category, setCategory] = useState(sp.get('category') ?? '');
  const [tag, setTag] = useState(sp.get('tag') ?? '');
  const [priceMode, setPriceMode] = useState(sp.get('priceMode') ?? '');
  const [sort, setSort] = useState(sp.get('sort') ?? 'newest');

  const [products, setProducts] = useState<PublicProductSummaryDTO[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [tags, setTags] = useState<TagItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiRequest<CategoryItem[]>('/api/v1/categories/products?limit=50'),
      apiRequest<TagItem[]>('/api/v1/tags?limit=50'),
    ])
      .then(([cats, tgs]) => {
        setCategories(cats.data);
        setTags(tgs.data);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to load filter options.');
      });
  }, []);

  async function fetchProducts(override?: {
    q: string;
    category: string;
    tag: string;
    priceMode: string;
    sort: string;
    cursor?: string;
    append?: boolean;
  }) {
    const activeQ = override ? override.q : q;
    const activeCat = override ? override.category : category;
    const activeTag = override ? override.tag : tag;
    const activePrice = override ? override.priceMode : priceMode;
    const activeSort = override ? override.sort : sort;

    if (!override?.append) {
      setLoading(true);
    }
    setError(null);
    try {
      const params = new URLSearchParams();
      if (activeQ.trim()) params.set('q', activeQ.trim());
      if (activeCat) params.set('category', activeCat);
      if (activeTag) params.set('tag', activeTag);
      if (activePrice) params.set('priceMode', activePrice);
      if (activeSort) params.set('sort', activeSort);
      if (override?.cursor) params.set('cursor', override.cursor);
      params.set('limit', '24');
      const res = await apiRequest<PublicProductSummaryDTO[]>(
        `/api/v1/products?${params.toString()}`
      );
      setProducts((prev) => (override?.append ? [...prev, ...res.data] : res.data));
      setNextCursor(res.page?.hasMore ? res.page.nextCursor : null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load marketplace listings.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const nextQ = sp.get('q') ?? '';
    const nextCategory = sp.get('category') ?? '';
    const nextTag = sp.get('tag') ?? '';
    const nextPriceMode = sp.get('priceMode') ?? '';
    const nextSort = sp.get('sort') ?? 'newest';
    void Promise.resolve().then(() => {
      setQ(nextQ);
      setCategory(nextCategory);
      setTag(nextTag);
      setPriceMode(nextPriceMode);
      setSort(nextSort);
      return fetchProducts({
        q: nextQ,
        category: nextCategory,
        tag: nextTag,
        priceMode: nextPriceMode,
        sort: nextSort,
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sp]);

  function applyFilters(e: React.FormEvent) {
    e.preventDefault();
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (category) params.set('category', category);
    if (tag) params.set('tag', tag);
    if (priceMode) params.set('priceMode', priceMode);
    if (sort) params.set('sort', sort);
    router.push(`/discover?${params.toString()}`);
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-bold text-ink">Discover DIU Marketplace</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Search published products across verified student shops. Contact sellers directly to inspect on campus.
          </p>
        </div>
      </div>

      <form
        onSubmit={applyFilters}
        className="mt-6 grid grid-cols-1 gap-3 rounded-xl border border-border bg-white p-4 sm:grid-cols-2 lg:grid-cols-6"
      >
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-ink-faint" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search products..."
            aria-label="Search products"
            className="pl-9"
          />
        </div>
        <Select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          aria-label="Filter by category"
        >
          <option value="">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.categoryKey}>
              {c.nameEn}
            </option>
          ))}
        </Select>
        <Select
          value={tag}
          onChange={(e) => setTag(e.target.value)}
          aria-label="Filter by tag"
        >
          <option value="">All Tags</option>
          {tags.map((t) => (
            <option key={t.id} value={t.tagKey}>
              {t.nameEn}
            </option>
          ))}
        </Select>
        <Select
          value={priceMode}
          onChange={(e) => setPriceMode(e.target.value)}
          aria-label="Filter by price mode"
        >
          <option value="">Any Pricing</option>
          <option value="FIXED_PRICE">Fixed Price (BDT)</option>
          <option value="PRICE_ON_REQUEST">Price on Request</option>
        </Select>
        <div className="flex gap-2">
          <Select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort order">
            <option value="newest">Newest</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
          </Select>
          <Button type="submit" aria-label="Apply filters">
            <SlidersHorizontal className="h-4 w-4" />
          </Button>
        </div>
      </form>

      <div className="mt-6">
        {loading ? (
          <LoadingSkeleton rows={4} />
        ) : error ? (
          <ErrorState message={error} onRetry={() => fetchProducts()} />
        ) : products.length === 0 ? (
          <EmptyState
            title="No matching listings found"
            description="Try clearing a filter or searching with different keywords."
            action={
              <Button
                variant="secondary"
                onClick={() => {
                  setQ('');
                  setCategory('');
                  setTag('');
                  setPriceMode('');
                  setSort('newest');
                  router.push('/discover');
                }}
              >
                Reset filters
              </Button>
            }
          />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {products.map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
            {nextCursor && (
              <div className="mt-6 flex justify-center">
                <Button
                  variant="secondary"
                  onClick={() =>
                    fetchProducts({
                      q,
                      category,
                      tag,
                      priceMode,
                      sort,
                      cursor: nextCursor,
                      append: true,
                    })
                  }
                >
                  Load more listings
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default function DiscoverPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-7xl px-4 py-8"><LoadingSkeleton rows={4} /></div>}>
      <DiscoverContent />
    </Suspense>
  );
}
