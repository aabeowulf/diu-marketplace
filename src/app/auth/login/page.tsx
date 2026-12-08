'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { LogIn } from 'lucide-react';
import { apiRequest, type ApiClientError } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [needsMfa, setNeedsMfa] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await apiRequest('/api/v1/auth/login', {
        method: 'POST',
        body: {
          email,
          password,
          clientType: 'BROWSER',
          ...(useRecovery
            ? recoveryCode.trim()
              ? { recoveryCode: recoveryCode.trim() }
              : {}
            : totpCode.trim()
              ? { totpCode: totpCode.trim() }
              : {}),
        },
      });
      router.push('/dashboard');
      router.refresh();
    } catch (err) {
      const apiErr = err as ApiClientError;
      if (apiErr.code === 'MFA_REQUIRED') {
        setNeedsMfa(true);
      }
      setError(apiErr.message ?? 'Sign in failed.');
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
              <LogIn className="h-5 w-5 text-leather" />
              Sign in to DIU Marketplace
            </h1>
            <p className="mt-1 text-xs text-sand/85">
              Access your DIU verification, campus storefronts, and team workspace.
            </p>
          </CardHeader>
        <CardBody>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <Label htmlFor="login-email">Email</Label>
              <Input
                id="login-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="student@diu.edu.bd"
              />
            </div>
            <div>
              <Label htmlFor="login-password">Password</Label>
              <Input
                id="login-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            {needsMfa && (
              <div className="space-y-2 rounded-lg border border-sand bg-canvas p-3">
                {!useRecovery ? (
                  <div>
                    <Label htmlFor="login-totp">Admin MFA Code (6 digits)</Label>
                    <Input
                      id="login-totp"
                      required
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value)}
                      placeholder="Enter 6-digit MFA code"
                    />
                  </div>
                ) : (
                  <div>
                    <Label htmlFor="login-recovery">MFA Recovery Backup Code</Label>
                    <Input
                      id="login-recovery"
                      required
                      value={recoveryCode}
                      onChange={(e) => setRecoveryCode(e.target.value)}
                      placeholder="XXXX-XXXX"
                    />
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setUseRecovery((v) => !v)}
                  className="text-xs font-semibold text-earthy hover:underline"
                >
                  {useRecovery ? 'Use 6-digit authenticator code instead' : 'Use a recovery backup code instead'}
                </button>
              </div>
            )}
            {error && (
              <p className="text-xs font-medium text-red-700">{error}</p>
            )}
            <Button
              type="submit"
              variant="primary"
              className="w-full"
              disabled={loading}
            >
              {loading ? 'Signing in...' : 'Sign in'}
            </Button>
          </form>

          <div className="mt-4 flex items-center justify-between border-t border-border pt-4 text-xs text-ink-muted">
            <Link
              href="/auth/forgot-password"
              className="hover:text-brand-700 hover:underline"
            >
              Forgot password?
            </Link>
            <Link
              href="/auth/register"
              className="font-semibold text-brand-700 hover:underline"
            >
              Create account
            </Link>
          </div>
        </CardBody>
      </Card>
      </div>
    </div>
  );
}
