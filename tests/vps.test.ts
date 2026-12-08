import { describe, expect, it } from 'vitest';
import { buildAutoPublishPayloadFromDraft } from '../src/lib/pendingPostDraft';
import app from '../worker/index';
import { signJwt } from '../worker/lib/crypto';
import { hasGdriveUploadScope } from '../worker/lib/gdrive';
import {
  extractGdriveInfoFromStreamUrl,
  extractSubtitleExt,
  maskSecretPreview,
  normalizeVpsBaseUrl,
  sanitizeVpsDeleteRelPath,
  signVpsCallbackToken,
  verifyVpsCallbackToken,
  VPS_PENDING_PUBLISH_KEY_PREFIX,
} from '../worker/lib/vps';
import type { Env } from '../worker/types';

describe('VPS Helper Validation', () => {
  it('normalizes VPS base URLs and masks API keys safely', () => {
    expect(normalizeVpsBaseUrl('https://media.rich-isle.nyc.boxd.sh///')).toEqual({
      ok: true,
      url: 'https://media.rich-isle.nyc.boxd.sh',
      hostname: 'media.rich-isle.nyc.boxd.sh',
    });
    expect(normalizeVpsBaseUrl('ftp://media.example.com').ok).toBe(false);
    expect(maskSecretPreview('supersecretkey123456')).toBe('supe••••3456');
  });

  it('validates allowed subtitle extensions (.srt, .vtt, .ass, .ssa) strictly', () => {
    expect(extractSubtitleExt('Indonesia.srt')).toBe('srt');
    expect(extractSubtitleExt('English.VTT')).toBe('vtt');
    expect(extractSubtitleExt('Anime.Styled.ASS')).toBe('ass');
    expect(extractSubtitleExt('Classic.Styled.SSA')).toBe('ssa');
    expect(extractSubtitleExt('malware.exe')).toBeNull();
    expect(extractSubtitleExt('index.html')).toBeNull();
    expect(extractSubtitleExt('movie.srt.js')).toBeNull();
  });

  it('extracts Google Drive file metadata from internal /api/gdrive/stream URLs', () => {
    expect(
      extractGdriveInfoFromStreamUrl(
        'https://cinevault.storage03.workers.dev/api/gdrive/stream/1AbCdEfGhIjKlMnOpQrStUvWxYz/Film-2025.mkv'
      )
    ).toEqual({
      fileId: '1AbCdEfGhIjKlMnOpQrStUvWxYz',
      fileName: 'Film-2025.mkv',
      extension: 'mkv',
    });
    expect(extractGdriveInfoFromStreamUrl('https://cdn.example.com/movie.mp4')).toBeNull();
  });

  it('validates safe VPS file delete paths and blocks traversal or system folders', () => {
    expect(sanitizeVpsDeleteRelPath('downloads/Movie.2026.mp4')).toEqual({
      ok: true,
      relPath: 'downloads/Movie.2026.mp4',
    });
    expect(sanitizeVpsDeleteRelPath('/encoded/sub/clip.mkv')).toEqual({
      ok: true,
      relPath: 'encoded/sub/clip.mkv',
    });
    expect(sanitizeVpsDeleteRelPath('downloads').ok).toBe(false);
    expect(sanitizeVpsDeleteRelPath('library').ok).toBe(false);
    expect(sanitizeVpsDeleteRelPath('encoded').ok).toBe(false);
    expect(sanitizeVpsDeleteRelPath('tmp/jobs-state.json').ok).toBe(false);
    expect(sanitizeVpsDeleteRelPath('../etc/passwd').ok).toBe(false);
    expect(sanitizeVpsDeleteRelPath('downloads/.hidden').ok).toBe(false);
    expect(sanitizeVpsDeleteRelPath('').ok).toBe(false);
  });
});

