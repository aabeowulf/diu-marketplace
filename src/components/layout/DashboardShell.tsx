'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Bell,
  GraduationCap,
  LayoutDashboard,
  MailCheck,
  PlusCircle,
  Store,
  User,
} from 'lucide-react';

const navItems = [
  { href: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { href: '/dashboard/profile', label: 'Profile & Emails', icon: User },
  { href: '/dashboard/eligibility', label: 'DIU Eligibility', icon: GraduationCap },
  { href: '/dashboard/shops/new', label: 'Create Shop', icon: PlusCircle },
  { href: '/dashboard/invitations', label: 'Team Invitations', icon: MailCheck },
  { href: '/dashboard/notifications', label: 'Notifications', icon: Bell },
];

export function DashboardShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <aside className="lg:col-span-3">
          <div className="overflow-hidden rounded-[16px] border border-sand bg-surface shadow-[0_2px_10px_-3px_rgba(26,18,14,0.06)]">
            <div className="flex items-center gap-2 border-b border-roast bg-espresso px-4 py-3 font-mono text-xs font-semibold uppercase tracking-wider text-[#F6F1EA]">
              <Store className="h-4 w-4 text-leather" />
              Student Workspace
            </div>
            <nav
              className="flex gap-1 overflow-x-auto p-2 lg:flex-col"
              aria-label="Dashboard navigation"
            >
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex shrink-0 items-center gap-2.5 rounded-[10px] px-3 py-2 text-sm font-medium transition-colors ${
                      active
                        ? 'bg-espresso text-[#F6F1EA]'
                        : 'text-ink-muted hover:bg-subtle hover:text-ink'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        active ? 'text-leather' : 'text-earthy'
                      }`}
                    />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>
        </aside>

        <div className="space-y-6 lg:col-span-9">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-sand bg-surface/85 px-5 py-4">
            <div>
              <h1 className="font-display text-2xl font-extrabold tracking-tight text-espresso sm:text-3xl">
                {title}
              </h1>
              {subtitle && (
                <p className="mt-1 text-sm text-graphite">{subtitle}</p>
              )}
            </div>
            <span className="rounded-[8px] border border-sand bg-subtle px-3 py-1 font-mono text-xs font-semibold tracking-wider text-earthy uppercase">
              Student Workspace
            </span>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}
