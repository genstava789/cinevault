import useEmblaCarousel from 'embla-carousel-react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { MovieCard } from '@/components/MovieCard';
import { SectionHeader } from '@/components/SectionHeader';
import { Button } from '@/components/ui/button';
import type { MediaCardItem } from '@/types/media';

interface MediaCarouselProps {
  title: string;
  items: MediaCardItem[];
  viewAllTo?: string;
  loading?: boolean;
}

export function MediaCarousel({ title, items, viewAllTo, loading }: MediaCarouselProps) {
  const [emblaRef, emblaApi] = useEmblaCarousel({
    align: 'start',
    dragFree: true,
    containScroll: 'trimSnaps',
  });

  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);

  const onSelect = useCallback(() => {
    if (!emblaApi) return;
    setCanPrev(emblaApi.canScrollPrev());
    setCanNext(emblaApi.canScrollNext());
  }, [emblaApi]);

  useEffect(() => {
    if (!emblaApi) return;
    emblaApi.on('init', onSelect);
    emblaApi.on('select', onSelect);
    emblaApi.on('reInit', onSelect);
    return () => {
      emblaApi.off('init', onSelect);
      emblaApi.off('select', onSelect);
      emblaApi.off('reInit', onSelect);
    };
  }, [emblaApi, onSelect, items]);

  const arrows = (
    <div className="hidden items-center gap-1.5 md:flex">
      <Button
        type="button"
        variant="glass"
        size="icon"
        className="size-8 rounded-full"
        disabled={!canPrev}
        onClick={() => emblaApi?.scrollPrev()}
        aria-label={`Geser ${title} ke kiri`}
      >
        <ChevronLeft className="size-4" />
      </Button>
      <Button
        type="button"
        variant="glass"
        size="icon"
        className="size-8 rounded-full"
        disabled={!canNext}
        onClick={() => emblaApi?.scrollNext()}
        aria-label={`Geser ${title} ke kanan`}
      >
        <ChevronRight className="size-4" />
      </Button>
    </div>
  );

  return (
    <section>
      <SectionHeader title={title} actionHref={viewAllTo} rightSlot={arrows} />

      {loading ? (
        <div className="flex gap-3.5 overflow-hidden sm:gap-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="aspect-[2/3] w-38 shrink-0 animate-pulse rounded-2xl bg-white/6 sm:w-44 md:w-48"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl p-6 text-center text-sm text-zinc-400 glass-panel">
          Belum ada konten untuk kategori ini.
        </div>
      ) : (
        <div ref={emblaRef} className="overflow-hidden">
          <div className="flex touch-pan-y gap-3.5 sm:gap-4">
            {items.map((item) => (
              <div key={item.id} className="w-38 shrink-0 sm:w-44 md:w-48">
                <MovieCard item={item} />
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
