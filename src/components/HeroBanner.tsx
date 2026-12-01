import { useQuery } from '@tanstack/react-query';
import useEmblaCarousel from 'embla-carousel-react';
import { ChevronLeft, ChevronRight, Play, Star } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { HeroBannerSkeleton } from '@/components/DetailSkeleton';
import { getReleaseTypeStyle, getWatchUrl } from '@/components/MovieCard';
import { Button } from '@/components/ui/button';
import {
  extractTmdbImagePath,
  fetchHeroSlideAssets,
  getHeroBackdropUrl,
  type HeroSlideAssets,
} from '@/lib/tmdb';
import { cn } from '@/lib/utils';
import type { MediaCardItem } from '@/types/media';

interface HeroBannerProps {
  recentItems: MediaCardItem[];
  trendingItems: MediaCardItem[];
  loading?: boolean;
}

function useHeroSlideAssets(
  item: MediaCardItem,
  enabled: boolean
): {
  assets: HeroSlideAssets;
  isResolving: boolean;
} {
  const hasTmdbId = Number.isInteger(item.tmdbId) && item.tmdbId > 0;
  const isSavedTmdbImage = extractTmdbImagePath(item.backdropUrl) !== null;

  const query = useQuery({
    queryKey: [
      'tmdb-hero-assets',
      item.mediaType,
      item.tmdbId,
      item.backdropUrl || '',
      item.originalLanguage || '',
    ],
    queryFn: () =>
      fetchHeroSlideAssets({
        mediaType: item.mediaType,
        tmdbId: item.tmdbId,
        savedBackdropUrl: item.backdropUrl,
        savedLogoUrl: item.logoUrl,
        originalLanguage: item.originalLanguage,
      }),
    enabled: enabled && hasTmdbId,
    staleTime: 24 * 60 * 60_000,
  });

  if (query.data) {
    return { assets: query.data, isResolving: false };
  }

  // While TMDB /images is resolving on a cold cache for an active slide, wait briefly before showing
  // the raw saved URL so texted backdrops or vertical posters never flash a duplicate title first.
  const deferRawTmdbBackdrop =
    enabled && hasTmdbId && (isSavedTmdbImage || !item.backdropUrl) && query.isPending;

  return {
    assets: {
      backdropUrl: deferRawTmdbBackdrop ? null : getHeroBackdropUrl(item.backdropUrl),
      logoUrl: item.logoUrl ?? null,
      suppressTitleOverlay: false,
    },
    isResolving: deferRawTmdbBackdrop,
  };
}

