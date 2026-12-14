import { fetchPublicConfig } from '@/lib/api';
import {
  FALLBACK_INDONESIAN_MOVIES,
  FALLBACK_TOP_RATED,
  FALLBACK_TRENDING,
  getFallbackDetail,
} from '@/lib/fallbackData';
import { getMovieCategoryConfig, type MovieCategoryKey } from '@/lib/movieCategories';
import { getSeriesCategoryConfig, type SeriesCategoryKey } from '@/lib/seriesCategories';
import type {
  CastMember,
  MediaCardItem,
  MediaDetail,
  MediaType,
  SeriesStatus,
  TmdbGalleryImage,
  TmdbMediaGallery,
  TmdbSeasonEpisode,
  TmdbSeasonSummary,
  TmdbVideo,
} from '@/types/media';

const TMDB_BASE = 'https://api.themoviedb.org/3';
const TMDB_IMG_BASE = 'https://image.tmdb.org/t/p';
const STORAGE_KEY_OVERRIDE = 'cv_tmdb_api_key';
const CACHE_PREFIX = 'cv_tmdb_cache_v1:';

const TMDB_GENRE_MAP: Record<number, string> = {
  28: 'Action',
  12: 'Adventure',
  16: 'Animation',
  35: 'Comedy',
  80: 'Crime',
  99: 'Documentary',
  18: 'Drama',
  10751: 'Family',
  14: 'Fantasy',
  36: 'History',
  27: 'Horror',
  10402: 'Music',
  9648: 'Mystery',
  10749: 'Romance',
  878: 'Sci-Fi',
  10770: 'TV Movie',
  53: 'Thriller',
  10752: 'War',
  37: 'Western',
  10759: 'Action & Adventure',
  10762: 'Kids',
  10763: 'News',
  10764: 'Reality',
  10765: 'Sci-Fi & Fantasy',
  10766: 'Soap',
  10767: 'Talk',
  10768: 'War & Politics',
};

let remoteTmdbKey: string | null = null;
let inFlightConfigPromise: Promise<string> | null = null;

function clearTmdbResponseCache(): void {
  if (typeof window === 'undefined') return;
  for (let i = window.localStorage.length - 1; i >= 0; i--) {
    const k = window.localStorage.key(i);
    if (k?.startsWith(CACHE_PREFIX)) {
      window.localStorage.removeItem(k);
    }
  }
}

export async function hydrateRemoteTmdbConfig(forceRefresh = false): Promise<string> {
  if (!forceRefresh && remoteTmdbKey !== null) {
    return remoteTmdbKey;
  }
  if (!forceRefresh && inFlightConfigPromise) {
    return inFlightConfigPromise;
  }

  inFlightConfigPromise = (async () => {
    const config = await fetchPublicConfig({ bypassCache: forceRefresh });
    const nextKey = config.tmdb_api_key.trim();
    if (remoteTmdbKey !== null && remoteTmdbKey !== nextKey) {
      clearTmdbResponseCache();
    }
    remoteTmdbKey = nextKey;
    return nextKey;
  })().finally(() => {
    inFlightConfigPromise = null;
  });

  return inFlightConfigPromise;
}

export function getTmdbCredential(): string {
  if (remoteTmdbKey) {
    return remoteTmdbKey;
  }
  if (typeof window !== 'undefined') {
    const local = window.localStorage.getItem(STORAGE_KEY_OVERRIDE)?.trim();
    if (local) return local;
  }
  return (import.meta.env.VITE_TMDB_API_KEY || '').trim();
}

export function setTmdbCredentialOverride(key: string): void {
  const trimmed = key.trim();
  remoteTmdbKey = trimmed;
  if (typeof window === 'undefined') return;
  if (trimmed) {
    window.localStorage.setItem(STORAGE_KEY_OVERRIDE, trimmed);
  } else {
    window.localStorage.removeItem(STORAGE_KEY_OVERRIDE);
  }
  clearTmdbResponseCache();
}

export function isTmdbConfigured(): boolean {
  const key = getTmdbCredential();
  return Boolean(key && key !== 'your_tmdb_api_key_or_read_access_token');
}

export function getTmdbImageUrl(
  path: string | null | undefined,
  size: 'w185' | 'w342' | 'w500' | 'w780' | 'w1280' | 'original' = 'w342'
): string {
  if (!path) return '';
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  return `${TMDB_IMG_BASE}/${size}${path.startsWith('/') ? '' : '/'}${path}`;
}

export function getHeroBackdropUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  const tmdbPattern = /^(https:\/\/image\.tmdb\.org\/t\/p\/)(w\d+|original)(\/.+)$/;
  const match = trimmed.match(tmdbPattern);
  if (!match) return trimmed;
  const size = match[2] === 'original' ? 'original' : 'w1280';
  return `${match[1]}${size}${match[3]}`;
}

export function getResponsiveTmdbBackdrop(url: string | null | undefined): {
  mobile: string | null;
  desktop: string | null;
} {
  const hd = getHeroBackdropUrl(url);
  return { mobile: hd, desktop: hd };
}

interface CacheEnvelope<T> {
  exp: number;
  data: T;
}

function readCache<T>(key: string): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${CACHE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEnvelope<T>;
    if (!parsed.exp || parsed.exp < Date.now()) {
      window.localStorage.removeItem(`${CACHE_PREFIX}${key}`);
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

function writeCache<T>(key: string, data: T, ttlMs: number): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: CacheEnvelope<T> = { exp: Date.now() + ttlMs, data };
    window.localStorage.setItem(`${CACHE_PREFIX}${key}`, JSON.stringify(payload));
  } catch {
    // Ignore quota exceeded
  }
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

async function tmdbFetch<T>(
  path: string,
  params: Record<string, string | number> = {},
  ttlMs = 15 * 60 * 1000
): Promise<T> {
  const cacheKey = `${path}?${JSON.stringify(params)}`;
  const cached = readCache<T>(cacheKey);
  if (cached) return cached;

  const hasLocalOverride =
    typeof window !== 'undefined' &&
    Boolean(window.localStorage.getItem(STORAGE_KEY_OVERRIDE)?.trim());

  // 1. Prefer same-origin Worker edge proxy (/api/tmdb/*) to avoid /api/config waterfall & ISP blocks
  if (typeof window !== 'undefined' && !hasLocalOverride) {
    try {
      const proxyUrl = new URL(`${API_BASE}/api/tmdb${path}`, window.location.origin);
      for (const [k, v] of Object.entries(params)) {
        proxyUrl.searchParams.set(k, String(v));
      }
      if (
        !path.endsWith('/images') &&
        !proxyUrl.searchParams.has('language') &&
        !proxyUrl.searchParams.has('include_image_language')
      ) {
        proxyUrl.searchParams.set('language', 'en-US');
      }

      const proxyRes = await fetch(proxyUrl.pathname + proxyUrl.search, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(7000),
      });

      if (proxyRes.ok) {
        const json = (await proxyRes.json()) as T;
        writeCache(cacheKey, json, ttlMs);
        return json;
      }
    } catch {
      // Fall back to direct TMDB client fetch below
    }
  }

  // 2. Fallback: Direct TMDB v3 fetch with strict timeout so slow/blocked networks never hang the UI
  if (typeof window !== 'undefined' && remoteTmdbKey === null) {
    await hydrateRemoteTmdbConfig();
  }

  const cred = getTmdbCredential();
  if (!cred || cred === 'your_tmdb_api_key_or_read_access_token') {
    throw new Error('TMDB_KEY_MISSING');
  }

  const isBearer = cred.startsWith('eyJ') || cred.length > 40;
  const url = new URL(`${TMDB_BASE}${path}`);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, String(v));
  }
  if (
    !path.endsWith('/images') &&
    !url.searchParams.has('language') &&
    !url.searchParams.has('include_image_language')
  ) {
    url.searchParams.set('language', 'en-US');
  }
  if (!isBearer) {
    url.searchParams.set('api_key', cred);
  }

  const res = await fetch(url.toString(), {
    headers: {
      Accept: 'application/json',
      ...(isBearer ? { Authorization: `Bearer ${cred}` } : {}),
    },
    signal: AbortSignal.timeout(7000),
  });

  if (!res.ok) {
    throw new Error(`TMDB_HTTP_${res.status}`);
  }

  const json = (await res.json()) as T;
  writeCache(cacheKey, json, ttlMs);
  return json;
}

