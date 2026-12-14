import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { cn } from '@/lib/utils';

interface PaginationBarProps {
  page: number;
  totalPages: number;
  onPageChange: (nextPage: number) => void;
  ariaLabel?: string;
  className?: string;
}

function getVisiblePages(current: number, total: number, maxButtons = 5): number[] {
  if (total <= maxButtons) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const half = Math.floor(maxButtons / 2);
  let start = Math.max(1, current - half);
  const end = Math.min(total, start + maxButtons - 1);
  start = Math.max(1, end - maxButtons + 1);
  return Array.from({ length: end - start + 1 }, (_, i) => start + i);
}

export function PaginationBar({
  page,
  totalPages,
  onPageChange,
  ariaLabel = 'Navigasi halaman',
  className,
}: PaginationBarProps) {
  if (totalPages <= 1) return null;

  const safePage = Math.min(Math.max(1, page), totalPages);
  const pageNumbers = getVisiblePages(safePage, totalPages, 5);

  const go = (target: number) => {
    const clamped = Math.min(Math.max(1, target), totalPages);
    if (clamped === safePage) return;
    onPageChange(clamped);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <nav
      aria-label={ariaLabel}
      className={cn('mt-8 flex flex-nowrap items-center justify-center gap-1.5', className)}
    >
      <button
        type="button"
        disabled={safePage <= 1}
        onClick={() => go(1)}
        aria-label="Halaman pertama"
        className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-line bg-card text-zinc-300 transition-all duration-150 hover:border-line-strong hover:bg-elevated hover:text-white active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40"
      >
        <ChevronsLeft className="size-4" />
      </button>

      <button
        type="button"
        disabled={safePage <= 1}
        onClick={() => go(safePage - 1)}
        aria-label="Halaman sebelumnya"
        className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-line bg-card text-zinc-300 transition-all duration-150 hover:border-line-strong hover:bg-elevated hover:text-white active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40"
      >
        <ChevronLeft className="size-4" />
      </button>

      {pageNumbers.map((num) => (
        <button
          key={num}
          type="button"
          onClick={() => go(num)}
          aria-label={`Halaman ${num}`}
          aria-current={num === safePage ? 'page' : undefined}
          className={cn(
            'flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border font-mono text-xs font-semibold tabular-nums transition-all duration-150 active:scale-[0.97]',
            num === safePage
              ? 'border-indigo-400/35 bg-primary-strong text-white shadow-[0_4px_12px_rgba(38,99,235,0.34)]'
              : 'border-line bg-card text-zinc-300 hover:border-line-strong hover:bg-elevated hover:text-white'
          )}
        >
          {num}
        </button>
      ))}

      <button
        type="button"
        disabled={safePage >= totalPages}
        onClick={() => go(safePage + 1)}
        aria-label="Halaman berikutnya"
        className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-line bg-card text-zinc-300 transition-all duration-150 hover:border-line-strong hover:bg-elevated hover:text-white active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40"
      >
        <ChevronRight className="size-4" />
      </button>

      <button
        type="button"
        disabled={safePage >= totalPages}
        onClick={() => go(totalPages)}
        aria-label="Halaman terakhir"
        className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-line bg-card text-zinc-300 transition-all duration-150 hover:border-line-strong hover:bg-elevated hover:text-white active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40"
      >
        <ChevronsRight className="size-4" />
      </button>
    </nav>
  );
}
