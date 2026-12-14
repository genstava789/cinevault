import { useQuery } from '@tanstack/react-query';
import useEmblaCarousel from 'embla-carousel-react';
import { ChevronLeft, ChevronRight, Play, Star } from 'lucide-react';
import { type KeyboardEvent, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { HeroBannerSkeleton } from '@/components/DetailSkeleton';
import { getReleaseTypeStyle, getWatchUrl } from '@/components/MovieCard';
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

const AUTOPLAY_DELAY_MS = 6500;
const MAX_CMS_FEATURED_SLIDES = 12;
const MAX_FALLBACK_SLIDES = 6;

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
  hasMultipleSlides,
}: {
  item: MediaCardItem;
  isPriority: boolean;
  shouldLoadAssets: boolean;
  hasMultipleSlides: boolean;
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
    <div className="relative aspect-[16/10] min-h-[224px] w-full shrink-0 sm:aspect-[16/9] sm:min-h-[300px] md:aspect-auto md:h-[min(78vh,740px)] md:min-h-[540px]">
      {/* Vivid Landscape HD Backdrop */}
      {assets.backdropUrl ? (
        <img
          src={assets.backdropUrl}
          alt={item.title}
          loading={isPriority ? 'eager' : 'lazy'}
          fetchPriority={isPriority ? 'high' : 'low'}
          decoding="async"
          className="absolute inset-0 size-full object-cover object-[50%_20%] transition-opacity duration-300 md:object-[58%_18%]"
        />
      ) : (
        <div
          className={cn(
            'absolute inset-0 bg-linear-to-br from-elevated via-card to-background',
            isResolving ? 'animate-pulse' : ''
          )}
        />
      )}

      {/* Balanced Scrims: keep artwork vivid while preserving localized bottom-left contrast */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[58%] bg-linear-to-t from-background via-background/35 via-32% to-transparent md:h-[52%] md:via-background/28 md:via-34%" />
      <div className="pointer-events-none absolute inset-y-0 left-0 w-[62%] bg-linear-to-r from-background/58 via-background/18 via-52% to-transparent md:w-[50%] md:from-background/62 md:via-background/20 md:via-48%" />
      <div className="pointer-events-none absolute inset-x-0 top-0 hidden h-24 bg-linear-to-b from-background/45 to-transparent md:block" />

      {/* Flush Bottom-Left Aligned Hero Content (clears bottom control bar cleanly) */}
      <div
        className={cn(
          'relative z-20 flex h-full flex-col items-start justify-end px-3.5 text-left sm:px-6 md:px-14 lg:px-16',
          hasMultipleSlides ? 'pb-12 sm:pb-15 md:pb-22' : 'pb-4 sm:pb-6 md:pb-14'
        )}
      >
        <div className="flex w-full max-w-md flex-col items-start space-y-1.5 sm:max-w-xl sm:space-y-2.5 md:max-w-2xl md:space-y-4">
          {/* Official TMDB PNG Title Logo (suppressed automatically if backdrop already has baked-in title) */}
          {assets.suppressTitleOverlay ? (
            <h1 className="sr-only">{item.title}</h1>
          ) : showLogo && assets.logoUrl ? (
            <img
              src={assets.logoUrl}
              alt={item.title}
              decoding="async"
              onError={() => setLogoError(true)}
              className="max-h-10 w-auto max-w-[68vw] object-contain object-left drop-shadow-[0_4px_20px_rgba(0,0,0,0.85)] sm:max-h-16 md:max-h-32 md:max-w-xl"
            />
          ) : showFallbackTitle ? (
            <h1 className="line-clamp-2 text-lg font-semibold tracking-[-0.03em] text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.85)] sm:text-3xl md:text-6xl md:leading-[1.03] md:tracking-[-0.035em]">
              {item.title}
            </h1>
          ) : (
            <div className="h-8 w-44 skeleton-block rounded-lg sm:h-12 sm:w-64 md:h-16 md:w-96" />
          )}

          {/* Compact Single-line Metadata */}
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] font-medium text-zinc-100 drop-shadow-[0_1px_8px_rgba(0,0,0,0.85)] sm:gap-x-2 sm:text-sm md:gap-x-2.5 md:text-[15px]">
            {typeof item.rating === 'number' && item.rating > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-md border border-amber-400/30 bg-[#291e12]/85 px-1.5 py-0.5 font-mono text-[10px] leading-none font-semibold text-amber-300 backdrop-blur-md sm:py-1 sm:text-[11px]">
                <Star className="size-2.5 fill-amber-400 text-amber-400 sm:size-3" />
                {item.rating.toFixed(1)}
              </span>
            ) : null}
            {item.releaseYear ? <span className="tabular-nums">{item.releaseYear}</span> : null}
            {item.releaseYear ? <span className="text-zinc-400">•</span> : null}
            <span className="text-zinc-100">{mediaLabel}</span>
            <span className="text-zinc-400">•</span>
            <span
              className={cn(
                'rounded-md border px-1.5 py-0.5 font-mono text-[10px] leading-none font-semibold tracking-wide backdrop-blur-sm sm:py-1 sm:text-[11px]',
                getReleaseTypeStyle(releaseType)
              )}
            >
              {releaseType}
            </span>
          </div>

          {item.overview ? (
            <p className="hidden max-w-lg text-xs leading-relaxed text-zinc-100/90 drop-shadow-[0_1px_8px_rgba(0,0,0,0.75)] md:line-clamp-3 md:max-w-xl md:text-base md:leading-relaxed">
              {item.overview}
            </p>
          ) : null}

          {/* Primary CTA: Cobalt Obsidian rounded button */}
          <div className="pt-0.5 md:pt-2">
            <Link
              to={watchUrl}
              className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-indigo-400/30 bg-primary-strong px-4 py-2 text-xs font-semibold text-white shadow-[0_6px_20px_rgba(38,99,235,0.42)] transition-all duration-150 hover:border-indigo-300/45 hover:bg-primary hover:shadow-[0_8px_26px_rgba(59,131,246,0.52)] focus-visible:ring-2 focus-visible:ring-primary/80 focus-visible:outline-none active:scale-[0.98] active:bg-primary-pressed sm:px-5 sm:py-2.5 sm:text-sm md:gap-2.5 md:rounded-xl md:px-7 md:py-3.5 md:text-sm"
            >
              <Play className="size-3 fill-current sm:size-4" />
              Tonton
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

function HeroBottomControls({
  slides,
  selectedIndex,
  onPrev,
  onNext,
  onSelect,
}: {
  slides: MediaCardItem[];
  selectedIndex: number;
  onPrev: () => void;
  onNext: () => void;
  onSelect: (index: number) => void;
}) {
  const arrowClass =
    'flex size-8 cursor-pointer items-center justify-center rounded-lg border border-line-strong bg-card/80 text-zinc-200 shadow-lg shadow-black/45 backdrop-blur-md transition-all duration-150 hover:scale-105 hover:border-primary/60 hover:bg-elevated hover:text-white active:scale-95 focus-visible:ring-2 focus-visible:ring-primary/80 focus-visible:outline-none sm:size-9 md:size-10';

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-2.5 z-30 flex items-center justify-between px-3.5 sm:bottom-4 sm:px-6 md:bottom-6 md:px-14 lg:px-16">
      {/* Bottom-Left Slide Navigation Chevrons (Mobile & Desktop) */}
      <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2">
        <button type="button" onClick={onPrev} aria-label="Slide sebelumnya" className={arrowClass}>
          <ChevronLeft className="size-4 sm:size-4.5 md:size-5" strokeWidth={2.25} />
        </button>
        <button type="button" onClick={onNext} aria-label="Slide berikutnya" className={arrowClass}>
          <ChevronRight className="size-4 sm:size-4.5 md:size-5" strokeWidth={2.25} />
        </button>
      </div>

      {/* Pagination Dots: bottom-right on mobile, bottom-center on desktop */}
      <div
        role="tablist"
        aria-label="Navigasi slide unggulan"
        className="pointer-events-auto inline-flex items-center rounded-full border border-white/10 bg-black/35 px-1.5 py-0.5 backdrop-blur-md sm:px-2 sm:py-1 md:absolute md:left-1/2 md:-translate-x-1/2"
      >
        {slides.map((slide, index) => {
          const isActive = index === selectedIndex;
          const compactDots = slides.length > 8;
          return (
            <button
              key={`${slide.id}-${index}`}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-label={`Slide ${index + 1} dari ${slides.length}: ${slide.title}`}
              onClick={() => onSelect(index)}
              className={cn(
                'group/dot inline-flex cursor-pointer items-center justify-center rounded-full py-1.5 focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:outline-none',
                compactDots ? 'px-0.5 sm:px-1' : 'px-1'
              )}
            >
              <span
                className={cn(
                  'block h-1.5 rounded-full transition-all duration-300 ease-out',
                  isActive
                    ? compactDots
                      ? 'w-5 bg-primary shadow-[0_0_10px_rgba(59,131,246,0.75)] sm:w-7'
                      : 'w-6 bg-primary shadow-[0_0_10px_rgba(59,131,246,0.75)] sm:w-7'
                    : 'w-1.5 bg-white/35 group-hover/dot:w-3 group-hover/dot:bg-indigo-300/85'
                )}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function HeroBanner({ recentItems, trendingItems, loading = false }: HeroBannerProps) {
  const hasCmsRecent = recentItems.length > 0;
  const slides = hasCmsRecent
    ? recentItems.slice(0, MAX_CMS_FEATURED_SLIDES)
    : trendingItems.slice(0, MAX_FALLBACK_SLIDES);
  const hasMultipleSlides = slides.length > 1;

  const [selectedIndex, setSelectedIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const [emblaRef, emblaApi] = useEmblaCarousel({ loop: true });

  const onSelect = useCallback(() => {
    if (!emblaApi) return;
    setSelectedIndex(emblaApi.selectedScrollSnap());
  }, [emblaApi]);

  useEffect(() => {
    if (!emblaApi) return;
    const onPointerDown = () => setPaused(true);
    const onSettle = () => setPaused(false);

    emblaApi.on('select', onSelect);
    emblaApi.on('reInit', onSelect);
    emblaApi.on('pointerDown', onPointerDown);
    emblaApi.on('settle', onSettle);
    return () => {
      emblaApi.off('select', onSelect);
      emblaApi.off('reInit', onSelect);
      emblaApi.off('pointerDown', onPointerDown);
      emblaApi.off('settle', onSettle);
    };
  }, [emblaApi, onSelect]);

  // Reset autoplay delay cleanly after every manual or automatic slide change
  useEffect(() => {
    if (!emblaApi || paused || !hasMultipleSlides) return;
    const timer = window.setTimeout(() => {
      emblaApi.scrollNext();
    }, AUTOPLAY_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [emblaApi, paused, hasMultipleSlides, selectedIndex]);

  const handlePrev = useCallback(() => {
    emblaApi?.scrollPrev();
  }, [emblaApi]);

  const handleNext = useCallback(() => {
    emblaApi?.scrollNext();
  }, [emblaApi]);

  const handleDotSelect = useCallback(
    (index: number) => {
      emblaApi?.scrollTo(index);
    },
    [emblaApi]
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (!hasMultipleSlides) return;
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        handlePrev();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        handleNext();
      }
    },
    [hasMultipleSlides, handlePrev, handleNext]
  );

  if (loading || slides.length === 0) {
    return loading ? <HeroBannerSkeleton /> : null;
  }

  return (
    <section
      aria-label="Tayangan Unggulan"
      aria-roledescription="carousel"
      className="w-full px-4 pt-16 sm:px-6 md:px-0 md:pt-0"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          setPaused(false);
        }
      }}
      onKeyDown={handleKeyDown}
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
                  hasMultipleSlides={hasMultipleSlides}
                />
              );
            })}
          </div>
        </div>

        {/* Bottom-Left Slide Buttons + Balanced Pagination Dots */}
        {hasMultipleSlides ? (
          <HeroBottomControls
            slides={slides}
            selectedIndex={selectedIndex}
            onPrev={handlePrev}
            onNext={handleNext}
            onSelect={handleDotSelect}
          />
        ) : null}
      </div>
    </section>
  );
}
