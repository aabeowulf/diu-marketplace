'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ShieldAlert, UserPlus } from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { BannerNotice } from '@/components/ui/states';

export default function RegisterPage() {
  const router = useRouter();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [locale, setLocale] = useState<'en' | 'bn'>('en');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    emailId: string;
    devVerificationToken?: string;
  } | null>(null);
  const [confirmToken, setConfirmToken] = useState('');
  const [confirmed, setConfirmed] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{
        emailId: string;
        devVerificationToken?: string;
      }>('/api/v1/auth/register', {
        method: 'POST',
        body: { displayName, email, password, locale },
      });
      setResult(res.data);
      if (res.data.devVerificationToken) {
        setConfirmToken(res.data.devVerificationToken);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmEmail(e: React.FormEvent) {
    e.preventDefault();
    if (!result) return;
    setLoading(true);
    setError(null);
    try {
      await apiRequest(
        `/api/v1/me/emails/${result.emailId}/verification/confirm`,
        {
          method: 'POST',
          body: { token: confirmToken },
        }
      );
      setConfirmed(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Email confirmation failed.'
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="aurora-sand-wash px-4 py-12">
      <div className="mx-auto max-w-md">
        <Card className="overflow-hidden border-sand">
          <CardHeader className="aurora-espresso border-b border-roast text-[#FCF9F4]">
            <h1 className="flex items-center gap-2 font-display text-xl font-bold text-[#FCF9F4]">
              <UserPlus className="h-5 w-5 text-leather" />
              Create DIU Marketplace Account
            </h1>
            <p className="mt-1 text-xs text-sand/85">
              Verify your email first, then complete DIU student verification to run or join a shop.
            </p>
          </CardHeader>
        <CardBody className="space-y-4">
          {!result ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <Label htmlFor="displayName">Display Name</Label>
                <Input
                  id="displayName"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g. Ayesha Rahman"
                />
              </div>
              <div>
                <Label htmlFor="email">University or Personal Email</Label>
                <Input
                  id="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="student@diu.edu.bd"
                />
              </div>
              <div>
                <Label htmlFor="password">
                  Password (minimum 8 characters)
                </Label>
                <Input
                  id="password"
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="font-semibold text-ink">
                  Catalog Language Preference:
                </span>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="radio"
                    name="locale"
                    checked={locale === 'en'}
                    onChange={() => setLocale('en')}
                  />
                  English
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="radio"
                    name="locale"
                    checked={locale === 'bn'}
                    onChange={() => setLocale('bn')}
                  />
                  বাংলা (Bangla)
                </label>
              </div>
              {error && (
                <p className="text-xs font-medium text-red-700">{error}</p>
              )}
              <Button
                type="submit"
                variant="primary"
                className="w-full"
                disabled={loading}
              >
                {loading ? 'Creating Account...' : 'Register Account'}
              </Button>
            </form>
          ) : !confirmed ? (
            <form onSubmit={handleConfirmEmail} className="space-y-4">
              <BannerNotice tone="info" title="Step 2: Confirm Email Control">
                Account created. Enter your verification token below. Email verification confirms inbox ownership; DIU student eligibility is checked separately.
              </BannerNotice>
              <div>
                <Label htmlFor="confirmToken">Verification Token</Label>
                <Input
                  id="confirmToken"
                  required
                  value={confirmToken}
                  onChange={(e) => setConfirmToken(e.target.value)}
                />
              </div>
              {error && <p className="text-xs text-red-700">{error}</p>}
              <Button
                type="submit"
                variant="primary"
                className="w-full"
                disabled={loading}
              >
                {loading ? 'Confirming...' : 'Confirm Email'}
              </Button>
            </form>
          ) : (
            <div className="space-y-4">
              <BannerNotice tone="success" title="Email Verified">
                Your email is confirmed. Continue to your dashboard to submit or track your DIU student eligibility verification.
              </BannerNotice>
              <Button
                variant="primary"
                className="w-full"
                onClick={() => {
                  router.push('/dashboard/eligibility');
                  router.refresh();
                }}
              >
                Continue to Student Eligibility
              </Button>
            </div>
          )}

          <div className="flex items-start gap-2 rounded-[6px] border border-border bg-canvas p-3 text-xs text-ink-muted">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" />
            <span>
              Already have an account?{' '}
              <Link
                href="/auth/login"
                className="font-semibold text-brand-700 hover:underline"
              >
                Sign in here
              </Link>
            </span>
          </div>
        </CardBody>
      </Card>
      </div>
    </div>
  );
}
