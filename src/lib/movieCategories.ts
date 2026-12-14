export type MovieCategoryKey =
  | 'all'
  | 'western'
  | 'oscar'
  | 'box_office'
  | 'indonesia'
  | 'korea'
  | 'anime_movie'
  | 'classic';

export interface MovieCategoryConfig {
  key: MovieCategoryKey;
  /** Label shown inside the dropdown / bottom-sheet option list */
  dropdownLabel: string;
  /** Compact label shown on mobile trigger chip */
  shortLabel: string;
  /** Heading & SEO title label on the /movies catalog page */
  catalogHeading: string;
  /** Optional short badge tag shown in option menu */
  codeTag?: string;
  /** Original ISO-639-1 language code used for CMS & TMDB filtering (null = any language) */
  originalLanguage: 'en' | 'id' | 'ko' | 'ja' | null;
  /** Optional TMDB with_origin_country filter (pipe-separated ISO-3166-1 codes) */
  withOriginCountry?: string;
  /** Optional TMDB with_genres parameter */
  withGenres?: string;
  /** Optional TMDB without_genres parameter */
  withoutGenres?: string;
  /** Minimum TMDB vote_average threshold */
  minRating?: number;
  /** Minimum TMDB vote_count threshold */
  minVoteCount?: number;
  /** Upper bound for primary_release_date (YYYY-MM-DD) */
  releaseDateLte?: string;
  /** Default TMDB discover sort_by when user keeps default sort='newest' */
  defaultDiscoverSort?: 'popularity.desc' | 'vote_average.desc' | 'revenue.desc';
  /** Empty-state description when neither CMS nor TMDB returns items */
  emptyMessage: string;
}

export const MOVIE_CATEGORIES: readonly MovieCategoryConfig[] = [
  {
    key: 'all',
    dropdownLabel: 'Semua Kategori',
    shortLabel: 'Kategori',
    catalogHeading: 'Film',
    originalLanguage: null,
    emptyMessage: 'Belum ada film yang tersedia untuk filter ini.',
  },
  {
    key: 'western',
    dropdownLabel: 'Western',
    shortLabel: 'Western',
    catalogHeading: 'Film Western',
    codeTag: 'HOLLYWOOD',
    originalLanguage: 'en',
    withOriginCountry: 'US|GB|CA|AU|NZ',
    emptyMessage: 'Belum ada film Western yang tersedia untuk filter ini.',
  },
  {
    key: 'oscar',
    dropdownLabel: 'Oscar Movie',
    shortLabel: 'Oscar',
    catalogHeading: 'Oscar Movie',
    codeTag: 'AWARD',
    originalLanguage: null,
    minRating: 7.6,
    minVoteCount: 4000,
    defaultDiscoverSort: 'vote_average.desc',
    emptyMessage: 'Belum ada film peraih penghargaan / Oscar untuk filter ini.',
  },
  {
    key: 'box_office',
    dropdownLabel: 'Box Office',
    shortLabel: 'Box Office',
    catalogHeading: 'Film Box Office',
    codeTag: 'TOP',
    originalLanguage: null,
    minVoteCount: 2000,
    defaultDiscoverSort: 'revenue.desc',
    emptyMessage: 'Belum ada film Box Office yang tersedia untuk filter ini.',
  },
  {
    key: 'indonesia',
    dropdownLabel: 'Film Indonesia',
    shortLabel: 'Indonesia',
    catalogHeading: 'Film Indonesia',
    codeTag: 'ID',
    originalLanguage: 'id',
    emptyMessage: 'Belum ada film Indonesia yang tersedia untuk filter ini.',
  },
  {
    key: 'korea',
    dropdownLabel: 'Film Korea',
    shortLabel: 'Korea',
    catalogHeading: 'Film Korea',
    codeTag: 'KO',
    originalLanguage: 'ko',
    emptyMessage: 'Belum ada film Korea yang tersedia untuk filter ini.',
  },
  {
    key: 'anime_movie',
    dropdownLabel: 'Anime Movie',
    shortLabel: 'Anime',
    catalogHeading: 'Anime Movie',
    codeTag: 'JA',
    originalLanguage: 'ja',
    withGenres: '16',
    emptyMessage: 'Belum ada film Anime yang tersedia untuk filter ini.',
  },
  {
    key: 'classic',
    dropdownLabel: 'Film Klasik (< 2000)',
    shortLabel: 'Klasik',
    catalogHeading: 'Film Klasik',
    codeTag: 'CLASSIC',
    originalLanguage: null,
    releaseDateLte: '1999-12-31',
    minRating: 7.2,
    minVoteCount: 800,
    defaultDiscoverSort: 'vote_average.desc',
    emptyMessage: 'Belum ada film klasik yang tersedia untuk filter ini.',
  },
] as const;

export const MOVIE_CATEGORY_MAP: Record<MovieCategoryKey, MovieCategoryConfig> = {
  all: MOVIE_CATEGORIES[0],
  western: MOVIE_CATEGORIES[1],
  oscar: MOVIE_CATEGORIES[2],
  box_office: MOVIE_CATEGORIES[3],
  indonesia: MOVIE_CATEGORIES[4],
  korea: MOVIE_CATEGORIES[5],
  anime_movie: MOVIE_CATEGORIES[6],
  classic: MOVIE_CATEGORIES[7],
};

export function parseMovieCategory(raw: string | null | undefined): MovieCategoryKey {
  const normalized = raw?.trim().toLowerCase();
  if (
    normalized === 'western' ||
    normalized === 'oscar' ||
    normalized === 'box_office' ||
    normalized === 'indonesia' ||
    normalized === 'korea' ||
    normalized === 'anime_movie' ||
    normalized === 'classic'
  ) {
    return normalized;
  }
  return 'all';
}

export function getMovieCategoryConfig(key: MovieCategoryKey): MovieCategoryConfig {
  return MOVIE_CATEGORY_MAP[key];
}