interface RawTmdbListItem {
  id: number;
  media_type?: string;
  title?: string;
  name?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  vote_average?: number;
  release_date?: string;
  first_air_date?: string;
  original_language?: string;
  genre_ids?: number[];
  overview?: string;
}

interface RawTmdbListResponse {
  results: RawTmdbListItem[];
  total_pages?: number;
}

function mapTmdbItem(item: RawTmdbListItem, forcedType?: MediaType): MediaCardItem | null {
  const mediaType: MediaType | null =
    forcedType ?? (item.media_type === 'tv' ? 'tv' : item.media_type === 'movie' ? 'movie' : null);
  if (!mediaType) return null;

  const title = (item.title || item.name || '').trim();
  if (!title || !item.poster_path) return null;

  const rawDate = item.release_date || item.first_air_date || '';
  const releaseYear = rawDate.length >= 4 ? rawDate.slice(0, 4) : null;
  const firstGenreId = item.genre_ids?.[0];
  const primaryGenre = firstGenreId ? (TMDB_GENRE_MAP[firstGenreId] ?? null) : null;

  return {
    id: `tmdb-${mediaType}-${item.id}`,
    tmdbId: item.id,
    mediaType,
    title,
    posterUrl: getTmdbImageUrl(item.poster_path, 'w342'),
    backdropUrl: item.backdrop_path ? getTmdbImageUrl(item.backdrop_path, 'w1280') : null,
    rating: typeof item.vote_average === 'number' ? Math.round(item.vote_average * 10) / 10 : null,
    releaseYear,
    originalLanguage: item.original_language || null,
    primaryGenre,
    releaseType: 'WEB-DL',
    resolution: '1080p',
    qualityLabel: '1080p',
    overview: item.overview || '',
  };
}

interface RawTmdbImageItem {
  file_path: string;
  iso_639_1: string | null;
  width: number;
  height: number;
  vote_average?: number;
}

interface RawTmdbImagesResponse {
  logos?: RawTmdbImageItem[];
  posters?: RawTmdbImageItem[];
  backdrops?: RawTmdbImageItem[];
}

function getImageLanguagePriority(
  lang: string | null | undefined,
  originalLanguage?: string | null
): number {
  const norm = lang?.trim().toLowerCase() || null;
  if (norm === 'en') return 0;
  if (norm === 'id') return 1;
  const orig = originalLanguage?.trim().toLowerCase() || null;
  if (orig && norm === orig) return 2;
  if (norm !== null) return 3;
  return 10;
}

function compareTmdbImages(
  a: RawTmdbImageItem,
  b: RawTmdbImageItem,
  originalLanguage?: string | null
): number {
  const langDiff =
    getImageLanguagePriority(a.iso_639_1, originalLanguage) -
    getImageLanguagePriority(b.iso_639_1, originalLanguage);
  if (langDiff !== 0) return langDiff;
  const hdDiff = (b.width >= 1280 ? 1 : 0) - (a.width >= 1280 ? 1 : 0);
  if (hdDiff !== 0) return hdDiff;
  const voteDiff = (b.vote_average ?? 0) - (a.vote_average ?? 0);
  if (voteDiff !== 0) return voteDiff;
  return b.width - a.width;
}

function pickPreferredPngLogo(
  logos: RawTmdbImageItem[],
  originalLanguage?: string | null
): string | null {
  if (logos.length === 0) return null;
  const pngLogos = logos.filter((l) => !l.file_path.toLowerCase().endsWith('.svg'));
  const pool = [...(pngLogos.length > 0 ? pngLogos : logos)].sort((a, b) =>
    compareTmdbImages(a, b, originalLanguage)
  );
  const preferred = pool[0];
  return preferred?.file_path ? getTmdbImageUrl(preferred.file_path, 'w500') : null;
}

function pickPreferredLanguageBackdrop(
  backdrops: RawTmdbImageItem[],
  originalLanguage?: string | null
): RawTmdbImageItem | null {
  const withLanguage = backdrops
    .filter((b) => Boolean(b.file_path) && b.iso_639_1 !== null)
    .sort((a, b) => compareTmdbImages(a, b, originalLanguage));
  return withLanguage[0] ?? null;
}

