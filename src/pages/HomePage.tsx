import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { HeroBanner } from '@/components/HeroBanner';
import { MediaCarousel } from '@/components/MediaCarousel';
import { fetchPublicPosts, postRecordToCard } from '@/lib/api';
import { fetchCatalogByType, fetchTopRatedMerged, fetchTrendingAllDay } from '@/lib/tmdb';
import { cn } from '@/lib/utils';

type TrendingFilter = 'all' | 'movie' | 'tv';

export function HomePage() {
  const [trendingFilter, setTrendingFilter] = useState<TrendingFilter>('all');

  const featuredQuery = useQuery({
    queryKey: ['public-posts', 'featured'],
    queryFn: () => fetchPublicPosts({ page: 1, limit: 10, featured: true }),
    staleTime: 60_000,
  });

  const recentQuery = useQuery({
    queryKey: ['public-posts', 'recent'],
    queryFn: () => fetchPublicPosts({ page: 1, limit: 20 }),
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

  const popularMoviesQuery = useQuery({
    queryKey: ['tmdb', 'popular-movie'],
    queryFn: () => fetchCatalogByType('movie', 'popular', 1),
    staleTime: 20 * 60_000,
  });

  const popularTvQuery = useQuery({
    queryKey: ['tmdb', 'popular-tv'],
    queryFn: () => fetchCatalogByType('tv', 'popular', 1),
    staleTime: 20 * 60_000,
  });

  const featuredCards = useMemo(
    () => (featuredQuery.data?.items ?? []).map(postRecordToCard).slice(0, 6),
    [featuredQuery.data]
  );

  const recentCards = useMemo(
    () => (recentQuery.data?.items ?? []).map(postRecordToCard).slice(0, 20),
    [recentQuery.data]
  );

  const tmdbTrendingItems = useMemo(
    () => (tmdbTrendingQuery.data?.items ?? []).slice(0, 20),
    [tmdbTrendingQuery.data]
  );

  // Trending Hari Ini uses ONLY CMS items with is_trending=1, falling back to TMDB Trending if empty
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
  const popularMovies = useMemo(
    () => (popularMoviesQuery.data?.items ?? []).slice(0, 20),
    [popularMoviesQuery.data]
  );
  const popularTv = useMemo(
    () => (popularTvQuery.data?.items ?? []).slice(0, 20),
    [popularTvQuery.data]
  );

  const trendingFilterPills = hasMixedTrendingTypes ? (
    <div
      role="group"
      aria-label="Filter tipe Trending"
      className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-[#12131a] p-0.5"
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
            'cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors',
            effectiveFilter === opt.key
              ? 'bg-indigo-500 text-white'
              : 'text-zinc-400 hover:text-zinc-200'
          )}
        >
          {opt.label}
        </button>
      ))}
    </div>
  ) : null;

  return (
    <main className="flex-1 pb-10">
      {/* Hero takes ONLY is_featured=1 CMS posts, falling back to TMDB Trending if empty */}
      <HeroBanner recentItems={featuredCards} trendingItems={tmdbTrendingItems} />

      <div className="mx-auto mt-8 max-w-7xl space-y-10 px-4 sm:px-6">
        <MediaCarousel
          title="Recently Added"
          items={recentCards}
          viewAllTo="/browse?type=cms"
          loading={recentQuery.isLoading}
        />

        <MediaCarousel
          title="Trending Hari Ini"
          items={visibleTrendingItems}
          headerExtra={trendingFilterPills}
          loading={cmsTrendingQuery.isLoading && tmdbTrendingQuery.isLoading}
        />

        <MediaCarousel title="Top Rating" items={topRatedItems} loading={topRatedQuery.isLoading} />

        <MediaCarousel
          title="Film Populer"
          items={popularMovies}
          viewAllTo="/movies"
          loading={popularMoviesQuery.isLoading}
        />

        <MediaCarousel
          title="Serial TV Populer"
          items={popularTv}
          viewAllTo="/tv"
          loading={popularTvQuery.isLoading}
        />
      </div>
    </main>
  );
}
