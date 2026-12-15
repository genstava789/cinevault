import type { MediaType, PostRecord } from '../types';

export const SITE_NAME = 'LeviStream';
export const DEFAULT_SITE_TITLE = `${SITE_NAME} — Katalog & Streaming Film / Serial TV`;
export const DEFAULT_SITE_DESCRIPTION =
  'LeviStream — Katalog dan streaming film serta serial TV modern dengan tampilan sinematik yang bersih.';

export interface SeoMetadata {
  title: string;
  description: string;
  canonicalUrl: string;
  robots: string;
  ogType: 'website' | 'video.movie' | 'video.tv_show';
  imageUrl?: string | null;
  structuredData?: Record<string, unknown> | null;
}

export interface SitemapPostEntry {
  tmdb_id: number;
  media_type: MediaType;
  slug: string;
  updated_at?: string | null;
  published_at?: string | null;
}

export interface SitemapEpisodeEntry {
  tmdb_id: number;
  slug: string;
  season_number: number;
  episode_number: number;
  created_at?: string | null;
  updated_at?: string | null;
  published_at?: string | null;
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Strips markdown syntax into plain readable text suitable for meta descriptions.
 */
export function stripMarkdownToText(markdown: string): string {
  return markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+>]\s+/gm, '')
    .replace(/[*_~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Truncates text cleanly on a word boundary for SEO description snippets.
 */
export function truncateSeoDescription(text: string, maxLen = 158): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLen) {
    return normalized;
  }
  const sliced = normalized.slice(0, maxLen - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  const base = lastSpace > Math.floor(maxLen * 0.55) ? sliced.slice(0, lastSpace) : sliced;
  return `${base.trimEnd()}…`;
}

export function normalizeOrigin(rawOrigin: string): string {
  return rawOrigin.trim().replace(/\/+$/, '');
}

/**
 * Generates robots.txt allowing public catalog & watch pages while keeping API and admin private.
 */
export function buildRobotsTxt(origin: string): string {
  const cleanOrigin = normalizeOrigin(origin);
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    'Disallow: /admin',
    '',
    `Sitemap: ${cleanOrigin}/sitemap.xml`,
    '',
  ].join('\n');
}

