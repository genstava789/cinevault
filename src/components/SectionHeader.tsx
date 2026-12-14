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
        <h2 className="min-w-0 truncate text-xl font-semibold tracking-[-0.025em] text-foreground md:text-2xl">
          {title}
        </h2>
      )}

      {rightSlot || actionHref ? (
        <div className="flex shrink-0 items-center gap-2.5">
          {rightSlot}
          {actionHref ? (
            <Link
              to={actionHref}
              className="group inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-primary-light transition-all duration-150 hover:bg-primary/12 hover:text-indigo-200 focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:outline-none sm:text-[13px]"
            >
              <span>{actionLabel}</span>
              <ChevronRight className="size-3.5 text-primary-light transition-transform duration-150 group-hover:translate-x-0.5" />
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
