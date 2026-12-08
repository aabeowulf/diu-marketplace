'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { apiRequest } from '@/lib/api-client';
import type {
  OwnershipTransferDTO,
  ProductManagementDTO,
  PublicCategoryDTO,
  ShopInvitationDTO,
  ShopManagementDTO,
  ShopMemberDTO,
} from '@/lib/dto/allowlists';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { ShopProfileTab } from '@/components/seller/ShopProfileTab';
import { ShopProductsTab } from '@/components/seller/ShopProductsTab';
import { ShopTeamTab } from '@/components/seller/ShopTeamTab';
import { ShopAnalyticsTab, type ShopAnalyticsData } from '@/components/seller/ShopAnalyticsTab';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/card';
import { ErrorState, LoadingSkeleton } from '@/components/ui/states';

type TabKey = 'profile' | 'products' | 'team' | 'analytics';

export default function ManageShopPage() {
  const { shopId } = useParams<{ shopId: string }>();
  const [tab, setTab] = useState<TabKey>('profile');
  const [accountId, setAccountId] = useState('');
  const [shop, setShop] = useState<ShopManagementDTO | null>(null);
  const [etag, setEtag] = useState<string | null>(null);
  const [shopCategories, setShopCategories] = useState<PublicCategoryDTO[]>([]);
  const [prodCategories, setProdCategories] = useState<PublicCategoryDTO[]>([]);
  const [products, setProducts] = useState<ProductManagementDTO[]>([]);
  const [members, setMembers] = useState<ShopMemberDTO[]>([]);
  const [invitations, setInvitations] = useState<ShopInvitationDTO[]>([]);
  const [transfers, setTransfers] = useState<OwnershipTransferDTO[]>([]);
  const [analytics, setAnalytics] = useState<ShopAnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadAll() {
    setLoading(true);
    setError(null);
    try {
      const [sess, shopRes, sCats, pCats, prodRes] = await Promise.all([
        apiRequest<{ account: { id: string } }>('/api/v1/auth/session'),
        apiRequest<ShopManagementDTO>(`/api/v1/shops/${shopId}/manage`),
        apiRequest<PublicCategoryDTO[]>('/api/v1/categories/shops?limit=50'),
        apiRequest<PublicCategoryDTO[]>('/api/v1/categories/products?limit=50'),
        apiRequest<ProductManagementDTO[]>(`/api/v1/shops/${shopId}/products/manage?limit=50`),
      ]);
      setAccountId(sess.data.account.id);
      setShop(shopRes.data);
      setEtag(shopRes.etag ?? null);
      setShopCategories(sCats.data);
      setProdCategories(pCats.data);
      setProducts(prodRes.data);

      if (shopRes.data.myRole === 'OWNER' || shopRes.data.myRole === 'MANAGER') {
        const [memRes, trRes, sumRes, prodAnRes] = await Promise.all([
          apiRequest<ShopMemberDTO[]>(`/api/v1/shops/${shopId}/members?limit=50`),
          apiRequest<{ transfers: OwnershipTransferDTO[] }>(`/api/v1/shops/${shopId}/ownership-transfers`),
          apiRequest<{ totals: ShopAnalyticsData['totals']; series: ShopAnalyticsData['series'] }>(
            `/api/v1/shops/${shopId}/analytics/summary`
          ),
          apiRequest<ShopAnalyticsData['productMetrics']>(
            `/api/v1/shops/${shopId}/analytics/products?limit=50`
          ),
        ]);
        setMembers(memRes.data);
        setTransfers(trRes.data.transfers);
        setAnalytics({
          totals: sumRes.data.totals,
          series: sumRes.data.series,
          productMetrics: prodAnRes.data,
        });
      }

      if (shopRes.data.myRole === 'OWNER') {
        const invRes = await apiRequest<ShopInvitationDTO[]>(
          `/api/v1/shops/${shopId}/invitations?limit=50`
        );
        setInvitations(invRes.data);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load shop workspace.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => loadAll());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shopId]);

  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: 'profile', label: 'Profile, Contacts & Lifecycle' },
    { key: 'products', label: `Products & Revisions (${products.length})` },
    { key: 'team', label: `Team & Ownership (${members.length})` },
    { key: 'analytics', label: 'Analytics' },
  ];

  return (
    <DashboardShell
      title={shop ? shop.displayName : 'Manage Shop'}
      subtitle={shop ? `Role: ${shop.myRole} • Status: ${shop.shopStatus}` : undefined}
    >
      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : error || !shop ? (
        <ErrorState message={error ?? 'Shop not found.'} onRetry={loadAll} />
      ) : (
        <div className="space-y-6">
          <div className="glass-sand flex flex-wrap items-center justify-between gap-3 rounded-[16px] p-2.5">
            <div className="flex flex-wrap gap-1.5">
              {tabs.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTab(t.key)}
                  className={`cursor-pointer rounded-[10px] px-3 py-1.5 text-xs font-semibold transition-colors ${
                    tab === t.key
                      ? 'border border-roast bg-espresso text-[#F6F1EA]'
                      : 'text-ink-muted hover:bg-subtle hover:text-ink'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <Badge tone="neutral">@{shop.slug}</Badge>
              {shop.shopStatus === 'PUBLISHED' && (
                <Link href={`/shops/${shop.slug}`}>
                  <Button size="sm" variant="secondary">View Storefront</Button>
                </Link>
              )}
            </div>
          </div>

          {tab === 'profile' && (
            <ShopProfileTab shop={shop} etag={etag} categories={shopCategories} onReload={loadAll} />
          )}
          {tab === 'products' && (
            <ShopProductsTab shopId={shop.id} myRole={shop.myRole} products={products} categories={prodCategories} onReload={loadAll} />
          )}
          {tab === 'team' && (
            <ShopTeamTab
              shopId={shop.id}
              myRole={shop.myRole}
              currentAccountId={accountId}
              members={members}
              invitations={invitations}
              transfers={transfers}
              onReload={loadAll}
            />
          )}
          {tab === 'analytics' && <ShopAnalyticsTab data={analytics} />}
        </div>
      )}
    </DashboardShell>
  );
}
