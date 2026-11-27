import { cva, type VariantProps } from 'class-variance-authority';
import type * as React from 'react';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-wide transition-colors',
  {
    variants: {
      variant: {
        glass: 'border-white/15 bg-black/55 text-zinc-100 backdrop-blur-md',
        accent: 'border-indigo-400/35 bg-indigo-500/20 text-indigo-200',
        amber: 'border-amber-400/30 bg-amber-500/15 text-amber-200',
        emerald: 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200',
        muted: 'border-white/10 bg-white/5 text-zinc-300',
      },
    },
    defaultVariants: {
      variant: 'glass',
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
