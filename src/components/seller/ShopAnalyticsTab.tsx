'use client';

import { BarChart3, Eye, MousePointerClick, Store } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { BannerNotice } from '@/components/ui/states';

export interface ShopAnalyticsData {
  totals: { shopViews: number; productViews: number; contactClicks: number };
  series: Array<{ day: string; shopViews: number; productViews: number; contactClicks: number }>;
  productMetrics: Array<{
    productId: string;
    title: string;
    productStatus: string;
    productViews: number;
    contactClicks: number;
  }>;
}

export function ShopAnalyticsTab({ data }: { data: ShopAnalyticsData | null }) {
  if (!data) {
    return (
      <BannerNotice tone="info" title="Analytics Restricted">
        Aggregate shop analytics are available to Shop Owners and Managers only.
      </BannerNotice>
    );
  }

  return (
    <div className="space-y-6">
      <BannerNotice tone="info" title="Privacy-Minimized Aggregate Analytics">
        Metrics show daily aggregate counts only. Visitor identities, IPs, and browsing histories are never collected or shown. A contact click represents button activation, not a completed transaction.
      </BannerNotice>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card>
          <CardBody className="flex items-center justify-between p-5">
            <div>
              <p className="font-mono text-xs uppercase tracking-wide text-ink-faint">Shop Storefront Views</p>
              <p className="tabular-price mt-1 text-2xl font-bold text-ink">{data.totals.shopViews}</p>
            </div>
            <Store className="h-6 w-6 text-brand-700" />
          </CardBody>
        </Card>
        <Card>
          <CardBody className="flex items-center justify-between p-5">
            <div>
              <p className="font-mono text-xs uppercase tracking-wide text-ink-faint">Product Views</p>
              <p className="tabular-price mt-1 text-2xl font-bold text-ink">{data.totals.productViews}</p>
            </div>
            <Eye className="h-6 w-6 text-sky-700" />
          </CardBody>
        </Card>
        <Card>
          <CardBody className="flex items-center justify-between p-5">
            <div>
              <p className="font-mono text-xs uppercase tracking-wide text-ink-faint">Contact Activations</p>
              <p className="tabular-price mt-1 text-2xl font-bold text-ink">{data.totals.contactClicks}</p>
            </div>
            <MousePointerClick className="h-6 w-6 text-emerald-700" />
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <h2 className="flex items-center gap-2 text-base font-bold text-ink">
            <BarChart3 className="h-4 w-4 text-brand-600" />
            Per-Product Aggregate Metrics
          </h2>
        </CardHeader>
        <CardBody>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs text-ink-faint">
                  <th className="py-2 pr-4">Product</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4 text-right">Views</th>
                  <th className="py-2 text-right">Contact Clicks</th>
                </tr>
              </thead>
              <tbody>
                {data.productMetrics.map((pm) => (
                  <tr key={pm.productId} className="border-b border-border/60">
                    <td className="py-2.5 pr-4 font-medium text-ink">{pm.title}</td>
                    <td className="py-2.5 pr-4 text-xs text-ink-muted">{pm.productStatus}</td>
                    <td className="py-2.5 pr-4 text-right">{pm.productViews}</td>
                    <td className="py-2.5 text-right">{pm.contactClicks}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
