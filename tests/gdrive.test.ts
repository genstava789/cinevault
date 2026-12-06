import { describe, expect, it } from 'vitest';
import app from '../worker/index';
import { signJwt } from '../worker/lib/crypto';
import {
  buildDriveBrowseQuery,
  buildSafeDriveStreamFilename,
  GDRIVE_SETTINGS_KEYS,
  normalizeCredentialsRawUrl,
  parseGoogleOAuthCredentialsJson,
  validateDriveVideoFile,
} from '../worker/lib/gdrive';
import type { Env } from '../worker/types';

const SAMPLE_WEB_CREDENTIALS = {
  web: {
    client_id: '123456789012-abc123def456.apps.googleusercontent.com',
    project_id: 'cinevault-drive',
    auth_uri: 'https://accounts.google.com/o/oauth2/auth',
    token_uri: 'https://oauth2.googleapis.com/token',
    client_secret: 'GOCSPX-super-secret-value-12345',
    redirect_uris: ['https://cinevault.storage03.workers.dev/api/admin/gdrive/callback'],
  },
};

describe('Google Drive Credentials & Safe Video Validation', () => {
  it('normalizes Gist and GitHub blob URLs to raw HTTPS URLs and rejects insecure protocols', () => {
    const githubBlob = normalizeCredentialsRawUrl(
      'https://github.com/user/repo/blob/main/credentials.json'
    );
    expect(githubBlob).toEqual({
      ok: true,
      url: 'https://raw.githubusercontent.com/user/repo/main/credentials.json',
    });

    const gistPage = normalizeCredentialsRawUrl(
      'https://gist.github.com/user/0123456789abcdef0123456789abcdef'
    );
    expect(gistPage).toEqual({
      ok: true,
      url: 'https://gist.githubusercontent.com/user/0123456789abcdef0123456789abcdef/raw',
    });

    const httpUrl = normalizeCredentialsRawUrl('http://raw.githubusercontent.com/a/b/main/c.json');
    expect(httpUrl.ok).toBe(false);
  });

  it('validates Google OAuth Web credentials.json and blocks malicious auth/token endpoints', () => {
    const valid = parseGoogleOAuthCredentialsJson(JSON.stringify(SAMPLE_WEB_CREDENTIALS));
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.config.client_id).toBe(SAMPLE_WEB_CREDENTIALS.web.client_id);
      expect(valid.config.project_id).toBe('cinevault-drive');
    }

    const evilTokenUri = parseGoogleOAuthCredentialsJson({
      web: {
        ...SAMPLE_WEB_CREDENTIALS.web,
        token_uri: 'https://evil.example.com/steal-token',
      },
    });
    expect(evilTokenUri.ok).toBe(false);

    const htmlBody = parseGoogleOAuthCredentialsJson('<!doctype html><html>Not JSON</html>');
    expect(htmlBody.ok).toBe(false);
  });

  it('strictly allows only safe .mp4 and .mkv video files from Google Drive', () => {
    const validMp4 = validateDriveVideoFile({
      id: '1AbCdEfGhIjKlMnOpQrStUvWxYz',
      name: 'Interstellar.2014.1080p.mp4',
      mimeType: 'video/mp4',
      size: '2147483648',
      videoMediaMetadata: { width: 1920, height: 1080, durationMillis: '10140000' },
    });
    expect(validMp4).toMatchObject({
      extension: 'mp4',
      mimeType: 'video/mp4',
      sizeBytes: 2147483648,
      width: 1920,
      height: 1080,
    });

    const validMkvOctet = validateDriveVideoFile({
      id: '2ZyXwVuTsRqPoNmLkJiHgFeDcBa',
      name: 'Agak.Laen.2024.WEB-DL.MKV',
      mimeType: 'application/octet-stream',
      size: '1500000000',
    });
    expect(validMkvOctet).toMatchObject({
      extension: 'mkv',
      mimeType: 'video/x-matroska',
    });

    // Reject dangerous or non-MP4/MKV files
    expect(
      validateDriveVideoFile({
        id: '3AbCdEfGhIjKlMnOpQrStUvWxYz',
        name: 'movie.mp4.exe',
        mimeType: 'application/x-msdownload',
        size: '50000',
      })
    ).toBeNull();

    expect(
      validateDriveVideoFile({
        id: '4AbCdEfGhIjKlMnOpQrStUvWxYz',
        name: 'spoofed.mp4',
        mimeType: 'text/html',
        size: '1024',
      })
    ).toBeNull();

    expect(
      validateDriveVideoFile({
        id: '5AbCdEfGhIjKlMnOpQrStUvWxYz',
        name: 'archive.zip',
        mimeType: 'application/zip',
        size: '1024',
      })
    ).toBeNull();

    expect(
      validateDriveVideoFile({
        id: '6AbCdEfGhIjKlMnOpQrStUvWxYz',
        name: 'deleted.mp4',
        mimeType: 'video/mp4',
        size: '1024',
        trashed: true,
      })
    ).toBeNull();

    expect(
      validateDriveVideoFile({
        id: '7AbCdEfGhIjKlMnOpQrStUvWxYz',
        name: 'empty.mkv',
        mimeType: 'video/x-matroska',
        size: '0',
      })
    ).toBeNull();
  });

  it('escapes Drive search queries and builds safe stream filenames', () => {
    const query = buildDriveBrowseQuery({
      folderId: 'root',
      search: "It's a \\ test",
      source: 'my-drive',
    });
    expect(query).toContain("name contains 'It\\'s a \\\\ test'");
    expect(buildSafeDriveStreamFilename('Film Baru (2025) [1080p].MKV', 'mkv')).toBe(
      'Film-Baru-2025-1080p.mkv'
    );
  });
});

