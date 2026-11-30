import { useQuery } from '@tanstack/react-query';
import useEmblaCarousel from 'embla-carousel-react';
import { ChevronLeft, ChevronRight, Play, Sparkles, Star } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { getWatchUrl } from '@/components/MovieCard';
import { Badge } from '@/components/ui/badge';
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
}

function useHeroSlideAssets(item: MediaCardItem): {
  assets: HeroSlideAssets;
  isResolving: boolean;
} {
  const hasTmdbId = Number.isInteger(item.tmdbId) && item.tmdbId > 0;
  const isSavedTmdbImage = extractTmdbImagePath(item.backdropUrl) !== null;

  const query = useQuery({
    queryKey: ['tmdb-hero-assets', item.mediaType, item.tmdbId, item.backdropUrl || ''],
    queryFn: () =>
      fetchHeroSlideAssets({
        mediaType: item.mediaType,
        tmdbId: item.tmdbId,
        savedBackdropUrl: item.backdropUrl,
        savedLogoUrl: item.logoUrl,
      }),
    enabled: hasTmdbId,
    staleTime: 24 * 60 * 60_000,
  });

  if (query.data) {
    return { assets: query.data, isResolving: false };
  }

  // While TMDB /images is resolving on a cold cache for a TMDB backdrop, wait briefly before showing
  // the raw saved URL so texted backdrops or vertical posters never flash a duplicate title first.
  const deferRawTmdbBackdrop = hasTmdbId && (isSavedTmdbImage || !item.backdropUrl) && query.isPending;

  return {
    assets: {
      backdropUrl: deferRawTmdbBackdrop ? null : getHeroBackdropUrl(item.backdropUrl),
      logoUrl: item.logoUrl ?? null,
      suppressTitleOverlay: false,
    },
    isResolving: deferRawTmdbBackdrop,
  };
}

function HeroSlideCard({ item }: { item: MediaCardItem }) {
  const [logoError, setLogoError] = useState(false);
  const { assets, isResolving } = useHeroSlideAssets(item);

  const watchUrl = getWatchUrl(item);
  const releaseType = item.releaseType || 'WEB-DL';
  const resolution = item.resolution || item.qualityLabel || null;
  const mediaLabel = item.mediaType === 'tv' ? 'Serial TV' : 'Film';

  const showLogo = !isResolving && !assets.suppressTitleOverlay && Boolean(assets.logoUrl) && !logoError;
  const showFallbackTitle = !isResolving && !assets.suppressTitleOverlay && !showLogo;

  return (
    <div className="relative aspect-[16/10] min-h-[250px] w-full shrink-0 sm:aspect-[16/9] md:aspect-auto md:h-[460px] lg:h-[520px]">
      {/* Landscape HD Textless Backdrop */}
      {assets.backdropUrl ? (
        <img
          src={assets.backdropUrl}
          alt={item.title}
          decoding="async"
          className="absolute inset-0 size-full object-cover object-[50%_22%] transition-opacity duration-300"
        />
      ) : (
        <div
          className={cn(
            'absolute inset-0 bg-linear-to-br from-indigo-950/60 via-[#0d1018] to-[#06070b]',
            isResolving ? 'animate-pulse' : ''
          )}
        />
      )}

      {/* Natural Multi-Layer Vignette Scrims */}
      <div className="pointer-events-none absolute inset-0 bg-linear-to-t from-[#06070b] via-[#06070b]/55 via-40% to-transparent" />
      <div className="pointer-events-none absolute inset-0 bg-linear-to-r from-[#06070b]/85 via-[#06070b]/35 via-50% to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-linear-to-b from-[#06070b]/40 to-transparent" />

      {/* Bottom-Left Aligned Hero Content */}
      <div className="relative z-20 flex h-full flex-col items-start justify-end px-4 pb-11 text-left sm:px-6 sm:pb-12 lg:px-8">
        <div className="flex w-full max-w-xl flex-col items-start space-y-2 sm:space-y-3">
          {item.isFeatured ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-indigo-400/25 bg-indigo-500/15 px-2.5 py-0.5 text-[10px] font-semibold tracking-wider text-indigo-200 uppercase backdrop-blur-md">
              <Sparkles className="size-2.5 text-indigo-300" />
              Featured
            </span>
          ) : null}

          {/* Official TMDB PNG Title Logo (suppressed automatically if backdrop already has baked-in title) */}
          {assets.suppressTitleOverlay ? (
            <h1 className="sr-only">{item.title}</h1>
          ) : showLogo && assets.logoUrl ? (
            <img
              src={assets.logoUrl}
              alt={item.title}
              decoding="async"
              onError={() => setLogoError(true)}
              className="max-h-12 w-auto max-w-[74vw] object-contain object-left drop-shadow-[0_4px_20px_rgba(0,0,0,0.85)] sm:max-h-18 md:max-h-22 md:max-w-md"
            />
          ) : showFallbackTitle ? (
            <h1 className="line-clamp-2 text-xl font-bold tracking-tight text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.9)] sm:text-3xl md:text-4xl">
              {item.title}
            </h1>
          ) : (
            <div className="h-10 w-44 animate-pulse rounded-lg bg-white/10 sm:h-14 sm:w-64" />
          )}

          {/* Compact Single-line Metadata */}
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
            <span className="text-zinc-200">{mediaLabel}</span>
            <span className="text-zinc-500">•</span>
            <Badge
              variant={releaseType.toUpperCase().includes('BLURAY') ? 'violet' : 'sky'}
              className="px-2 py-0.5 text-[10px]"
            >
              {releaseType}
            </Badge>
            {resolution && !releaseType.toUpperCase().includes(resolution.toUpperCase()) ? (
              <Badge variant="muted" className="hidden px-2 py-0.5 text-[10px] sm:inline-flex">
                {resolution}
              </Badge>
            ) : null}
          </div>

          {item.overview ? (
            <p className="hidden max-w-lg text-xs leading-relaxed text-zinc-300/90 md:line-clamp-2 md:text-sm">
              {item.overview}
            </p>
          ) : null}

          {/* Primary Pill CTA Button */}
          <div className="pt-0.5">
            <Link
              to={watchUrl}
              className="inline-flex w-fit items-center gap-1.5 rounded-full bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-indigo-950/50 transition-colors hover:bg-indigo-500 sm:px-5 sm:py-2.5 sm:text-sm"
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
      <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#0b0c10] shadow-2xl">
        <div ref={emblaRef} className="overflow-hidden">
          <div className="flex">
            {slides.map((item, idx) => (
              <HeroSlideCard key={`${item.id}-${idx}`} item={item} />
            ))}
          </div>
        </div>

        {/* Minimal Pagination Dots + Desktop Arrows */}
        {slides.length > 1 ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-2.5 z-30 flex items-center justify-between px-4 sm:bottom-4 sm:px-6 lg:px-8">
            <div className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-white/10 bg-black/45 px-2.5 py-1.5 backdrop-blur-md">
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
                className="size-8 rounded-full border-white/15 bg-black/55 text-white backdrop-blur-md hover:bg-black/80"
                onClick={() => emblaApi?.scrollPrev()}
                aria-label="Slide sebelumnya"
              >
                <ChevronLeft className="size-4" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-8 rounded-full border-white/15 bg-black/55 text-white backdrop-blur-md hover:bg-black/80"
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
