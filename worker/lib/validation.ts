import type { MediaType, PostStatus, ReleaseType, SeriesStatus, VideoResolution } from '../types';

export const ALLOWED_RELEASE_TYPES: readonly ReleaseType[] = ['WEB-DL', 'BluRay', 'CAM'];
export const ALLOWED_RESOLUTIONS: readonly VideoResolution[] = ['480p', '720p', '1080p', '2160p'];
export const ALLOWED_SERIES_STATUSES: readonly SeriesStatus[] = ['Ongoing', 'Complete'];

export interface ValidatedEpisodeInput {
  season_number: number;
  episode_number: number;
  title: string | null;
  video_url: string;
  video_servers: string | null;
}

export interface ValidatedPostPayload {
  tmdb_id: number;
  media_type: MediaType;
  title: string;
  slug: string;
  video_url: string;
  video_servers: string | null;
  thumbnail_url: string;
  backdrop_url: string | null;
  quality_label: string;
  release_type: ReleaseType;
  resolution: VideoResolution;
  series_status: SeriesStatus | null;
  release_year: string | null;
  original_language: string | null;
  vote_average: number | null;
  markdown_content: string | null;
  is_featured: number;
  is_trending: number;
  status: PostStatus;
  published_at: string;
  episodes: ValidatedEpisodeInput[] | null;
}

export function isSafeHttpUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return base || 'untitled';
}

export function sanitizeMarkdownInput(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const stripped = trimmed
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '')
    .replace(/on\w+\s*=\s*(['"]).*?\1/gi, '');

  return stripped.slice(0, 50_000) || null;
}

export function parseIsoTimestamp(raw: unknown): string {
  if (typeof raw === 'string' && raw.trim()) {
    const date = new Date(raw.trim());
    if (!Number.isNaN(date.getTime())) {
      return date.toISOString();
    }
  }
  return new Date().toISOString();
}

export function validateBackupServers(
  raw: unknown
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null || raw === '') {
    return { ok: true, value: null };
  }

  let list: unknown = raw;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      return { ok: false, error: 'Format video_servers tidak valid.' };
    }
  }

  if (!Array.isArray(list)) {
    return { ok: false, error: 'video_servers harus berupa array URL.' };
  }

  const validUrls: string[] = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (!isSafeHttpUrl(trimmed)) {
      return {
        ok: false,
        error: 'Setiap URL Server cadangan (Server 2–5) wajib berupa URL http/https yang valid.',
      };
    }
    validUrls.push(trimmed);
    if (validUrls.length >= 4) break;
  }

  return { ok: true, value: validUrls.length > 0 ? JSON.stringify(validUrls) : null };
}

