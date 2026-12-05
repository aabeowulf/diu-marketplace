'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  Bell,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  ShieldCheck,
  Store,
  X,
} from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import { Button } from '../ui/button';

interface SessionState {
  authenticated: boolean;
  account: { id: string; displayName: string };
  eligibilityStatus: string;
  isEligible: boolean;
  adminRoles: string[];
}

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const [session, setSession] = useState<SessionState | null>(null);
  const [query, setQuery] = useState('');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    let active = true;
    const hasCsrfCookie =
      typeof document !== 'undefined' && document.cookie.includes('diu_csrf=');
    if (!hasCsrfCookie) {
      void Promise.resolve().then(() => {
        if (active) {
          setSession(null);
          setUnreadCount(0);
        }
      });
      return () => {
        active = false;
      };
    }
    apiRequest<SessionState>('/api/v1/auth/session')
      .then(async (res) => {
        if (!active) return;
        setSession(res.data);
        try {
          const notif = await apiRequest<Array<{ id: string }>>(
            '/api/v1/me/notifications?unreadOnly=true&limit=20'
          );
          if (active) setUnreadCount(notif.data.length);
        } catch {
          // ignore
        }
      })
      .catch(() => {
        if (active) setSession(null);
      });
    return () => {
      active = false;
    };
  }, [pathname]);

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = query.trim();
    router.push(q ? `/discover?q=${encodeURIComponent(q)}` : '/discover');
    setMobileOpen(false);
  }

  async function handleLogout() {
    try {
      await apiRequest('/api/v1/auth/logout', { method: 'POST' });
    } finally {
      setSession(null);
      setUnreadCount(0);
      router.push('/');
      router.refresh();
    }
  }

  const navLinks = [
    { href: '/', label: 'Home' },
    { href: '/discover', label: 'Discover' },
    { href: '/categories', label: 'Categories' },
    { href: '/shops', label: 'Shops' },
    { href: '/about', label: 'About' },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-white/95 backdrop-blur-xs">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-6">
          <Link href="/" className="flex items-center gap-2.5 text-ink">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-600 text-white">
              <Store className="h-5 w-5" />
            </span>
            <span className="text-base font-bold tracking-tight">
              DIU <span className="text-brand-600">Marketplace</span>
            </span>
          </Link>

          <nav className="hidden items-center gap-1 md:flex" aria-label="Primary">
            {navLinks.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                    active
                      ? 'bg-brand-50 text-brand-700'
                      : 'text-ink-muted hover:bg-subtle hover:text-ink'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <form onSubmit={handleSearch} className="hidden max-w-sm flex-1 lg:flex">
          <div className="relative w-full">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-faint" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search products, books, campus shops..."
              aria-label="Search marketplace"
              className="h-9 w-full rounded-lg border border-border bg-canvas pl-9 pr-3 text-sm text-ink placeholder:text-ink-faint focus:border-brand-600 focus:bg-white focus:outline-none"
            />
          </div>
        </form>

        <div className="hidden items-center gap-2 md:flex">
          {session?.authenticated ? (
            <>
              <Link
                href="/dashboard/notifications"
                className="relative rounded-lg p-2 text-ink-muted hover:bg-subtle hover:text-ink"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-600 px-1 text-[10px] font-bold text-white">
                    {unreadCount}
                  </span>
                )}
              </Link>
              <Link href="/dashboard">
                <Button variant="secondary" size="sm">
                  <LayoutDashboard className="h-4 w-4" />
                  Dashboard
                </Button>
              </Link>
              {session.adminRoles.length > 0 && (
                <Link href="/admin">
                  <Button variant="soft" size="sm">
                    <ShieldCheck className="h-4 w-4" />
                    Admin
                  </Button>
                </Link>
              )}
              <Button variant="ghost" size="sm" onClick={handleLogout} aria-label="Log out">
                <LogOut className="h-4 w-4" />
              </Button>
            </>
          ) : (
            <>
              <Link href="/auth/login">
                <Button variant="secondary" size="sm">
                  Sign in
                </Button>
              </Link>
              <Link href="/auth/register">
                <Button size="sm">Verify & Join</Button>
              </Link>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => setMobileOpen((v) => !v)}
          className="rounded-lg p-2 text-ink-muted hover:bg-subtle md:hidden"
          aria-label="Toggle navigation menu"
          aria-expanded={mobileOpen}
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="border-t border-border bg-white px-4 py-4 md:hidden">
          <form onSubmit={handleSearch} className="mb-3">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search products or shops..."
              className="h-10 w-full rounded-lg border border-border bg-canvas px-3 text-sm"
            />
          </form>
          <div className="flex flex-col gap-1">
            {navLinks.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className="rounded-lg px-3 py-2 text-sm font-medium text-ink hover:bg-subtle"
              >
                {item.label}
              </Link>
            ))}
            <div className="mt-2 border-t border-border pt-2">
              {session?.authenticated ? (
                <div className="flex flex-col gap-2">
                  <Link href="/dashboard" onClick={() => setMobileOpen(false)}>
                    <Button className="w-full" variant="secondary">
                      Seller & Student Dashboard
                    </Button>
                  </Link>
                  {session.adminRoles.length > 0 && (
                    <Link href="/admin" onClick={() => setMobileOpen(false)}>
                      <Button className="w-full" variant="soft">
                        Admin Console
                      </Button>
                    </Link>
                  )}
                  <Button className="w-full" variant="ghost" onClick={handleLogout}>
                    Sign out
                  </Button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <Link href="/auth/login" className="flex-1" onClick={() => setMobileOpen(false)}>
                    <Button variant="secondary" className="w-full">
                      Sign in
                    </Button>
                  </Link>
                  <Link href="/auth/register" className="flex-1" onClick={() => setMobileOpen(false)}>
                    <Button className="w-full">Register</Button>
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
