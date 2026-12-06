import { maskSecretPreview } from './vps';
import type { Env, MediaType } from '../types';

export const SUBSOURCE_API_BASE = 'https://api.subsource.net/api/v1';
export const SUBSOURCE_SETTINGS_KEYS = {
  apiKey: 'subsource_api_key',
} as const;

export const ALLOWED_SUBSOURCE_LANGUAGES = ['indonesian', 'english'] as const;
export type AllowedSubsourceLanguage = (typeof ALLOWED_SUBSOURCE_LANGUAGES)[number];

export interface ResolvedSubsourceConfig {
  apiKey: string;
  source: 'd1' | 'env' | 'none';
}

export interface SubsourceMovieItem {
  movieId: number;
  title: string;
  alternateTitle: string | null;
  type: 'movie' | 'tvseries';
  releaseYear: number | null;
  imdbId: string | null;
  season: number | null;
  subtitleCount: number;
  posterUrl: string | null;
  subsourceLink: string | null;
}

export interface SubsourceSubtitleItem {
  subtitleId: number;
  movieId: number;
  language: AllowedSubsourceLanguage;
  isoLang: 'ind' | 'eng';
  languageLabel: 'Indonesia' | 'English';
  releaseInfo: string[];
  primaryRelease: string;
  commentary: string | null;
  files: number;
  size: number | null;
  downloads: number;
  hearingImpaired: boolean;
  foreignParts: boolean;
  productionType: string | null;
  releaseType: string | null;
  preview: string | null;
  uploader: string | null;
  createdAt: string | null;
}

export interface SubsourceApiError {
  ok: false;
  status: 400 | 401 | 404 | 429 | 502 | 503 | 504;
  code:
    | 'SUBSOURCE_NOT_CONFIGURED'
    | 'SUBSOURCE_AUTH_FAILED'
    | 'SUBSOURCE_RATE_LIMITED'
    | 'SUBSOURCE_TIMEOUT'
    | 'SUBSOURCE_UNREACHABLE'
    | 'SUBSOURCE_ERROR';
  error: string;
}

export function normalizeAllowedSubsourceLanguage(
  raw: unknown
): AllowedSubsourceLanguage | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase();
  if (cleaned === 'indonesian' || cleaned === 'id' || cleaned === 'ind') return 'indonesian';
  if (cleaned === 'english' || cleaned === 'en' || cleaned === 'eng') return 'english';
  return null;
}

export function subsourceLanguageToIso(lang: AllowedSubsourceLanguage): 'ind' | 'eng' {
  return lang === 'indonesian' ? 'ind' : 'eng';
}

export function subsourceLanguageLabel(lang: AllowedSubsourceLanguage): 'Indonesia' | 'English' {
  return lang === 'indonesian' ? 'Indonesia' : 'English';
}

export function buildSubsourceLanguageParam(
  requested?: string | null
): 'indonesian,english' | 'indonesian' | 'english' {
  const normalized = normalizeAllowedSubsourceLanguage(requested);
  if (normalized === 'indonesian') return 'indonesian';
  if (normalized === 'english') return 'english';
  return 'indonesian,english';
}

export async function getResolvedSubsourceConfig(env: Env): Promise<ResolvedSubsourceConfig> {
  if (env.DB) {
    try {
      const row = await env.DB.prepare('SELECT value FROM settings WHERE key = ? LIMIT 1')
        .bind(SUBSOURCE_SETTINGS_KEYS.apiKey)
        .first<{ value: string | null }>();
      const dbKey = (row?.value || '').trim();
      if (dbKey) {
        return { apiKey: dbKey, source: 'd1' };
      }
    } catch {
      // Fall back to env binding
    }
  }

  const envKey = (env.SUBSOURCE_API_KEY || '').trim();
  if (envKey) {
    return { apiKey: envKey, source: 'env' };
  }

  return { apiKey: '', source: 'none' };
}