export async function fetchMediaImageGallery(
  mediaType: MediaType,
  tmdbId: number,
  originalLanguage?: string | null
): Promise<TmdbMediaGallery> {
  // Fetch ALL languages (en, id, ja, ko, zh, null, etc.) so language backdrops are never hidden
  const res = await tmdbFetch<RawTmdbImagesResponse>(
    `/${mediaType}/${tmdbId}/images`,
    {},
    24 * 60 * 60 * 1000
  );

  const rawBackdrops = (res.backdrops ?? []).filter((img) => Boolean(img.file_path));
  const languageBackdrops = rawBackdrops
    .filter((img) => img.iso_639_1 !== null)
    .sort((a, b) => compareTmdbImages(a, b, originalLanguage))
    .slice(0, 48);
  const textlessBackdrops = rawBackdrops
    .filter((img) => img.iso_639_1 === null)
    .sort((a, b) => compareTmdbImages(a, b, originalLanguage))
    .slice(0, 24);
  const sortedBackdrops = [...languageBackdrops, ...textlessBackdrops];

  const sortedPosters = [...(res.posters ?? [])]
    .filter((img) => Boolean(img.file_path))
    .sort((a, b) => compareTmdbImages(a, b, originalLanguage))
    .slice(0, 36);

  const sortedLogos = [...(res.logos ?? [])]
    .filter((img) => Boolean(img.file_path))
    .sort((a, b) => compareTmdbImages(a, b, originalLanguage))
    .slice(0, 20);

  const mapPool = (
    items: RawTmdbImageItem[],
    previewSize: 'w342' | 'w500' | 'w780',
    fullSize: 'w500' | 'w780' | 'w1280'
  ): TmdbGalleryImage[] =>
    items.map((img) => ({
      filePath: img.file_path,
      previewUrl: getTmdbImageUrl(img.file_path, previewSize),
      fullUrl: getTmdbImageUrl(img.file_path, fullSize),
      width: img.width,
      height: img.height,
      language: img.iso_639_1,
    }));

  const preferredLangBackdrop = languageBackdrops[0] ?? null;

  return {
    posters: mapPool(sortedPosters, 'w342', 'w780'),
    backdrops: mapPool(sortedBackdrops, 'w780', 'w1280'),
    logos: mapPool(sortedLogos, 'w500', 'w500'),
    preferredLogoUrl: pickPreferredPngLogo(sortedLogos, originalLanguage),
    preferredLanguageBackdropUrl: preferredLangBackdrop
      ? getTmdbImageUrl(preferredLangBackdrop.file_path, 'w1280')
      : null,
  };
}

export function extractTmdbImagePath(url: string | null | undefined): string | null {
  if (!url) return null;
  const match = url.trim().match(/^https:\/\/image\.tmdb\.org\/t\/p\/(?:w\d+|original)(\/.+)$/);
  return match ? match[1] : null;
}

export interface HeroSlideAssets {
  backdropUrl: string | null;
  logoUrl: string | null;
  suppressTitleOverlay: boolean;
}

export function selectCleanHeroAssets(params: {
  backdrops?: RawTmdbImageItem[];
  posters?: RawTmdbImageItem[];
  logos?: RawTmdbImageItem[];
  savedBackdropUrl?: string | null;
  savedLogoUrl?: string | null;
  originalLanguage?: string | null;
}): HeroSlideAssets {
  const backdrops = (params.backdrops ?? []).filter((b) => Boolean(b.file_path));
  const posters = (params.posters ?? []).filter((p) => Boolean(p.file_path));
  const logos = (params.logos ?? []).filter((l) => Boolean(l.file_path));
  const savedBackdrop = params.savedBackdropUrl?.trim() || null;
  const savedPath = extractTmdbImagePath(savedBackdrop);

  // Non-TMDB custom URL -> keep as-is
  if (savedBackdrop && !savedPath) {
    return {
      backdropUrl: savedBackdrop,
      logoUrl: params.savedLogoUrl || pickPreferredPngLogo(logos, params.originalLanguage),
      suppressTitleOverlay: false,
    };
  }

  const matchedBackdrop = savedPath ? backdrops.find((b) => b.file_path === savedPath) : undefined;
  const matchedPoster = savedPath ? posters.find((p) => p.file_path === savedPath) : undefined;
  const preferredLanguageBackdrop = pickPreferredLanguageBackdrop(
    backdrops,
    params.originalLanguage
  );
  const textlessBackdrop =
    backdrops.find((b) => b.iso_639_1 === null && b.width >= 1280) ||
    backdrops.find((b) => b.iso_639_1 === null);

  let resolvedBackdropUrl: string | null = null;
  let backdropHasBakedTitle = false;

  if (matchedBackdrop) {
    // Respect admin's selected TMDB backdrop:
    // - Language backdrop (iso_639_1 !== null) already carries baked-in title artwork -> suppress duplicate overlay
    // - No-language/textless backdrop (iso_639_1 === null) -> overlay official TMDB poster title logo
    resolvedBackdropUrl = getHeroBackdropUrl(savedBackdrop);
    backdropHasBakedTitle = matchedBackdrop.iso_639_1 !== null;
  } else if (preferredLanguageBackdrop) {
    // Default/upgrade vertical 2:3 poster or empty backdrop to a language backdrop from TMDB first
    resolvedBackdropUrl = getTmdbImageUrl(preferredLanguageBackdrop.file_path, 'w1280');
    backdropHasBakedTitle = true;
  } else if (textlessBackdrop) {
    // Fallback to clean textless backdrop + official poster title logo overlay
    resolvedBackdropUrl = getTmdbImageUrl(textlessBackdrop.file_path, 'w1280');
    backdropHasBakedTitle = false;
  } else if (backdrops.length > 0) {
    resolvedBackdropUrl = getTmdbImageUrl(backdrops[0].file_path, 'w1280');
    backdropHasBakedTitle = backdrops[0].iso_639_1 !== null;
  } else if (savedBackdrop) {
    resolvedBackdropUrl = getHeroBackdropUrl(savedBackdrop);
    backdropHasBakedTitle = matchedPoster ? matchedPoster.iso_639_1 !== null : false;
  }

  return {
    backdropUrl: resolvedBackdropUrl,
    logoUrl: backdropHasBakedTitle
      ? null
      : params.savedLogoUrl || pickPreferredPngLogo(logos, params.originalLanguage),
    suppressTitleOverlay: backdropHasBakedTitle,
  };
}

export async function fetchHeroSlideAssets(params: {
  mediaType: MediaType;
  tmdbId: number;
  savedBackdropUrl?: string | null;
  savedLogoUrl?: string | null;
  originalLanguage?: string | null;
}): Promise<HeroSlideAssets> {
  try {
    const res = await tmdbFetch<RawTmdbImagesResponse>(
      `/${params.mediaType}/${params.tmdbId}/images`,
      {},
      24 * 60 * 60 * 1000
    );
    const selected = selectCleanHeroAssets({
      backdrops: res.backdrops,
      posters: res.posters,
      logos: res.logos,
      savedBackdropUrl: params.savedBackdropUrl,
      savedLogoUrl: params.savedLogoUrl,
      originalLanguage: params.originalLanguage,
    });
    if (selected.backdropUrl) return selected;
    const fallbackBackdrop = await fetchTmdbBackdropUrl(params.mediaType, params.tmdbId);
    return {
      ...selected,
      backdropUrl: fallbackBackdrop || getHeroBackdropUrl(params.savedBackdropUrl),
    };
  } catch {
    return {
      backdropUrl: getHeroBackdropUrl(params.savedBackdropUrl),
      logoUrl: params.savedLogoUrl ?? null,
      suppressTitleOverlay: false,
    };
  }
}

export async function fetchTmdbBackdropUrl(
  mediaType: MediaType,
  tmdbId: number
): Promise<string | null> {
  try {
    const res = await tmdbFetch<{ backdrop_path?: string | null }>(
      `/${mediaType}/${tmdbId}`,
      {},
      60 * 60 * 1000
    );
    return res.backdrop_path ? getTmdbImageUrl(res.backdrop_path, 'w1280') : null;
  } catch {
    return null;
  }
}

