import { describe, expect, it } from 'vitest';
import app from '../worker/index';
import { hashPasswordPBKDF2, signJwt, verifyAdminPassword, verifyJwt } from '../worker/lib/crypto';
import { checkRateLimit } from '../worker/lib/rateLimit';
import { isS3Configured } from '../worker/lib/s3';
import { sanitizeMarkdownInput, validatePostPayload } from '../worker/lib/validation';
import type { Env } from '../worker/types';

describe('CMS Input Validation & Strict Enums', () => {
  it('accepts post with tmdb_id, video_url, thumbnail_url, and valid resolution', () => {
    const res = validatePostPayload({
      tmdb_id: 157336,
      media_type: 'movie',
      title: 'Interstellar',
      video_url: 'https://www.youtube.com/watch?v=zSWdZVtXT7E',
      thumbnail_url: 'https://image.tmdb.org/t/p/w342/gEU2QniE6E77NI6lCU6MxlNBvIx.jpg',
      release_type: 'BluRay',
      resolution: '2160p',
      markdown_content: null,
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.markdown_content).toBeNull();
      expect(res.data.slug).toBe('interstellar');
      expect(res.data.status).toBe('published');
      expect(res.data.release_type).toBe('BluRay');
      expect(res.data.resolution).toBe('2160p');
      expect(res.data.is_featured).toBe(0);
      expect(res.data.is_trending).toBe(0);
    }
  });

  it('rejects invalid release_type or missing/invalid resolution', () => {
    const badRes = validatePostPayload({
      tmdb_id: 157336,
      media_type: 'movie',
      video_url: 'https://cdn.example.com/movie.mp4',
      thumbnail_url: 'https://image.tmdb.org/t/p/w342/poster.jpg',
      release_type: 'WEB-DL',
      resolution: '4K-Ultra',
    });
    expect(badRes.ok).toBe(false);

    const badRelease = validatePostPayload({
      tmdb_id: 157336,
      media_type: 'movie',
      video_url: 'https://cdn.example.com/movie.mp4',
      thumbnail_url: 'https://image.tmdb.org/t/p/w342/poster.jpg',
      release_type: 'TS-Rip',
      resolution: '1080p',
    });
    expect(badRelease.ok).toBe(false);
  });

  it('validates TV series_status and episode slots cleanly', () => {
    const tvRes = validatePostPayload({
      tmdb_id: 94605,
      media_type: 'tv',
      title: 'Arcane',
      thumbnail_url: 'https://image.tmdb.org/t/p/w342/poster.jpg',
      release_type: 'WEB-DL',
      resolution: '1080p',
      series_status: 'Complete',
      episodes: [
        {
          season_number: 1,
          episode_number: 1,
          title: 'Welcome to the Playground',
          video_url: 'https://cdn.example.com/s1e1.mp4',
        },
      ],
    });
    expect(tvRes.ok).toBe(true);
    if (tvRes.ok) {
      expect(tvRes.data.series_status).toBe('Complete');
      expect(tvRes.data.video_url).toBe('https://cdn.example.com/s1e1.mp4');
      expect(tvRes.data.episodes?.length).toBe(1);
    }
  });

  it('rejects missing or unsafe javascript: video_url or thumbnail_url', () => {
    const missingVideo = validatePostPayload({
      tmdb_id: 157336,
      thumbnail_url: 'https://image.tmdb.org/t/p/w342/poster.jpg',
      resolution: '1080p',
    });
    expect(missingVideo.ok).toBe(false);

    const xssThumb = validatePostPayload({
      tmdb_id: 157336,
      video_url: 'https://cdn.example.com/stream.mp4',
      thumbnail_url: 'javascript:alert(1)',
      resolution: '1080p',
    });
    expect(xssThumb.ok).toBe(false);
  });

  it('strips dangerous script/iframe blocks from optional markdown', () => {
    const cleaned = sanitizeMarkdownInput('## Review\n<script>alert(1)</script>\nBagus sekali!');
    expect(cleaned).toBe('## Review\n\nBagus sekali!');
  });
});

