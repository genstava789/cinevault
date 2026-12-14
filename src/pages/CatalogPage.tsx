import { useQuery } from '@tanstack/react-query';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  RotateCcw,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { MovieCardSkeleton } from '@/components/DetailSkeleton';
import { MovieCard } from '@/components/MovieCard';
import { fetchPublicPosts, postRecordToCard } from '@/lib/api';
import {
  getMovieCategoryConfig,
  MOVIE_CATEGORIES,
  parseMovieCategory,
} from '@/lib/movieCategories';
import { SITE_NAME, usePageSeo } from '@/lib/seo';
import {
  getSeriesCategoryConfig,
  parseSeriesCategory,
  SERIES_CATEGORIES,
} from '@/lib/seriesCategories';
import {
  type CatalogSortOption,
  fetchDiscoverByType,
  fetchMovieGenreIdsMap,
  fetchTvGenreIdsMap,
  filterCmsMoviesByCategory,
  filterJapaneseCmsSeries,
  getGenresByMediaType,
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

const LANGUAGE_OPTIONS: { value: string; label: string; pillLabel: string }[] = [
  { value: 'all', label: 'Semua Bahasa', pillLabel: 'Semua' },
  { value: 'id', label: 'Indonesia', pillLabel: 'Indonesia' },
  { value: 'en', label: 'Inggris', pillLabel: 'Inggris' },
  { value: 'ko', label: 'Korea', pillLabel: 'Korea' },
  { value: 'ja', label: 'Jepang', pillLabel: 'Jepang' },
  { value: 'zh', label: 'Mandarin', pillLabel: 'Mandarin' },
];

const DESKTOP_SIDEBAR_QUERY = '(min-width: 1024px)';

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
  const rawCategoryKey = `${rawCategoryParam ?? ''}`;
  const movieCategory = mediaType === 'movie' ? parseMovieCategory(rawCategoryKey) : 'all';
  const activeMovieCategory = getMovieCategoryConfig(movieCategory);
  const isMovieCategoryActive = mediaType === 'movie' && movieCategory !== 'all';

  const seriesCategory = mediaType === 'tv' ? parseSeriesCategory(rawCategoryKey) : 'all';
  const activeSeriesCategory = getSeriesCategoryConfig(seriesCategory);
  const isSeriesCategoryActive = mediaType === 'tv' && seriesCategory !== 'all';

  const mediaGenres = useMemo(() => getGenresByMediaType(mediaType), [mediaType]);

  const genre = searchParams.get('genre')?.trim() || 'all';
  const rawLanguage = searchParams.get('lang')?.trim() || 'all';
  const categoryLockedLanguage = isSeriesCategoryActive
    ? activeSeriesCategory.originalLanguage
    : isMovieCategoryActive
      ? activeMovieCategory.originalLanguage
      : null;
  const language = `${categoryLockedLanguage ?? rawLanguage}`;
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
  const isAnimeMovieCategory = isMovieCategoryActive && movieCategory === 'anime_movie';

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

  const animeMovieCmsTmdbIds = useMemo(
    () =>
      isAnimeMovieCategory
        ? rawCmsCards
            .filter(
              (item) =>
                item.mediaType === 'movie' && item.originalLanguage?.trim().toLowerCase() === 'ja'
            )
            .map((item) => item.tmdbId)
            .filter((id) => Number.isInteger(id) && id > 0)
        : [],
    [isAnimeMovieCategory, rawCmsCards]
  );
  const animeMovieCmsTmdbIdsKey = animeMovieCmsTmdbIds.join(',');

  const animeMovieCmsGenresQuery = useQuery({
    queryKey: ['tmdb', 'movie-genre-ids', animeMovieCmsTmdbIdsKey],
    queryFn: () => fetchMovieGenreIdsMap(animeMovieCmsTmdbIds),
    enabled: isAnimeMovieCategory && animeMovieCmsTmdbIds.length > 0,
    staleTime: 24 * 60 * 60 * 1000,
  });

  const isResolvingJapaneseGenres =
    (isJapaneseSeriesCategory &&
      japaneseCmsTmdbIds.length > 0 &&
      japaneseCmsGenresQuery.isLoading) ||
    (isAnimeMovieCategory && animeMovieCmsTmdbIds.length > 0 && animeMovieCmsGenresQuery.isLoading);

  const japaneseCmsGenreMap = japaneseCmsGenresQuery.data;
  const animeMovieCmsGenreMap = animeMovieCmsGenresQuery.data;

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
    const resolvedMovieCategory =
      mediaType === 'movie' ? parseMovieCategory(rawCategoryKey) : 'all';
    const resolvedMovieConfig = getMovieCategoryConfig(resolvedMovieCategory);
    if (resolvedMovieCategory !== 'all') {
      cards = filterCmsMoviesByCategory(cards, resolvedMovieCategory, animeMovieCmsGenreMap ?? {});
    }
    if (genre !== 'all') {
      const selectedGenre = mediaGenres.find((g) => String(g.id) === genre);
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
    if (
      resolvedMovieCategory !== 'all' &&
      resolvedMovieConfig.defaultDiscoverSort === 'vote_average.desc'
    ) {
      return [...cards].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
    }
    return [...cards].sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
  }, [
    rawCmsCards,
    mediaType,
    rawCategoryKey,
    language,
    isJdramaCategory,
    isAnimeCategory,
    japaneseCmsGenreMap,
    animeMovieCmsGenreMap,
    genre,
    mediaGenres,
    sort,
  ]);

  // Search mode via ?q=
  const tmdbSearchQuery = useQuery({
    queryKey: ['catalog-search-tmdb', mediaType, searchQuery],
    queryFn: () => searchTmdb(searchQuery, mediaType),
    enabled: Boolean(searchQuery),
    staleTime: 5 * 60_000,
  });

  // Full TMDB Discover catalog whenever CMS < 10 items, genre/movie category active, or page > 1
  const needsTmdbDiscover =
    !searchQuery &&
    (page > 1 ||
      genre !== 'all' ||
      isMovieCategoryActive ||
      (!cmsQuery.isLoading && !isResolvingJapaneseGenres && cmsFiltered.length < 10));

  const tmdbDiscoverQuery = useQuery({
    queryKey: [
      'catalog-discover',
      mediaType,
      movieCategory,
      seriesCategory,
      sort,
      language,
      genre,
      page,
    ],
    queryFn: () =>
      fetchDiscoverByType(mediaType, {
        sort,
        language,
        genre,
        movieCategory,
        seriesCategory,
        page,
      }),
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
    : isMovieCategoryActive
      ? activeMovieCategory.catalogHeading
      : mediaType === 'tv'
        ? 'Serial TV'
        : 'Film';
  const canonicalQuery = new URLSearchParams();
  if (isSeriesCategoryActive) canonicalQuery.set('category', seriesCategory);
  if (isMovieCategoryActive) canonicalQuery.set('category', movieCategory);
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
      : isMovieCategoryActive
        ? `Jelajahi katalog ${activeMovieCategory.catalogHeading} pilihan kualitas HD dengan sinopsis lengkap di ${SITE_NAME}.`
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
    setSearchParams(next, { preventScrollReset: true });
  };

  const handlePageChange = (nextPage: number) => {
    if (nextPage < 1 || nextPage > totalPages || nextPage === page) return;
    updateParams({ page: String(nextPage) });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const [sortOpen, setSortOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(DESKTOP_SIDEBAR_QUERY).matches
      : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(DESKTOP_SIDEBAR_QUERY);
    const handleViewportChange = (event: MediaQueryListEvent) => {
      setFilterOpen(event.matches);
    };
    mq.addEventListener('change', handleViewportChange);
    return () => {
      mq.removeEventListener('change', handleViewportChange);
    };
  }, []);

  const activeSortOption = SORT_OPTIONS.find((opt) => opt.value === sort) ?? SORT_OPTIONS[0];
  const activeGenreOption = mediaGenres.find((g) => String(g.id) === genre) ?? null;
  const activeLanguageOption =
    LANGUAGE_OPTIONS.find((opt) => opt.value === language) ?? LANGUAGE_OPTIONS[0];

  const isSortFiltered = sort !== 'newest';
  const isGenreFiltered = genre !== 'all';
  const isLanguageFiltered = !categoryLockedLanguage && language !== 'all';
  const activeFilterCount =
    (isMovieCategoryActive || isSeriesCategoryActive ? 1 : 0) +
    (isGenreFiltered ? 1 : 0) +
    (isLanguageFiltered ? 1 : 0);
  const hasActiveFilter = activeFilterCount > 0 || isSortFiltered || Boolean(searchQuery);

  const handleResetFilters = () => {
    updateParams({ category: null, sort: null, genre: null, lang: null, q: null, page: '1' });
  };

  const handleSelectSort = (nextSort: CatalogSortOption) => {
    updateParams({ sort: nextSort, page: '1' });
    if (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      !window.matchMedia(DESKTOP_SIDEBAR_QUERY).matches
    ) {
      setSortOpen(false);
    }
  };

  return (
    <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 pt-18 pb-10 sm:px-6 md:px-10 md:pt-24 lg:px-14">
      {/* Page heading */}
      <div className="mb-4 md:mb-6">
        <p className="eyebrow">
          {isSeriesCategoryActive
            ? 'Katalog • Serial TV'
            : isMovieCategoryActive
              ? 'Katalog • Film'
              : 'Katalog'}
        </p>
        <h1 className="mt-1.5 text-[2rem] leading-[1.06] font-semibold tracking-[-0.03em] text-foreground md:text-5xl">
          {typeLabel}
        </h1>
      </div>

      {/* Responsive Browse Layout: Stacked Collapsible Cards on Mobile + Sticky Sidebar on Desktop */}
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:gap-7">
        <aside
          aria-label="Filter dan urutan katalog"
          className="scrollbar-none w-full space-y-3 lg:sticky lg:top-22 lg:max-h-[calc(100dvh-6.5rem)] lg:w-[272px] lg:shrink-0 lg:overflow-y-auto"
        >
          {/* Card 1: Collapsible Sort Card */}
          <section className="overflow-hidden rounded-xl border border-line bg-card transition-colors">
            <button
              type="button"
              aria-expanded={sortOpen}
              aria-controls="catalog-sort-panel"
              onClick={() => setSortOpen((prev) => !prev)}
              className="flex min-h-12 w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-elevated/60 focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:outline-none focus-visible:ring-inset"
            >
              <span className="text-sm font-semibold tracking-[-0.01em] text-foreground">
                Urutkan
              </span>
              <span className="inline-flex items-center gap-2">
                <span
                  className={cn(
                    'text-xs font-medium',
                    isSortFiltered ? 'text-primary-light' : 'text-muted-foreground'
                  )}
                >
                  {activeSortOption.label}
                </span>
                <ChevronDown
                  className={cn(
                    'size-4 shrink-0 text-muted-foreground transition-transform duration-150',
                    sortOpen && 'rotate-180 text-foreground'
                  )}
                />
              </span>
            </button>

            {sortOpen ? (
              <div id="catalog-sort-panel" className="border-t border-line px-3 py-3">
                <p className="px-1.5 pb-2 text-xs font-medium text-muted-foreground">
                  Urutkan hasil berdasarkan
                </p>
                <div role="radiogroup" aria-label="Urutkan katalog" className="space-y-1">
                  {SORT_OPTIONS.map((opt) => {
                    const selected = sort === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => handleSelectSort(opt.value)}
                        className={cn(
                          'flex min-h-9.5 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-all duration-150 focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:outline-none',
                          selected
                            ? 'border-primary/50 bg-[#162442] font-semibold text-indigo-100'
                            : 'border-transparent text-zinc-300 hover:bg-nav-hover hover:text-white'
                        )}
                      >
                        <span>{opt.label}</span>
                        {selected ? (
                          <Check className="size-3.5 shrink-0 text-primary-light" />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </section>

          {/* Card 2: Collapsible TMDB-Style Multi-Section Filter Card */}
          <section
            className={cn(
              'overflow-hidden rounded-xl border bg-card transition-colors',
              activeFilterCount > 0 ? 'border-primary/45' : 'border-line'
            )}
          >
            <button
              type="button"
              aria-expanded={filterOpen}
              aria-controls="catalog-filter-panel"
              onClick={() => setFilterOpen((prev) => !prev)}
              className="flex min-h-12 w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-elevated/60 focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:outline-none focus-visible:ring-inset"
            >
              <span className="inline-flex items-center gap-2">
                <span className="text-sm font-semibold tracking-[-0.01em] text-foreground">
                  Filter
                </span>
                {activeFilterCount > 0 ? (
                  <span className="rounded-full border border-primary/45 bg-[#162442] px-2 py-0.5 font-mono text-[10px] leading-none font-semibold text-primary-light tabular-nums">
                    {activeFilterCount} aktif
                  </span>
                ) : null}
              </span>
              <ChevronDown
                className={cn(
                  'size-4 shrink-0 transition-transform duration-150',
                  filterOpen
                    ? 'rotate-180 text-foreground'
                    : activeFilterCount > 0
                      ? 'text-primary-light'
                      : 'text-muted-foreground'
                )}
              />
            </button>

            {filterOpen ? (
              <div id="catalog-filter-panel" className="divide-y divide-line border-t border-line">
                {/* Section 1: Kategori (Radio list — TMDB Show Me style) */}
                <div className="px-4 py-3.5">
                  <p className="mb-2.5 text-xs font-medium text-muted-foreground">Kategori</p>
                  {mediaType === 'tv' ? (
                    <div role="radiogroup" aria-label="Kategori serial TV" className="space-y-0.5">
                      {SERIES_CATEGORIES.map((cat) => {
                        const selected = seriesCategory === cat.key;
                        const label = cat.key === 'all' ? 'Semua Kategori' : cat.dropdownLabel;
                        const codeTag = cat.originalLanguage
                          ? cat.originalLanguage.toUpperCase()
                          : undefined;
                        return (
                          <button
                            key={cat.key}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            onClick={() =>
                              updateParams({ category: cat.key, lang: null, page: '1' })
                            }
                            className="flex min-h-9.5 w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-nav-hover/70 focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:outline-none"
                          >
                            <span className="flex min-w-0 items-center gap-2.5">
                              <span
                                aria-hidden="true"
                                className={cn(
                                  'grid size-4 shrink-0 place-items-center rounded-full border transition-colors',
                                  selected
                                    ? 'border-primary-light bg-primary-strong'
                                    : 'border-line-strong bg-background'
                                )}
                              >
                                {selected ? (
                                  <span className="size-1.5 rounded-full bg-white" />
                                ) : null}
                              </span>
                              <span
                                className={cn(
                                  'truncate text-[13px]',
                                  selected ? 'font-semibold text-white' : 'text-zinc-300'
                                )}
                              >
                                {label}
                              </span>
                            </span>
                            {codeTag ? (
                              <span
                                className={cn(
                                  'shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] leading-none font-semibold',
                                  selected
                                    ? 'border border-primary/45 bg-[#162442] text-primary-light'
                                    : 'bg-elevated text-zinc-400'
                                )}
                              >
                                {codeTag}
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div role="radiogroup" aria-label="Kategori film" className="space-y-0.5">
                      {MOVIE_CATEGORIES.map((cat) => {
                        const selected = movieCategory === cat.key;
                        return (
                          <button
                            key={cat.key}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            onClick={() =>
                              updateParams({
                                category: cat.key,
                                lang: cat.originalLanguage ? null : rawLanguage,
                                page: '1',
                              })
                            }
                            className="flex min-h-9.5 w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-nav-hover/70 focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:outline-none"
                          >
                            <span className="flex min-w-0 items-center gap-2.5">
                              <span
                                aria-hidden="true"
                                className={cn(
                                  'grid size-4 shrink-0 place-items-center rounded-full border transition-colors',
                                  selected
                                    ? 'border-primary-light bg-primary-strong'
                                    : 'border-line-strong bg-background'
                                )}
                              >
                                {selected ? (
                                  <span className="size-1.5 rounded-full bg-white" />
                                ) : null}
                              </span>
                              <span
                                className={cn(
                                  'truncate text-[13px]',
                                  selected ? 'font-semibold text-white' : 'text-zinc-300'
                                )}
                              >
                                {cat.dropdownLabel}
                              </span>
                            </span>
                            {cat.codeTag ? (
                              <span
                                className={cn(
                                  'shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] leading-none font-semibold',
                                  selected
                                    ? 'border border-primary/45 bg-[#162442] text-primary-light'
                                    : 'bg-elevated text-zinc-400'
                                )}
                              >
                                {cat.codeTag}
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Section 2: Bahasa / Negara (Wrapped pills — zero horizontal scroll) */}
                <div className="px-4 py-3.5">
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-muted-foreground">Bahasa / Negara</p>
                    {isLanguageFiltered ? (
                      <button
                        type="button"
                        onClick={() => updateParams({ lang: null, page: '1' })}
                        className="cursor-pointer text-[11px] font-medium text-primary-light transition-colors hover:text-white"
                      >
                        Reset
                      </button>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {LANGUAGE_OPTIONS.map((opt) => {
                      const selected = language === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={selected}
                          onClick={() =>
                            updateParams({
                              lang: opt.value,
                              category: categoryLockedLanguage ? null : rawCategoryParam,
                              page: '1',
                            })
                          }
                          className={cn(
                            'inline-flex min-h-8.5 cursor-pointer items-center rounded-full border px-3 py-1 text-xs font-medium transition-all duration-150 focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:outline-none active:scale-[0.97]',
                            selected
                              ? 'border-primary-light/70 bg-primary-strong font-semibold text-white shadow-[0_2px_10px_rgba(38,99,235,0.34)]'
                              : 'border-line-strong bg-background/60 text-zinc-300 hover:border-primary/50 hover:bg-primary/10 hover:text-white'
                          )}
                        >
                          {opt.pillLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Section 3: Genre (Wrapped TMDB-style pill cloud — zero horizontal scroll) */}
                <div className="px-4 py-3.5">
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-muted-foreground">Genre</p>
                    {isGenreFiltered ? (
                      <button
                        type="button"
                        onClick={() => updateParams({ genre: null, page: '1' })}
                        className="cursor-pointer text-[11px] font-medium text-primary-light transition-colors hover:text-white"
                      >
                        Reset
                      </button>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {mediaGenres.map((g) => {
                      const selected = genre === String(g.id);
                      return (
                        <button
                          key={g.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() =>
                            updateParams({
                              genre: selected ? null : String(g.id),
                              page: '1',
                            })
                          }
                          className={cn(
                            'inline-flex min-h-8.5 cursor-pointer items-center rounded-full border px-3 py-1 text-xs font-medium transition-all duration-150 focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:outline-none active:scale-[0.97]',
                            selected
                              ? 'border-primary-light/70 bg-primary-strong font-semibold text-white shadow-[0_2px_10px_rgba(38,99,235,0.34)]'
                              : 'border-line-strong bg-background/60 text-zinc-300 hover:border-primary/50 hover:bg-primary/10 hover:text-white'
                          )}
                        >
                          {g.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Footer Actions (Mobile: Reset + Lihat Hasil; Desktop: Reset Semua Filter when active) */}
                <div className={cn('px-4 py-3.5', !hasActiveFilter && 'lg:hidden')}>
                  <div className="flex items-center gap-2 lg:hidden">
                    {hasActiveFilter ? (
                      <button
                        type="button"
                        onClick={handleResetFilters}
                        className="inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-elevated px-3.5 text-xs font-medium text-zinc-200 transition-colors hover:border-primary/50 hover:bg-surface-hover hover:text-white focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:outline-none active:scale-[0.98]"
                      >
                        <RotateCcw className="size-3.5" />
                        <span>Reset</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => {
                        setFilterOpen(false);
                        if (typeof window !== 'undefined' && window.scrollY > 140) {
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }
                      }}
                      className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center rounded-lg bg-primary-strong px-4 text-xs font-semibold text-white shadow-[0_4px_14px_rgba(38,99,235,0.34)] transition-all hover:bg-primary focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:outline-none active:scale-[0.98]"
                    >
                      Lihat Hasil
                    </button>
                  </div>

                  {hasActiveFilter ? (
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="hidden h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-elevated px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-primary/50 hover:bg-surface-hover hover:text-white focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:outline-none active:scale-[0.98] lg:inline-flex"
                    >
                      <RotateCcw className="size-3.5" />
                      <span>Reset Semua Filter</span>
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </section>
        </aside>

        {/* Main Content Column: Wrapped Active Filter Tags + Poster Grid + Pagination */}
        <div className="min-w-0 flex-1">
          {hasActiveFilter ? (
            <div className="mb-4 flex flex-wrap items-center gap-2">
              {isSeriesCategoryActive ? (
                <button
                  type="button"
                  onClick={() => updateParams({ category: null, lang: null, page: '1' })}
                  className="inline-flex h-7.5 cursor-pointer items-center gap-1.5 rounded-full border border-primary/45 bg-[#162442] px-3 text-xs font-medium text-indigo-100 transition-colors hover:border-primary/80 hover:bg-[#1a2c50]"
                >
                  <span>{activeSeriesCategory.dropdownLabel}</span>
                  <X className="size-3 text-indigo-200" />
                </button>
              ) : null}
              {isMovieCategoryActive ? (
                <button
                  type="button"
                  onClick={() => updateParams({ category: null, lang: null, page: '1' })}
                  className="inline-flex h-7.5 cursor-pointer items-center gap-1.5 rounded-full border border-primary/45 bg-[#162442] px-3 text-xs font-medium text-indigo-100 transition-colors hover:border-primary/80 hover:bg-[#1a2c50]"
                >
                  <span>{activeMovieCategory.dropdownLabel}</span>
                  <X className="size-3 text-indigo-200" />
                </button>
              ) : null}
              {isGenreFiltered && activeGenreOption ? (
                <button
                  type="button"
                  onClick={() => updateParams({ genre: null, page: '1' })}
                  className="inline-flex h-7.5 cursor-pointer items-center gap-1.5 rounded-full border border-primary/45 bg-[#162442] px-3 text-xs font-medium text-indigo-100 transition-colors hover:border-primary/80 hover:bg-[#1a2c50]"
                >
                  <span>{activeGenreOption.name}</span>
                  <X className="size-3 text-indigo-200" />
                </button>
              ) : null}
              {isLanguageFiltered ? (
                <button
                  type="button"
                  onClick={() => updateParams({ lang: null, page: '1' })}
                  className="inline-flex h-7.5 cursor-pointer items-center gap-1.5 rounded-full border border-primary/45 bg-[#162442] px-3 text-xs font-medium text-indigo-100 transition-colors hover:border-primary/80 hover:bg-[#1a2c50]"
                >
                  <span>{activeLanguageOption.label}</span>
                  <X className="size-3 text-indigo-200" />
                </button>
              ) : null}
              {isSortFiltered ? (
                <button
                  type="button"
                  onClick={() => updateParams({ sort: null, page: '1' })}
                  className="inline-flex h-7.5 cursor-pointer items-center gap-1.5 rounded-full border border-primary/45 bg-[#162442] px-3 text-xs font-medium text-indigo-100 transition-colors hover:border-primary/80 hover:bg-[#1a2c50]"
                >
                  <span>Urut: {activeSortOption.label}</span>
                  <X className="size-3 text-indigo-200" />
                </button>
              ) : null}
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => updateParams({ q: null, page: '1' })}
                  className="inline-flex h-7.5 cursor-pointer items-center gap-1.5 rounded-full border border-primary/45 bg-[#162442] px-3 text-xs font-medium text-indigo-100 transition-colors hover:border-primary/80 hover:bg-[#1a2c50]"
                >
                  <span className="max-w-44 truncate">&ldquo;{searchQuery}&rdquo;</span>
                  <X className="size-3 text-indigo-200" />
                </button>
              ) : null}
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-full px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-elevated hover:text-white"
              >
                <RotateCcw className="size-3" />
                <span>Reset</span>
              </button>
            </div>
          ) : null}

          {isLoading ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 md:gap-x-5 md:gap-y-6 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
              {Array.from({ length: 12 }).map((_, idx) => (
                <MovieCardSkeleton key={idx} />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-line bg-card p-8 text-center sm:p-10">
              <p className="text-sm font-medium text-zinc-200">
                {isSeriesCategoryActive
                  ? activeSeriesCategory.emptyMessage
                  : isMovieCategoryActive
                    ? activeMovieCategory.emptyMessage
                    : 'Tidak ada judul untuk filter ini'}
              </p>
              {hasActiveFilter ? (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="cursor-pointer rounded-lg border border-line-strong bg-elevated px-3.5 py-2 text-xs font-medium text-zinc-200 transition-colors hover:border-primary/50 hover:bg-surface-hover hover:text-white"
                >
                  {mediaType === 'tv' ? 'Lihat Semua Serial TV' : 'Lihat Semua Film'}
                </button>
              ) : null}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 md:gap-x-5 md:gap-y-6 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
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
        </div>
      </div>
    </main>
  );
}
