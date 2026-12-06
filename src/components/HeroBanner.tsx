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
    <div className="relative aspect-[16/10] min-h-[268px] w-full shrink-0 sm:aspect-[16/9] sm:min-h-[340px] md:aspect-auto md:h-[min(78vh,740px)] md:min-h-[540px]">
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
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[56%] bg-linear-to-t from-background via-background/35 via-30% to-transparent md:h-[50%] md:via-background/28 md:via-34%" />
      <div className="pointer-events-none absolute inset-y-0 left-0 w-[64%] bg-linear-to-r from-background/58 via-background/18 via-52% to-transparent md:w-[50%] md:from-background/62 md:via-background/20 md:via-48%" />
      <div className="pointer-events-none absolute inset-x-0 top-0 hidden h-24 bg-linear-to-b from-background/45 to-transparent md:block" />

      {/* Bottom-Left Aligned Hero Content with safe horizontal clearance for edge chevrons */}
      <div
        className={cn(
          'relative z-20 flex h-full flex-col items-start justify-end pb-11 text-left sm:pb-12 md:pb-20',
          hasMultipleSlides
            ? 'px-12 sm:px-14 md:px-20 lg:px-24'
            : 'px-4 sm:px-6 md:px-14 lg:px-16'
        )}
      >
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
              className="max-h-12 w-auto max-w-[66vw] object-contain object-left drop-shadow-[0_4px_20px_rgba(0,0,0,0.85)] sm:max-h-18 md:max-h-32 md:max-w-xl"
            />
          ) : showFallbackTitle ? (
            <h1 className="line-clamp-2 text-xl font-medium tracking-[-0.04em] text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.85)] sm:text-3xl md:text-6xl md:leading-[1.02] md:tracking-[-0.045em]">
              {item.title}
            </h1>
          ) : (
            <div className="h-9 w-48 skeleton-block rounded-lg sm:h-12 sm:w-64 md:h-16 md:w-96" />
          )}

          {/* Compact Single-line Metadata */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-zinc-100 drop-shadow-[0_1px_8px_rgba(0,0,0,0.8)] sm:text-sm md:gap-x-2.5 md:text-[15px]">
            {typeof item.rating === 'number' && item.rating > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-[4px] bg-black/45 px-1.5 py-1 font-mono text-[10px] leading-none font-medium text-white ring-1 ring-white/15 backdrop-blur-md sm:text-[11px]">
                <Star className="size-3 fill-amber-400 text-amber-400" />
                {item.rating.toFixed(1)}
              </span>
            ) : null}
            {item.releaseYear ? <span>{item.releaseYear}</span> : null}
            {item.releaseYear ? <span className="text-zinc-400">•</span> : null}
            <span className="text-zinc-100">{mediaLabel}</span>
            <span className="text-zinc-400">•</span>
            <span
              className={cn(
                'rounded-[4px] border px-1.5 py-1 font-mono text-[10px] leading-none font-medium tracking-wide backdrop-blur-sm sm:text-[11px]',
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

          {/* Primary CTA: pill on mobile, squared uppercase button on desktop */}
          <div className="pt-0.5 md:pt-2">
            <Link
              to={watchUrl}
              className="inline-flex w-fit items-center gap-1.5 rounded-full bg-primary-strong px-4 py-2 text-xs font-medium text-white shadow-lg shadow-primary/35 transition-all hover:bg-primary active:scale-[0.98] sm:px-5 sm:py-2.5 sm:text-sm md:gap-2.5 md:rounded-md md:px-8 md:py-3.5 md:text-sm md:tracking-[0.14em] md:uppercase"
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

function HeroNavigationArrows({
  onPrev,
  onNext,
}: {
  onPrev: () => void;
  onNext: () => void;
}) {
  const arrowClass =
    'absolute top-1/2 z-30 flex size-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-black/35 text-white/90 shadow-lg shadow-black/40 backdrop-blur-md transition-all duration-200 hover:scale-105 hover:border-white/40 hover:bg-black/65 hover:text-white active:scale-95 focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:outline-none sm:size-10 md:size-11 md:opacity-75 md:group-hover/hero:opacity-100';

  return (
    <>
      <button
        type="button"
        onClick={onPrev}
        aria-label="Slide sebelumnya"
        className={cn(arrowClass, 'left-2 sm:left-3 md:left-5')}
      >
        <ChevronLeft className="size-4.5 sm:size-5" strokeWidth={2.25} />
      </button>
      <button
        type="button"
        onClick={onNext}
        aria-label="Slide berikutnya"
        className={cn(arrowClass, 'right-2 sm:right-3 md:right-5')}
      >
        <ChevronRight className="size-4.5 sm:size-5" strokeWidth={2.25} />
      </button>
    </>
  );
}

function HeroPaginationDots({
  slides,
  selectedIndex,
  onSelect,
}: {
  slides: MediaCardItem[];
  selectedIndex: number;
  onSelect: (index: number) => void;
}) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-2.5 z-30 flex justify-center px-4 sm:bottom-4 md:bottom-6">
      <div
        role="tablist"
        aria-label="Navigasi slide unggulan"
        className="pointer-events-auto inline-flex items-center rounded-full border border-white/10 bg-black/35 px-2 py-1 backdrop-blur-md"
      >
        {slides.map((slide, index) => {
          const isActive = index === selectedIndex;
          return (
            <button
              key={`${slide.id}-${index}`}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-label={`Slide ${index + 1} dari ${slides.length}: ${slide.title}`}
              onClick={() => onSelect(index)}
              className="group/dot inline-flex cursor-pointer items-center justify-center rounded-full px-1 py-1.5 focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:outline-none"
            >
              <span
                className={cn(
                  'block h-1.5 rounded-full transition-all duration-300 ease-out',
                  isActive
                    ? 'w-6 bg-white shadow-[0_0_8px_rgba(255,255,255,0.45)]'
                    : 'w-1.5 bg-white/40 group-hover/dot:w-3 group-hover/dot:bg-white/85'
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
  const slides = (hasCmsRecent ? recentItems : trendingItems).slice(0, 6);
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
      <div className="group/hero relative overflow-hidden rounded-2xl border border-line bg-card shadow-2xl md:rounded-none md:border-0 md:shadow-none">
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

        {/* Movies Anywhere-style Edge Chevrons (Mobile & Desktop) + Centered Pagination Dots */}
        {hasMultipleSlides ? (
          <>
            <HeroNavigationArrows onPrev={handlePrev} onNext={handleNext} />
            <HeroPaginationDots
              slides={slides}
              selectedIndex={selectedIndex}
              onSelect={handleDotSelect}
            />
          </>
        ) : null}
      </div>
    </section>
  );
}