export function validatePostPayload(
  body: Record<string, unknown>
): { ok: true; data: ValidatedPostPayload } | { ok: false; error: string } {
  const rawTmdbId = Number(body.tmdb_id);
  if (!Number.isInteger(rawTmdbId) || rawTmdbId <= 0) {
    return { ok: false, error: 'TMDB ID harus berupa angka bulat positif.' };
  }

  const mediaType: MediaType = body.media_type === 'tv' ? 'tv' : 'movie';

  // Validate optional episodes array for TV Series
  let validatedEpisodes: ValidatedEpisodeInput[] | null = null;
  if (mediaType === 'tv' && Array.isArray(body.episodes)) {
    validatedEpisodes = [];
    const seenSlots = new Set<string>();
    for (const rawEp of body.episodes) {
      if (!rawEp || typeof rawEp !== 'object') continue;
      const epObj = rawEp as Record<string, unknown>;
      const seasonNum = Number(epObj.season_number);
      const episodeNum = Number(epObj.episode_number);
      if (
        !Number.isInteger(seasonNum) ||
        seasonNum <= 0 ||
        !Number.isInteger(episodeNum) ||
        episodeNum <= 0
      ) {
        return { ok: false, error: 'Nomor season dan episode harus berupa angka bulat positif.' };
      }
      if (!isSafeHttpUrl(epObj.video_url)) {
        return {
          ok: false,
          error: `URL Video pada Season ${seasonNum} Episode ${episodeNum} wajib berupa URL http/https yang valid.`,
        };
      }
      const slot = `${seasonNum}:${episodeNum}`;
      if (seenSlots.has(slot)) {
        return {
          ok: false,
          error: `Duplikat slot Season ${seasonNum} Episode ${episodeNum}.`,
        };
      }
      seenSlots.add(slot);
      const epServers = validateBackupServers(epObj.video_servers);
      if (!epServers.ok) {
        return {
          ok: false,
          error: `Season ${seasonNum} Episode ${episodeNum}: ${epServers.error}`,
        };
      }
      const epTitle =
        typeof epObj.title === 'string' && epObj.title.trim()
          ? epObj.title.trim().slice(0, 200)
          : null;
      validatedEpisodes.push({
        season_number: seasonNum,
        episode_number: episodeNum,
        title: epTitle,
        video_url: epObj.video_url.trim(),
        video_servers: epServers.value,
      });
    }
  }

  // Required video_url (for TV with episodes, fallback to first episode's video_url if main video_url omitted)
  const fallbackEpisodeVideo = validatedEpisodes?.[0]?.video_url;
  const resolvedVideoUrl = isSafeHttpUrl(body.video_url)
    ? body.video_url.trim()
    : mediaType === 'tv' && fallbackEpisodeVideo
      ? fallbackEpisodeVideo
      : '';

  if (!resolvedVideoUrl) {
    return {
      ok: false,
      error: 'URL Video wajib diisi dan harus berupa URL http/https yang valid.',
    };
  }

  const postServers = validateBackupServers(body.video_servers);
  if (!postServers.ok) {
    return { ok: false, error: postServers.error };
  }

  // Required thumbnail_url
  if (!isSafeHttpUrl(body.thumbnail_url)) {
    return {
      ok: false,
      error: 'Gambar / Thumbnail wajib diisi dan harus berupa URL http/https yang valid.',
    };
  }

  // Strict Release Type validation (default WEB-DL if omitted, reject invalid strings)
  const rawRelease =
    body.release_type === undefined || body.release_type === null || body.release_type === ''
      ? 'WEB-DL'
      : String(body.release_type).trim();
  if (!ALLOWED_RELEASE_TYPES.includes(rawRelease as ReleaseType)) {
    return {
      ok: false,
      error: `Sumber rilisan harus salah satu dari: ${ALLOWED_RELEASE_TYPES.join(', ')}.`,
    };
  }
  const releaseType = rawRelease as ReleaseType;

  // Optional Video Resolution validation (default 1080p if omitted, reject invalid strings)
  const hasExplicitResolution =
    body.resolution !== undefined &&
    body.resolution !== null &&
    String(body.resolution).trim() !== '';
  const rawResolution = hasExplicitResolution ? String(body.resolution).trim() : '1080p';
  if (!ALLOWED_RESOLUTIONS.includes(rawResolution as VideoResolution)) {
    return {
      ok: false,
      error: `Resolusi video tidak valid (${ALLOWED_RESOLUTIONS.join(', ')}).`,
    };
  }
  const resolution = rawResolution as VideoResolution;

  // Series status (only for TV)
  let seriesStatus: SeriesStatus | null = null;
  if (mediaType === 'tv') {
    const rawSeriesStatus =
      body.series_status === undefined || body.series_status === null || body.series_status === ''
        ? 'Ongoing'
        : String(body.series_status).trim();
    if (!ALLOWED_SERIES_STATUSES.includes(rawSeriesStatus as SeriesStatus)) {
      return {
        ok: false,
        error: `Status serial harus salah satu dari: ${ALLOWED_SERIES_STATUSES.join(', ')}.`,
      };
    }
    seriesStatus = rawSeriesStatus as SeriesStatus;
  }

  const rawTitle = typeof body.title === 'string' ? body.title.trim() : '';
  const title = (rawTitle || `TMDB #${rawTmdbId}`).slice(0, 200);

  const rawSlug = typeof body.slug === 'string' && body.slug.trim() ? body.slug.trim() : title;
  const slug = slugify(rawSlug);

  const backdropUrl = isSafeHttpUrl(body.backdrop_url) ? body.backdrop_url.trim() : null;
  const qualityLabel = hasExplicitResolution ? `${releaseType} ${resolution}` : releaseType;
  const releaseYear =
    typeof body.release_year === 'string' && /^\d{4}$/.test(body.release_year.trim())
      ? body.release_year.trim()
      : null;
  const originalLanguage =
    typeof body.original_language === 'string' &&
    /^[a-z]{2,5}$/i.test(body.original_language.trim())
      ? body.original_language.trim().toLowerCase()
      : null;

  const rawVote =
    body.vote_average !== null && body.vote_average !== undefined
      ? Number(body.vote_average)
      : null;
  const voteAverage =
    rawVote !== null && Number.isFinite(rawVote) && rawVote >= 0 && rawVote <= 10
      ? Math.round(rawVote * 10) / 10
      : null;

  const markdownContent = sanitizeMarkdownInput(body.markdown_content);
  const isFeatured =
    body.is_featured === true || body.is_featured === 1 || body.is_featured === '1' ? 1 : 0;
  const isTrending =
    body.is_trending === true || body.is_trending === 1 || body.is_trending === '1' ? 1 : 0;
  const status: PostStatus = body.status === 'draft' ? 'draft' : 'published';
  const publishedAt = parseIsoTimestamp(body.published_at);

  return {
    ok: true,
    data: {
      tmdb_id: rawTmdbId,
      media_type: mediaType,
      title,
      slug,
      video_url: resolvedVideoUrl,
      video_servers: postServers.value,
      thumbnail_url: body.thumbnail_url.trim(),
      backdrop_url: backdropUrl,
      quality_label: qualityLabel,
      release_type: releaseType,
      resolution,
      series_status: seriesStatus,
      release_year: releaseYear,
      original_language: originalLanguage,
      vote_average: voteAverage,
      markdown_content: markdownContent,
      is_featured: isFeatured,
      is_trending: isTrending,
      status,
      published_at: publishedAt,
      episodes: validatedEpisodes,
    },
  };
}

