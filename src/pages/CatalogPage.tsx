import { useQuery } from '@tanstack/react-query';
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Globe,
  Shapes,
  X,
} from 'lucide-react';
import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { MovieCardSkeleton } from '@/components/DetailSkeleton';
import { MovieCard } from '@/components/MovieCard';
import { fetchPublicPosts, postRecordToCard } from '@/lib/api';
import { SITE_NAME, usePageSeo } from '@/lib/seo';
import {
  CATALOG_GENRES,
  type CatalogSortOption,
  fetchDiscoverByType,
  searchTmdb,
} from '@/lib/tmdb';
import { cn } from '@/lib/utils';
import type { MediaCardItem, MediaType } from '@/types/media';

interface CatalogPageProps {
  mediaType: MediaType;
}

const SORT_OPTIONS: { value: CatalogSortOption; label: string }[] = [
  { value: 'newest', label: 'Terbaru' },
  { value: 'oldest', label: 'Terlama' },
  { value: 'title_asc', label: 'Judul A–Z' },
  { value: 'rating_desc', label: 'Rating Tertinggi' },
  { value: 'release_desc', label: 'Tahun Rilis' },
];

const LANGUAGE_OPTIONS = [
  { value: 'all', label: 'Semua Bahasa' },
  { value: 'id', label: 'Indonesia (id)' },
  { value: 'en', label: 'Inggris (en)' },
  { value: 'ko', label: 'Korea (ko)' },
  { value: 'ja', label: 'Jepang (ja)' },
  { value: 'zh', label: 'Mandarin (zh)' },
];

