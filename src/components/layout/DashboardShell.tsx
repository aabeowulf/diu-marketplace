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
          <div className="rounded-xl border border-border bg-white p-3">
            <div className="mb-2 flex items-center gap-2 px-3 py-2 text-xs font-bold uppercase tracking-wider text-ink-faint">
              <Store className="h-4 w-4 text-brand-600" />
              Student Workspace
            </div>
            <nav className="space-y-1" aria-label="Dashboard navigation">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                      active
                        ? 'bg-brand-50 text-brand-700'
                        : 'text-ink-muted hover:bg-subtle hover:text-ink'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>
        </aside>

        <div className="space-y-6 lg:col-span-9">
          <div>
            <h1 className="text-2xl font-bold text-ink">{title}</h1>
            {subtitle && <p className="mt-1 text-sm text-ink-muted">{subtitle}</p>}
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}
