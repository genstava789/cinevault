import { describe, expect, it } from 'vitest';
import {
  assToWebVtt,
  computeMp4SubtitleSyncOffsetSec,
  computeTrackElstOffsetSec,
  decodeBatchCues,
  extractMkvSubtitleSessionFromBuffer,
  formatSubtitleTrackLabel,
  hasDetectedSubtitleLanguage,
  sortExtractedSubtitleTracks,
  srtToWebVtt,
} from '../src/lib/subtitles';
import { FALLBACK_INDONESIAN_MOVIES, getFallbackDetail } from '../src/lib/fallbackData';
import { mergeIndonesianMovies, selectCleanHeroAssets } from '../src/lib/tmdb';
import {
  formatDisplayUsername,
  formatWatchMinuteLabel,
  formatWatchTimestamp,
} from '../src/lib/utils';
import videoSourceWorker from '../video-source-worker/src/index';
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

  it('defaults omitted resolution cleanly while rejecting invalid resolution or release_type', () => {
    const omittedRes = validatePostPayload({
      tmdb_id: 157336,
      media_type: 'movie',
      title: 'Interstellar',
      video_url: 'https://cdn.example.com/movie.mp4',
      thumbnail_url: 'https://image.tmdb.org/t/p/w342/poster.jpg',
      release_type: 'BluRay',
    });
    expect(omittedRes.ok).toBe(true);
    if (omittedRes.ok) {
      expect(omittedRes.data.resolution).toBe('1080p');
      expect(omittedRes.data.quality_label).toBe('BluRay');
    }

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

  it('signs and verifies HS256 JWT tokens for admin and user roles', async () => {
    const secret = 'test-jwt-secret-at-least-32-chars-long';
    const { token: adminToken } = await signJwt('admin', secret, 3600, {
      role: 'admin',
      username: 'admin',
    });
    const adminPayload = await verifyJwt(adminToken, secret);
    expect(adminPayload?.sub).toBe('admin');
    expect(adminPayload?.role).toBe('admin');
    expect(adminPayload?.username).toBe('admin');

    const { token: userToken } = await signJwt('7', secret, 3600, {
      role: 'user',
      username: 'johndoe',
      email: 'john@example.com',
    });
    const userPayload = await verifyJwt(userToken, secret);
    expect(userPayload?.sub).toBe('7');
    expect(userPayload?.role).toBe('user');
    expect(userPayload?.username).toBe('johndoe');
    expect(userPayload?.email).toBe('john@example.com');

    expect(await verifyJwt(adminToken, 'wrong-secret')).toBeNull();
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
    ADMIN_USERNAME: 'admin',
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

  it('logs in admin with username + password and returns 501 on /api/upload when S3 is not configured', async () => {
    const loginRes = await app.request(
      '/api/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'admin', password: 'demo-admin-password' }),
      },
      baseEnv
    );
    expect(loginRes.status).toBe(200);
    const loginJson = (await loginRes.json()) as {
      ok: boolean;
      token: string;
      user: { username: string; role: string };
    };
    expect(loginJson.ok).toBe(true);
    expect(loginJson.token).toBeTruthy();
    expect(loginJson.user.username).toBe('admin');
    expect(loginJson.user.role).toBe('admin');

    const meRes = await app.request(
      '/api/auth/me',
      { headers: { Authorization: `Bearer ${loginJson.token}` } },
      baseEnv
    );
    expect(meRes.status).toBe(200);
    expect(await meRes.json()).toMatchObject({
      authenticated: true,
      user: { username: 'admin', role: 'admin' },
    });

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

  it('registers user with username, email, password, allows login, and blocks user from admin endpoints', async () => {
    const usersStore: {
      id: number;
      username: string;
      email: string;
      password_hash: string;
      role: 'user' | 'admin';
      created_at: string;
      updated_at: string;
    }[] = [];

    const mockUsersDb = {
      prepare(sql: string) {
        let bound: unknown[] = [];
        return {
          bind(...args: unknown[]) {
            bound = args;
            return this;
          },
          async first<T>() {
            if (sql.includes('FROM users')) {
              const firstArg = String(bound[0] ?? '').toLowerCase();
              const secondArg = String(bound[1] ?? '').toLowerCase();
              const found = usersStore.find(
                (u) => u.username.toLowerCase() === firstArg || u.email.toLowerCase() === secondArg
              );
              if (found && sql.includes('INSERT INTO users')) {
                return null;
              }
              return (found ?? null) as T | null;
            }
            if (sql.includes('INSERT INTO users')) {
              const row = {
                id: usersStore.length + 1,
                username: String(bound[0] ?? ''),
                email: String(bound[1] ?? ''),
                password_hash: String(bound[2] ?? ''),
                role: 'user' as const,
                created_at: String(bound[3] ?? ''),
                updated_at: String(bound[4] ?? ''),
              };
              usersStore.push(row);
              return row as T;
            }
            return null;
          },
        };
      },
    } as unknown as D1Database;

    const dbEnv: Env = { ...baseEnv, DB: mockUsersDb };

    // Reject reserved admin username
    const reservedRes = await app.request(
      '/api/auth/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'admin',
          email: 'fakeadmin@example.com',
          password: 'password123',
        }),
      },
      dbEnv
    );
    expect(reservedRes.status).toBe(409);

    // Register normal user
    const regRes = await app.request(
      '/api/auth/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'budi_stream',
          email: 'Budi@Example.com',
          password: 'password123',
        }),
      },
      dbEnv
    );
    expect(regRes.status).toBe(201);
    const regJson = (await regRes.json()) as {
      ok: boolean;
      token: string;
      user: { id: number; username: string; email: string; role: string };
    };
    expect(regJson.ok).toBe(true);
    expect(regJson.user).toEqual({
      id: 1,
      username: 'budi_stream',
      email: 'budi@example.com',
      role: 'user',
    });

    // Duplicate email rejected
    const dupRes = await app.request(
      '/api/auth/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'budi2',
          email: 'budi@example.com',
          password: 'password123',
        }),
      },
      dbEnv
    );
    expect(dupRes.status).toBe(409);

    // Login using email
    const userLoginRes = await app.request(
      '/api/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: 'budi@example.com',
          password: 'password123',
        }),
      },
      dbEnv
    );
    expect(userLoginRes.status).toBe(200);
    const userLoginJson = (await userLoginRes.json()) as {
      ok: boolean;
      token: string;
      user: { username: string; role: string };
    };
    expect(userLoginJson.user.username).toBe('budi_stream');
    expect(userLoginJson.user.role).toBe('user');

    // Regular user cannot access admin endpoints (403)
    const adminRes = await app.request(
      '/api/admin/posts',
      { headers: { Authorization: `Bearer ${userLoginJson.token}` } },
      dbEnv
    );
    expect(adminRes.status).toBe(403);
  });

  it('returns fallback TMDB_API_KEY and VIDEO_SOURCE_WORKER_URL from /api/config', async () => {
    const envWithFallback: Env = {
      ...baseEnv,
      TMDB_API_KEY: 'env-fallback-tmdb-key',
      VIDEO_SOURCE_WORKER_URL: 'https://levistream-source.storage03.workers.dev/',
    };

    const configRes = await app.request('/api/config', {}, envWithFallback);
    expect(configRes.status).toBe(200);
    expect(configRes.headers.get('Cache-Control')).toContain('public');
    expect(await configRes.json()).toEqual({
      tmdb_api_key: 'env-fallback-tmdb-key',
      video_source_worker_url: 'https://levistream-source.storage03.workers.dev',
    });

    const aliasRes = await app.request('/api/settings/tmdb', {}, envWithFallback);
    expect(aliasRes.status).toBe(200);
    expect(await aliasRes.json()).toEqual({ tmdb_api_key: 'env-fallback-tmdb-key' });
  });

  it('blocks unauthenticated PUT /api/settings and persists settings in D1 when authenticated', async () => {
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
            if (sql.includes('FROM settings')) {
              const row = settingsStore.get(String(bound[0] ?? ''));
              return (row ? { value: row.value } : null) as T | null;
            }
            return null;
          },
          async run() {
            if (sql.includes('INSERT INTO settings')) {
              settingsStore.set(String(bound[0] ?? ''), {
                value: String(bound[1] ?? ''),
                updated_at: String(bound[2] ?? ''),
              });
              return { success: true, meta: { changes: 1 } };
            }
            return { success: true, meta: { changes: 0 } };
          },
        };
      },
      async batch(stmts: { run: () => Promise<unknown> }[]) {
        return Promise.all(stmts.map((s) => s.run()));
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
        body: JSON.stringify({ identifier: 'admin', password: 'demo-admin-password' }),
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
        body: JSON.stringify({
          tmdb_api_key: 'd1-synced-tmdb-key',
          video_source_worker_url: 'https://custom-source.workers.dev/',
        }),
      },
      dbEnv
    );
    expect(putRes.status).toBe(200);
    const putJson = (await putRes.json()) as {
      ok: boolean;
      tmdb_api_key: string;
      video_source_worker_url: string;
    };
    expect(putJson.ok).toBe(true);
    expect(putJson.tmdb_api_key).toBe('d1-synced-tmdb-key');
    expect(putJson.video_source_worker_url).toBe('https://custom-source.workers.dev');

    const configAfterSave = await app.request('/api/config', {}, dbEnv);
    expect(configAfterSave.status).toBe(200);
    expect(await configAfterSave.json()).toEqual({
      tmdb_api_key: 'd1-synced-tmdb-key',
      video_source_worker_url: 'https://custom-source.workers.dev',
    });
  });

  it('injects clean VideoObject JSON-LD (no <video> tag) pointing contentUrl to video-source-worker', async () => {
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
      VIDEO_SOURCE_WORKER_URL: 'https://levistream-source.storage03.workers.dev',
    };

    const watchUrl = 'https://cinevault.example.com/watch/movie/1034541?post=terrifier-3';
    const res = await app.request(watchUrl, {}, ssrEnv);
    expect(res.status).toBe(200);
    const html = await res.text();
    const headSection = html.match(/<head>([\s\S]*?)<\/head>/)?.[1] ?? '';
    const bodySection = html.match(/<body>([\s\S]*?)<\/body>/)?.[1] ?? '';
    expect(headSection).not.toContain('id="video-schema"');
    expect(bodySection).toContain('<script type="application/ld+json" id="video-schema">\n{');
    expect(html).not.toContain('<video');
    expect(html).not.toContain('cms-video-source');

    const match = bodySection.match(
      /<script type="application\/ld\+json" id="video-schema">([\s\S]*?)<\/script>/
    );
    expect(match).not.toBeNull();
    const parsed = JSON.parse(match![1]) as Record<string, unknown>;
    expect(parsed['@context']).toBe('https://schema.org');
    expect(parsed['@type']).toBe('VideoObject');
    expect(parsed.name).toBe('Terrifier 3 (2024)');
    expect(parsed.contentUrl).toBe(
      'https://levistream-source.storage03.workers.dev/v/movie/1034541?post=terrifier-3'
    );
  });

  it('serves standalone HTML <video> & <source> from video-source-worker for Movie and TV episodes', async () => {
    const mockDb = {
      prepare(sql: string) {
        let bound: unknown[] = [];
        return {
          bind(...args: unknown[]) {
            bound = args;
            return this;
          },
          async first<T>() {
            if (sql.includes('FROM posts')) {
              const isTv = sql.includes('media_type = ?')
                ? bound[1] === 'tv'
                : bound[0] === 'arcane';
              if (isTv) {
                return {
                  id: 99,
                  tmdb_id: 94605,
                  media_type: 'tv',
                  title: 'Arcane',
                  slug: 'arcane',
                  video_url: 'https://cdn.example.com/arcane/s1e1.m3u8',
                  thumbnail_url: 'https://image.tmdb.org/t/p/w342/arcane.jpg',
                  backdrop_url: 'https://image.tmdb.org/t/p/w1280/arcane-bg.jpg',
                } as T;
              }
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
              } as T;
            }
            return null;
          },
          async all<T>() {
            if (sql.includes('FROM episodes')) {
              return {
                results: [
                  {
                    season_number: 1,
                    episode_number: 1,
                    title: 'Ep 1',
                    video_url: 'https://cdn.example.com/arcane/s1e1.m3u8',
                  },
                  {
                    season_number: 1,
                    episode_number: 2,
                    title: 'Ep 2',
                    video_url: 'https://cdn.example.com/arcane/s1e2.m3u8',
                    video_servers: JSON.stringify(['https://backup.example.com/arcane/s1e2.mp4']),
                  },
                  {
                    season_number: 1,
                    episode_number: 3,
                    title: 'Ep 3 MKV',
                    video_url: 'https://levistream.web.id/api/s3/stream/cloud/Arcane/S01E03.mkv',
                  },
                ] as T[],
              };
            }
            return { results: [] as T[] };
          },
        };
      },
    } as unknown as D1Database;

    const movieRes = await videoSourceWorker.fetch(
      new Request(
        'https://levistream-source.storage03.workers.dev/v/movie/1034541?post=terrifier-3'
      ),
      { DB: mockDb }
    );
    expect(movieRes.status).toBe(200);
    expect(movieRes.headers.get('Content-Type')).toContain('text/html');
    const movieHtml = await movieRes.text();
    expect(movieHtml).toContain('<meta name="robots" content="noindex" />');
    expect(movieHtml).toContain('<title>Terrifier 3</title>');
    expect(movieHtml).toContain(
      '<video controls preload="none" poster="https://image.tmdb.org/t/p/w342/poster.jpg">'
    );
    expect(movieHtml).toContain(
      '<source src="https://huggingface.co/buckets/nexus49rd/cloud/resolve/Terrifier.3.2024.1080p.BluRay.x264.AAC5.1.mp4" type="video/mp4" />'
    );

    const tvRes = await videoSourceWorker.fetch(
      new Request(
        'https://levistream-source.storage03.workers.dev/v/tv/94605?post=arcane&season=1&ep=2'
      ),
      { DB: mockDb }
    );
    expect(tvRes.status).toBe(200);
    const tvHtml = await tvRes.text();
    expect(tvHtml).toContain('<title>Arcane - S1E2</title>');
    expect(tvHtml).toContain(
      '<source src="https://cdn.example.com/arcane/s1e2.m3u8" type="application/x-mpegURL" />'
    );

    const mainWatchTvRes = await app.request(
      'https://cinevault.example.com/watch/tv/94605?post=arcane&season=1&ep=2',
      {},
      {
        ...baseEnv,
        DB: mockDb,
        ASSETS: {
          async fetch() {
            return new Response('<html><head></head><body><div id="root"></div></body></html>');
          },
        } as unknown as Fetcher,
        VIDEO_SOURCE_WORKER_URL: 'https://levistream-source.storage03.workers.dev',
      }
    );
    const mainTvHtml = await mainWatchTvRes.text();
    const tvSchemaMatch = mainTvHtml.match(
      /<script type="application\/ld\+json" id="video-schema">([\s\S]*?)<\/script>/
    );
    expect(tvSchemaMatch).not.toBeNull();
    const tvParsed = JSON.parse(tvSchemaMatch![1]) as Record<string, unknown>;
    expect(tvParsed.name).toBe('Arcane - S1E2');
    expect(tvParsed.contentUrl).toBe(
      'https://levistream-source.storage03.workers.dev/v/tv/94605?post=arcane&season=1&ep=2'
    );

    const tvPathRes = await videoSourceWorker.fetch(
      new Request('https://levistream-source.storage03.workers.dev/v/tv/94605/s1/e2?server=2'),
      { DB: mockDb }
    );
    expect(tvPathRes.status).toBe(200);
    const tvPathHtml = await tvPathRes.text();
    expect(tvPathHtml).toContain('<title>Arcane - S1E2</title>');
    expect(tvPathHtml).toContain(
      '<source src="https://backup.example.com/arcane/s1e2.mp4" type="video/mp4" />'
    );

    const tvAliasRes = await videoSourceWorker.fetch(
      new Request(
        'https://levistream-source.storage03.workers.dev/v/tv/94605?post=arcane&season=1&episode=2'
      ),
      { DB: mockDb }
    );
    expect(tvAliasRes.status).toBe(200);
    expect(await tvAliasRes.text()).toContain(
      '<source src="https://cdn.example.com/arcane/s1e2.m3u8" type="application/x-mpegURL" />'
    );

    const tvMkvRes = await videoSourceWorker.fetch(
      new Request(
        'https://levistream-source.storage03.workers.dev/v/tv/94605?post=arcane&season=1&ep=3'
      ),
      { DB: mockDb }
    );
    expect(tvMkvRes.status).toBe(200);
    const tvMkvHtml = await tvMkvRes.text();
    expect(tvMkvHtml).toContain('<title>Arcane - S1E3</title>');
    expect(tvMkvHtml).toContain(
      '<source src="https://levistream.web.id/api/s3/stream/cloud/Arcane/S01E03.mkv" type="video/webm" />'
    );
    expect(tvMkvHtml).toContain(
      '<source src="https://levistream.web.id/api/s3/stream/cloud/Arcane/S01E03.mkv" type="video/x-matroska" />'
    );
    expect(tvMkvHtml).toContain(
      '<source src="https://levistream.web.id/api/s3/stream/cloud/Arcane/S01E03.mkv" />'
    );

    const mainWatchAliasRes = await app.request(
      'https://cinevault.example.com/watch/tv/94605?post=arcane&episode=2&server=2',
      {},
      {
        ...baseEnv,
        DB: mockDb,
        ASSETS: {
          async fetch() {
            return new Response('<html><head></head><body><div id="root"></div></body></html>');
          },
        } as unknown as Fetcher,
        VIDEO_SOURCE_WORKER_URL: 'https://levistream-source.storage03.workers.dev',
      }
    );
    const mainAliasHtml = await mainWatchAliasRes.text();
    const aliasSchemaMatch = mainAliasHtml.match(
      /<script type="application\/ld\+json" id="video-schema">([\s\S]*?)<\/script>/
    );
    expect(aliasSchemaMatch).not.toBeNull();
    const aliasParsed = JSON.parse(aliasSchemaMatch![1]) as Record<string, unknown>;
    expect(aliasParsed.contentUrl).toBe(
      'https://levistream-source.storage03.workers.dev/v/tv/94605?post=arcane&season=1&ep=2&server=2'
    );
  });
});

