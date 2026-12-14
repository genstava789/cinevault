import { cva, type VariantProps } from 'class-variance-authority';
import type * as React from 'react';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono text-[10px] leading-none font-semibold tracking-wider uppercase transition-colors',
  {
    variants: {
      variant: {
        glass: 'border-line-strong bg-background/85 text-zinc-100',
        accent: 'border-primary/40 bg-[#162442] text-indigo-200',
        amber: 'border-amber-400/35 bg-[#291e12] text-amber-300',
        violet: 'border-signal-indigo/40 bg-[#222341] text-indigo-200',
        sky: 'border-signal-cyan/35 bg-[#0f2630] text-cyan-300',
        emerald: 'border-emerald-500/30 bg-[#162320] text-emerald-400',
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