export async function fetchMediaLogoUrl(
  mediaType: MediaType,
  tmdbId: number
): Promise<string | null> {
  try {
    const res = await tmdbFetch<RawTmdbImagesResponse>(
      `/${mediaType}/${tmdbId}/images`,
      {},
      24 * 60 * 60 * 1000
    );
    return pickPreferredPngLogo(res.logos ?? []);
  } catch {
    return null;
  }
}

export async function fetchTrendingAllDay(): Promise<{
  items: MediaCardItem[];
  isFallback: boolean;
}> {
  try {
    const res = await tmdbFetch<RawTmdbListResponse>(
      '/trending/all/day',
      { page: 1 },
      15 * 60 * 1000
    );
    const items = res.results
      .map((item) => mapTmdbItem(item))
      .filter((x): x is MediaCardItem => x !== null);
    if (items.length > 0) return { items, isFallback: false };
  } catch {
    // Graceful fallback
  }
  return { items: FALLBACK_TRENDING, isFallback: true };
}

export async function fetchTopRatedMerged(): Promise<{
  items: MediaCardItem[];
  isFallback: boolean;
}> {
  try {
    const [movies, tv] = await Promise.all([
      tmdbFetch<RawTmdbListResponse>('/movie/top_rated', { page: 1 }, 30 * 60 * 1000),
      tmdbFetch<RawTmdbListResponse>('/tv/top_rated', { page: 1 }, 30 * 60 * 1000),
    ]);
    const movieCards = movies.results
      .map((item) => mapTmdbItem(item, 'movie'))
      .filter((x): x is MediaCardItem => x !== null);
    const tvCards = tv.results
      .map((item) => mapTmdbItem(item, 'tv'))
      .filter((x): x is MediaCardItem => x !== null);

    const merged = [...movieCards.slice(0, 10), ...tvCards.slice(0, 10)].sort(
      (a, b) => (b.rating ?? 0) - (a.rating ?? 0)
    );
    if (merged.length > 0) return { items: merged, isFallback: false };
  } catch {
    // Graceful fallback
  }
  return { items: FALLBACK_TOP_RATED, isFallback: true };
}

export function mergeIndonesianMovies(
  cmsItems: MediaCardItem[],
  apiItems: MediaCardItem[],
  limit = 20
): MediaCardItem[] {
  const safeLimit = Math.max(0, Math.floor(limit));
  if (safeLimit === 0) return [];

  const merged: MediaCardItem[] = [];
  const seenKeys = new Set<string>();

  const pushIfUnique = (item: MediaCardItem, allowMissingLang: boolean): boolean => {
    if (merged.length >= safeLimit) return false;
    if (item.mediaType !== 'movie') return false;
    const lang = item.originalLanguage?.trim().toLowerCase() || '';
    if (lang !== 'id' && !(allowMissingLang && !lang)) return false;

    const dedupeKey = item.tmdbId > 0 ? `tmdb:${item.tmdbId}` : `id:${item.id}`;
    if (seenKeys.has(dedupeKey)) return false;
    seenKeys.add(dedupeKey);
    merged.push(item);
    return true;
  };

  for (const cmsItem of cmsItems) {
    pushIfUnique(cmsItem, false);
    if (merged.length >= safeLimit) return merged;
  }

  for (const apiItem of apiItems) {
    pushIfUnique(apiItem, true);
    if (merged.length >= safeLimit) return merged;
  }

  return merged;
}

export async function fetchIndonesianMovies(limit = 20): Promise<{
  items: MediaCardItem[];
  isFallback: boolean;
}> {
  const targetPoolSize = Math.max(limit, 30);
  try {
    // Fetch 2 pages in parallel so deduplicating against CMS posts still yields 20+ unique movies
    const [page1Res, page2Res] = await Promise.allSettled([
      tmdbFetch<RawTmdbListResponse>(
        '/discover/movie',
        {
          page: 1,
          sort_by: 'popularity.desc',
          with_original_language: 'id',
          include_adult: 'false',
        },
        30 * 60 * 1000
      ),
      tmdbFetch<RawTmdbListResponse>(
        '/discover/movie',
        {
          page: 2,
          sort_by: 'popularity.desc',
          with_original_language: 'id',
          include_adult: 'false',
        },
        30 * 60 * 1000
      ),
    ]);

    const rawResults: RawTmdbListItem[] = [
      ...(page1Res.status === 'fulfilled' ? page1Res.value.results : []),
      ...(page2Res.status === 'fulfilled' ? page2Res.value.results : []),
    ];

    const seen = new Set<number>();
    const items: MediaCardItem[] = [];
    for (const raw of rawResults) {
      const mapped = mapTmdbItem(raw, 'movie');
      if (!mapped) continue;
      if (mapped.originalLanguage && mapped.originalLanguage.toLowerCase() !== 'id') continue;
      if (seen.has(mapped.tmdbId)) continue;
      seen.add(mapped.tmdbId);
      items.push({ ...mapped, originalLanguage: 'id' });
      if (items.length >= targetPoolSize) break;
    }

    if (items.length > 0) {
      return { items, isFallback: false };
    }
  } catch {
    // Graceful static fallback
  }

  return { items: FALLBACK_INDONESIAN_MOVIES.slice(0, targetPoolSize), isFallback: true };
}

export const TMDB_ANIMATION_GENRE_ID = 16;

export function mergeSeriesItems(
  cmsItems: MediaCardItem[],
  apiItems: MediaCardItem[],
  limit = 20
): MediaCardItem[] {
  const safeLimit = Math.max(0, Math.floor(limit));
  if (safeLimit === 0) return [];

  const merged: MediaCardItem[] = [];
  const seenKeys = new Set<string>();

  const pushIfUnique = (item: MediaCardItem): boolean => {
    if (merged.length >= safeLimit) return false;
    if (item.mediaType !== 'tv') return false;

    const dedupeKey = item.tmdbId > 0 ? `tmdb:${item.tmdbId}` : `id:${item.id}`;
    if (seenKeys.has(dedupeKey)) return false;
    seenKeys.add(dedupeKey);
    merged.push(item);
    return true;
  };

  for (const cmsItem of cmsItems) {
    pushIfUnique(cmsItem);
    if (merged.length >= safeLimit) return merged;
  }

  for (const apiItem of apiItems) {
    pushIfUnique(apiItem);
    if (merged.length >= safeLimit) return merged;
  }

  return merged;
}

