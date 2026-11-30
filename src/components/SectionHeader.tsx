import { ArrowUpRight } from 'lucide-react';
import type * as React from 'react';
import { Link } from 'react-router';
import { cn } from '@/lib/utils';

interface SectionHeaderProps {
  title: string;
  actionHref?: string;
  actionLabel?: string;
  rightSlot?: React.ReactNode;
  className?: string;
}

export function SectionHeader({
  title,
  actionHref,
  actionLabel = 'Lihat Semua',
  rightSlot,
  className,
}: SectionHeaderProps) {
  return (
    <div className={cn('mb-4 flex items-center justify-between gap-3 md:mb-5', className)}>
      <h2 className="min-w-0 truncate text-xl font-medium tracking-[-0.04em] text-foreground md:text-2xl">
        {title}
      </h2>

      <div className="flex shrink-0 items-center gap-2.5">
        {actionHref ? (
          <Link
            to={actionHref}
            className="inline-flex items-center gap-1 font-mono text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase transition-colors hover:text-primary sm:text-[11px]"
          >
            {actionLabel}
            <ArrowUpRight className="size-3" />
          </Link>
        ) : null}
        {rightSlot}
      </div>
    </div>
  );
}
