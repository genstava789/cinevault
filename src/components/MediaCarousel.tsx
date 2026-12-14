import { ChevronLeft, ChevronRight, Film } from 'lucide-react';
import type * as React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { MovieCardSkeleton } from '@/components/DetailSkeleton';
import { MovieCard } from '@/components/MovieCard';
import { SectionHeader } from '@/components/SectionHeader';
import { cn } from '@/lib/utils';
import type { MediaCardItem } from '@/types/media';

interface MediaCarouselProps {
  title: string;
  titleNode?: React.ReactNode;
  items: MediaCardItem[];
  viewAllTo?: string;
  headerExtra?: React.ReactNode;
  loading?: boolean;
  resetScrollKey?: string | number;
  emptyIcon?: React.ReactNode;
  emptyTitle?: string;
  emptyMessage?: string;
  emptyAction?: React.ReactNode;
}

export function MediaCarousel({
  title,
  titleNode,
  items,
  viewAllTo,
  headerExtra,
  loading,
  resetScrollKey,
  emptyIcon,
  emptyTitle,
  emptyMessage,
  emptyAction,
}: MediaCarouselProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const cappedItems = items.slice(0, 20);

  const updateScrollState = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScrollLeft = el.scrollWidth - el.clientWidth;
    setCanScrollLeft(el.scrollLeft > 8);
    setCanScrollRight(maxScrollLeft - el.scrollLeft > 8);
  }, []);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    if (resetScrollKey !== undefined) {
      el.scrollLeft = 0;
    }
    updateScrollState();
  }, [resetScrollKey, updateScrollState]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    updateScrollState();

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateScrollState) : null;
    ro?.observe(el);
    return () => {
      ro?.disconnect();
    };
  }, [cappedItems.length, loading, updateScrollState]);

  const scrollByAmount = (direction: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const distance = Math.max(320, el.clientWidth * 0.78);
    el.scrollBy({ left: direction * distance, behavior: 'smooth' });
  };

  return (
    <section>
      <SectionHeader
        title={title}
        titleNode={titleNode}
        actionHref={viewAllTo}
        rightSlot={headerExtra}
      />

      {loading ? (
        <div className="flex gap-3 overflow-hidden pb-1 md:gap-4">
          {Array.from({ length: 7 }).map((_, idx) => (
            <div key={idx} className="w-36 shrink-0 sm:w-42 md:w-48 lg:w-52 xl:w-56 2xl:w-60">
              <MovieCardSkeleton />
            </div>
          ))}
        </div>
      ) : cappedItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-line bg-card/85 px-6 py-10 text-center">
          <div className="grid size-10 place-items-center rounded-full border border-line bg-elevated text-indigo-300">
            {emptyIcon ?? <Film className="size-4.5" />}
          </div>
          <div className="space-y-1">
            {emptyTitle ? (
              <p className="text-sm font-medium text-foreground">{emptyTitle}</p>
            ) : null}
            <p className="max-w-md text-xs text-muted-foreground sm:text-sm">
              {emptyMessage || 'Belum ada konten untuk kategori ini.'}
            </p>
          </div>
          {emptyAction}
        </div>
      ) : (
        <div className="group/carousel relative">
          {/* Desktop Side Overlay Navigation Arrows */}
          <button
            type="button"
            onClick={() => scrollByAmount(-1)}
            aria-label={`Geser ${title} ke kiri`}
            disabled={!canScrollLeft}
            className={cn(
              'absolute top-[calc(50%-1.5rem)] -left-3 z-30 hidden size-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-xl border border-line-strong bg-elevated/95 text-foreground shadow-2xl shadow-black/80 backdrop-blur-md transition-all duration-150 hover:scale-105 hover:border-indigo-400/40 hover:bg-primary-strong hover:text-white focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:outline-none active:scale-95 md:flex lg:-left-5',
              canScrollLeft
                ? 'opacity-0 group-hover/carousel:opacity-100'
                : 'pointer-events-none opacity-0'
            )}
          >
            <ChevronLeft className="size-5" />
          </button>

          <button
            type="button"
            onClick={() => scrollByAmount(1)}
            aria-label={`Geser ${title} ke kanan`}
            disabled={!canScrollRight}
            className={cn(
              'absolute top-[calc(50%-1.5rem)] -right-3 z-30 hidden size-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-xl border border-line-strong bg-elevated/95 text-foreground shadow-2xl shadow-black/80 backdrop-blur-md transition-all duration-150 hover:scale-105 hover:border-indigo-400/40 hover:bg-primary-strong hover:text-white focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:outline-none active:scale-95 md:flex lg:-right-5',
              canScrollRight
                ? 'opacity-0 group-hover/carousel:opacity-100'
                : 'pointer-events-none opacity-0'
            )}
          >
            <ChevronRight className="size-5" />
          </button>

          <div
            ref={scrollerRef}
            onScroll={updateScrollState}
            className="scrollbar-none flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth pb-1 md:gap-4"
          >
            {cappedItems.map((item) => (
              <div
                key={item.id}
                className="w-36 shrink-0 snap-start contain-content sm:w-42 md:w-48 lg:w-52 xl:w-56 2xl:w-60"
              >
                <MovieCard item={item} />
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