describe('Multi-Server Validation & Embedded Subtitle Helpers', () => {
  it('validates optional Server 2-5 backup URLs on posts and TV episodes', () => {
    const res = validatePostPayload({
      tmdb_id: 299534,
      media_type: 'movie',
      title: 'Avengers: Endgame',
      video_url: 'https://cdn1.example.com/endgame.mp4',
      video_servers: [
        'https://cdn2.example.com/endgame.mp4',
        'https://cdn3.example.com/endgame.m3u8',
      ],
      thumbnail_url: 'https://image.tmdb.org/t/p/w342/poster.jpg',
      resolution: '1080p',
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.video_servers).toBe(
        JSON.stringify([
          'https://cdn2.example.com/endgame.mp4',
          'https://cdn3.example.com/endgame.m3u8',
        ])
      );
    }

    const badBackup = validatePostPayload({
      tmdb_id: 299534,
      media_type: 'movie',
      video_url: 'https://cdn1.example.com/endgame.mp4',
      video_servers: ['javascript:alert(1)'],
      thumbnail_url: 'https://image.tmdb.org/t/p/w342/poster.jpg',
      resolution: '1080p',
    });
    expect(badBackup.ok).toBe(false);
  });

  it('normalizes subtitle labels with Indonesian auto-default and sequential Track fallback', () => {
    expect(formatSubtitleTrackLabel('ind', null, 0)).toEqual({
      label: 'Indonesia',
      srclang: 'id',
      isIndonesian: true,
    });
    expect(formatSubtitleTrackLabel('id', 'Bahasa Indonesia', 1)).toEqual({
      label: 'Indonesia',
      srclang: 'id',
      isIndonesian: true,
    });
    expect(formatSubtitleTrackLabel('eng', null, 1)).toEqual({
      label: 'English',
      srclang: 'en',
      isIndonesian: false,
    });
    expect(formatSubtitleTrackLabel('und', null, 0)).toEqual({
      label: 'Track 1',
      srclang: 'und',
      isIndonesian: false,
    });
    expect(formatSubtitleTrackLabel('', '', 2)).toEqual({
      label: 'Track 3',
      srclang: 'und',
      isIndonesian: false,
    });
  });

  it('converts SRT and ASS dialogue subtitles cleanly to WebVTT', () => {
    const srt = '1\n00:00:01,500 --> 00:00:04,250\nHalo dunia!\n';
    const vttFromSrt = srtToWebVtt(srt);
    expect(vttFromSrt).toContain('WEBVTT');
    expect(vttFromSrt).toContain('00:00:01.500 --> 00:00:04.250');
    expect(vttFromSrt).toContain('Halo dunia!');

    const ass = `[Script Info]
Title: Test
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:02.00,0:00:05.50,Default,,0,0,0,,{\\i1}Selamat datang!{\\i0}\\NBaris kedua`;
    const vttFromAss = assToWebVtt(ass);
    expect(vttFromAss).toContain('WEBVTT');
    expect(vttFromAss).toContain('00:00:02.000 --> 00:00:05.500');
    expect(vttFromAss).toContain('Selamat datang!\nBaris kedua');
  });

  it('blocks private/invalid URLs on /api/subtitle-extract', async () => {
    const badUrlRes = await app.request('/api/subtitle-extract?url=javascript:alert(1)', {}, {});
    expect(badUrlRes.status).toBe(400);

    const ssrfRes = await app.request(
      '/api/subtitle-extract?url=http://127.0.0.1:8787/secret.mp4',
      {},
      {}
    );
    expect(ssrfRes.status).toBe(403);

    const privateNetRes = await app.request(
      '/api/subtitle-extract?url=http://192.168.1.10/movie.mp4',
      {},
      {}
    );
    expect(privateNetRes.status).toBe(403);
  });

  it('parses MKV Tracks skipping SeekHead SeekID collisions and detects Indonesia subtitle', () => {
    // Construct synthetic EBML header + SeekHead (containing 0x53 0xAB 0x84 0x16 0x54 0xAE 0x6B) + real Tracks
    const bytes = new Uint8Array([
      0x1a,
      0x45,
      0xdf,
      0xa3, // EBML header magic
      0x53,
      0xab,
      0x84,
      0x16,
      0x54,
      0xae,
      0x6b, // SeekID pointing to Tracks (collision!)
      0x53,
      0xac,
      0x82,
      0x00,
      0x20, // SeekPosition
      // Real Tracks element (0x16 0x54 0xAE 0x6B), size 22 (0x96)
      0x16,
      0x54,
      0xae,
      0x6b,
      0x96,
      // TrackEntry (0xAE), size 20 (0x94)
      0xae,
      0x94,
      0xd7,
      0x81,
      0x03, // TrackNumber = 3
      0x83,
      0x81,
      0x11, // TrackType = 0x11 (subtitle)
      0x22,
      0xb5,
      0x9c,
      0x83,
      0x69,
      0x6e,
      0x64, // Language = 'ind'
      0x86,
      0x8b,
      0x53,
      0x5f,
      0x54,
      0x45,
      0x58,
      0x54,
      0x2f,
      0x55,
      0x54,
      0x46,
      0x38, // CodecID = 'S_TEXT/UTF8'
    ]);

    const session = extractMkvSubtitleSessionFromBuffer(bytes.buffer);
    expect(session).not.toBeNull();
    expect(session?.tracks).toHaveLength(1);
    expect(session?.tracks[0]).toMatchObject({
      label: 'Indonesia',
      srclang: 'id',
      isIndonesian: true,
      isDefault: true,
    });
  });

  it('sorts subtitle tracks so Indonesia and English appear first with Indonesia default', () => {
    const sorted = sortExtractedSubtitleTracks([
      {
        id: '1',
        label: 'Thai',
        srclang: 'th',
        isIndonesian: false,
        isDefault: false,
        format: 'vtt',
        vttContent: 'WEBVTT\n\n',
        initialCueKeys: [],
      },
      {
        id: '2',
        label: 'English',
        srclang: 'en',
        isIndonesian: false,
        isDefault: false,
        format: 'vtt',
        vttContent: 'WEBVTT\n\n',
        initialCueKeys: [],
      },
      {
        id: '3',
        label: 'Indonesia',
        srclang: 'id',
        isIndonesian: true,
        isDefault: false,
        format: 'vtt',
        vttContent: 'WEBVTT\n\n',
        initialCueKeys: [],
      },
      {
        id: '4',
        label: 'Japanese',
        srclang: 'ja',
        isIndonesian: false,
        isDefault: false,
        format: 'vtt',
        vttContent: 'WEBVTT\n\n',
        initialCueKeys: [],
      },
    ]);

    expect(sorted.map((t) => t.label)).toEqual(['Indonesia', 'English', 'Thai', 'Japanese']);
    expect(sorted.map((t) => t.isDefault)).toEqual([true, false, false, false]);
  });

  it('leaves all subtitle tracks non-default when language metadata is undetected (Track 1 / Track 2)', () => {
    expect(
      hasDetectedSubtitleLanguage({ label: 'Track 1', srclang: 'und', isIndonesian: false })
    ).toBe(false);
    expect(
      hasDetectedSubtitleLanguage({ label: 'English', srclang: 'en', isIndonesian: false })
    ).toBe(true);

    const undetectedOnly = sortExtractedSubtitleTracks([
      {
        id: '1',
        label: 'Track 1',
        srclang: 'und',
        isIndonesian: false,
        isDefault: false,
        format: 'vtt',
        vttContent: 'WEBVTT\n\n',
        initialCueKeys: [],
      },
      {
        id: '2',
        label: 'Track 2',
        srclang: 'und',
        isIndonesian: false,
        isDefault: false,
        format: 'vtt',
        vttContent: 'WEBVTT\n\n',
        initialCueKeys: [],
      },
    ]);

    expect(undetectedOnly.map((t) => t.label)).toEqual(['Track 1', 'Track 2']);
    expect(undetectedOnly.map((t) => t.isDefault)).toEqual([false, false]);

    const mixedTracks = sortExtractedSubtitleTracks([
      {
        id: '1',
        label: 'Track 1',
        srclang: 'und',
        isIndonesian: false,
        isDefault: false,
        format: 'vtt',
        vttContent: 'WEBVTT\n\n',
        initialCueKeys: [],
      },
      {
        id: '2',
        label: 'Japanese',
        srclang: 'ja',
        isIndonesian: false,
        isDefault: false,
        format: 'vtt',
        vttContent: 'WEBVTT\n\n',
        initialCueKeys: [],
      },
    ]);

    expect(mixedTracks.map((t) => t.label)).toEqual(['Japanese', 'Track 1']);
    expect(mixedTracks.map((t) => t.isDefault)).toEqual([true, false]);
  });

  it('computes MP4 elst sync offset and decodes tx3g cues using absolute cts and empty-sample filtering', () => {
    // emptyDelay = 1500 / 1000 = +1.5s on subtitle; video media_time = 2000 / 24000 -> -0.083333s -> net +1.583333s
    const subOffset = computeTrackElstOffsetSec(
      [
        { segment_duration: 1500, media_time: -1 },
        { segment_duration: 60000, media_time: 0 },
      ],
      1000,
      1000
    );
    expect(subOffset).toBeCloseTo(1.5, 5);

    const netSync = computeMp4SubtitleSyncOffsetSec({
      movieTimescale: 1000,
      videoEdits: [{ segment_duration: 60000, media_time: 12000 }],
      videoTimescale: 24000, // 0.5s
      subtitleEdits: [
        { segment_duration: 2000, media_time: -1 }, // +2.0s
        { segment_duration: 60000, media_time: 500 }, // -0.5s
      ],
      subtitleTimescale: 1000,
    });
    // subtitleOffset = +2.0 - 0.5 = +1.5s; videoOffset = -0.5s; subtitleOffset - videoOffset = +2.0s
    expect(netSync).toBeCloseTo(2.0, 5);

    // Build binary tx3g samples: sample 0 = empty 2 bytes (0x00, 0x00), sample 1 = "Halo" at cts=1000, dur=2500
    const textBytes = new TextEncoder().encode('Halo');
    const rawBuf = new Uint8Array(2 + 2 + textBytes.length);
    rawBuf[0] = 0;
    rawBuf[1] = 0;
    rawBuf[2] = 0;
    rawBuf[3] = textBytes.length;
    rawBuf.set(textBytes, 4);

    const cues = decodeBatchCues(
      {
        trackId: 3,
        codec: 'tx3g',
        trackTimescale: 1000,
        syncOffsetSec: netSync,
        start: 100,
        end: 100 + rawBuf.length - 1,
        samples: [
          { offset: 100, size: 2, cts: 0, duration: 1000, timescale: 1000 },
          { offset: 102, size: 2 + textBytes.length, cts: 1000, duration: 2500, timescale: 1000 },
        ],
      },
      rawBuf.buffer
    );

    expect(cues).toEqual([
      {
        startSec: 3.0, // 1000/1000 + 2.0
        endSec: 5.5, // (1000+2500)/1000 + 2.0
        text: 'Halo',
      },
    ]);
  });

  it('extracts full MKV subtitle cues across SeekHead + Cues without dropping chunk boundaries', async () => {
    // Helper to build EBML elements cleanly
    const vIntSize = (len: number): Uint8Array => {
      if (len < 0x7f) return new Uint8Array([0x80 | len]);
      if (len < 0x3fff) return new Uint8Array([0x40 | (len >> 8), len & 0xff]);
      return new Uint8Array([0x20 | (len >> 16), (len >> 8) & 0xff, len & 0xff]);
    };
    const ebmlEl = (idBytes: number[], payload: Uint8Array): Uint8Array => {
      const sz = vIntSize(payload.length);
      const out = new Uint8Array(idBytes.length + sz.length + payload.length);
      out.set(idBytes, 0);
      out.set(sz, idBytes.length);
      out.set(payload, idBytes.length + sz.length);
      return out;
    };
    const concat = (...parts: Uint8Array[]): Uint8Array => {
      const total = parts.reduce((s, p) => s + p.length, 0);
      const out = new Uint8Array(total);
      let off = 0;
      for (const p of parts) {
        out.set(p, off);
        off += p.length;
      }
      return out;
    };
    const uintBytes = (val: number, bytesLen: number): Uint8Array => {
      const out = new Uint8Array(bytesLen);
      for (let i = bytesLen - 1; i >= 0; i--) {
        out[i] = val & 0xff;
        val = Math.floor(val / 256);
      }
      return out;
    };
    const txtBytes = (s: string) => new TextEncoder().encode(s);

    const ebmlHeader = ebmlEl([0x1a, 0x45, 0xdf, 0xa3], new Uint8Array([0x42, 0x86, 0x81, 0x01]));
    const infoEl = ebmlEl(
      [0x15, 0x49, 0xa9, 0x66],
      ebmlEl([0x2a, 0xd7, 0xb1], uintBytes(1_000_000, 3))
    );
    const trackEntry = ebmlEl(
      [0xae],
      concat(
        ebmlEl([0xd7], new Uint8Array([4])),
        ebmlEl([0x83], new Uint8Array([0x11])),
        ebmlEl([0x22, 0xb5, 0x9d], txtBytes('id')),
        ebmlEl([0x86], txtBytes('S_TEXT/UTF8'))
      )
    );
    const tracksEl = ebmlEl([0x16, 0x54, 0xae, 0x6b], trackEntry);

    const makeSubBlockGroup = (trackNum: number, relMs: number, durMs: number, text: string) => {
      const textBuf = txtBytes(text);
      const blkPayload = new Uint8Array(4 + textBuf.length);
      blkPayload[0] = 0x80 | trackNum;
      blkPayload[1] = (relMs >> 8) & 0xff;
      blkPayload[2] = relMs & 0xff;
      blkPayload[3] = 0x00;
      blkPayload.set(textBuf, 4);
      return ebmlEl(
        [0xa0],
        concat(ebmlEl([0xa1], blkPayload), ebmlEl([0x9b], uintBytes(durMs, 2)))
      );
    };

    // Place Cluster 1 early and Cluster 2 far past 512KB (600KB offset!) so only Cues can locate it immediately
    const bg1 = makeSubBlockGroup(4, 1001, 1500, 'Kalimat pertama');
    const c1Body = concat(ebmlEl([0xe7], uintBytes(0, 2)), bg1);
    const cluster1 = ebmlEl([0x1f, 0x43, 0xb6, 0x75], c1Body);

    const bg2 = makeSubBlockGroup(4, 250, 2200, '{\\an8}Kalimat jauh di menit 10');
    const c2Timecode = ebmlEl([0xe7], uintBytes(600_000, 3));
    const c2Body = concat(c2Timecode, bg2);
    const cluster2 = ebmlEl([0x1f, 0x43, 0xb6, 0x75], c2Body);

    // Construct SeekHead with fixed-size Seek entries so segment offsets are exact
    const seekPlaceholder = new Uint8Array(40);
    const paddingVoid = ebmlEl([0xec], new Uint8Array(600 * 1024));

    const segDataPreSeekLen =
      seekPlaceholder.length +
      infoEl.length +
      tracksEl.length +
      cluster1.length +
      paddingVoid.length;
    const cluster1PosInSeg = seekPlaceholder.length + infoEl.length + tracksEl.length;
    const cluster2PosInSeg = segDataPreSeekLen;
    const cuesPosInSeg = cluster2PosInSeg + cluster2.length;

    const cluster1HdrLen = 4 + vIntSize(c1Body.length).length;
    const cluster2HdrLen = 4 + vIntSize(c2Body.length).length;
    const rel1 = c1Body.length - bg1.length;
    const rel2 = c2Body.length - bg2.length;
    void cluster1HdrLen;
    void cluster2HdrLen;

    const cuePoint1 = ebmlEl(
      [0xbb],
      concat(
        ebmlEl([0xb3], uintBytes(1001, 2)),
        ebmlEl(
          [0xb7],
          concat(
            ebmlEl([0xf7], new Uint8Array([4])),
            ebmlEl([0xf1], uintBytes(cluster1PosInSeg, 4)),
            ebmlEl([0xf0], uintBytes(rel1, 4))
          )
        )
      )
    );
    const cuePoint2 = ebmlEl(
      [0xbb],
      concat(
        ebmlEl([0xb3], uintBytes(600_250, 3)),
        ebmlEl(
          [0xb7],
          concat(
            ebmlEl([0xf7], new Uint8Array([4])),
            ebmlEl([0xf1], uintBytes(cluster2PosInSeg, 4)),
            ebmlEl([0xf0], uintBytes(rel2, 4))
          )
        )
      )
    );
    const cuesEl = ebmlEl([0x1c, 0x53, 0xbb, 0x6b], concat(cuePoint1, cuePoint2));

    const seekEntry = ebmlEl(
      [0x4d, 0xbb],
      concat(
        ebmlEl([0x53, 0xab], new Uint8Array([0x1c, 0x53, 0xbb, 0x6b])),
        ebmlEl([0x53, 0xac], uintBytes(cuesPosInSeg, 4))
      )
    );
    const seekHeadEl = ebmlEl(
      [0x11, 0x4d, 0x9b, 0x74],
      concat(
        seekEntry,
        ebmlEl([0xec], new Uint8Array(Math.max(0, seekPlaceholder.length - seekEntry.length - 8)))
      )
    );

    const exactSegBody = concat(
      seekHeadEl,
      new Uint8Array(Math.max(0, seekPlaceholder.length - seekHeadEl.length)),
      infoEl,
      tracksEl,
      cluster1,
      paddingVoid,
      cluster2,
      cuesEl
    );
    const fullMkv = concat(ebmlHeader, ebmlEl([0x18, 0x53, 0x80, 0x67], exactSegBody));

    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const rangeHeader = (init?.headers as Record<string, string> | undefined)?.Range ?? '';
      const m = rangeHeader.match(/bytes=(\d+)-(\d+)/);
      const start = m ? Number(m[1]) : 0;
      const end = m ? Math.min(fullMkv.length - 1, Number(m[2])) : fullMkv.length - 1;
      const slice = fullMkv.slice(start, end + 1);
      return new Response(slice.buffer, {
        status: 206,
        headers: { 'Content-Range': `bytes ${start}-${end}/${fullMkv.length}` },
      });
    }) as typeof fetch;

    try {
      const { startEmbeddedSubtitleExtraction } = await import('../src/lib/subtitles');
      const session = await startEmbeddedSubtitleExtraction('https://cdn.example.com/test.mkv');
      expect(session).not.toBeNull();
      expect(session?.tracks).toHaveLength(1);
      expect(session?.tracks[0].label).toBe('Indonesia');
      expect(session?.tracks[0].vttContent).toContain('00:00:01.001 --> 00:00:02.501');
      expect(session?.tracks[0].vttContent).toContain('Kalimat pertama');
      // Cue 2 at 600.250s (past 512KB) should be loaded immediately from Cues and cleaned of {\an8}
      expect(session?.tracks[0].vttContent).toContain('00:10:00.250 --> 00:10:02.450');
      expect(session?.tracks[0].vttContent).toContain('Kalimat jauh di menit 10');
      expect(session?.tracks[0].vttContent).not.toContain('{\\an8}');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('respects TMDB language backdrops and overlays official poster title logo on textless backdrops', () => {
    // 1. Admin-chosen language backdrop (e.g. 'en') is preserved cleanly with duplicate title overlay suppressed
    const spiderLangAssets = selectCleanHeroAssets({
      savedBackdropUrl: 'https://image.tmdb.org/t/p/w1280/f9mM7tDrZ3LlHPQu9I5A6TTxTb9.jpg',
      backdrops: [
        {
          file_path: '/f9mM7tDrZ3LlHPQu9I5A6TTxTb9.jpg',
          iso_639_1: 'en',
          width: 1920,
          height: 1080,
        },
        {
          file_path: '/r08LxMJCbf1SiJIWeyH9aJmdqwC.jpg',
          iso_639_1: null,
          width: 3840,
          height: 2160,
        },
      ],
      posters: [],
      logos: [
        {
          file_path: '/dGMb0iSnNp7UMAHkKX63Kh6AJvy.png',
          iso_639_1: 'en',
          width: 2000,
          height: 500,
        },
      ],
    });
    expect(spiderLangAssets).toEqual({
      backdropUrl: 'https://image.tmdb.org/t/p/w1280/f9mM7tDrZ3LlHPQu9I5A6TTxTb9.jpg',
      logoUrl: null,
      suppressTitleOverlay: true,
    });

    // 2. Textless (no-language) backdrop receives official TMDB poster title PNG logo overlay
    const textlessWithLogo = selectCleanHeroAssets({
      savedBackdropUrl: 'https://image.tmdb.org/t/p/w1280/r08LxMJCbf1SiJIWeyH9aJmdqwC.jpg',
      backdrops: [
        {
          file_path: '/f9mM7tDrZ3LlHPQu9I5A6TTxTb9.jpg',
          iso_639_1: 'en',
          width: 1920,
          height: 1080,
        },
        {
          file_path: '/r08LxMJCbf1SiJIWeyH9aJmdqwC.jpg',
          iso_639_1: null,
          width: 3840,
          height: 2160,
        },
      ],
      posters: [],
      logos: [
        {
          file_path: '/dGMb0iSnNp7UMAHkKX63Kh6AJvy.png',
          iso_639_1: 'en',
          width: 2000,
          height: 500,
        },
      ],
    });
    expect(textlessWithLogo).toEqual({
      backdropUrl: 'https://image.tmdb.org/t/p/w1280/r08LxMJCbf1SiJIWeyH9aJmdqwC.jpg',
      logoUrl: 'https://image.tmdb.org/t/p/w500/dGMb0iSnNp7UMAHkKX63Kh6AJvy.png',
      suppressTitleOverlay: false,
    });

    // 3. Vertical 2:3 poster saved as backdrop_url upgrades to language backdrop first, or textless + logo when none exist
    const posterUpgradeToLang = selectCleanHeroAssets({
      savedBackdropUrl: 'https://image.tmdb.org/t/p/w780/inq1DjkhGgayMgu0oVx5cfGeT5w.jpg',
      backdrops: [
        {
          file_path: '/26jdW1jUZ4RBRqhDx53oqSpXfoR.jpg',
          iso_639_1: null,
          width: 1920,
          height: 1080,
        },
        { file_path: '/lang-en.jpg', iso_639_1: 'en', width: 1920, height: 1080 },
      ],
      posters: [
        {
          file_path: '/inq1DjkhGgayMgu0oVx5cfGeT5w.jpg',
          iso_639_1: 'id',
          width: 900,
          height: 1350,
        },
      ],
      logos: [{ file_path: '/logo.png', iso_639_1: 'en', width: 1000, height: 300 }],
    });
    expect(posterUpgradeToLang).toEqual({
      backdropUrl: 'https://image.tmdb.org/t/p/w1280/lang-en.jpg',
      logoUrl: null,
      suppressTitleOverlay: true,
    });

    const posterUpgradeTextlessFallback = selectCleanHeroAssets({
      savedBackdropUrl: 'https://image.tmdb.org/t/p/w780/inq1DjkhGgayMgu0oVx5cfGeT5w.jpg',
      backdrops: [
        {
          file_path: '/26jdW1jUZ4RBRqhDx53oqSpXfoR.jpg',
          iso_639_1: null,
          width: 1920,
          height: 1080,
        },
      ],
      posters: [
        {
          file_path: '/inq1DjkhGgayMgu0oVx5cfGeT5w.jpg',
          iso_639_1: 'id',
          width: 900,
          height: 1350,
        },
      ],
      logos: [{ file_path: '/logo.png', iso_639_1: 'en', width: 1000, height: 300 }],
    });
    expect(posterUpgradeTextlessFallback).toEqual({
      backdropUrl: 'https://image.tmdb.org/t/p/w1280/26jdW1jUZ4RBRqhDx53oqSpXfoR.jpg',
      logoUrl: 'https://image.tmdb.org/t/p/w500/logo.png',
      suppressTitleOverlay: false,
    });
  });
});

describe('Username Display, Bookmarks & Watch History', () => {
  it('formats display username without @ and with capitalization and formats watch timestamps', () => {
    expect(formatDisplayUsername('admin')).toBe('Admin');
    expect(formatDisplayUsername('@budi_stream')).toBe('Budi_Stream');
    expect(formatDisplayUsername('john.doe')).toBe('John.Doe');
    expect(formatWatchTimestamp(45)).toBe('0:45');
    expect(formatWatchTimestamp(754)).toBe('12:34');
    expect(formatWatchTimestamp(3665)).toBe('1:01:05');
    expect(formatWatchMinuteLabel(754)).toBe('Menit 12 (12:34)');
  });

  it('persists bookmarks and watch history timestamps per authenticated account', async () => {
    const bookmarkRows: Record<string, unknown>[] = [];
    const historyRows: Record<string, unknown>[] = [];

    const mockLibraryDb = {
      prepare(sql: string) {
        let bound: unknown[] = [];
        return {
          bind(...args: unknown[]) {
            bound = args;
            return this;
          },
          async all<T>() {
            if (sql.includes('FROM bookmarks')) {
              const key = String(bound[0] ?? '');
              return { results: bookmarkRows.filter((r) => r.account_key === key) as T[] };
            }
            if (sql.includes('FROM watch_history')) {
              const key = String(bound[0] ?? '');
              return { results: historyRows.filter((r) => r.account_key === key) as T[] };
            }
            return { results: [] as T[] };
          },
          async first<T>() {
            if (sql.includes('INSERT INTO bookmarks')) {
              const item = {
                id: bookmarkRows.length + 1,
                account_key: bound[0],
                tmdb_id: bound[1],
                media_type: bound[2],
                post_slug: bound[3],
                title: bound[4],
                poster_url: bound[5],
                backdrop_url: bound[6],
                release_year: bound[7],
                vote_average: bound[8],
                release_type: bound[9],
                resolution: bound[10],
                created_at: bound[11],
              };
              const idx = bookmarkRows.findIndex(
                (r) =>
                  r.account_key === item.account_key &&
                  r.media_type === item.media_type &&
                  r.tmdb_id === item.tmdb_id
              );
              if (idx >= 0) bookmarkRows[idx] = item;
              else bookmarkRows.unshift(item);
              return item as T;
            }
            if (sql.includes('INSERT INTO watch_history')) {
              const item = {
                id: historyRows.length + 1,
                account_key: bound[0],
                tmdb_id: bound[1],
                media_type: bound[2],
                post_slug: bound[3],
                title: bound[4],
                poster_url: bound[5],
                backdrop_url: bound[6],
                release_year: bound[7],
                vote_average: bound[8],
                release_type: bound[9],
                resolution: bound[10],
                season_number: bound[11],
                episode_number: bound[12],
                episode_title: bound[13],
                position_seconds: bound[14],
                duration_seconds: bound[15],
                watched_at: bound[16],
              };
              const idx = historyRows.findIndex(
                (r) =>
                  r.account_key === item.account_key &&
                  r.media_type === item.media_type &&
                  r.tmdb_id === item.tmdb_id
              );
              if (idx >= 0) historyRows[idx] = item;
              else historyRows.unshift(item);
              return item as T;
            }
            return null;
          },
          async run() {
            if (sql.includes('DELETE FROM bookmarks')) {
              const [key, mediaType, tmdbId] = bound;
              for (let i = bookmarkRows.length - 1; i >= 0; i--) {
                if (
                  bookmarkRows[i].account_key === key &&
                  bookmarkRows[i].media_type === mediaType &&
                  bookmarkRows[i].tmdb_id === tmdbId
                ) {
                  bookmarkRows.splice(i, 1);
                }
              }
            }
            if (sql.includes('DELETE FROM watch_history')) {
              const key = bound[0];
              for (let i = historyRows.length - 1; i >= 0; i--) {
                if (
                  historyRows[i].account_key === key &&
                  (bound.length === 1 ||
                    (historyRows[i].media_type === bound[1] && historyRows[i].tmdb_id === bound[2]))
                ) {
                  historyRows.splice(i, 1);
                }
              }
            }
            return { success: true, meta: { changes: 1 } };
          },
        };
      },
    } as unknown as D1Database;

    const libEnv: Env = {
      DB: mockLibraryDb,
      ADMIN_USERNAME: 'admin',
      ADMIN_PASSWORD: 'demo-admin-password',
      JWT_SECRET: 'demo-jwt-secret-32-characters-minimum',
    };

    const unauthRes = await app.request('/api/user/bookmarks', {}, libEnv);
    expect(unauthRes.status).toBe(401);

    const { token } = await signJwt('admin', libEnv.JWT_SECRET!, 3600, {
      role: 'admin',
      username: 'admin',
    });
    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };

    const saveBm = await app.request(
      '/api/user/bookmarks',
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tmdb_id: 157336,
          media_type: 'movie',
          post_slug: 'interstellar',
          title: 'Interstellar',
          poster_url: 'https://image.tmdb.org/t/p/w342/poster.jpg',
          release_year: '2014',
          vote_average: 8.6,
          release_type: 'BluRay',
          resolution: '1080p',
        }),
      },
      libEnv
    );
    expect(saveBm.status).toBe(201);

    const listBm = await app.request(
      '/api/user/bookmarks',
      { headers: { Authorization: `Bearer ${token}` } },
      libEnv
    );
    expect(listBm.status).toBe(200);
    expect(((await listBm.json()) as { items: unknown[] }).items).toHaveLength(1);

    const saveHist = await app.request(
      '/api/user/history',
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tmdb_id: 94605,
          media_type: 'tv',
          post_slug: 'arcane',
          title: 'Arcane',
          poster_url: 'https://image.tmdb.org/t/p/w342/arcane.jpg',
          season_number: 1,
          episode_number: 3,
          episode_title: 'The Base Violence Necessary for Change',
          position_seconds: 754,
          duration_seconds: 2400,
        }),
      },
      libEnv
    );
    expect(saveHist.status).toBe(200);
    const histData = (await saveHist.json()) as {
      ok: boolean;
      item: { position_seconds: number; season_number: number; episode_number: number };
    };
    expect(histData.ok).toBe(true);
    expect(histData.item.position_seconds).toBe(754);
    expect(histData.item.season_number).toBe(1);
    expect(histData.item.episode_number).toBe(3);

    const delBm = await app.request(
      '/api/user/bookmarks/movie/157336',
      { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } },
      libEnv
    );
    expect(delBm.status).toBe(200);
    expect(bookmarkRows).toHaveLength(0);

    const clearHist = await app.request(
      '/api/user/history',
      { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } },
      libEnv
    );
    expect(clearHist.status).toBe(200);
    expect(historyRows).toHaveLength(0);
  });
});

