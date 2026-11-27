import { describe, expect, it } from 'vitest';
import app from '../worker/index';
import { hashPasswordPBKDF2, signJwt, verifyAdminPassword, verifyJwt } from '../worker/lib/crypto';
import { checkRateLimit } from '../worker/lib/rateLimit';
import { isS3Configured } from '../worker/lib/s3';
import { sanitizeMarkdownInput, validatePostPayload } from '../worker/lib/validation';
import type { Env } from '../worker/types';

describe('CMS Input Validation (2 Required Fields Only)', () => {
  it('accepts post with only tmdb_id, video_url, and thumbnail_url (null markdown)', () => {
    const res = validatePostPayload({
      tmdb_id: 157336,
      media_type: 'movie',
      title: 'Interstellar',
      video_url: 'https://www.youtube.com/watch?v=zSWdZVtXT7E',
      thumbnail_url: 'https://image.tmdb.org/t/p/w500/gEU2QniE6E77NI6lCU6MxlNBvIx.jpg',
      markdown_content: null,
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.markdown_content).toBeNull();
      expect(res.data.slug).toBe('interstellar');
      expect(res.data.status).toBe('published');
      expect(res.data.release_type).toBe('WEB-DL');
      expect(res.data.resolution).toBe('1080p');
      expect(res.data.is_trending).toBe(0);
    }
  });

  it('rejects missing or unsafe javascript: video_url or thumbnail_url', () => {
    const missingVideo = validatePostPayload({
      tmdb_id: 157336,
      thumbnail_url: 'https://image.tmdb.org/t/p/w500/poster.jpg',
    });
    expect(missingVideo.ok).toBe(false);

    const xssThumb = validatePostPayload({
      tmdb_id: 157336,
      video_url: 'https://cdn.example.com/stream.mp4',
      thumbnail_url: 'javascript:alert(1)',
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
});
