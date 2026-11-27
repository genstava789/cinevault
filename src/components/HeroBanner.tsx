import useEmblaCarousel from 'embla-carousel-react';
import { ChevronLeft, ChevronRight, Info, Play, Star } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { getWatchUrl } from '@/components/MovieCard';
import { PosterImage } from '@/components/PosterImage';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn, formatRelativeDate } from '@/lib/utils';
import type { MediaCardItem } from '@/types/media';

interface HeroBannerProps {
  recentItems: MediaCardItem[];
  trendingItems: MediaCardItem[];
}

export function HeroBanner({ recentItems, trendingItems }: HeroBannerProps) {
  const hasCmsRecent = recentItems.length > 0;
  const slides = (hasCmsRecent ? recentItems : trendingItems).slice(0, 6);

  const [selectedIndex, setSelectedIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const [emblaRef, emblaApi] = useEmblaCarousel({ loop: true });

  const onSelect = useCallback(() => {
    if (!emblaApi) return;
    setSelectedIndex(emblaApi.selectedScrollSnap());
  }, [emblaApi]);

  useEffect(() => {
    if (!emblaApi) return;
    emblaApi.on('select', onSelect);
    emblaApi.on('reInit', onSelect);
    return () => {
      emblaApi.off('select', onSelect);
      emblaApi.off('reInit', onSelect);
    };
  }, [emblaApi, onSelect]);

  // Auto-play slider
  useEffect(() => {
    if (!emblaApi || paused || slides.length <= 1) return;
    const timer = window.setInterval(() => {
      emblaApi.scrollNext();
    }, 6500);
    return () => window.clearInterval(timer);
  }, [emblaApi, paused, slides.length]);

  return (
    <section
      className="relative w-full overflow-hidden"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div ref={emblaRef} className="overflow-hidden">
        <div className="flex">
          {slides.map((item, idx) => {
            const heroBg = item.backdropUrl || item.posterUrl;
            const watchUrl = getWatchUrl(item);

            return (
              <div
                key={`${item.id}-${idx}`}
                className="relative min-h-[74vh] w-full shrink-0 sm:min-h-[84vh]"
              >
                {/* Full-bleed Backdrop from top edge */}
                <div className="absolute inset-0">
                  <PosterImage src={heroBg} alt={item.title} compact />
                </div>

                {/* Cinematic Obsidian Gradient Overlays */}
                <div className="absolute inset-0 bg-linear-to-t from-[#06070b] via-[#06070b]/45 to-black/25" />
                <div className="absolute inset-0 bg-linear-to-r from-[#06070b] via-[#06070b]/55 to-transparent" />

                {/* Hero Content */}
                <div className="relative z-20 mx-auto flex min-h-[74vh] max-w-7xl flex-col justify-end px-4 pt-24 pb-16 sm:min-h-[84vh] sm:px-6 sm:pb-20">
                  <div className="max-w-2xl space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="accent">
                        {hasCmsRecent ? 'Recently Added' : 'Trending Pilihan'}
                      </Badge>
                      <Badge variant="glass">
                        {item.mediaType === 'tv' ? 'Serial TV' : 'Film'}
                      </Badge>
                      {typeof item.rating === 'number' && item.rating > 0 ? (
                        <Badge variant="amber">
                          <Star className="size-3 fill-amber-400 text-amber-400" />
                          {item.rating.toFixed(1)}
                        </Badge>
                      ) : null}
                      {item.releaseYear ? <Badge variant="muted">{item.releaseYear}</Badge> : null}
                      {item.qualityLabel ? (
                        <Badge variant="emerald">{item.qualityLabel}</Badge>
                      ) : null}
                      {item.publishedAt ? (
                        <span className="text-xs text-zinc-400">
                          • {formatRelativeDate(item.publishedAt)}
                        </span>
                      ) : null}
                    </div>

                    <h1 className="text-3xl font-bold tracking-tight text-white drop-shadow-sm sm:text-5xl lg:text-6xl">
                      {item.title}
                    </h1>

                    {item.overview ? (
                      <p className="line-clamp-3 max-w-xl text-sm leading-relaxed text-zinc-300 sm:text-base">
                        {item.overview}
                      </p>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-3 pt-2">
                      <Button asChild size="lg" className="rounded-xl">
                        <Link to={watchUrl}>
                          <Play className="size-4 fill-current" />
                          Tonton Sekarang
                        </Link>
                      </Button>
                      <Button asChild variant="glass" size="lg" className="rounded-xl">
                        <Link to={watchUrl}>
                          <Info className="size-4" />
                          Detail
                        </Link>
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Slide Indicators & Desktop Arrows */}
      {slides.length > 1 ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-5 z-30 mx-auto flex max-w-7xl items-center justify-between px-4 sm:px-6">
          <div className="pointer-events-auto flex items-center gap-1.5">
            {slides.map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => emblaApi?.scrollTo(i)}
                aria-label={`Slide ${i + 1}`}
                className={cn(
                  'h-1.5 cursor-pointer rounded-full transition-all duration-300',
                  i === selectedIndex ? 'w-7 bg-indigo-400' : 'w-2 bg-white/30 hover:bg-white/60'
                )}
              />
            ))}
          </div>

          <div className="pointer-events-auto hidden items-center gap-2 sm:flex">
            <Button
              type="button"
              variant="glass"
              size="icon"
              className="size-9 rounded-full"
              onClick={() => emblaApi?.scrollPrev()}
              aria-label="Slide sebelumnya"
            >
              <ChevronLeft className="size-4" />
            </Button>
            <Button
              type="button"
              variant="glass"
              size="icon"
              className="size-9 rounded-full"
              onClick={() => emblaApi?.scrollNext()}
              aria-label="Slide berikutnya"
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
