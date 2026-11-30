import { ChevronLeft, ChevronRight } from 'lucide-react';
import type * as React from 'react';
import { useRef } from 'react';
import { MovieCardSkeleton } from '@/components/DetailSkeleton';
import { MovieCard } from '@/components/MovieCard';
import { SectionHeader } from '@/components/SectionHeader';
import { Button } from '@/components/ui/button';
import type { MediaCardItem } from '@/types/media';

interface MediaCarouselProps {
  title: string;
  items: MediaCardItem[];
  viewAllTo?: string;
  headerExtra?: React.ReactNode;
  loading?: boolean;
}

export function MediaCarousel({
  title,
  items,
  viewAllTo,
  headerExtra,
  loading,
}: MediaCarouselProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const cappedItems = items.slice(0, 20);

  const scrollByAmount = (direction: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const distance = Math.max(320, el.clientWidth * 0.75);
    el.scrollBy({ left: direction * distance, behavior: 'smooth' });
  };

  const rightSlot = (
    <div className="flex items-center gap-2">
      {headerExtra}
      <div className="hidden items-center gap-1.5 md:flex">
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-9 rounded-full border-line bg-transparent text-zinc-200 hover:border-white/25 hover:bg-white/8"
          onClick={() => scrollByAmount(-1)}
          aria-label={`Geser ${title} ke kiri`}
        >
          <ChevronLeft className="size-4" />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-9 rounded-full border-line bg-transparent text-zinc-200 hover:border-white/25 hover:bg-white/8"
          onClick={() => scrollByAmount(1)}
          aria-label={`Geser ${title} ke kanan`}
        >
          <ChevronRight className="size-4" />
        </Button>
      </div>
    </div>
  );

  return (
    <section>
      <SectionHeader title={title} actionHref={viewAllTo} rightSlot={rightSlot} />

      {loading ? (
        <div className="flex gap-3 overflow-hidden pb-1 md:gap-4">
          {Array.from({ length: 7 }).map((_, idx) => (
            <div
              key={idx}
              className="w-36 shrink-0 sm:w-42 md:w-48 lg:w-52 xl:w-56 2xl:w-60"
            >
              <MovieCardSkeleton />
            </div>
          ))}
        </div>
      ) : cappedItems.length === 0 ? (
        <div className="rounded-xl border border-line bg-card p-6 text-center text-sm text-muted-foreground">
          Belum ada konten untuk kategori ini.
        </div>
      ) : (
        <div
          ref={scrollerRef}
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
      )}
    </section>
  );
}
