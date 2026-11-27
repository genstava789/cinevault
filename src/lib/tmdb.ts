import { FALLBACK_TOP_RATED, FALLBACK_TRENDING, getFallbackDetail } from '@/lib/fallbackData';
import type { CastMember, MediaCardItem, MediaDetail, MediaType, TmdbVideo } from '@/types/media';

const TMDB_BASE = 'https://api.themoviedb.org/3';
const TMDB_IMG_BASE = 'https://image.tmdb.org/t/p';
const STORAGE_KEY_OVERRIDE = 'cv_tmdb_api_key';
const CACHE_PREFIX = 'cv_tmdb_cache_v1:';

export function getTmdbCredential(): string {
  if (typeof window !== 'undefined') {
    const local = window.localStorage.getItem(STORAGE_KEY_OVERRIDE)?.trim();
    if (local) return local;
  }
  return (import.meta.env.VITE_TMDB_API_KEY || '').trim();
}

export function setTmdbCredentialOverride(key: string): void {
  if (typeof window === 'undefined') return;
  const trimmed = key.trim();
  if (trimmed) {
    window.localStorage.setItem(STORAGE_KEY_OVERRIDE, trimmed);
  } else {
    window.localStorage.removeItem(STORAGE_KEY_OVERRIDE);
  }
  // Clear cached TMDB responses so fresh API calls execute immediately
  for (let i = window.localStorage.length - 1; i >= 0; i--) {
    const k = window.localStorage.key(i);
    if (k?.startsWith(CACHE_PREFIX)) {
      window.localStorage.removeItem(k);
    }
  }
}

export function isTmdbConfigured(): boolean {
  const key = getTmdbCredential();
  return Boolean(key && key !== 'your_tmdb_api_key_or_read_access_token');
}

export function getTmdbImageUrl(
  path: string | null | undefined,
  size: 'w185' | 'w342' | 'w500' | 'w780' | 'original' = 'w500'
): string {
  if (!path) return '';
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  return `${TMDB_IMG_BASE}/${size}${path.startsWith('/') ? '' : '/'}${path}`;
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

async function tmdbFetch<T>(
  path: string,
  params: Record<string, string | number> = {},
  ttlMs = 15 * 60 * 1000
): Promise<T> {
  const cred = getTmdbCredential();
  if (!cred || cred === 'your_tmdb_api_key_or_read_access_token') {
    throw new Error('TMDB_KEY_MISSING');
  }

  const cacheKey = `${path}?${JSON.stringify(params)}`;
  const cached = readCache<T>(cacheKey);
  if (cached) return cached;

  const isBearer = cred.startsWith('eyJ') || cred.length > 40;
  const url = new URL(`${TMDB_BASE}${path}`);
  url.searchParams.set('language', 'en-US');
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, String(v));
  }
  if (!isBearer) {
    url.searchParams.set('api_key', cred);
  }

  const res = await fetch(url.toString(), {
    headers: {
      Accept: 'application/json',
      ...(isBearer ? { Authorization: `Bearer ${cred}` } : {}),
    },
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
  overview?: string;
}

interface RawTmdbListResponse {
  results: RawTmdbListItem[];
}

function mapTmdbItem(item: RawTmdbListItem, forcedType?: MediaType): MediaCardItem | null {
  const mediaType: MediaType | null =
    forcedType ?? (item.media_type === 'tv' ? 'tv' : item.media_type === 'movie' ? 'movie' : null);
  if (!mediaType) return null;

  const title = (item.title || item.name || '').trim();
  if (!title || !item.poster_path) return null;

  const rawDate = item.release_date || item.first_air_date || '';
  const releaseYear = rawDate.length >= 4 ? rawDate.slice(0, 4) : null;

  return {
    id: `tmdb-${mediaType}-${item.id}`,
    tmdbId: item.id,
    mediaType,
    title,
    posterUrl: getTmdbImageUrl(item.poster_path, 'w500'),
    backdropUrl: item.backdrop_path ? getTmdbImageUrl(item.backdrop_path, 'original') : null,
    rating: typeof item.vote_average === 'number' ? Math.round(item.vote_average * 10) / 10 : null,
    releaseYear,
    overview: item.overview || '',
  };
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
    // Graceful fallback when TMDB key isn't set or offline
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

    // Interleave movies and TV shows sorted by rating
    const merged = [...movieCards.slice(0, 10), ...tvCards.slice(0, 10)].sort(
      (a, b) => (b.rating ?? 0) - (a.rating ?? 0)
    );
    if (merged.length > 0) return { items: merged, isFallback: false };
  } catch {
    // Graceful fallback
  }
  return { items: FALLBACK_TOP_RATED, isFallback: true };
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

export async function searchTmdb(
  query: string,
  type: 'multi' | MediaType = 'multi'
): Promise<{ items: MediaCardItem[]; isFallback: boolean }> {
  const clean = query.trim();
  if (!clean) return { items: [], isFallback: false };

  // Support searching directly by numeric TMDB ID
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
  runtime?: number | null;
  episode_run_time?: number[];
  vote_average?: number;
  vote_count?: number;
  status?: string;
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
        posterUrl: getTmdbImageUrl(res.poster_path, 'w500'),
        backdropUrl: res.backdrop_path ? getTmdbImageUrl(res.backdrop_path, 'original') : null,
        releaseDate,
        releaseYear,
        runtimeMinutes,
        voteAverage:
          typeof res.vote_average === 'number' ? Math.round(res.vote_average * 10) / 10 : null,
        voteCount: res.vote_count ?? null,
        genres: (res.genres ?? []).map((g) => g.name),
        statusLabel: res.status ?? null,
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
