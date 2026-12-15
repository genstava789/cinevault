import { describe, expect, it } from 'vitest';
import { buildVideoSourceContentUrl, buildWatchSeoConfig } from '../src/lib/seo';
import app from '../worker/index';
import type { Env } from '../worker/types';

function createSeoMockAssets(
  html = '<!doctype html><html><head><title>LeviStream</title><meta name="description" content="Default" /></head><body><div id="root"></div></body></html>'
): Fetcher {
  return {
    async fetch() {
      return new Response(html, {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    },
  } as unknown as Fetcher;
}

function createSeoMockDb(): D1Database {
  const posts = [
    {
      id: 42,
      tmdb_id: 1034541,
      media_type: 'movie',
      title: 'Terrifier 3',
      slug: 'terrifier-3',
      video_url: 'https://cdn.example.com/terrifier-3.mp4',
      thumbnail_url: 'https://image.tmdb.org/t/p/w342/t3-poster.jpg',
      backdrop_url: 'https://image.tmdb.org/t/p/w1280/t3-backdrop.jpg',
      quality_label: 'BluRay 1080p',
      release_type: 'BluRay',
      resolution: '1080p',
      series_status: null,
      release_year: '2024',
      original_language: 'en',
      vote_average: 7.1,
      markdown_content: '## Sinopsis\nFilm horor **Terrifier 3** kembali hadir.',
      is_featured: 1,
      is_trending: 1,
      status: 'published',
      published_at: '2026-11-28T08:00:00.000Z',
      updated_at: '2026-11-29T10:00:00.000Z',
    },
    {
      id: 99,
      tmdb_id: 94605,
      media_type: 'tv',
      title: 'Arcane',
      slug: 'arcane',
      video_url: 'https://cdn.example.com/arcane-s1e1.m3u8',
      thumbnail_url: 'https://image.tmdb.org/t/p/w342/arcane-poster.jpg',
      backdrop_url: 'https://image.tmdb.org/t/p/w1280/arcane-backdrop.jpg',
      quality_label: 'WEB-DL 1080p',
      release_type: 'WEB-DL',
      resolution: '1080p',
      series_status: 'Complete',
      release_year: '2021',
      original_language: 'en',
      vote_average: 8.7,
      markdown_content: null,
      is_featured: 0,
      is_trending: 1,
      status: 'published',
      published_at: '2026-11-20T08:00:00.000Z',
      updated_at: '2026-11-25T12:00:00.000Z',
    },
  ];

  return {
    prepare(sql: string) {
      let bound: unknown[] = [];
      return {
        bind(...args: unknown[]) {
          bound = args;
          return this;
        },
        async first<T>() {
          if (sql.includes('FROM posts')) {
            if (sql.includes('ORDER BY is_featured DESC')) {
              return {
                backdrop_url: posts[0].backdrop_url,
                thumbnail_url: posts[0].thumbnail_url,
              } as T;
            }
            const firstArg = bound[0];
            if (typeof firstArg === 'string') {
              return (posts.find((p) => p.slug === firstArg) ?? null) as T;
            }
            if (typeof firstArg === 'number') {
              return (posts.find((p) => p.tmdb_id === firstArg) ?? null) as T;
            }
          }
          return null;
        },
        async all<T>() {
          if (sql.includes('FROM posts')) {
            return { results: posts as unknown as T[] };
          }
          if (sql.includes('FROM episodes')) {
            return {
              results: [
                {
                  tmdb_id: 94605,
                  slug: 'arcane',
                  season_number: 1,
                  episode_number: 1,
                  title: 'Welcome to the Playground',
                  video_url: 'https://cdn.example.com/arcane-s1e1.m3u8',
                  created_at: '2026-11-20T09:00:00.000Z',
                },
                {
                  tmdb_id: 94605,
                  slug: 'arcane',
                  season_number: 1,
                  episode_number: 2,
                  title: 'Some Mysteries Are Better Left Unsolved',
                  video_url: 'https://cdn.example.com/arcane-s1e2.m3u8',
                  created_at: '2026-11-21T09:00:00.000Z',
                },
              ] as unknown as T[],
            };
          }
          return { results: [] as T[] };
        },
      };
    },
  } as unknown as D1Database;
}

describe('Google SEO: robots.txt, sitemap.xml, SSR meta & JSON-LD', () => {
  const seoEnv: Env = {
    ADMIN_USERNAME: 'admin',
    ADMIN_PASSWORD: 'secret-password',
    JWT_SECRET: 'test-jwt-secret',
    DB: createSeoMockDb(),
    ASSETS: createSeoMockAssets(),
    VIDEO_SOURCE_WORKER_URL: 'https://levistream-source.storage03.workers.dev',
  };

  it('serves robots.txt pointing to origin sitemap.xml', async () => {
    const res = await app.request('https://cinevault.example.com/robots.txt', {}, seoEnv);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('text/plain');
    const body = await res.text();
    expect(body).toContain('User-agent: *');
    expect(body).toContain('Allow: /');
    expect(body).toContain('Disallow: /api/');
    expect(body).toContain('Disallow: /admin');
    expect(body).toContain('Sitemap: https://cinevault.example.com/sitemap.xml');
  });

  it('serves dynamic sitemap.xml with static pages and published D1 watch URLs', async () => {
    const res = await app.request('https://cinevault.example.com/sitemap.xml', {}, seoEnv);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('application/xml');
    const xml = await res.text();
    expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    expect(xml).toContain('<loc>https://cinevault.example.com/</loc>');
    expect(xml).toContain('<loc>https://cinevault.example.com/movies</loc>');
    expect(xml).toContain('<loc>https://cinevault.example.com/tv</loc>');
    expect(xml).toContain('<loc>https://cinevault.example.com/genre</loc>');
    expect(xml).toContain(
      '<loc>https://cinevault.example.com/watch/movie/1034541?post=terrifier-3</loc>'
    );
    expect(xml).toContain('<loc>https://cinevault.example.com/watch/tv/94605?post=arcane</loc>');
    expect(xml).toContain(
      '<loc>https://cinevault.example.com/watch/tv/94605?post=arcane&amp;season=1&amp;ep=1</loc>'
    );
    expect(xml).toContain(
      '<loc>https://cinevault.example.com/watch/tv/94605?post=arcane&amp;season=1&amp;ep=2</loc>'
    );
    expect(xml).toContain('<lastmod>2026-11-29T10:00:00.000Z</lastmod>');
  });

  it('injects canonical, OpenGraph, Twitter, and WebSite schema on home and catalog routes', async () => {
    const homeRes = await app.request('https://cinevault.example.com/', {}, seoEnv);
    expect(homeRes.status).toBe(200);
    const homeHtml = await homeRes.text();
    expect(homeHtml.match(/<title>/g)?.length).toBe(1);
    expect(homeHtml.match(/<meta name="description"/g)?.length).toBe(1);
    expect(homeHtml).toContain('<link rel="canonical" href="https://cinevault.example.com/" />');
    expect(homeHtml).toContain(
      '<meta name="robots" content="index, follow, max-image-preview:large" />'
    );
    expect(homeHtml).toContain(
      '<meta property="og:image" content="https://image.tmdb.org/t/p/w1280/t3-backdrop.jpg" />'
    );
    expect(homeHtml).toContain('"@type": "WebSite"');

    const searchRes = await app.request(
      'https://cinevault.example.com/movies?q=interstellar',
      {},
      seoEnv
    );
    expect(searchRes.status).toBe(200);
    const searchHtml = await searchRes.text();
    expect(searchHtml).toContain('<meta name="robots" content="noindex, follow" />');
    expect(searchHtml).toContain(
      '<link rel="canonical" href="https://cinevault.example.com/movies" />'
    );

    const kdramaRes = await app.request(
      'https://cinevault.example.com/tv?category=kdrama',
      {},
      seoEnv
    );
    expect(kdramaRes.status).toBe(200);
    const kdramaHtml = await kdramaRes.text();
    expect(kdramaHtml).toContain('<title>Katalog K-Drama Terbaru — LeviStream</title>');
    expect(kdramaHtml).toContain(
      '<link rel="canonical" href="https://cinevault.example.com/tv?category=kdrama" />'
    );

    const animeRes = await app.request(
      'https://cinevault.example.com/tv?category=anime',
      {},
      seoEnv
    );
    expect(animeRes.status).toBe(200);
    const animeHtml = await animeRes.text();
    expect(animeHtml).toContain('<title>Katalog Anime Terbaru — LeviStream</title>');
    expect(animeHtml).toContain(
      '<link rel="canonical" href="https://cinevault.example.com/tv?category=anime" />'
    );
  });

  it('marks private utility and admin routes with noindex, nofollow headers and meta tags', async () => {
    for (const path of ['/bookmark', '/history', '/admin']) {
      const res = await app.request(`https://cinevault.example.com${path}`, {}, seoEnv);
      expect(res.status).toBe(200);
      expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
      const html = await res.text();
      expect(html).toContain('<meta name="robots" content="noindex, nofollow" />');
    }
  });

  it('injects WatchPage Movie/TVSeries SEO metadata into <head> while keeping VideoObject in <body>', async () => {
    const res = await app.request(
      'https://cinevault.example.com/watch/movie/1034541?post=terrifier-3&t=125',
      {},
      seoEnv
    );
    expect(res.status).toBe(200);
    const html = await res.text();
    const head = html.match(/<head>([\s\S]*?)<\/head>/)?.[1] ?? '';
    const body = html.match(/<body>([\s\S]*?)<\/body>/)?.[1] ?? '';

    expect(head).toContain('<title>Nonton Terrifier 3 (2024) — LeviStream</title>');
    expect(head).toContain(
      '<link rel="canonical" href="https://cinevault.example.com/watch/movie/1034541?post=terrifier-3" />'
    );
    expect(head).toContain('<meta property="og:type" content="video.movie" />');
    expect(head).toContain('Film horor Terrifier 3 kembali hadir.');
    expect(head).toContain('"@type": "Movie"');
    expect(head).not.toContain('id="video-schema"');
    expect(body).toContain('id="video-schema"');

    const missingRes = await app.request(
      'https://cinevault.example.com/watch/movie/99999999',
      {},
      seoEnv
    );
    expect(missingRes.status).toBe(200);
    expect(missingRes.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
  });

  it('keeps TV episode canonical, title, and VideoObject contentUrl synced per episode', async () => {
    const res = await app.request(
      'https://cinevault.example.com/watch/tv/94605?post=arcane&season=1&ep=2&t=45',
      {},
      seoEnv
    );
    expect(res.status).toBe(200);
    const html = await res.text();
    const head = html.match(/<head>([\s\S]*?)<\/head>/)?.[1] ?? '';
    const body = html.match(/<body>([\s\S]*?)<\/body>/)?.[1] ?? '';

    expect(head).toContain('<title>Nonton Arcane (2021) Season 1 Episode 2 — LeviStream</title>');
    expect(head).toContain(
      '<link rel="canonical" href="https://cinevault.example.com/watch/tv/94605?post=arcane&amp;season=1&amp;ep=2" />'
    );
    expect(head).toContain('<meta property="og:type" content="video.tv_show" />');

    const schemaMatch = body.match(
      /<script type="application\/ld\+json" id="video-schema">([\s\S]*?)<\/script>/
    );
    expect(schemaMatch).not.toBeNull();
    const parsed = JSON.parse(schemaMatch![1]) as Record<string, unknown>;
    expect(parsed.name).toBe('Arcane (2021) - S1E2');
    expect(parsed.contentUrl).toBe(
      'https://levistream-source.storage03.workers.dev/v/tv/94605?post=arcane&season=1&ep=2'
    );

    const clientSeo = buildWatchSeoConfig({
      mediaType: 'tv',
      tmdbId: 94605,
      resolvedSlug: 'arcane',
      displayTitle: 'Arcane',
      displayYear: '2021',
      seasonParam: 1,
      epParam: 2,
      hasWatchMetadata: true,
    });
    expect(clientSeo.title).toBe('Nonton Arcane (2021) Season 1 Episode 2 — LeviStream');
    expect(clientSeo.canonicalPath).toBe('/watch/tv/94605?post=arcane&season=1&ep=2');

    expect(
      buildVideoSourceContentUrl(
        'https://levistream-source.storage03.workers.dev/',
        'tv',
        94605,
        'arcane',
        1,
        2,
        'https://cinevault.example.com/watch/tv/94605',
        2
      )
    ).toBe(
      'https://levistream-source.storage03.workers.dev/v/tv/94605?post=arcane&season=1&ep=2&server=2'
    );
  });
});
