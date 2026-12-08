import { ChevronRight } from 'lucide-react';
import type * as React from 'react';
import { Link } from 'react-router';
import { cn } from '@/lib/utils';

interface SectionHeaderProps {
  title: string;
  titleNode?: React.ReactNode;
  actionHref?: string;
  actionLabel?: string;
  rightSlot?: React.ReactNode;
  className?: string;
}

export function SectionHeader({
  title,
  titleNode,
  actionHref,
  actionLabel = 'Lihat Semua',
  rightSlot,
  className,
}: SectionHeaderProps) {
  return (
    <div className={cn('mb-4 flex items-center justify-between gap-3 md:mb-5', className)}>
      {titleNode ? (
        <h2 className="flex min-w-0 items-center">{titleNode}</h2>
      ) : (
        <h2 className="min-w-0 truncate text-xl font-medium tracking-[-0.04em] text-foreground md:text-2xl">
          {title}
        </h2>
      )}

      {rightSlot || actionHref ? (
        <div className="flex shrink-0 items-center gap-2.5">
          {rightSlot}
          {actionHref ? (
            <Link
              to={actionHref}
              className="group inline-flex items-center gap-1 py-1 text-xs font-medium text-muted-foreground transition-colors duration-200 hover:text-foreground focus-visible:rounded focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:outline-none sm:text-[13px]"
            >
              <span>{actionLabel}</span>
              <ChevronRight className="size-3.5 text-muted-foreground transition-all duration-200 group-hover:translate-x-0.5 group-hover:text-foreground" />
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