export async function saveSubsourceApiKey(db: D1Database, apiKey: string): Promise<void> {
  const nowIso = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         value = excluded.value,
         updated_at = excluded.updated_at`
    )
    .bind(SUBSOURCE_SETTINGS_KEYS.apiKey, apiKey.trim(), nowIso)
    .run();
}

export async function deleteSubsourceApiKey(db: D1Database): Promise<void> {
  await db
    .prepare('DELETE FROM settings WHERE key = ?')
    .bind(SUBSOURCE_SETTINGS_KEYS.apiKey)
    .run();
}

export function maskSubsourceApiKey(apiKey: string): string | null {
  return maskSecretPreview(apiKey);
}

export async function callSubsourceJson<T = unknown>(
  apiKey: string,
  path: string,
  timeoutMs = 12_000
): Promise<{ ok: true; data: T } | SubsourceApiError> {
  if (!apiKey.trim()) {
    return {
      ok: false,
      status: 503,
      code: 'SUBSOURCE_NOT_CONFIGURED',
      error:
        'SubSource API Key belum dikonfigurasi. Atur di Pengaturan Global CMS (D1) terlebih dahulu.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${SUBSOURCE_API_BASE}${path}`, {
      method: 'GET',
      headers: {
        'X-API-Key': apiKey.trim(),
        Accept: 'application/json',
        'User-Agent': 'CineVault-Worker/1.0',
      },
      signal: controller.signal,
    });

    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        status: 401,
        code: 'SUBSOURCE_AUTH_FAILED',
        error: 'SubSource API Key tidak valid atau ditolak. Periksa kembali API Key Anda.',
      };
    }

    if (res.status === 429) {
      return {
        ok: false,
        status: 429,
        code: 'SUBSOURCE_RATE_LIMITED',
        error: 'Batas rate-limit SubSource API tercapai. Tunggu beberapa saat lalu coba lagi.',
      };
    }

    if (!res.ok) {
      const apiMsg =
        (typeof body?.message === 'string' && body.message) ||
        (typeof body?.error === 'string' && body.error) ||
        `SubSource API mengembalikan HTTP ${res.status}.`;
      return {
        ok: false,
        status: res.status === 404 ? 404 : res.status >= 400 && res.status < 500 ? 400 : 502,
        code: 'SUBSOURCE_ERROR',
        error: apiMsg,
      };
    }

    return { ok: true, data: (body ?? {}) as T };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        ok: false,
        status: 504,
        code: 'SUBSOURCE_TIMEOUT',
        error: 'Permintaan ke SubSource API melebihi batas waktu (timeout).',
      };
    }
    return {
      ok: false,
      status: 503,
      code: 'SUBSOURCE_UNREACHABLE',
      error: 'Gagal terhubung ke server SubSource API. Coba lagi beberapa saat.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export function normalizeSubsourceMovie(raw: unknown): SubsourceMovieItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const movieId = Number(item.movieId);
  if (!Number.isInteger(movieId) || movieId <= 0) return null;

  const title = typeof item.title === 'string' ? item.title.trim() : '';
  if (!title) return null;

  const rawType = String(item.type || '').toLowerCase();
  const type: 'movie' | 'tvseries' = rawType === 'tvseries' || rawType === 'tv' ? 'tvseries' : 'movie';

  const yearNum = Number(item.releaseYear);
  const releaseYear = Number.isInteger(yearNum) && yearNum > 1800 && yearNum < 2200 ? yearNum : null;

  const seasonNum = item.season === null || item.season === undefined ? null : Number(item.season);
  const season = seasonNum !== null && Number.isInteger(seasonNum) && seasonNum >= 0 ? seasonNum : null;

  const posters =
    item.posters && typeof item.posters === 'object'
      ? (item.posters as Record<string, unknown>)
      : null;
  const posterCandidate = posters?.small || posters?.medium || posters?.original || null;
  const posterUrl =
    typeof posterCandidate === 'string' && /^https?:\/\//i.test(posterCandidate)
      ? posterCandidate
      : null;

  const subCount = Number(item.subtitleCount);

  return {
    movieId,
    title,
    alternateTitle:
      typeof item.alternateTitle === 'string' && item.alternateTitle.trim()
        ? item.alternateTitle.trim()
        : null,
    type,
    releaseYear,
    imdbId:
      typeof item.imdbId === 'string' && /^tt\d+$/i.test(item.imdbId.trim())
        ? item.imdbId.trim()
        : null,
    season,
    subtitleCount: Number.isFinite(subCount) && subCount >= 0 ? Math.trunc(subCount) : 0,
    posterUrl,
    subsourceLink:
      typeof item.subsourceLink === 'string' && /^https?:\/\//i.test(item.subsourceLink)
        ? item.subsourceLink
        : null,
  };
}

export function rankSubsourceMovies(
  movies: SubsourceMovieItem[],
  hints: {
    mediaType?: MediaType | null;
    year?: number | null;
    season?: number | null;
    imdbId?: string | null;
    title?: string | null;
  }
): SubsourceMovieItem[] {
  const desiredType =
    hints.mediaType === 'tv' ? 'tvseries' : hints.mediaType === 'movie' ? 'movie' : null;
  const normalizedTitle = (hints.title || '').trim().toLowerCase();

  const score = (m: SubsourceMovieItem): number => {
    let s = 0;
    if (hints.imdbId && m.imdbId && m.imdbId.toLowerCase() === hints.imdbId.toLowerCase()) {
      s += 200;
    }
    if (desiredType && m.type === desiredType) {
      s += 60;
    }
    if (hints.season !== null && hints.season !== undefined && m.season === hints.season) {
      s += 120;
    }
    if (hints.year && m.releaseYear) {
      if (m.releaseYear === hints.year) s += 80;
      else if (Math.abs(m.releaseYear - hints.year) === 1) s += 20;
    }
    if (normalizedTitle && m.title.toLowerCase() === normalizedTitle) {
      s += 50;
    }
    s += Math.min(m.subtitleCount, 500) * 0.05;
    return s;
  };

  return [...movies].sort((a, b) => score(b) - score(a));
}

