import useEmblaCarousel from 'embla-carousel-react';
import { ChevronLeft, ChevronRight, Play, Star } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { getWatchUrl } from '@/components/MovieCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { getResponsiveTmdbBackdrop } from '@/lib/tmdb';
import { cn } from '@/lib/utils';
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
      className="relative w-full overflow-hidden pt-14 md:pt-0"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div ref={emblaRef} className="overflow-hidden">
        <div className="flex">
          {slides.map((item, idx) => {
            const rawBg = item.backdropUrl || item.posterUrl;
            const { mobile, desktop } = getResponsiveTmdbBackdrop(rawBg);
            const watchUrl = getWatchUrl(item);
            const resolution = item.qualityLabel || '1080p';
            const genre = item.primaryGenre || (item.mediaType === 'tv' ? 'Serial TV' : 'Film');

            return (
              <div
                key={`${item.id}-${idx}`}
                className="relative h-[54vh] min-h-[370px] w-full shrink-0 sm:h-[66vh] sm:min-h-[460px] md:h-[76vh] md:min-h-[540px]"
              >
                {/* Responsive Landscape Backdrop (w780 mobile / w1280 desktop) */}
                {mobile ? (
                  <picture className="absolute inset-0 block size-full">
                    {desktop ? <source media="(min-width: 768px)" srcSet={desktop} /> : null}
                    <img
                      src={mobile}
                      alt={item.title}
                      decoding="async"
                      className="size-full object-cover object-center"
                    />
                  </picture>
                ) : (
                  <div className="absolute inset-0 bg-linear-to-br from-indigo-950 via-[#0d1018] to-[#06070b]" />
                )}

                {/* Smooth Bottom & Side Gradient Overlays */}
                <div className="absolute inset-0 bg-linear-to-t from-[#06070b] via-[#06070b]/55 to-black/20" />
                <div className="hidden md:absolute md:inset-0 md:block md:bg-linear-to-r md:from-[#06070b]/90 md:via-[#06070b]/45 md:to-transparent" />

                {/* Compact Netflix-style Hero Content */}
                <div className="relative z-20 mx-auto flex h-full max-w-7xl flex-col justify-end px-4 pb-10 sm:px-6 sm:pb-14">
                  <div className="max-w-xl space-y-3 text-center sm:text-left">
                    {/* 1. Title (1-2 lines max) */}
                    <h1 className="line-clamp-2 text-2xl font-bold tracking-tight text-white md:text-4xl">
                      {item.title}
                    </h1>

                    {/* 2. Single-line Compact Metadata */}
                    <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs font-medium text-zinc-200 sm:justify-start sm:text-sm">
                      {typeof item.rating === 'number' && item.rating > 0 ? (
                        <span className="inline-flex items-center gap-1 text-amber-300">
                          <Star className="size-3.5 fill-amber-400 text-amber-400" />
                          {item.rating.toFixed(1)}
                        </span>
                      ) : null}
                      {item.releaseYear ? (
                        <>
                          <span className="text-zinc-500">•</span>
                          <span>{item.releaseYear}</span>
                        </>
                      ) : null}
                      <span className="text-zinc-500">•</span>
                      <span className="text-zinc-300">{genre}</span>
                      <span className="text-zinc-500">•</span>
                      <Badge
                        variant={
                          resolution.includes('4K') || resolution.includes('2160')
                            ? 'violet'
                            : 'sky'
                        }
                        className="px-2 py-0.5 text-[10px]"
                      >
                        {resolution}
                      </Badge>
                    </div>

                    {/* 3. Single Primary CTA Button */}
                    <div className="pt-1">
                      <Button asChild size="lg" className="w-full rounded-xl px-8 sm:w-auto">
                        <Link to={watchUrl}>
                          <Play className="size-4 fill-current" />
                          Tonton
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

      {/* Minimal Pagination Dots + Desktop Arrows */}
      {slides.length > 1 ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 z-30 mx-auto flex max-w-7xl items-center justify-center px-4 sm:bottom-4 sm:justify-between sm:px-6">
          <div className="pointer-events-auto flex items-center gap-1.5">
            {slides.map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => emblaApi?.scrollTo(i)}
                aria-label={`Slide ${i + 1}`}
                className={cn(
                  'h-1.5 cursor-pointer rounded-full transition-all duration-200',
                  i === selectedIndex ? 'w-6 bg-indigo-400' : 'w-1.5 bg-white/35 hover:bg-white/60'
                )}
              />
            ))}
          </div>

          <div className="pointer-events-auto hidden items-center gap-2 sm:flex">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-8 rounded-full border-white/15 bg-black/65 text-white hover:bg-black/85"
              onClick={() => emblaApi?.scrollPrev()}
              aria-label="Slide sebelumnya"
            >
              <ChevronLeft className="size-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-8 rounded-full border-white/15 bg-black/65 text-white hover:bg-black/85"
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
