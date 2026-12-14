import { useQuery } from '@tanstack/react-query';
import {
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Film,
  Globe,
  RotateCcw,
  Shapes,
  Tv,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  type ResponsiveOptionItem,
  ResponsiveOptionMenu,
} from '@/components/cms/ResponsiveOptionMenu';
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

const SORT_OPTIONS: { value: CatalogSortOption; label: string; shortLabel: string }[] = [
  { value: 'newest', label: 'Terbaru', shortLabel: 'Terbaru' },
  { value: 'oldest', label: 'Terlama', shortLabel: 'Terlama' },
  { value: 'title_asc', label: 'Judul A–Z', shortLabel: 'A–Z' },
  { value: 'rating_desc', label: 'Rating Tertinggi', shortLabel: 'Rating' },
  { value: 'release_desc', label: 'Tahun Rilis', shortLabel: 'Rilis' },
];

const LANGUAGE_OPTIONS: { value: string; label: string; shortLabel: string; codeTag?: string }[] = [
  { value: 'all', label: 'Semua Bahasa', shortLabel: 'Bahasa' },
  { value: 'id', label: 'Indonesia', shortLabel: 'Indonesia', codeTag: 'ID' },
  { value: 'en', label: 'Inggris', shortLabel: 'Inggris', codeTag: 'EN' },
  { value: 'ko', label: 'Korea', shortLabel: 'Korea', codeTag: 'KO' },
  { value: 'ja', label: 'Jepang', shortLabel: 'Jepang', codeTag: 'JA' },
  { value: 'zh', label: 'Mandarin', shortLabel: 'Mandarin', codeTag: 'ZH' },
];

const MOVIE_CATEGORY_MENU_OPTIONS: ResponsiveOptionItem[] = MOVIE_CATEGORIES.map((cat) => ({
  value: cat.key,
  label: cat.dropdownLabel,
  codeTag: cat.codeTag,
}));

const SERIES_CATEGORY_MENU_OPTIONS: ResponsiveOptionItem[] = SERIES_CATEGORIES.map((cat) => ({
  value: cat.key,
  label: cat.key === 'all' ? 'Semua Kategori' : cat.dropdownLabel,
}));

const SORT_MENU_OPTIONS: ResponsiveOptionItem<CatalogSortOption>[] = SORT_OPTIONS.map((opt) => ({
  value: opt.value,
  label: opt.label,
}));

