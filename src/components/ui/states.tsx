import * as React from 'react';
import { AlertCircle, Inbox, RefreshCw } from 'lucide-react';
import { Button } from './button';

export function LoadingSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3" role="status" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-20 w-full animate-pulse rounded-[14px] border border-sand bg-subtle"
        />
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div
      role="status"
      className="flex flex-col items-center justify-center rounded-[16px] border border-dashed border-sand bg-surface px-6 py-12 text-center"
    >
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-[10px] border border-sand bg-canvas text-earthy">
        <Inbox className="h-5 w-5" />
      </div>
      <h3 className="font-display text-base font-bold text-espresso">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-graphite">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start justify-between gap-3 rounded-[14px] border border-red-300 bg-red-50 p-4 sm:flex-row sm:items-center"
    >
      <div className="flex items-start gap-3">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-800" />
        <div>
          <p className="text-sm font-semibold text-red-950">Unable to load data</p>
          <p className="text-sm text-red-900">{message}</p>
        </div>
      </div>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </Button>
      )}
    </div>
  );
}

export function BannerNotice({
  tone = 'info',
  title,
  children,
}: {
  tone?: 'info' | 'warning' | 'success' | 'danger';
  title: string;
  children: React.ReactNode;
}) {
  const styles = {
    info: 'border-sand bg-subtle text-espresso',
    warning: 'border-amber-300 bg-amber-50 text-amber-950',
    success: 'border-emerald-300 bg-emerald-50 text-emerald-950',
    danger: 'border-red-300 bg-red-50 text-red-950',
  };
  return (
    <div className={`rounded-[14px] border px-4 py-3 text-sm ${styles[tone]}`}>
      <p className="font-semibold">{title}</p>
      <div className="mt-0.5 opacity-95">{children}</div>
    </div>
  );
}