describe('Community Content Requests, Anti-Duplicate, CMS Check & Voting', () => {
  it('enforces login, detects existing CMS posts & duplicates, sends Telegram, and tracks votes', async () => {
    const requestRows: Array<Record<string, unknown>> = [];
    const voteRows: Array<{ request_id: number; account_key: string; vote: number }> = [];
    const publishedPosts = [
      {
        id: 7,
        tmdb_id: 157336,
        media_type: 'movie',
        title: 'Interstellar',
        slug: 'interstellar',
        thumbnail_url: 'https://image.tmdb.org/t/p/w342/interstellar.jpg',
        release_year: '2014',
        vote_average: 8.6,
      },
    ];
    let nextReqId = 1;

    const mockReqDb = {
      async batch(stmts: Array<{ run?: () => Promise<unknown> }>) {
        for (const s of stmts) {
          if (s.run) await s.run();
        }
        return [];
      },
      prepare(sql: string) {
        let bound: unknown[] = [];
        const stmt = {
          bind(...args: unknown[]) {
            bound = args;
            return stmt;
          },
          async all<T>() {
            if (sql.includes('FROM content_requests r')) {
              const viewerKey = String(bound[0] ?? '');
              const items = requestRows.map((r) => {
                const v = voteRows.find(
                  (vr) => vr.request_id === r.id && vr.account_key === viewerKey
                );
                return {
                  ...r,
                  user_vote: v ? v.vote : 0,
                  available_post_slug: null,
                  available_tmdb_id: null,
                  available_media_type: null,
                };
              });
              return { results: items as T[] };
            }
            return { results: [] as T[] };
          },
          async first<T>() {
            if (sql.includes('FROM posts') && sql.includes('tmdb_id = ?')) {
              const [, tmdbId, mediaType] = bound;
              const hit = publishedPosts.find(
                (p) => p.tmdb_id === tmdbId && p.media_type === mediaType
              );
              return (hit ?? null) as T | null;
            }
            if (sql.includes('FROM posts') && sql.includes('LOWER(TRIM(title)) = ?')) {
              const [, normTitle] = bound;
              const hit = publishedPosts.find((p) => p.title.toLowerCase() === normTitle);
              return (hit ?? null) as T | null;
            }
            if (sql.includes('FROM content_requests r') && sql.includes('r.tmdb_id = ?')) {
              const [viewerKey, tmdbId, mediaType] = bound;
              const dup = requestRows.find(
                (r) => r.tmdb_id === tmdbId && r.media_type === mediaType
              );
              if (!dup) return null;
              const v = voteRows.find(
                (vr) => vr.request_id === dup.id && vr.account_key === viewerKey
              );
              return { ...dup, user_vote: v ? v.vote : 0 } as T;
            }
            if (sql.includes('FROM content_requests r') && sql.includes('r.normalized_title = ?')) {
              const [viewerKey, normTitle] = bound;
              const dup = requestRows.find((r) => r.normalized_title === normTitle);
              if (!dup) return null;
              const v = voteRows.find(
                (vr) => vr.request_id === dup.id && vr.account_key === viewerKey
              );
              return { ...dup, user_vote: v ? v.vote : 0 } as T;
            }
            if (sql.includes('INSERT INTO content_requests')) {
              const row = {
                id: nextReqId++,
                account_key: bound[0],
                requester_username: bound[1],
                tmdb_id: bound[2],
                media_type: bound[3],
                title: bound[4],
                normalized_title: bound[5],
                release_year: bound[6],
                poster_url: bound[7],
                backdrop_url: bound[8],
                vote_average: bound[9],
                notes: bound[10],
                status: 'pending',
                upvotes: 1,
                downvotes: 0,
                score: 1,
                created_at: bound[11],
                updated_at: bound[12],
              };
              requestRows.push(row);
              return row as T;
            }
            if (sql.includes('SELECT id FROM content_requests WHERE id = ?')) {
              const found = requestRows.find((r) => r.id === bound[0]);
              return (found ? { id: found.id } : null) as T | null;
            }
            if (sql.includes('UPDATE content_requests')) {
              const reqId = Number(bound[5]);
              const target = requestRows.find((r) => r.id === reqId);
              if (!target) return null;
              const up = voteRows.filter((v) => v.request_id === reqId && v.vote === 1).length;
              const down = voteRows.filter((v) => v.request_id === reqId && v.vote === -1).length;
              target.upvotes = up;
              target.downvotes = down;
              target.score = up - down;
              return { id: reqId, upvotes: up, downvotes: down, score: up - down } as T;
            }
            return null;
          },
          async run() {
            if (sql.includes('INSERT INTO content_request_votes')) {
              const reqId = Number(bound[0]);
              const accKey = String(bound[1]);
              const vote = Number(bound[2]);
              const idx = voteRows.findIndex(
                (v) => v.request_id === reqId && v.account_key === accKey
              );
              if (idx >= 0) voteRows[idx].vote = vote;
              else voteRows.push({ request_id: reqId, account_key: accKey, vote });
            }
            if (
              sql.includes(
                'DELETE FROM content_request_votes WHERE request_id = ? AND account_key = ?'
              )
            ) {
              const reqId = Number(bound[0]);
              const accKey = String(bound[1]);
              const idx = voteRows.findIndex(
                (v) => v.request_id === reqId && v.account_key === accKey
              );
              if (idx >= 0) voteRows.splice(idx, 1);
            }
            return { success: true, meta: { changes: 1 } };
          },
        };
        return stmt;
      },
    } as unknown as D1Database;

    const reqEnv: Env = {
      DB: mockReqDb,
      JWT_SECRET: 'demo-jwt-secret-32-characters-minimum',
      TELEGRAM_BOT_TOKEN: '123456:TEST-BOT-TOKEN',
      TELEGRAM_CHAT_ID: '1487943213',
    };

    // 1. Unauthenticated submission must be rejected with 401 AUTH_REQUIRED
    const unauthRes = await app.request(
      '/api/requests',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Arcane Season 2', media_type: 'tv' }),
      },
      reqEnv
    );
    expect(unauthRes.status).toBe(401);

    const { token: user1Token } = await signJwt('101', reqEnv.JWT_SECRET!, 3600, {
      role: 'user',
      username: 'budi',
    });
    const { token: user2Token } = await signJwt('202', reqEnv.JWT_SECRET!, 3600, {
      role: 'user',
      username: 'siti',
    });

    // 2. Requesting a movie already in CMS returns 409 ALREADY_IN_CMS with existingPost
    const cmsHitRes = await app.request(
      '/api/requests',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${user1Token}`,
        },
        body: JSON.stringify({
          title: 'Interstellar',
          media_type: 'movie',
          tmdb_id: 157336,
          release_year: '2014',
        }),
      },
      reqEnv
    );
    expect(cmsHitRes.status).toBe(409);
    const cmsHitJson = (await cmsHitRes.json()) as {
      ok: boolean;
      code: string;
      existingPost?: { slug: string; tmdb_id: number };
    };
    expect(cmsHitJson.code).toBe('ALREADY_IN_CMS');
    expect(cmsHitJson.existingPost?.slug).toBe('interstellar');

    // 3. Valid new request persists in D1, starts at 1 upvote, and sends Telegram notification
    const origFetch = globalThis.fetch;
    let capturedUrl = '';
    let capturedBody: Record<string, unknown> | null = null;

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = typeof input === 'string' ? input : input.toString();
      capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      return new Response(JSON.stringify({ ok: true, result: { message_id: 99 } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    let createdId = 0;
    try {
      const okRes = await app.request(
        '/api/requests',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${user1Token}`,
          },
          body: JSON.stringify({
            title: 'Arcane <Season 2>',
            media_type: 'tv',
            tmdb_id: 94605,
            release_year: '2024',
            notes: 'Sub Indo BluRay',
          }),
        },
        reqEnv
      );
      expect(okRes.status).toBe(201);
      const json = (await okRes.json()) as {
        ok: boolean;
        item: { id: number; upvotes: number; user_vote: number };
      };
      expect(json.ok).toBe(true);
      expect(json.item.upvotes).toBe(1);
      expect(json.item.user_vote).toBe(1);
      createdId = json.item.id;

      expect(capturedUrl).toBe('https://api.telegram.org/bot123456:TEST-BOT-TOKEN/sendMessage');
      expect(capturedBody?.chat_id).toBe('1487943213');
      expect(String(capturedBody?.text)).toContain('Arcane &lt;Season 2&gt;');
      expect(String(capturedBody?.text)).toContain('@budi');
      expect(String(capturedBody?.text)).toContain('Sub Indo BluRay');
    } finally {
      globalThis.fetch = origFetch;
    }

    // 4. Duplicate request by User 2 is blocked with 409 DUPLICATE_REQUEST
    const dupRes = await app.request(
      '/api/requests',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${user2Token}`,
        },
        body: JSON.stringify({
          title: 'Arcane <Season 2>',
          media_type: 'tv',
          tmdb_id: 94605,
          release_year: '2024',
        }),
      },
      reqEnv
    );
    expect(dupRes.status).toBe(409);
    const dupJson = (await dupRes.json()) as { code: string; existingRequest?: { id: number } };
    expect(dupJson.code).toBe('DUPLICATE_REQUEST');
    expect(dupJson.existingRequest?.id).toBe(createdId);

    // 5. User 2 upvotes instead -> upvotes becomes 2, score becomes 2
    const voteUpRes = await app.request(
      `/api/requests/${createdId}/vote`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${user2Token}`,
        },
        body: JSON.stringify({ vote: 1 }),
      },
      reqEnv
    );
    expect(voteUpRes.status).toBe(200);
    const voteUpJson = (await voteUpRes.json()) as {
      upvotes: number;
      downvotes: number;
      score: number;
      user_vote: number;
    };
    expect(voteUpJson.upvotes).toBe(2);
    expect(voteUpJson.downvotes).toBe(0);
    expect(voteUpJson.score).toBe(2);
    expect(voteUpJson.user_vote).toBe(1);

    // 6. User 2 switches to downvote -> upvotes=1, downvotes=1, score=0
    const voteDownRes = await app.request(
      `/api/requests/${createdId}/vote`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${user2Token}`,
        },
        body: JSON.stringify({ vote: -1 }),
      },
      reqEnv
    );
    expect(voteDownRes.status).toBe(200);
    const voteDownJson = (await voteDownRes.json()) as {
      upvotes: number;
      downvotes: number;
      score: number;
      user_vote: number;
    };
    expect(voteDownJson.upvotes).toBe(1);
    expect(voteDownJson.downvotes).toBe(1);
    expect(voteDownJson.score).toBe(0);
    expect(voteDownJson.user_vote).toBe(-1);
  });

  it('automatically removes already-posted and CMS-existing requests from /api/requests and on post publish', async () => {
    const requestRows: Array<{
      id: number;
      account_key: string;
      requester_username: string;
      tmdb_id: number | null;
      media_type: 'movie' | 'tv';
      title: string;
      normalized_title: string;
      release_year: string | null;
      poster_url: string | null;
      backdrop_url: string | null;
      vote_average: number | null;
      notes: string | null;
      status: 'pending' | 'approved' | 'added' | 'rejected';
      upvotes: number;
      downvotes: number;
      score: number;
      created_at: string;
      updated_at: string;
    }> = [
      {
        id: 1,
        account_key: 'user:1',
        requester_username: 'budi',
        tmdb_id: 157336,
        media_type: 'movie',
        title: 'Interstellar',
        normalized_title: 'interstellar',
        release_year: '2014',
        poster_url: null,
        backdrop_url: null,
        vote_average: 8.6,
        notes: null,
        status: 'pending',
        upvotes: 4,
        downvotes: 0,
        score: 4,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 2,
        account_key: 'user:2',
        requester_username: 'siti',
        tmdb_id: null,
        media_type: 'movie',
        title: 'Already Marked Added',
        normalized_title: 'already marked added',
        release_year: '2023',
        poster_url: null,
        backdrop_url: null,
        vote_average: null,
        notes: null,
        status: 'added',
        upvotes: 2,
        downvotes: 0,
        score: 2,
        created_at: '2026-01-02T00:00:00.000Z',
        updated_at: '2026-01-02T00:00:00.000Z',
      },
      {
        id: 3,
        account_key: 'user:3',
        requester_username: 'andi',
        tmdb_id: 94605,
        media_type: 'tv',
        title: 'Arcane',
        normalized_title: 'arcane',
        release_year: '2021',
        poster_url: null,
        backdrop_url: null,
        vote_average: 8.7,
        notes: null,
        status: 'pending',
        upvotes: 5,
        downvotes: 0,
        score: 5,
        created_at: '2026-01-03T00:00:00.000Z',
        updated_at: '2026-01-03T00:00:00.000Z',
      },
    ];
    const voteRows: Array<{ request_id: number; account_key: string; vote: number }> = [
      { request_id: 1, account_key: 'user:1', vote: 1 },
      { request_id: 2, account_key: 'user:2', vote: 1 },
      { request_id: 3, account_key: 'user:3', vote: 1 },
    ];
    const postsTable: Array<{
      id: number;
      tmdb_id: number;
      media_type: 'movie' | 'tv';
      title: string;
      slug: string;
      release_year: string | null;
      status: 'published' | 'draft';
      published_at: string;
    }> = [
      {
        id: 7,
        tmdb_id: 157336,
        media_type: 'movie',
        title: 'Interstellar',
        slug: 'interstellar',
        release_year: '2014',
        status: 'published',
        published_at: '2025-01-01T00:00:00.000Z',
      },
    ];

    const matchesPublishedPost = (req: (typeof requestRows)[number]) =>
      postsTable.some(
        (p) =>
          p.status === 'published' &&
          ((req.tmdb_id !== null && p.tmdb_id === req.tmdb_id && p.media_type === req.media_type) ||
            (p.title.trim().toLowerCase() === req.normalized_title &&
              (!req.release_year || !p.release_year || p.release_year === req.release_year)))
      );

    const mockDb = {
      async batch(stmts: Array<{ run?: () => Promise<unknown> }>) {
        for (const s of stmts) {
          if (s.run) await s.run();
        }
        return [];
      },
      prepare(sql: string) {
        let bound: unknown[] = [];
        const stmt = {
          bind(...args: unknown[]) {
            bound = args;
            return stmt;
          },
          async all<T>() {
            if (
              sql.includes('SELECT id FROM content_requests') &&
              sql.includes("status = 'added'")
            ) {
              const ids = requestRows
                .filter((r) => r.status === 'added' || matchesPublishedPost(r))
                .map((r) => ({ id: r.id }));
              return { results: ids as T[] };
            }
            if (
              sql.includes('SELECT id FROM content_requests') &&
              sql.includes('tmdb_id = ? AND media_type = ?')
            ) {
              const [tmdbId, mediaType, normTitle, releaseYear] = bound;
              const ids = requestRows
                .filter(
                  (r) =>
                    (r.tmdb_id !== null && r.tmdb_id === tmdbId && r.media_type === mediaType) ||
                    (r.normalized_title === normTitle &&
                      (!releaseYear || !r.release_year || r.release_year === releaseYear))
                )
                .map((r) => ({ id: r.id }));
              return { results: ids as T[] };
            }
            if (sql.includes('FROM content_requests r')) {
              const viewerKey = String(bound[0] ?? '');
              const items = requestRows
                .filter((r) => r.status !== 'added' && !matchesPublishedPost(r))
                .map((r) => {
                  const v = voteRows.find(
                    (vr) => vr.request_id === r.id && vr.account_key === viewerKey
                  );
                  return {
                    ...r,
                    user_vote: v ? v.vote : 0,
                    available_post_slug: null,
                    available_tmdb_id: null,
                    available_media_type: null,
                  };
                });
              return { results: items as T[] };
            }
            return { results: [] as T[] };
          },
          async first<T>() {
            if (sql.includes('SELECT id FROM posts WHERE slug = ?')) {
              return null;
            }
            if (sql.includes('INSERT INTO posts')) {
              const inserted = {
                id: 8,
                tmdb_id: Number(bound[0]),
                media_type: bound[1] as 'movie' | 'tv',
                title: String(bound[2]),
                slug: String(bound[3]),
                release_year: (bound[12] as string | null) ?? null,
                status: bound[18] as 'published' | 'draft',
                published_at: String(bound[19]),
              };
              postsTable.push(inserted);
              return inserted as T;
            }
            return null;
          },
          async run() {
            if (sql.includes('DELETE FROM content_request_votes WHERE request_id IN')) {
              const idSet = new Set(bound.map((x) => Number(x)));
              for (let i = voteRows.length - 1; i >= 0; i--) {
                if (idSet.has(voteRows[i].request_id)) voteRows.splice(i, 1);
              }
            }
            if (sql.includes('DELETE FROM content_requests WHERE id IN')) {
              const idSet = new Set(bound.map((x) => Number(x)));
              for (let i = requestRows.length - 1; i >= 0; i--) {
                if (idSet.has(requestRows[i].id)) requestRows.splice(i, 1);
              }
            }
            return { success: true, meta: { changes: 1 } };
          },
        };
        return stmt;
      },
    } as unknown as D1Database;

    const testEnv: Env = {
      DB: mockDb,
      JWT_SECRET: 'demo-jwt-secret-32-characters-minimum',
      ADMIN_USERNAME: 'admin',
      ADMIN_PASSWORD: 'demo-admin-password',
    };

    // 1. GET /api/requests prunes Interstellar (in CMS) & status='added', leaving only Arcane
    const listRes = await app.request('/api/requests', {}, testEnv);
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as { items: Array<{ id: number; title: string }> };
    expect(listJson.items.map((x) => x.title)).toEqual(['Arcane']);
    expect(requestRows.map((x) => x.id)).toEqual([3]);
    expect(voteRows.map((x) => x.request_id)).toEqual([3]);

    // 2. Admin publishes Arcane via POST /api/admin/posts -> Arcane request is deleted immediately
    const { token: adminToken } = await signJwt('admin', testEnv.JWT_SECRET!, 3600, {
      role: 'admin',
      username: 'admin',
    });
    const createPostRes = await app.request(
      '/api/admin/posts',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          tmdb_id: 94605,
          media_type: 'tv',
          title: 'Arcane',
          slug: 'arcane',
          video_url: 'https://cdn.example.com/arcane-s1e1.mp4',
          thumbnail_url: 'https://image.tmdb.org/t/p/w500/arcane.jpg',
          release_year: '2021',
          status: 'published',
          published_at: '2025-02-01T00:00:00.000Z',
        }),
      },
      testEnv
    );
    expect(createPostRes.status).toBe(201);
    expect(requestRows).toHaveLength(0);
    expect(voteRows).toHaveLength(0);
  });
});

describe('Performance & Resilience Guards (/api/tmdb, /api/home, getFallbackDetail)', () => {
  const baseEnv: Env = {
    ADMIN_USERNAME: 'admin',
    ADMIN_PASSWORD: 'demo-admin-password',
    JWT_SECRET: 'demo-jwt-secret-32-characters-minimum',
  };

  it('rejects disallowed /api/tmdb paths and handles missing TMDB key cleanly', async () => {
    const blocked = await app.request('/api/tmdb/account/999', {}, baseEnv);
    expect(blocked.status).toBe(400);

    const traversal = await app.request('/api/tmdb/movie/..%2Faccount', {}, baseEnv);
    expect(traversal.status).toBe(400);

    const noKey = await app.request('/api/tmdb/trending/all/day', {}, baseEnv);
    expect(noKey.status).toBe(503);
  });

  it('returns 503 on /api/home when D1 binding is absent', async () => {
    const res = await app.request('/api/home', {}, baseEnv);
    expect(res.status).toBe(503);
  });

  it('keeps demo fallback details for curated IDs without leaking Interstellar to unknown CMS IDs', () => {
    const demo = getFallbackDetail('movie', 157336);
    expect(demo.title).toBe('Interstellar');
    expect(demo.overview.length).toBeGreaterThan(10);

    const unknown = getFallbackDetail('movie', 299534);
    expect(unknown.title).toBe('TMDB #299534');
    expect(unknown.overview).toBe('');
    expect(unknown.genres).toEqual([]);
    expect(unknown.runtimeMinutes).toBeNull();
    expect(unknown.trailerUrl).toBeNull();
    expect(unknown.recommendations.length).toBeGreaterThan(0);
  });

  it('supports media_type tabs, pagination, search by tmdb_id, and stats on GET /api/admin/posts', async () => {
    const samplePosts = [
      { id: 1, tmdb_id: 157336, media_type: 'movie', title: 'Interstellar', status: 'published' },
      { id: 2, tmdb_id: 1034541, media_type: 'movie', title: 'Terrifier 3', status: 'published' },
      { id: 3, tmdb_id: 94605, media_type: 'tv', title: 'Arcane', status: 'draft' },
    ];

    const mockPostsDb = {
      prepare(sql: string) {
        let bound: unknown[] = [];
        return {
          bind(...args: unknown[]) {
            bound = args;
            return this;
          },
          async all<T>() {
            let filtered = [...samplePosts];
            let argIdx = 0;
            if (sql.includes('media_type = ?')) {
              const mt = bound[argIdx++];
              filtered = filtered.filter((p) => p.media_type === mt);
            }
            if (sql.includes('status = ?')) {
              const st = bound[argIdx++];
              filtered = filtered.filter((p) => p.status === st);
            }
            if (sql.includes('title LIKE ?')) {
              const q = String(bound[argIdx]).replace(/%/g, '').toLowerCase();
              argIdx += 2;
              filtered = filtered.filter(
                (p) => p.title.toLowerCase().includes(q) || String(p.tmdb_id).includes(q)
              );
            }
            const limit = Number(bound[argIdx++]);
            const offset = Number(bound[argIdx++]);
            return { results: filtered.slice(offset, offset + limit) as T[] };
          },
          async first<T>() {
            if (sql.includes('total_movies')) {
              return {
                total_all: samplePosts.length,
                total_movies: samplePosts.filter((p) => p.media_type === 'movie').length,
                total_tv: samplePosts.filter((p) => p.media_type === 'tv').length,
                total_published: samplePosts.filter((p) => p.status === 'published').length,
                total_draft: samplePosts.filter((p) => p.status === 'draft').length,
              } as T;
            }
            let filtered = [...samplePosts];
            let argIdx = 0;
            if (sql.includes('media_type = ?')) {
              const mt = bound[argIdx++];
              filtered = filtered.filter((p) => p.media_type === mt);
            }
            if (sql.includes('status = ?')) {
              const st = bound[argIdx++];
              filtered = filtered.filter((p) => p.status === st);
            }
            if (sql.includes('title LIKE ?')) {
              const q = String(bound[argIdx]).replace(/%/g, '').toLowerCase();
              filtered = filtered.filter(
                (p) => p.title.toLowerCase().includes(q) || String(p.tmdb_id).includes(q)
              );
            }
            return { total: filtered.length } as T;
          },
        };
      },
    } as unknown as D1Database;

    const { token } = await signJwt('admin', baseEnv.JWT_SECRET!, 3600, {
      role: 'admin',
      username: 'admin',
    });

    const tvRes = await app.request(
      '/api/admin/posts?media_type=tv&page=1&limit=2',
      { headers: { Authorization: `Bearer ${token}` } },
      { ...baseEnv, DB: mockPostsDb }
    );
    expect(tvRes.status).toBe(200);
    const tvJson = (await tvRes.json()) as {
      items: { title: string }[];
      total: number;
      totalPages: number;
      stats: { totalAll: number; totalMovies: number; totalTv: number };
    };
    expect(tvJson.items.map((i) => i.title)).toEqual(['Arcane']);
    expect(tvJson.total).toBe(1);
    expect(tvJson.totalPages).toBe(1);
    expect(tvJson.stats).toMatchObject({ totalAll: 3, totalMovies: 2, totalTv: 1 });

    const moviePageRes = await app.request(
      '/api/admin/posts?media_type=movie&page=1&limit=1',
      { headers: { Authorization: `Bearer ${token}` } },
      { ...baseEnv, DB: mockPostsDb }
    );
    const moviePageJson = (await moviePageRes.json()) as {
      items: { title: string }[];
      total: number;
      totalPages: number;
    };
    expect(moviePageJson.items.length).toBe(1);
    expect(moviePageJson.total).toBe(2);
    expect(moviePageJson.totalPages).toBe(2);
  });

  it('returns indonesianMovies in GET /api/home and supports lang filter on GET /api/posts', async () => {
    const samplePosts = [
      {
        id: 10,
        tmdb_id: 1229742,
        media_type: 'movie',
        title: 'Agak Laen',
        slug: 'agak-laen',
        original_language: 'id',
        is_featured: 1,
        is_trending: 1,
        status: 'published',
        published_at: '2026-05-01T00:00:00.000Z',
      },
      {
        id: 11,
        tmdb_id: 157336,
        media_type: 'movie',
        title: 'Interstellar',
        slug: 'interstellar',
        original_language: 'en',
        is_featured: 0,
        is_trending: 0,
        status: 'published',
        published_at: '2026-04-01T00:00:00.000Z',
      },
      {
        id: 12,
        tmdb_id: 94605,
        media_type: 'tv',
        title: 'Gadis Kretek',
        slug: 'gadis-kretek',
        original_language: 'id',
        is_featured: 0,
        is_trending: 0,
        status: 'published',
        published_at: '2026-03-01T00:00:00.000Z',
      },
    ];

    const mockDb = {
      prepare(sql: string) {
        let bound: unknown[] = [];
        return {
          bind(...args: unknown[]) {
            bound = args;
            return this;
          },
          async all<T>() {
            let filtered = [...samplePosts];
            if (sql.includes('is_featured = 1')) {
              filtered = filtered.filter((p) => p.is_featured === 1);
            }
            if (sql.includes('is_trending = 1')) {
              filtered = filtered.filter((p) => p.is_trending === 1);
            }
            if (sql.includes("media_type = 'movie'")) {
              filtered = filtered.filter((p) => p.media_type === 'movie');
            } else if (sql.includes("media_type = 'tv'")) {
              filtered = filtered.filter((p) => p.media_type === 'tv');
            } else if (sql.includes('media_type = ?')) {
              const mt = bound.find((arg) => arg === 'movie' || arg === 'tv');
              filtered = filtered.filter((p) => p.media_type === mt);
            }
            if (sql.includes("LOWER(COALESCE(original_language, '')) = 'id'")) {
              filtered = filtered.filter((p) => p.original_language === 'id');
            } else if (sql.includes("LOWER(COALESCE(original_language, '')) = ?")) {
              const lang = bound.find((arg) => arg === 'id' || arg === 'en');
              filtered = filtered.filter((p) => p.original_language === lang);
            }
            return { results: filtered as T[] };
          },
          async first<T>() {
            let filtered = [...samplePosts];
            if (sql.includes("LOWER(COALESCE(original_language, '')) = ?")) {
              const lang = bound.find((arg) => arg === 'id' || arg === 'en');
              filtered = filtered.filter((p) => p.original_language === lang);
            }
            return { total: filtered.length } as T;
          },
        };
      },
      async batch(stmts: { all: () => Promise<{ results: unknown[] }> }[]) {
        return Promise.all(stmts.map((s) => s.all()));
      },
    } as unknown as D1Database;

    const homeRes = await app.request('/api/home', {}, { ...baseEnv, DB: mockDb });
    expect(homeRes.status).toBe(200);
    const homeJson = (await homeRes.json()) as {
      indonesianMovies: { title: string; media_type: string; original_language: string }[];
    };
    expect(homeJson.indonesianMovies).toHaveLength(1);
    expect(homeJson.indonesianMovies[0].title).toBe('Agak Laen');

    const postsRes = await app.request(
      '/api/posts?media_type=movie&lang=id',
      {},
      { ...baseEnv, DB: mockDb }
    );
    expect(postsRes.status).toBe(200);
    const postsJson = (await postsRes.json()) as { items: { title: string }[] };
    expect(postsJson.items.map((p) => p.title)).toEqual(['Agak Laen']);
  });

  it('preserves published_at, updated_at, and edited_at on PUT /api/admin/posts/:id when nothing changed', async () => {
    const { token } = await signJwt('admin', baseEnv.JWT_SECRET!, 3600, {
      role: 'admin',
      username: 'admin',
    });

    const storedPost = {
      id: 42,
      tmdb_id: 27205,
      media_type: 'movie',
      title: 'Inception',
      slug: 'inception',
      video_url: 'https://cdn.example.com/inception.mp4',
      video_servers: JSON.stringify(['https://cdn2.example.com/inception.mp4']),
      thumbnail_url: 'https://image.tmdb.org/t/p/w342/poster.jpg',
      backdrop_url: 'https://image.tmdb.org/t/p/w1280/backdrop.jpg',
      quality_label: 'WEB-DL',
      release_type: 'WEB-DL',
      resolution: '1080p',
      series_status: null,
      release_year: '2010',
      original_language: 'en',
      vote_average: 8.4,
      markdown_content: 'Catatan film',
      is_featured: 1,
      is_trending: 0,
      status: 'published',
      published_at: '2026-11-28T05:00:00.000Z',
      updated_at: '2026-11-28T05:00:00.000Z',
      edited_at: null as string | null,
    };

    let updateCalls = 0;
    const mockDb = {
      prepare(sql: string) {
        let bound: unknown[] = [];
        return {
          bind(...args: unknown[]) {
            bound = args;
            return this;
          },
          async first<T>() {
            if (sql.includes('FROM posts WHERE id = ?')) {
              return (Number(bound[0]) === storedPost.id ? { ...storedPost } : null) as T | null;
            }
            if (sql.includes('SELECT id FROM posts WHERE slug = ?')) {
              return null as T | null;
            }
            if (sql.includes('UPDATE posts SET')) {
              updateCalls++;
              storedPost.title = String(bound[2]);
              storedPost.published_at = String(bound[19]);
              storedPost.updated_at = String(bound[20]);
              storedPost.edited_at = String(bound[21]);
              return { ...storedPost } as T;
            }
            return null as T | null;
          },
          async run() {
            return { success: true };
          },
          async all<T>() {
            return { results: [] as T[] };
          },
        };
      },
    } as unknown as D1Database;

    const basePayload = {
      tmdb_id: 27205,
      media_type: 'movie',
      title: 'Inception',
      slug: 'inception',
      video_url: 'https://cdn.example.com/inception.mp4',
      video_servers: ['https://cdn2.example.com/inception.mp4'],
      thumbnail_url: 'https://image.tmdb.org/t/p/w342/poster.jpg',
      backdrop_url: 'https://image.tmdb.org/t/p/w1280/backdrop.jpg',
      release_type: 'WEB-DL',
      quality_label: 'WEB-DL',
      series_status: null,
      release_year: '2010',
      original_language: 'en',
      vote_average: 8.4,
      markdown_content: 'Catatan film',
      is_featured: true,
      is_trending: false,
      status: 'published',
      published_at: '2026-11-28T05:00:00.000Z',
    };

    // 1. Save with identical values -> unchanged: true, 0 DB UPDATEs, timestamps untouched
    const sameRes = await app.request(
      '/api/admin/posts/42',
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(basePayload),
      },
      { ...baseEnv, DB: mockDb }
    );
    expect(sameRes.status).toBe(200);
    const sameJson = (await sameRes.json()) as {
      unchanged: boolean;
      post: { published_at: string; updated_at: string; edited_at: string | null };
    };
    expect(sameJson.unchanged).toBe(true);
    expect(updateCalls).toBe(0);
    expect(sameJson.post.published_at).toBe('2026-11-28T05:00:00.000Z');
    expect(sameJson.post.updated_at).toBe('2026-11-28T05:00:00.000Z');
    expect(sameJson.post.edited_at).toBeNull();

    // 2. Save with an actual change -> unchanged: false, DB UPDATE runs, edited_at populated
    const changedRes = await app.request(
      '/api/admin/posts/42',
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ...basePayload, title: 'Inception (Director Cut)' }),
      },
      { ...baseEnv, DB: mockDb }
    );
    expect(changedRes.status).toBe(200);
    const changedJson = (await changedRes.json()) as {
      unchanged: boolean;
      post: { title: string; published_at: string; updated_at: string; edited_at: string | null };
    };
    expect(changedJson.unchanged).toBe(false);
    expect(updateCalls).toBe(1);
    expect(changedJson.post.title).toBe('Inception (Director Cut)');
    expect(changedJson.post.published_at).toBe('2026-11-28T05:00:00.000Z');
    expect(changedJson.post.edited_at).toBeTruthy();
    expect(changedJson.post.updated_at).toBe(changedJson.post.edited_at);
  });

  it('supports highlight (featured/trending), language filter, and sorting on GET /api/admin/posts', async () => {
    const samplePosts = [
      {
        id: 1,
        tmdb_id: 101,
        media_type: 'movie',
        title: 'Zeta Movie',
        status: 'published',
        original_language: 'id',
        is_featured: 1,
        is_trending: 0,
        vote_average: 7.2,
        release_year: '2024',
        published_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 2,
        tmdb_id: 102,
        media_type: 'movie',
        title: 'Alpha Movie',
        status: 'published',
        original_language: 'en',
        is_featured: 1,
        is_trending: 1,
        vote_average: 9.1,
        release_year: '2025',
        published_at: '2026-02-01T00:00:00.000Z',
        updated_at: '2026-02-01T00:00:00.000Z',
      },
      {
        id: 3,
        tmdb_id: 103,
        media_type: 'tv',
        title: 'Korean Drama',
        status: 'published',
        original_language: 'ko',
        is_featured: 0,
        is_trending: 1,
        vote_average: 8.5,
        release_year: '2026',
        published_at: '2026-03-01T00:00:00.000Z',
        updated_at: '2026-03-01T00:00:00.000Z',
      },
      {
        id: 4,
        tmdb_id: 104,
        media_type: 'movie',
        title: 'No Lang Film',
        status: 'draft',
        original_language: null as string | null,
        is_featured: 0,
        is_trending: 0,
        vote_average: 6.0,
        release_year: '2022',
        published_at: '2026-04-01T00:00:00.000Z',
        updated_at: '2026-04-01T00:00:00.000Z',
      },
    ];

    const filterRows = (sql: string, bound: unknown[]) => {
      let rows = [...samplePosts];
      let argIdx = 0;
      if (sql.includes('media_type = ?')) {
        const mt = bound[argIdx++];
        rows = rows.filter((p) => p.media_type === mt);
      }
      if (sql.includes('status = ?')) {
        const st = bound[argIdx++];
        rows = rows.filter((p) => p.status === st);
      }
      if (sql.includes('(is_featured = 1 AND is_trending = 1)')) {
        rows = rows.filter((p) => p.is_featured === 1 && p.is_trending === 1);
      } else if (sql.includes('is_featured = 1')) {
        rows = rows.filter((p) => p.is_featured === 1);
      } else if (sql.includes('is_trending = 1')) {
        rows = rows.filter((p) => p.is_trending === 1);
      }
      if (sql.includes("original_language IS NULL OR TRIM(original_language) = ''")) {
        rows = rows.filter((p) => !p.original_language || !p.original_language.trim());
      } else if (sql.includes("LOWER(TRIM(COALESCE(original_language, ''))) = ?")) {
        const lang = String(bound[argIdx++] ?? '').toLowerCase();
        rows = rows.filter((p) => (p.original_language ?? '').trim().toLowerCase() === lang);
      }
      if (sql.includes('ORDER BY COALESCE(vote_average, -1) DESC')) {
        rows.sort((a, b) => (b.vote_average ?? -1) - (a.vote_average ?? -1));
      } else if (sql.includes('ORDER BY LOWER(title) ASC')) {
        rows.sort((a, b) => a.title.toLowerCase().localeCompare(b.title.toLowerCase()));
      } else if (sql.includes('ORDER BY is_featured DESC, is_trending DESC')) {
        rows.sort(
          (a, b) =>
            b.is_featured - a.is_featured ||
            b.is_trending - a.is_trending ||
            b.updated_at.localeCompare(a.updated_at)
        );
      } else {
        rows.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      }
      return { rows, nextArgIdx: argIdx };
    };

    const mockDb = {
      prepare(sql: string) {
        let bound: unknown[] = [];
        return {
          bind(...args: unknown[]) {
            bound = args;
            return this;
          },
          async all<T>() {
            if (sql.includes('GROUP BY LOWER(TRIM(original_language))')) {
              const counts = new Map<string, number>();
              for (const p of samplePosts) {
                const code = p.original_language?.trim().toLowerCase();
                if (code) counts.set(code, (counts.get(code) ?? 0) + 1);
              }
              return {
                results: Array.from(counts.entries()).map(([code, count]) => ({
                  code,
                  count,
                })) as T[],
              };
            }
            const { rows, nextArgIdx } = filterRows(sql, bound);
            const limit = Number(bound[nextArgIdx] ?? 12);
            const offset = Number(bound[nextArgIdx + 1] ?? 0);
            return { results: rows.slice(offset, offset + limit) as T[] };
          },
          async first<T>() {
            if (sql.includes('total_featured')) {
              return {
                total_all: samplePosts.length,
                total_movies: samplePosts.filter((p) => p.media_type === 'movie').length,
                total_tv: samplePosts.filter((p) => p.media_type === 'tv').length,
                total_published: samplePosts.filter((p) => p.status === 'published').length,
                total_draft: samplePosts.filter((p) => p.status === 'draft').length,
                total_featured: samplePosts.filter((p) => p.is_featured === 1).length,
                total_trending: samplePosts.filter((p) => p.is_trending === 1).length,
                total_featured_and_trending: samplePosts.filter(
                  (p) => p.is_featured === 1 && p.is_trending === 1
                ).length,
                total_missing_language: samplePosts.filter((p) => !p.original_language).length,
              } as T;
            }
            const { rows } = filterRows(sql, bound);
            return { total: rows.length } as T;
          },
        };
      },
    } as unknown as D1Database;

    const { token } = await signJwt('admin', baseEnv.JWT_SECRET!, 3600, {
      role: 'admin',
      username: 'admin',
    });

    const featuredRes = await app.request(
      '/api/admin/posts?highlight=featured&sort=rating_desc',
      { headers: { Authorization: `Bearer ${token}` } },
      { ...baseEnv, DB: mockDb }
    );
    expect(featuredRes.status).toBe(200);
    const featuredJson = (await featuredRes.json()) as {
      items: { title: string }[];
      limits: { featured: number; trending: number };
      languages: { code: string; count: number }[];
      stats: {
        totalFeatured: number;
        totalTrending: number;
        totalFeaturedAndTrending: number;
        totalMissingLanguage: number;
      };
    };
    expect(featuredJson.items.map((p) => p.title)).toEqual(['Alpha Movie', 'Zeta Movie']);
    expect(featuredJson.limits).toEqual({ featured: 12, trending: 20 });
    expect(featuredJson.stats.totalFeatured).toBe(2);
    expect(featuredJson.stats.totalTrending).toBe(2);
    expect(featuredJson.stats.totalFeaturedAndTrending).toBe(1);
    expect(featuredJson.stats.totalMissingLanguage).toBe(1);
    expect(featuredJson.languages.map((l) => l.code).sort()).toEqual(['en', 'id', 'ko']);

    const langRes = await app.request(
      '/api/admin/posts?lang=ko&highlight=trending',
      { headers: { Authorization: `Bearer ${token}` } },
      { ...baseEnv, DB: mockDb }
    );
    expect(langRes.status).toBe(200);
    const langJson = (await langRes.json()) as { items: { title: string }[] };
    expect(langJson.items.map((p) => p.title)).toEqual(['Korean Drama']);

    const titleSortRes = await app.request(
      '/api/admin/posts?sort=title_asc',
      { headers: { Authorization: `Bearer ${token}` } },
      { ...baseEnv, DB: mockDb }
    );
    const titleSortJson = (await titleSortRes.json()) as { items: { title: string }[] };
    expect(titleSortJson.items.map((p) => p.title)).toEqual([
      'Alpha Movie',
      'Korean Drama',
      'No Lang Film',
      'Zeta Movie',
    ]);
  });

  it('caps Featured at 12 and Trending at 20 by automatically replacing the oldest checked posts', async () => {
    interface StoredRow {
      id: number;
      tmdb_id: number;
      media_type: 'movie' | 'tv';
      title: string;
      slug: string;
      video_url: string;
      video_servers: string | null;
      thumbnail_url: string;
      backdrop_url: string | null;
      quality_label: string;
      release_type: string;
      resolution: string;
      series_status: string | null;
      release_year: string | null;
      original_language: string | null;
      vote_average: number | null;
      markdown_content: string | null;
      is_featured: number;
      is_trending: number;
      status: 'published' | 'draft';
      published_at: string;
      updated_at: string;
      edited_at: string | null;
    }

    const posts: StoredRow[] = [];
    for (let i = 1; i <= 20; i++) {
      const day = String(i).padStart(2, '0');
      const ts = `2026-01-${day}T00:00:00.000Z`;
      posts.push({
        id: i,
        tmdb_id: 5000 + i,
        media_type: 'movie',
        title: `Post ${i}`,
        slug: `post-${i}`,
        video_url: `https://cdn.example.com/p${i}.mp4`,
        video_servers: null,
        thumbnail_url: `https://image.tmdb.org/t/p/w342/p${i}.jpg`,
        backdrop_url: null,
        quality_label: 'WEB-DL',
        release_type: 'WEB-DL',
        resolution: '1080p',
        series_status: null,
        release_year: '2026',
        original_language: 'en',
        vote_average: 7.5,
        markdown_content: null,
        // Posts 9..20 are the 12 Featured items (Post 9 is oldest featured)
        is_featured: i >= 9 ? 1 : 0,
        // Posts 1..20 are all 20 Trending items (Post 1 is oldest trending)
        is_trending: 1,
        status: 'published',
        published_at: ts,
        updated_at: ts,
        edited_at: null,
      });
    }
    let nextId = 21;

    const mockDb = {
      async batch(stmts: Array<{ all?: () => Promise<unknown> }>) {
        const out = [];
        for (const s of stmts) {
          out.push(s.all ? await s.all() : { results: [] });
        }
        return out;
      },
      prepare(sql: string) {
        let bound: unknown[] = [];
        const stmt = {
          bind(...args: unknown[]) {
            bound = args;
            return stmt;
          },
          async all<T>() {
            if (sql.includes('SELECT id, title') && sql.includes('WHERE is_featured = 1')) {
              const rows = posts
                .filter((p) => p.is_featured === 1)
                .sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id - a.id)
                .map((p) => ({ id: p.id, title: p.title }));
              return { results: rows as T[] };
            }
            if (sql.includes('SELECT id, title') && sql.includes('WHERE is_trending = 1')) {
              const rows = posts
                .filter((p) => p.is_trending === 1)
                .sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id - a.id)
                .map((p) => ({ id: p.id, title: p.title }));
              return { results: rows as T[] };
            }
            if (sql.includes('FROM posts WHERE') && sql.includes('is_featured = 1')) {
              const limit = Number(bound[1] ?? 12);
              const rows = posts
                .filter((p) => p.status === 'published' && p.is_featured === 1)
                .sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id - a.id)
                .slice(0, limit);
              return { results: rows as T[] };
            }
            return { results: [] as T[] };
          },
          async first<T>() {
            if (sql.includes('SELECT id FROM posts WHERE slug = ?')) return null;
            if (sql.includes('FROM posts WHERE id = ?')) {
              const found = posts.find((p) => p.id === Number(bound[0]));
              return (found ? { ...found } : null) as T | null;
            }
            if (sql.includes('INSERT INTO posts')) {
              const row: StoredRow = {
                id: nextId++,
                tmdb_id: Number(bound[0]),
                media_type: bound[1] as 'movie' | 'tv',
                title: String(bound[2]),
                slug: String(bound[3]),
                video_url: String(bound[4]),
                video_servers: (bound[5] as string | null) ?? null,
                thumbnail_url: String(bound[6]),
                backdrop_url: (bound[7] as string | null) ?? null,
                quality_label: String(bound[8]),
                release_type: String(bound[9]),
                resolution: String(bound[10]),
                series_status: (bound[11] as string | null) ?? null,
                release_year: (bound[12] as string | null) ?? null,
                original_language: (bound[13] as string | null) ?? null,
                vote_average: (bound[14] as number | null) ?? null,
                markdown_content: (bound[15] as string | null) ?? null,
                is_featured: Number(bound[16]),
                is_trending: Number(bound[17]),
                status: bound[18] as 'published' | 'draft',
                published_at: String(bound[19]),
                updated_at: String(bound[20]),
                edited_at: null,
              };
              posts.push(row);
              return { ...row } as T;
            }
            if (sql.includes('UPDATE posts SET') && sql.includes('WHERE id = ?')) {
              const targetId = Number(bound[22]);
              const target = posts.find((p) => p.id === targetId);
              if (!target) return null;
              target.is_featured = Number(bound[16]);
              target.is_trending = Number(bound[17]);
              target.updated_at = String(bound[20]);
              target.edited_at = String(bound[21]);
              return { ...target } as T;
            }
            return null;
          },
          async run() {
            if (sql.includes('UPDATE posts SET is_featured = 0 WHERE id IN')) {
              const ids = new Set(bound.map(Number));
              for (const p of posts) {
                if (ids.has(p.id)) p.is_featured = 0;
              }
            }
            if (sql.includes('UPDATE posts SET is_trending = 0 WHERE id IN')) {
              const ids = new Set(bound.map(Number));
              for (const p of posts) {
                if (ids.has(p.id)) p.is_trending = 0;
              }
            }
            return { success: true, meta: { changes: 1 } };
          },
        };
        return stmt;
      },
    } as unknown as D1Database;

    const { token } = await signJwt('admin', baseEnv.JWT_SECRET!, 3600, {
      role: 'admin',
      username: 'admin',
    });

    // 1. Creating Post 21 with Featured + Trending evicts Post 9 (oldest featured) & Post 1 (oldest trending)
    const createRes = await app.request(
      '/api/admin/posts',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          tmdb_id: 9999,
          media_type: 'movie',
          title: 'Post 21 New',
          slug: 'post-21-new',
          video_url: 'https://cdn.example.com/p21.mp4',
          thumbnail_url: 'https://image.tmdb.org/t/p/w342/p21.jpg',
          release_year: '2026',
          original_language: 'id',
          is_featured: true,
          is_trending: true,
          status: 'published',
          published_at: '2026-02-01T00:00:00.000Z',
        }),
      },
      { ...baseEnv, DB: mockDb }
    );
    expect(createRes.status).toBe(201);
    const createJson = (await createRes.json()) as {
      replaced: { featured: string[]; trending: string[] };
    };
    expect(createJson.replaced.featured).toEqual(['Post 9']);
    expect(createJson.replaced.trending).toEqual(['Post 1']);
    expect(posts.filter((p) => p.is_featured === 1)).toHaveLength(12);
    expect(posts.filter((p) => p.is_trending === 1)).toHaveLength(20);
    expect(posts.find((p) => p.id === 9)?.is_featured).toBe(0);
    expect(posts.find((p) => p.id === 1)?.is_trending).toBe(0);

    // 2. Re-enabling Featured on old Post 1 replaces Post 10 (now oldest featured) while keeping Post 1 featured
    const editRes = await app.request(
      '/api/admin/posts/1',
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          tmdb_id: 5001,
          media_type: 'movie',
          title: 'Post 1',
          slug: 'post-1',
          video_url: 'https://cdn.example.com/p1.mp4',
          thumbnail_url: 'https://image.tmdb.org/t/p/w342/p1.jpg',
          release_year: '2026',
          original_language: 'en',
          vote_average: 7.5,
          is_featured: true,
          is_trending: false,
          status: 'published',
          published_at: '2026-01-01T00:00:00.000Z',
        }),
      },
      { ...baseEnv, DB: mockDb }
    );
    expect(editRes.status).toBe(200);
    const editJson = (await editRes.json()) as {
      replaced: { featured: string[]; trending: string[] };
    };
    expect(editJson.replaced.featured).toEqual(['Post 10']);
    expect(posts.find((p) => p.id === 1)?.is_featured).toBe(1);
    expect(posts.find((p) => p.id === 10)?.is_featured).toBe(0);
    expect(posts.filter((p) => p.is_featured === 1)).toHaveLength(12);

    // 3. GET /api/home returns all 12 featured items with newly featured Post 1 first
    const homeRes = await app.request('/api/home', {}, { ...baseEnv, DB: mockDb });
    expect(homeRes.status).toBe(200);
    const homeJson = (await homeRes.json()) as { featured: { id: number }[] };
    expect(homeJson.featured).toHaveLength(12);
    expect(homeJson.featured[0]?.id).toBe(1);
  });
});

