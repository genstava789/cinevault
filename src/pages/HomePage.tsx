import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { HomeSkeleton } from '@/components/DetailSkeleton';
import { HeroBanner } from '@/components/HeroBanner';
import { MediaCarousel } from '@/components/MediaCarousel';
import { fetchHomeFeed, postRecordToCard } from '@/lib/api';
import { DEFAULT_SITE_DESCRIPTION, SITE_NAME, usePageSeo } from '@/lib/seo';
import { fetchIndonesianMovies, fetchTrendingAllDay, mergeIndonesianMovies } from '@/lib/tmdb';
import { cn } from '@/lib/utils';

type TrendingFilter = 'all' | 'movie' | 'tv';

const FEATURED_HERO_LIMIT = 12;
const INDONESIAN_MOVIES_LIMIT = 20;

export function HomePage() {
  const [trendingFilter, setTrendingFilter] = useState<TrendingFilter>('all');

  const homeFeedQuery = useQuery({
    queryKey: ['home-feed'],
    queryFn: fetchHomeFeed,
    staleTime: 60_000,
  });

  const tmdbTrendingQuery = useQuery({
    queryKey: ['tmdb', 'trending-day'],
    queryFn: fetchTrendingAllDay,
    staleTime: 15 * 60_000,
  });

  const featuredCards = useMemo(
    () => (homeFeedQuery.data?.featured ?? []).map(postRecordToCard).slice(0, FEATURED_HERO_LIMIT),
    [homeFeedQuery.data?.featured]
  );

  const latestMovieCards = useMemo(
    () => (homeFeedQuery.data?.latestMovies ?? []).map(postRecordToCard).slice(0, 20),
    [homeFeedQuery.data?.latestMovies]
  );

  const latestSeriesCards = useMemo(
    () => (homeFeedQuery.data?.latestSeries ?? []).map(postRecordToCard).slice(0, 20),
    [homeFeedQuery.data?.latestSeries]
  );

  const cmsTrendingCards = useMemo(
    () => (homeFeedQuery.data?.trending ?? []).map(postRecordToCard).slice(0, 20),
    [homeFeedQuery.data?.trending]
  );

  const cmsIndonesianMovieCards = useMemo(
    () =>
      (homeFeedQuery.data?.indonesianMovies ?? [])
        .map(postRecordToCard)
        .filter(
          (item) =>
            item.mediaType === 'movie' && item.originalLanguage?.trim().toLowerCase() === 'id'
        )
        .slice(0, INDONESIAN_MOVIES_LIMIT),
    [homeFeedQuery.data?.indonesianMovies]
  );

  const needsIndonesianApiFallback =
    !homeFeedQuery.isLoading && cmsIndonesianMovieCards.length < INDONESIAN_MOVIES_LIMIT;

  const indonesianMoviesApiQuery = useQuery({
    queryKey: ['tmdb', 'indonesian-movies'],
    queryFn: () => fetchIndonesianMovies(INDONESIAN_MOVIES_LIMIT),
    enabled: needsIndonesianApiFallback,
    staleTime: 30 * 60_000,
  });

  const tmdbTrendingItems = useMemo(
    () => (tmdbTrendingQuery.data?.items ?? []).slice(0, 20),
    [tmdbTrendingQuery.data]
  );

  // Trending Hari Ini uses CMS items with is_trending=1, falling back to TMDB Trending if empty
  const trendingSourceItems = useMemo(() => {
    if (cmsTrendingCards.length > 0) return cmsTrendingCards;
    return tmdbTrendingItems;
  }, [cmsTrendingCards, tmdbTrendingItems]);

  const hasMixedTrendingTypes = useMemo(() => {
    let hasMovie = false;
    let hasTv = false;
    for (const item of trendingSourceItems) {
      if (item.mediaType === 'movie') hasMovie = true;
      if (item.mediaType === 'tv') hasTv = true;
      if (hasMovie && hasTv) return true;
    }
    return false;
  }, [trendingSourceItems]);

  const effectiveFilter: TrendingFilter = hasMixedTrendingTypes ? trendingFilter : 'all';

  const visibleTrendingItems = useMemo(() => {
    if (effectiveFilter === 'all') return trendingSourceItems;
    return trendingSourceItems.filter((item) => item.mediaType === effectiveFilter);
  }, [trendingSourceItems, effectiveFilter]);

  const indonesianMovieItems = useMemo(
    () =>
      mergeIndonesianMovies(
        cmsIndonesianMovieCards,
        indonesianMoviesApiQuery.data?.items ?? [],
        INDONESIAN_MOVIES_LIMIT
      ),
    [cmsIndonesianMovieCards, indonesianMoviesApiQuery.data]
  );

  // Render unified full-page HomeSkeleton on cold refresh (matching WatchDetailSkeleton behavior)
  const needsTmdbForHero = !homeFeedQuery.isLoading && featuredCards.length === 0;
  const isInitialLoading =
    homeFeedQuery.isLoading || (needsTmdbForHero && tmdbTrendingQuery.isLoading);

  const homeOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const heroPreviewImage = featuredCards[0]?.backdropUrl || featuredCards[0]?.posterUrl || null;
  usePageSeo({
    title: `${SITE_NAME} — Katalog & Streaming Film / Serial TV`,
    description: DEFAULT_SITE_DESCRIPTION,
    canonicalPath: '/',
    imageUrl: heroPreviewImage,
    structuredData: homeOrigin
      ? {
          '@context': 'https://schema.org',
          '@type': 'WebSite',
          name: SITE_NAME,
          url: `${homeOrigin}/`,
          description: DEFAULT_SITE_DESCRIPTION,
          potentialAction: {
            '@type': 'SearchAction',
            target: `${homeOrigin}/movies?q={search_term_string}`,
            'query-input': 'required name=search_term_string',
          },
        }
      : null,
  });

  if (isInitialLoading) {
    return <HomeSkeleton />;
  }

  const trendingFilterPills = hasMixedTrendingTypes ? (
    <div
      role="group"
      aria-label="Filter tipe Trending"
      className="inline-flex items-center gap-1 rounded-full border border-line bg-card p-0.5"
    >
      {(
        [
          { key: 'all', label: 'Semua' },
          { key: 'movie', label: 'Film' },
          { key: 'tv', label: 'Serial TV' },
        ] as const
      ).map((opt) => (
        <button
          key={opt.key}
          type="button"
          onClick={() => setTrendingFilter(opt.key)}
          className={cn(
            'cursor-pointer rounded-full px-3 py-1 text-[11px] font-medium transition-colors',
            effectiveFilter === opt.key
              ? 'bg-foreground text-background'
              : 'text-muted-foreground hover:text-foreground'
          )}
        >
          {opt.label}
        </button>
      ))}
    </div>
  ) : null;

  return (
    <main className="flex-1 pb-10 md:pb-16">
      {/* 1. Featured Hero Banner */}
      <HeroBanner
        recentItems={featuredCards}
        trendingItems={tmdbTrendingItems}
        loading={isInitialLoading}
      />

      <div className="mt-8 space-y-10 px-4 sm:px-6 md:mt-2 md:space-y-12 md:px-14 lg:px-16">
        {/* 2. Trending Hari Ini */}
        <MediaCarousel
          title="Trending Hari Ini"
          items={visibleTrendingItems}
          headerExtra={trendingFilterPills}
          loading={cmsTrendingCards.length === 0 && tmdbTrendingQuery.isLoading}
        />

        {/* 3. Film Terbaru */}
        <MediaCarousel
          title="Film Terbaru"
          items={latestMovieCards}
          viewAllTo="/movies?sort=newest"
          loading={homeFeedQuery.isLoading}
        />

        {/* 4. Series Terbaru (otomatis tampil bila ada postingan TV di CMS) */}
        {latestSeriesCards.length > 0 ? (
          <MediaCarousel
            title="Series Terbaru"
            items={latestSeriesCards}
            viewAllTo="/tv?sort=newest"
            loading={homeFeedQuery.isLoading}
          />
        ) : null}

        {/* 5. Film Indonesia (CMS /admin + fallback API TMDB hingga 20 item) */}
        <MediaCarousel
          title="Film Indonesia"
          items={indonesianMovieItems}
          viewAllTo="/movies?lang=id"
          loading={
            cmsIndonesianMovieCards.length === 0 &&
            (homeFeedQuery.isLoading || indonesianMoviesApiQuery.isLoading)
          }
        />
      </div>
    </main>
  );
}