describe('Web Crypto Auth & JWT', () => {
  it('verifies plaintext and PBKDF2 passwords safely', async () => {
    expect(await verifyAdminPassword('super-secret', 'super-secret')).toBe(true);
    expect(await verifyAdminPassword('wrong-pass', 'super-secret')).toBe(false);

    const hashed = await hashPasswordPBKDF2('my-admin-pass');
    expect(hashed.startsWith('pbkdf2$')).toBe(true);
    expect(await verifyAdminPassword('my-admin-pass', hashed)).toBe(true);
    expect(await verifyAdminPassword('nope', hashed)).toBe(false);
  });

  it('signs and verifies HS256 JWT tokens', async () => {
    const secret = 'test-jwt-secret-at-least-32-chars-long';
    const { token } = await signJwt('admin', secret, 3600);
    const payload = await verifyJwt(token, secret);
    expect(payload?.sub).toBe('admin');
    expect(payload?.role).toBe('admin');

    expect(await verifyJwt(token, 'wrong-secret')).toBeNull();
  });
});

describe('Optional S3 & Rate Limiter', () => {
  it('reports S3 disabled when credentials are absent', () => {
    expect(isS3Configured({})).toBe(false);
    expect(
      isS3Configured({
        S3_ENDPOINT: 'https://s3.us-east-1.amazonaws.com',
        S3_BUCKET: 'bucket',
        S3_ACCESS_KEY_ID: 'key',
        S3_SECRET_ACCESS_KEY: 'secret',
      })
    ).toBe(true);
  });

  it('blocks requests exceeding sliding window rate limit', () => {
    const key = `test-ip-${Date.now()}`;
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(false);
  });
});

