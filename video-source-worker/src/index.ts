export interface Env {
  DB?: D1Database;
}

type MediaType = 'movie' | 'tv';

interface PostRow {
  id: number;
  tmdb_id: number;
  media_type: MediaType;
  title: string;
  slug: string;
  video_url: string;
  thumbnail_url: string;
  backdrop_url: string | null;
}

interface EpisodeRow {
  season_number: number;
  episode_number: number;
  title: string | null;
  video_url: string;
}

function isSafeHttpUrl(raw: unknown): raw is string {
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

function escapeHtmlText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeHtmlAttr(value: string): string {
  return escapeHtmlText(value).replace(/"/g, '&quot;');
}

function inferVideoMimeType(url: string): string {
  let pathname = url.toLowerCase();
  try {
    pathname = new URL(url).pathname.toLowerCase();
  } catch {
    // Fallback to raw url check
  }
  if (pathname.endsWith('.m3u8')) return 'application/x-mpegURL';
  if (pathname.endsWith('.webm')) return 'video/webm';
  if (pathname.endsWith('.mpd')) return 'application/dash+xml';
  if (pathname.endsWith('.ogg') || pathname.endsWith('.ogv')) return 'video/ogg';
  if (pathname.endsWith('.mov')) return 'video/quicktime';
  if (pathname.endsWith('.mkv')) return 'video/x-matroska';
  return 'video/mp4';
}

function renderNotFoundHtml(title = 'Video Tidak Tersedia'): Response {
  const html = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="robots" content="noindex" />
  <title>${escapeHtmlText(title)}</title>
</head>
<body></body>
</html>`;
  return new Response(html, {
    status: 404,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

async function resolvePostAndVideo(
  db: D1Database,
  mediaType: MediaType,
  rawId: string,
  postParam: string | null,
  seasonParam: string | null,
  episodeParam: string | null
): Promise<{ title: string; posterUrl: string; videoUrl: string } | null> {
  const nowIso = new Date().toISOString();
  let post: PostRow | null = null;

  if (postParam) {
    const isNumericPost = /^\d+$/.test(postParam);
    post = await db
      .prepare(
        `SELECT id, tmdb_id, media_type, title, slug, video_url, thumbnail_url, backdrop_url
         FROM posts
         WHERE ${isNumericPost ? 'id = ?' : 'slug = ?'} AND status = 'published' AND published_at <= ?
         LIMIT 1`
      )
      .bind(isNumericPost ? Number(postParam) : postParam, nowIso)
      .first<PostRow>();
  }

  if (!post) {
    if (/^\d+$/.test(rawId)) {
      const numericId = Number.parseInt(rawId, 10);
      post = await db
        .prepare(
          `SELECT id, tmdb_id, media_type, title, slug, video_url, thumbnail_url, backdrop_url
           FROM posts
           WHERE tmdb_id = ? AND media_type = ? AND status = 'published' AND published_at <= ?
           ORDER BY published_at DESC
           LIMIT 1`
        )
        .bind(numericId, mediaType, nowIso)
        .first<PostRow>();

      if (!post) {
        post = await db
          .prepare(
            `SELECT id, tmdb_id, media_type, title, slug, video_url, thumbnail_url, backdrop_url
             FROM posts
             WHERE id = ? AND media_type = ? AND status = 'published' AND published_at <= ?
             LIMIT 1`
          )
          .bind(numericId, mediaType, nowIso)
          .first<PostRow>();
      }
    } else {
      post = await db
        .prepare(
          `SELECT id, tmdb_id, media_type, title, slug, video_url, thumbnail_url, backdrop_url
           FROM posts
           WHERE slug = ? AND media_type = ? AND status = 'published' AND published_at <= ?
           LIMIT 1`
        )
        .bind(rawId, mediaType, nowIso)
        .first<PostRow>();
    }
  }

  if (!post) return null;

  let displayTitle = post.title;
  let resolvedVideoUrl = isSafeHttpUrl(post.video_url) ? post.video_url.trim() : '';

  if (post.media_type === 'tv') {
    const epRes = await db
      .prepare(
        `SELECT season_number, episode_number, title, video_url
         FROM episodes
         WHERE post_id = ?
         ORDER BY season_number ASC, episode_number ASC`
      )
      .bind(post.id)
      .all<EpisodeRow>();
    const episodes = epRes.results ?? [];

    if (episodes.length > 0) {
      const seasonNum = seasonParam ? Number.parseInt(seasonParam, 10) : Number.NaN;
      const episodeNum = episodeParam ? Number.parseInt(episodeParam, 10) : Number.NaN;
      const hasSeason = Number.isInteger(seasonNum) && seasonNum > 0;
      const hasEpisode = Number.isInteger(episodeNum) && episodeNum > 0;

      const matched =
        (hasSeason && hasEpisode
          ? episodes.find(
              (ep) => ep.season_number === seasonNum && ep.episode_number === episodeNum
            )
          : hasSeason
            ? episodes.find((ep) => ep.season_number === seasonNum)
            : hasEpisode
              ? episodes.find((ep) => ep.episode_number === episodeNum)
              : undefined) ?? episodes[0];

      if (matched && isSafeHttpUrl(matched.video_url)) {
        resolvedVideoUrl = matched.video_url.trim();
        displayTitle = `${post.title} - S${matched.season_number}E${matched.episode_number}`;
      }
    }
  }

  if (!resolvedVideoUrl) return null;

  const posterUrl = isSafeHttpUrl(post.thumbnail_url)
    ? post.thumbnail_url.trim()
    : isSafeHttpUrl(post.backdrop_url)
      ? post.backdrop_url.trim()
      : '';

  return {
    title: displayTitle,
    posterUrl,
    videoUrl: resolvedVideoUrl,
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405 });
    }

    const url = new URL(request.url);

    if (url.pathname === '/health') {
      return Response.json({
        ok: true,
        dbConfigured: Boolean(env.DB),
        timestamp: new Date().toISOString(),
      });
    }

    const match = url.pathname.match(/^\/v\/(movie|tv)\/([^/]+)\/?$/i);
    if (!match) {
      return renderNotFoundHtml();
    }

    if (!env.DB) {
      return renderNotFoundHtml('Database D1 Belum Terhubung');
    }

    const mediaType: MediaType = match[1].toLowerCase() === 'tv' ? 'tv' : 'movie';
    const rawId = decodeURIComponent(match[2]).trim();
    const postParam = url.searchParams.get('post')?.trim() || null;
    const seasonParam = url.searchParams.get('season')?.trim() || null;
    const episodeParam = url.searchParams.get('ep')?.trim() || null;

    const resolved = await resolvePostAndVideo(
      env.DB,
      mediaType,
      rawId,
      postParam,
      seasonParam,
      episodeParam
    );

    if (!resolved) {
      return renderNotFoundHtml();
    }

    const posterAttr = resolved.posterUrl ? ` poster="${escapeHtmlAttr(resolved.posterUrl)}"` : '';
    const mimeType = inferVideoMimeType(resolved.videoUrl);

    const html = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="robots" content="noindex" />
  <title>${escapeHtmlText(resolved.title)}</title>
</head>
<body>
  <video controls preload="none"${posterAttr}>
    <source src="${escapeHtmlAttr(resolved.videoUrl)}" type="${escapeHtmlAttr(mimeType)}" />
  </video>
</body>
</html>`;

    return new Response(request.method === 'HEAD' ? null : html, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
        'X-Content-Type-Options': 'nosniff',
        'X-Robots-Tag': 'noindex',
        'Referrer-Policy': 'no-referrer',
      },
    });
  },
};
