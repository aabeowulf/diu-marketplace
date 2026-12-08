'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight, Bell, GraduationCap, PlusCircle, ShieldCheck, Store } from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import type { EligibilitySummaryDTO, ShopManagementDTO } from '@/lib/dto/allowlists';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardBody, CardHeader } from '@/components/ui/card';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/ui/states';

interface SessionData {
  account: { id: string; displayName: string };
  eligibilityStatus: string;
  isEligible: boolean;
  adminRoles: string[];
}

export default function DashboardOverviewPage() {
  const [session, setSession] = useState<SessionData | null>(null);
  const [eligibility, setEligibility] = useState<EligibilitySummaryDTO | null>(null);
  const [shops, setShops] = useState<ShopManagementDTO[]>([]);
  const [notifCount, setNotifCount] = useState(0);
  const [inviteCount, setInviteCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadAll() {
    setLoading(true);
    setError(null);
    try {
      const sessRes = await apiRequest<SessionData>('/api/v1/auth/session');
      setSession(sessRes.data);
      const [eligRes, shopsRes, notifRes, invRes] = await Promise.all([
        apiRequest<EligibilitySummaryDTO>('/api/v1/me/eligibility'),
        apiRequest<ShopManagementDTO[]>('/api/v1/me/shops?limit=20'),
        apiRequest<Array<{ id: string }>>('/api/v1/me/notifications?unreadOnly=true&limit=20'),
        apiRequest<Array<{ id: string }>>('/api/v1/me/invitations?status=PENDING&limit=20'),
      ]);
      setEligibility(eligRes.data);
      setShops(shopsRes.data);
      setNotifCount(notifRes.data.length);
      setInviteCount(invRes.data.length);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Please sign in to view your dashboard.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => loadAll());
  }, []);

  return (
    <DashboardShell
      title={session ? `Welcome back, ${session.account.displayName}` : 'Student & Seller Dashboard'}
      subtitle="Manage your DIU verification, campus shops, team roles, and notifications."
    >
      {loading ? (
        <LoadingSkeleton rows={3} />
      ) : error ? (
        <ErrorState
          message={error}
          onRetry={loadAll}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card className="border-border">
              <CardBody className="flex items-start justify-between p-5">
                <div>
                  <p className="font-mono text-xs font-medium uppercase tracking-wide text-ink-faint">DIU Eligibility</p>
                  <p className="mt-1 font-display text-lg font-bold text-ink">
                    {eligibility?.currentStatus ?? 'NOT_STARTED'}
                  </p>
                  <Link
                    href="/dashboard/eligibility"
                    className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"
                  >
                    Manage verification <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
                <GraduationCap className="h-6 w-6 text-brand-700" />
              </CardBody>
            </Card>

            <Card className="border-border">
              <CardBody className="flex items-start justify-between p-5">
                <div>
                  <p className="font-mono text-xs font-medium uppercase tracking-wide text-ink-faint">Active Shop Memberships</p>
                  <p className="tabular-price mt-1 text-lg font-bold text-ink">{shops.length}</p>
                  <Link
                    href="/dashboard/invitations"
                    className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"
                  >
                    {inviteCount} pending invites <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
                <Store className="h-6 w-6 text-emerald-700" />
              </CardBody>
            </Card>

            <Card className="border-border">
              <CardBody className="flex items-start justify-between p-5">
                <div>
                  <p className="font-mono text-xs font-medium uppercase tracking-wide text-ink-faint">Unread Notifications</p>
                  <p className="tabular-price mt-1 text-lg font-bold text-ink">{notifCount}</p>
                  <Link
                    href="/dashboard/notifications"
                    className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"
                  >
                    Open inbox <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
                <Bell className="h-6 w-6 text-sky-700" />
              </CardBody>
            </Card>
          </div>

          {session?.adminRoles && session.adminRoles.length > 0 && (
            <Card className="border-obsidian bg-obsidian text-white">
              <CardBody className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="flex items-center gap-2.5">
                  <ShieldCheck className="h-5 w-5 text-brand-500" />
                  <div>
                    <p className="text-sm font-bold text-white">Platform Administration Access Active</p>
                    <p className="font-mono text-xs text-white/75">Roles: {session.adminRoles.join(', ')}</p>
                  </div>
                </div>
                <Link href="/admin">
                  <Button size="sm" variant="primary">Open Admin Console</Button>
                </Link>
              </CardBody>
            </Card>
          )}

          <Card>
            <CardHeader className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-ink">My Shops</h2>
                <p className="text-xs text-ink-muted">
                  Each eligible DIU student can own one shop at a time and collaborate on others.
                </p>
              </div>
              <Link href="/dashboard/shops/new">
                <Button size="sm">
                  <PlusCircle className="h-4 w-4" />
                  Create Shop
                </Button>
              </Link>
            </CardHeader>
            <CardBody>
              {shops.length === 0 ? (
                <EmptyState
                  title="No shops yet"
                  description="Verify your DIU student eligibility and launch your campus shop draft."
                  action={
                    <Link href="/dashboard/shops/new">
                      <Button size="sm">Create Shop Draft</Button>
                    </Link>
                  }
                />
              ) : (
                <div className="space-y-3">
                  {shops.map((s) => (
                    <div
                      key={s.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-border bg-canvas p-4"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-display text-base font-bold text-ink">{s.displayName}</h3>
                          <Badge tone="brand">{s.myRole}</Badge>
                          <Badge tone={s.shopStatus === 'PUBLISHED' ? 'success' : 'warning'}>
                            {s.shopStatus}
                          </Badge>
                        </div>
                        <p className="mt-1 font-mono text-xs text-ink-muted">
                          /shops/{s.slug}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        {s.shopStatus === 'PUBLISHED' && (
                          <Link href={`/shops/${s.slug}`}>
                            <Button variant="secondary" size="sm">
                              Public View
                            </Button>
                          </Link>
                        )}
                        <Link href={`/dashboard/shops/${s.id}`}>
                          <Button variant="primary" size="sm">Manage Shop</Button>
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardBody>
          </Card>
        </>
      )}
    </DashboardShell>
  );
}
