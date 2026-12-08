import * as React from 'react';
import { cn } from './button';

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      'flex h-11 w-full rounded-[10px] border border-sand bg-surface px-3.5 py-2 text-sm text-espresso shadow-[0_1px_2px_rgba(26,18,14,0.04)] placeholder:text-graphite/80 transition-all focus:border-roast focus:outline-none focus:ring-2 focus:ring-leather/30 disabled:cursor-not-allowed disabled:bg-subtle',
      className
    )}
    {...props}
  />
));
Input.displayName = 'Input';

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      'flex min-h-[104px] w-full rounded-[10px] border border-sand bg-surface px-3.5 py-2.5 text-sm text-espresso shadow-[0_1px_2px_rgba(26,18,14,0.04)] placeholder:text-graphite/80 transition-all focus:border-roast focus:outline-none focus:ring-2 focus:ring-leather/30 disabled:cursor-not-allowed disabled:bg-subtle',
      className
    )}
    {...props}
  />
));
Textarea.displayName = 'Textarea';

export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, children, ...props }, ref) => (
  <select
    ref={ref}
    className={cn(
      'flex h-11 w-full rounded-[10px] border border-sand bg-surface px-3.5 py-2 text-sm text-espresso shadow-[0_1px_2px_rgba(26,18,14,0.04)] transition-all focus:border-roast focus:outline-none focus:ring-2 focus:ring-leather/30 disabled:cursor-not-allowed disabled:bg-subtle',
      className
    )}
    {...props}
  >
    {children}
  </select>
));
Select.displayName = 'Select';

export function Label({
  className,
  ...props
}: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label
      className={cn('mb-1.5 block text-xs font-semibold text-espresso', className)}
      {...props}
    />
  );
}
