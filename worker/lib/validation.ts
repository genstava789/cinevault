import type { MediaType, PostStatus } from '../types';

export interface ValidatedPostPayload {
  tmdb_id: number;
  media_type: MediaType;
  title: string;
  slug: string;
  video_url: string;
  thumbnail_url: string;
  backdrop_url: string | null;
  quality_label: string | null;
  release_type: string;
  resolution: string;
  release_year: string | null;
  original_language: string | null;
  vote_average: number | null;
  markdown_content: string | null;
  is_trending: number;
  status: PostStatus;
  published_at: string;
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

  // Strip raw dangerous HTML blocks while preserving standard Markdown syntax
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

export function validatePostPayload(
  body: Record<string, unknown>
): { ok: true; data: ValidatedPostPayload } | { ok: false; error: string } {
  // 1. Required field: video_url
  if (!isSafeHttpUrl(body.video_url)) {
    return {
      ok: false,
      error: 'URL Video wajib diisi dan harus berupa URL http/https yang valid.',
    };
  }

  // 2. Required field: thumbnail_url
  if (!isSafeHttpUrl(body.thumbnail_url)) {
    return {
      ok: false,
      error: 'Gambar / Thumbnail wajib diisi dan harus berupa URL http/https yang valid.',
    };
  }

  // tmdb_id & media_type
  const rawTmdbId = Number(body.tmdb_id);
  if (!Number.isInteger(rawTmdbId) || rawTmdbId <= 0) {
    return { ok: false, error: 'TMDB ID harus berupa angka bulat positif.' };
  }

  const mediaType: MediaType = body.media_type === 'tv' ? 'tv' : 'movie';

  const rawTitle = typeof body.title === 'string' ? body.title.trim() : '';
  const title = (rawTitle || `TMDB #${rawTmdbId}`).slice(0, 200);

  const rawSlug = typeof body.slug === 'string' && body.slug.trim() ? body.slug.trim() : title;
  const slug = slugify(rawSlug);

  const backdropUrl = isSafeHttpUrl(body.backdrop_url) ? body.backdrop_url.trim() : null;
  const releaseType =
    typeof body.release_type === 'string' && body.release_type.trim()
      ? body.release_type.trim().slice(0, 24)
      : 'WEB-DL';
  const resolution =
    typeof body.resolution === 'string' && body.resolution.trim()
      ? body.resolution.trim().slice(0, 24)
      : typeof body.quality_label === 'string' && body.quality_label.trim()
        ? body.quality_label.trim().slice(0, 24)
        : '1080p';
  const qualityLabel =
    typeof body.quality_label === 'string' && body.quality_label.trim()
      ? body.quality_label.trim().slice(0, 32)
      : `${releaseType} ${resolution}`.slice(0, 32);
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
      video_url: body.video_url.trim(),
      thumbnail_url: body.thumbnail_url.trim(),
      backdrop_url: backdropUrl,
      quality_label: qualityLabel,
      release_type: releaseType,
      resolution,
      release_year: releaseYear,
      original_language: originalLanguage,
      vote_average: voteAverage,
      markdown_content: markdownContent,
      is_trending: isTrending,
      status,
      published_at: publishedAt,
    },
  };
}
