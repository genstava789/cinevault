import { useQuery } from '@tanstack/react-query';
import { ArrowUpDown, Globe } from 'lucide-react';
import { useMemo, useState } from 'react';
import { MovieCard } from '@/components/MovieCard';
import { fetchPublicPosts, postRecordToCard } from '@/lib/api';
import { type CatalogSortOption, fetchDiscoverByType } from '@/lib/tmdb';
import type { MediaCardItem, MediaType } from '@/types/media';

interface CatalogPageProps {
  mediaType: MediaType;
}

const SORT_OPTIONS: { value: CatalogSortOption; label: string }[] = [
  { value: 'latest', label: 'Terbaru' },
  { value: 'rating', label: 'Rating Tertinggi' },
  { value: 'year', label: 'Tahun Rilis' },
];

const LANGUAGE_OPTIONS = [
  { value: 'all', label: 'Semua Bahasa' },
  { value: 'id', label: 'Indonesia (id)' },
  { value: 'en', label: 'Inggris (en)' },
  { value: 'ko', label: 'Korea (ko)' },
  { value: 'ja', label: 'Jepang (ja)' },
  { value: 'zh', label: 'Mandarin (zh)' },
];

export function CatalogPage({ mediaType }: CatalogPageProps) {
  const [sort, setSort] = useState<CatalogSortOption>('latest');
  const [language, setLanguage] = useState<string>('all');

  const cmsQuery = useQuery({
    queryKey: ['catalog-cms', mediaType],
    queryFn: () => fetchPublicPosts({ page: 1, limit: 50, mediaType }),
    staleTime: 60_000,
  });

  const cmsFiltered = useMemo(() => {
    const cards = (cmsQuery.data?.items ?? []).map(postRecordToCard);
    if (language === 'all') return cards;
    return cards.filter((item) => item.originalLanguage === language);
  }, [cmsQuery.data, language]);

  // Smart < 10 Fallback: fetch TMDB Discover whenever CMS items on this view are < 10
  const needsTmdbFallback = !cmsQuery.isLoading && cmsFiltered.length < 10;

  const tmdbDiscoverQuery = useQuery({
    queryKey: ['catalog-discover', mediaType, sort, language],
    queryFn: () => fetchDiscoverByType(mediaType, { sort, language, page: 1 }),
    enabled: needsTmdbFallback,
    staleTime: 15 * 60_000,
  });

  const items = useMemo(() => {
    const combined: MediaCardItem[] = [...cmsFiltered];
    if (combined.length < 10) {
      const seen = new Set(combined.map((c) => `${c.mediaType}-${c.tmdbId}`));
      for (const tmdbItem of tmdbDiscoverQuery.data?.items ?? []) {
        if (!seen.has(`${tmdbItem.mediaType}-${tmdbItem.tmdbId}`)) {
          seen.add(`${tmdbItem.mediaType}-${tmdbItem.tmdbId}`);
          combined.push(tmdbItem);
        }
        if (combined.length >= 20) break;
      }
    }

    if (sort === 'rating') {
      return [...combined].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
    }
    if (sort === 'year') {
      return [...combined].sort((a, b) => Number(b.releaseYear || 0) - Number(a.releaseYear || 0));
    }
    return combined;
  }, [cmsFiltered, tmdbDiscoverQuery.data, sort]);

  const isLoading = cmsQuery.isLoading || (needsTmdbFallback && tmdbDiscoverQuery.isLoading);

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-20 pb-12 sm:px-6">
      {/* Minimalist Horizontal Filter Bar */}
      <div className="mb-5 scrollbar-none flex items-center gap-2 overflow-x-auto pb-1">
        <div className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-[#12131a] px-3 py-2 text-xs text-zinc-300">
          <ArrowUpDown className="size-3.5 text-indigo-400" />
          <select
            aria-label="Urutkan katalog"
            value={sort}
            onChange={(e) => setSort(e.target.value as CatalogSortOption)}
            className="cursor-pointer bg-transparent font-medium text-zinc-100 focus:outline-none"
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value} className="bg-[#0d1018] text-zinc-100">
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-[#12131a] px-3 py-2 text-xs text-zinc-300">
          <Globe className="size-3.5 text-indigo-400" />
          <select
            aria-label="Filter bahasa atau negara"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="cursor-pointer bg-transparent font-medium text-zinc-100 focus:outline-none"
          >
            {LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value} className="bg-[#0d1018] text-zinc-100">
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {Array.from({ length: 12 }).map((_, idx) => (
            <div key={idx} className="aspect-[2/3] animate-pulse rounded-xl bg-white/6" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-[#12131a] p-12 text-center">
          <p className="text-sm font-medium text-zinc-200">Tidak ada judul untuk filter ini</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {items.map((item) => (
            <MovieCard key={item.id} item={item} />
          ))}
        </div>
      )}
    </main>
  );
}
