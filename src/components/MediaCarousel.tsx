import { ChevronLeft, ChevronRight } from 'lucide-react';
import type * as React from 'react';
import { useRef } from 'react';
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
          className="size-8 rounded-full border-white/12 bg-[#12131a] text-zinc-200 hover:bg-white/10"
          onClick={() => scrollByAmount(-1)}
          aria-label={`Geser ${title} ke kiri`}
        >
          <ChevronLeft className="size-4" />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-8 rounded-full border-white/12 bg-[#12131a] text-zinc-200 hover:bg-white/10"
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
        <div className="flex gap-3 overflow-hidden">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="aspect-[2/3] w-36 shrink-0 animate-pulse rounded-xl bg-white/6 sm:w-42 md:w-46"
            />
          ))}
        </div>
      ) : cappedItems.length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-[#12131a] p-6 text-center text-sm text-zinc-400">
          Belum ada konten untuk kategori ini.
        </div>
      ) : (
        <div
          ref={scrollerRef}
          className="scrollbar-none flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth pb-1"
        >
          {cappedItems.map((item) => (
            <div key={item.id} className="w-36 shrink-0 snap-start contain-content sm:w-42 md:w-46">
              <MovieCard item={item} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