export interface ValidatedRegisterPayload {
  username: string;
  email: string;
  password: string;
}

export interface ValidatedLoginPayload {
  identifier: string;
  password: string;
}

export function validateRegisterPayload(
  body: Record<string, unknown>
): { ok: true; data: ValidatedRegisterPayload } | { ok: false; error: string } {
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (username.length < 3 || username.length > 30) {
    return { ok: false, error: 'Username harus terdiri dari 3 hingga 30 karakter.' };
  }
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*[a-zA-Z0-9]$/.test(username)) {
    return {
      ok: false,
      error: 'Username hanya boleh berisi huruf, angka, titik, garis bawah, atau tanda hubung.',
    };
  }
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: 'Format email tidak valid.' };
  }
  if (password.length < 6 || password.length > 128) {
    return { ok: false, error: 'Password minimal 6 karakter (maksimal 128 karakter).' };
  }

  return {
    ok: true,
    data: { username, email, password },
  };
}

export function validateLoginPayload(
  body: Record<string, unknown>
): { ok: true; data: ValidatedLoginPayload } | { ok: false; error: string } {
  const rawIdentifier = body.identifier ?? body.username ?? body.email;
  const identifier = typeof rawIdentifier === 'string' ? rawIdentifier.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!identifier) {
    return { ok: false, error: 'Username atau email wajib diisi.' };
  }
  if (!password) {
    return { ok: false, error: 'Password wajib diisi.' };
  }

  return {
    ok: true,
    data: { identifier, password },
  };
}

export interface ValidatedLibraryMediaMeta {
  tmdb_id: number;
  media_type: MediaType;
  post_slug: string | null;
  title: string;
  poster_url: string;
  backdrop_url: string | null;
  release_year: string | null;
  vote_average: number | null;
  release_type: string | null;
  resolution: string | null;
}

export interface ValidatedWatchHistoryPayload extends ValidatedLibraryMediaMeta {
  season_number: number | null;
  episode_number: number | null;
  episode_title: string | null;
  position_seconds: number;
  duration_seconds: number | null;
}

function validateLibraryMediaMeta(
  body: Record<string, unknown>
): { ok: true; data: ValidatedLibraryMediaMeta } | { ok: false; error: string } {
  const tmdbId = Number(body.tmdb_id);
  if (!Number.isInteger(tmdbId) || tmdbId <= 0) {
    return { ok: false, error: 'tmdb_id harus berupa angka positif.' };
  }

  const mediaType: MediaType = body.media_type === 'tv' ? 'tv' : 'movie';
  const rawTitle = typeof body.title === 'string' ? body.title.trim() : '';
  if (!rawTitle) {
    return { ok: false, error: 'title wajib diisi.' };
  }

  const posterUrl = isSafeHttpUrl(body.poster_url) ? body.poster_url.trim() : '';
  const backdropUrl = isSafeHttpUrl(body.backdrop_url) ? body.backdrop_url.trim() : null;
  const postSlug =
    typeof body.post_slug === 'string' && body.post_slug.trim()
      ? body.post_slug.trim().slice(0, 120)
      : null;
  const releaseYear =
    typeof body.release_year === 'string' && /^\d{4}$/.test(body.release_year.trim())
      ? body.release_year.trim()
      : null;

  const rawVote =
    body.vote_average !== null && body.vote_average !== undefined
      ? Number(body.vote_average)
      : null;
  const voteAverage =
    rawVote !== null && Number.isFinite(rawVote) && rawVote >= 0 && rawVote <= 10
      ? Math.round(rawVote * 10) / 10
      : null;

  const releaseType =
    typeof body.release_type === 'string' && body.release_type.trim()
      ? body.release_type.trim().slice(0, 32)
      : null;
  const resolution =
    typeof body.resolution === 'string' && body.resolution.trim()
      ? body.resolution.trim().slice(0, 32)
      : null;

  return {
    ok: true,
    data: {
      tmdb_id: tmdbId,
      media_type: mediaType,
      post_slug: postSlug,
      title: rawTitle.slice(0, 200),
      poster_url: posterUrl,
      backdrop_url: backdropUrl,
      release_year: releaseYear,
      vote_average: voteAverage,
      release_type: releaseType,
      resolution,
    },
  };
}

