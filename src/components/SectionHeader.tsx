import { ChevronRight } from 'lucide-react';
import type * as React from 'react';
import { Link } from 'react-router';
import { cn } from '@/lib/utils';

interface SectionHeaderProps {
  title: string;
  titleExtra?: React.ReactNode;
  actionHref?: string;
  actionLabel?: string;
  rightSlot?: React.ReactNode;
  className?: string;
}

export function SectionHeader({
  title,
  titleExtra,
  actionHref,
  actionLabel = 'Lihat Semua',
  rightSlot,
  className,
}: SectionHeaderProps) {
  return (
    <div
      className={cn(
        'mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2.5 md:mb-5',
        className
      )}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-2.5">
        <h2 className="min-w-0 truncate text-xl font-medium tracking-[-0.04em] text-foreground md:text-2xl">
          {title}
        </h2>
        {titleExtra}
      </div>

      {rightSlot || actionHref ? (
        <div className="ml-auto flex shrink-0 items-center gap-2.5">
          {rightSlot}
          {actionHref ? (
            <Link
              to={actionHref}
              className="group inline-flex items-center gap-1.5 rounded-full border border-line bg-card/85 px-3.5 py-1.5 text-xs font-medium text-zinc-200 transition-all duration-200 hover:border-primary/50 hover:bg-primary/15 hover:text-white"
            >
              <span>{actionLabel}</span>
              <ChevronRight className="size-3.5 text-indigo-300 transition-transform duration-200 group-hover:translate-x-0.5" />
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
