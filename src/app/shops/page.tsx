'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Search } from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import type { PublicCategoryDTO, PublicShopSummaryDTO } from '@/lib/dto/allowlists';
import { ShopCard } from '@/components/marketplace/ShopCard';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/ui/states';

function ShopsDirectoryContent() {
  const sp = useSearchParams();
  const [shops, setShops] = useState<PublicShopSummaryDTO[]>([]);
  const [categories, setCategories] = useState<PublicCategoryDTO[]>([]);
  const [q, setQ] = useState(sp.get('q') ?? '');
  const [category, setCategory] = useState(sp.get('category') ?? '');
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadShops(override?: { q?: string; category?: string; cursor?: string; append?: boolean }) {
    const activeQ = override?.q !== undefined ? override.q : q;
    const activeCat = override?.category !== undefined ? override.category : category;
    if (!override?.append) setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (activeQ.trim()) params.set('q', activeQ.trim());
      if (activeCat) params.set('category', activeCat);
      if (override?.cursor) params.set('cursor', override.cursor);
      params.set('limit', '30');
      const [shopRes, catRes] = await Promise.all([
        apiRequest<PublicShopSummaryDTO[]>(`/api/v1/shops?${params.toString()}`),
        apiRequest<PublicCategoryDTO[]>('/api/v1/categories/shops?limit=50'),
      ]);
      setShops((prev) => (override?.append ? [...prev, ...shopRes.data] : shopRes.data));
      setNextCursor(shopRes.page?.hasMore ? shopRes.page.nextCursor : null);
      setCategories(catRes.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load shops.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const spCat = sp.get('category') ?? '';
    const spQ = sp.get('q') ?? '';
    void Promise.resolve().then(() => {
      setCategory(spCat);
      setQ(spQ);
      return loadShops({ category: spCat, q: spQ });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sp]);

  useEffect(() => {
    void Promise.resolve().then(() => loadShops());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div>
        <h1 className="text-2xl font-bold text-ink">Verified Campus Shops</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Only active student shops with at least one published listing appear in directory discovery.
        </p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          loadShops();
        }}
        className="mt-6 flex flex-col gap-3 rounded-xl border border-border bg-white p-4 sm:flex-row"
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-ink-faint" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search shops by name or specialty..."
            className="pl-9"
          />
        </div>
        <Select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="sm:w-64"
          aria-label="Filter shops by category"
        >
          <option value="">All Shop Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.categoryKey}>
              {c.nameEn}
            </option>
          ))}
        </Select>
        <Button type="submit">Search Shops</Button>
      </form>

      <div className="mt-6">
        {loading ? (
          <LoadingSkeleton rows={3} />
        ) : error ? (
          <ErrorState message={error} onRetry={() => loadShops()} />
        ) : shops.length === 0 ? (
          <EmptyState
            title="No discoverable shops matched"
            description="Empty published shops remain accessible by direct URL, while directory discovery requires at least one published product."
          />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {shops.map((s) => (
                <ShopCard key={s.id} shop={s} />
              ))}
            </div>
            {nextCursor && (
              <div className="mt-6 flex justify-center">
                <Button variant="secondary" onClick={() => loadShops({ cursor: nextCursor, append: true })}>
                  Load more shops
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default function ShopsDirectoryPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-7xl px-4 py-8"><LoadingSkeleton rows={3} /></div>}>
      <ShopsDirectoryContent />
    </Suspense>
  );
}
