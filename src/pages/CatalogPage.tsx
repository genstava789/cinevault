import { useQuery } from '@tanstack/react-query';
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Globe,
  Shapes,
  Tv,
  X,
} from 'lucide-react';
import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { MovieCardSkeleton } from '@/components/DetailSkeleton';
import { MovieCard } from '@/components/MovieCard';
import { fetchPublicPosts, postRecordToCard } from '@/lib/api';
import { SITE_NAME, usePageSeo } from '@/lib/seo';
import {
  getSeriesCategoryConfig,
  parseSeriesCategory,
  SERIES_CATEGORIES,
} from '@/lib/seriesCategories';
import {
  CATALOG_GENRES,
  type CatalogSortOption,
  fetchDiscoverByType,
  fetchTvGenreIdsMap,
  filterJapaneseCmsSeries,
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
  const rawCategoryParam = searchParams.get('category');
  const seriesCategory = mediaType === 'tv' ? parseSeriesCategory(rawCategoryParam) : 'all';
  const activeSeriesCategory = getSeriesCategoryConfig(seriesCategory);
  const isSeriesCategoryActive = mediaType === 'tv' && seriesCategory !== 'all';

  const genre = searchParams.get('genre')?.trim() || 'all';
  const rawLanguage = searchParams.get('lang')?.trim() || 'all';
  const language = isSeriesCategoryActive
    ? `${activeSeriesCategory.originalLanguage ?? 'all'}`
    : `${rawLanguage}`;
  const searchQuery = `${searchParams.get('q')?.trim() || ''}`;
  const page = Math.max(1, Number.parseInt(searchParams.get('page') || '1', 10) || 1);

  const cmsQuery = useQuery({
    queryKey: ['catalog-cms', mediaType, language, searchQuery],
    queryFn: () =>
      fetchPublicPosts({
        page: 1,
        limit: 50,
        mediaType,
        lang: language !== 'all' ? language : undefined,
        q: searchQuery || undefined,
      }),
    staleTime: 60_000,
  });

  const rawCmsCards = useMemo(
    () => (cmsQuery.data?.items ?? []).map(postRecordToCard),
    [cmsQuery.data]
  );

  const isJdramaCategory = isSeriesCategoryActive && seriesCategory === 'jdrama';
  const isAnimeCategory = isSeriesCategoryActive && seriesCategory === 'anime';
  const isJapaneseSeriesCategory = isJdramaCategory || isAnimeCategory;
  const japaneseCmsTmdbIds = useMemo(
    () =>
      isJapaneseSeriesCategory
        ? rawCmsCards
            .filter(
              (item) =>
                item.mediaType === 'tv' && item.originalLanguage?.trim().toLowerCase() === 'ja'
            )
            .map((item) => item.tmdbId)
            .filter((id) => Number.isInteger(id) && id > 0)
        : [],
    [isJapaneseSeriesCategory, rawCmsCards]
  );
  const japaneseCmsTmdbIdsKey = japaneseCmsTmdbIds.join(',');

  const japaneseCmsGenresQuery = useQuery({
    queryKey: ['tmdb', 'tv-genre-ids', japaneseCmsTmdbIdsKey],
    queryFn: () => fetchTvGenreIdsMap(japaneseCmsTmdbIds),
    enabled: isJapaneseSeriesCategory && japaneseCmsTmdbIds.length > 0,
    staleTime: 24 * 60 * 60 * 1000,
  });

  const isResolvingJapaneseGenres =
    isJapaneseSeriesCategory && japaneseCmsTmdbIds.length > 0 && japaneseCmsGenresQuery.isLoading;

  const japaneseCmsGenreMap = japaneseCmsGenresQuery.data;

  const cmsFiltered = useMemo(() => {
    let cards = rawCmsCards;
    if (language !== 'all') {
      cards = cards.filter((item) => item.originalLanguage?.trim().toLowerCase() === language);
    }
    if (isJdramaCategory || isAnimeCategory) {
      cards = filterJapaneseCmsSeries(
        cards,
        isAnimeCategory ? 'anime' : 'jdrama',
        japaneseCmsGenreMap ?? {}
      );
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
  }, [rawCmsCards, language, isJdramaCategory, isAnimeCategory, japaneseCmsGenreMap, genre, sort]);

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
    (page > 1 ||
      genre !== 'all' ||
      (!cmsQuery.isLoading && !isResolvingJapaneseGenres && cmsFiltered.length < 10));

  const tmdbDiscoverQuery = useQuery({
    queryKey: ['catalog-discover', mediaType, seriesCategory, sort, language, genre, page],
    queryFn: () => fetchDiscoverByType(mediaType, { sort, language, genre, seriesCategory, page }),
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
    isResolvingJapaneseGenres ||
    (Boolean(searchQuery) && tmdbSearchQuery.isLoading) ||
    (needsTmdbDiscover && tmdbDiscoverQuery.isLoading);

  const basePath = mediaType === 'tv' ? '/tv' : '/movies';
  const typeLabel = isSeriesCategoryActive
    ? activeSeriesCategory.catalogHeading
    : mediaType === 'tv'
      ? 'Serial TV'
      : 'Film';
  const canonicalQuery = new URLSearchParams();
  if (isSeriesCategoryActive) canonicalQuery.set('category', seriesCategory);
  if (page > 1) canonicalQuery.set('page', String(page));
  const canonicalSuffix = canonicalQuery.toString() ? `?${canonicalQuery.toString()}` : '';
  const catalogCanonicalPath = searchQuery ? basePath : `${basePath}${canonicalSuffix}`;
  const catalogTitle = searchQuery
    ? `Pencarian ${typeLabel}: "${searchQuery}" — ${SITE_NAME}`
    : `Katalog ${typeLabel} Terbaru${page > 1 ? ` — Halaman ${page}` : ''} — ${SITE_NAME}`;
  const catalogDescription = searchQuery
    ? `Hasil pencarian ${typeLabel.toLowerCase()} untuk "${searchQuery}" di ${SITE_NAME}.`
    : isSeriesCategoryActive
      ? `Jelajahi katalog ${activeSeriesCategory.catalogHeading} terbaru dan populer lengkap dengan daftar episode di ${SITE_NAME}.`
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

  const updateParams = (updates: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams.toString());
    for (const [k, v] of Object.entries(updates)) {
      if (
        !v ||
        v === 'all' ||
        (k === 'page' && v === '1') ||
        (k === 'sort' && v === 'newest') ||
        (k === 'category' && v === 'all')
      ) {
        next.delete(k);
      } else {
        next.set(k, v);
      }
    }
    setSearchParams(next);
  };

  const handlePageChange = (nextPage: number) => {
    if (nextPage < 1 || nextPage > totalPages || nextPage === page) return;
    updateParams({ page: String(nextPage) });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 pt-20 pb-12 sm:px-6 md:px-10 md:pt-28 lg:px-14">
      {/* Page heading */}
      <div className="mb-6 md:mb-8">
        <p className="eyebrow">{isSeriesCategoryActive ? 'Katalog • Serial TV' : 'Katalog'}</p>
        <h1 className="mt-2 text-[2rem] leading-[1.05] font-semibold tracking-[-0.03em] text-foreground md:text-5xl">
          {typeLabel}
        </h1>
      </div>
      {/* Filter & Sorting Bar */}
      <div className="mb-5 flex flex-wrap items-center gap-2 pb-1">
        {mediaType === 'tv' ? (
          <div
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-xs transition-all duration-150',
              isSeriesCategoryActive
                ? 'border-primary/50 bg-[#162442] text-indigo-200'
                : 'border-line bg-elevated text-zinc-300 hover:border-line-strong hover:bg-surface-hover'
            )}
          >
            <Tv className="size-3.5 text-primary-light" />
            <select
              aria-label="Filter kategori serial"
              value={seriesCategory}
              onChange={(e) => updateParams({ category: e.target.value, lang: null, page: '1' })}
              className="cursor-pointer bg-transparent font-medium text-zinc-100 focus:outline-none"
            >
              {SERIES_CATEGORIES.map((cat) => (
                <option key={cat.key} value={cat.key} className="bg-card text-zinc-100">
                  {cat.key === 'all' ? 'Semua Kategori' : cat.dropdownLabel}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <div className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-elevated px-3 py-2 text-xs text-zinc-300 transition-colors duration-150 hover:border-line-strong hover:bg-surface-hover">
          <ArrowUpDown className="size-3.5 text-primary-light" />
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

        <div className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-elevated px-3 py-2 text-xs text-zinc-300 transition-colors duration-150 hover:border-line-strong hover:bg-surface-hover">
          <Shapes className="size-3.5 text-primary-light" />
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

        <div className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-elevated px-3 py-2 text-xs text-zinc-300 transition-colors duration-150 hover:border-line-strong hover:bg-surface-hover">
          <Globe className="size-3.5 text-primary-light" />
          <select
            aria-label="Filter bahasa atau negara"
            value={language}
            onChange={(e) => updateParams({ lang: e.target.value, category: null, page: '1' })}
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
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-primary/45 bg-[#162442] px-3 py-2 text-xs font-medium text-indigo-200 transition-colors duration-150 hover:border-primary/70 hover:bg-primary/25"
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
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-line bg-card p-12 text-center">
          <p className="text-sm font-medium text-zinc-200">
            {isSeriesCategoryActive
              ? activeSeriesCategory.emptyMessage
              : 'Tidak ada judul untuk filter ini'}
          </p>
          {isSeriesCategoryActive ? (
            <button
              type="button"
              onClick={() => updateParams({ category: null, genre: null, page: '1' })}
              className="cursor-pointer rounded-full border border-line bg-elevated px-3.5 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-primary/50 hover:bg-primary/15 hover:text-white"
            >
              Lihat Semua Serial TV
            </button>
          ) : null}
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
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-line bg-card text-zinc-300 transition-all duration-150 hover:border-line-strong hover:bg-elevated hover:text-white active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronsLeft className="size-4" />
          </button>

          <button
            type="button"
            disabled={page <= 1}
            onClick={() => handlePageChange(page - 1)}
            aria-label="Halaman sebelumnya"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-line bg-card text-zinc-300 transition-all duration-150 hover:border-line-strong hover:bg-elevated hover:text-white active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40"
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
                'flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border font-mono text-xs font-semibold tabular-nums transition-all duration-150 active:scale-[0.97]',
                num === page
                  ? 'border-indigo-400/35 bg-primary-strong text-white shadow-[0_4px_12px_rgba(38,99,235,0.34)]'
                  : 'border-line bg-card text-zinc-300 hover:border-line-strong hover:bg-elevated hover:text-white'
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
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-line bg-card text-zinc-300 transition-all duration-150 hover:border-line-strong hover:bg-elevated hover:text-white active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronRight className="size-4" />
          </button>

          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => handlePageChange(totalPages)}
            aria-label="Halaman terakhir"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-line bg-card text-zinc-300 transition-all duration-150 hover:border-line-strong hover:bg-elevated hover:text-white active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronsRight className="size-4" />
          </button>
        </nav>
      ) : null}
    </main>
  );
}
