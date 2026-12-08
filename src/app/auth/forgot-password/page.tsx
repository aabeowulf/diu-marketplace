'use client';

import Link from 'next/link';
import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { BannerNotice } from '@/components/ui/states';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [requested, setRequested] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function requestReset(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ devResetToken?: string }>(
        '/api/v1/auth/password-reset/request',
        { method: 'POST', body: { email } }
      );
      setRequested(true);
      if (res.data.devResetToken) setToken(res.data.devResetToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setLoading(false);
    }
  }

  async function confirmReset(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await apiRequest('/api/v1/auth/password-reset/confirm', {
        method: 'POST',
        body: { email, token, newPassword },
      });
      setCompleted(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Password update failed.'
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
              <KeyRound className="h-5 w-5 text-leather" />
              Password Recovery
            </h1>
            <p className="mt-1 text-xs text-sand/85">
              Resetting your password signs out existing sessions across devices.
            </p>
          </CardHeader>
        <CardBody className="space-y-4">
          {completed ? (
            <div className="space-y-4">
              <BannerNotice tone="success" title="Password Updated">
                All prior sessions have been revoked. You can now sign in with your new password.
              </BannerNotice>
              <Link href="/auth/login" className="block">
                <Button variant="primary" className="w-full">
                  Go to Sign In
                </Button>
              </Link>
            </div>
          ) : !requested ? (
            <form onSubmit={requestReset} className="space-y-4">
              <div>
                <Label htmlFor="reset-email">Account Email</Label>
                <Input
                  id="reset-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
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
                {loading ? 'Sending...' : 'Request Password Reset'}
              </Button>
            </form>
          ) : (
            <form onSubmit={confirmReset} className="space-y-4">
              <BannerNotice tone="info" title="Reset Token Issued">
                If an account exists for {email}, enter the reset token and your new password.
              </BannerNotice>
              <div>
                <Label htmlFor="reset-token">Reset Token</Label>
                <Input
                  id="reset-token"
                  required
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="new-password">New Password</Label>
                <Input
                  id="new-password"
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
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
                {loading ? 'Updating...' : 'Update Password'}
              </Button>
            </form>
          )}
        </CardBody>
      </Card>
      </div>
    </div>
  );
}