function toValidIsoDate(candidate: string | null | undefined): string | null {
  if (!candidate || !candidate.trim()) return null;
  const parsed = new Date(candidate.trim());
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

/**
 * Builds an XML sitemap covering static indexable routes, all published CMS watch URLs,
 * and individual published TV episode watch URLs.
 */
export function buildSitemapXml(
  origin: string,
  posts: readonly SitemapPostEntry[],
  episodes: readonly SitemapEpisodeEntry[] = []
): string {
  const cleanOrigin = normalizeOrigin(origin);
  const staticUrls: {
    loc: string;
    changefreq: 'daily' | 'weekly';
    priority: string;
  }[] = [
    { loc: `${cleanOrigin}/`, changefreq: 'daily', priority: '1.0' },
    { loc: `${cleanOrigin}/movies`, changefreq: 'daily', priority: '0.9' },
    { loc: `${cleanOrigin}/tv`, changefreq: 'daily', priority: '0.9' },
    { loc: `${cleanOrigin}/genre`, changefreq: 'weekly', priority: '0.7' },
    { loc: `${cleanOrigin}/request`, changefreq: 'daily', priority: '0.6' },
  ];

  const seenLocs = new Set<string>(staticUrls.map((item) => item.loc));
  const entries: string[] = staticUrls.map(
    (item) =>
      `  <url>\n    <loc>${escapeXml(item.loc)}</loc>\n    <changefreq>${item.changefreq}</changefreq>\n    <priority>${item.priority}</priority>\n  </url>`
  );

  for (const post of posts) {
    if (!Number.isInteger(post.tmdb_id) || post.tmdb_id <= 0) continue;
    const slugQuery = post.slug ? `?post=${encodeURIComponent(post.slug)}` : '';
    const loc = `${cleanOrigin}/watch/${post.media_type}/${post.tmdb_id}${slugQuery}`;
    if (seenLocs.has(loc)) continue;
    seenLocs.add(loc);
    const lastmod = toValidIsoDate(post.updated_at || post.published_at);
    const changefreq = post.media_type === 'tv' ? 'daily' : 'weekly';
    const lines = [
      '  <url>',
      `    <loc>${escapeXml(loc)}</loc>`,
      ...(lastmod ? [`    <lastmod>${escapeXml(lastmod)}</lastmod>`] : []),
      `    <changefreq>${changefreq}</changefreq>`,
      '    <priority>0.8</priority>',
      '  </url>',
    ];
    entries.push(lines.join('\n'));
  }

  for (const ep of episodes) {
    if (
      !Number.isInteger(ep.tmdb_id) ||
      ep.tmdb_id <= 0 ||
      !Number.isInteger(ep.season_number) ||
      ep.season_number <= 0 ||
      !Number.isInteger(ep.episode_number) ||
      ep.episode_number <= 0
    ) {
      continue;
    }
    const params = new URLSearchParams();
    if (ep.slug) params.set('post', ep.slug);
    params.set('season', String(ep.season_number));
    params.set('ep', String(ep.episode_number));
    const loc = `${cleanOrigin}/watch/tv/${ep.tmdb_id}?${params.toString()}`;
    if (seenLocs.has(loc)) continue;
    seenLocs.add(loc);
    const lastmod = toValidIsoDate(ep.created_at || ep.updated_at || ep.published_at);
    const lines = [
      '  <url>',
      `    <loc>${escapeXml(loc)}</loc>`,
      ...(lastmod ? [`    <lastmod>${escapeXml(lastmod)}</lastmod>`] : []),
      '    <changefreq>weekly</changefreq>',
      '    <priority>0.7</priority>',
      '  </url>',
    ];
    entries.push(lines.join('\n'));
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries,
    '</urlset>',
    '',
  ].join('\n');
}

/**
 * Builds route-level SEO metadata for static/catalog/utility SPA routes.
 */
export function buildStaticRouteSeoMetadata(
  origin: string,
  pathname: string,
  searchParams: URLSearchParams,
  featuredImageUrl?: string | null
): SeoMetadata {
  const cleanOrigin = normalizeOrigin(origin);
  const normalizedPath = pathname === '/' ? '/' : pathname.replace(/\/+$/, '');

  if (normalizedPath === '/') {
    return {
      title: DEFAULT_SITE_TITLE,
      description: DEFAULT_SITE_DESCRIPTION,
      canonicalUrl: `${cleanOrigin}/`,
      robots: 'index, follow, max-image-preview:large',
      ogType: 'website',
      imageUrl: featuredImageUrl || null,
      structuredData: {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: SITE_NAME,
        url: `${cleanOrigin}/`,
        description: DEFAULT_SITE_DESCRIPTION,
        potentialAction: {
          '@type': 'SearchAction',
          target: `${cleanOrigin}/movies?q={search_term_string}`,
          'query-input': 'required name=search_term_string',
        },
      },
    };
  }

  if (normalizedPath === '/movies' || normalizedPath === '/tv') {
    const isTv = normalizedPath === '/tv';
    const rawCategory = isTv ? searchParams.get('category')?.trim().toLowerCase() || '' : '';
    const tvCategoryLabels: Record<string, string> = {
      kdrama: 'K-Drama',
      cdrama: 'C-Drama',
      jdrama: 'J-Drama',
      anime: 'Anime',
    };
    const matchedCategoryLabel = rawCategory ? (tvCategoryLabels[rawCategory] ?? null) : null;
    const typeLabel = matchedCategoryLabel || (isTv ? 'Serial TV' : 'Film');
    const searchQuery = searchParams.get('q')?.trim() || '';
    const rawPage = Number.parseInt(searchParams.get('page') || '1', 10);
    const page = Number.isInteger(rawPage) && rawPage > 1 ? rawPage : 1;

    if (searchQuery) {
      return {
        title: `Pencarian ${typeLabel}: "${searchQuery}" — ${SITE_NAME}`,
        description: `Hasil pencarian ${typeLabel.toLowerCase()} untuk "${searchQuery}" di ${SITE_NAME}.`,
        canonicalUrl: `${cleanOrigin}${normalizedPath}`,
        robots: 'noindex, follow',
        ogType: 'website',
        imageUrl: featuredImageUrl || null,
      };
    }

    const pageSuffix = page > 1 ? ` — Halaman ${page}` : '';
    const canonicalParams = new URLSearchParams();
    if (matchedCategoryLabel) canonicalParams.set('category', rawCategory);
    if (page > 1) canonicalParams.set('page', String(page));
    const canonicalQuery = canonicalParams.toString() ? `?${canonicalParams.toString()}` : '';
    const canonicalUrl = `${cleanOrigin}${normalizedPath}${canonicalQuery}`;
    const description = matchedCategoryLabel
      ? `Jelajahi katalog ${matchedCategoryLabel} terbaru dan populer lengkap dengan daftar episode di ${SITE_NAME}.`
      : isTv
        ? `Jelajahi katalog serial TV, drama, dan anime terbaru lengkap dengan daftar episode di ${SITE_NAME}.`
        : `Jelajahi katalog film terbaru dan populer kualitas HD dengan sinopsis lengkap di ${SITE_NAME}.`;

    return {
      title: `Katalog ${typeLabel} Terbaru${pageSuffix} — ${SITE_NAME}`,
      description,
      canonicalUrl,
      robots: 'index, follow, max-image-preview:large',
      ogType: 'website',
      imageUrl: featuredImageUrl || null,
      structuredData: {
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: `Katalog ${typeLabel} Terbaru — ${SITE_NAME}`,
        description,
        url: canonicalUrl,
      },
    };
  }

  if (normalizedPath === '/genre') {
    const canonicalUrl = `${cleanOrigin}/genre`;
    const description = `Temukan film dan serial TV berdasarkan genre favorit seperti Action, Drama, Comedy, Horror, dan Sci-Fi di ${SITE_NAME}.`;
    return {
      title: `Jelajahi Genre Film & Serial TV — ${SITE_NAME}`,
      description,
      canonicalUrl,
      robots: 'index, follow, max-image-preview:large',
      ogType: 'website',
      imageUrl: featuredImageUrl || null,
      structuredData: {
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: `Jelajahi Genre — ${SITE_NAME}`,
        description,
        url: canonicalUrl,
      },
    };
  }

  if (normalizedPath === '/request') {
    const canonicalUrl = `${cleanOrigin}/request`;
    const description = `Ajukan permintaan film dan serial TV favoritmu atau dukung request komunitas di ${SITE_NAME}.`;
    return {
      title: `Request Film & Serial TV — ${SITE_NAME}`,
      description,
      canonicalUrl,
      robots: 'index, follow, max-image-preview:large',
      ogType: 'website',
      imageUrl: featuredImageUrl || null,
      structuredData: {
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: `Request Film & Serial TV — ${SITE_NAME}`,
        description,
        url: canonicalUrl,
      },
    };
  }

  if (normalizedPath === '/bookmark') {
    return {
      title: `Bookmark Saya — ${SITE_NAME}`,
      description: `Daftar film dan serial TV tersimpan milikmu di ${SITE_NAME}.`,
      canonicalUrl: `${cleanOrigin}/bookmark`,
      robots: 'noindex, nofollow',
      ogType: 'website',
    };
  }

  if (normalizedPath === '/history') {
    return {
      title: `Riwayat Tonton — ${SITE_NAME}`,
      description: `Lanjutkan tontonan film dan serial TV terakhirmu di ${SITE_NAME}.`,
      canonicalUrl: `${cleanOrigin}/history`,
      robots: 'noindex, nofollow',
      ogType: 'website',
    };
  }

  if (normalizedPath === '/admin') {
    return {
      title: `CMS Studio — ${SITE_NAME}`,
      description: `Panel administrasi konten ${SITE_NAME}.`,
      canonicalUrl: `${cleanOrigin}/admin`,
      robots: 'noindex, nofollow',
      ogType: 'website',
    };
  }

  return {
    title: DEFAULT_SITE_TITLE,
    description: DEFAULT_SITE_DESCRIPTION,
    canonicalUrl: `${cleanOrigin}${normalizedPath || '/'}`,
    robots: 'noindex, follow',
    ogType: 'website',
  };
}

export interface WatchSeoInput {
  origin: string;
  mediaType: MediaType;
  tmdbId: number;
  slug: string | null;
  title: string;
  releaseYear: string | null;
  releaseDate?: string | null;
  overview?: string | null;
  markdownContent?: string | null;
  imageUrl?: string | null;
  genres?: readonly string[];
  voteAverage?: number | null;
  resolution?: string | null;
  season?: string | null;
  episode?: string | null;
  hasMetadata: boolean;
}

/**
 * Builds canonical, OpenGraph, and Movie/TVSeries JSON-LD metadata for /watch/:mediaType/:tmdbId.
 */
export function buildWatchSeoMetadata(input: WatchSeoInput): SeoMetadata {
  const cleanOrigin = normalizeOrigin(input.origin);
  const parsedSeason = input.season ? Number.parseInt(input.season, 10) : Number.NaN;
  const parsedEpisode = input.episode ? Number.parseInt(input.episode, 10) : Number.NaN;
  const normalizedSeason =
    Number.isInteger(parsedSeason) && parsedSeason > 0 ? String(parsedSeason) : null;
  const normalizedEpisode =
    Number.isInteger(parsedEpisode) && parsedEpisode > 0 ? String(parsedEpisode) : null;
  const hasEpisode = input.mediaType === 'tv' && Boolean(normalizedSeason && normalizedEpisode);

  const canonicalParams = new URLSearchParams();
  if (input.slug) canonicalParams.set('post', input.slug);
  if (hasEpisode && normalizedSeason && normalizedEpisode) {
    canonicalParams.set('season', normalizedSeason);
    canonicalParams.set('ep', normalizedEpisode);
  }
  const canonicalQuery = canonicalParams.toString() ? `?${canonicalParams.toString()}` : '';
  const canonicalUrl = `${cleanOrigin}/watch/${input.mediaType}/${input.tmdbId}${canonicalQuery}`;

  if (!input.hasMetadata) {
    return {
      title: `${input.title} — ${SITE_NAME}`,
      description: DEFAULT_SITE_DESCRIPTION,
      canonicalUrl,
      robots: 'noindex, nofollow',
      ogType: input.mediaType === 'tv' ? 'video.tv_show' : 'video.movie',
      imageUrl: input.imageUrl || null,
    };
  }

  const yearLabel = input.releaseYear ? ` (${input.releaseYear})` : '';
  const epLabel =
    hasEpisode && normalizedSeason && normalizedEpisode
      ? ` Season ${normalizedSeason} Episode ${normalizedEpisode}`
      : '';
  const title = `Nonton ${input.title}${yearLabel}${epLabel} — ${SITE_NAME}`;

  const rawMarkdown = input.markdownContent ? stripMarkdownToText(input.markdownContent) : '';
  const rawOverview = input.overview?.trim() || '';
  const typeLabel = input.mediaType === 'tv' ? 'serial TV' : 'film';
  const qualityPart = input.resolution ? ` kualitas ${input.resolution}` : '';
  const fallbackDesc = `Streaming ${typeLabel} ${input.title}${yearLabel}${qualityPart} online dengan subtitle dan pemutar cepat di ${SITE_NAME}.`;
  const description = truncateSeoDescription(rawOverview || rawMarkdown || fallbackDesc);

  const structuredData: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': input.mediaType === 'tv' ? 'TVSeries' : 'Movie',
    name: input.title,
    description,
    url: canonicalUrl,
    ...(input.imageUrl ? { image: input.imageUrl } : {}),
    ...(input.releaseDate
      ? { datePublished: input.releaseDate }
      : input.releaseYear && /^\d{4}$/.test(input.releaseYear)
        ? { datePublished: `${input.releaseYear}-01-01` }
        : {}),
    ...(input.genres && input.genres.length > 0 ? { genre: [...input.genres] } : {}),
    ...(typeof input.voteAverage === 'number' && input.voteAverage > 0
      ? {
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: Number(input.voteAverage.toFixed(1)),
            bestRating: 10,
            worstRating: 1,
          },
        }
      : {}),
  };

  return {
    title,
    description,
    canonicalUrl,
    robots: 'index, follow, max-image-preview:large',
    ogType: input.mediaType === 'tv' ? 'video.tv_show' : 'video.movie',
    imageUrl: input.imageUrl || null,
    structuredData,
  };
}

