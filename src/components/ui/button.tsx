import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg text-sm font-medium tracking-[-0.01em] whitespace-nowrap transition-all duration-150 focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:ring-offset-1 focus-visible:ring-offset-background focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default:
          'border border-indigo-400/25 bg-primary-strong text-white shadow-[0_4px_14px_rgba(38,99,235,0.34)] hover:border-indigo-300/40 hover:bg-primary hover:shadow-[0_6px_20px_rgba(59,131,246,0.42)] active:scale-[0.98] active:bg-primary-pressed',
        glass:
          'border border-line-strong bg-elevated/90 text-zinc-200 hover:border-zinc-600 hover:bg-surface-hover hover:text-white active:scale-[0.98]',
        outline:
          'border border-line bg-card text-zinc-200 hover:border-line-strong hover:bg-elevated hover:text-white active:scale-[0.98]',
        ghost: 'text-muted-foreground hover:bg-nav-hover hover:text-foreground active:scale-[0.98]',
        destructive:
          'border border-rose-500/30 bg-[#2a171c] text-rose-300 hover:border-rose-400/45 hover:bg-rose-500/22 hover:text-rose-200 active:scale-[0.98]',
      },
      size: {
        default: 'h-10 px-4 py-2',
        sm: 'h-8 px-3 text-xs',
        lg: 'h-11 px-6 text-sm font-semibold',
        icon: 'size-9',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />
    );
  }
);
Button.displayName = 'Button';
