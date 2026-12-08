'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Bell,
  Command,
  LayoutDashboard,
  LogOut,
  MapPin,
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
  const searchInputRef = useRef<HTMLInputElement>(null);
  const commandInputRef = useRef<HTMLInputElement>(null);
  const [session, setSession] = useState<SessionState | null>(null);
  const [query, setQuery] = useState('');
  const [commandQuery, setCommandQuery] = useState('');
  const [commandOpen, setCommandOpen] = useState(false);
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
          // non-blocking badge load
        }
      })
      .catch(() => {
        if (active) setSession(null);
      });
    return () => {
      active = false;
    };
  }, [pathname]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((open) => !open);
      } else if (e.key === 'Escape') {
        setCommandOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (commandOpen) {
      const id = setTimeout(() => commandInputRef.current?.focus(), 30);
      return () => clearTimeout(id);
    }
  }, [commandOpen]);

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = query.trim();
    router.push(q ? `/discover?q=${encodeURIComponent(q)}` : '/discover');
    setMobileOpen(false);
  }

  function handleCommandSubmit(e: React.FormEvent) {
    e.preventDefault();
    const q = commandQuery.trim();
    setCommandOpen(false);
    router.push(q ? `/discover?q=${encodeURIComponent(q)}` : '/discover');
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
    { href: '/discover', label: 'Discover' },
    { href: '/shops', label: 'Shops' },
    { href: '/categories', label: 'Categories' },
    { href: '/about', label: 'About' },
  ];

  return (
    <>
      {/* Floating Futuristic Translucent Glass Header */}
      <div className="sticky top-0 z-40 border-b border-sand/15 bg-espresso/90 backdrop-blur-xl">
        <header className="mx-auto flex h-[68px] max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-4 lg:gap-6">
            <Link href="/" className="group flex shrink-0 items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-[12px] border border-sand/45 bg-gradient-to-br from-leather to-earthy text-espresso shadow-[inset_0_1px_0_rgba(255,255,255,0.4)] transition-transform duration-150 group-hover:scale-[1.03] lg:h-10 lg:w-10">
                <Store className="h-5 w-5 stroke-[2.2]" />
              </span>
              <div className="leading-tight">
                <span className="font-display block text-sm font-extrabold tracking-tight text-[#FCF9F4] lg:text-base">
                  DIU Marketplace
                </span>
                <span className="hidden font-mono text-xs tracking-[0.1em] text-sand xl:block">
                  VOL.01 · ASHULIA
                </span>
              </div>
            </Link>

            <nav
              className="glass-espresso hidden shrink-0 items-center gap-1 rounded-full p-1 md:flex"
              aria-label="Primary"
            >
              {navLinks.map((item) => {
                const active = pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-semibold transition-all lg:px-3.5 ${
                      active
                        ? 'bg-sand text-espresso shadow-sm'
                        : 'text-sand hover:bg-white/10 hover:text-[#FCF9F4]'
                    }`}
                  >
                    {active && (
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 rounded-full bg-roast"
                      />
                    )}
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <form onSubmit={handleSearch} className="hidden max-w-xs flex-1 lg:flex xl:max-w-sm">
            <div className="glass-espresso relative flex w-full items-center rounded-full">
              <Search className="pointer-events-none ml-3.5 h-4 w-4 shrink-0 text-sand" />
              <input
                ref={searchInputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search catalog, shops..."
                aria-label="Search marketplace"
                className="h-9 w-full bg-transparent pl-2.5 pr-16 text-xs text-[#FCF9F4] placeholder:text-sand/75 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setCommandOpen(true)}
                aria-label="Open quick command search"
                className="mr-1.5 inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-sand/30 bg-roast/80 px-2.5 py-0.5 font-mono text-xs font-semibold text-sand transition-colors hover:border-sand hover:text-[#FCF9F4]"
              >
                <Command className="h-3 w-3" />K
              </button>
            </div>
          </form>

          <div className="hidden items-center gap-2 md:flex">
            {session?.authenticated ? (
              <>
                <Link
                  href="/dashboard/notifications"
                  className="glass-espresso relative rounded-full p-2 text-sand hover:text-[#FCF9F4]"
                  aria-label="Notifications"
                >
                  <Bell className="h-4 w-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-sand px-1 font-mono text-xs font-bold text-espresso">
                      {unreadCount}
                    </span>
                  )}
                </Link>
                <Link href="/dashboard">
                  <Button
                    size="sm"
                    className="rounded-full border border-sand/30 bg-roast/75 text-[#FCF9F4] hover:bg-roast"
                  >
                    <LayoutDashboard className="h-4 w-4" />
                    Dashboard
                  </Button>
                </Link>
                {session.adminRoles.length > 0 && (
                  <Link href="/admin">
                    <Button size="sm" variant="bronze" className="rounded-full">
                      <ShieldCheck className="h-4 w-4" />
                      Admin
                    </Button>
                  </Link>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleLogout}
                  aria-label="Log out"
                  className="rounded-full text-sand hover:bg-white/10 hover:text-[#FCF9F4]"
                >
                  <LogOut className="h-4 w-4" />
                </Button>
              </>
            ) : (
              <>
                <Link href="/auth/login">
                  <Button
                    size="sm"
                    className="rounded-full border border-sand/30 bg-transparent text-[#FCF9F4] hover:border-sand hover:bg-white/10"
                  >
                    Sign in
                  </Button>
                </Link>
                <Link href="/auth/register">
                  <Button size="sm" variant="bronze" className="rounded-full px-4">
                    Verify &amp; Join
                  </Button>
                </Link>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className="glass-espresso rounded-[10px] p-2 text-sand hover:text-[#FCF9F4] md:hidden"
            aria-label="Toggle navigation menu"
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </header>

        {/* Mobile Glass Search Strip (< md) */}
        <div className="border-t border-sand/15 bg-espresso/55 px-4 py-2 md:hidden">
          <form onSubmit={handleSearch} className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-sand/80" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search keyboards, textbooks, shops..."
              aria-label="Mobile catalog search"
              className="h-9 w-full rounded-full border border-sand/25 bg-roast/65 pl-9 pr-3 text-sm text-[#FCF9F4] placeholder:text-sand/70 focus:border-leather focus:outline-none"
            />
          </form>
        </div>

        {mobileOpen && (
          <div className="border-t border-sand/20 bg-espresso/95 px-4 py-4 backdrop-blur-xl md:hidden">
            <div className="flex flex-col gap-1">
              {navLinks.map((item) => {
                const active = pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className={`rounded-[10px] px-3 py-2.5 text-sm font-semibold ${
                      active
                        ? 'bg-sand text-espresso'
                        : 'text-sand hover:bg-roast/70 hover:text-[#FCF9F4]'
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
              <div className="mt-2 border-t border-sand/20 pt-3">
                {session?.authenticated ? (
                  <div className="flex flex-col gap-2">
                    <Link href="/dashboard" onClick={() => setMobileOpen(false)}>
                      <Button className="w-full" variant="secondary">
                        Seller &amp; Student Dashboard
                      </Button>
                    </Link>
                    {session.adminRoles.length > 0 && (
                      <Link href="/admin" onClick={() => setMobileOpen(false)}>
                        <Button className="w-full" variant="bronze">
                          Admin Console
                        </Button>
                      </Link>
                    )}
                    <Button
                      className="w-full text-sand hover:bg-white/10"
                      variant="ghost"
                      onClick={handleLogout}
                    >
                      Sign out
                    </Button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <Link
                      href="/auth/login"
                      className="flex-1"
                      onClick={() => setMobileOpen(false)}
                    >
                      <Button variant="secondary" className="w-full">
                        Sign in
                      </Button>
                    </Link>
                    <Link
                      href="/auth/register"
                      className="flex-1"
                      onClick={() => setMobileOpen(false)}
                    >
                      <Button variant="bronze" className="w-full">
                        Verify &amp; Join
                      </Button>
                    </Link>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Selective Frosted-Glass Futuristic Command Search Overlay (Ctrl+K) */}
      {commandOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Quick command catalog search"
          className="fixed inset-0 z-50 flex items-start justify-center bg-espresso/65 px-4 pt-24 backdrop-blur-md"
          onClick={() => setCommandOpen(false)}
        >
          <div
            className="glass-espresso w-full max-w-xl overflow-hidden rounded-[20px] text-[#FCF9F4]"
            onClick={(e) => e.stopPropagation()}
          >
            <form
              onSubmit={handleCommandSubmit}
              className="flex items-center gap-3 border-b border-sand/25 px-4 py-3.5"
            >
              <Search className="h-4 w-4 shrink-0 text-sand" />
              <input
                ref={commandInputRef}
                type="search"
                value={commandQuery}
                onChange={(e) => setCommandQuery(e.target.value)}
                placeholder="Type item, course book, shop, or Ashulia landmark..."
                className="flex-1 bg-transparent text-sm text-[#FCF9F4] placeholder:text-sand/70 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setCommandOpen(false)}
                className="rounded-[6px] border border-sand/30 px-2 py-0.5 font-mono text-xs text-sand hover:text-[#FCF9F4]"
              >
                ESC
              </button>
            </form>

            <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2">
              <div>
                <p className="font-mono text-xs font-semibold tracking-wider text-leather uppercase">
                  Index Jumps
                </p>
                <ul className="mt-2 space-y-1 text-sm">
                  {[
                    { href: '/discover?category=electronics-tech', label: '01 · Electronics & Tech' },
                    { href: '/discover?category=books-notes', label: '02 · Books & Notes' },
                    { href: '/shops', label: 'Verified Student Shops' },
                    { href: '/categories', label: 'All Categories & Tags' },
                  ].map((item) => (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={() => setCommandOpen(false)}
                        className="flex items-center justify-between rounded-[8px] px-2.5 py-2 text-sand transition-colors hover:bg-roast hover:text-[#FCF9F4]"
                      >
                        <span>{item.label}</span>
                        <ArrowRight className="h-3.5 w-3.5 text-leather" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <p className="font-mono text-xs font-semibold tracking-wider text-leather uppercase">
                  Ashulia Meetup Zones
                </p>
                <ul className="mt-2 space-y-1 text-sm">
                  {['Knowledge Tower', 'AB-4 Main Gate', 'Central Library Plaza', 'Food Court'].map(
                    (zone) => (
                      <li key={zone}>
                        <Link
                          href={`/discover?q=${encodeURIComponent(zone)}`}
                          onClick={() => setCommandOpen(false)}
                          className="flex items-center gap-2 rounded-[8px] px-2.5 py-2 text-sand transition-colors hover:bg-roast hover:text-[#FCF9F4]"
                        >
                          <MapPin className="h-3.5 w-3.5 text-leather" />
                          <span>{zone}</span>
                        </Link>
                      </li>
                    )
                  )}
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