function parseSortParam(raw: string | null): CatalogSortOption {
  if (raw === 'oldest' || raw === 'title_asc' || raw === 'rating_desc' || raw === 'release_desc') {
    return raw;
  }
  if (raw === 'rating') return 'rating_desc';
  if (raw === 'year') return 'release_desc';
  return 'newest';
}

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
  const [searchParams, setSearchParams] = useSearchParams();

  const sort = parseSortParam(searchParams.get('sort'));
  const genre = searchParams.get('genre')?.trim() || 'all';
  const language = searchParams.get('lang')?.trim() || 'all';
  const searchQuery = searchParams.get('q')?.trim() || '';
  const page = Math.max(1, Number.parseInt(searchParams.get('page') || '1', 10) || 1);

  const updateParams = (updates: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(updates)) {
      if (!v || v === 'all' || (k === 'page' && v === '1') || (k === 'sort' && v === 'newest')) {
        next.delete(k);
      } else {
        next.set(k, v);
      }
    }
    setSearchParams(next);
  };

  const cmsQuery = useQuery({
    queryKey: ['catalog-cms', mediaType, searchQuery],
    queryFn: () => fetchPublicPosts({ page: 1, limit: 50, mediaType, q: searchQuery || undefined }),
    staleTime: 60_000,
  });

  const cmsFiltered = useMemo(() => {
    let cards = (cmsQuery.data?.items ?? []).map(postRecordToCard);
    if (language !== 'all') {
      cards = cards.filter((item) => item.originalLanguage === language);
    }
    if (genre !== 'all') {
      const selectedGenre = CATALOG_GENRES.find((g) => String(g.id) === genre);
      cards = cards.filter(
        (item) =>
          selectedGenre && item.primaryGenre?.toLowerCase() === selectedGenre.name.toLowerCase()
      );
    }

    if (sort === 'oldest') {
      return [...cards].sort((a, b) => (a.publishedAt || '').localeCompare(b.publishedAt || ''));
    }
    if (sort === 'title_asc') {
      return [...cards].sort((a, b) => a.title.localeCompare(b.title));
    }
    if (sort === 'rating_desc') {
      return [...cards].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
    }
    if (sort === 'release_desc') {
      return [...cards].sort((a, b) => Number(b.releaseYear || 0) - Number(a.releaseYear || 0));
    }
    return [...cards].sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
  }, [cmsQuery.data, language, genre, sort]);

  // Search mode via ?q=
  const tmdbSearchQuery = useQuery({
    queryKey: ['catalog-search-tmdb', mediaType, searchQuery],
    queryFn: () => searchTmdb(searchQuery, mediaType),
    enabled: Boolean(searchQuery),
    staleTime: 5 * 60_000,
  });

  // Full TMDB Discover catalog whenever CMS < 10 items, genre filter active, or page > 1
  const needsTmdbDiscover =
    !searchQuery &&
    (page > 1 || genre !== 'all' || (!cmsQuery.isLoading && cmsFiltered.length < 10));

  const tmdbDiscoverQuery = useQuery({
    queryKey: ['catalog-discover', mediaType, sort, language, genre, page],
    queryFn: () => fetchDiscoverByType(mediaType, { sort, language, genre, page }),
    enabled: needsTmdbDiscover,
    staleTime: 15 * 60_000,
  });

  const items = useMemo(() => {
    if (searchQuery) {
      const seen = new Set(cmsFiltered.map((c) => `${c.mediaType}-${c.tmdbId}`));
      const tmdbMatches = (tmdbSearchQuery.data?.items ?? []).filter(
        (item) => !seen.has(`${item.mediaType}-${item.tmdbId}`)
      );
      return [...cmsFiltered, ...tmdbMatches];
    }

    if (page === 1) {
      const combined: MediaCardItem[] = [...cmsFiltered];
      if (needsTmdbDiscover) {
        const seen = new Set(combined.map((c) => `${c.mediaType}-${c.tmdbId}`));
        for (const tmdbItem of tmdbDiscoverQuery.data?.items ?? []) {
          if (!seen.has(`${tmdbItem.mediaType}-${tmdbItem.tmdbId}`)) {
            seen.add(`${tmdbItem.mediaType}-${tmdbItem.tmdbId}`);
            combined.push(tmdbItem);
          }
        }
      }
      return combined;
    }

    const seenCms = new Set(cmsFiltered.map((c) => `${c.mediaType}-${c.tmdbId}`));
    return (tmdbDiscoverQuery.data?.items ?? []).filter(
      (item) => !seenCms.has(`${item.mediaType}-${item.tmdbId}`)
    );
  }, [
    searchQuery,
    cmsFiltered,
    tmdbSearchQuery.data,
    page,
    needsTmdbDiscover,
    tmdbDiscoverQuery.data,
  ]);

  const totalPages = searchQuery ? 1 : Math.max(1, tmdbDiscoverQuery.data?.totalPages ?? 1);
  const pageNumbers = getVisiblePageNumbers(page, totalPages);
  const isLoading =
    cmsQuery.isLoading ||
    (Boolean(searchQuery) && tmdbSearchQuery.isLoading) ||
    (needsTmdbDiscover && tmdbDiscoverQuery.isLoading);

  const basePath = mediaType === 'tv' ? '/tv' : '/movies';
  const typeLabel = mediaType === 'tv' ? 'Serial TV' : 'Film';
  const catalogCanonicalPath = searchQuery
    ? basePath
    : `${basePath}${page > 1 ? `?page=${page}` : ''}`;
  const catalogTitle = searchQuery
    ? `Pencarian ${typeLabel}: "${searchQuery}" — ${SITE_NAME}`
    : `Katalog ${typeLabel} Terbaru${page > 1 ? ` — Halaman ${page}` : ''} — ${SITE_NAME}`;
  const catalogDescription = searchQuery
    ? `Hasil pencarian ${typeLabel.toLowerCase()} untuk "${searchQuery}" di ${SITE_NAME}.`
    : mediaType === 'tv'
      ? `Jelajahi katalog serial TV, drama, dan anime terbaru lengkap dengan daftar episode di ${SITE_NAME}.`
      : `Jelajahi katalog film terbaru dan populer kualitas HD dengan sinopsis lengkap di ${SITE_NAME}.`;
  const catalogOrigin = typeof window !== 'undefined' ? window.location.origin : '';

  usePageSeo({
    title: catalogTitle,
    description: catalogDescription,
    canonicalPath: catalogCanonicalPath,
    robots: searchQuery ? 'noindex, follow' : 'index, follow, max-image-preview:large',
    imageUrl: items[0]?.backdropUrl || items[0]?.posterUrl || null,
    structuredData:
      !searchQuery && catalogOrigin
        ? {
            '@context': 'https://schema.org',
            '@type': 'CollectionPage',
            name: catalogTitle,
            description: catalogDescription,
            url: `${catalogOrigin}${catalogCanonicalPath}`,
          }
        : null,
  });

  const handlePageChange = (nextPage: number) => {
    if (nextPage < 1 || nextPage > totalPages || nextPage === page) return;
    updateParams({ page: String(nextPage) });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 pt-20 pb-12 sm:px-6 md:px-10 md:pt-28 lg:px-14">
      {/* Page heading */}
      <div className="mb-6 md:mb-8">
        <p className="eyebrow">Katalog</p>
        <h1 className="mt-2 text-[2rem] leading-[1.05] font-medium tracking-[-0.045em] text-foreground md:text-5xl">
          {mediaType === 'tv' ? 'Serial TV' : 'Film'}
        </h1>
      </div>
      {/* Filter & Sorting Bar */}{' '}
      <div className="mb-5 flex flex-wrap items-center gap-2 pb-1">
        <div className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-card px-3 py-2 text-xs text-zinc-300">
          <ArrowUpDown className="size-3.5 text-indigo-400" />
          <select
            aria-label="Urutkan katalog"
            value={sort}
            onChange={(e) => updateParams({ sort: e.target.value, page: '1' })}
            className="cursor-pointer bg-transparent font-medium text-zinc-100 focus:outline-none"
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value} className="bg-card text-zinc-100">
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-card px-3 py-2 text-xs text-zinc-300">
          <Shapes className="size-3.5 text-indigo-400" />
          <select
            aria-label="Filter genre"
            value={genre}
            onChange={(e) => updateParams({ genre: e.target.value, page: '1' })}
            className="cursor-pointer bg-transparent font-medium text-zinc-100 focus:outline-none"
          >
            <option value="all" className="bg-card text-zinc-100">
              Semua Genre
            </option>
            {CATALOG_GENRES.map((g) => (
              <option key={g.id} value={String(g.id)} className="bg-card text-zinc-100">
                {g.name}
              </option>
            ))}
          </select>
        </div>

        <div className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-card px-3 py-2 text-xs text-zinc-300">
          <Globe className="size-3.5 text-indigo-400" />
          <select
            aria-label="Filter bahasa atau negara"
            value={language}
            onChange={(e) => updateParams({ lang: e.target.value, page: '1' })}
            className="cursor-pointer bg-transparent font-medium text-zinc-100 focus:outline-none"
          >
            {LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value} className="bg-card text-zinc-100">
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {searchQuery ? (
          <button
            type="button"
            onClick={() => updateParams({ q: null, page: '1' })}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-primary/40 bg-primary/15 px-3 py-2 text-xs font-medium text-indigo-200 transition-colors hover:bg-indigo-500/25"
          >
            <span>Pencarian: &ldquo;{searchQuery}&rdquo;</span>
            <X className="size-3.5" />
          </button>
        ) : null}
      </div>
      {isLoading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 md:gap-x-5 md:gap-y-8 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7">
          {Array.from({ length: 14 }).map((_, idx) => (
            <MovieCardSkeleton key={idx} />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-line bg-card p-12 text-center">
          <p className="text-sm font-medium text-zinc-200">Tidak ada judul untuk filter ini</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 md:gap-x-5 md:gap-y-8 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7">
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
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-line bg-card text-zinc-300 transition-colors hover:border-white/20 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronsLeft className="size-4" />
          </button>

          <button
            type="button"
            disabled={page <= 1}
            onClick={() => handlePageChange(page - 1)}
            aria-label="Halaman sebelumnya"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-line bg-card text-zinc-300 transition-colors hover:border-white/20 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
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
                'flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border text-xs font-medium transition-colors',
                num === page
                  ? 'border-primary bg-primary-strong text-white'
                  : 'border-line bg-card text-zinc-300 hover:border-white/20 hover:text-white'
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
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-line bg-card text-zinc-300 transition-colors hover:border-white/20 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronRight className="size-4" />
          </button>

          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => handlePageChange(totalPages)}
            aria-label="Halaman terakhir"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-line bg-card text-zinc-300 transition-colors hover:border-white/20 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronsRight className="size-4" />
          </button>
        </nav>
      ) : null}
    </main>
  );
}
