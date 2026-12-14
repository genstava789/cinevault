import { useQuery } from '@tanstack/react-query';
import { Tv } from 'lucide-react';
import { useMemo, useState } from 'react';
import { HomeSkeleton } from '@/components/DetailSkeleton';
import { HeroBanner } from '@/components/HeroBanner';
import { MediaCarousel } from '@/components/MediaCarousel';
import { SeriesCategoryDropdown } from '@/components/SeriesCategoryDropdown';
import { fetchHomeFeed, fetchPublicPosts, postRecordToCard } from '@/lib/api';
import { DEFAULT_SITE_DESCRIPTION, SITE_NAME, usePageSeo } from '@/lib/seo';
import { getSeriesCategoryConfig, type SeriesCategoryKey } from '@/lib/seriesCategories';
import {
  fetchIndonesianMovies,
  fetchSeriesByCategory,
  fetchTrendingAllDay,
  fetchTvGenreIdsMap,
  filterJapaneseCmsSeries,
  mergeIndonesianMovies,
  mergeSeriesItems,
} from '@/lib/tmdb';
import { cn } from '@/lib/utils';

type TrendingFilter = 'all' | 'movie' | 'tv';

const FEATURED_HERO_LIMIT = 12;
const INDONESIAN_MOVIES_LIMIT = 20;
const LATEST_SERIES_LIMIT = 20;