describe('Hono Worker API Integration', () => {
  const baseEnv: Env = {
    ADMIN_PASSWORD: 'demo-admin-password',
    JWT_SECRET: 'demo-jwt-secret-32-characters-minimum',
  };

  it('returns capabilities with s3Enabled=false by default', async () => {
    const res = await app.request('/api/capabilities', {}, baseEnv);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { s3Enabled: boolean; dbConfigured: boolean };
    expect(json.s3Enabled).toBe(false);
    expect(json.dbConfigured).toBe(false);
  });

  it('blocks unauthenticated access to admin endpoints', async () => {
    const res = await app.request('/api/admin/posts', {}, baseEnv);
    expect(res.status).toBe(401);
  });

  it('logs in admin and returns 501 on /api/upload when S3 is not configured', async () => {
    const loginRes = await app.request(
      '/api/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'demo-admin-password' }),
      },
      baseEnv
    );
    expect(loginRes.status).toBe(200);
    const loginJson = (await loginRes.json()) as { ok: boolean; token: string };
    expect(loginJson.ok).toBe(true);
    expect(loginJson.token).toBeTruthy();

    const uploadRes = await app.request(
      '/api/upload',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${loginJson.token}` },
      },
      baseEnv
    );
    expect(uploadRes.status).toBe(501);
  });

  it('returns fallback TMDB_API_KEY from /api/config and /api/settings/tmdb with cache headers', async () => {
    const envWithFallback: Env = {
      ...baseEnv,
      TMDB_API_KEY: 'env-fallback-tmdb-key',
    };

    const configRes = await app.request('/api/config', {}, envWithFallback);
    expect(configRes.status).toBe(200);
    expect(configRes.headers.get('Cache-Control')).toContain('public');
    expect(await configRes.json()).toEqual({ tmdb_api_key: 'env-fallback-tmdb-key' });

    const aliasRes = await app.request('/api/settings/tmdb', {}, envWithFallback);
    expect(aliasRes.status).toBe(200);
    expect(await aliasRes.json()).toEqual({ tmdb_api_key: 'env-fallback-tmdb-key' });
  });

  it('blocks unauthenticated PUT /api/settings and persists tmdb_api_key in D1 when authenticated', async () => {
    const settingsStore = new Map<string, { value: string; updated_at: string }>();
    const mockDb = {
      prepare(sql: string) {
        let bound: unknown[] = [];
        return {
          bind(...args: unknown[]) {
            bound = args;
            return this;
          },
          async first<T>() {
            if (sql.includes("key = 'tmdb_api_key'")) {
              const row = settingsStore.get('tmdb_api_key');
              return (row ? { value: row.value } : null) as T | null;
            }
            return null;
          },
          async run() {
            if (sql.includes('INSERT INTO settings')) {
              settingsStore.set('tmdb_api_key', {
                value: String(bound[0] ?? ''),
                updated_at: String(bound[1] ?? ''),
              });
              return { success: true, meta: { changes: 1 } };
            }
            return { success: true, meta: { changes: 0 } };
          },
        };
      },
    } as unknown as D1Database;

    const dbEnv: Env = {
      ...baseEnv,
      DB: mockDb,
      TMDB_API_KEY: 'env-fallback-tmdb-key',
    };

    const unauthPut = await app.request(
      '/api/settings',
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tmdb_api_key: 'unauthorized-key' }),
      },
      dbEnv
    );
    expect(unauthPut.status).toBe(401);

    const loginRes = await app.request(
      '/api/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'demo-admin-password' }),
      },
      dbEnv
    );
    const { token } = (await loginRes.json()) as { token: string };

    const putRes = await app.request(
      '/api/settings',
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ tmdb_api_key: 'd1-synced-tmdb-key' }),
      },
      dbEnv
    );
    expect(putRes.status).toBe(200);
    const putJson = (await putRes.json()) as { ok: boolean; tmdb_api_key: string };
    expect(putJson.ok).toBe(true);
    expect(putJson.tmdb_api_key).toBe('d1-synced-tmdb-key');

    const configAfterSave = await app.request('/api/config', {}, dbEnv);
    expect(configAfterSave.status).toBe(200);
    expect(await configAfterSave.json()).toEqual({ tmdb_api_key: 'd1-synced-tmdb-key' });
  });

  it('injects pretty-printed VideoObject JSON-LD into body with active watch page contentUrl', async () => {
    const mockDb = {
      prepare(sql: string) {
        return {
          bind() {
            return this;
          },
          async first<T>() {
            if (sql.includes('FROM posts')) {
              return {
                id: 42,
                tmdb_id: 1034541,
                media_type: 'movie',
                title: 'Terrifier 3',
                slug: 'terrifier-3',
                video_url:
                  'https://huggingface.co/buckets/nexus49rd/cloud/resolve/Terrifier.3.2024.1080p.BluRay.x264.AAC5.1.mp4',
                thumbnail_url: 'https://image.tmdb.org/t/p/w342/poster.jpg',
                backdrop_url: 'https://image.tmdb.org/t/p/w1280/backdrop.jpg',
                quality_label: 'BluRay 1080p',
                release_type: 'BluRay',
                resolution: '1080p',
                series_status: null,
                release_year: '2024',
                original_language: 'en',
                vote_average: 7.1,
                markdown_content: null,
                is_featured: 1,
                is_trending: 1,
                status: 'published',
                published_at: '2026-11-28T08:00:00.000Z',
                updated_at: '2026-11-28T08:00:00.000Z',
              } as T;
            }
            return null;
          },
        };
      },
    } as unknown as D1Database;

    const mockAssets = {
      async fetch() {
        return new Response(
          '<!doctype html><html><head><title>LeviStream</title></head><body><div id="root"></div></body></html>',
          { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
        );
      },
    } as unknown as Fetcher;

    const ssrEnv: Env = {
      ...baseEnv,
      DB: mockDb,
      ASSETS: mockAssets,
    };

    const watchUrl = 'https://cinevault.example.com/watch/movie/1034541?post=terrifier-3';
    const res = await app.request(watchUrl, {}, ssrEnv);
    expect(res.status).toBe(200);
    const html = await res.text();
    const headSection = html.match(/<head>([\s\S]*?)<\/head>/)?.[1] ?? '';
    const bodySection = html.match(/<body>([\s\S]*?)<\/body>/)?.[1] ?? '';
    expect(headSection).not.toContain('id="video-schema"');
    expect(bodySection).toContain('<script type="application/ld+json" id="video-schema">\n{');
    expect(bodySection).toContain('\n  "@context": "https://schema.org",');

    const match = bodySection.match(
      /<script type="application\/ld\+json" id="video-schema">([\s\S]*?)<\/script>/
    );
    expect(match).not.toBeNull();
    const parsed = JSON.parse(match![1]) as Record<string, unknown>;
    expect(parsed['@context']).toBe('https://schema.org');
    expect(parsed['@type']).toBe('VideoObject');
    expect(parsed.suportplataform).toEqual([
      'https://schema.org/IOSPlatform',
      'https://schema.org/AndroidPlatform',
    ]);
    expect(parsed.name).toBe('Terrifier 3 (2024)');
    expect(parsed.uploadDate).toBe('2026-11-28T08:00:00.000Z');
    expect(parsed.thumbnailUrl).toEqual(['https://image.tmdb.org/t/p/w1280/backdrop.jpg']);
    expect(parsed.contentUrl).toBe(watchUrl);
    expect(bodySection).toContain(
      '<video id="cms-video-source" preload="none" poster="https://image.tmdb.org/t/p/w1280/backdrop.jpg" hidden>'
    );
    expect(bodySection).toContain(
      '<source src="https://huggingface.co/buckets/nexus49rd/cloud/resolve/Terrifier.3.2024.1080p.BluRay.x264.AAC5.1.mp4" type="video/mp4" />'
    );
  });

  it('injects hidden <video> & <source> for TV episodes based on ?season & ?ep query params', async () => {
    const mockDb = {
      prepare(sql: string) {
        return {
          bind() {
            return this;
          },
          async first<T>() {
            if (sql.includes('FROM posts')) {
              return {
                id: 99,
                tmdb_id: 94605,
                media_type: 'tv',
                title: 'Arcane',
                slug: 'arcane',
                video_url: 'https://cdn.example.com/arcane/s1e1.m3u8',
                thumbnail_url: 'https://image.tmdb.org/t/p/w342/arcane.jpg',
                backdrop_url: 'https://image.tmdb.org/t/p/w1280/arcane-bg.jpg',
                quality_label: 'WEB-DL 1080p',
                release_type: 'WEB-DL',
                resolution: '1080p',
                series_status: 'Complete',
                release_year: '2021',
                original_language: 'en',
                vote_average: 8.8,
                markdown_content: null,
                is_featured: 1,
                is_trending: 1,
                status: 'published',
                published_at: '2026-11-28T08:00:00.000Z',
                updated_at: '2026-11-28T08:00:00.000Z',
              } as T;
            }
            return null;
          },
          async all<T>() {
            if (sql.includes('FROM episodes')) {
              return {
                results: [
                  {
                    id: 1,
                    post_id: 99,
                    season_number: 1,
                    episode_number: 1,
                    title: 'Ep 1',
                    video_url: 'https://cdn.example.com/arcane/s1e1.m3u8',
                    created_at: '2026-11-28T08:00:00.000Z',
                  },
                  {
                    id: 2,
                    post_id: 99,
                    season_number: 1,
                    episode_number: 2,
                    title: 'Ep 2',
                    video_url: 'https://cdn.example.com/arcane/s1e2.m3u8',
                    created_at: '2026-11-28T08:00:00.000Z',
                  },
                ] as T[],
              };
            }
            return { results: [] as T[] };
          },
        };
      },
    } as unknown as D1Database;

    const mockAssets = {
      async fetch() {
        return new Response(
          '<!doctype html><html><head><title>LeviStream</title></head><body><div id="root"></div></body></html>',
          { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
        );
      },
    } as unknown as Fetcher;

    const ssrEnv: Env = {
      ...baseEnv,
      DB: mockDb,
      ASSETS: mockAssets,
    };

    const res = await app.request(
      'https://cinevault.example.com/watch/tv/94605?season=1&ep=2',
      {},
      ssrEnv
    );
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(
      '<source src="https://cdn.example.com/arcane/s1e2.m3u8" type="application/x-mpegURL" />'
    );
  });
});