function buildHeadSeoTagsHtml(seo: SeoMetadata): string {
  const tags: string[] = [
    `<title>${escapeXml(seo.title)}</title>`,
    `<meta name="description" content="${escapeHtmlAttr(seo.description)}" />`,
    `<meta name="robots" content="${escapeHtmlAttr(seo.robots)}" />`,
    `<link rel="canonical" href="${escapeHtmlAttr(seo.canonicalUrl)}" />`,
    `<meta property="og:site_name" content="${SITE_NAME}" />`,
    '<meta property="og:locale" content="id_ID" />',
    `<meta property="og:type" content="${escapeHtmlAttr(seo.ogType)}" />`,
    `<meta property="og:title" content="${escapeHtmlAttr(seo.title)}" />`,
    `<meta property="og:description" content="${escapeHtmlAttr(seo.description)}" />`,
    `<meta property="og:url" content="${escapeHtmlAttr(seo.canonicalUrl)}" />`,
  ];

  if (seo.imageUrl) {
    tags.push(`<meta property="og:image" content="${escapeHtmlAttr(seo.imageUrl)}" />`);
  }

  tags.push(
    `<meta name="twitter:card" content="${seo.imageUrl ? 'summary_large_image' : 'summary'}" />`,
    `<meta name="twitter:title" content="${escapeHtmlAttr(seo.title)}" />`,
    `<meta name="twitter:description" content="${escapeHtmlAttr(seo.description)}" />`
  );

  if (seo.imageUrl) {
    tags.push(`<meta name="twitter:image" content="${escapeHtmlAttr(seo.imageUrl)}" />`);
  }

  if (seo.structuredData) {
    const safeJson = JSON.stringify(seo.structuredData, null, 2).replace(/</g, '\\u003c');
    tags.push(`<script type="application/ld+json" id="page-schema">\n${safeJson}\n  </script>`);
  }

  return `\n  ${tags.join('\n  ')}\n`;
}

