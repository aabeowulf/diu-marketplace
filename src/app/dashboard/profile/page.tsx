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
  const [mfaStatus, setMfaStatus] = useState<{
    mfaEnabled: boolean;
    hasSecretProvisioned: boolean;
    activeRecoveryCodesCount: number;
    isAdminMandatory: boolean;
  } | null>(null);
  const [mfaPassword, setMfaPassword] = useState('');
  const [enrollData, setEnrollData] = useState<{
    enrollmentToken: string;
    secretBase32: string;
    otpauthUri: string;
  } | null>(null);
  const [enrollCode, setEnrollCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [disableCode, setDisableCode] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const [acc, em, mfa] = await Promise.all([
        apiRequest<AccountDTO>('/api/v1/me'),
        apiRequest<AccountEmailDTO[]>('/api/v1/me/emails'),
        apiRequest<{
          mfaEnabled: boolean;
          hasSecretProvisioned: boolean;
          activeRecoveryCodesCount: number;
          isAdminMandatory: boolean;
        }>('/api/v1/me/mfa/totp'),
      ]);
      setAccount(acc.data);
      setDisplayName(acc.data.displayName);
      setLocale(acc.data.preferredLocale ?? 'en');
      setEmails(em.data);
      setMfaStatus(mfa.data);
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

  async function beginTotpEnrollment(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    setError(null);
    try {
      const res = await apiRequest<{
        enrollmentToken: string;
        secretBase32: string;
        otpauthUri: string;
      }>('/api/v1/me/mfa/totp/enroll', {
        method: 'POST',
        body: mfaPassword ? { currentPassword: mfaPassword } : {},
      });
      setEnrollData(res.data);
      setRecoveryCodes(null);
      setMsg('Authenticator secret generated. Confirm with a 6-digit code below.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start MFA enrollment.');
    }
  }

  async function submitTotpConfirm(e: React.FormEvent) {
    e.preventDefault();
    if (!enrollData) return;
    setMsg(null);
    setError(null);
    try {
      const res = await apiRequest<{ mfaEnabled: boolean; recoveryCodes: string[] }>(
        '/api/v1/me/mfa/totp/confirm',
        {
          method: 'POST',
          body: { enrollmentToken: enrollData.enrollmentToken, totpCode: enrollCode },
        }
      );
      setEnrollData(null);
      setEnrollCode('');
      setMfaPassword('');
      setRecoveryCodes(res.data.recoveryCodes);
      setMsg('Two-factor authentication enabled. Save your single-use recovery codes securely.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'MFA confirmation failed.');
    }
  }

  async function submitTotpDisable(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    setError(null);
    try {
      await apiRequest('/api/v1/me/mfa/totp/disable', {
        method: 'POST',
        body: {
          ...(mfaPassword ? { currentPassword: mfaPassword } : {}),
          totpCode: disableCode.trim(),
        },
      });
      setDisableCode('');
      setMfaPassword('');
      setRecoveryCodes(null);
      setMsg('Two-factor authentication disabled.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to disable MFA.');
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
                <Label htmlFor="prof-new-email" className="sr-only">
                  Add account email address
                </Label>
                <Input
                  id="prof-new-email"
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
                  <Label htmlFor="prof-confirm-token" className="sr-only">
                    Email verification token
                  </Label>
                  <Input
                    id="prof-confirm-token"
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

          <Card>
            <CardHeader className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-ink">Two-Factor Authentication (TOTP)</h2>
              <Badge tone={mfaStatus?.hasSecretProvisioned ? 'success' : 'neutral'}>
                {mfaStatus?.hasSecretProvisioned ? 'Active' : mfaStatus?.isAdminMandatory ? 'Required' : 'Not Configured'}
              </Badge>
            </CardHeader>
            <CardBody className="space-y-4">
              <p className="text-sm text-ink-muted">
                Protect your account with an authenticator app (RFC 6238 TOTP) and encrypted single-use backup codes.
                {mfaStatus ? ` Active backup codes: ${mfaStatus.activeRecoveryCodesCount}.` : ''}
              </p>

              {recoveryCodes && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                  <p className="font-semibold">Save these single-use recovery codes now (shown once):</p>
                  <div className="mt-2 grid grid-cols-2 gap-1.5 font-mono sm:grid-cols-4">
                    {recoveryCodes.map((c) => (
                      <span key={c} className="rounded border border-emerald-200 bg-white px-2 py-1 text-center">
                        {c}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {!enrollData ? (
                <form onSubmit={beginTotpEnrollment} className="flex flex-wrap items-end gap-3">
                  <div className="min-w-[220px] flex-1">
                    <Label htmlFor="mfa-cur-pass">Current Password</Label>
                    <Input
                      id="mfa-cur-pass"
                      type="password"
                      required
                      value={mfaPassword}
                      onChange={(e) => setMfaPassword(e.target.value)}
                      placeholder="Verify password to configure MFA"
                    />
                  </div>
                  <Button type="submit" variant="secondary">
                    {mfaStatus?.hasSecretProvisioned ? 'Rotate TOTP Secret' : 'Set Up Authenticator'}
                  </Button>
                </form>
              ) : (
                <form onSubmit={submitTotpConfirm} className="space-y-3 rounded-lg border border-sand bg-canvas p-4">
                  <div>
                    <p className="text-xs font-semibold text-ink">1. Add Secret Key to Authenticator App</p>
                    <p className="mt-1 break-all font-mono text-xs text-earthy">{enrollData.secretBase32}</p>
                    <p className="mt-1 break-all font-mono text-xs text-ink-muted">{enrollData.otpauthUri}</p>
                  </div>
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="min-w-[180px] flex-1">
                      <Label htmlFor="mfa-confirm-code">2. Enter 6-Digit Authenticator Code</Label>
                      <Input
                        id="mfa-confirm-code"
                        required
                        value={enrollCode}
                        onChange={(e) => setEnrollCode(e.target.value)}
                        placeholder="000000"
                      />
                    </div>
                    <Button type="submit">Confirm & Enable MFA</Button>
                  </div>
                </form>
              )}

              {mfaStatus?.mfaEnabled && !mfaStatus.isAdminMandatory && (
                <form onSubmit={submitTotpDisable} className="flex flex-wrap items-end gap-2 border-t border-border pt-3">
                  <div className="min-w-[180px] flex-1">
                    <Label htmlFor="mfa-disable-code">Disable MFA (Current 6-Digit Code)</Label>
                    <Input
                      id="mfa-disable-code"
                      required
                      value={disableCode}
                      onChange={(e) => setDisableCode(e.target.value)}
                      placeholder="Enter 6-digit TOTP code"
                    />
                  </div>
                  <Button type="submit" variant="ghost">
                    Disable MFA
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