const LANGUAGE_MENU_OPTIONS: ResponsiveOptionItem[] = LANGUAGE_OPTIONS.map((opt) => ({
  value: opt.value,
  label: opt.label,
  codeTag: opt.codeTag,
}));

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
  const genreMenuOptions = useMemo<ResponsiveOptionItem[]>(
    () => [
      { value: 'all', label: 'Semua Genre' },
      ...mediaGenres.map((g) => ({
        value: String(g.id),
        label: g.name,
      })),
    ],
    [mediaGenres]
  );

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
    setSearchParams(next);
  };

  const handlePageChange = (nextPage: number) => {
    if (nextPage < 1 || nextPage > totalPages || nextPage === page) return;
    updateParams({ page: String(nextPage) });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const filterRailRef = useRef<HTMLDivElement | null>(null);
  const [filterFadeLeft, setFilterFadeLeft] = useState(false);
  const [filterFadeRight, setFilterFadeRight] = useState(false);

  const updateFilterFade = useCallback(() => {
    const el = filterRailRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setFilterFadeLeft(el.scrollLeft > 4);
    setFilterFadeRight(maxScroll - el.scrollLeft > 4);
  }, []);

  useEffect(() => {
    const el = filterRailRef.current;
    if (!el) return;
    updateFilterFade();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateFilterFade) : null;
    ro?.observe(el);
    return () => {
      ro?.disconnect();
    };
  }, [
    mediaType,
    movieCategory,
    seriesCategory,
    sort,
    genre,
    language,
    searchQuery,
    updateFilterFade,
  ]);

  const activeSortOption = SORT_OPTIONS.find((opt) => opt.value === sort) ?? SORT_OPTIONS[0];
  const activeGenreOption = mediaGenres.find((g) => String(g.id) === genre) ?? null;
  const activeLanguageOption =
    LANGUAGE_OPTIONS.find((opt) => opt.value === language) ?? LANGUAGE_OPTIONS[0];

  const isSortFiltered = sort !== 'newest';
  const isGenreFiltered = genre !== 'all';
  const isLanguageFiltered = !categoryLockedLanguage && language !== 'all';
  const hasActiveFilter =
    isMovieCategoryActive ||
    isSeriesCategoryActive ||
    isSortFiltered ||
    isGenreFiltered ||
    isLanguageFiltered ||
    Boolean(searchQuery);

  const handleResetFilters = () => {
    updateParams({ category: null, sort: null, genre: null, lang: null, q: null, page: '1' });
  };

  const filterChipBase =
    'group inline-flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap transition-all duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:ring-offset-1 focus-visible:ring-offset-card focus-visible:outline-none active:scale-[0.98] sm:h-9.5 sm:px-3';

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

      {/* Single-Row 4-Chip Filter Tray (consistent across /movies & /tv, 44px mobile touch targets) */}
      <div className="mb-5 max-w-full overflow-x-clip">
        <div className="relative inline-flex max-w-full overflow-hidden rounded-xl border border-line bg-card p-1">
          <div
            ref={filterRailRef}
            onScroll={updateFilterFade}
            role="toolbar"
            aria-label="Filter dan urutan katalog"
            className="scrollbar-none flex max-w-full flex-nowrap items-center gap-1.5 overflow-x-auto scroll-smooth"
          >
            {mediaType === 'tv' ? (
              <ResponsiveOptionMenu
                title="Kategori Serial"
                value={seriesCategory}
                options={SERIES_CATEGORY_MENU_OPTIONS}
                onValueChange={(next) => updateParams({ category: next, lang: null, page: '1' })}
                contentWidthClass="w-52"
                trigger={
                  <button
                    type="button"
                    aria-label="Filter kategori serial"
                    className={cn(
                      filterChipBase,
                      isSeriesCategoryActive
                        ? 'border-primary/55 bg-[#162442] font-semibold text-indigo-100 hover:border-primary/80 hover:bg-[#1a2c50]'
                        : 'border-transparent bg-elevated text-zinc-200 hover:border-line-strong hover:bg-surface-hover hover:text-white'
                    )}
                  >
                    <Tv
                      className={cn(
                        'size-3.5 shrink-0 transition-colors',
                        isSeriesCategoryActive
                          ? 'text-primary-light'
                          : 'text-zinc-400 group-hover:text-primary-light'
                      )}
                    />
                    <span className="sm:hidden">
                      {isSeriesCategoryActive ? activeSeriesCategory.dropdownLabel : 'Kategori'}
                    </span>
                    <span className="hidden sm:inline">
                      {isSeriesCategoryActive
                        ? activeSeriesCategory.dropdownLabel
                        : 'Semua Kategori'}
                    </span>
                    <ChevronDown
                      className={cn(
                        'size-3.5 shrink-0 transition-transform duration-150 group-data-[state=open]:rotate-180',
                        isSeriesCategoryActive ? 'text-indigo-200' : 'text-zinc-500'
                      )}
                    />
                  </button>
                }
              />
            ) : (
              <ResponsiveOptionMenu
                title="Kategori Film"
                value={movieCategory}
                options={MOVIE_CATEGORY_MENU_OPTIONS}
                onValueChange={(next) => {
                  const nextCfg = getMovieCategoryConfig(parseMovieCategory(next));
                  updateParams({
                    category: next,
                    lang: nextCfg.originalLanguage ? null : rawLanguage,
                    page: '1',
                  });
                }}
                contentWidthClass="w-60"
                trigger={
                  <button
                    type="button"
                    aria-label="Filter kategori film"
                    className={cn(
                      filterChipBase,
                      isMovieCategoryActive
                        ? 'border-primary/55 bg-[#162442] font-semibold text-indigo-100 hover:border-primary/80 hover:bg-[#1a2c50]'
                        : 'border-transparent bg-elevated text-zinc-200 hover:border-line-strong hover:bg-surface-hover hover:text-white'
                    )}
                  >
                    <Film
                      className={cn(
                        'size-3.5 shrink-0 transition-colors',
                        isMovieCategoryActive
                          ? 'text-primary-light'
                          : 'text-zinc-400 group-hover:text-primary-light'
                      )}
                    />
                    <span className="sm:hidden">{activeMovieCategory.shortLabel}</span>
                    <span className="hidden sm:inline">{activeMovieCategory.dropdownLabel}</span>
                    <ChevronDown
                      className={cn(
                        'size-3.5 shrink-0 transition-transform duration-150 group-data-[state=open]:rotate-180',
                        isMovieCategoryActive ? 'text-indigo-200' : 'text-zinc-500'
                      )}
                    />
                  </button>
                }
              />
            )}

            <ResponsiveOptionMenu
              title="Urutkan Katalog"
              value={sort}
              options={SORT_MENU_OPTIONS}
              onValueChange={(next) => updateParams({ sort: next, page: '1' })}
              contentWidthClass="w-52"
              trigger={
                <button
                  type="button"
                  aria-label="Urutkan katalog"
                  className={cn(
                    filterChipBase,
                    isSortFiltered
                      ? 'border-primary/55 bg-[#162442] font-semibold text-indigo-100 hover:border-primary/80 hover:bg-[#1a2c50]'
                      : 'border-transparent bg-elevated text-zinc-200 hover:border-line-strong hover:bg-surface-hover hover:text-white'
                  )}
                >
                  <ArrowUpDown
                    className={cn(
                      'size-3.5 shrink-0 transition-colors',
                      isSortFiltered
                        ? 'text-primary-light'
                        : 'text-zinc-400 group-hover:text-primary-light'
                    )}
                  />
                  <span className="sm:hidden">{activeSortOption.shortLabel}</span>
                  <span className="hidden sm:inline">{activeSortOption.label}</span>
                  <ChevronDown
                    className={cn(
                      'size-3.5 shrink-0 transition-transform duration-150 group-data-[state=open]:rotate-180',
                      isSortFiltered ? 'text-indigo-200' : 'text-zinc-500'
                    )}
                  />
                </button>
              }
            />

            <ResponsiveOptionMenu
              title="Pilih Genre"
              value={genre}
              options={genreMenuOptions}
              onValueChange={(next) => updateParams({ genre: next, page: '1' })}
              contentWidthClass="w-56"
              trigger={
                <button
                  type="button"
                  aria-label="Filter genre"
                  className={cn(
                    filterChipBase,
                    isGenreFiltered
                      ? 'border-primary/55 bg-[#162442] font-semibold text-indigo-100 hover:border-primary/80 hover:bg-[#1a2c50]'
                      : 'border-transparent bg-elevated text-zinc-200 hover:border-line-strong hover:bg-surface-hover hover:text-white'
                  )}
                >
                  <Shapes
                    className={cn(
                      'size-3.5 shrink-0 transition-colors',
                      isGenreFiltered
                        ? 'text-primary-light'
                        : 'text-zinc-400 group-hover:text-primary-light'
                    )}
                  />
                  <span className="sm:hidden">
                    {activeGenreOption ? activeGenreOption.name : 'Genre'}
                  </span>
                  <span className="hidden sm:inline">
                    {activeGenreOption ? activeGenreOption.name : 'Semua Genre'}
                  </span>
                  <ChevronDown
                    className={cn(
                      'size-3.5 shrink-0 transition-transform duration-150 group-data-[state=open]:rotate-180',
                      isGenreFiltered ? 'text-indigo-200' : 'text-zinc-500'
                    )}
                  />
                </button>
              }
            />

            <ResponsiveOptionMenu
              title="Pilih Bahasa / Negara"
              value={language}
              options={LANGUAGE_MENU_OPTIONS}
              onValueChange={(next) =>
                updateParams({
                  lang: next,
                  category: categoryLockedLanguage ? null : rawCategoryParam,
                  page: '1',
                })
              }
              contentWidthClass="w-52"
              trigger={
                <button
                  type="button"
                  aria-label="Filter bahasa atau negara"
                  className={cn(
                    filterChipBase,
                    isLanguageFiltered
                      ? 'border-primary/55 bg-[#162442] font-semibold text-indigo-100 hover:border-primary/80 hover:bg-[#1a2c50]'
                      : 'border-transparent bg-elevated text-zinc-200 hover:border-line-strong hover:bg-surface-hover hover:text-white'
                  )}
                >
                  <Globe
                    className={cn(
                      'size-3.5 shrink-0 transition-colors',
                      isLanguageFiltered
                        ? 'text-primary-light'
                        : 'text-zinc-400 group-hover:text-primary-light'
                    )}
                  />
                  <span className="sm:hidden">{activeLanguageOption.shortLabel}</span>
                  <span className="hidden sm:inline">{activeLanguageOption.label}</span>
                  <ChevronDown
                    className={cn(
                      'size-3.5 shrink-0 transition-transform duration-150 group-data-[state=open]:rotate-180',
                      isLanguageFiltered ? 'text-indigo-200' : 'text-zinc-500'
                    )}
                  />
                </button>
              }
            />

            {searchQuery ? (
              <button
                type="button"
                onClick={() => updateParams({ q: null, page: '1' })}
                className={cn(
                  filterChipBase,
                  'border-primary/55 bg-[#162442] font-semibold text-indigo-100 hover:border-primary/80 hover:bg-[#1a2c50]'
                )}
              >
                <span className="max-w-36 truncate sm:max-w-52">&ldquo;{searchQuery}&rdquo;</span>
                <X className="size-3.5 shrink-0 text-indigo-200" />
              </button>
            ) : null}

            {hasActiveFilter ? (
              <button
                type="button"
                onClick={handleResetFilters}
                aria-label="Reset semua filter"
                title="Reset filter"
                className="inline-flex h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-transparent bg-surface-hover px-2.5 text-xs font-medium text-zinc-300 transition-all duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-line-strong hover:bg-zinc-700 hover:text-white focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:outline-none active:scale-[0.97] sm:h-9.5 sm:px-3"
              >
                <RotateCcw className="size-3.5 shrink-0" />
                <span className="hidden sm:inline">Reset</span>
              </button>
            ) : null}
          </div>

          {filterFadeLeft ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-1 left-1 w-6 rounded-l-lg bg-linear-to-r from-card via-card/85 to-transparent"
            />
          ) : null}
          {filterFadeRight ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-1 right-1 w-8 rounded-r-lg bg-linear-to-l from-card via-card/85 to-transparent"
            />
          ) : null}
        </div>
      </div>
      {isLoading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 md:gap-x-5 md:gap-y-6 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7">
          {Array.from({ length: 14 }).map((_, idx) => (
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
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 md:gap-x-5 md:gap-y-6 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7">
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