describe('Film Indonesia CMS + API Fallback Merging', () => {
  const makeMovie = (
    tmdbId: number,
    opts?: {
      hasCmsPost?: boolean;
      mediaType?: 'movie' | 'tv';
      originalLanguage?: string | null;
      title?: string;
    }
  ) => ({
    id: `${opts?.hasCmsPost ? 'cms' : 'tmdb'}-${tmdbId}`,
    tmdbId,
    mediaType: opts?.mediaType ?? 'movie',
    title: opts?.title ?? `Film ${tmdbId}`,
    posterUrl: `https://image.tmdb.org/t/p/w342/${tmdbId}.jpg`,
    backdropUrl: null,
    rating: 7.5,
    releaseYear: '2024',
    originalLanguage: opts?.originalLanguage === undefined ? 'id' : opts.originalLanguage,
    hasCmsPost: opts?.hasCmsPost,
  });

  it('pads CMS Indonesian movies with deduplicated API items up to 20', () => {
    const cms = [
      makeMovie(101, { hasCmsPost: true, title: 'CMS Film 1' }),
      makeMovie(102, { hasCmsPost: true, title: 'CMS Film 2' }),
      makeMovie(999, { hasCmsPost: true, originalLanguage: 'en', title: 'English Film' }),
      makeMovie(888, { hasCmsPost: true, mediaType: 'tv', title: 'Indonesian Series' }),
    ];
    const api = Array.from({ length: 25 }, (_, i) =>
      makeMovie(101 + i, { hasCmsPost: false, title: `API Film ${101 + i}` })
    );

    const merged = mergeIndonesianMovies(cms, api, 20);
    expect(merged).toHaveLength(20);
    // CMS entries win first without being duplicated by matching API tmdbIds
    expect(merged[0]).toMatchObject({ tmdbId: 101, hasCmsPost: true, title: 'CMS Film 1' });
    expect(merged[1]).toMatchObject({ tmdbId: 102, hasCmsPost: true, title: 'CMS Film 2' });
    expect(merged[2]).toMatchObject({ tmdbId: 103, hasCmsPost: false });
    expect(new Set(merged.map((m) => m.tmdbId)).size).toBe(20);
    expect(merged.every((m) => m.mediaType === 'movie' && m.originalLanguage === 'id')).toBe(true);
  });

  it('uses only CMS items when 20 or more Indonesian movies exist in CMS', () => {
    const cms = Array.from({ length: 22 }, (_, i) =>
      makeMovie(200 + i, { hasCmsPost: true, title: `CMS ${i + 1}` })
    );
    const api = Array.from({ length: 20 }, (_, i) =>
      makeMovie(500 + i, { hasCmsPost: false, title: `API ${i + 1}` })
    );

    const merged = mergeIndonesianMovies(cms, api, 20);
    expect(merged).toHaveLength(20);
    expect(merged.every((m) => m.hasCmsPost)).toBe(true);
  });

  it('provides 20 unique Indonesian fallback movies when offline', () => {
    expect(FALLBACK_INDONESIAN_MOVIES).toHaveLength(20);
    expect(
      FALLBACK_INDONESIAN_MOVIES.every(
        (m) => m.mediaType === 'movie' && m.originalLanguage === 'id'
      )
    ).toBe(true);
    expect(new Set(FALLBACK_INDONESIAN_MOVIES.map((m) => m.tmdbId)).size).toBe(20);
  });
});