export function filterJapaneseCmsSeries(
  items: MediaCardItem[],
  category: 'jdrama' | 'anime',
  genreIdsByTmdbId: Readonly<Record<number, readonly number[]>>
): MediaCardItem[] {
  return items.filter((item) => {
    if (item.mediaType !== 'tv') return false;
    if (item.originalLanguage?.trim().toLowerCase() !== 'ja') return false;

    const knownGenreIds = genreIdsByTmdbId[item.tmdbId];
    if (Array.isArray(knownGenreIds)) {
      const isAnimation = knownGenreIds.includes(TMDB_ANIMATION_GENRE_ID);
      return category === 'anime' ? isAnimation : !isAnimation;
    }

    const isPrimaryAnimation = item.primaryGenre?.trim().toLowerCase() === 'animation';
    return category === 'anime' ? isPrimaryAnimation : !isPrimaryAnimation;
  });
}

export async function fetchTvGenreIdsMap(tmdbIds: number[]): Promise<Record<number, number[]>> {
  const uniqueIds = Array.from(
    new Set(tmdbIds.filter((id) => Number.isInteger(id) && id > 0))
  ).slice(0, 30);
  if (uniqueIds.length === 0) return {};

  const results = await Promise.allSettled(
    uniqueIds.map(async (tmdbId) => {
      const res = await tmdbFetch<{ genres?: { id: number }[] }>(
        `/tv/${tmdbId}`,
        {},
        24 * 60 * 60 * 1000
      );
      const ids = (res.genres ?? [])
        .map((g) => g.id)
        .filter((id): id is number => Number.isInteger(id));
      return [tmdbId, ids] as const;
    })
  );

  const map: Record<number, number[]> = {};
  for (const entry of results) {
    if (entry.status === 'fulfilled') {
      map[entry.value[0]] = entry.value[1];
    }
  }
  return map;
}

export async function fetchSeriesByCategory(
  category: SeriesCategoryKey,
  limit = 20
): Promise<{ items: MediaCardItem[]; isFallback: boolean }> {
  const config = getSeriesCategoryConfig(category);
  const targetPoolSize = Math.max(limit, 30);
  const today = new Date().toISOString().slice(0, 10);

  const baseParams: Record<string, string | number> = {
    sort_by: 'popularity.desc',
    include_adult: 'false',
    'first_air_date.lte': today,
  };
  if (config.originalLanguage) {
    baseParams.with_original_language = config.originalLanguage;
  }
  if (config.withGenres) {
    baseParams.with_genres = config.withGenres;
  }
  if (config.withoutGenres) {
    baseParams.without_genres = config.withoutGenres;
  }

  try {
    const [page1Res, page2Res] = await Promise.allSettled([
      tmdbFetch<RawTmdbListResponse>('/discover/tv', { ...baseParams, page: 1 }, 30 * 60 * 1000),
      tmdbFetch<RawTmdbListResponse>('/discover/tv', { ...baseParams, page: 2 }, 30 * 60 * 1000),
    ]);

    const rawResults: RawTmdbListItem[] = [
      ...(page1Res.status === 'fulfilled' ? page1Res.value.results : []),
      ...(page2Res.status === 'fulfilled' ? page2Res.value.results : []),
    ];

    const seen = new Set<number>();
    const items: MediaCardItem[] = [];
    for (const raw of rawResults) {
      const mapped = mapTmdbItem(raw, 'tv');
      if (!mapped) continue;

      if (
        config.originalLanguage &&
        mapped.originalLanguage &&
        mapped.originalLanguage.toLowerCase() !== config.originalLanguage
      ) {
        continue;
      }

      if (Array.isArray(raw.genre_ids) && raw.genre_ids.length > 0) {
        if (category === 'anime' && !raw.genre_ids.includes(TMDB_ANIMATION_GENRE_ID)) {
          continue;
        }
        if (
          (category === 'kdrama' || category === 'cdrama' || category === 'jdrama') &&
          raw.genre_ids.includes(TMDB_ANIMATION_GENRE_ID)
        ) {
          continue;
        }
      }

      if (seen.has(mapped.tmdbId)) continue;
      seen.add(mapped.tmdbId);
      items.push(
        config.originalLanguage ? { ...mapped, originalLanguage: config.originalLanguage } : mapped
      );
      if (items.length >= targetPoolSize) break;
    }

    if (items.length > 0) {
      return { items, isFallback: false };
    }
  } catch {
    // Graceful empty fallback so the UI can show a clean empty state
  }

  return { items: [], isFallback: true };
}

export async function fetchCatalogByType(
  mediaType: MediaType,
  category: 'popular' | 'top_rated' = 'popular',
  page = 1
): Promise<{ items: MediaCardItem[]; isFallback: boolean }> {
  try {
    const res = await tmdbFetch<RawTmdbListResponse>(
      `/${mediaType}/${category}`,
      { page },
      20 * 60 * 1000
    );
    const items = res.results
      .map((item) => mapTmdbItem(item, mediaType))
      .filter((x): x is MediaCardItem => x !== null);
    if (items.length > 0) return { items, isFallback: false };
  } catch {
    // Fallback
  }
  const source = category === 'top_rated' ? FALLBACK_TOP_RATED : FALLBACK_TRENDING;
  return {
    items: source.filter((item) => item.mediaType === mediaType),
    isFallback: true,
  };
}

export interface GenreOption {
  id: number;
  name: string;
  tvGenreId?: number;
  description?: string;
}

export const MOVIE_GENRES: readonly GenreOption[] = [
  { id: 28, name: 'Action', tvGenreId: 10759, description: 'Laga, adrenalin & pertarungan epik' },
  {
    id: 12,
    name: 'Adventure',
    tvGenreId: 10759,
    description: 'Ekspedisi & petualangan dunia baru',
  },
  { id: 16, name: 'Animation', description: 'Animasi 2D, 3D & anime layar lebar' },
  { id: 35, name: 'Comedy', description: 'Komedi segar & hiburan ringan' },
  { id: 80, name: 'Crime', description: 'Kriminal, heist & investigasi gelap' },
  { id: 99, name: 'Documentary', description: 'Kisah nyata & dokumenter mendalam' },
  { id: 18, name: 'Drama', description: 'Cerita emosional & konflik karakter' },
  { id: 10751, name: 'Family', description: 'Tontonan hangat untuk semua usia' },
  { id: 14, name: 'Fantasy', tvGenreId: 10765, description: 'Sihir, mitologi & dunia imajinasi' },
  { id: 36, name: 'History', description: 'Peristiwa bersejarah & biografi tokoh' },
  { id: 27, name: 'Horror', description: 'Teror supranatural & ketegangan mencekam' },
  { id: 9648, name: 'Mystery', description: 'Teka-teki, plot twist & penyelidikan' },
  { id: 10749, name: 'Romance', description: 'Kisah cinta & drama romantis' },
  {
    id: 878,
    name: 'Sci-Fi',
    tvGenreId: 10765,
    description: 'Fiksi ilmiah, luar angkasa & masa depan',
  },
  { id: 53, name: 'Thriller', description: 'Ketegangan psikologis & suspens tinggi' },
  { id: 37, name: 'Western', description: 'Kisah koboi, frontier & klasik barat' },
];

