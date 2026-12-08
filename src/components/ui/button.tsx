import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: Array<string | undefined | null | false>) {
  return twMerge(clsx(inputs));
}

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-[10px] text-sm font-semibold transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-leather focus-visible:ring-offset-2 active:translate-y-[1px] disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
  {
    variants: {
      variant: {
        primary:
          'bg-earthy text-[#FCF9F4] border border-roast shadow-[0_2px_8px_rgba(26,18,14,0.16)] hover:bg-roast',
        bronze:
          'bg-sand text-espresso border border-leather shadow-[0_2px_10px_rgba(26,18,14,0.22)] hover:bg-[#FCF9F4]',
        obsidian:
          'bg-espresso text-[#FCF9F4] border border-roast shadow-[0_2px_8px_rgba(26,18,14,0.18)] hover:bg-roast',
        secondary:
          'bg-surface text-espresso border border-sand shadow-[0_1px_3px_rgba(26,18,14,0.06)] hover:border-roast hover:bg-subtle',
        soft:
          'bg-subtle text-roast border border-sand hover:bg-sand/50',
        ghost:
          'text-graphite hover:bg-subtle hover:text-espresso',
        danger:
          'bg-red-700 text-white border border-red-900 shadow-[0_1px_2px_rgba(26,18,14,0.12)] hover:bg-red-800',
      },
      size: {
        sm: 'h-9 px-3.5 text-xs',
        md: 'h-10 px-4 text-sm',
        lg: 'h-12 px-6 text-sm',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => (
    <button
      ref={ref}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  )
);
Button.displayName = 'Button';