export function HomePage() {
  const [trendingFilter, setTrendingFilter] = useState<TrendingFilter>('all');
  const [seriesCategory, setSeriesCategory] = useState<SeriesCategoryKey>('all');
  const activeSeriesCategory = getSeriesCategoryConfig(seriesCategory);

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
    () =>
      (homeFeedQuery.data?.latestSeries ?? [])
        .map(postRecordToCard)
        .filter((item) => item.mediaType === 'tv')
        .slice(0, LATEST_SERIES_LIMIT),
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

  const seriesCategoryCmsQuery = useQuery({
    queryKey: ['home-series-cms', activeSeriesCategory.originalLanguage],
    queryFn: () =>
      fetchPublicPosts({
        page: 1,
        limit: LATEST_SERIES_LIMIT,
        mediaType: 'tv',
        lang: activeSeriesCategory.originalLanguage ?? undefined,
      }),
    enabled: !homeFeedQuery.isLoading && activeSeriesCategory.originalLanguage !== null,
    staleTime: 60_000,
  });

  const rawCategoryCmsSeriesCards = useMemo(() => {
    if (seriesCategory === 'all') return latestSeriesCards;
    const lang = activeSeriesCategory.originalLanguage;
    return (seriesCategoryCmsQuery.data?.items ?? [])
      .map(postRecordToCard)
      .filter(
        (item) =>
          item.mediaType === 'tv' && (!lang || item.originalLanguage?.trim().toLowerCase() === lang)
      )
      .slice(0, LATEST_SERIES_LIMIT);
  }, [
    seriesCategory,
    latestSeriesCards,
    activeSeriesCategory.originalLanguage,
    seriesCategoryCmsQuery.data,
  ]);

  const isJapaneseSeriesCategory = seriesCategory === 'jdrama' || seriesCategory === 'anime';
  const japaneseCmsTmdbIds = useMemo(
    () =>
      isJapaneseSeriesCategory
        ? rawCategoryCmsSeriesCards
            .map((item) => item.tmdbId)
            .filter((id) => Number.isInteger(id) && id > 0)
        : [],
    [isJapaneseSeriesCategory, rawCategoryCmsSeriesCards]
  );
  const japaneseCmsTmdbIdsKey = japaneseCmsTmdbIds.join(',');

  const japaneseCmsGenresQuery = useQuery({
    queryKey: ['tmdb', 'tv-genre-ids', japaneseCmsTmdbIdsKey],
    queryFn: () => fetchTvGenreIdsMap(japaneseCmsTmdbIds),
    enabled: isJapaneseSeriesCategory && japaneseCmsTmdbIds.length > 0,
    staleTime: 24 * 60 * 60 * 1000,
  });

  const cmsSeriesCategoryCards = useMemo(() => {
    if (seriesCategory === 'jdrama' || seriesCategory === 'anime') {
      return filterJapaneseCmsSeries(
        rawCategoryCmsSeriesCards,
        seriesCategory,
        japaneseCmsGenresQuery.data ?? {}
      ).slice(0, LATEST_SERIES_LIMIT);
    }
    return rawCategoryCmsSeriesCards.slice(0, LATEST_SERIES_LIMIT);
  }, [seriesCategory, rawCategoryCmsSeriesCards, japaneseCmsGenresQuery.data]);

  const isSeriesCmsReady =
    seriesCategory === 'all'
      ? !homeFeedQuery.isLoading
      : !homeFeedQuery.isLoading &&
        !seriesCategoryCmsQuery.isLoading &&
        (!isJapaneseSeriesCategory ||
          japaneseCmsTmdbIds.length === 0 ||
          !japaneseCmsGenresQuery.isLoading);

  const needsSeriesApiFallback =
    isSeriesCmsReady && cmsSeriesCategoryCards.length < LATEST_SERIES_LIMIT;

  const seriesCategoryApiQuery = useQuery({
    queryKey: ['tmdb', 'series-category', seriesCategory],
    queryFn: () => fetchSeriesByCategory(seriesCategory, LATEST_SERIES_LIMIT),
    enabled: needsSeriesApiFallback,
    staleTime: 30 * 60_000,
  });

  const visibleSeriesItems = useMemo(
    () =>
      mergeSeriesItems(
        cmsSeriesCategoryCards,
        seriesCategoryApiQuery.data?.items ?? [],
        LATEST_SERIES_LIMIT
      ),
    [cmsSeriesCategoryCards, seriesCategoryApiQuery.data]
  );

  const isSeriesLoading =
    !isSeriesCmsReady ||
    (cmsSeriesCategoryCards.length === 0 &&
      needsSeriesApiFallback &&
      seriesCategoryApiQuery.isLoading);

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
      className="inline-flex items-center gap-1 rounded-xl border border-line bg-card p-1"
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
            'cursor-pointer rounded-lg px-3 py-1 text-[11px] font-medium transition-all duration-150 active:scale-[0.97]',
            effectiveFilter === opt.key
              ? 'bg-primary-strong font-semibold text-white shadow-[0_2px_10px_rgba(38,99,235,0.34)]'
              : 'text-muted-foreground hover:bg-nav-hover hover:text-foreground'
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

        {/* 4. Film Indonesia (CMS /admin + fallback API TMDB hingga 20 item) */}
        <MediaCarousel
          title="Film Indonesia"
          items={indonesianMovieItems}
          viewAllTo="/movies?lang=id"
          loading={
            cmsIndonesianMovieCards.length === 0 &&
            (homeFeedQuery.isLoading || indonesianMoviesApiQuery.isLoading)
          }
        />

        {/* 5. Series Terbaru (CMS /admin + fallback API TMDB per kategori: Semua, K-Drama, C-Drama, J-Drama, Anime) */}
        <MediaCarousel
          title={activeSeriesCategory.pillLabel}
          titleNode={<SeriesCategoryDropdown value={seriesCategory} onChange={setSeriesCategory} />}
          items={visibleSeriesItems}
          viewAllTo={activeSeriesCategory.viewAllTo}
          loading={isSeriesLoading}
          resetScrollKey={seriesCategory}
          emptyIcon={<Tv className="size-4.5" />}
          emptyTitle={
            seriesCategory === 'all'
              ? 'Belum Ada Series Tersedia'
              : `Belum Ada ${activeSeriesCategory.dropdownLabel}`
          }
          emptyMessage={activeSeriesCategory.emptyMessage}
          emptyAction={
            seriesCategory !== 'all' ? (
              <button
                type="button"
                onClick={() => setSeriesCategory('all')}
                className="cursor-pointer rounded-lg border border-line-strong bg-elevated px-3.5 py-1.5 text-xs font-medium text-zinc-200 transition-all duration-150 hover:border-primary/50 hover:bg-surface-hover hover:text-white active:scale-[0.98]"
              >
                Tampilkan Semua Series
              </button>
            ) : null
          }
        />
      </div>
    </main>
  );
}
