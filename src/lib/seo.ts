import { useEffect } from 'react';

export const SITE_NAME = 'LeviStream';
export const DEFAULT_SITE_DESCRIPTION =
  'LeviStream — Katalog dan streaming film serta serial TV modern dengan tampilan sinematik yang bersih.';

export interface PageSeoConfig {
  title: string;
  description: string;
  canonicalPath: string;
  robots?: string;
  ogType?: 'website' | 'video.movie' | 'video.tv_show';
  imageUrl?: string | null;
  structuredData?: Record<string, unknown> | null;
  enabled?: boolean;
}

export function truncateSeoText(text: string, maxLen = 158): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLen) return normalized;
  const sliced = normalized.slice(0, maxLen - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  const base = lastSpace > Math.floor(maxLen * 0.55) ? sliced.slice(0, lastSpace) : sliced;
  return `${base.trimEnd()}…`;
}

export function stripMarkdownForSeo(markdown: string): string {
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

export function buildVideoSourceContentUrl(
  workerBaseUrl: string | undefined,
  mediaType: 'movie' | 'tv',
  tmdbId: number,
  slug: string | null,
  season: number,
  episode: number,
  fallbackUrl: string,
  serverNumber = 1
): string {
  const cleanBase = (workerBaseUrl || '').trim().replace(/\/+$/, '');
  if (!cleanBase || !/^https?:\/\//i.test(cleanBase)) {
    return fallbackUrl;
  }
  const url = new URL(`${cleanBase}/v/${mediaType}/${tmdbId}`);
  if (slug) {
    url.searchParams.set('post', slug);
  }
  if (mediaType === 'tv') {
    const safeSeason = Number.isInteger(season) && season > 0 ? season : 1;
    const safeEpisode = Number.isInteger(episode) && episode > 0 ? episode : 1;
    url.searchParams.set('season', String(safeSeason));
    url.searchParams.set('ep', String(safeEpisode));
  }
  if (Number.isInteger(serverNumber) && serverNumber > 1) {
    url.searchParams.set('server', String(serverNumber));
  }
  return url.toString();
}

export interface WatchPageSeoInput {
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  resolvedSlug: string | null;
  displayTitle: string;
  displayYear: string | null;
  seasonParam: number;
  epParam: number;
  hasWatchMetadata: boolean;
  overview?: string | null;
  markdownContent?: string | null;
  resolution?: string | null;
  releaseDate?: string | null;
  genres?: readonly string[];
  rating?: number | null;
  imageUrl?: string | null;
}

/**
 * Builds PageSeoConfig (canonical, OpenGraph, and Movie/TVSeries JSON-LD) for WatchPage.
 */
export function buildWatchSeoConfig(input: WatchPageSeoInput): PageSeoConfig {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const hasEpisode =
    input.mediaType === 'tv' &&
    Number.isInteger(input.seasonParam) &&
    input.seasonParam > 0 &&
    Number.isInteger(input.epParam) &&
    input.epParam > 0;
  const params = new URLSearchParams();
  if (input.resolvedSlug) params.set('post', input.resolvedSlug);
  if (hasEpisode) {
    params.set('season', String(input.seasonParam));
    params.set('ep', String(input.epParam));
  }
  const query = params.toString() ? `?${params.toString()}` : '';
  const canonicalPath = `/watch/${input.mediaType}/${input.tmdbId}${query}`;
  const canonicalUrl = origin ? `${origin}${canonicalPath}` : canonicalPath;
  const yearLabel = input.displayYear ? ` (${input.displayYear})` : '';
  const epLabel = hasEpisode ? ` Season ${input.seasonParam} Episode ${input.epParam}` : '';
  const title = input.hasWatchMetadata
    ? `Nonton ${input.displayTitle}${yearLabel}${epLabel} — ${SITE_NAME}`
    : `${input.displayTitle} — ${SITE_NAME}`;
  const typeLabel = input.mediaType === 'tv' ? 'serial TV' : 'film';
  const qualityPart = input.resolution ? ` kualitas ${input.resolution}` : '';
  const fallbackDesc = `Streaming ${typeLabel} ${input.displayTitle}${yearLabel}${qualityPart} online dengan subtitle dan pemutar cepat di ${SITE_NAME}.`;
  const rawMarkdown = input.markdownContent ? stripMarkdownForSeo(input.markdownContent) : '';
  const description = truncateSeoText(input.overview?.trim() || rawMarkdown || fallbackDesc);
  const structuredData = input.hasWatchMetadata
    ? {
        '@context': 'https://schema.org',
        '@type': input.mediaType === 'tv' ? 'TVSeries' : 'Movie',
        name: input.displayTitle,
        description,
        url: canonicalUrl,
        ...(input.imageUrl ? { image: input.imageUrl } : {}),
        ...(input.releaseDate
          ? { datePublished: input.releaseDate }
          : input.displayYear && /^\d{4}$/.test(input.displayYear)
            ? { datePublished: `${input.displayYear}-01-01` }
            : {}),
        ...(input.genres && input.genres.length > 0 ? { genre: [...input.genres] } : {}),
        ...(typeof input.rating === 'number' && input.rating > 0
          ? {
              aggregateRating: {
                '@type': 'AggregateRating',
                ratingValue: Number(input.rating.toFixed(1)),
                bestRating: 10,
                worstRating: 1,
              },
            }
          : {}),
      }
    : null;

  return {
    title,
    description,
    canonicalPath,
    robots: input.hasWatchMetadata ? 'index, follow, max-image-preview:large' : 'noindex, nofollow',
    ogType: input.mediaType === 'tv' ? 'video.tv_show' : 'video.movie',
    imageUrl: input.imageUrl ?? null,
    structuredData,
  };
}

function upsertMetaTag(attr: 'name' | 'property', key: string, content: string | null): void {
  if (typeof document === 'undefined') return;
  const selector = `meta[${attr}="${key}"]`;
  const existing = document.head.querySelector<HTMLMetaElement>(selector);
  if (!content) {
    existing?.remove();
    return;
  }
  const el = existing ?? document.createElement('meta');
  el.setAttribute(attr, key);
  el.setAttribute('content', content);
  if (!existing) {
    document.head.appendChild(el);
  }
}

function upsertCanonicalLink(href: string): void {
  if (typeof document === 'undefined') return;
  const existing = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  const el = existing ?? document.createElement('link');
  el.setAttribute('rel', 'canonical');
  el.setAttribute('href', href);
  if (!existing) {
    document.head.appendChild(el);
  }
}

function upsertPageSchema(schema: Record<string, unknown> | null | undefined): void {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById('page-schema') as HTMLScriptElement | null;
  if (!schema) {
    existing?.remove();
    return;
  }
  const el = existing ?? document.createElement('script');
  el.id = 'page-schema';
  el.type = 'application/ld+json';
  el.textContent = `\n${JSON.stringify(schema, null, 2)}\n`;
  if (!existing || el.parentElement !== document.head) {
    document.head.appendChild(el);
  }
}

/**
 * Synchronizes document title, canonical URL, robots, OpenGraph, Twitter, and JSON-LD in <head>
 * on SPA route transitions.
 */
export function usePageSeo(config: PageSeoConfig): void {
  const {
    title,
    description,
    canonicalPath,
    robots = 'index, follow, max-image-preview:large',
    ogType = 'website',
    imageUrl = null,
    structuredData = null,
    enabled = true,
  } = config;

  const schemaJson = structuredData ? JSON.stringify(structuredData) : '';

  useEffect(() => {
    if (!enabled || typeof document === 'undefined' || typeof window === 'undefined') {
      return;
    }

    const origin = window.location.origin;
    const normalizedPath = canonicalPath.startsWith('/') ? canonicalPath : `/${canonicalPath}`;
    const canonicalUrl = `${origin}${normalizedPath}`;

    document.title = title;
    upsertCanonicalLink(canonicalUrl);
    upsertMetaTag('name', 'description', description);
    upsertMetaTag('name', 'robots', robots);

    upsertMetaTag('property', 'og:site_name', SITE_NAME);
    upsertMetaTag('property', 'og:locale', 'id_ID');
    upsertMetaTag('property', 'og:type', ogType);
    upsertMetaTag('property', 'og:title', title);
    upsertMetaTag('property', 'og:description', description);
    upsertMetaTag('property', 'og:url', canonicalUrl);
    upsertMetaTag('property', 'og:image', imageUrl || null);

    upsertMetaTag('name', 'twitter:card', imageUrl ? 'summary_large_image' : 'summary');
    upsertMetaTag('name', 'twitter:title', title);
    upsertMetaTag('name', 'twitter:description', description);
    upsertMetaTag('name', 'twitter:image', imageUrl || null);

    const parsedSchema = schemaJson ? (JSON.parse(schemaJson) as Record<string, unknown>) : null;
    upsertPageSchema(parsedSchema);
  }, [enabled, title, description, canonicalPath, robots, ogType, imageUrl, schemaJson]);
}
