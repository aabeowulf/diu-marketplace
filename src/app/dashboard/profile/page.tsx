'use client';

import { useEffect, useState } from 'react';
import { apiRequest } from '@/lib/api-client';
import type { AccountDTO, AccountEmailDTO } from '@/lib/dto/allowlists';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardBody, CardHeader } from '@/components/ui/card';
import { Input, Label, Select } from '@/components/ui/input';
import { BannerNotice, ErrorState, LoadingSkeleton } from '@/components/ui/states';

export default function ProfilePage() {
  const [account, setAccount] = useState<AccountDTO | null>(null);
  const [emails, setEmails] = useState<AccountEmailDTO[]>([]);
  const [displayName, setDisplayName] = useState('');
  const [locale, setLocale] = useState('en');
  const [newEmail, setNewEmail] = useState('');
  const [confirmEmailId, setConfirmEmailId] = useState('');
  const [confirmToken, setConfirmToken] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const [acc, em] = await Promise.all([
        apiRequest<AccountDTO>('/api/v1/me'),
        apiRequest<AccountEmailDTO[]>('/api/v1/me/emails'),
      ]);
      setAccount(acc.data);
      setDisplayName(acc.data.displayName);
      setLocale(acc.data.preferredLocale ?? 'en');
      setEmails(em.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load profile.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => load());
  }, []);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    setError(null);
    try {
      const res = await apiRequest<AccountDTO>('/api/v1/me', {
        method: 'PATCH',
        body: { displayName, locale },
      });
      setAccount(res.data);
      setMsg('Profile updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    }
  }

  async function addEmail(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    setError(null);
    try {
      const res = await apiRequest<{ id: string; devVerificationToken?: string }>('/api/v1/me/emails', {
        method: 'POST',
        body: { email: newEmail },
      });
      setNewEmail('');
      setConfirmEmailId(res.data.id);
      if (res.data.devVerificationToken) setConfirmToken(res.data.devVerificationToken);
      setMsg('Verification challenge created.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add email.');
    }
  }

  async function confirmEmail(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    setError(null);
    try {
      await apiRequest(`/api/v1/me/emails/${confirmEmailId}/verification/confirm`, {
        method: 'POST',
        body: { token: confirmToken },
      });
      setConfirmEmailId('');
      setConfirmToken('');
      setMsg('Email verified.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Email verification failed.');
    }
  }

  return (
    <DashboardShell title="Profile & Emails" subtitle="Account identity is separate from DIU student eligibility.">
      {loading ? (
        <LoadingSkeleton rows={3} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : (
        <div className="space-y-6">
          {msg && <BannerNotice tone="success" title={msg}>{account?.displayName}</BannerNotice>}

          <Card>
            <CardHeader>
              <h2 className="text-base font-bold text-ink">Account Profile</h2>
            </CardHeader>
            <CardBody>
              <form onSubmit={saveProfile} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="prof-name">Display Name</Label>
                  <Input
                    id="prof-name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="prof-locale">Preferred Locale</Label>
                  <Select id="prof-locale" value={locale} onChange={(e) => setLocale(e.target.value)}>
                    <option value="en">English (en)</option>
                    <option value="bn">Bangla (bn)</option>
                  </Select>
                </div>
                <div className="sm:col-span-2">
                  <Button type="submit">Save Profile</Button>
                </div>
              </form>
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <h2 className="text-base font-bold text-ink">Account Emails</h2>
            </CardHeader>
            <CardBody className="space-y-4">
              <div className="space-y-2">
                {emails.map((em) => (
                  <div
                    key={em.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-canvas px-3 py-2"
                  >
                    <span className="text-sm font-medium text-ink">{em.email}</span>
                    <div className="flex items-center gap-2">
                      {em.isPrimary && <Badge tone="brand">Primary</Badge>}
                      <Badge tone={em.verificationStatus === 'VERIFIED' ? 'success' : 'warning'}>
                        {em.verificationStatus}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>

              <form onSubmit={addEmail} className="flex gap-2">
                <Input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="Add another email (e.g. name@diu.edu.bd)"
                />
                <Button type="submit" variant="secondary">
                  Add Email
                </Button>
              </form>

              {confirmEmailId && (
                <form onSubmit={confirmEmail} className="flex gap-2 rounded-lg border border-brand-200 bg-brand-50 p-3">
                  <Input
                    required
                    value={confirmToken}
                    onChange={(e) => setConfirmToken(e.target.value)}
                    placeholder="Verification token"
                  />
                  <Button type="submit" size="sm">
                    Confirm Token
                  </Button>
                </form>
              )}
            </CardBody>
          </Card>
        </div>
      )}
    </DashboardShell>
  );
}
