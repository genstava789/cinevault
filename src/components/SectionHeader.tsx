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
  actionLabel = 'Lihat Semua →',
  rightSlot,
  className,
}: SectionHeaderProps) {
  return (
    <div className={cn('mb-3.5 flex items-center justify-between gap-3', className)}>
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          aria-hidden="true"
          className="h-5 w-1 shrink-0 rounded-full bg-linear-to-b from-indigo-400 to-violet-600 shadow-sm shadow-indigo-500/40"
        />
        <h2 className="truncate bg-linear-to-r from-white via-white to-neutral-400 bg-clip-text text-lg font-bold tracking-tight text-transparent md:text-xl">
          {title}
        </h2>
      </div>

      <div className="flex shrink-0 items-center gap-2.5">
        {actionHref ? (
          <Link
            to={actionHref}
            className="text-xs font-medium text-indigo-300 transition-colors hover:text-indigo-200 sm:text-sm"
          >
            {actionLabel}
          </Link>
        ) : null}
        {rightSlot}
      </div>
    </div>
  );
}
