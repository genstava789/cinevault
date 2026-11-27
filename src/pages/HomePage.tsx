import { useQuery } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'react-router';
import { HeroBanner } from '@/components/HeroBanner';
import { MediaCarousel } from '@/components/MediaCarousel';
import { fetchPublicPosts, postRecordToCard } from '@/lib/api';
import {
  fetchCatalogByType,
  fetchTopRatedMerged,
  fetchTrendingAllDay,
  isTmdbConfigured,
} from '@/lib/tmdb';

export function HomePage() {
  const tmdbReady = isTmdbConfigured();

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
    <main className="min-h-screen pb-8">
      <HeroBanner
        recentItems={recentCards}
        trendingItems={trendingItems}
        topRatedItems={topRatedItems}
      />

      <div className="mx-auto mt-8 max-w-7xl space-y-12 px-4 sm:px-6">
        {!tmdbReady ? (
          <div className="flex flex-col items-start justify-between gap-3 rounded-2xl p-4 glass-panel sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 rounded-xl bg-amber-500/15 p-2 text-amber-300">
                <KeyRound className="size-4" />
              </div>
              <div>
                <p className="text-sm font-medium text-white">
                  Mode Katalog Fallback Aktif (TMDB API Key belum diatur)
                </p>
                <p className="text-xs text-zinc-400">
                  Setel <code className="text-zinc-200">VITE_TMDB_API_KEY</code> di{' '}
                  <code className="text-zinc-200">.env</code> atau atur sementara melalui menu
                  Pengaturan di CMS Studio untuk menarik data TMDB langsung.
                </p>
              </div>
            </div>
            <Link
              to="/admin"
              className="shrink-0 rounded-xl bg-white/10 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-white/20"
            >
              Buka CMS Studio →
            </Link>
          </div>
        ) : null}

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