describe('Worker VPS Admin Proxy Integration', () => {
  const baseEnv: Env = {
    ADMIN_USERNAME: 'admin',
    ADMIN_PASSWORD: 'demo-admin-password',
    JWT_SECRET: 'demo-jwt-secret-32-characters-minimum',
  };

  function createMockDb() {
    const store = new Map<string, string>();
    return {
      prepare(sql: string) {
        let bound: unknown[] = [];
        return {
          bind(...args: unknown[]) {
            bound = args;
            return this;
          },
          async first<T>() {
            if (sql.includes('SELECT value FROM settings')) {
              const val = store.get(String(bound[0] ?? ''));
              return (val !== undefined ? { value: val } : null) as T | null;
            }
            return null;
          },
          async run() {
            if (sql.includes('INSERT INTO settings')) {
              store.set(String(bound[0] ?? ''), String(bound[1] ?? ''));
            } else if (sql.includes('DELETE FROM settings')) {
              store.delete(String(bound[0] ?? ''));
            }
            return { success: true };
          },
        };
      },
      async batch(stmts: { run: () => Promise<unknown> }[]) {
        return Promise.all(stmts.map((s) => s.run()));
      },
    } as unknown as D1Database;
  }

  it('requires admin auth on all /api/admin/vps/* routes', async () => {
    expect((await app.request('/api/admin/vps/status', {}, baseEnv)).status).toBe(401);
    expect((await app.request('/api/admin/vps/files', {}, baseEnv)).status).toBe(401);
    expect(
      (
        await app.request(
          '/api/admin/vps/files?path=downloads/a.mp4',
          { method: 'DELETE' },
          baseEnv
        )
      ).status
    ).toBe(401);
    expect(
      (await app.request('/api/admin/vps/files/delete', { method: 'POST' }, baseEnv)).status
    ).toBe(401);
    expect(
      (await app.request('/api/admin/vps/import/url', { method: 'POST' }, baseEnv)).status
    ).toBe(401);
    expect(
      (await app.request('/api/admin/vps/process/encode', { method: 'POST' }, baseEnv)).status
    ).toBe(401);
    expect(
      (await app.request('/api/admin/vps/process/cropdetect', { method: 'POST' }, baseEnv)).status
    ).toBe(401);
  });

  it('handles unconfigured VPS gracefully, blocks SSRF hosts, and validates subtitle extensions', async () => {
    const env: Env = { ...baseEnv, DB: createMockDb() };
    const { token } = await signJwt('admin', baseEnv.JWT_SECRET!, 3600, {
      role: 'admin',
      username: 'admin',
    });

    const statusRes = await app.request(
      '/api/admin/vps/status',
      { headers: { Authorization: `Bearer ${token}` } },
      env
    );
    expect(statusRes.status).toBe(200);
    expect(await statusRes.json()).toMatchObject({ configured: false, reachable: false });

    // Unconfigured VPS returns clean 503 with VPS_NOT_CONFIGURED code
    const filesRes = await app.request(
      '/api/admin/vps/files',
      { headers: { Authorization: `Bearer ${token}` } },
      env
    );
    expect(filesRes.status).toBe(503);
    expect(await filesRes.json()).toMatchObject({ ok: false, code: 'VPS_NOT_CONFIGURED' });

    // Blocks SSRF host on config
    const ssrfConfig = await app.request(
      '/api/admin/vps/config',
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          base_url: 'http://127.0.0.1:3100',
          api_key: 'super-secret-vps-key',
        }),
      },
      env
    );
    expect(ssrfConfig.status).toBe(403);

    // Blocks SSRF host on direct URL import
    const ssrfImport = await app.request(
      '/api/admin/vps/import/url',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ url: 'http://169.254.169.254/latest/meta-data' }),
      },
      env
    );
    expect(ssrfImport.status).toBe(403);

    // Blocks SSRF host on manual cropdetect check
    const ssrfCrop = await app.request(
      '/api/admin/vps/process/cropdetect',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          source: { type: 'url', url: 'http://127.0.0.1/internal.mp4' },
          startSeconds: 240,
          durationSeconds: 10,
        }),
      },
      env
    );
    expect(ssrfCrop.status).toBe(403);

    // Unconfigured VPS returns 503 for valid manual cropdetect check
    const uncfgCrop = await app.request(
      '/api/admin/vps/process/cropdetect',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          source: { type: 'vps', relPath: 'downloads/movie.mp4' },
          startSeconds: 240,
          durationSeconds: 10,
        }),
      },
      env
    );
    expect(uncfgCrop.status).toBe(503);

    // Rejects invalid subtitle extension before even reaching VPS
    const badSub = await app.request(
      '/api/admin/vps/subtitles/upload',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ fileName: 'evil.html', content: '<script>alert(1)</script>' }),
      },
      env
    );
    expect(badSub.status).toBe(400);

    // Jobs list returns clean unconfigured response for admin instead of 503
    const jobsRes = await app.request(
      '/api/admin/vps/jobs',
      { headers: { Authorization: `Bearer ${token}` } },
      env
    );
    expect(jobsRes.status).toBe(200);
    expect(await jobsRes.json()).toMatchObject({
      ok: true,
      configured: false,
      reachable: false,
      jobs: [],
      summary: { total: 0, active: 0, running: 0, queued: 0, completed: 0, failed: 0, unread: 0 },
    });

    // Rejects non-admin user tokens on jobs notification routes
    const { token: userToken } = await signJwt('regular-user', baseEnv.JWT_SECRET!, 3600, {
      role: 'user',
      username: 'regular-user',
    });
    expect(
      (
        await app.request(
          '/api/admin/vps/jobs',
          { headers: { Authorization: `Bearer ${userToken}` } },
          env
        )
      ).status
    ).toBe(403);
    expect(
      (
        await app.request(
          '/api/admin/vps/jobs/clear',
          { method: 'POST', headers: { Authorization: `Bearer ${userToken}` } },
          env
        )
      ).status
    ).toBe(403);

    // Rejects invalid/unsafe VPS file deletion paths before touching VPS
    expect(
      (
        await app.request(
          '/api/admin/vps/files?path=../etc/passwd',
          { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } },
          env
        )
      ).status
    ).toBe(400);
    expect(
      (
        await app.request(
          '/api/admin/vps/files?path=downloads',
          { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } },
          env
        )
      ).status
    ).toBe(400);
    expect(
      (
        await app.request(
          '/api/admin/vps/files/delete',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ paths: ['tmp/work/file.mp4'] }),
          },
          env
        )
      ).status
    ).toBe(400);
    expect(
      (
        await app.request(
          '/api/admin/vps/files/delete',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ paths: ['downloads/test.mp4'] }),
          },
          env
        )
      ).status
    ).toBe(503);

    // Invalid jobId on DELETE returns 400
    expect(
      (
        await app.request(
          '/api/admin/vps/jobs/bad!id',
          { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } },
          env
        )
      ).status
    ).toBe(400);
  });

  it('validates Google Drive upload scope and signed VPS auto-apply callback tokens', async () => {
    expect(hasGdriveUploadScope('https://www.googleapis.com/auth/drive.readonly')).toBe(false);
    expect(
      hasGdriveUploadScope(
        'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file'
      )
    ).toBe(true);
    expect(hasGdriveUploadScope('https://www.googleapis.com/auth/drive')).toBe(true);

    const secret = baseEnv.JWT_SECRET!;
    const cbToken = await signVpsCallbackToken(
      { postId: 4, targetKind: 'main', allowGdriveRefresh: true },
      secret,
      300
    );
    const verified = await verifyVpsCallbackToken(cbToken, secret);
    expect(verified).toMatchObject({
      purpose: 'vps_callback_v1',
      postId: 4,
      targetKind: 'main',
      allowGdriveRefresh: true,
    });
    expect(await verifyVpsCallbackToken(`${cbToken}tamper`, secret)).toBeNull();
    expect(await verifyVpsCallbackToken(cbToken, 'wrong-secret')).toBeNull();

    // Test POST /api/internal/vps/job-complete updates posts.video_url in mock D1
    const postsMap = new Map<
      number,
      { id: number; video_url: string; video_servers: string | null }
    >([[4, { id: 4, video_url: 'https://old.example/a.mp4', video_servers: null }]]);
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
              return (postsMap.get(Number(bound[0])) ?? null) as T | null;
            }
            return null;
          },
          async run() {
            if (sql.includes('UPDATE posts SET video_url = ?')) {
              const p = postsMap.get(Number(bound[bound.length - 1]));
              if (p) p.video_url = String(bound[0]);
            } else if (sql.includes('UPDATE posts SET video_servers = ?')) {
              const p = postsMap.get(Number(bound[bound.length - 1]));
              if (p) p.video_servers = bound[0] ? String(bound[0]) : null;
            }
            return { success: true };
          },
        };
      },
    } as unknown as D1Database;

    const env: Env = { ...baseEnv, DB: mockDb };

    // Rejects unauthenticated callback
    expect(
      (
        await app.request(
          '/api/internal/vps/job-complete',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              streamUrl: 'https://cinevault.dev/api/gdrive/stream/abc12345678/out.mp4',
            }),
          },
          env
        )
      ).status
    ).toBe(401);

    // Accepts valid signed callback token and updates D1 posts.video_url automatically
    const newUrl =
      'https://cinevault.storage03.workers.dev/api/gdrive/stream/1AbCdEfGhIjKlMn/Avengers.mp4';
    const cbRes = await app.request(
      '/api/internal/vps/job-complete',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cbToken}`,
        },
        body: JSON.stringify({ streamUrl: newUrl }),
      },
      env
    );
    expect(cbRes.status).toBe(200);
    expect(await cbRes.json()).toMatchObject({
      ok: true,
      applied: true,
      postId: 4,
      streamUrl: newUrl,
    });
    expect(postsMap.get(4)?.video_url).toBe(newUrl);
  });

  it('auto-publishes existing draft posts and newly encoded posts without staying in draft', async () => {
    const secret = baseEnv.JWT_SECRET!;
    const settingsStore = new Map<string, string>();
    const postsMap = new Map<
      number,
      {
        id: number;
        tmdb_id: number;
        media_type: 'movie' | 'tv';
        title: string;
        slug: string;
        video_url: string;
        video_servers: string | null;
        status: 'draft' | 'published';
        published_at: string;
      }
    >([
      [
        7,
        {
          id: 7,
          tmdb_id: 157336,
          media_type: 'movie',
          title: 'Interstellar',
          slug: 'interstellar',
          video_url: 'https://old.example/draft.mp4',
          video_servers: null,
          status: 'draft',
          published_at: '2026-01-01T00:00:00.000Z',
        },
      ],
    ]);
    const episodesList: {
      post_id: number;
      season_number: number;
      episode_number: number;
      video_url: string;
    }[] = [];
    let nextId = 8;

    const mockDb = {
      prepare(sql: string) {
        let bound: unknown[] = [];
        return {
          bind(...args: unknown[]) {
            bound = args;
            return this;
          },
          async first<T>() {
            if (sql.includes('SELECT value FROM settings WHERE key = ?')) {
              const val = settingsStore.get(String(bound[0] ?? ''));
              return (val !== undefined ? { value: val } : null) as T | null;
            }
            if (sql.includes('SELECT id FROM posts WHERE slug = ?')) {
              const slug = String(bound[0] ?? '');
              for (const p of postsMap.values()) {
                if (p.slug === slug) return { id: p.id } as T;
              }
              return null;
            }
            if (sql.includes('FROM posts WHERE id = ?')) {
              return (postsMap.get(Number(bound[0])) ?? null) as T | null;
            }
            if (sql.includes('INSERT INTO posts')) {
              const created = {
                id: nextId++,
                tmdb_id: Number(bound[0]),
                media_type: String(bound[1]) as 'movie' | 'tv',
                title: String(bound[2]),
                slug: String(bound[3]),
                video_url: String(bound[4]),
                video_servers: bound[5] ? String(bound[5]) : null,
                status: String(bound[18]) as 'draft' | 'published',
                published_at: String(bound[19]),
              };
              postsMap.set(created.id, created);
              return created as unknown as T;
            }
            return null;
          },
          async all<T>() {
            return { results: [] as T[] };
          },
          async run() {
            if (sql.includes("UPDATE posts SET video_url = ?, status = 'published'")) {
              const p = postsMap.get(Number(bound[bound.length - 1]));
              if (p) {
                p.video_url = String(bound[0]);
                p.status = 'published';
                p.published_at = String(bound[1]);
              }
            } else if (sql.includes('DELETE FROM settings WHERE key = ?')) {
              settingsStore.delete(String(bound[0] ?? ''));
            } else if (sql.includes('INSERT INTO episodes')) {
              episodesList.push({
                post_id: Number(bound[0]),
                season_number: Number(bound[1]),
                episode_number: Number(bound[2]),
                video_url: String(bound[4]),
              });
            }
            return { success: true };
          },
        };
      },
      async batch(stmts: { run: () => Promise<unknown> }[]) {
        return Promise.all(stmts.map((s) => s.run()));
      },
    } as unknown as D1Database;

    const env: Env = { ...baseEnv, DB: mockDb };

    // 1. Existing draft post transitions to published automatically on encode completion
    const draftCbToken = await signVpsCallbackToken({ postId: 7, targetKind: 'main' }, secret, 300);
    const encodedMovieUrl = 'https://media.example.com/encoded/interstellar-1080p.mp4';
    const draftRes = await app.request(
      '/api/internal/vps/job-complete',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${draftCbToken}`,
        },
        body: JSON.stringify({ streamUrl: encodedMovieUrl }),
      },
      env
    );
    expect(draftRes.status).toBe(200);
    expect(await draftRes.json()).toMatchObject({
      ok: true,
      applied: true,
      autoPublished: true,
      postId: 7,
      streamUrl: encodedMovieUrl,
    });
    expect(postsMap.get(7)?.status).toBe('published');
    expect(postsMap.get(7)?.video_url).toBe(encodedMovieUrl);

    // 2. Brand-new TV post staged via pendingPublishKey publishes directly without creating a draft
    const pendingKey = `${VPS_PENDING_PUBLISH_KEY_PREFIX}test-job-123`;
    settingsStore.set(
      pendingKey,
      JSON.stringify({
        tmdb_id: 94605,
        media_type: 'tv',
        title: 'Arcane',
        thumbnail_url: 'https://image.tmdb.org/t/p/w342/arcane.jpg',
        release_type: 'WEB-DL',
        series_status: 'Ongoing',
        status: 'draft',
      })
    );
    const newPostCbToken = await signVpsCallbackToken(
      {
        pendingPublishKey: pendingKey,
        targetKind: 'episode',
        seasonNumber: 1,
        episodeNumber: 1,
      },
      secret,
      300
    );
    const encodedEpUrl = 'https://media.example.com/encoded/arcane-s01e01.mp4';
    const newPostRes = await app.request(
      '/api/internal/vps/job-complete',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${newPostCbToken}`,
        },
        body: JSON.stringify({ streamUrl: encodedEpUrl }),
      },
      env
    );
    expect(newPostRes.status).toBe(200);
    const newPostJson = (await newPostRes.json()) as {
      ok: boolean;
      applied: boolean;
      autoPublished: boolean;
      postId: number;
    };
    expect(newPostJson).toMatchObject({
      ok: true,
      applied: true,
      autoPublished: true,
      postId: 8,
    });
    expect(postsMap.get(8)).toMatchObject({
      tmdb_id: 94605,
      media_type: 'tv',
      title: 'Arcane',
      status: 'published',
      video_url: encodedEpUrl,
    });
    expect(episodesList).toEqual([
      { post_id: 8, season_number: 1, episode_number: 1, video_url: encodedEpUrl },
    ]);
    // Pending key is deleted after publish so duplicate callbacks never create duplicate posts
    expect(settingsStore.has(pendingKey)).toBe(false);
    const replayRes = await app.request(
      '/api/internal/vps/job-complete',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${newPostCbToken}`,
        },
        body: JSON.stringify({ streamUrl: encodedEpUrl }),
      },
      env
    );
    expect(replayRes.status).toBe(404);

    // 3. Client fallback helper builds a published payload cleanly and skips incomplete metadata
    const clientPayload = buildAutoPublishPayloadFromDraft(
      {
        jobId: 'job-1',
        savedAt: '2026-12-08T00:00:00.000Z',
        target: { kind: 'main', label: 'Server 1' },
        appliedStreamUrl: null,
        appliedDestination: null,
        form: {
          isContentLocked: true,
          tmdbId: '693134',
          mediaType: 'movie',
          title: 'Dune: Part Two',
          releaseYear: '2024',
          originalLanguage: 'en',
          voteAverage: '8.2',
          videoUrl: '',
          backupServers: [],
          thumbnailUrl: 'https://image.tmdb.org/t/p/w342/dune2.jpg',
          backdropUrl: '',
          releaseType: 'WEB-DL',
          markdownContent: '',
          isFeatured: false,
          isTrending: false,
          status: 'draft',
          publishedAtLocal: '',
          seriesStatus: 'Ongoing',
          episodes: [],
        },
      },
      'https://media.example.com/encoded/dune2.mp4'
    );
    expect(clientPayload).toMatchObject({
      tmdb_id: 693134,
      title: 'Dune: Part Two',
      video_url: 'https://media.example.com/encoded/dune2.mp4',
      status: 'published',
    });

    expect(
      buildAutoPublishPayloadFromDraft(
        {
          jobId: 'job-2',
          savedAt: '2026-12-08T00:00:00.000Z',
          target: { kind: 'main', label: 'Server 1' },
          appliedStreamUrl: null,
          appliedDestination: null,
          form: {
            isContentLocked: false,
            tmdbId: '',
            mediaType: 'movie',
            title: '',
            releaseYear: '',
            originalLanguage: '',
            voteAverage: '',
            videoUrl: '',
            backupServers: [],
            thumbnailUrl: '',
            backdropUrl: '',
            releaseType: 'WEB-DL',
            markdownContent: '',
            isFeatured: false,
            isTrending: false,
            status: 'draft',
            publishedAtLocal: '',
            seriesStatus: 'Ongoing',
            episodes: [],
          },
        },
        'https://media.example.com/encoded/raw.mp4'
      )
    ).toBeNull();
  });
});