export function validateBookmarkPayload(
  body: Record<string, unknown>
): { ok: true; data: ValidatedLibraryMediaMeta } | { ok: false; error: string } {
  return validateLibraryMediaMeta(body);
}

export function validateWatchHistoryPayload(
  body: Record<string, unknown>
): { ok: true; data: ValidatedWatchHistoryPayload } | { ok: false; error: string } {
  const base = validateLibraryMediaMeta(body);
  if (!base.ok) return base;

  const rawSeason =
    body.season_number !== null && body.season_number !== undefined
      ? Number(body.season_number)
      : null;
  const rawEpisode =
    body.episode_number !== null && body.episode_number !== undefined
      ? Number(body.episode_number)
      : null;

  const seasonNumber =
    rawSeason !== null && Number.isInteger(rawSeason) && rawSeason >= 0 && rawSeason <= 200
      ? rawSeason
      : null;
  const episodeNumber =
    rawEpisode !== null && Number.isInteger(rawEpisode) && rawEpisode > 0 && rawEpisode <= 5000
      ? rawEpisode
      : null;

  const episodeTitle =
    typeof body.episode_title === 'string' && body.episode_title.trim()
      ? body.episode_title.trim().slice(0, 200)
      : null;

  const rawPos = Number(body.position_seconds ?? 0);
  const positionSeconds =
    Number.isFinite(rawPos) && rawPos >= 0 ? Math.min(86400, Math.floor(rawPos)) : 0;

  const rawDuration =
    body.duration_seconds !== null && body.duration_seconds !== undefined
      ? Number(body.duration_seconds)
      : null;
  const durationSeconds =
    rawDuration !== null && Number.isFinite(rawDuration) && rawDuration > 0
      ? Math.min(86400, Math.floor(rawDuration))
      : null;

  return {
    ok: true,
    data: {
      ...base.data,
      season_number: base.data.media_type === 'tv' ? seasonNumber : null,
      episode_number: base.data.media_type === 'tv' ? episodeNumber : null,
      episode_title: base.data.media_type === 'tv' ? episodeTitle : null,
      position_seconds: positionSeconds,
      duration_seconds: durationSeconds,
    },
  };
}

export interface ValidatedContentRequestPayload {
  title: string;
  normalized_title: string;
  media_type: MediaType;
  tmdb_id: number | null;
  release_year: string | null;
  poster_url: string | null;
  backdrop_url: string | null;
  vote_average: number | null;
  notes: string | null;
}

export function normalizeRequestTitle(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function validateContentRequestPayload(
  body: Record<string, unknown>
): { ok: true; data: ValidatedContentRequestPayload } | { ok: false; error: string } {
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (!title || title.length > 200) {
    return {
      ok: false,
      error: 'Judul film atau serial wajib diisi (maksimal 200 karakter).',
    };
  }

  const mediaType: MediaType = body.media_type === 'tv' ? 'tv' : 'movie';

  const rawTmdbId =
    body.tmdb_id !== null && body.tmdb_id !== undefined && body.tmdb_id !== ''
      ? Number(body.tmdb_id)
      : null;
  if (rawTmdbId !== null && (!Number.isInteger(rawTmdbId) || rawTmdbId <= 0)) {
    return { ok: false, error: 'TMDB ID tidak valid.' };
  }

  const rawYear = typeof body.release_year === 'string' ? body.release_year.trim() : '';
  if (rawYear && !/^\d{4}$/.test(rawYear)) {
    return { ok: false, error: 'Tahun rilis harus berupa 4 digit angka (contoh: 2024).' };
  }

  const posterUrl = isSafeHttpUrl(body.poster_url) ? body.poster_url.trim() : null;
  const backdropUrl = isSafeHttpUrl(body.backdrop_url) ? body.backdrop_url.trim() : null;

  const rawVote =
    body.vote_average !== null && body.vote_average !== undefined && body.vote_average !== ''
      ? Number(body.vote_average)
      : null;
  const voteAverage =
    rawVote !== null && Number.isFinite(rawVote) && rawVote >= 0 && rawVote <= 10
      ? Math.round(rawVote * 10) / 10
      : null;

  const rawNotes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 1000) : '';

  return {
    ok: true,
    data: {
      title,
      normalized_title: normalizeRequestTitle(title),
      media_type: mediaType,
      tmdb_id: rawTmdbId,
      release_year: rawYear || null,
      poster_url: posterUrl,
      backdrop_url: backdropUrl,
      vote_average: voteAverage,
      notes: rawNotes || null,
    },
  };
}