export function normalizeAndFilterSubsourceSubtitles(
  rawList: unknown,
  allowedLangFilter?: AllowedSubsourceLanguage | null,
  releaseQuery?: string | null
): SubsourceSubtitleItem[] {
  if (!Array.isArray(rawList)) return [];

  const q = (releaseQuery || '').trim().toLowerCase();
  const result: SubsourceSubtitleItem[] = [];

  for (const raw of rawList) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const subtitleId = Number(item.subtitleId ?? item.id);
    const movieId = Number(item.movieId);
    if (!Number.isInteger(subtitleId) || subtitleId <= 0) continue;

    // STRICT FILTER: Only Indonesian and English allowed
    const lang = normalizeAllowedSubsourceLanguage(item.language);
    if (!lang) continue;
    if (allowedLangFilter && lang !== allowedLangFilter) continue;

    const releaseInfo = Array.isArray(item.releaseInfo)
      ? item.releaseInfo
          .filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
          .map((r) => r.trim())
      : [];
    const commentary =
      typeof item.commentary === 'string' && item.commentary.trim() ? item.commentary.trim() : null;
    const primaryRelease = releaseInfo[0] || commentary || `Subtitle #${subtitleId}`;

    if (q) {
      const haystack = `${primaryRelease} ${releaseInfo.join(' ')} ${commentary || ''}`.toLowerCase();
      if (!haystack.includes(q)) continue;
    }

    const contributors = Array.isArray(item.contributors) ? item.contributors : [];
    const firstContrib =
      contributors[0] && typeof contributors[0] === 'object'
        ? (contributors[0] as Record<string, unknown>)
        : null;
    const uploader =
      typeof firstContrib?.displayname === 'string' && firstContrib.displayname.trim()
        ? firstContrib.displayname.trim()
        : null;

    const filesCount = Number(item.files);
    const sizeNum = Number(item.size);
    const downloadsNum = Number(item.downloads);

    result.push({
      subtitleId,
      movieId: Number.isInteger(movieId) && movieId > 0 ? movieId : 0,
      language: lang,
      isoLang: subsourceLanguageToIso(lang),
      languageLabel: subsourceLanguageLabel(lang),
      releaseInfo,
      primaryRelease,
      commentary,
      files: Number.isInteger(filesCount) && filesCount > 0 ? filesCount : 1,
      size: Number.isFinite(sizeNum) && sizeNum > 0 ? Math.trunc(sizeNum) : null,
      downloads: Number.isFinite(downloadsNum) && downloadsNum >= 0 ? Math.trunc(downloadsNum) : 0,
      hearingImpaired: Boolean(item.hearingImpaired),
      foreignParts: Boolean(item.foreignParts),
      productionType: typeof item.productionType === 'string' ? item.productionType : null,
      releaseType: typeof item.releaseType === 'string' ? item.releaseType : null,
      preview: typeof item.preview === 'string' && item.preview.trim() ? item.preview.trim() : null,
      uploader,
      createdAt: typeof item.createdAt === 'string' ? item.createdAt : null,
    });
  }

  return result;
}

export async function lookupTmdbExternalIds(
  tmdbApiKey: string,
  mediaType: MediaType,
  tmdbId: number
): Promise<{ imdbId: string | null }> {
  const key = tmdbApiKey.trim();
  if (!key || !Number.isInteger(tmdbId) || tmdbId <= 0) {
    return { imdbId: null };
  }

  const isBearer = key.length > 50 && key.includes('.');
  const baseUrl = `https://api.themoviedb.org/3/${mediaType}/${tmdbId}/external_ids`;
  const url = isBearer ? baseUrl : `${baseUrl}?api_key=${encodeURIComponent(key)}`;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (isBearer) {
    headers.Authorization = `Bearer ${key}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    if (!res.ok) return { imdbId: null };
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    const imdbId =
      typeof data?.imdb_id === 'string' && /^tt\d+$/i.test(data.imdb_id.trim())
        ? data.imdb_id.trim()
        : null;
    return { imdbId };
  } catch {
    return { imdbId: null };
  } finally {
    clearTimeout(timer);
  }
}
