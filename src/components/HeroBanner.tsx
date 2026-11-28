import { useQuery } from '@tanstack/react-query';
import useEmblaCarousel from 'embla-carousel-react';
import { ChevronLeft, ChevronRight, Play, Star } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { getWatchUrl } from '@/components/MovieCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { fetchMediaLogoUrl, fetchTmdbBackdropUrl, getHeroBackdropUrl } from '@/lib/tmdb';
import { cn } from '@/lib/utils';
import type { MediaCardItem } from '@/types/media';

interface HeroBannerProps {
  recentItems: MediaCardItem[];
  trendingItems: MediaCardItem[];
}

function HeroSlideBackdrop({ item }: { item: MediaCardItem }) {
  const directBackdrop = getHeroBackdropUrl(item.backdropUrl);

  const fallbackBackdropQuery = useQuery({
    queryKey: ['tmdb-backdrop', item.mediaType, item.tmdbId],
    queryFn: () => fetchTmdbBackdropUrl(item.mediaType, item.tmdbId),
    enabled: !directBackdrop && Number.isInteger(item.tmdbId) && item.tmdbId > 0,
    staleTime: 24 * 60 * 60_000,
  });

  const resolvedBackdrop = directBackdrop || getHeroBackdropUrl(fallbackBackdropQuery.data);

  if (resolvedBackdrop) {
    return (
      <img
        src={resolvedBackdrop}
        alt={item.title}
        decoding="async"
        className="absolute inset-0 size-full object-cover object-center"
      />
    );
  }

  return (
    <div className="absolute inset-0 bg-linear-to-br from-indigo-950 via-[#0d1018] to-[#0b0c10]" />
  );
}

function HeroSlideLogo({ item }: { item: MediaCardItem }) {
  const [logoError, setLogoError] = useState(false);

  const logoQuery = useQuery({
    queryKey: ['tmdb-logo', item.mediaType, item.tmdbId],
    queryFn: () => fetchMediaLogoUrl(item.mediaType, item.tmdbId),
    enabled: !item.logoUrl,
    staleTime: 24 * 60 * 60_000,
  });

  const resolvedLogo = item.logoUrl || logoQuery.data || null;

  if (resolvedLogo && !logoError) {
    return (
      <img
        src={resolvedLogo}
        alt={item.title}
        decoding="async"
        onError={() => setLogoError(true)}
        className="max-h-14 w-auto max-w-[78vw] object-contain object-left drop-shadow-md sm:max-h-20 sm:max-w-md"
      />
    );
  }

  return (
    <h1 className="line-clamp-2 text-2xl font-bold tracking-tight text-white md:text-4xl">
      {item.title}
    </h1>
  );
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
      className="mx-auto w-full max-w-7xl px-4 pt-16 sm:px-6 md:pt-18 lg:px-8"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#0b0c10]">
        <div ref={emblaRef} className="overflow-hidden">
          <div className="flex">
            {slides.map((item, idx) => {
              const watchUrl = getWatchUrl(item);
              const releaseType = item.releaseType || 'WEB-DL';
              const mediaLabel = item.mediaType === 'tv' ? 'Serial TV' : 'Film';

              return (
                <div
                  key={`${item.id}-${idx}`}
                  className="relative aspect-[16/9] w-full shrink-0 md:aspect-auto md:h-[460px] lg:h-[520px]"
                >
                  {/* Landscape-only HD Backdrop (never falls back to vertical poster) */}
                  <HeroSlideBackdrop item={item} />

                  {/* Bottom-half dark gradient only so top & center artwork remain crystal clear */}
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-linear-to-t from-[#0b0c10] via-[#0b0c10]/70 to-transparent" />

                  {/* Bottom-Left Aligned Hero Content */}
                  <div className="relative z-20 flex h-full flex-col items-start justify-end px-4 pb-8 text-left sm:px-6 sm:pb-12 lg:px-8">
                  <div className="flex w-full max-w-xl flex-col items-start space-y-2.5 sm:space-y-3">
                    {/* 1. Official TMDB PNG Title Logo (or fallback text title) */}
                    <HeroSlideLogo item={item} />

                    {/* 2. Single-line Compact Metadata */}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-zinc-200 sm:text-sm">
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
                      <span className="text-zinc-300">{mediaLabel}</span>
                      <span className="text-zinc-500">•</span>
                      <Badge
                        variant={releaseType.toUpperCase().includes('BLURAY') ? 'violet' : 'sky'}
                        className="px-2 py-0.5 text-[10px]"
                      >
                        {releaseType}
                      </Badge>
                    </div>

                    {/* 3. Compact Pill CTA Button */}
                    <div className="pt-0.5">
                      <Link
                        to={watchUrl}
                        className="inline-flex w-fit items-center gap-1.5 rounded-full bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-lg transition-colors hover:bg-indigo-500 sm:text-sm"
                      >
                        <Play className="size-3.5 fill-current sm:size-4" />
                        Tonton
                      </Link>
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
        <div className="pointer-events-none absolute inset-x-0 bottom-2.5 z-30 flex items-center justify-between px-4 sm:bottom-4 sm:px-6 lg:px-8">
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
      </div>
    </section>
  );
}