export const TV_GENRES: readonly GenreOption[] = [
  { id: 10759, name: 'Action & Adventure', description: 'Serial aksi, survival & petualangan' },
  { id: 16, name: 'Animation', description: 'Anime musiman & animasi serial' },
  { id: 35, name: 'Comedy', description: 'Sitkom, rom-com & komedi episodik' },
  { id: 80, name: 'Crime', description: 'Detektif, hukum & thriller kriminal' },
  { id: 99, name: 'Documentary', description: 'Dokuseri investigasi & sains' },
  { id: 18, name: 'Drama', description: 'Drama mendalam, K-Drama & prestige TV' },
  { id: 10751, name: 'Family', description: 'Serial keluarga yang nyaman ditonton' },
  { id: 10762, name: 'Kids', description: 'Serial edukatif & hiburan anak-anak' },
  { id: 9648, name: 'Mystery', description: 'Misteri bersambung penuh intrik' },
  { id: 10764, name: 'Reality', description: 'Kompetisi, variety & reality show' },
  { id: 10765, name: 'Sci-Fi & Fantasy', description: 'Dunia paralel, monster & fiksi ilmiah' },
  { id: 10768, name: 'War & Politics', description: 'Strategi perang, sejarah & intrik politik' },
];

export const CATALOG_GENRES: readonly GenreOption[] = MOVIE_GENRES;

export function getGenresByMediaType(mediaType: MediaType): readonly GenreOption[] {
  return mediaType === 'tv' ? TV_GENRES : MOVIE_GENRES;
}

export function filterCmsMoviesByCategory(
  items: MediaCardItem[],
  category: MovieCategoryKey,
  genreIdsByTmdbId: Readonly<Record<number, readonly number[]>> = {}
): MediaCardItem[] {
  if (category === 'all') return items;
  const config = getMovieCategoryConfig(category);

  return items.filter((item) => {
    if (item.mediaType !== 'movie') return false;
    const lang = item.originalLanguage?.trim().toLowerCase() || '';

    if (config.originalLanguage && lang !== config.originalLanguage) {
      return false;
    }

    if (category === 'anime_movie') {
      const knownIds = genreIdsByTmdbId[item.tmdbId];
      if (Array.isArray(knownIds)) {
        return knownIds.includes(TMDB_ANIMATION_GENRE_ID);
      }
      return item.primaryGenre?.trim().toLowerCase() === 'animation';
    }

    if (typeof config.minRating === 'number') {
      if (typeof item.rating !== 'number' || item.rating < config.minRating) {
        return false;
      }
    }

    if (config.releaseDateLte) {
      const maxYear = Number.parseInt(config.releaseDateLte.slice(0, 4), 10);
      const itemYear = Number.parseInt(item.releaseYear || '', 10);
      if (!Number.isInteger(itemYear) || itemYear > maxYear) {
        return false;
      }
    }

    return true;
  });
}

export async function fetchMovieGenreIdsMap(tmdbIds: number[]): Promise<Record<number, number[]>> {
  const uniqueIds = Array.from(
    new Set(tmdbIds.filter((id) => Number.isInteger(id) && id > 0))
  ).slice(0, 30);
  if (uniqueIds.length === 0) return {};

  const results = await Promise.allSettled(
    uniqueIds.map(async (tmdbId) => {
      const res = await tmdbFetch<{ genres?: { id: number }[] }>(
        `/movie/${tmdbId}`,
        {},
        24 * 60 * 60 * 1000
      );
      const ids = (res.genres ?? [])
        .map((g) => g.id)
        .filter((id): id is number => Number.isInteger(id));
      return [tmdbId, ids] as const;
    })
  );

  const map: Record<number, number[]> = {};
  for (const entry of results) {
    if (entry.status === 'fulfilled') {
      map[entry.value[0]] = entry.value[1];
    }
  }
  return map;
}

export type CatalogSortOption = 'newest' | 'oldest' | 'title_asc' | 'rating_desc' | 'release_desc';

