import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { HeroBanner } from '@/components/HeroBanner';
import { MediaCarousel } from '@/components/MediaCarousel';
import { fetchPublicPosts, postRecordToCard } from '@/lib/api';
import { fetchTopRatedMerged, fetchTrendingAllDay } from '@/lib/tmdb';
import { cn } from '@/lib/utils';

type TrendingFilter = 'all' | 'movie' | 'tv';

export function HomePage() {
  const [trendingFilter, setTrendingFilter] = useState<TrendingFilter>('all');

  const featuredQuery = useQuery({
    queryKey: ['public-posts', 'featured'],
    queryFn: () => fetchPublicPosts({ page: 1, limit: 10, featured: true }),
    staleTime: 60_000,
  });

  const latestMoviesQuery = useQuery({
    queryKey: ['public-posts', 'latest-movies'],
    queryFn: () => fetchPublicPosts({ page: 1, limit: 20, mediaType: 'movie' }),
    staleTime: 60_000,
  });

  const latestSeriesQuery = useQuery({
    queryKey: ['public-posts', 'latest-series'],
    queryFn: () => fetchPublicPosts({ page: 1, limit: 20, mediaType: 'tv' }),
    staleTime: 60_000,
  });

  const cmsTrendingQuery = useQuery({
    queryKey: ['public-posts', 'trending'],
    queryFn: () => fetchPublicPosts({ page: 1, limit: 20, trending: true }),
    staleTime: 60_000,
  });

  const tmdbTrendingQuery = useQuery({
    queryKey: ['tmdb', 'trending-day'],
    queryFn: fetchTrendingAllDay,
    staleTime: 15 * 60_000,
  });

  const topRatedQuery = useQuery({
    queryKey: ['tmdb', 'top-rated-merged'],
    queryFn: fetchTopRatedMerged,
    staleTime: 30 * 60_000,
  });

  const featuredCards = useMemo(
    () => (featuredQuery.data?.items ?? []).map(postRecordToCard).slice(0, 6),
    [featuredQuery.data]
  );

  const latestMovieCards = useMemo(
    () => (latestMoviesQuery.data?.items ?? []).map(postRecordToCard).slice(0, 20),
    [latestMoviesQuery.data]
  );

  const latestSeriesCards = useMemo(
    () => (latestSeriesQuery.data?.items ?? []).map(postRecordToCard).slice(0, 20),
    [latestSeriesQuery.data]
  );

  const tmdbTrendingItems = useMemo(
    () => (tmdbTrendingQuery.data?.items ?? []).slice(0, 20),
    [tmdbTrendingQuery.data]
  );

  // Trending Hari Ini uses CMS items with is_trending=1, falling back to TMDB Trending if empty
  const trendingSourceItems = useMemo(() => {
    const cmsCurated = (cmsTrendingQuery.data?.items ?? []).map(postRecordToCard);
    if (cmsCurated.length > 0) return cmsCurated.slice(0, 20);
    return tmdbTrendingItems;
  }, [cmsTrendingQuery.data, tmdbTrendingItems]);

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

  const topRatedItems = useMemo(
    () => (topRatedQuery.data?.items ?? []).slice(0, 20),
    [topRatedQuery.data]
  );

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
      <HeroBanner recentItems={featuredCards} trendingItems={tmdbTrendingItems} />

      <div className="mt-8 space-y-10 px-4 sm:px-6 md:mt-2 md:space-y-12 md:px-14 lg:px-16">
        {/* 2. Trending Hari Ini */}
        <MediaCarousel
          title="Trending Hari Ini"
          items={visibleTrendingItems}
          headerExtra={trendingFilterPills}
          loading={cmsTrendingQuery.isLoading && tmdbTrendingQuery.isLoading}
        />

        {/* 3. Film Terbaru */}
        <MediaCarousel
          title="Film Terbaru"
          items={latestMovieCards}
          viewAllTo="/movies?sort=newest"
          loading={latestMoviesQuery.isLoading}
        />

        {/* 4. Series Terbaru (otomatis tampil bila ada postingan TV di CMS) */}
        {latestSeriesCards.length > 0 ? (
          <MediaCarousel
            title="Series Terbaru"
            items={latestSeriesCards}
            viewAllTo="/tv?sort=newest"
            loading={latestSeriesQuery.isLoading}
          />
        ) : null}

        {/* 5. Top Rating */}
        <MediaCarousel title="Top Rating" items={topRatedItems} loading={topRatedQuery.isLoading} />
      </div>
    </main>
  );
}
