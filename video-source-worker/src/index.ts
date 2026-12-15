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
  video_servers?: string | null;
  thumbnail_url: string;
  backdrop_url: string | null;
}

interface EpisodeRow {
  season_number: number;
  episode_number: number;
  title: string | null;
  video_url: string;
  video_servers?: string | null;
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

function parseVideoServers(raw: string | null | undefined): string[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => isSafeHttpUrl(item))
      .map((item) => item.trim())
      .slice(0, 4);
  } catch {
    return [];
  }
}

function pickServerVideoUrl(
  primaryUrl: string | null | undefined,
  rawServers: string | null | undefined,
  serverParam: string | null
): string {
  const candidates: string[] = [];
  if (isSafeHttpUrl(primaryUrl)) {
    candidates.push(primaryUrl.trim());
  }
  for (const backup of parseVideoServers(rawServers)) {
    candidates.push(backup);
  }
  if (candidates.length === 0) return '';

  const parsedServer = serverParam ? Number.parseInt(serverParam, 10) : Number.NaN;
  if (Number.isInteger(parsedServer) && parsedServer >= 1 && parsedServer <= candidates.length) {
    return candidates[parsedServer - 1];
  }
  return candidates[0];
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

function buildVideoSourceTags(videoUrl: string): string {
  const escapedUrl = escapeHtmlAttr(videoUrl);
  const mimeType = inferVideoMimeType(videoUrl);
  if (mimeType === 'video/x-matroska') {
    return [
      `    <source src="${escapedUrl}" type="video/webm" />`,
      `    <source src="${escapedUrl}" type="video/x-matroska" />`,
      `    <source src="${escapedUrl}" />`,
    ].join('\n');
  }
  return `    <source src="${escapedUrl}" type="${escapeHtmlAttr(mimeType)}" />`;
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

interface ParsedVideoRoute {
  mediaType: MediaType;
  rawId: string;
  seasonFromPath: string | null;
  episodeFromPath: string | null;
}

function safeDecodeSegment(raw: string): string {
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

function parseVideoRoute(pathname: string): ParsedVideoRoute | null {
  const tvSegmentMatch = pathname.match(/^\/v\/tv\/([^/]+)\/s?(\d+)\/e?(\d+)\/?$/i);
  if (tvSegmentMatch) {
    return {
      mediaType: 'tv',
      rawId: safeDecodeSegment(tvSegmentMatch[1]),
      seasonFromPath: tvSegmentMatch[2],
      episodeFromPath: tvSegmentMatch[3],
    };
  }

  const baseMatch = pathname.match(/^\/v\/(movie|tv)\/([^/]+)\/?$/i);
  if (!baseMatch) return null;

  return {
    mediaType: baseMatch[1].toLowerCase() === 'tv' ? 'tv' : 'movie',
    rawId: safeDecodeSegment(baseMatch[2]),
    seasonFromPath: null,
    episodeFromPath: null,
  };
}

async function resolvePostAndVideo(
  db: D1Database,
  mediaType: MediaType,
  rawId: string,
  postParam: string | null,
  seasonParam: string | null,
  episodeParam: string | null,
  serverParam: string | null
): Promise<{ title: string; posterUrl: string; videoUrl: string } | null> {
  const nowIso = new Date().toISOString();
  let post: PostRow | null = null;

  if (postParam) {
    const isNumericPost = /^\d+$/.test(postParam);
    post = await db
      .prepare(
        `SELECT id, tmdb_id, media_type, title, slug, video_url, video_servers, thumbnail_url, backdrop_url
         FROM posts
         WHERE ${isNumericPost ? 'id = ?' : 'slug = ?'} AND media_type = ? AND status = 'published' AND published_at <= ?
         LIMIT 1`
      )
      .bind(isNumericPost ? Number(postParam) : postParam, mediaType, nowIso)
      .first<PostRow>();
  }

  if (!post) {
    if (/^\d+$/.test(rawId)) {
      const numericId = Number.parseInt(rawId, 10);
      post = await db
        .prepare(
          `SELECT id, tmdb_id, media_type, title, slug, video_url, video_servers, thumbnail_url, backdrop_url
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
            `SELECT id, tmdb_id, media_type, title, slug, video_url, video_servers, thumbnail_url, backdrop_url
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
          `SELECT id, tmdb_id, media_type, title, slug, video_url, video_servers, thumbnail_url, backdrop_url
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
  let resolvedVideoUrl = pickServerVideoUrl(post.video_url, post.video_servers, serverParam);

  if (post.media_type === 'tv') {
    const epRes = await db
      .prepare(
        `SELECT season_number, episode_number, title, video_url, video_servers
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
              : undefined) ??
        episodes.find((ep) =>
          Boolean(pickServerVideoUrl(ep.video_url, ep.video_servers, serverParam))
        ) ??
        episodes[0];

      if (matched) {
        const epVideoUrl = pickServerVideoUrl(
          matched.video_url,
          matched.video_servers,
          serverParam
        );
        if (epVideoUrl) {
          resolvedVideoUrl = epVideoUrl;
          displayTitle = `${post.title} - S${matched.season_number}E${matched.episode_number}`;
        }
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

    const parsedRoute = parseVideoRoute(url.pathname);
    if (!parsedRoute || !parsedRoute.rawId) {
      return renderNotFoundHtml();
    }

    if (!env.DB) {
      return renderNotFoundHtml('Database D1 Belum Terhubung');
    }

    const postParam = url.searchParams.get('post')?.trim() || null;
    const seasonParam = url.searchParams.get('season')?.trim() || parsedRoute.seasonFromPath;
    const episodeParam =
      url.searchParams.get('ep')?.trim() ||
      url.searchParams.get('episode')?.trim() ||
      parsedRoute.episodeFromPath;
    const serverParam = url.searchParams.get('server')?.trim() || null;

    const resolved = await resolvePostAndVideo(
      env.DB,
      parsedRoute.mediaType,
      parsedRoute.rawId,
      postParam,
      seasonParam,
      episodeParam,
      serverParam
    );

    if (!resolved) {
      return renderNotFoundHtml();
    }

    const posterAttr = resolved.posterUrl ? ` poster="${escapeHtmlAttr(resolved.posterUrl)}"` : '';
    const sourceTags = buildVideoSourceTags(resolved.videoUrl);

    const html = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="robots" content="noindex" />
  <title>${escapeHtmlText(resolved.title)}</title>
</head>
<body>
  <video controls preload="none"${posterAttr}>
${sourceTags}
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
