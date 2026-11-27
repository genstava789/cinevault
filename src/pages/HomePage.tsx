import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { HeroBanner } from '@/components/HeroBanner';
import { MediaCarousel } from '@/components/MediaCarousel';
import { fetchPublicPosts, postRecordToCard } from '@/lib/api';
import { fetchCatalogByType, fetchTopRatedMerged, fetchTrendingAllDay } from '@/lib/tmdb';

export function HomePage() {
  const recentQuery = useQuery({
    queryKey: ['public-posts', 'recent'],
    queryFn: () => fetchPublicPosts({ page: 1, limit: 18 }),
    staleTime: 60_000,
  });

  const trendingQuery = useQuery({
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

  const recentCards = useMemo(
    () => (recentQuery.data?.items ?? []).map(postRecordToCard),
    [recentQuery.data]
  );

  const trendingItems = trendingQuery.data?.items ?? [];
  const topRatedItems = topRatedQuery.data?.items ?? [];

  return (
    <main className="min-h-screen pb-10">
      <HeroBanner
        recentItems={recentCards}
        trendingItems={trendingItems}
        topRatedItems={topRatedItems}
      />

      <div className="mx-auto mt-8 max-w-7xl space-y-12 px-4 sm:px-6">
        <MediaCarousel
          title="Recently Added"
          subtitle="Rilisan terbaru dari koleksi CMS berdasarkan waktu publikasi"
          items={recentCards}
          viewAllTo="/browse?type=cms"
          loading={recentQuery.isLoading}
        />

        <MediaCarousel
          title="Trending Hari Ini"
          subtitle="Film & serial TV yang paling banyak dibicarakan di TMDB"
          items={trendingItems}
          loading={trendingQuery.isLoading}
        />

        <MediaCarousel
          title="Top Rating"
          subtitle="Daftar film & serial dengan skor ulasan tertinggi"
          items={topRatedItems}
          loading={topRatedQuery.isLoading}
        />

        <MediaCarousel
          title="Film Populer"
          subtitle="Katalog layar lebar pilihan dari TMDB"
          items={popularMoviesQuery.data?.items ?? []}
          viewAllTo="/browse?type=movie"
          loading={popularMoviesQuery.isLoading}
        />

        <MediaCarousel
          title="Serial TV Populer"
          subtitle="Serial episodik favorit sepanjang minggu"
          items={popularTvQuery.data?.items ?? []}
          viewAllTo="/browse?type=tv"
          loading={popularTvQuery.isLoading}
        />
      </div>
    </main>
  );
}
