import { cva, type VariantProps } from 'class-variance-authority';
import type * as React from 'react';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-[4px] border px-1.5 py-1 font-mono text-[10px] leading-none font-medium tracking-wider uppercase transition-colors',
  {
    variants: {
      variant: {
        glass: 'border-line bg-black/75 text-zinc-100',
        accent: 'border-primary/40 bg-primary/15 text-indigo-200',
        amber: 'border-amber-400/35 bg-amber-500/20 text-amber-200',
        violet: 'border-violet-400/40 bg-violet-500/25 text-violet-200',
        sky: 'border-sky-400/35 bg-sky-500/20 text-sky-200',
        emerald: 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200',
        muted: 'border-line bg-elevated text-zinc-300',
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