export async function fetchDiscoverByType(
  mediaType: MediaType,
  options: {
    sort?: CatalogSortOption;
    language?: string;
    genre?: string;
    seriesCategory?: SeriesCategoryKey;
    movieCategory?: MovieCategoryKey;
    page?: number;
  } = {}
): Promise<{ items: MediaCardItem[]; totalPages: number; isFallback: boolean }> {
  const {
    sort = 'newest',
    language = 'all',
    genre = 'all',
    seriesCategory = 'all',
    movieCategory = 'all',
    page = 1,
  } = options;
  const seriesConfig =
    mediaType === 'tv' && seriesCategory !== 'all' ? getSeriesCategoryConfig(seriesCategory) : null;
  const movieConfig =
    mediaType === 'movie' && movieCategory !== 'all' ? getMovieCategoryConfig(movieCategory) : null;
  const effectiveLanguage =
    seriesConfig?.originalLanguage ?? movieConfig?.originalLanguage ?? language;

  const dateFieldDesc = mediaType === 'movie' ? 'primary_release_date.desc' : 'first_air_date.desc';
  const dateFieldAsc = mediaType === 'movie' ? 'primary_release_date.asc' : 'first_air_date.asc';
  const titleFieldAsc = mediaType === 'movie' ? 'original_title.asc' : 'name.asc';

  const defaultSortBy = movieConfig?.defaultDiscoverSort ?? 'popularity.desc';
  const sortBy =
    sort === 'rating_desc'
      ? 'vote_average.desc'
      : sort === 'release_desc'
        ? dateFieldDesc
        : sort === 'oldest'
          ? dateFieldAsc
          : sort === 'title_asc'
            ? titleFieldAsc
            : defaultSortBy;

  const minVoteCount =
    movieConfig?.minVoteCount ??
    (seriesConfig ? (sort === 'rating_desc' ? 50 : 5) : sort === 'rating_desc' ? 150 : 20);

  const params: Record<string, string | number> = {
    page,
    sort_by: sortBy,
    include_adult: 'false',
    'vote_count.gte': minVoteCount,
  };

  if (movieConfig?.minRating) {
    params['vote_average.gte'] = movieConfig.minRating;
  }

  if (movieConfig?.releaseDateLte) {
    params['primary_release_date.lte'] = movieConfig.releaseDateLte;
  } else if (sort === 'release_desc' || seriesConfig || movieConfig) {
    const today = new Date().toISOString().slice(0, 10);
    params[mediaType === 'movie' ? 'primary_release_date.lte' : 'first_air_date.lte'] = today;
  }

  if (effectiveLanguage && effectiveLanguage !== 'all') {
    params.with_original_language = effectiveLanguage;
  }
  if (movieConfig?.withOriginCountry) {
    params.with_origin_country = movieConfig.withOriginCountry;
  }

  const genreFilters: string[] = [];
  if (seriesConfig?.withGenres) {
    genreFilters.push(seriesConfig.withGenres);
  }
  if (movieConfig?.withGenres) {
    genreFilters.push(movieConfig.withGenres);
  }
  if (genre && genre !== 'all') {
    const genreId = Number.parseInt(genre, 10);
    if (Number.isInteger(genreId) && genreId > 0) {
      const matchedGenre =
        getGenresByMediaType(mediaType).find((g) => g.id === genreId) ??
        CATALOG_GENRES.find((g) => g.id === genreId);
      const resolvedGenreId =
        mediaType === 'tv' && matchedGenre?.tvGenreId ? matchedGenre.tvGenreId : genreId;
      if (!genreFilters.includes(String(resolvedGenreId))) {
        genreFilters.push(String(resolvedGenreId));
      }
    }
  }
  if (genreFilters.length > 0) {
    params.with_genres = genreFilters.join(',');
  }
  if (seriesConfig?.withoutGenres) {
    params.without_genres = seriesConfig.withoutGenres;
  } else if (movieConfig?.withoutGenres) {
    params.without_genres = movieConfig.withoutGenres;
  }

  try {
    const res = await tmdbFetch<RawTmdbListResponse>(
      `/discover/${mediaType}`,
      params,
      15 * 60 * 1000
    );
    const items = res.results
      .map((item) => mapTmdbItem(item, mediaType))
      .filter((x): x is MediaCardItem => x !== null);
    const totalPages = Math.min(500, Math.max(1, res.total_pages ?? 1));
    if (items.length > 0) return { items, totalPages, isFallback: false };
  } catch {
    // Graceful fallback
  }

  let fallback =
    mediaType === 'movie' && effectiveLanguage === 'id'
      ? [...FALLBACK_INDONESIAN_MOVIES]
      : FALLBACK_TRENDING.filter((item) => item.mediaType === mediaType);
  if (effectiveLanguage && effectiveLanguage !== 'all') {
    fallback = fallback.filter((item) => item.originalLanguage === effectiveLanguage);
  }
  if (movieConfig) {
    fallback = filterCmsMoviesByCategory(fallback, movieConfig.key);
  }
  if (seriesConfig?.key === 'anime') {
    fallback = fallback.filter((item) => item.primaryGenre === 'Animation');
  } else if (
    seriesConfig?.key === 'kdrama' ||
    seriesConfig?.key === 'cdrama' ||
    seriesConfig?.key === 'jdrama'
  ) {
    fallback = fallback.filter((item) => item.primaryGenre !== 'Animation');
  }
  if (genre && genre !== 'all') {
    const genreName =
      getGenresByMediaType(mediaType).find((g) => String(g.id) === genre)?.name ??
      CATALOG_GENRES.find((g) => String(g.id) === genre)?.name;
    if (genreName) {
      fallback = fallback.filter((item) => item.primaryGenre === genreName);
    }
  }
  if (sort === 'rating_desc' || movieConfig?.defaultDiscoverSort === 'vote_average.desc') {
    fallback = [...fallback].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
  } else if (sort === 'release_desc') {
    fallback = [...fallback].sort(
      (a, b) => Number(b.releaseYear || 0) - Number(a.releaseYear || 0)
    );
  } else if (sort === 'oldest') {
    fallback = [...fallback].sort(
      (a, b) => Number(a.releaseYear || 0) - Number(b.releaseYear || 0)
    );
  } else if (sort === 'title_asc') {
    fallback = [...fallback].sort((a, b) => a.title.localeCompare(b.title));
  }
  return { items: fallback, totalPages: 1, isFallback: true };
}

export async function searchTmdb(
  query: string,
  type: 'multi' | MediaType = 'multi'
): Promise<{ items: MediaCardItem[]; isFallback: boolean }> {
  const clean = query.trim();
  if (!clean) return { items: [], isFallback: false };

  if (/^\d+$/.test(clean) && type !== 'multi') {
    try {
      const { detail } = await fetchMediaDetails(type, Number(clean));
      return {
        items: [
          {
            id: `tmdb-${type}-${detail.tmdbId}`,
            tmdbId: detail.tmdbId,
            mediaType: type,
            title: detail.title,
            posterUrl: detail.posterUrl,
            backdropUrl: detail.backdropUrl,
            rating: detail.voteAverage,
            releaseYear: detail.releaseYear,
            primaryGenre: detail.genres[0] ?? null,
            releaseType: 'WEB-DL',
            resolution: '1080p',
            qualityLabel: '1080p',
            overview: detail.overview,
          },
        ],
        isFallback: false,
      };
    } catch {
      // Fall through to text search
    }
  }

  try {
    const res = await tmdbFetch<RawTmdbListResponse>(
      `/search/${type}`,
      { query: clean, page: 1, include_adult: 'false' },
      5 * 60 * 1000
    );
    const forced = type === 'multi' ? undefined : type;
    const items = res.results
      .map((item) => mapTmdbItem(item, forced))
      .filter((x): x is MediaCardItem => x !== null);
    return { items, isFallback: false };
  } catch {
    const lower = clean.toLowerCase();
    return {
      items: FALLBACK_TRENDING.filter(
        (item) =>
          (type === 'multi' || item.mediaType === type) && item.title.toLowerCase().includes(lower)
      ),
      isFallback: true,
    };
  }
}

export type ParsedTmdbInput =
  | { kind: 'url'; mediaType: MediaType; tmdbId: number }
  | { kind: 'id'; tmdbId: number }
  | { kind: 'query'; query: string };

export function parseTmdbSmartInput(raw: string): ParsedTmdbInput {
  const trimmed = raw.trim();
  const urlMatch = trimmed.match(/(?:themoviedb\.org\/|^\/?)(movie|tv)\/(\d+)/i);
  if (urlMatch) {
    return {
      kind: 'url',
      mediaType: urlMatch[1].toLowerCase() === 'tv' ? 'tv' : 'movie',
      tmdbId: Number.parseInt(urlMatch[2], 10),
    };
  }
  if (/^\d+$/.test(trimmed)) {
    return { kind: 'id', tmdbId: Number.parseInt(trimmed, 10) };
  }
  return { kind: 'query', query: trimmed };
}

function detailToCardItem(detail: MediaDetail): MediaCardItem {
  return {
    id: `tmdb-${detail.mediaType}-${detail.tmdbId}`,
    tmdbId: detail.tmdbId,
    mediaType: detail.mediaType,
    title: detail.title,
    posterUrl: detail.posterUrl,
    backdropUrl: detail.backdropUrl,
    rating: detail.voteAverage,
    releaseYear: detail.releaseYear,
    originalLanguage: detail.originalLanguage ?? null,
    primaryGenre: detail.genres[0] ?? null,
    releaseType: 'WEB-DL',
    overview: detail.overview,
  };
}

