import * as React from 'react';
import { cn } from './button';

export function Card({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'rounded-[16px] border border-sand bg-surface shadow-[0_2px_10px_-3px_rgba(26,18,14,0.06),0_12px_28px_-16px_rgba(26,18,14,0.1)]',
        className
      )}
      {...props}
    />
  );
}

export function CardHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('border-b border-sand/75 px-5 py-4', className)}
      {...props}
    />
  );
}

export function CardBody({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('p-5', className)} {...props} />;
}

const badgeStyles = {
  neutral: 'bg-subtle text-graphite border-sand',
  brand: 'bg-[#EFE5D8] text-roast border-sand',
  obsidian: 'bg-espresso text-sand border-roast',
  success: 'bg-emerald-50 text-emerald-950 border-emerald-300',
  warning: 'bg-amber-50 text-amber-950 border-amber-300',
  danger: 'bg-red-50 text-red-950 border-red-300',
  info: 'bg-stone-100 text-espresso border-sand',
};

export function Badge({
  tone = 'neutral',
  className,
  children,
}: {
  tone?: keyof typeof badgeStyles;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-[6px] border px-2.5 py-0.5 text-xs font-semibold',
        badgeStyles[tone],
        className
      )}
    >
      {children}
    </span>
  );
}