describe('Google Drive Worker API Integration', () => {
  const baseEnv: Env = {
    ADMIN_USERNAME: 'admin',
    ADMIN_PASSWORD: 'demo-admin-password',
    JWT_SECRET: 'demo-jwt-secret-32-characters-minimum',
  };

  function createMockSettingsDb() {
    const store = new Map<string, string>();
    const db = {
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
    return { db, store };
  }

  it('requires admin auth on Google Drive management endpoints', async () => {
    const statusRes = await app.request('/api/admin/gdrive/status', {}, baseEnv);
    expect(statusRes.status).toBe(401);

    const filesRes = await app.request('/api/admin/gdrive/files', {}, baseEnv);
    expect(filesRes.status).toBe(401);

    const logoutRes = await app.request(
      '/api/admin/gdrive/logout',
      { method: 'POST' },
      baseEnv
    );
    expect(logoutRes.status).toBe(401);
  });

  it('blocks SSRF internal hosts on credentials_url, starts Quick Auth cleanly, and never leaks client_secret', async () => {
    const { db, store } = createMockSettingsDb();
    const env: Env = { ...baseEnv, DB: db };
    const { token } = await signJwt('admin', baseEnv.JWT_SECRET!, 3600, {
      role: 'admin',
      username: 'admin',
    });

    // Block SSRF host
    const ssrfRes = await app.request(
      '/api/admin/gdrive/auth-start',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ credentials_url: 'https://127.0.0.1/credentials.json' }),
      },
      env
    );
    expect(ssrfRes.status).toBe(403);

    // Start Quick Auth using valid credentials.json payload
    const startRes = await app.request(
      'https://cinevault.example.com/api/admin/gdrive/auth-start',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ credentials_json: JSON.stringify(SAMPLE_WEB_CREDENTIALS) }),
      },
      env
    );
    expect(startRes.status).toBe(200);
    const startJson = (await startRes.json()) as {
      ok: boolean;
      authUrl: string;
      redirectUri: string;
      projectId: string;
    };
    expect(startJson.ok).toBe(true);
    expect(startJson.authUrl).toContain('https://accounts.google.com/o/oauth2/auth');
    expect(startJson.authUrl).toContain('drive.readonly');
    expect(startJson.redirectUri).toBe('https://cinevault.example.com/api/admin/gdrive/callback');
    expect(startJson.projectId).toBe('cinevault-drive');

    // Status exposes masked metadata only, never client_secret
    const statusRes = await app.request(
      'https://cinevault.example.com/api/admin/gdrive/status',
      { headers: { Authorization: `Bearer ${token}` } },
      env
    );
    expect(statusRes.status).toBe(200);
    const statusText = await statusRes.text();
    expect(statusText).not.toContain('GOCSPX-super-secret-value-12345');
    const statusJson = JSON.parse(statusText) as { configured: boolean; connected: boolean };
    expect(statusJson.configured).toBe(true);
    expect(statusJson.connected).toBe(false);

    // Simulate connected tokens and verify logout clears tokens and optionally config
    store.set(
      GDRIVE_SETTINGS_KEYS.TOKENS,
      JSON.stringify({
        access_token: 'ya29.fake-access',
        refresh_token: null,
        expires_at: Date.now() + 3600_000,
        scope: 'drive.readonly',
        account_email: 'admin@example.com',
        account_name: 'Admin Drive',
        account_picture: null,
        connected_at: new Date().toISOString(),
      })
    );

    const connectedRes = await app.request(
      'https://cinevault.example.com/api/admin/gdrive/status',
      { headers: { Authorization: `Bearer ${token}` } },
      env
    );
    const connectedText = await connectedRes.text();
    expect(connectedText).not.toContain('ya29.fake-access');
    expect(JSON.parse(connectedText)).toMatchObject({
      configured: true,
      connected: true,
      account: { email: 'admin@example.com', name: 'Admin Drive' },
    });

    const logoutRes = await app.request(
      '/api/admin/gdrive/logout',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ clear_config: true }),
      },
      env
    );
    expect(logoutRes.status).toBe(200);
    expect(store.has(GDRIVE_SETTINGS_KEYS.TOKENS)).toBe(false);
    expect(store.has(GDRIVE_SETTINGS_KEYS.OAUTH_CONFIG)).toBe(false);
  });

  it('rejects non-mp4/mkv filenames and invalid fileIds on /api/gdrive/stream', async () => {
    const badExt = await app.request(
      '/api/gdrive/stream/1AbCdEfGhIjKlMnOpQrStUvWxYz/secret.pdf',
      {},
      baseEnv
    );
    expect(badExt.status).toBe(400);

    const badId = await app.request('/api/gdrive/stream/bad/video.mp4', {}, baseEnv);
    expect(badId.status).toBe(400);
  });
});
