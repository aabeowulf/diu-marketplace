'use client';

import { useEffect, useState } from 'react';
import { apiRequest } from '@/lib/api-client';
import type { ShopInvitationDTO } from '@/lib/dto/allowlists';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardBody } from '@/components/ui/card';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/ui/states';

export default function MyInvitationsPage() {
  const [invites, setInvites] = useState<ShopInvitationDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<ShopInvitationDTO[]>('/api/v1/me/invitations');
      setInvites(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load invitations.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => load());
  }, []);

  async function accept(id: string) {
    setError(null);
    try {
      await apiRequest(`/api/v1/me/invitations/${id}/accept`, {
        method: 'POST',
        body: { accept: true },
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Accept failed.');
    }
  }

  async function decline(id: string) {
    setError(null);
    try {
      await apiRequest(`/api/v1/me/invitations/${id}/decline`, {
        method: 'POST',
        body: { reason: 'Declined by student' },
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Decline failed.');
    }
  }

  return (
    <DashboardShell title="Team Invitations" subtitle="Accepting a shop role requires current DIU student eligibility.">
      {loading ? (
        <LoadingSkeleton rows={2} />
      ) : (
        <div className="space-y-4">
          {error && <ErrorState message={error} onRetry={load} />}
          {invites.length === 0 ? (
            <EmptyState
              title="No invitations"
              description="When a DIU shop owner invites you as a Manager or Editor, it will appear here."
            />
          ) : (
            invites.map((inv) => (
              <Card key={inv.id}>
                <CardBody className="flex flex-wrap items-center justify-between gap-4 p-5">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold text-ink">{inv.shopName ?? inv.shopId}</h3>
                      <Badge tone="brand">{inv.invitedRole}</Badge>
                      <Badge tone={inv.invitationStatus === 'PENDING' ? 'warning' : 'neutral'}>
                        {inv.invitationStatus}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-ink-faint">
                      Expires {new Date(inv.expiresAt).toLocaleString()}
                    </p>
                  </div>
                  {inv.invitationStatus === 'PENDING' && (
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => accept(inv.id)}>
                        Accept Role
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => decline(inv.id)}>
                        Decline
                      </Button>
                    </div>
                  )}
                </CardBody>
              </Card>
            ))
          )}
        </div>
      )}
    </DashboardShell>
  );
}