function stripExistingHeadSeoTags(html: string): string {
  return html
    .replace(/<title\b[^>]*>[\s\S]*?<\/title>/gi, '')
    .replace(/<meta\b[^>]*\bname=["'](?:description|robots|twitter:[^"']+)["'][^>]*\/?>/gi, '')
    .replace(/<meta\b[^>]*\bproperty=["']og:[^"']+["'][^>]*\/?>/gi, '')
    .replace(/<link\b[^>]*\brel=["']canonical["'][^>]*\/?>/gi, '')
    .replace(/<script\b[^>]*\bid=["']page-schema["'][^>]*>[\s\S]*?<\/script>/gi, '');
}

/**
 * Injects SEO metadata into `<head>` and optional VideoObject JSON-LD into `<body>` cleanly.
 */
export async function injectSeoIntoHtml(
  assetResponse: Response,
  seo: SeoMetadata,
  bodyVideoSchema?: Record<string, unknown> | null
): Promise<Response> {
  const headTagsHtml = buildHeadSeoTagsHtml(seo);
  const bodyScript = bodyVideoSchema
    ? `\n  <script type="application/ld+json" id="video-schema">\n${JSON.stringify(bodyVideoSchema, null, 2).replace(/</g, '\\u003c')}\n  </script>\n`
    : '';

  const headers = new Headers(assetResponse.headers);
  headers.set('Content-Type', 'text/html; charset=utf-8');
  if (seo.robots.includes('noindex')) {
    headers.set('X-Robots-Tag', seo.robots);
    headers.set('Cache-Control', 'private, no-store');
  } else {
    headers.delete('X-Robots-Tag');
    headers.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  }
  headers.delete('Content-Length');

  if (typeof HTMLRewriter !== 'undefined') {
    const rewriter = new HTMLRewriter()
      .on('head > title', {
        element(el) {
          el.remove();
        },
      })
      .on('head > meta', {
        element(el) {
          const name = el.getAttribute('name')?.toLowerCase() ?? '';
          const prop = el.getAttribute('property')?.toLowerCase() ?? '';
          if (
            name === 'description' ||
            name === 'robots' ||
            name.startsWith('twitter:') ||
            prop.startsWith('og:')
          ) {
            el.remove();
          }
        },
      })
      .on('head > link', {
        element(el) {
          if ((el.getAttribute('rel')?.toLowerCase() ?? '') === 'canonical') {
            el.remove();
          }
        },
      })
      .on('head > script#page-schema', {
        element(el) {
          el.remove();
        },
      })
      .on('head', {
        element(el) {
          el.append(headTagsHtml, { html: true });
        },
      });

    if (bodyScript) {
      rewriter.on('body', {
        element(el) {
          el.append(bodyScript, { html: true });
        },
      });
    }

    return rewriter.transform(
      new Response(assetResponse.body, {
        status: assetResponse.status,
        statusText: assetResponse.statusText,
        headers,
      })
    );
  }

  let html = stripExistingHeadSeoTags(await assetResponse.text());
  html = /<\/head>/i.test(html)
    ? html.replace(/<\/head>/i, `${headTagsHtml}</head>`)
    : `${headTagsHtml}${html}`;

  if (bodyScript) {
    html = /<\/body>/i.test(html)
      ? html.replace(/<\/body>/i, `${bodyScript}</body>`)
      : `${html}${bodyScript}`;
  }

  return new Response(html, {
    status: assetResponse.status,
    statusText: assetResponse.statusText,
    headers,
  });
}

export type SitemapPostRecord = Pick<
  PostRecord,
  'tmdb_id' | 'media_type' | 'slug' | 'updated_at' | 'published_at'
>;