function HeroSlideCard({
  item,
  isPriority,
  shouldLoadAssets,
}: {
  item: MediaCardItem;
  isPriority: boolean;
  shouldLoadAssets: boolean;
}) {
  const [logoError, setLogoError] = useState(false);
  const { assets, isResolving } = useHeroSlideAssets(item, shouldLoadAssets);

  const watchUrl = getWatchUrl(item);
  const releaseType = item.releaseType || 'WEB-DL';
  const mediaLabel = item.mediaType === 'tv' ? 'Serial TV' : 'Film';

  const showLogo =
    !isResolving && !assets.suppressTitleOverlay && Boolean(assets.logoUrl) && !logoError;
  const showFallbackTitle = !isResolving && !assets.suppressTitleOverlay && !showLogo;

  return (
    <div className="relative aspect-[16/10] min-h-[250px] w-full shrink-0 sm:aspect-[16/9] md:aspect-auto md:h-[min(78vh,740px)] md:min-h-[540px]">
      {/* Landscape HD Textless Backdrop */}
      {assets.backdropUrl ? (
        <img
          src={assets.backdropUrl}
          alt={item.title}
          loading={isPriority ? 'eager' : 'lazy'}
          fetchPriority={isPriority ? 'high' : 'low'}
          decoding="async"
          className="absolute inset-0 size-full object-cover object-[50%_22%] transition-opacity duration-300 md:object-[60%_20%]"
        />
      ) : (
        <div
          className={cn(
            'absolute inset-0 bg-linear-to-br from-elevated via-card to-background',
            isResolving ? 'animate-pulse' : ''
          )}
        />
      )}

      {/* Natural Multi-Layer Vignette Scrims */}
      <div className="pointer-events-none absolute inset-0 bg-linear-to-t from-background via-background/55 via-40% to-transparent md:via-background/40 md:via-35%" />
      <div className="pointer-events-none absolute inset-0 bg-linear-to-r from-background/85 via-background/35 via-50% to-transparent md:from-background/90 md:via-background/40 md:via-45%" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-linear-to-b from-background/40 to-transparent md:h-32 md:from-background/70" />

      {/* Bottom-Left Aligned Hero Content */}
      <div className="relative z-20 flex h-full flex-col items-start justify-end px-4 pb-11 text-left sm:px-6 sm:pb-12 md:px-14 md:pb-20 lg:px-16">
        <div className="flex w-full max-w-xl flex-col items-start space-y-2 sm:space-y-3 md:max-w-2xl md:space-y-4">
          {/* Official TMDB PNG Title Logo (suppressed automatically if backdrop already has baked-in title) */}
          {assets.suppressTitleOverlay ? (
            <h1 className="sr-only">{item.title}</h1>
          ) : showLogo && assets.logoUrl ? (
            <img
              src={assets.logoUrl}
              alt={item.title}
              decoding="async"
              onError={() => setLogoError(true)}
              className="max-h-12 w-auto max-w-[74vw] object-contain object-left drop-shadow-[0_4px_20px_rgba(0,0,0,0.85)] sm:max-h-18 md:max-h-32 md:max-w-xl"
            />
          ) : showFallbackTitle ? (
            <h1 className="line-clamp-2 text-xl font-medium tracking-[-0.04em] text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.9)] sm:text-3xl md:text-6xl md:leading-[1.02] md:tracking-[-0.045em]">
              {item.title}
            </h1>
          ) : (
            <div className="h-9 w-48 skeleton-block rounded-lg sm:h-12 sm:w-64 md:h-16 md:w-96" />
          )}

          {/* Compact Single-line Metadata */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-zinc-200 sm:text-sm md:gap-x-2.5 md:text-[15px]">
            {typeof item.rating === 'number' && item.rating > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-[4px] bg-white/12 px-1.5 py-1 font-mono text-[10px] leading-none font-medium text-white backdrop-blur-sm sm:text-[11px]">
                <Star className="size-3 fill-amber-400 text-amber-400" />
                {item.rating.toFixed(1)}
              </span>
            ) : null}
            {item.releaseYear ? <span>{item.releaseYear}</span> : null}
            {item.releaseYear ? <span className="text-zinc-500">•</span> : null}
            <span className="text-zinc-200">{mediaLabel}</span>
            <span className="text-zinc-500">•</span>
            <span
              className={cn(
                'rounded-[4px] border px-1.5 py-1 font-mono text-[10px] leading-none font-medium tracking-wide sm:text-[11px]',
                getReleaseTypeStyle(releaseType)
              )}
            >
              {releaseType}
            </span>
          </div>

          {item.overview ? (
            <p className="hidden max-w-lg text-xs leading-relaxed text-zinc-300/90 md:line-clamp-3 md:max-w-xl md:text-base md:leading-relaxed">
              {item.overview}
            </p>
          ) : null}

          {/* Primary CTA: pill on mobile, squared uppercase button on desktop */}
          <div className="pt-0.5 md:pt-2">
            <Link
              to={watchUrl}
              className="inline-flex w-fit items-center gap-1.5 rounded-full bg-primary-strong px-4 py-2 text-xs font-medium text-white shadow-lg shadow-primary/30 transition-colors hover:bg-primary sm:px-5 sm:py-2.5 sm:text-sm md:gap-2.5 md:rounded-md md:px-8 md:py-3.5 md:text-sm md:tracking-[0.14em] md:uppercase"
            >
              <Play className="size-3.5 fill-current sm:size-4" />
              Tonton
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export function HeroBanner({ recentItems, trendingItems, loading = false }: HeroBannerProps) {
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

  if (loading || slides.length === 0) {
    return loading ? <HeroBannerSkeleton /> : null;
  }

  return (
    <section
      className="w-full px-4 pt-16 sm:px-6 md:px-0 md:pt-0"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="relative overflow-hidden rounded-2xl border border-line bg-card shadow-2xl md:rounded-none md:border-0 md:shadow-none">
        <div ref={emblaRef} className="overflow-hidden">
          <div className="flex">
            {slides.map((item, idx) => {
              const nextIdx = (selectedIndex + 1) % slides.length;
              const prevIdx = (selectedIndex - 1 + slides.length) % slides.length;
              const shouldLoadAssets =
                idx === 0 || idx === selectedIndex || idx === nextIdx || idx === prevIdx;
              return (
                <HeroSlideCard
                  key={`${item.id}-${idx}`}
                  item={item}
                  isPriority={idx === 0}
                  shouldLoadAssets={shouldLoadAssets}
                />
              );
            })}
          </div>
        </div>

        {/* Minimal Pagination Dots + Desktop Arrows */}
        {slides.length > 1 ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-2.5 z-30 flex items-center justify-between px-4 sm:bottom-4 sm:px-6 md:bottom-6 md:justify-center md:px-14 lg:px-16">
            <div className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-line bg-black/45 px-2.5 py-1.5 backdrop-blur-md md:border-0 md:bg-transparent md:px-0 md:backdrop-blur-none">
              {slides.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => emblaApi?.scrollTo(i)}
                  aria-label={`Slide ${i + 1}`}
                  className={cn(
                    'h-1.5 cursor-pointer rounded-full transition-all duration-200',
                    i === selectedIndex
                      ? 'w-7 bg-linear-to-r from-primary to-signal-cyan'
                      : 'w-1.5 bg-white/35 hover:bg-white/60'
                  )}
                />
              ))}
            </div>

            <div className="pointer-events-auto hidden items-center gap-2 sm:flex md:absolute md:right-10 md:bottom-0">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-9 rounded-full border-white/15 bg-black/55 text-white backdrop-blur-md hover:bg-black/80"
                onClick={() => emblaApi?.scrollPrev()}
                aria-label="Slide sebelumnya"
              >
                <ChevronLeft className="size-4" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-9 rounded-full border-white/15 bg-black/55 text-white backdrop-blur-md hover:bg-black/80"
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
