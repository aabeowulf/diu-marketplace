'use client';

import { useEffect, useState } from 'react';
import { apiRequest } from '@/lib/api-client';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardBody, CardHeader } from '@/components/ui/card';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/ui/states';

interface NotificationItem {
  id: string;
  notificationType: string;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
}

export default function NotificationsPage() {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [emailEnabled, setEmailEnabled] = useState(true);
  const [inAppEnabled, setInAppEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const [nRes, pRes] = await Promise.all([
        apiRequest<NotificationItem[]>('/api/v1/me/notifications?limit=30'),
        apiRequest<{ preferences: Array<{ channelType: string; isEnabled: boolean }> }>(
          '/api/v1/me/notification-preferences'
        ),
      ]);
      setItems(nRes.data);
      const em = pRes.data.preferences.find(
        (p: { notificationType?: string; channelType: string; isEnabled: boolean }) =>
          p.channelType === 'EMAIL' && p.notificationType !== 'ELIGIBILITY_NOTICE'
      );
      const ia = pRes.data.preferences.find(
        (p: { notificationType?: string; channelType: string; isEnabled: boolean }) =>
          p.channelType === 'IN_APP' && p.notificationType !== 'ELIGIBILITY_NOTICE'
      );
      if (em) setEmailEnabled(em.isEnabled);
      if (ia) setInAppEnabled(ia.isEnabled);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load notifications.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => load());
  }, []);

  async function markRead(id: string) {
    setError(null);
    try {
      await apiRequest(`/api/v1/me/notifications/${id}/read`, { method: 'POST' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to mark notification read.');
    }
  }

  async function markAllRead() {
    setError(null);
    try {
      await apiRequest('/api/v1/me/notifications/read-all', { method: 'POST' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to mark all read.');
    }
  }

  async function savePreferences() {
    setError(null);
    try {
      await apiRequest('/api/v1/me/notification-preferences', {
        method: 'PUT',
        body: {
          channels: [
            { channel: 'EMAIL', enabled: emailEnabled },
            { channel: 'IN_APP', enabled: inAppEnabled },
          ],
          categories: [
            { category: 'TEAM_INVITATION', enabled: true },
            { category: 'PRODUCT_REVISION', enabled: true },
            { category: 'MODERATION_UPDATE', enabled: true },
            { category: 'OWNERSHIP_TRANSFER', enabled: true },
            { category: 'ELIGIBILITY_NOTICE', enabled: true },
          ],
        },
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save preferences.');
    }
  }

  return (
    <DashboardShell title="Notifications & Preferences" subtitle="Essential eligibility and security notices remain enabled.">
      {loading ? (
        <LoadingSkeleton rows={3} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : (
        <div className="space-y-6">
          <Card>
            <CardHeader className="flex items-center justify-between">
              <h2 className="text-base font-bold text-ink">Channel Preferences</h2>
              <Button size="sm" variant="secondary" onClick={savePreferences}>
                Save Preferences
              </Button>
            </CardHeader>
            <CardBody className="flex flex-wrap gap-6 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={inAppEnabled}
                  onChange={(e) => setInAppEnabled(e.target.checked)}
                />
                In-App Inbox Notifications
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={emailEnabled}
                  onChange={(e) => setEmailEnabled(e.target.checked)}
                />
                Email Delivery Notifications
              </label>
            </CardBody>
          </Card>

          <Card>
            <CardHeader className="flex items-center justify-between">
              <h2 className="text-base font-bold text-ink">Inbox ({items.length})</h2>
              {items.some((i) => !i.readAt) && (
                <Button size="sm" variant="ghost" onClick={markAllRead}>
                  Mark all read
                </Button>
              )}
            </CardHeader>
            <CardBody className="space-y-3">
              {items.length === 0 ? (
                <EmptyState
                  title="You're all caught up"
                  description="No notifications have been dispatched to your account yet."
                />
              ) : (
                items.map((n) => (
                  <div
                    key={n.id}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 ${
                      n.readAt ? 'border-border bg-white' : 'border-brand-200 bg-brand-50/40'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <Badge tone="neutral">{n.notificationType}</Badge>
                        {!n.readAt && <Badge tone="brand">Unread</Badge>}
                      </div>
                      <p className="mt-1 text-sm font-semibold text-ink">{n.title}</p>
                      {n.body && <p className="text-xs text-ink-muted">{n.body}</p>}
                    </div>
                    {!n.readAt && (
                      <Button size="sm" variant="secondary" onClick={() => markRead(n.id)}>
                        Mark Read
                      </Button>
                    )}
                  </div>
                ))
              )}
            </CardBody>
          </Card>
        </div>
      )}
    </DashboardShell>
  );
}
