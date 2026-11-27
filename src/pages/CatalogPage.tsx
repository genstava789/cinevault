import { useQuery } from '@tanstack/react-query';
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Globe,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { MovieCard } from '@/components/MovieCard';
import { fetchPublicPosts, postRecordToCard } from '@/lib/api';
import { type CatalogSortOption, fetchDiscoverByType } from '@/lib/tmdb';
import { cn } from '@/lib/utils';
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

function getVisiblePageNumbers(current: number, total: number): number[] {
  const maxButtons = 3;
  if (total <= maxButtons) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  let start = Math.max(1, current - 1);
  const end = Math.min(total, start + maxButtons - 1);
  start = Math.max(1, end - maxButtons + 1);
  return Array.from({ length: end - start + 1 }, (_, i) => start + i);
}

export function CatalogPage({ mediaType }: CatalogPageProps) {
  return <CatalogPageInner key={mediaType} mediaType={mediaType} />;
}

function CatalogPageInner({ mediaType }: CatalogPageProps) {
  const [sort, setSort] = useState<CatalogSortOption>('latest');
  const [language, setLanguage] = useState<string>('all');
  const [page, setPage] = useState<number>(1);

  const cmsQuery = useQuery({
    queryKey: ['catalog-cms', mediaType],
    queryFn: () => fetchPublicPosts({ page: 1, limit: 50, mediaType }),
    staleTime: 60_000,
  });

  const cmsFiltered = useMemo(() => {
    const cards = (cmsQuery.data?.items ?? []).map(postRecordToCard);
    const langFiltered =
      language === 'all' ? cards : cards.filter((item) => item.originalLanguage === language);

    if (sort === 'rating') {
      return [...langFiltered].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
    }
    if (sort === 'year') {
      return [...langFiltered].sort(
        (a, b) => Number(b.releaseYear || 0) - Number(a.releaseYear || 0)
      );
    }
    return langFiltered;
  }, [cmsQuery.data, language, sort]);

  // Smart < 10 Fallback on page 1, and full TMDB pagination on page >= 2
  const needsTmdb = page > 1 || (!cmsQuery.isLoading && cmsFiltered.length < 10);

  const tmdbDiscoverQuery = useQuery({
    queryKey: ['catalog-discover', mediaType, sort, language, page],
    queryFn: () => fetchDiscoverByType(mediaType, { sort, language, page }),
    enabled: needsTmdb,
    staleTime: 15 * 60_000,
  });

  const items = useMemo(() => {
    if (page === 1) {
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
      return combined.slice(0, 20);
    }

    const seenCms = new Set(cmsFiltered.map((c) => `${c.mediaType}-${c.tmdbId}`));
    return (tmdbDiscoverQuery.data?.items ?? []).filter(
      (item) => !seenCms.has(`${item.mediaType}-${item.tmdbId}`)
    );
  }, [page, cmsFiltered, tmdbDiscoverQuery.data]);

  const totalPages = Math.max(1, Math.min(20, tmdbDiscoverQuery.data?.totalPages ?? 1));
  const pageNumbers = getVisiblePageNumbers(page, totalPages);
  const isLoading = cmsQuery.isLoading || (needsTmdb && tmdbDiscoverQuery.isLoading);

  const handlePageChange = (nextPage: number) => {
    if (nextPage < 1 || nextPage > totalPages || nextPage === page) return;
    setPage(nextPage);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-20 pb-12 sm:px-6">
      {/* Minimalist Horizontal Filter Bar */}
      <div className="mb-5 scrollbar-none flex items-center gap-2 overflow-x-auto pb-1">
        <div className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-[#12131a] px-3 py-2 text-xs text-zinc-300">
          <ArrowUpDown className="size-3.5 text-indigo-400" />
          <select
            aria-label="Urutkan katalog"
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as CatalogSortOption);
              setPage(1);
            }}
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
            onChange={(e) => {
              setLanguage(e.target.value);
              setPage(1);
            }}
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

      {/* Compact Single-Row Icon Pagination Bar */}
      {totalPages > 1 ? (
        <nav
          aria-label="Navigasi halaman katalog"
          className="mt-10 flex flex-nowrap items-center justify-center gap-1.5"
        >
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => handlePageChange(1)}
            aria-label="Halaman pertama"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-[#12131a] text-zinc-300 transition-colors hover:border-white/20 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronsLeft className="size-4" />
          </button>

          <button
            type="button"
            disabled={page <= 1}
            onClick={() => handlePageChange(page - 1)}
            aria-label="Halaman sebelumnya"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-[#12131a] text-zinc-300 transition-colors hover:border-white/20 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft className="size-4" />
          </button>

          {pageNumbers.map((num) => (
            <button
              key={num}
              type="button"
              onClick={() => handlePageChange(num)}
              aria-label={`Halaman ${num}`}
              aria-current={num === page ? 'page' : undefined}
              className={cn(
                'flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border text-xs font-semibold transition-colors',
                num === page
                  ? 'border-indigo-400/60 bg-indigo-600 text-white'
                  : 'border-white/10 bg-[#12131a] text-zinc-300 hover:border-white/20 hover:text-white'
              )}
            >
              {num}
            </button>
          ))}

          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => handlePageChange(page + 1)}
            aria-label="Halaman berikutnya"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-[#12131a] text-zinc-300 transition-colors hover:border-white/20 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronRight className="size-4" />
          </button>

          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => handlePageChange(totalPages)}
            aria-label="Halaman terakhir"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-[#12131a] text-zinc-300 transition-colors hover:border-white/20 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronsRight className="size-4" />
          </button>
        </nav>
      ) : null}
    </main>
  );
}