export async function autocompleteTmdbInput(raw: string): Promise<MediaCardItem[]> {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  const parsed = parseTmdbSmartInput(trimmed);

  if (parsed.kind === 'url') {
    if (!Number.isInteger(parsed.tmdbId) || parsed.tmdbId <= 0) return [];
    const res = await fetchMediaDetails(parsed.mediaType, parsed.tmdbId);
    if (!res.isFallback) {
      return [detailToCardItem(res.detail)];
    }
    const pool = [...FALLBACK_TRENDING, ...FALLBACK_TOP_RATED];
    return pool.filter(
      (item) => item.mediaType === parsed.mediaType && item.tmdbId === parsed.tmdbId
    );
  }

  if (parsed.kind === 'id') {
    if (!Number.isInteger(parsed.tmdbId) || parsed.tmdbId <= 0) return [];
    const [movieRes, tvRes] = await Promise.all([
      fetchMediaDetails('movie', parsed.tmdbId),
      fetchMediaDetails('tv', parsed.tmdbId),
    ]);
    const matched: MediaCardItem[] = [];
    if (!movieRes.isFallback) {
      matched.push(detailToCardItem(movieRes.detail));
    }
    if (!tvRes.isFallback) {
      matched.push(detailToCardItem(tvRes.detail));
    }
    if (matched.length > 0) {
      return matched;
    }
    const seen = new Set<string>();
    const fallbackMatches: MediaCardItem[] = [];
    for (const item of [...FALLBACK_TRENDING, ...FALLBACK_TOP_RATED]) {
      const key = `${item.mediaType}-${item.tmdbId}`;
      if (item.tmdbId === parsed.tmdbId && !seen.has(key)) {
        seen.add(key);
        fallbackMatches.push(item);
      }
    }
    return fallbackMatches;
  }

  if (parsed.query.length < 2) return [];
  const res = await searchTmdb(parsed.query, 'multi');
  return res.items.slice(0, 8);
}

export function mapTmdbSeriesStatus(status: string | null | undefined): SeriesStatus {
  const normalized = (status || '').trim().toLowerCase();
  if (normalized === 'ended' || normalized === 'canceled' || normalized === 'cancelled') {
    return 'Complete';
  }
  return 'Ongoing';
}

interface RawTmdbDetailResponse {
  id: number;
  title?: string;
  name?: string;
  tagline?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  release_date?: string;
  first_air_date?: string;
  original_language?: string;
  runtime?: number | null;
  episode_run_time?: number[];
  vote_average?: number;
  vote_count?: number;
  status?: string;
  seasons?: {
    season_number: number;
    name: string;
    episode_count: number;
  }[];
  genres?: { id: number; name: string }[];
  credits?: {
    cast?: {
      id: number;
      name: string;
      character: string;
      profile_path: string | null;
    }[];
  };
  videos?: {
    results?: TmdbVideo[];
  };
  recommendations?: {
    results?: RawTmdbListItem[];
  };
}

export async function fetchMediaDetails(
  mediaType: MediaType,
  tmdbId: number
): Promise<{ detail: MediaDetail; isFallback: boolean }> {
  try {
    const res = await tmdbFetch<RawTmdbDetailResponse>(
      `/${mediaType}/${tmdbId}`,
      { append_to_response: 'credits,videos,recommendations' },
      60 * 60 * 1000
    );

    const releaseDate = res.release_date || res.first_air_date || null;
    const releaseYear = releaseDate && releaseDate.length >= 4 ? releaseDate.slice(0, 4) : null;
    const runtimeMinutes =
      res.runtime ??
      (Array.isArray(res.episode_run_time) ? (res.episode_run_time[0] ?? null) : null);

    const videos = res.videos?.results ?? [];
    const trailer =
      videos.find((v) => v.site === 'YouTube' && v.type === 'Trailer' && v.official) ||
      videos.find((v) => v.site === 'YouTube' && v.type === 'Trailer') ||
      videos.find((v) => v.site === 'YouTube');

    const cast: CastMember[] = (res.credits?.cast ?? []).slice(0, 12).map((c) => ({
      id: c.id,
      name: c.name,
      character: c.character,
      profileUrl: c.profile_path ? getTmdbImageUrl(c.profile_path, 'w185') : null,
    }));

    const seasons: TmdbSeasonSummary[] =
      mediaType === 'tv'
        ? (res.seasons ?? [])
            .filter((s) => s.season_number >= 1)
            .map((s) => ({
              seasonNumber: s.season_number,
              name: s.name || `Season ${s.season_number}`,
              episodeCount: s.episode_count ?? 0,
            }))
        : [];

    const recommendations = (res.recommendations?.results ?? [])
      .map((item) =>
        mapTmdbItem(
          item,
          item.media_type === 'tv' || item.media_type === 'movie' ? undefined : mediaType
        )
      )
      .filter((x): x is MediaCardItem => x !== null)
      .slice(0, 12);

    return {
      isFallback: false,
      detail: {
        tmdbId: res.id,
        mediaType,
        title: res.title || res.name || `TMDB #${res.id}`,
        tagline: res.tagline || null,
        overview: res.overview || 'Sinopsis belum tersedia.',
        posterUrl: getTmdbImageUrl(res.poster_path, 'w342'),
        backdropUrl: res.backdrop_path ? getTmdbImageUrl(res.backdrop_path, 'w1280') : null,
        releaseDate,
        releaseYear,
        originalLanguage: res.original_language || null,
        runtimeMinutes,
        voteAverage:
          typeof res.vote_average === 'number' ? Math.round(res.vote_average * 10) / 10 : null,
        voteCount: res.vote_count ?? null,
        genres: (res.genres ?? []).map((g) => g.name),
        statusLabel: res.status ?? null,
        seriesStatus: mediaType === 'tv' ? mapTmdbSeriesStatus(res.status) : null,
        seasons,
        cast,
        trailerUrl: trailer ? `https://www.youtube.com/watch?v=${trailer.key}` : null,
        recommendations,
      },
    };
  } catch {
    return {
      isFallback: true,
      detail: getFallbackDetail(mediaType, tmdbId),
    };
  }
}

interface RawTmdbSeasonResponse {
  episodes?: {
    episode_number: number;
    name?: string;
    overview?: string;
    runtime?: number | null;
    still_path?: string | null;
  }[];
}

export async function fetchTmdbSeasonEpisodes(
  tmdbId: number,
  seasonNumber: number
): Promise<TmdbSeasonEpisode[]> {
  try {
    const res = await tmdbFetch<RawTmdbSeasonResponse>(
      `/tv/${tmdbId}/season/${seasonNumber}`,
      {},
      60 * 60 * 1000
    );
    return (res.episodes ?? []).map((ep) => ({
      episodeNumber: ep.episode_number,
      name: ep.name || `Episode ${ep.episode_number}`,
      overview: ep.overview || '',
      runtimeMinutes: ep.runtime ?? null,
      stillUrl: ep.still_path ? getTmdbImageUrl(ep.still_path, 'w342') : null,
    }));
  } catch {
    return [];
  }
}
