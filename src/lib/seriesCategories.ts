export type SeriesCategoryKey = 'all' | 'kdrama' | 'cdrama' | 'jdrama' | 'anime';

export interface SeriesCategoryConfig {
  key: SeriesCategoryKey;
  /** Label shown inside the dropdown option list */
  dropdownLabel: string;
  /** Label shown inside the compact pill trigger button */
  pillLabel: string;
  /** Heading & SEO title label on the /tv catalog page */
  catalogHeading: string;
  /** Target link for the "Lihat Semua >" button */
  viewAllTo: string;
  /** Original ISO-639-1 language code used for CMS & TMDB filtering (null = all) */
  originalLanguage: 'ko' | 'zh' | 'ja' | null;
  /** Optional TMDB with_genres parameter (e.g. Animation 16 for Anime) */
  withGenres?: string;
  /** Optional TMDB without_genres parameter to exclude non-drama shows */
  withoutGenres?: string;
  /** Empty-state description when neither CMS nor TMDB returns items */
  emptyMessage: string;
}

const NON_DRAMA_EXCLUDED_GENRES = '16,10763,10764,10767';

export const SERIES_CATEGORIES: readonly SeriesCategoryConfig[] = [
  {
    key: 'all',
    dropdownLabel: 'Semua',
    pillLabel: 'Series Terbaru',
    catalogHeading: 'Serial TV',
    viewAllTo: '/tv?sort=newest',
    originalLanguage: null,
    emptyMessage: 'Belum ada serial terbaru yang tersedia untuk saat ini.',
  },
  {
    key: 'kdrama',
    dropdownLabel: 'K-Drama',
    pillLabel: 'K-Drama',
    catalogHeading: 'K-Drama',
    viewAllTo: '/tv?category=kdrama',
    originalLanguage: 'ko',
    withoutGenres: NON_DRAMA_EXCLUDED_GENRES,
    emptyMessage: 'Belum ada serial K-Drama yang tersedia untuk saat ini.',
  },
  {
    key: 'cdrama',
    dropdownLabel: 'C-Drama',
    pillLabel: 'C-Drama',
    catalogHeading: 'C-Drama',
    viewAllTo: '/tv?category=cdrama',
    originalLanguage: 'zh',
    withoutGenres: NON_DRAMA_EXCLUDED_GENRES,
    emptyMessage: 'Belum ada serial C-Drama yang tersedia untuk saat ini.',
  },
  {
    key: 'jdrama',
    dropdownLabel: 'J-Drama',
    pillLabel: 'J-Drama',
    catalogHeading: 'J-Drama',
    viewAllTo: '/tv?category=jdrama',
    originalLanguage: 'ja',
    withoutGenres: NON_DRAMA_EXCLUDED_GENRES,
    emptyMessage: 'Belum ada serial J-Drama yang tersedia untuk saat ini.',
  },
  {
    key: 'anime',
    dropdownLabel: 'Anime',
    pillLabel: 'Anime',
    catalogHeading: 'Anime',
    viewAllTo: '/tv?category=anime',
    originalLanguage: 'ja',
    withGenres: '16',
    emptyMessage: 'Belum ada serial Anime yang tersedia untuk saat ini.',
  },
] as const;

export const SERIES_CATEGORY_MAP: Record<SeriesCategoryKey, SeriesCategoryConfig> = {
  all: SERIES_CATEGORIES[0],
  kdrama: SERIES_CATEGORIES[1],
  cdrama: SERIES_CATEGORIES[2],
  jdrama: SERIES_CATEGORIES[3],
  anime: SERIES_CATEGORIES[4],
};

export function parseSeriesCategory(raw: string | null | undefined): SeriesCategoryKey {
  const normalized = raw?.trim().toLowerCase();
  if (
    normalized === 'kdrama' ||
    normalized === 'cdrama' ||
    normalized === 'jdrama' ||
    normalized === 'anime'
  ) {
    return normalized;
  }
  return 'all';
}

export function getSeriesCategoryConfig(key: SeriesCategoryKey): SeriesCategoryConfig {
  return SERIES_CATEGORY_MAP[key];
}
