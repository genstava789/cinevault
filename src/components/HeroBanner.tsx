import useEmblaCarousel from 'embla-carousel-react';
import { ChevronLeft, ChevronRight, Clock, Flame, Info, Play, Sparkles, Star } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { getWatchUrl } from '@/components/MovieCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn, formatRelativeDate } from '@/lib/utils';
import type { HeroSourceTab, MediaCardItem } from '@/types/media';

interface HeroBannerProps {
  recentItems: MediaCardItem[];
  trendingItems: MediaCardItem[];
  topRatedItems: MediaCardItem[];
}

export function HeroBanner({ recentItems, trendingItems, topRatedItems }: HeroBannerProps) {
  const defaultTab: HeroSourceTab = recentItems.length > 0 ? 'recent' : 'trending';
  const [activeTab, setActiveTab] = useState<HeroSourceTab>(defaultTab);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const slidesByTab: Record<HeroSourceTab, MediaCardItem[]> = {
    recent: recentItems.length > 0 ? recentItems.slice(0, 6) : trendingItems.slice(0, 6),
    trending: trendingItems.slice(0, 6),
    top_rated: topRatedItems.slice(0, 6),
  };

  const slides = slidesByTab[activeTab];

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

  const handleTabChange = (val: string) => {
    setActiveTab(val as HeroSourceTab);
    setSelectedIndex(0);
    emblaApi?.scrollTo(0, true);
  };

  // Auto-play slider
  useEffect(() => {
    if (!emblaApi || paused || slides.length <= 1) return;
    const timer = window.setInterval(() => {
      emblaApi.scrollNext();
    }, 6500);
    return () => window.clearInterval(timer);
  }, [emblaApi, paused, slides.length]);

  const categoryLabel: Record<HeroSourceTab, string> = {
    recent: recentItems.length > 0 ? 'Baru Ditambahkan (CMS)' : 'Trending Fallback',
    trending: 'Sedang Tren Hari Ini',
    top_rated: 'Rating Tertinggi TMDB',
  };

  return (
    <section
      className="relative min-h-[76vh] w-full overflow-hidden sm:min-h-[84vh]"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      {/* Floating Glass Category Tab Switcher */}
      <div className="pointer-events-none absolute inset-x-0 top-24 z-30 mx-auto flex max-w-7xl justify-center px-4 sm:top-22 md:justify-start md:px-6">
        <Tabs value={activeTab} onValueChange={handleTabChange} className="pointer-events-auto">
          <TabsList aria-label="Sumber konten Hero">
            <TabsTrigger value="recent">
              <Clock className="size-3.5 text-indigo-300" />
              Recently Added
            </TabsTrigger>
            <TabsTrigger value="trending">
              <Flame className="size-3.5 text-rose-400" />
              Trending
            </TabsTrigger>
            <TabsTrigger value="top_rated">
              <Sparkles className="size-3.5 text-amber-300" />
              Top Rating
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* Embla Carousel Slides */}
      <div ref={emblaRef} className="h-full overflow-hidden">
        <div className="flex h-full">
          {slides.map((item, idx) => {
            const heroBg = item.backdropUrl || item.posterUrl;
            const watchUrl = getWatchUrl(item);

            return (
              <div
                key={`${activeTab}-${item.id}-${idx}`}
                className="relative min-h-[76vh] w-full shrink-0 sm:min-h-[84vh]"
              >
                {/* Backdrop */}
                {heroBg ? (
                  <img
                    src={heroBg}
                    alt={item.title}
                    className="absolute inset-0 size-full object-cover object-center"
                  />
                ) : (
                  <div className="absolute inset-0 bg-linear-to-br from-indigo-950 via-[#06070b] to-black" />
                )}

                {/* Cinematic Obsidian Gradient Overlays */}
                <div className="absolute inset-0 bg-linear-to-t from-[#06070b] via-[#06070b]/55 to-[#06070b]/40" />
                <div className="absolute inset-0 bg-linear-to-r from-[#06070b] via-[#06070b]/65 to-transparent" />

                {/* Hero Content */}
                <div className="relative z-20 mx-auto flex min-h-[76vh] max-w-7xl flex-col justify-end px-4 pt-36 pb-16 sm:min-h-[84vh] sm:px-6 sm:pb-20">
                  <div className="max-w-2xl space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="accent">{categoryLabel[activeTab]}</Badge>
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

      {/* Desktop Controls & Slide Indicators */}
      {slides.length > 1 ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-6 z-30 mx-auto flex max-w-7xl items-center justify-between px-4 sm:px-6">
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
