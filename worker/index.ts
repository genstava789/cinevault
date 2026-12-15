import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import {
  buildClearSessionCookie,
  buildSessionCookie,
  hashPasswordPBKDF2,
  type JwtPayload,
  LEGACY_ADMIN_COOKIE_NAME,
  parseCookies,
  SESSION_COOKIE_NAME,
  signJwt,
  verifyJwt,
  verifyPassword,
} from './lib/crypto';
import {
  buildDriveBrowseQuery,
  buildSafeDriveStreamFilename,
  deleteGdriveSettings,
  extractAllowedVideoExtension,
  GDRIVE_OAUTH_SCOPES,
  GDRIVE_SETTINGS_KEYS,
  getValidGdriveAccessToken,
  hasGdriveUploadScope,
  isValidDriveFileId,
  isValidDriveId,
  maskClientId,
  MAX_CREDENTIALS_JSON_BYTES,
  normalizeCredentialsRawUrl,
  parseGoogleOAuthCredentialsJson,
  type RawGoogleDriveFile,
  readGdriveSettingJson,
  readGdriveSettingText,
  type StoredGoogleDriveTokens,
  type StoredGoogleOAuthConfig,
  type ValidatedDriveFolder,
  validateDriveVideoFile,
  writeGdriveSettings,
} from './lib/gdrive';
import { checkRateLimit } from './lib/rateLimit';
import {
  DEFAULT_S3_CHUNK_SIZE,
  DEFAULT_S3_UPLOAD_CUTOFF,
  deleteS3Config,
  extractS3ImageInfoFromUrl,
  extractS3InfoFromStreamUrl,
  extractS3VideoExtension,
  fetchS3ImageObject,
  fetchS3VideoStream,
  getResolvedS3Config,
  getS3ImageMimeType,
  isS3ConfigReady,
  isValidS3BucketName,
  listS3Buckets,
  listS3Videos,
  maskS3Credential,
  normalizeS3Endpoint,
  parseRcloneS3Config,
  sanitizeS3Key,
  sanitizeS3Prefix,
  saveS3Config,
  type StoredS3Config,
  uploadImageToS3,
} from './lib/s3';
import {
  buildRobotsTxt,
  buildSitemapXml,
  buildStaticRouteSeoMetadata,
  buildWatchSeoMetadata,
  injectSeoIntoHtml,
  type SitemapEpisodeEntry,
  type SitemapPostEntry,
} from './lib/seo';
import {
  buildSubsourceLanguageParam,
  callSubsourceJson,
  deleteSubsourceApiKey,
  getResolvedSubsourceConfig,
  lookupTmdbExternalIds,
  maskSubsourceApiKey,
  normalizeAllowedSubsourceLanguage,
  normalizeAndFilterSubsourceSubtitles,
  normalizeSubsourceMovie,
  rankSubsourceMovies,
  saveSubsourceApiKey,
  type SubsourceMovieItem,
} from './lib/subsource';
import {
  isSafeHttpUrl,
  normalizeRequestTitle,
  type ValidatedEpisodeInput,
  validateBookmarkPayload,
  validateContentRequestPayload,
  validateLoginPayload,
  validatePostPayload,
  validateRegisterPayload,
  validateWatchHistoryPayload,
} from './lib/validation';
import {
  callVpsApi,
  deleteVpsConfig,
  extractGdriveInfoFromStreamUrl,
  extractSubtitleExt,
  getResolvedVpsConfig,
  maskSecretPreview,
  MAX_SUBTITLE_BYTES,
  normalizeVpsBaseUrl,
  sanitizeVpsDeleteRelPath,
  saveVpsConfig,
  signVpsCallbackToken,
  verifyVpsCallbackToken,
  VPS_PENDING_PUBLISH_KEY_PREFIX,
  type VpsAutoApplyTargetKind,
} from './lib/vps';
import type {
  BookmarkRecord,
  ContentRequestRecord,
  Env,
  EpisodeRecord,
  MediaType,
  PostRecord,
  UserRecord,
  WatchHistoryRecord,
} from './types';

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
const MAX_FEATURED_POSTS = 12;
const MAX_TRENDING_POSTS = 20;

const ADMIN_POST_SORT_SQL: Record<string, string> = {
  updated_desc: 'ORDER BY updated_at DESC, id DESC',
  published_desc: 'ORDER BY published_at DESC, id DESC',
  published_asc: 'ORDER BY published_at ASC, id ASC',
  featured_first: 'ORDER BY is_featured DESC, is_trending DESC, updated_at DESC, id DESC',
  rating_desc: 'ORDER BY COALESCE(vote_average, -1) DESC, published_at DESC, id DESC',
  year_desc:
    "ORDER BY COALESCE(NULLIF(TRIM(release_year), ''), '0000') DESC, published_at DESC, id DESC",
  title_asc: 'ORDER BY LOWER(title) ASC, id DESC',
};

const POST_COLUMNS =
  'id, tmdb_id, media_type, title, slug, video_url, video_servers, thumbnail_url, backdrop_url, quality_label, release_type, resolution, series_status, release_year, original_language, vote_average, markdown_content, is_featured, is_trending, status, published_at, updated_at';

const ADMIN_POST_COLUMNS = `${POST_COLUMNS}, edited_at`;

const app = new Hono<{ Bindings: Env }>();

// Security headers on all responses
app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'SAMEORIGIN');
  c.header('Referrer-Policy', 'no-referrer');
});

// CORS for API routes
app.use(
  '/api/*',
  cors({
    origin: (origin, c) => {
      const allowed = c.env.ALLOWED_ORIGIN?.trim();
      if (!allowed) return origin || '*';
      const list = allowed.split(',').map((s: string) => s.trim());
      return list.includes(origin) ? origin : '';
    },
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'Range'],
    exposeHeaders: ['Content-Range', 'Accept-Ranges', 'Content-Length', 'X-Resolved-Url'],
    credentials: true,
    maxAge: 86400,
  })
);

function getJwtSecret(env: Env): string {
  return (env.JWT_SECRET || env.ADMIN_PASSWORD || '').trim();
}

function getAdminCredentials(env: Env): {
  username: string;
  email: string | null;
  password: string;
} {
  return {
    username: (env.ADMIN_USERNAME || 'admin').trim(),
    email: env.ADMIN_EMAIL?.trim().toLowerCase() || null,
    password: (env.ADMIN_PASSWORD || '').trim(),
  };
}

function getClientIp(c: Context<{ Bindings: Env }>): string {
  return (
    c.req.header('CF-Connecting-IP') ||
    c.req.header('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'local'
  );
}

function isRequestHttps(c: Context<{ Bindings: Env }>): boolean {
  const url = new URL(c.req.url);
  return url.protocol === 'https:' || c.req.header('X-Forwarded-Proto') === 'https';
}

async function getAuthenticatedSession(c: Context<{ Bindings: Env }>): Promise<JwtPayload | null> {
  const secret = getJwtSecret(c.env);
  if (!secret) return null;

  const authHeader = c.req.header('Authorization');
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const payload = await verifyJwt(token, secret);
    if (payload) return payload;
  }

  const cookies = parseCookies(c.req.header('Cookie'));
  const cookieToken = cookies[SESSION_COOKIE_NAME] || cookies[LEGACY_ADMIN_COOKIE_NAME];
  if (cookieToken) {
    const payload = await verifyJwt(cookieToken, secret);
    if (payload) return payload;
  }

  return null;
}

async function requireAdminSession(
  c: Context<{ Bindings: Env }>
): Promise<{ ok: true; session: JwtPayload } | { ok: false; status: 401 | 403; error: string }> {
  const session = await getAuthenticatedSession(c);
  if (!session) {
    return { ok: false, status: 401, error: 'Unauthorized. Silakan login sebagai admin.' };
  }
  if (session.role !== 'admin') {
    return { ok: false, status: 403, error: 'Akses ditolak. Halaman ini khusus admin.' };
  }
  return { ok: true, session };
}

async function ensureUsersTable(db: D1Database): Promise<void> {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`),
    db.prepare(
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower ON users (LOWER(username))'
    ),
    db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(email))'),
  ]);
}

function isMissingUsersTableError(err: unknown): boolean {
  return err instanceof Error && /no such table:\s*users/i.test(err.message);
}

function isMissingEditedAtColumnError(err: unknown): boolean {
  return err instanceof Error && /no such column:\s*edited_at/i.test(err.message);
}

async function ensurePostsEditedAtColumn(db: D1Database): Promise<void> {
  try {
    await db.prepare('ALTER TABLE posts ADD COLUMN edited_at TEXT').run();
  } catch (err) {
    if (!(err instanceof Error) || !/duplicate column name/i.test(err.message)) {
      throw err;
    }
  }
}

function getAccountKey(session: JwtPayload): string {
  return session.role === 'admin' ? 'admin' : `user:${session.sub}`;
}

async function ensureLibraryTables(db: D1Database): Promise<void> {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS bookmarks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_key TEXT NOT NULL,
      tmdb_id INTEGER NOT NULL,
      media_type TEXT NOT NULL CHECK (media_type IN ('movie', 'tv')),
      post_slug TEXT,
      title TEXT NOT NULL,
      poster_url TEXT NOT NULL,
      backdrop_url TEXT,
      release_year TEXT,
      vote_average REAL,
      release_type TEXT,
      resolution TEXT,
      created_at TEXT NOT NULL,
      UNIQUE(account_key, media_type, tmdb_id)
    )`),
    db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_bookmarks_account_created ON bookmarks (account_key, created_at DESC)'
    ),
    db.prepare(`CREATE TABLE IF NOT EXISTS watch_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_key TEXT NOT NULL,
      tmdb_id INTEGER NOT NULL,
      media_type TEXT NOT NULL CHECK (media_type IN ('movie', 'tv')),
      post_slug TEXT,
      title TEXT NOT NULL,
      poster_url TEXT NOT NULL,
      backdrop_url TEXT,
      release_year TEXT,
      vote_average REAL,
      release_type TEXT,
      resolution TEXT,
      season_number INTEGER,
      episode_number INTEGER,
      episode_title TEXT,
      position_seconds INTEGER NOT NULL DEFAULT 0,
      duration_seconds INTEGER,
      watched_at TEXT NOT NULL,
      UNIQUE(account_key, media_type, tmdb_id)
    )`),
    db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_watch_history_account_watched ON watch_history (account_key, watched_at DESC)'
    ),
  ]);
}

async function runWithLibraryTables<T>(db: D1Database, op: () => Promise<T>): Promise<T> {
  try {
    return await op();
  } catch (err) {
    if (err instanceof Error && /no such table:\s*(bookmarks|watch_history)/i.test(err.message)) {
      await ensureLibraryTables(db);
      return op();
    }
    throw err;
  }
}

async function ensureRequestTables(db: D1Database): Promise<void> {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS content_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_key TEXT NOT NULL,
      requester_username TEXT NOT NULL,
      tmdb_id INTEGER,
      media_type TEXT NOT NULL CHECK (media_type IN ('movie', 'tv')),
      title TEXT NOT NULL,
      normalized_title TEXT NOT NULL,
      release_year TEXT,
      poster_url TEXT,
      backdrop_url TEXT,
      vote_average REAL,
      notes TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'added', 'rejected')),
      upvotes INTEGER NOT NULL DEFAULT 1,
      downvotes INTEGER NOT NULL DEFAULT 0,
      score INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`),
    db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_content_requests_score ON content_requests (score DESC, upvotes DESC, created_at DESC)'
    ),
    db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_content_requests_created ON content_requests (created_at DESC, id DESC)'
    ),
    db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_content_requests_tmdb ON content_requests (media_type, tmdb_id)'
    ),
    db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_content_requests_norm_title ON content_requests (normalized_title, release_year)'
    ),
    db.prepare(`CREATE TABLE IF NOT EXISTS content_request_votes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL,
      account_key TEXT NOT NULL,
      vote INTEGER NOT NULL CHECK (vote IN (-1, 1)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(request_id, account_key)
    )`),
    db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_request_votes_request ON content_request_votes (request_id, vote)'
    ),
    db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_request_votes_account ON content_request_votes (account_key)'
    ),
  ]);
}

async function runWithRequestTables<T>(db: D1Database, op: () => Promise<T>): Promise<T> {
  try {
    return await op();
  } catch (err) {
    if (
      err instanceof Error &&
      /no such table:\s*(content_requests|content_request_votes)/i.test(err.message)
    ) {
      await ensureRequestTables(db);
      return op();
    }
    throw err;
  }
}

function buildRequestMatchesCmsPostSql(requestAlias: string): string {
  return `EXISTS (
    SELECT 1 FROM posts p
    WHERE p.status = 'published'
      AND (
        (${requestAlias}.tmdb_id IS NOT NULL AND p.tmdb_id = ${requestAlias}.tmdb_id AND p.media_type = ${requestAlias}.media_type)
        OR (
          LOWER(TRIM(p.title)) = ${requestAlias}.normalized_title
          AND (
            ${requestAlias}.release_year IS NULL OR ${requestAlias}.release_year = ''
            OR p.release_year IS NULL OR p.release_year = ''
            OR p.release_year = ${requestAlias}.release_year
          )
        )
      )
  )`;
}

async function deleteContentRequestIds(db: D1Database, rawIds: number[]): Promise<number> {
  const ids = Array.from(new Set(rawIds.filter((id) => Number.isInteger(id) && id > 0)));
  if (ids.length === 0) return 0;

  // D1 enforces a 100 bound-parameter limit per statement, so delete in chunks of 50.
  const CHUNK_SIZE = 50;
  for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
    const chunk = ids.slice(i, i + CHUNK_SIZE);
    const placeholders = chunk.map(() => '?').join(', ');
    await db.batch([
      db
        .prepare(`DELETE FROM content_request_votes WHERE request_id IN (${placeholders})`)
        .bind(...chunk),
      db.prepare(`DELETE FROM content_requests WHERE id IN (${placeholders})`).bind(...chunk),
    ]);
  }
  return ids.length;
}

async function deleteFulfilledContentRequests(db: D1Database): Promise<number> {
  const res = await db
    .prepare(
      `SELECT id FROM content_requests
       WHERE status = 'added'
          OR ${buildRequestMatchesCmsPostSql('content_requests')}
       LIMIT 200`
    )
    .all<{ id: number }>();

  const ids = (res.results ?? []).map((row) => Number(row.id));
  return deleteContentRequestIds(db, ids);
}

async function deleteMatchingContentRequestsForPost(
  db: D1Database,
  post: {
    tmdb_id: number;
    media_type: MediaType;
    title: string;
    release_year: string | null;
  }
): Promise<void> {
  try {
    const normalizedTitle = normalizeRequestTitle(post.title);
    const releaseYear = post.release_year?.trim() || null;
    const res = await db
      .prepare(
        `SELECT id FROM content_requests
         WHERE (tmdb_id IS NOT NULL AND tmdb_id = ? AND media_type = ?)
            OR (
              normalized_title = ?
              AND (
                ? IS NULL
                OR release_year IS NULL
                OR release_year = ''
                OR release_year = ?
              )
            )`
      )
      .bind(post.tmdb_id, post.media_type, normalizedTitle, releaseYear, releaseYear)
      .all<{ id: number }>();

    const ids = (res.results ?? []).map((row) => Number(row.id));
    await deleteContentRequestIds(db, ids);
  } catch (err) {
    if (
      err instanceof Error &&
      /no such table:\s*(content_requests|content_request_votes)/i.test(err.message)
    ) {
      return;
    }
    console.error('Failed to prune matching content_requests after post publish:', err);
  }
}

function isAllowedOrigin(c: Context<{ Bindings: Env }>): boolean {
  const origin = c.req.header('Origin');
  if (!origin) return true;
  const reqOrigin = new URL(c.req.url).origin;
  if (origin === reqOrigin) return true;
  const configured = c.env.ALLOWED_ORIGIN?.split(',').map((s) => s.trim()) ?? [];
  return configured.includes(origin);
}

async function ensureUniqueSlug(
  db: D1Database,
  baseSlug: string,
  excludeId?: number
): Promise<string> {
  let candidate = baseSlug;
  for (let attempt = 0; attempt < 5; attempt++) {
    const existing = excludeId
      ? await db
          .prepare('SELECT id FROM posts WHERE slug = ? AND id != ? LIMIT 1')
          .bind(candidate, excludeId)
          .first<{ id: number }>()
      : await db
          .prepare('SELECT id FROM posts WHERE slug = ? LIMIT 1')
          .bind(candidate)
          .first<{ id: number }>();
    if (!existing) return candidate;
    candidate = `${baseSlug}-${crypto.randomUUID().slice(0, 4)}`;
  }
  return `${baseSlug}-${Date.now().toString(36)}`;
}

async function fetchEpisodesForPost(db: D1Database, postId: number): Promise<EpisodeRecord[]> {
  const res = await db
    .prepare(
      `SELECT id, post_id, season_number, episode_number, title, video_url, video_servers, created_at
       FROM episodes
       WHERE post_id = ?
       ORDER BY season_number ASC, episode_number ASC`
    )
    .bind(postId)
    .all<EpisodeRecord>();
  return res.results ?? [];
}

async function syncPostEpisodes(
  db: D1Database,
  postId: number,
  episodes: ValidatedEpisodeInput[] | null,
  nowIso: string
): Promise<EpisodeRecord[]> {
  if (episodes === null) {
    return fetchEpisodesForPost(db, postId);
  }

  const statements: D1PreparedStatement[] = [
    db.prepare('DELETE FROM episodes WHERE post_id = ?').bind(postId),
  ];

  for (const ep of episodes) {
    statements.push(
      db
        .prepare(
          `INSERT INTO episodes (post_id, season_number, episode_number, title, video_url, video_servers, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          postId,
          ep.season_number,
          ep.episode_number,
          ep.title,
          ep.video_url,
          ep.video_servers,
          nowIso
        )
    );
  }

  await db.batch(statements);
  return fetchEpisodesForPost(db, postId);
}

async function readSettingValue(env: Env, key: string): Promise<string | null> {
  if (!env.DB) return null;
  try {
    const row = await env.DB.prepare('SELECT value FROM settings WHERE key = ? LIMIT 1')
      .bind(key)
      .first<{ value: string | null }>();
    const trimmed = row?.value?.trim();
    return trimmed || null;
  } catch (err) {
    console.error(`Failed to read ${key} from D1 settings:`, err);
    return null;
  }
}

async function getResolvedTmdbApiKey(env: Env): Promise<string> {
  const dbValue = await readSettingValue(env, 'tmdb_api_key');
  if (dbValue) return dbValue;
  return (env.TMDB_API_KEY || env.VITE_TMDB_API_KEY || '').trim();
}

async function getResolvedVideoSourceWorkerUrl(env: Env): Promise<string> {
  const dbValue = await readSettingValue(env, 'video_source_worker_url');
  const raw = dbValue || (env.VIDEO_SOURCE_WORKER_URL || '').trim();
  return raw.replace(/\/+$/, '');
}

async function getResolvedDonationSettings(env: Env): Promise<{
  donationUrl: string;
  donationNote: string;
}> {
  const [donationUrl, donationNote] = await Promise.all([
    readSettingValue(env, 'donation_url'),
    readSettingValue(env, 'donation_note'),
  ]);
  return {
    donationUrl: donationUrl || '',
    donationNote: donationNote || '',
  };
}

// ---------- Public Health, Capabilities & Config ----------

app.get('/api/health', async (c) => {
  const s3Config = await getResolvedS3Config(c.env);
  return c.json({
    ok: true,
    dbConfigured: Boolean(c.env.DB),
    s3Enabled: isS3ConfigReady(s3Config),
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/capabilities', async (c) => {
  const s3Config = await getResolvedS3Config(c.env);
  c.header('Cache-Control', 'public, max-age=60');
  return c.json({
    s3Enabled: isS3ConfigReady(s3Config),
    dbConfigured: Boolean(c.env.DB),
  });
});

app.get('/api/config', async (c) => {
  const [tmdbApiKey, videoSourceWorkerUrl, donation] = await Promise.all([
    getResolvedTmdbApiKey(c.env),
    getResolvedVideoSourceWorkerUrl(c.env),
    getResolvedDonationSettings(c.env),
  ]);
  c.header('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  return c.json({
    tmdb_api_key: tmdbApiKey,
    video_source_worker_url: videoSourceWorkerUrl,
    ...(donation.donationUrl ? { donation_url: donation.donationUrl } : {}),
    ...(donation.donationNote ? { donation_note: donation.donationNote } : {}),
  });
});

app.get('/api/settings/tmdb', async (c) => {
  const tmdbApiKey = await getResolvedTmdbApiKey(c.env);
  c.header('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  return c.json({
    tmdb_api_key: tmdbApiKey,
  });
});

function isBlockedInternalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  const ipv4Match = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || (a === 169 && b === 254) || (a === 192 && b === 168)) {
      return true;
    }
    if (a === 172 && b >= 16 && b <= 31) {
      return true;
    }
  }
  return false;
}

function escapeTelegramHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// ---------- Community Content Requests, Voting & Telegram Bot ----------

async function handleCreateContentRequest(c: Context<{ Bindings: Env }>): Promise<Response> {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }

  const session = await getAuthenticatedSession(c);
  if (!session) {
    return c.json(
      {
        ok: false,
        code: 'AUTH_REQUIRED',
        error: 'Silakan masuk ke akun Anda terlebih dahulu untuk mengirim request.',
      },
      401
    );
  }

  const accountKey = getAccountKey(session);
  const adminCreds = getAdminCredentials(c.env);
  const requesterUsername =
    session.username || (session.role === 'admin' ? adminCreds.username : 'user');

  const limit = checkRateLimit(`request:${accountKey}`, 10, 10 * 60 * 1000);
  if (!limit.allowed) {
    c.header('Retry-After', String(limit.retryAfterSeconds));
    return c.json(
      {
        ok: false,
        error: `Terlalu banyak request. Coba lagi dalam ${limit.retryAfterSeconds} detik.`,
      },
      429
    );
  }

  const rawBody = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!rawBody) {
    return c.json({ ok: false, error: 'Payload JSON tidak valid.' }, 400);
  }

  const validated = validateContentRequestPayload(rawBody);
  if (!validated.ok) {
    return c.json({ ok: false, error: validated.error }, 400);
  }

  if (!c.env.DB) {
    return c.json({ ok: false, error: 'Database D1 belum terhubung.' }, 503);
  }

  const d = validated.data;
  const nowIso = new Date().toISOString();

  // 1. Check if the requested title is ALREADY published in CMS (`posts` table)
  let existingPost: Pick<
    PostRecord,
    | 'id'
    | 'tmdb_id'
    | 'media_type'
    | 'title'
    | 'slug'
    | 'thumbnail_url'
    | 'release_year'
    | 'vote_average'
  > | null = null;

  try {
    if (d.tmdb_id !== null) {
      existingPost = await c.env.DB.prepare(
        `SELECT id, tmdb_id, media_type, title, slug, thumbnail_url, release_year, vote_average
         FROM posts
         WHERE status = 'published' AND published_at <= ? AND tmdb_id = ? AND media_type = ?
         ORDER BY published_at DESC
         LIMIT 1`
      )
        .bind(nowIso, d.tmdb_id, d.media_type)
        .first();
    }

    if (!existingPost) {
      existingPost = await c.env.DB.prepare(
        `SELECT id, tmdb_id, media_type, title, slug, thumbnail_url, release_year, vote_average
         FROM posts
         WHERE status = 'published'
           AND published_at <= ?
           AND LOWER(TRIM(title)) = ?
           AND (? IS NULL OR release_year IS NULL OR release_year = '')
         ORDER BY published_at DESC
         LIMIT 1`
      )
        .bind(nowIso, d.normalized_title, d.release_year)
        .first();

      if (!existingPost && d.release_year) {
        existingPost = await c.env.DB.prepare(
          `SELECT id, tmdb_id, media_type, title, slug, thumbnail_url, release_year, vote_average
           FROM posts
           WHERE status = 'published'
             AND published_at <= ?
             AND LOWER(TRIM(title)) = ?
             AND release_year = ?
           ORDER BY published_at DESC
           LIMIT 1`
        )
          .bind(nowIso, d.normalized_title, d.release_year)
          .first();
      }
    }
  } catch (err) {
    console.error('CMS check in POST /api/requests error:', err);
  }

  if (existingPost) {
    c.header('Cache-Control', 'no-store');
    return c.json(
      {
        ok: false,
        code: 'ALREADY_IN_CMS',
        error: `"${existingPost.title}" sudah tersedia di katalog kami dan siap ditonton!`,
        existingPost,
      },
      409
    );
  }

  // 2. Anti-duplicate check in `content_requests` + insert if new
  const dbResult = await runWithRequestTables(c.env.DB, async () => {
    let duplicate: ContentRequestRecord | null = null;

    if (d.tmdb_id !== null) {
      duplicate = await c.env
        .DB!.prepare(
          `SELECT r.*, COALESCE(v.vote, 0) AS user_vote
         FROM content_requests r
         LEFT JOIN content_request_votes v ON v.request_id = r.id AND v.account_key = ?
         WHERE r.tmdb_id = ? AND r.media_type = ?
         LIMIT 1`
        )
        .bind(accountKey, d.tmdb_id, d.media_type)
        .first<ContentRequestRecord>();
    }

    if (!duplicate) {
      duplicate = await c.env
        .DB!.prepare(
          `SELECT r.*, COALESCE(v.vote, 0) AS user_vote
         FROM content_requests r
         LEFT JOIN content_request_votes v ON v.request_id = r.id AND v.account_key = ?
         WHERE r.normalized_title = ?
           AND (? IS NULL OR r.release_year IS NULL OR r.release_year = ?)
         ORDER BY r.score DESC, r.id ASC
         LIMIT 1`
        )
        .bind(accountKey, d.normalized_title, d.release_year, d.release_year)
        .first<ContentRequestRecord>();
    }

    if (duplicate) {
      return { kind: 'duplicate' as const, duplicate };
    }

    const created = await c.env
      .DB!.prepare(
        `INSERT INTO content_requests (
        account_key, requester_username, tmdb_id, media_type, title, normalized_title,
        release_year, poster_url, backdrop_url, vote_average, notes,
        status, upvotes, downvotes, score, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 1, 0, 1, ?, ?)
      RETURNING *`
      )
      .bind(
        accountKey,
        requesterUsername,
        d.tmdb_id,
        d.media_type,
        d.title,
        d.normalized_title,
        d.release_year,
        d.poster_url,
        d.backdrop_url,
        d.vote_average,
        d.notes,
        nowIso,
        nowIso
      )
      .first<ContentRequestRecord>();

    if (!created) {
      throw new Error('Failed to insert content request');
    }

    await c.env
      .DB!.prepare(
        `INSERT INTO content_request_votes (request_id, account_key, vote, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(request_id, account_key) DO UPDATE SET vote = excluded.vote, updated_at = excluded.updated_at`
      )
      .bind(created.id, accountKey, 1, nowIso, nowIso)
      .run();

    return {
      kind: 'created' as const,
      item: {
        ...created,
        user_vote: 1,
        available_post_slug: null,
        available_tmdb_id: null,
        available_media_type: null,
      },
    };
  });

  if (dbResult.kind === 'duplicate') {
    c.header('Cache-Control', 'no-store');
    return c.json(
      {
        ok: false,
        code: 'DUPLICATE_REQUEST',
        error: `"${dbResult.duplicate.title}" sudah pernah direquest sebelumnya. Berikan Upvote agar lebih cepat diprioritaskan!`,
        existingRequest: dbResult.duplicate,
      },
      409
    );
  }

  // 3. Optional Telegram Bot notification (best-effort; request is already persisted in D1)
  let telegramSent = false;
  const botToken = (c.env.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = (c.env.TELEGRAM_CHAT_ID || '').trim();
  if (botToken && chatId) {
    const typeLabel = d.media_type === 'tv' ? 'Serial TV' : 'Film';
    const lines = [
      '<b>Request Konten Baru - LeviStream</b>',
      '',
      `<b>Judul:</b> ${escapeTelegramHtml(d.title)}`,
      `<b>Tipe:</b> ${typeLabel}`,
    ];
    if (d.release_year) {
      lines.push(`<b>Tahun Rilis:</b> ${escapeTelegramHtml(d.release_year)}`);
    }
    if (d.tmdb_id) {
      lines.push(`<b>TMDB:</b> https://www.themoviedb.org/${d.media_type}/${d.tmdb_id}`);
    }
    lines.push(`<b>Pemohon:</b> @${escapeTelegramHtml(requesterUsername.replace(/^@+/, ''))}`);
    if (d.notes) {
      lines.push(`<b>Catatan:</b> ${escapeTelegramHtml(d.notes)}`);
    }
    lines.push(`<b>Waktu:</b> ${nowIso}`);

    try {
      const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: lines.join('\n'),
          parse_mode: 'HTML',
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout(6000),
      });
      const tgJson = (await tgRes.json().catch(() => null)) as { ok?: boolean } | null;
      telegramSent = Boolean(tgRes.ok && tgJson?.ok);
    } catch (err) {
      console.error('Telegram notification error (request already saved in D1):', err);
    }
  }

  c.header('Cache-Control', 'no-store');
  return c.json(
    {
      ok: true,
      telegramSent,
      message: 'Request berhasil dipublikasikan ke daftar komunitas!',
      item: dbResult.item,
    },
    201
  );
}

app.get('/api/requests', async (c) => {
  if (!c.env.DB) {
    return c.json({ items: [] });
  }

  const session = await getAuthenticatedSession(c);
  const viewerKey = session ? getAccountKey(session) : '';
  const sort = c.req.query('sort') === 'newest' ? 'newest' : 'popular';
  const search = c.req.query('q')?.trim().toLowerCase() || '';
  const limit = Math.min(
    200,
    Math.max(1, Number.parseInt(c.req.query('limit') || '200', 10) || 200)
  );

  const orderClause =
    sort === 'newest'
      ? 'ORDER BY r.created_at DESC, r.id DESC'
      : 'ORDER BY r.score DESC, r.upvotes DESC, r.created_at DESC, r.id DESC';

  try {
    const items = await runWithRequestTables(c.env.DB, async () => {
      try {
        await deleteFulfilledContentRequests(c.env.DB!);
      } catch (cleanupErr) {
        console.error('Prune fulfilled content_requests error:', cleanupErr);
      }

      const searchSql = search ? 'AND r.normalized_title LIKE ?' : '';
      const bindings: unknown[] = search ? [viewerKey, `%${search}%`, limit] : [viewerKey, limit];

      const res = await c.env
        .DB!.prepare(
          `SELECT
           r.id, r.account_key, r.requester_username, r.tmdb_id, r.media_type,
           r.title, r.normalized_title, r.release_year, r.poster_url, r.backdrop_url,
           r.vote_average, r.notes, r.status, r.upvotes, r.downvotes, r.score,
           r.created_at, r.updated_at,
           COALESCE(v.vote, 0) AS user_vote,
           NULL AS available_post_slug,
           NULL AS available_tmdb_id,
           NULL AS available_media_type
         FROM content_requests r
         LEFT JOIN content_request_votes v ON v.request_id = r.id AND v.account_key = ?
         WHERE r.status != 'added'
           AND NOT ${buildRequestMatchesCmsPostSql('r')}
           ${searchSql}
         ${orderClause}
         LIMIT ?`
        )
        .bind(...bindings)
        .all<ContentRequestRecord>();

      return (res.results ?? []).filter(
        (item) => item.status !== 'added' && !item.available_post_slug
      );
    });

    c.header('Cache-Control', 'no-store');
    return c.json({ items });
  } catch (err) {
    console.error('GET /api/requests error:', err);
    return c.json({ error: 'Gagal memuat daftar request komunitas.' }, 500);
  }
});

app.post('/api/requests', handleCreateContentRequest);
app.post('/api/request', handleCreateContentRequest);

app.post('/api/requests/:id/vote', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }

  const session = await getAuthenticatedSession(c);
  if (!session) {
    return c.json(
      {
        ok: false,
        code: 'AUTH_REQUIRED',
        error: 'Silakan masuk terlebih dahulu untuk memberikan suara.',
      },
      401
    );
  }

  if (!c.env.DB) {
    return c.json({ error: 'Database D1 belum terhubung.' }, 503);
  }

  const requestId = Number.parseInt(c.req.param('id'), 10);
  if (!Number.isInteger(requestId) || requestId <= 0) {
    return c.json({ error: 'ID request tidak valid.' }, 400);
  }

  const rawBody = await c.req.json<Record<string, unknown>>().catch(() => null);
  const rawVote = rawBody ? Number(rawBody.vote) : Number.NaN;
  if (rawVote !== 1 && rawVote !== -1 && rawVote !== 0) {
    return c.json({ error: 'Nilai vote harus 1 (upvote), -1 (downvote), atau 0 (batal).' }, 400);
  }

  const accountKey = getAccountKey(session);
  const nowIso = new Date().toISOString();

  const updated = await runWithRequestTables(c.env.DB, async () => {
    const exists = await c.env
      .DB!.prepare('SELECT id FROM content_requests WHERE id = ? LIMIT 1')
      .bind(requestId)
      .first<{ id: number }>();
    if (!exists) return null;

    if (rawVote === 0) {
      await c.env
        .DB!.prepare('DELETE FROM content_request_votes WHERE request_id = ? AND account_key = ?')
        .bind(requestId, accountKey)
        .run();
    } else {
      await c.env
        .DB!.prepare(
          `INSERT INTO content_request_votes (request_id, account_key, vote, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(request_id, account_key) DO UPDATE SET
           vote = excluded.vote,
           updated_at = excluded.updated_at`
        )
        .bind(requestId, accountKey, rawVote, nowIso, nowIso)
        .run();
    }

    const row = await c.env
      .DB!.prepare(
        `UPDATE content_requests
       SET
         upvotes = (SELECT COUNT(*) FROM content_request_votes WHERE request_id = ? AND vote = 1),
         downvotes = (SELECT COUNT(*) FROM content_request_votes WHERE request_id = ? AND vote = -1),
         score = (SELECT COUNT(*) FROM content_request_votes WHERE request_id = ? AND vote = 1)
               - (SELECT COUNT(*) FROM content_request_votes WHERE request_id = ? AND vote = -1),
         updated_at = ?
       WHERE id = ?
       RETURNING id, upvotes, downvotes, score`
      )
      .bind(requestId, requestId, requestId, requestId, nowIso, requestId)
      .first<{ id: number; upvotes: number; downvotes: number; score: number }>();

    return row;
  });

  if (!updated) {
    return c.json({ error: 'Request tidak ditemukan.' }, 404);
  }

  c.header('Cache-Control', 'no-store');
  return c.json({
    ok: true,
    id: updated.id,
    upvotes: updated.upvotes,
    downvotes: updated.downvotes,
    score: updated.score,
    user_vote: rawVote,
  });
});

app.delete('/api/requests/:id', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const session = await getAuthenticatedSession(c);
  if (!session) {
    return c.json({ error: 'Unauthorized.' }, 401);
  }
  if (!c.env.DB) {
    return c.json({ error: 'Database D1 belum terhubung.' }, 503);
  }

  const requestId = Number.parseInt(c.req.param('id'), 10);
  if (!Number.isInteger(requestId) || requestId <= 0) {
    return c.json({ error: 'ID request tidak valid.' }, 400);
  }

  const accountKey = getAccountKey(session);
  const deleted = await runWithRequestTables(c.env.DB, async () => {
    const existing = await c.env
      .DB!.prepare('SELECT id, account_key FROM content_requests WHERE id = ? LIMIT 1')
      .bind(requestId)
      .first<{ id: number; account_key: string }>();
    if (!existing) return 'not_found' as const;
    if (session.role !== 'admin' && existing.account_key !== accountKey) {
      return 'forbidden' as const;
    }
    await c.env.DB!.batch([
      c.env.DB!.prepare('DELETE FROM content_request_votes WHERE request_id = ?').bind(requestId),
      c.env.DB!.prepare('DELETE FROM content_requests WHERE id = ?').bind(requestId),
    ]);
    return 'deleted' as const;
  });

  if (deleted === 'not_found') return c.json({ error: 'Request tidak ditemukan.' }, 404);
  if (deleted === 'forbidden') return c.json({ error: 'Akses ditolak.' }, 403);
  return c.json({ ok: true });
});

// CORS-safe HTTP Range proxy for client-side mp4box/subtitle extraction
app.get('/api/subtitle-extract', async (c) => {
  const targetUrl = c.req.query('url')?.trim() || '';
  if (!isSafeHttpUrl(targetUrl)) {
    return c.json({ error: 'Parameter url tidak valid.' }, 400);
  }

  const parsedTarget = new URL(targetUrl);
  if (isBlockedInternalHostname(parsedTarget.hostname)) {
    return c.json({ error: 'Host tujuan tidak diizinkan.' }, 403);
  }

  let rangeHeader = c.req.header('Range')?.trim() || '';
  if (!rangeHeader) {
    const startParam = c.req.query('start');
    const endParam = c.req.query('end');
    if (startParam && endParam && /^\d+$/.test(startParam) && /^\d+$/.test(endParam)) {
      rangeHeader = `bytes=${startParam}-${endParam}`;
    } else {
      rangeHeader = 'bytes=0-1048575';
    }
  }

  const rangeMatch = rangeHeader.match(/^bytes=(\d+)-(\d*)$/i);
  if (!rangeMatch) {
    return c.json({ error: 'Header Range tidak valid.' }, 400);
  }

  const start = Number.parseInt(rangeMatch[1], 10);
  const rawEnd = rangeMatch[2] ? Number.parseInt(rangeMatch[2], 10) : start + 2 * 1024 * 1024 - 1;
  // Cap any single proxy chunk to 4 MB to stay lightweight on Workers
  const clampedEnd = Math.min(rawEnd, start + 4 * 1024 * 1024 - 1);
  if (clampedEnd < start) {
    return c.json({ error: 'Rentang byte tidak valid.' }, 400);
  }

  try {
    const upstream = await fetch(targetUrl, {
      headers: {
        Range: `bytes=${start}-${clampedEnd}`,
      },
      redirect: 'follow',
    });

    if (!upstream.ok && upstream.status !== 206) {
      return c.json({ error: `Upstream mengembalikan status ${upstream.status}.` }, 502);
    }

    const headers = new Headers();
    headers.set('Access-Control-Allow-Origin', '*');
    headers.set('Access-Control-Allow-Headers', 'Range, Content-Type');
    headers.set(
      'Access-Control-Expose-Headers',
      'Content-Range, Accept-Ranges, Content-Length, X-Resolved-Url'
    );
    headers.set('Content-Type', upstream.headers.get('Content-Type') || 'application/octet-stream');
    headers.set('Cache-Control', 'public, max-age=300');

    const contentRange = upstream.headers.get('Content-Range');
    if (contentRange) headers.set('Content-Range', contentRange);
    const acceptRanges = upstream.headers.get('Accept-Ranges');
    if (acceptRanges) headers.set('Accept-Ranges', acceptRanges);
    const contentLength = upstream.headers.get('Content-Length');
    if (contentLength) headers.set('Content-Length', contentLength);
    if (upstream.url) headers.set('X-Resolved-Url', upstream.url);

    return new Response(upstream.body, {
      status: upstream.status === 206 ? 206 : 200,
      headers,
    });
  } catch (err) {
    console.error('GET /api/subtitle-extract error:', err);
    return c.json({ error: 'Gagal mengambil rentang byte dari sumber video.' }, 502);
  }
});

// ---------- Public Posts Catalog & Home Batch Feed ----------

const ALLOWED_TMDB_PATH_PREFIXES = [
  '/trending/',
  '/movie/',
  '/tv/',
  '/discover/',
  '/search/',
] as const;

app.get('/api/tmdb/*', async (c) => {
  const reqUrl = new URL(c.req.url);
  const tmdbPath = reqUrl.pathname.replace(/^\/api\/tmdb/, '');
  if (
    !tmdbPath ||
    tmdbPath.includes('..') ||
    !ALLOWED_TMDB_PATH_PREFIXES.some((prefix) => tmdbPath.startsWith(prefix))
  ) {
    return c.json({ error: 'Path TMDB tidak diizinkan.' }, 400);
  }

  const cred = await getResolvedTmdbApiKey(c.env);
  if (!cred || cred === 'your_tmdb_api_key_or_read_access_token') {
    return c.json({ error: 'TMDB API key belum dikonfigurasi.' }, 503);
  }

  const ttlSeconds = tmdbPath.includes('/images')
    ? 86400
    : tmdbPath.startsWith('/search/')
      ? 300
      : 900;

  const cacheStorage =
    typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined;
  const cacheKeyUrl = new URL(reqUrl.toString());
  cacheKeyUrl.searchParams.delete('api_key');
  const cacheKey = new Request(cacheKeyUrl.toString(), { method: 'GET' });

  if (cacheStorage) {
    const cachedRes = await cacheStorage.match(cacheKey).catch(() => undefined);
    if (cachedRes) {
      return cachedRes;
    }
  }

  const isBearer = cred.startsWith('eyJ') || cred.length > 40;
  const upstreamUrl = new URL(`https://api.themoviedb.org/3${tmdbPath}`);
  reqUrl.searchParams.forEach((value, key) => {
    if (key !== 'api_key') {
      upstreamUrl.searchParams.set(key, value);
    }
  });
  if (
    !tmdbPath.endsWith('/images') &&
    !upstreamUrl.searchParams.has('language') &&
    !upstreamUrl.searchParams.has('include_image_language')
  ) {
    upstreamUrl.searchParams.set('language', 'en-US');
  }
  if (!isBearer) {
    upstreamUrl.searchParams.set('api_key', cred);
  }

  try {
    const upstream = await fetch(upstreamUrl.toString(), {
      headers: {
        Accept: 'application/json',
        ...(isBearer ? { Authorization: `Bearer ${cred}` } : {}),
      },
      signal: AbortSignal.timeout(6500),
    });

    if (!upstream.ok) {
      return c.json({ error: `TMDB_${upstream.status}` }, upstream.status as 400 | 404 | 429 | 502);
    }

    const bodyText = await upstream.text();
    const response = new Response(bodyText, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': `public, max-age=${ttlSeconds}, s-maxage=${ttlSeconds}, stale-while-revalidate=3600`,
        'X-Content-Type-Options': 'nosniff',
      },
    });

    if (cacheStorage) {
      const putPromise = cacheStorage.put(cacheKey, response.clone()).catch(() => undefined);
      try {
        c.executionCtx.waitUntil(putPromise);
      } catch {
        // Ignore when running in unit tests without an ExecutionContext
      }
    }

    return response;
  } catch (err) {
    console.error('GET /api/tmdb/* error:', err);
    return c.json({ error: 'Gagal menghubungi layanan TMDB.' }, 502);
  }
});

app.get('/api/home', async (c) => {
  if (!c.env.DB) {
    return c.json({ error: 'Database D1 belum terhubung.' }, 503);
  }

  const nowIso = new Date().toISOString();
  const baseWhere = "status = 'published' AND published_at <= ?";
  const orderLimit = 'ORDER BY published_at DESC, id DESC LIMIT ?';
  const highlightOrderLimit = 'ORDER BY updated_at DESC, published_at DESC, id DESC LIMIT ?';

  try {
    const [featuredRes, moviesRes, seriesRes, trendingRes, indonesianMoviesRes] =
      await c.env.DB.batch<PostRecord>([
        c.env.DB.prepare(
          `SELECT ${POST_COLUMNS} FROM posts WHERE ${baseWhere} AND is_featured = 1 ${highlightOrderLimit}`
        ).bind(nowIso, MAX_FEATURED_POSTS),
        c.env.DB.prepare(
          `SELECT ${POST_COLUMNS} FROM posts WHERE ${baseWhere} AND media_type = 'movie' ${orderLimit}`
        ).bind(nowIso, 20),
        c.env.DB.prepare(
          `SELECT ${POST_COLUMNS} FROM posts WHERE ${baseWhere} AND media_type = 'tv' ${orderLimit}`
        ).bind(nowIso, 20),
        c.env.DB.prepare(
          `SELECT ${POST_COLUMNS} FROM posts WHERE ${baseWhere} AND is_trending = 1 ${highlightOrderLimit}`
        ).bind(nowIso, MAX_TRENDING_POSTS),
        c.env.DB.prepare(
          `SELECT ${POST_COLUMNS} FROM posts WHERE ${baseWhere} AND media_type = 'movie' AND LOWER(COALESCE(original_language, '')) = 'id' ${orderLimit}`
        ).bind(nowIso, 20),
      ]);

    c.header('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    return c.json({
      featured: featuredRes.results ?? [],
      latestMovies: moviesRes.results ?? [],
      latestSeries: seriesRes.results ?? [],
      trending: trendingRes.results ?? [],
      indonesianMovies: indonesianMoviesRes.results ?? [],
    });
  } catch (err) {
    console.error('GET /api/home error:', err);
    return c.json({ error: 'Gagal memuat data beranda dari D1.' }, 500);
  }
});

app.get('/api/posts', async (c) => {
  if (!c.env.DB) {
    return c.json({ error: 'Database D1 belum terhubung.' }, 503);
  }

  const page = Math.max(1, Number.parseInt(c.req.query('page') || '1', 10) || 1);
  const limit = Math.min(50, Math.max(1, Number.parseInt(c.req.query('limit') || '20', 10) || 20));
  const offset = (page - 1) * limit;
  const mediaType = c.req.query('media_type');
  const featuredOnly = c.req.query('featured') === '1';
  const trendingOnly = c.req.query('trending') === '1';
  const language = (c.req.query('lang') || c.req.query('original_language'))?.trim().toLowerCase();
  const search = c.req.query('q')?.trim();
  const nowIso = new Date().toISOString();

  const conditions: string[] = ["status = 'published'", 'published_at <= ?'];
  const params: unknown[] = [nowIso];

  if (mediaType === 'movie' || mediaType === 'tv') {
    conditions.push('media_type = ?');
    params.push(mediaType);
  }

  if (featuredOnly) {
    conditions.push('is_featured = 1');
  }

  if (trendingOnly) {
    conditions.push('is_trending = 1');
  }

  if (language && /^[a-z]{2,5}$/.test(language)) {
    conditions.push("LOWER(COALESCE(original_language, '')) = ?");
    params.push(language);
  }

  if (search) {
    conditions.push('title LIKE ?');
    params.push(`%${search}%`);
  }

  const whereClause = conditions.join(' AND ');

  try {
    const listQuery = c.env.DB.prepare(
      `SELECT ${POST_COLUMNS}
       FROM posts
       WHERE ${whereClause}
       ORDER BY published_at DESC, id DESC
       LIMIT ? OFFSET ?`
    ).bind(...params, limit, offset);

    const countQuery = c.env.DB.prepare(
      `SELECT COUNT(*) AS total FROM posts WHERE ${whereClause}`
    ).bind(...params);

    const [listRes, countRes] = await Promise.all([
      listQuery.all<PostRecord>(),
      countQuery.first<{ total: number }>(),
    ]);

    const total = Number(countRes?.total ?? 0);
    const items = listRes.results ?? [];

    c.header('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    return c.json({
      items,
      page,
      limit,
      total,
      hasMore: offset + items.length < total,
    });
  } catch (err) {
    console.error('GET /api/posts error:', err);
    return c.json({ error: 'Gagal memuat daftar postingan dari D1.' }, 500);
  }
});

app.get('/api/posts/by-tmdb/:mediaType/:tmdbId', async (c) => {
  if (!c.env.DB) {
    return c.json({ post: null }, 200);
  }

  const mediaType = c.req.param('mediaType') === 'tv' ? 'tv' : 'movie';
  const tmdbId = Number.parseInt(c.req.param('tmdbId'), 10);
  if (!Number.isInteger(tmdbId) || tmdbId <= 0) {
    return c.json({ error: 'TMDB ID tidak valid.' }, 400);
  }

  const nowIso = new Date().toISOString();
  const post = await c.env.DB.prepare(
    `SELECT ${POST_COLUMNS}
     FROM posts
     WHERE tmdb_id = ? AND media_type = ? AND status = 'published' AND published_at <= ?
     ORDER BY published_at DESC
     LIMIT 1`
  )
    .bind(tmdbId, mediaType, nowIso)
    .first<PostRecord>();

  if (post && post.media_type === 'tv') {
    post.episodes = await fetchEpisodesForPost(c.env.DB, post.id);
  }

  c.header('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  return c.json({ post: post ?? null });
});

app.get('/api/posts/:slugOrId', async (c) => {
  if (!c.env.DB) {
    return c.json({ error: 'Database D1 belum terhubung.' }, 503);
  }

  const slugOrId = c.req.param('slugOrId').trim();
  const nowIso = new Date().toISOString();
  const isNumeric = /^\d+$/.test(slugOrId);

  const post = await c.env.DB.prepare(
    `SELECT ${POST_COLUMNS}
     FROM posts
     WHERE ${isNumeric ? 'id = ?' : 'slug = ?'} AND status = 'published' AND published_at <= ?
     LIMIT 1`
  )
    .bind(isNumeric ? Number(slugOrId) : slugOrId, nowIso)
    .first<PostRecord>();

  if (!post) {
    return c.json({ error: 'Postingan tidak ditemukan.' }, 404);
  }

  if (post.media_type === 'tv') {
    post.episodes = await fetchEpisodesForPost(c.env.DB, post.id);
  }

  c.header('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  return c.json({ post });
});

// ---------- Auth Endpoints (User & Admin) ----------

app.post('/api/auth/register', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }

  const ip = getClientIp(c);
  const limit = checkRateLimit(`register:${ip}`, 10, 10 * 60 * 1000);
  if (!limit.allowed) {
    c.header('Retry-After', String(limit.retryAfterSeconds));
    return c.json(
      {
        error: `Terlalu banyak percobaan pendaftaran. Coba lagi dalam ${limit.retryAfterSeconds} detik.`,
      },
      429
    );
  }

  if (!c.env.DB) {
    return c.json({ error: 'Database D1 belum terhubung untuk pendaftaran user.' }, 503);
  }

  const jwtSecret = getJwtSecret(c.env);
  if (!jwtSecret) {
    return c.json(
      { error: 'JWT_SECRET belum dikonfigurasi pada environment Cloudflare Workers.' },
      503
    );
  }

  const rawBody = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!rawBody) {
    return c.json({ error: 'Payload JSON tidak valid.' }, 400);
  }

  const validated = validateRegisterPayload(rawBody);
  if (!validated.ok) {
    return c.json({ error: validated.error }, 400);
  }

  const { username, email, password } = validated.data;
  const adminCreds = getAdminCredentials(c.env);
  if (
    username.toLowerCase() === adminCreds.username.toLowerCase() ||
    (adminCreds.email && email === adminCreds.email)
  ) {
    return c.json({ error: 'Username atau email tersebut sudah digunakan.' }, 409);
  }

  const findConflict = async () =>
    c.env
      .DB!.prepare(
        'SELECT id, username, email FROM users WHERE LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?) LIMIT 1'
      )
      .bind(username, email)
      .first<{ id: number; username: string; email: string }>();

  let existing: { id: number; username: string; email: string } | null = null;
  try {
    existing = await findConflict();
  } catch (err) {
    if (isMissingUsersTableError(err)) {
      await ensureUsersTable(c.env.DB);
      existing = await findConflict();
    } else {
      console.error('POST /api/auth/register lookup error:', err);
      return c.json({ error: 'Gagal memeriksa ketersediaan akun.' }, 500);
    }
  }

  if (existing) {
    const conflictMessage =
      existing.email.toLowerCase() === email
        ? 'Email sudah terdaftar. Silakan masuk atau gunakan email lain.'
        : 'Username sudah digunakan. Silakan pilih username lain.';
    return c.json({ error: conflictMessage }, 409);
  }

  const passwordHash = await hashPasswordPBKDF2(password);
  const nowIso = new Date().toISOString();

  const created = await c.env.DB.prepare(
    `INSERT INTO users (username, email, password_hash, role, created_at, updated_at)
     VALUES (?, ?, ?, 'user', ?, ?)
     RETURNING id, username, email, role, created_at, updated_at`
  )
    .bind(username, email, passwordHash, nowIso, nowIso)
    .first<Omit<UserRecord, 'password_hash'>>();

  if (!created) {
    return c.json({ error: 'Gagal membuat akun pengguna.' }, 500);
  }

  const { token, exp } = await signJwt(String(created.id), jwtSecret, SESSION_TTL_SECONDS, {
    role: 'user',
    username: created.username,
    email: created.email,
  });
  c.header('Set-Cookie', buildSessionCookie(token, isRequestHttps(c), SESSION_TTL_SECONDS));
  c.header('Cache-Control', 'no-store');
  return c.json(
    {
      ok: true,
      token,
      expiresAt: new Date(exp * 1000).toISOString(),
      user: {
        id: created.id,
        username: created.username,
        email: created.email,
        role: 'user' as const,
      },
    },
    201
  );
});

app.post('/api/auth/login', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }

  const ip = getClientIp(c);
  const limit = checkRateLimit(`login:${ip}`, 10, 5 * 60 * 1000);
  if (!limit.allowed) {
    c.header('Retry-After', String(limit.retryAfterSeconds));
    return c.json(
      {
        error: `Terlalu banyak percobaan login. Coba lagi dalam ${limit.retryAfterSeconds} detik.`,
      },
      429
    );
  }

  const jwtSecret = getJwtSecret(c.env);
  if (!jwtSecret) {
    return c.json(
      { error: 'JWT_SECRET atau ADMIN_PASSWORD belum dikonfigurasi pada environment.' },
      503
    );
  }

  const rawBody = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!rawBody) {
    return c.json({ error: 'Payload JSON tidak valid.' }, 400);
  }

  const validated = validateLoginPayload(rawBody);
  if (!validated.ok) {
    return c.json({ error: validated.error }, 400);
  }

  const { identifier, password } = validated.data;
  const adminCreds = getAdminCredentials(c.env);
  const matchesAdminIdentifier =
    identifier.toLowerCase() === adminCreds.username.toLowerCase() ||
    (adminCreds.email ? identifier.toLowerCase() === adminCreds.email : false);

  if (adminCreds.password && matchesAdminIdentifier) {
    const validAdmin = await verifyPassword(password, adminCreds.password);
    if (!validAdmin) {
      return c.json({ error: 'Username/email atau password salah.' }, 401);
    }

    const { token, exp } = await signJwt('admin', jwtSecret, SESSION_TTL_SECONDS, {
      role: 'admin',
      username: adminCreds.username,
      email: adminCreds.email,
    });
    c.header('Set-Cookie', buildSessionCookie(token, isRequestHttps(c), SESSION_TTL_SECONDS));
    c.header('Cache-Control', 'no-store');
    return c.json({
      ok: true,
      token,
      expiresAt: new Date(exp * 1000).toISOString(),
      user: {
        username: adminCreds.username,
        email: adminCreds.email,
        role: 'admin' as const,
      },
    });
  }

  if (c.env.DB) {
    const findUser = async () =>
      c.env
        .DB!.prepare(
          `SELECT id, username, email, password_hash, role
         FROM users
         WHERE LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?)
         LIMIT 1`
        )
        .bind(identifier, identifier.toLowerCase())
        .first<Pick<UserRecord, 'id' | 'username' | 'email' | 'password_hash' | 'role'>>();

    let user: Pick<UserRecord, 'id' | 'username' | 'email' | 'password_hash' | 'role'> | null =
      null;
    try {
      user = await findUser();
    } catch (err) {
      if (isMissingUsersTableError(err)) {
        await ensureUsersTable(c.env.DB);
        user = null;
      } else {
        console.error('POST /api/auth/login DB lookup error:', err);
        return c.json({ error: 'Gagal memverifikasi akun pengguna.' }, 500);
      }
    }

    if (user && (await verifyPassword(password, user.password_hash))) {
      const { token, exp } = await signJwt(String(user.id), jwtSecret, SESSION_TTL_SECONDS, {
        role: user.role,
        username: user.username,
        email: user.email,
      });
      c.header('Set-Cookie', buildSessionCookie(token, isRequestHttps(c), SESSION_TTL_SECONDS));
      c.header('Cache-Control', 'no-store');
      return c.json({
        ok: true,
        token,
        expiresAt: new Date(exp * 1000).toISOString(),
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          role: user.role,
        },
      });
    }
  }

  return c.json({ error: 'Username/email atau password salah.' }, 401);
});

app.post('/api/auth/logout', (c) => {
  const isHttps = isRequestHttps(c);
  c.header('Set-Cookie', buildClearSessionCookie(isHttps, SESSION_COOKIE_NAME));
  c.header('Set-Cookie', buildClearSessionCookie(isHttps, LEGACY_ADMIN_COOKIE_NAME), {
    append: true,
  });
  c.header('Cache-Control', 'no-store');
  return c.json({ ok: true });
});

app.get('/api/auth/me', async (c) => {
  const session = await getAuthenticatedSession(c);
  c.header('Cache-Control', 'no-store');
  if (!session) {
    return c.json({ authenticated: false, user: null });
  }
  const adminCreds = getAdminCredentials(c.env);
  return c.json({
    authenticated: true,
    user: {
      ...(session.role === 'user' && Number.isFinite(Number(session.sub))
        ? { id: Number(session.sub) }
        : {}),
      username: session.username || (session.role === 'admin' ? adminCreds.username : 'user'),
      email: session.email ?? null,
      role: session.role,
    },
  });
});

// ---------- User & Admin Bookmarks + Watch History Endpoints ----------

app.get('/api/user/bookmarks', async (c) => {
  const session = await getAuthenticatedSession(c);
  if (!session) {
    return c.json({ error: 'Unauthorized. Silakan login terlebih dahulu.' }, 401);
  }
  if (!c.env.DB) {
    return c.json({ error: 'Database D1 belum terhubung.' }, 503);
  }

  const accountKey = getAccountKey(session);
  const res = await runWithLibraryTables(c.env.DB, () =>
    c.env
      .DB!.prepare(
        `SELECT id, account_key, tmdb_id, media_type, post_slug, title, poster_url, backdrop_url,
              release_year, vote_average, release_type, resolution, created_at
       FROM bookmarks
       WHERE account_key = ?
       ORDER BY created_at DESC, id DESC
       LIMIT 200`
      )
      .bind(accountKey)
      .all<BookmarkRecord>()
  );

  c.header('Cache-Control', 'no-store');
  return c.json({ items: res.results ?? [] });
});

app.post('/api/user/bookmarks', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const session = await getAuthenticatedSession(c);
  if (!session) {
    return c.json({ error: 'Unauthorized. Silakan login terlebih dahulu.' }, 401);
  }
  if (!c.env.DB) {
    return c.json({ error: 'Database D1 belum terhubung.' }, 503);
  }

  const rawBody = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!rawBody) {
    return c.json({ error: 'Payload JSON tidak valid.' }, 400);
  }

  const validated = validateBookmarkPayload(rawBody);
  if (!validated.ok) {
    return c.json({ error: validated.error }, 400);
  }

  const d = validated.data;
  const accountKey = getAccountKey(session);
  const nowIso = new Date().toISOString();

  const item = await runWithLibraryTables(c.env.DB, () =>
    c.env
      .DB!.prepare(
        `INSERT INTO bookmarks (
        account_key, tmdb_id, media_type, post_slug, title, poster_url, backdrop_url,
        release_year, vote_average, release_type, resolution, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(account_key, media_type, tmdb_id) DO UPDATE SET
        post_slug = COALESCE(excluded.post_slug, bookmarks.post_slug),
        title = excluded.title,
        poster_url = CASE WHEN excluded.poster_url != '' THEN excluded.poster_url ELSE bookmarks.poster_url END,
        backdrop_url = COALESCE(excluded.backdrop_url, bookmarks.backdrop_url),
        release_year = COALESCE(excluded.release_year, bookmarks.release_year),
        vote_average = COALESCE(excluded.vote_average, bookmarks.vote_average),
        release_type = COALESCE(excluded.release_type, bookmarks.release_type),
        resolution = COALESCE(excluded.resolution, bookmarks.resolution)
      RETURNING *`
      )
      .bind(
        accountKey,
        d.tmdb_id,
        d.media_type,
        d.post_slug,
        d.title,
        d.poster_url,
        d.backdrop_url,
        d.release_year,
        d.vote_average,
        d.release_type,
        d.resolution,
        nowIso
      )
      .first<BookmarkRecord>()
  );

  c.header('Cache-Control', 'no-store');
  return c.json({ ok: true, item }, 201);
});

app.delete('/api/user/bookmarks/:mediaType/:tmdbId', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const session = await getAuthenticatedSession(c);
  if (!session) {
    return c.json({ error: 'Unauthorized. Silakan login terlebih dahulu.' }, 401);
  }
  if (!c.env.DB) {
    return c.json({ error: 'Database D1 belum terhubung.' }, 503);
  }

  const rawType = c.req.param('mediaType');
  const tmdbId = Number.parseInt(c.req.param('tmdbId'), 10);
  if ((rawType !== 'movie' && rawType !== 'tv') || !Number.isInteger(tmdbId) || tmdbId <= 0) {
    return c.json({ error: 'Parameter mediaType atau tmdbId tidak valid.' }, 400);
  }

  const accountKey = getAccountKey(session);
  await runWithLibraryTables(c.env.DB, () =>
    c.env
      .DB!.prepare('DELETE FROM bookmarks WHERE account_key = ? AND media_type = ? AND tmdb_id = ?')
      .bind(accountKey, rawType, tmdbId)
      .run()
  );

  c.header('Cache-Control', 'no-store');
  return c.json({ ok: true });
});

app.get('/api/user/history', async (c) => {
  const session = await getAuthenticatedSession(c);
  if (!session) {
    return c.json({ error: 'Unauthorized. Silakan login terlebih dahulu.' }, 401);
  }
  if (!c.env.DB) {
    return c.json({ error: 'Database D1 belum terhubung.' }, 503);
  }

  const accountKey = getAccountKey(session);
  const res = await runWithLibraryTables(c.env.DB, () =>
    c.env
      .DB!.prepare(
        `SELECT id, account_key, tmdb_id, media_type, post_slug, title, poster_url, backdrop_url,
              release_year, vote_average, release_type, resolution,
              season_number, episode_number, episode_title,
              position_seconds, duration_seconds, watched_at
       FROM watch_history
       WHERE account_key = ?
       ORDER BY watched_at DESC, id DESC
       LIMIT 100`
      )
      .bind(accountKey)
      .all<WatchHistoryRecord>()
  );

  c.header('Cache-Control', 'no-store');
  return c.json({ items: res.results ?? [] });
});

app.post('/api/user/history', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const session = await getAuthenticatedSession(c);
  if (!session) {
    return c.json({ error: 'Unauthorized. Silakan login terlebih dahulu.' }, 401);
  }
  if (!c.env.DB) {
    return c.json({ error: 'Database D1 belum terhubung.' }, 503);
  }

  const rawBody = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!rawBody) {
    return c.json({ error: 'Payload JSON tidak valid.' }, 400);
  }

  const validated = validateWatchHistoryPayload(rawBody);
  if (!validated.ok) {
    return c.json({ error: validated.error }, 400);
  }

  const d = validated.data;
  const accountKey = getAccountKey(session);
  const nowIso = new Date().toISOString();

  const item = await runWithLibraryTables(c.env.DB, () =>
    c.env
      .DB!.prepare(
        `INSERT INTO watch_history (
        account_key, tmdb_id, media_type, post_slug, title, poster_url, backdrop_url,
        release_year, vote_average, release_type, resolution,
        season_number, episode_number, episode_title,
        position_seconds, duration_seconds, watched_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(account_key, media_type, tmdb_id) DO UPDATE SET
        post_slug = COALESCE(excluded.post_slug, watch_history.post_slug),
        title = excluded.title,
        poster_url = CASE WHEN excluded.poster_url != '' THEN excluded.poster_url ELSE watch_history.poster_url END,
        backdrop_url = COALESCE(excluded.backdrop_url, watch_history.backdrop_url),
        release_year = COALESCE(excluded.release_year, watch_history.release_year),
        vote_average = COALESCE(excluded.vote_average, watch_history.vote_average),
        release_type = COALESCE(excluded.release_type, watch_history.release_type),
        resolution = COALESCE(excluded.resolution, watch_history.resolution),
        season_number = excluded.season_number,
        episode_number = excluded.episode_number,
        episode_title = excluded.episode_title,
        position_seconds = excluded.position_seconds,
        duration_seconds = COALESCE(excluded.duration_seconds, watch_history.duration_seconds),
        watched_at = excluded.watched_at
      RETURNING *`
      )
      .bind(
        accountKey,
        d.tmdb_id,
        d.media_type,
        d.post_slug,
        d.title,
        d.poster_url,
        d.backdrop_url,
        d.release_year,
        d.vote_average,
        d.release_type,
        d.resolution,
        d.season_number,
        d.episode_number,
        d.episode_title,
        d.position_seconds,
        d.duration_seconds,
        nowIso
      )
      .first<WatchHistoryRecord>()
  );

  c.header('Cache-Control', 'no-store');
  return c.json({ ok: true, item });
});

app.delete('/api/user/history/:mediaType/:tmdbId', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const session = await getAuthenticatedSession(c);
  if (!session) {
    return c.json({ error: 'Unauthorized. Silakan login terlebih dahulu.' }, 401);
  }
  if (!c.env.DB) {
    return c.json({ error: 'Database D1 belum terhubung.' }, 503);
  }

  const rawType = c.req.param('mediaType');
  const tmdbId = Number.parseInt(c.req.param('tmdbId'), 10);
  if ((rawType !== 'movie' && rawType !== 'tv') || !Number.isInteger(tmdbId) || tmdbId <= 0) {
    return c.json({ error: 'Parameter mediaType atau tmdbId tidak valid.' }, 400);
  }

  const accountKey = getAccountKey(session);
  await runWithLibraryTables(c.env.DB, () =>
    c.env
      .DB!.prepare(
        'DELETE FROM watch_history WHERE account_key = ? AND media_type = ? AND tmdb_id = ?'
      )
      .bind(accountKey, rawType, tmdbId)
      .run()
  );

  c.header('Cache-Control', 'no-store');
  return c.json({ ok: true });
});

app.delete('/api/user/history', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const session = await getAuthenticatedSession(c);
  if (!session) {
    return c.json({ error: 'Unauthorized. Silakan login terlebih dahulu.' }, 401);
  }
  if (!c.env.DB) {
    return c.json({ error: 'Database D1 belum terhubung.' }, 503);
  }

  const accountKey = getAccountKey(session);
  await runWithLibraryTables(c.env.DB, () =>
    c.env.DB!.prepare('DELETE FROM watch_history WHERE account_key = ?').bind(accountKey).run()
  );

  c.header('Cache-Control', 'no-store');
  return c.json({ ok: true });
});

// ---------- Protected Admin CMS Endpoints ----------

app.use('/api/admin/*', async (c, next) => {
  if (c.req.method !== 'GET' && !isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }
  c.header('Cache-Control', 'no-store');
  await next();
});

async function enforceHighlightCap(
  db: D1Database,
  column: 'is_featured' | 'is_trending',
  maxCount: number,
  keepPostId?: number
): Promise<Array<{ id: number; title: string }>> {
  try {
    const res = await db
      .prepare(
        `SELECT id, title
         FROM posts
         WHERE ${column} = 1
         ORDER BY updated_at DESC, published_at DESC, id DESC`
      )
      .all<{ id: number; title: string }>();

    const rows = (res.results ?? []).filter(
      (r) => Number.isInteger(Number(r.id)) && Number(r.id) > 0
    );
    if (rows.length <= maxCount) {
      return [];
    }

    const keptIds = new Set<number>();
    if (typeof keepPostId === 'number' && rows.some((r) => Number(r.id) === keepPostId)) {
      keptIds.add(keepPostId);
    }
    for (const row of rows) {
      if (keptIds.size >= maxCount) break;
      keptIds.add(Number(row.id));
    }

    const evicted = rows.filter((r) => !keptIds.has(Number(r.id)));
    if (evicted.length === 0) {
      return [];
    }

    const evictedIds = evicted.map((r) => Number(r.id));
    const CHUNK_SIZE = 50;
    for (let i = 0; i < evictedIds.length; i += CHUNK_SIZE) {
      const chunk = evictedIds.slice(i, i + CHUNK_SIZE);
      const placeholders = chunk.map(() => '?').join(', ');
      await db
        .prepare(`UPDATE posts SET ${column} = 0 WHERE id IN (${placeholders})`)
        .bind(...chunk)
        .run();
    }

    return evicted.map((r) => ({ id: Number(r.id), title: String(r.title ?? '') }));
  } catch (err) {
    console.error(`Failed to enforce ${column} cap:`, err);
    return [];
  }
}

app.get('/api/admin/posts', async (c) => {
  if (!c.env.DB) {
    return c.json({ error: 'Database D1 belum terhubung.' }, 503);
  }

  const page = Math.max(1, Number.parseInt(c.req.query('page') || '1', 10) || 1);
  const limit = Math.min(50, Math.max(1, Number.parseInt(c.req.query('limit') || '12', 10) || 12));
  const offset = (page - 1) * limit;
  const statusFilter = c.req.query('status');
  const mediaTypeFilter = c.req.query('media_type');
  const highlightFilter = c.req.query('highlight')?.trim().toLowerCase();
  const featuredFlag = c.req.query('featured') === '1';
  const trendingFlag = c.req.query('trending') === '1';
  const langFilter = (c.req.query('lang') || c.req.query('original_language'))
    ?.trim()
    .toLowerCase();
  const sortParam = c.req.query('sort')?.trim().toLowerCase() || 'updated_desc';
  const orderClause = ADMIN_POST_SORT_SQL[sortParam] ?? ADMIN_POST_SORT_SQL.updated_desc;
  const search = c.req.query('q')?.trim();

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (mediaTypeFilter === 'movie' || mediaTypeFilter === 'tv') {
    conditions.push('media_type = ?');
    params.push(mediaTypeFilter);
  }
  if (statusFilter === 'draft' || statusFilter === 'published') {
    conditions.push('status = ?');
    params.push(statusFilter);
  }
  if (highlightFilter === 'featured' || (featuredFlag && !trendingFlag)) {
    conditions.push('is_featured = 1');
  } else if (highlightFilter === 'trending' || (trendingFlag && !featuredFlag)) {
    conditions.push('is_trending = 1');
  } else if (highlightFilter === 'both' || (featuredFlag && trendingFlag)) {
    conditions.push('(is_featured = 1 AND is_trending = 1)');
  }
  if (langFilter === 'unknown' || langFilter === 'none') {
    conditions.push("(original_language IS NULL OR TRIM(original_language) = '')");
  } else if (
    langFilter &&
    langFilter !== 'all' &&
    /^[a-z]{2,5}(?:-[a-z0-9]{2,4})?$/.test(langFilter)
  ) {
    conditions.push("LOWER(TRIM(COALESCE(original_language, ''))) = ?");
    params.push(langFilter);
  }
  if (search) {
    conditions.push('(title LIKE ? OR CAST(tmdb_id AS TEXT) LIKE ?)');
    params.push(`%${search}%`, `%${search}%`);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const fetchAdminPostsList = () =>
    c.env
      .DB!.prepare(
        `SELECT ${ADMIN_POST_COLUMNS}
       FROM posts
       ${whereClause}
       ${orderClause}
       LIMIT ? OFFSET ?`
      )
      .bind(...params, limit, offset)
      .all<PostRecord>();

  const fetchAdminStats = () =>
    c.env
      .DB!.prepare(
        `SELECT
           COUNT(*) AS total_all,
           COALESCE(SUM(CASE WHEN media_type = 'movie' THEN 1 ELSE 0 END), 0) AS total_movies,
           COALESCE(SUM(CASE WHEN media_type = 'tv' THEN 1 ELSE 0 END), 0) AS total_tv,
           COALESCE(SUM(CASE WHEN status = 'published' THEN 1 ELSE 0 END), 0) AS total_published,
           COALESCE(SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END), 0) AS total_draft,
           COALESCE(SUM(CASE WHEN is_featured = 1 THEN 1 ELSE 0 END), 0) AS total_featured,
           COALESCE(SUM(CASE WHEN is_trending = 1 THEN 1 ELSE 0 END), 0) AS total_trending,
           COALESCE(SUM(CASE WHEN is_featured = 1 AND is_trending = 1 THEN 1 ELSE 0 END), 0) AS total_featured_and_trending,
           COALESCE(SUM(CASE WHEN original_language IS NULL OR TRIM(original_language) = '' THEN 1 ELSE 0 END), 0) AS total_missing_language
         FROM posts`
      )
      .first<{
        total_all: number;
        total_movies: number;
        total_tv: number;
        total_published: number;
        total_draft: number;
        total_featured: number;
        total_trending: number;
        total_featured_and_trending: number;
        total_missing_language: number;
      }>();

  const fetchCount = () =>
    c.env
      .DB!.prepare(`SELECT COUNT(*) AS total FROM posts ${whereClause}`)
      .bind(...params)
      .first<{ total: number }>();

  const fetchLanguages = () =>
    c.env
      .DB!.prepare(
        `SELECT LOWER(TRIM(original_language)) AS code, COUNT(*) AS count
         FROM posts
         WHERE original_language IS NOT NULL AND TRIM(original_language) != ''
         GROUP BY LOWER(TRIM(original_language))
         ORDER BY count DESC, code ASC`
      )
      .all<{ code: string; count: number }>();

  let [listRes, countRes, statsRes, languagesRes] = await Promise.all([
    fetchAdminPostsList().catch(async (err) => {
      if (isMissingEditedAtColumnError(err)) {
        await ensurePostsEditedAtColumn(c.env.DB!);
        return fetchAdminPostsList();
      }
      throw err;
    }),
    fetchCount(),
    fetchAdminStats(),
    fetchLanguages().catch(() => ({ results: [] as { code: string; count: number }[] })),
  ]);

  // Self-heal legacy rows if Featured (> 12) or Trending (> 20) exceeded the rolling limit
  const exceededFeatured = Number(statsRes?.total_featured ?? 0) > MAX_FEATURED_POSTS;
  const exceededTrending = Number(statsRes?.total_trending ?? 0) > MAX_TRENDING_POSTS;
  if (exceededFeatured || exceededTrending) {
    if (exceededFeatured) {
      await enforceHighlightCap(c.env.DB, 'is_featured', MAX_FEATURED_POSTS);
    }
    if (exceededTrending) {
      await enforceHighlightCap(c.env.DB, 'is_trending', MAX_TRENDING_POSTS);
    }
    [listRes, countRes, statsRes] = await Promise.all([
      fetchAdminPostsList(),
      fetchCount(),
      fetchAdminStats(),
    ]);
  }

  const total = Number(countRes?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const languages = (languagesRes.results ?? [])
    .filter((row) => typeof row.code === 'string' && row.code.trim().length > 0)
    .map((row) => ({
      code: row.code.trim().toLowerCase(),
      count: Number(row.count ?? 0),
    }));

  return c.json({
    items: listRes.results ?? [],
    page,
    limit,
    total,
    totalPages,
    languages,
    limits: {
      featured: MAX_FEATURED_POSTS,
      trending: MAX_TRENDING_POSTS,
    },
    stats: {
      totalAll: Number(statsRes?.total_all ?? 0),
      totalMovies: Number(statsRes?.total_movies ?? 0),
      totalTv: Number(statsRes?.total_tv ?? 0),
      totalPublished: Number(statsRes?.total_published ?? 0),
      totalDraft: Number(statsRes?.total_draft ?? 0),
      totalFeatured: Number(statsRes?.total_featured ?? 0),
      totalTrending: Number(statsRes?.total_trending ?? 0),
      totalFeaturedAndTrending: Number(statsRes?.total_featured_and_trending ?? 0),
      totalMissingLanguage: Number(statsRes?.total_missing_language ?? 0),
    },
  });
});

app.get('/api/admin/posts/:id/episodes', async (c) => {
  if (!c.env.DB) {
    return c.json({ error: 'Database D1 belum terhubung.' }, 503);
  }

  const id = Number.parseInt(c.req.param('id'), 10);
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: 'ID postingan tidak valid.' }, 400);
  }

  const episodes = await fetchEpisodesForPost(c.env.DB, id);
  return c.json({ episodes });
});

app.post('/api/admin/posts', async (c) => {
  if (!c.env.DB) {
    return c.json({ error: 'Database D1 belum terhubung.' }, 503);
  }

  const rawBody = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!rawBody) {
    return c.json({ error: 'Payload JSON tidak valid.' }, 400);
  }

  const validated = validatePostPayload(rawBody);
  if (!validated.ok) {
    return c.json({ error: validated.error }, 400);
  }

  const data = validated.data;
  const uniqueSlug = await ensureUniqueSlug(c.env.DB, data.slug);
  const nowIso = new Date().toISOString();

  const result = await c.env.DB.prepare(
    `INSERT INTO posts (
      tmdb_id, media_type, title, slug, video_url, video_servers, thumbnail_url,
      backdrop_url, quality_label, release_type, resolution, series_status, release_year, original_language, vote_average,
      markdown_content, is_featured, is_trending, status, published_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    RETURNING *`
  )
    .bind(
      data.tmdb_id,
      data.media_type,
      data.title,
      uniqueSlug,
      data.video_url,
      data.video_servers,
      data.thumbnail_url,
      data.backdrop_url,
      data.quality_label,
      data.release_type,
      data.resolution,
      data.series_status,
      data.release_year,
      data.original_language,
      data.vote_average,
      data.markdown_content,
      data.is_featured,
      data.is_trending,
      data.status,
      data.published_at,
      nowIso
    )
    .first<PostRecord>();

  if (result && data.media_type === 'tv' && data.episodes) {
    result.episodes = await syncPostEpisodes(c.env.DB, result.id, data.episodes, nowIso);
  }

  if (result && data.status === 'published') {
    await deleteMatchingContentRequestsForPost(c.env.DB, {
      tmdb_id: data.tmdb_id,
      media_type: data.media_type,
      title: data.title,
      release_year: data.release_year,
    });
  }

  const replacedFeatured =
    result && data.is_featured === 1
      ? await enforceHighlightCap(c.env.DB, 'is_featured', MAX_FEATURED_POSTS, result.id)
      : [];
  const replacedTrending =
    result && data.is_trending === 1
      ? await enforceHighlightCap(c.env.DB, 'is_trending', MAX_TRENDING_POSTS, result.id)
      : [];

  return c.json(
    {
      post: result,
      replaced: {
        featured: replacedFeatured.map((r) => r.title),
        trending: replacedTrending.map((r) => r.title),
      },
    },
    201
  );
});

function normalizeNullableText(v: string | null | undefined): string | null {
  if (typeof v !== 'string') return null;
  const trimmed = v.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeServerListJson(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const cleaned = parsed
      .filter((s): s is string => typeof s === 'string')
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
      .slice(0, 4);
    return cleaned.length > 0 ? JSON.stringify(cleaned) : null;
  } catch {
    return null;
  }
}

function arePostEpisodesUnchanged(
  existingEpisodes: EpisodeRecord[],
  incomingEpisodes: ValidatedEpisodeInput[] | null
): boolean {
  if (incomingEpisodes === null) return true;
  if (existingEpisodes.length !== incomingEpisodes.length) return false;

  const sortKey = (season: number, ep: number) => season * 100_000 + ep;
  const existingSorted = [...existingEpisodes].sort(
    (a, b) =>
      sortKey(a.season_number, a.episode_number) - sortKey(b.season_number, b.episode_number)
  );
  const incomingSorted = [...incomingEpisodes].sort(
    (a, b) =>
      sortKey(a.season_number, a.episode_number) - sortKey(b.season_number, b.episode_number)
  );

  for (let i = 0; i < existingSorted.length; i++) {
    const a = existingSorted[i];
    const b = incomingSorted[i];
    if (
      a.season_number !== b.season_number ||
      a.episode_number !== b.episode_number ||
      normalizeNullableText(a.title) !== normalizeNullableText(b.title) ||
      a.video_url.trim() !== b.video_url.trim() ||
      normalizeServerListJson(a.video_servers) !== normalizeServerListJson(b.video_servers)
    ) {
      return false;
    }
  }
  return true;
}

function isPostPayloadUnchanged(
  existing: PostRecord,
  existingEpisodes: EpisodeRecord[],
  data: ReturnType<typeof validatePostPayload> extends infer R
    ? R extends { ok: true; data: infer D }
      ? D
      : never
    : never,
  uniqueSlug: string
): boolean {
  const existingVote =
    existing.vote_average !== null && existing.vote_average !== undefined
      ? Math.round(Number(existing.vote_average) * 10) / 10
      : null;

  const sameFields =
    Number(existing.tmdb_id) === data.tmdb_id &&
    existing.media_type === data.media_type &&
    existing.title.trim() === data.title.trim() &&
    existing.slug.trim() === uniqueSlug.trim() &&
    existing.video_url.trim() === data.video_url.trim() &&
    normalizeServerListJson(existing.video_servers) ===
      normalizeServerListJson(data.video_servers) &&
    existing.thumbnail_url.trim() === data.thumbnail_url.trim() &&
    normalizeNullableText(existing.backdrop_url) === normalizeNullableText(data.backdrop_url) &&
    (existing.release_type ?? 'WEB-DL') === data.release_type &&
    (existing.series_status ?? null) === (data.series_status ?? null) &&
    normalizeNullableText(existing.release_year) === normalizeNullableText(data.release_year) &&
    normalizeNullableText(existing.original_language) ===
      normalizeNullableText(data.original_language) &&
    existingVote === data.vote_average &&
    normalizeNullableText(existing.markdown_content) ===
      normalizeNullableText(data.markdown_content) &&
    Number(existing.is_featured || 0) === data.is_featured &&
    Number(existing.is_trending || 0) === data.is_trending &&
    existing.status === data.status &&
    existing.published_at === data.published_at;

  if (!sameFields) return false;
  if (data.media_type === 'tv') {
    return arePostEpisodesUnchanged(existingEpisodes, data.episodes);
  }
  return true;
}

app.put('/api/admin/posts/:id', async (c) => {
  if (!c.env.DB) {
    return c.json({ error: 'Database D1 belum terhubung.' }, 503);
  }

  const id = Number.parseInt(c.req.param('id'), 10);
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: 'ID postingan tidak valid.' }, 400);
  }

  const rawBody = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!rawBody) {
    return c.json({ error: 'Payload JSON tidak valid.' }, 400);
  }

  const validated = validatePostPayload(rawBody);
  if (!validated.ok) {
    return c.json({ error: validated.error }, 400);
  }

  const fetchExisting = () =>
    c.env
      .DB!.prepare(`SELECT ${ADMIN_POST_COLUMNS} FROM posts WHERE id = ? LIMIT 1`)
      .bind(id)
      .first<PostRecord>();

  const existing = await fetchExisting().catch(async (err) => {
    if (isMissingEditedAtColumnError(err)) {
      await ensurePostsEditedAtColumn(c.env.DB!);
      return fetchExisting();
    }
    throw err;
  });

  if (!existing) {
    return c.json({ error: 'Postingan tidak ditemukan.' }, 404);
  }

  const data = validated.data;
  const uniqueSlug = await ensureUniqueSlug(c.env.DB, data.slug, id);
  const existingEpisodes =
    existing.media_type === 'tv' && data.media_type === 'tv'
      ? await fetchEpisodesForPost(c.env.DB, id)
      : [];

  if (isPostPayloadUnchanged(existing, existingEpisodes, data, uniqueSlug)) {
    if (existing.media_type === 'tv') {
      existing.episodes = existingEpisodes;
    }
    return c.json({ post: existing, unchanged: true });
  }

  const nowIso = new Date().toISOString();

  const runUpdate = () =>
    c.env
      .DB!.prepare(
        `UPDATE posts SET
        tmdb_id = ?,
        media_type = ?,
        title = ?,
        slug = ?,
        video_url = ?,
        video_servers = ?,
        thumbnail_url = ?,
        backdrop_url = ?,
        quality_label = ?,
        release_type = ?,
        resolution = ?,
        series_status = ?,
        release_year = ?,
        original_language = ?,
        vote_average = ?,
        markdown_content = ?,
        is_featured = ?,
        is_trending = ?,
        status = ?,
        published_at = ?,
        updated_at = ?,
        edited_at = ?
      WHERE id = ?
      RETURNING *`
      )
      .bind(
        data.tmdb_id,
        data.media_type,
        data.title,
        uniqueSlug,
        data.video_url,
        data.video_servers,
        data.thumbnail_url,
        data.backdrop_url,
        data.quality_label,
        data.release_type,
        data.resolution,
        data.series_status,
        data.release_year,
        data.original_language,
        data.vote_average,
        data.markdown_content,
        data.is_featured,
        data.is_trending,
        data.status,
        data.published_at,
        nowIso,
        nowIso,
        id
      )
      .first<PostRecord>();

  const updated = await runUpdate().catch(async (err) => {
    if (isMissingEditedAtColumnError(err)) {
      await ensurePostsEditedAtColumn(c.env.DB!);
      return runUpdate();
    }
    throw err;
  });

  if (!updated) {
    return c.json({ error: 'Postingan tidak ditemukan.' }, 404);
  }

  if (data.media_type === 'tv') {
    updated.episodes = await syncPostEpisodes(c.env.DB, updated.id, data.episodes, nowIso);
  } else {
    // Clean up any leftover episodes if converted from tv to movie
    await c.env.DB.prepare('DELETE FROM episodes WHERE post_id = ?').bind(updated.id).run();
  }

  if (data.status === 'published') {
    await deleteMatchingContentRequestsForPost(c.env.DB, {
      tmdb_id: data.tmdb_id,
      media_type: data.media_type,
      title: data.title,
      release_year: data.release_year,
    });
  }

  const replacedFeatured =
    data.is_featured === 1
      ? await enforceHighlightCap(c.env.DB, 'is_featured', MAX_FEATURED_POSTS, updated.id)
      : [];
  const replacedTrending =
    data.is_trending === 1
      ? await enforceHighlightCap(c.env.DB, 'is_trending', MAX_TRENDING_POSTS, updated.id)
      : [];

  return c.json({
    post: updated,
    unchanged: false,
    replaced: {
      featured: replacedFeatured.map((r) => r.title),
      trending: replacedTrending.map((r) => r.title),
    },
  });
});

app.delete('/api/admin/posts/:id', async (c) => {
  if (!c.env.DB) {
    return c.json({ error: 'Database D1 belum terhubung.' }, 503);
  }

  const id = Number.parseInt(c.req.param('id'), 10);
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: 'ID postingan tidak valid.' }, 400);
  }

  await c.env.DB.prepare('DELETE FROM episodes WHERE post_id = ?').bind(id).run();
  const res = await c.env.DB.prepare('DELETE FROM posts WHERE id = ?').bind(id).run();
  if (!res.meta.changes) {
    return c.json({ error: 'Postingan tidak ditemukan.' }, 404);
  }

  return c.json({ ok: true });
});

app.put('/api/settings', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }
  if (!c.env.DB) {
    return c.json({ error: 'Database D1 belum terhubung.' }, 503);
  }

  const rawBody = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!rawBody) {
    return c.json({ error: 'Payload JSON tidak valid.' }, 400);
  }

  type SettingKey = 'tmdb_api_key' | 'video_source_worker_url' | 'donation_url' | 'donation_note';
  const updates: { key: SettingKey; value: string }[] = [];

  if ('tmdb_api_key' in rawBody) {
    if (typeof rawBody.tmdb_api_key !== 'string') {
      return c.json({ error: 'tmdb_api_key harus berupa teks.' }, 400);
    }
    const val = rawBody.tmdb_api_key.trim();
    if (val.length > 1024) {
      return c.json({ error: 'tmdb_api_key terlalu panjang (maksimal 1024 karakter).' }, 400);
    }
    updates.push({ key: 'tmdb_api_key', value: val });
  }

  if ('video_source_worker_url' in rawBody) {
    if (typeof rawBody.video_source_worker_url !== 'string') {
      return c.json({ error: 'video_source_worker_url harus berupa teks.' }, 400);
    }
    const val = rawBody.video_source_worker_url.trim().replace(/\/+$/, '');
    if (val && !isSafeHttpUrl(val)) {
      return c.json(
        { error: 'video_source_worker_url harus berupa URL http/https yang valid.' },
        400
      );
    }
    updates.push({ key: 'video_source_worker_url', value: val });
  }

  if ('donation_url' in rawBody) {
    if (typeof rawBody.donation_url !== 'string') {
      return c.json({ error: 'donation_url harus berupa teks.' }, 400);
    }
    const val = rawBody.donation_url.trim();
    if (val && !isSafeHttpUrl(val)) {
      return c.json({ error: 'donation_url harus berupa URL http/https yang valid.' }, 400);
    }
    updates.push({ key: 'donation_url', value: val });
  }

  if ('donation_note' in rawBody) {
    if (typeof rawBody.donation_note !== 'string') {
      return c.json({ error: 'donation_note harus berupa teks.' }, 400);
    }
    const val = rawBody.donation_note.trim();
    if (val.length > 500) {
      return c.json({ error: 'donation_note terlalu panjang (maksimal 500 karakter).' }, 400);
    }
    updates.push({ key: 'donation_note', value: val });
  }

  if (
    updates.length === 0 &&
    (rawBody.key === 'tmdb_api_key' ||
      rawBody.key === 'video_source_worker_url' ||
      rawBody.key === 'donation_url' ||
      rawBody.key === 'donation_note')
  ) {
    if (typeof rawBody.value !== 'string') {
      return c.json({ error: `${rawBody.key} harus berupa teks.` }, 400);
    }
    const val = rawBody.value.trim();
    if (
      (rawBody.key === 'video_source_worker_url' || rawBody.key === 'donation_url') &&
      val &&
      !isSafeHttpUrl(val)
    ) {
      return c.json({ error: `${rawBody.key} harus berupa URL http/https yang valid.` }, 400);
    }
    if (rawBody.key === 'donation_note' && val.length > 500) {
      return c.json({ error: 'donation_note terlalu panjang (maksimal 500 karakter).' }, 400);
    }
    updates.push({
      key: rawBody.key,
      value: rawBody.key === 'video_source_worker_url' ? val.replace(/\/+$/, '') : val,
    });
  }

  if (updates.length === 0) {
    return c.json(
      {
        error:
          'Minimal satu field pengaturan (tmdb_api_key, video_source_worker_url, donation_url, atau donation_note) wajib disertakan.',
      },
      400
    );
  }

  const nowIso = new Date().toISOString();

  try {
    const statements = updates.map((item) =>
      c.env
        .DB!.prepare(
          `INSERT INTO settings (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           value = excluded.value,
           updated_at = excluded.updated_at`
        )
        .bind(item.key, item.value, nowIso)
    );
    await c.env.DB.batch(statements);

    const [activeKey, activeWorkerUrl, donation] = await Promise.all([
      getResolvedTmdbApiKey(c.env),
      getResolvedVideoSourceWorkerUrl(c.env),
      getResolvedDonationSettings(c.env),
    ]);
    c.header('Cache-Control', 'no-store');
    return c.json({
      ok: true,
      tmdb_api_key: activeKey,
      video_source_worker_url: activeWorkerUrl,
      donation_url: donation.donationUrl,
      donation_note: donation.donationNote,
      updated_at: nowIso,
    });
  } catch (err) {
    console.error('PUT /api/settings error:', err);
    return c.json({ error: 'Gagal menyimpan pengaturan ke database D1.' }, 500);
  }
});

// ---------- Google Drive Quick Auth (credentials.json Raw URL), Video Browser & Stream Proxy ----------

function renderGdriveCallbackHtml(params: {
  ok: boolean;
  origin: string;
  email?: string | null;
  name?: string | null;
  error?: string | null;
}): Response {
  const payload = {
    type: 'cv-gdrive-auth',
    ok: params.ok,
    email: params.email ?? null,
    name: params.name ?? null,
    error: params.error ?? null,
  };
  const safePayloadJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const safeOriginJson = JSON.stringify(params.origin).replace(/</g, '\\u003c');
  const fallbackAdminUrl = params.ok
    ? '/admin?gdrive=connected'
    : `/admin?gdrive_error=${encodeURIComponent(params.error || 'Otorisasi Google Drive gagal.')}`;
  const safeFallbackUrlJson = JSON.stringify(fallbackAdminUrl).replace(/</g, '\\u003c');
  const titleText = params.ok ? 'Google Drive Terhubung' : 'Otorisasi Google Drive Gagal';
  const bodyText = params.ok
    ? `Berhasil terhubung${params.email ? ` sebagai ${escapeTelegramHtml(params.email)}` : ''}. Jendela ini akan tertutup otomatis...`
    : escapeTelegramHtml(params.error || 'Otorisasi dibatalkan atau gagal.');

  const html = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="robots" content="noindex, nofollow" />
  <title>${titleText}</title>
  <style>
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #09090d; color: #ededf2; display: grid; place-items: center; min-height: 100vh; padding: 24px; }
    .card { max-width: 420px; width: 100%; background: #111118; border: 1px solid #1f1f2a; border-radius: 16px; padding: 24px; text-align: center; }
    h1 { margin: 0 0 8px; font-size: 18px; }
    p { margin: 0; font-size: 13px; color: #a3a3b3; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${titleText}</h1>
    <p>${bodyText}</p>
  </div>
  <script>
    (function () {
      var payload = ${safePayloadJson};
      var origin = ${safeOriginJson};
      var fallbackUrl = ${safeFallbackUrlJson};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(payload, origin);
          window.close();
          return;
        }
      } catch (e) {}
      window.location.replace(fallbackUrl);
    })();
  </script>
</body>
</html>`;

  return new Response(html, {
    status: params.ok ? 200 : 400,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}

app.get('/api/admin/gdrive/status', async (c) => {
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }

  const reqOrigin = new URL(c.req.url).origin;
  const redirectUri = `${reqOrigin}/api/admin/gdrive/callback`;

  if (!c.env.DB) {
    return c.json({
      configured: false,
      connected: false,
      credentialsUrl: '',
      projectId: null,
      clientIdMasked: null,
      redirectUri,
      account: null,
      connectedAt: null,
      expiresAt: null,
    });
  }

  const [credentialsUrl, config, tokens] = await Promise.all([
    readGdriveSettingText(c.env.DB, GDRIVE_SETTINGS_KEYS.CREDENTIALS_URL),
    readGdriveSettingJson<StoredGoogleOAuthConfig>(c.env.DB, GDRIVE_SETTINGS_KEYS.OAUTH_CONFIG),
    readGdriveSettingJson<StoredGoogleDriveTokens>(c.env.DB, GDRIVE_SETTINGS_KEYS.TOKENS),
  ]);

  const connected = Boolean(
    config &&
    tokens?.access_token &&
    (tokens.expires_at > Date.now() + 15_000 || Boolean(tokens.refresh_token))
  );

  c.header('Cache-Control', 'no-store');
  return c.json({
    configured: Boolean(config),
    connected,
    canUpload: connected && hasGdriveUploadScope(tokens?.scope),
    credentialsUrl: credentialsUrl || '',
    projectId: config?.project_id ?? null,
    clientIdMasked: config ? maskClientId(config.client_id) : null,
    redirectUri,
    account: connected
      ? {
          email: tokens?.account_email ?? null,
          name: tokens?.account_name ?? null,
          picture: tokens?.account_picture ?? null,
        }
      : null,
    connectedAt: connected ? (tokens?.connected_at ?? null) : null,
    expiresAt: connected ? (tokens?.expires_at ?? null) : null,
  });
});

app.post('/api/admin/gdrive/auth-start', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }
  if (!c.env.DB) {
    return c.json({ error: 'Database D1 belum terhubung.' }, 503);
  }

  const jwtSecret = getJwtSecret(c.env);
  if (!jwtSecret) {
    return c.json({ error: 'JWT_SECRET belum dikonfigurasi pada server.' }, 500);
  }

  const rawBody = await c.req
    .json<Record<string, unknown>>()
    .catch((): Record<string, unknown> => ({}));
  const rawCredentialsUrl =
    typeof rawBody.credentials_url === 'string' ? rawBody.credentials_url.trim() : '';
  const rawCredentialsJson = rawBody.credentials_json;

  let activeConfig: StoredGoogleOAuthConfig | null = null;
  let savedCredentialsUrl: string | null = null;

  if (rawCredentialsUrl) {
    const normalized = normalizeCredentialsRawUrl(rawCredentialsUrl);
    if (!normalized.ok) {
      return c.json({ error: normalized.error }, 400);
    }

    const parsedHost = new URL(normalized.url).hostname;
    if (isBlockedInternalHostname(parsedHost)) {
      return c.json({ error: 'Host URL credentials.json tidak diizinkan.' }, 403);
    }

    try {
      const remoteRes = await fetch(normalized.url, {
        headers: { Accept: 'application/json, text/plain, */*' },
        redirect: 'follow',
        signal: AbortSignal.timeout(8000),
      });
      if (!remoteRes.ok) {
        return c.json(
          {
            error: `Gagal mengambil credentials.json dari URL (HTTP ${remoteRes.status}). Pastikan Gist/GitHub raw URL dapat diakses.`,
          },
          400
        );
      }

      const contentLength = Number.parseInt(remoteRes.headers.get('Content-Length') || '0', 10);
      if (Number.isFinite(contentLength) && contentLength > MAX_CREDENTIALS_JSON_BYTES) {
        return c.json({ error: 'Ukuran file credentials.json melebihi batas aman (64 KB).' }, 400);
      }

      const rawText = await remoteRes.text();
      const parsed = parseGoogleOAuthCredentialsJson(rawText);
      if (!parsed.ok) {
        return c.json({ error: parsed.error }, 400);
      }

      activeConfig = parsed.config;
      savedCredentialsUrl = normalized.url;

      await writeGdriveSettings(c.env.DB, [
        { key: GDRIVE_SETTINGS_KEYS.CREDENTIALS_URL, value: normalized.url },
        { key: GDRIVE_SETTINGS_KEYS.OAUTH_CONFIG, value: JSON.stringify(parsed.config) },
      ]);
    } catch (err) {
      console.error('Failed to fetch Google Drive credentials.json:', err);
      return c.json({ error: 'Gagal mengunduh file credentials.json dari raw URL tersebut.' }, 502);
    }
  } else if (
    rawCredentialsJson !== undefined &&
    rawCredentialsJson !== null &&
    rawCredentialsJson !== ''
  ) {
    const parsed = parseGoogleOAuthCredentialsJson(rawCredentialsJson);
    if (!parsed.ok) {
      return c.json({ error: parsed.error }, 400);
    }
    activeConfig = parsed.config;
    savedCredentialsUrl = '';
    await writeGdriveSettings(c.env.DB, [
      { key: GDRIVE_SETTINGS_KEYS.CREDENTIALS_URL, value: '' },
      { key: GDRIVE_SETTINGS_KEYS.OAUTH_CONFIG, value: JSON.stringify(parsed.config) },
    ]);
  } else {
    activeConfig = await readGdriveSettingJson<StoredGoogleOAuthConfig>(
      c.env.DB,
      GDRIVE_SETTINGS_KEYS.OAUTH_CONFIG
    );
    savedCredentialsUrl = await readGdriveSettingText(
      c.env.DB,
      GDRIVE_SETTINGS_KEYS.CREDENTIALS_URL
    );
  }

  if (!activeConfig) {
    return c.json(
      {
        error:
          'Masukkan Raw URL file credentials.json (Gist / GitHub Raw) atau unggah file credentials.json terlebih dahulu.',
      },
      400
    );
  }

  const reqOrigin = new URL(c.req.url).origin;
  const callbackUri = `${reqOrigin}/api/admin/gdrive/callback`;

  const { token: stateToken } = await signJwt('gdrive-oauth', jwtSecret, 600, {
    role: 'admin',
    username: auth.session.username || 'admin',
    email: callbackUri,
  });

  const oauthUrl = new URL(activeConfig.auth_uri);
  oauthUrl.searchParams.set('client_id', activeConfig.client_id);
  oauthUrl.searchParams.set('redirect_uri', callbackUri);
  oauthUrl.searchParams.set('response_type', 'code');
  oauthUrl.searchParams.set('scope', GDRIVE_OAUTH_SCOPES);
  oauthUrl.searchParams.set('access_type', 'offline');
  oauthUrl.searchParams.set('prompt', 'consent');
  oauthUrl.searchParams.set('include_granted_scopes', 'true');
  oauthUrl.searchParams.set('state', stateToken);

  c.header('Cache-Control', 'no-store');
  return c.json({
    ok: true,
    authUrl: oauthUrl.toString(),
    redirectUri: callbackUri,
    projectId: activeConfig.project_id,
    clientIdMasked: maskClientId(activeConfig.client_id),
    credentialsUrl: savedCredentialsUrl || '',
  });
});

app.get('/api/admin/gdrive/callback', async (c) => {
  const reqOrigin = new URL(c.req.url).origin;
  const oauthError = c.req.query('error')?.trim();
  if (oauthError) {
    return renderGdriveCallbackHtml({
      ok: false,
      origin: reqOrigin,
      error: `Otorisasi Google dibatalkan (${oauthError}).`,
    });
  }

  const code = c.req.query('code')?.trim() || '';
  const state = c.req.query('state')?.trim() || '';
  if (!code || !state) {
    return renderGdriveCallbackHtml({
      ok: false,
      origin: reqOrigin,
      error: 'Parameter code atau state OAuth tidak lengkap.',
    });
  }

  const jwtSecret = getJwtSecret(c.env);
  if (!jwtSecret || !c.env.DB) {
    return renderGdriveCallbackHtml({
      ok: false,
      origin: reqOrigin,
      error: 'Konfigurasi server atau D1 belum siap.',
    });
  }

  const verifiedState = await verifyJwt(state, jwtSecret);
  if (!verifiedState || verifiedState.sub !== 'gdrive-oauth' || verifiedState.role !== 'admin') {
    return renderGdriveCallbackHtml({
      ok: false,
      origin: reqOrigin,
      error: 'Sesi state OAuth tidak valid atau sudah kedaluwarsa. Silakan ulangi Quick Auth.',
    });
  }

  const config = await readGdriveSettingJson<StoredGoogleOAuthConfig>(
    c.env.DB,
    GDRIVE_SETTINGS_KEYS.OAUTH_CONFIG
  );
  if (!config) {
    return renderGdriveCallbackHtml({
      ok: false,
      origin: reqOrigin,
      error: 'Konfigurasi credentials.json tidak ditemukan di D1.',
    });
  }

  const redirectUri = verifiedState.email || `${reqOrigin}/api/admin/gdrive/callback`;

  try {
    const tokenBody = new URLSearchParams({
      code,
      client_id: config.client_id,
      client_secret: config.client_secret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    });

    const tokenRes = await fetch(config.token_uri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: tokenBody.toString(),
      signal: AbortSignal.timeout(10_000),
    });

    const tokenJson = (await tokenRes.json().catch(() => null)) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
      error?: string;
      error_description?: string;
    } | null;

    if (!tokenRes.ok || !tokenJson?.access_token) {
      return renderGdriveCallbackHtml({
        ok: false,
        origin: reqOrigin,
        error:
          tokenJson?.error_description ||
          tokenJson?.error ||
          'Gagal menukar kode OAuth dengan token akses Google Drive.',
      });
    }

    let accountEmail: string | null = null;
    let accountName: string | null = null;
    let accountPicture: string | null = null;

    try {
      const profileRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
        signal: AbortSignal.timeout(6000),
      });
      if (profileRes.ok) {
        const profile = (await profileRes.json()) as {
          email?: string;
          name?: string;
          picture?: string;
        };
        accountEmail = profile.email?.trim() || null;
        accountName = profile.name?.trim() || null;
        accountPicture =
          profile.picture?.trim() && profile.picture.startsWith('https://')
            ? profile.picture.trim()
            : null;
      }
    } catch {
      // Optional profile fetch; try Drive about fallback below
    }

    if (!accountEmail) {
      try {
        const aboutRes = await fetch(
          'https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress,photoLink)',
          {
            headers: { Authorization: `Bearer ${tokenJson.access_token}` },
            signal: AbortSignal.timeout(6000),
          }
        );
        if (aboutRes.ok) {
          const about = (await aboutRes.json()) as {
            user?: { displayName?: string; emailAddress?: string; photoLink?: string };
          };
          accountEmail = about.user?.emailAddress?.trim() || null;
          accountName = accountName || about.user?.displayName?.trim() || null;
          accountPicture =
            accountPicture ||
            (about.user?.photoLink?.startsWith('https://') ? about.user.photoLink : null);
        }
      } catch {
        // Ignore non-fatal profile lookup errors
      }
    }

    const previousTokens = await readGdriveSettingJson<StoredGoogleDriveTokens>(
      c.env.DB,
      GDRIVE_SETTINGS_KEYS.TOKENS
    );

    const nowIso = new Date().toISOString();
    const storedTokens: StoredGoogleDriveTokens = {
      access_token: tokenJson.access_token,
      refresh_token: tokenJson.refresh_token || previousTokens?.refresh_token || null,
      expires_at: Date.now() + Math.max(60, Number(tokenJson.expires_in ?? 3500)) * 1000,
      scope: tokenJson.scope || GDRIVE_OAUTH_SCOPES,
      account_email: accountEmail,
      account_name: accountName,
      account_picture: accountPicture,
      connected_at: nowIso,
    };

    await writeGdriveSettings(
      c.env.DB,
      [{ key: GDRIVE_SETTINGS_KEYS.TOKENS, value: JSON.stringify(storedTokens) }],
      nowIso
    );

    return renderGdriveCallbackHtml({
      ok: true,
      origin: reqOrigin,
      email: accountEmail,
      name: accountName,
    });
  } catch (err) {
    console.error('GET /api/admin/gdrive/callback error:', err);
    return renderGdriveCallbackHtml({
      ok: false,
      origin: reqOrigin,
      error: 'Terjadi kesalahan saat menyelesaikan login Google Drive.',
    });
  }
});

app.post('/api/admin/gdrive/logout', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }
  if (!c.env.DB) {
    return c.json({ error: 'Database D1 belum terhubung.' }, 503);
  }

  const rawBody = await c.req
    .json<Record<string, unknown>>()
    .catch((): Record<string, unknown> => ({}));
  const clearConfig = rawBody.clear_config === true;

  const existingTokens = await readGdriveSettingJson<StoredGoogleDriveTokens>(
    c.env.DB,
    GDRIVE_SETTINGS_KEYS.TOKENS
  );

  // Best-effort token revocation on Google OAuth
  const tokenToRevoke = existingTokens?.refresh_token || existingTokens?.access_token;
  if (tokenToRevoke) {
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(tokenToRevoke)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(5000),
    }).catch(() => undefined);
  }

  const keysToDelete: string[] = [GDRIVE_SETTINGS_KEYS.TOKENS];
  if (clearConfig) {
    keysToDelete.push(GDRIVE_SETTINGS_KEYS.OAUTH_CONFIG, GDRIVE_SETTINGS_KEYS.CREDENTIALS_URL);
  }
  await deleteGdriveSettings(c.env.DB, keysToDelete);

  c.header('Cache-Control', 'no-store');
  return c.json({ ok: true, clearedConfig: clearConfig });
});

app.get('/api/admin/gdrive/files', async (c) => {
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }

  const rawFolderId = (c.req.query('folderId') || 'root').trim() || 'root';
  if (!isValidDriveId(rawFolderId)) {
    return c.json({ error: 'Parameter folderId tidak valid.' }, 400);
  }

  const source = c.req.query('source') === 'shared' ? 'shared' : 'my-drive';
  const search = c.req.query('q')?.trim().slice(0, 100) || '';
  const pageToken = c.req.query('pageToken')?.trim() || '';

  const tokenResult = await getValidGdriveAccessToken(c.env);
  if (!tokenResult.ok) {
    return c.json({ error: tokenResult.error, code: tokenResult.code }, 401);
  }

  const driveUrl = new URL('https://www.googleapis.com/drive/v3/files');
  driveUrl.searchParams.set('q', buildDriveBrowseQuery({ folderId: rawFolderId, search, source }));
  driveUrl.searchParams.set(
    'fields',
    'nextPageToken,files(id,name,mimeType,size,modifiedTime,trashed,thumbnailLink,videoMediaMetadata(width,height,durationMillis))'
  );
  driveUrl.searchParams.set('orderBy', 'folder,name_natural');
  driveUrl.searchParams.set('pageSize', '50');
  driveUrl.searchParams.set('supportsAllDrives', 'true');
  driveUrl.searchParams.set('includeItemsFromAllDrives', 'true');
  if (pageToken) {
    driveUrl.searchParams.set('pageToken', pageToken);
  }

  try {
    const driveRes = await fetch(driveUrl.toString(), {
      headers: {
        Authorization: `Bearer ${tokenResult.accessToken}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(10_000),
    });

    if (driveRes.status === 401) {
      return c.json(
        {
          error: 'Sesi Google Drive tidak valid atau telah dicabut. Silakan login ulang.',
          code: 'REFRESH_FAILED',
        },
        401
      );
    }

    if (!driveRes.ok) {
      const errBody = (await driveRes.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      return c.json(
        {
          error:
            errBody?.error?.message || `Google Drive API mengembalikan status ${driveRes.status}.`,
        },
        502
      );
    }

    const driveJson = (await driveRes.json()) as {
      files?: RawGoogleDriveFile[];
      nextPageToken?: string;
    };

    const reqOrigin = new URL(c.req.url).origin;
    const folders: ValidatedDriveFolder[] = [];
    const videos: (ReturnType<typeof validateDriveVideoFile> & { streamUrl: string })[] = [];

    for (const file of driveJson.files ?? []) {
      if (file.trashed) continue;
      if (file.mimeType === 'application/vnd.google-apps.folder') {
        const folderId = typeof file.id === 'string' ? file.id.trim() : '';
        const folderName = typeof file.name === 'string' ? file.name.trim() : '';
        if (isValidDriveFileId(folderId) && folderName) {
          folders.push({
            id: folderId,
            name: folderName.slice(0, 200),
            modifiedTime: typeof file.modifiedTime === 'string' ? file.modifiedTime : null,
          });
        }
        continue;
      }

      const validated = validateDriveVideoFile(file);
      if (!validated) continue;

      const safeFilename = buildSafeDriveStreamFilename(validated.name, validated.extension);
      videos.push({
        ...validated,
        streamUrl: `${reqOrigin}/api/gdrive/stream/${validated.id}/${encodeURIComponent(safeFilename)}`,
      });
    }

    c.header('Cache-Control', 'no-store');
    return c.json({
      ok: true,
      folderId: rawFolderId,
      source,
      folders,
      videos,
      nextPageToken: driveJson.nextPageToken ?? null,
    });
  } catch (err) {
    console.error('GET /api/admin/gdrive/files error:', err);
    return c.json({ error: 'Gagal memuat daftar file dari Google Drive API.' }, 502);
  }
});

function parseTotalSizeFromContentRange(contentRange: string | null): string | null {
  if (!contentRange) return null;
  const match = contentRange.match(/\/(\d+)$/);
  return match ? match[1] : null;
}

async function handleGdriveVideoStream(c: Context<{ Bindings: Env }>): Promise<Response> {
  const fileId = c.req.param('fileId')?.trim() || '';
  const rawFilename = c.req.param('filename')?.trim() || '';

  if (!isValidDriveFileId(fileId)) {
    return c.json({ error: 'ID file Google Drive tidak valid.' }, 400);
  }

  let decodedFilename = rawFilename;
  try {
    decodedFilename = decodeURIComponent(rawFilename);
  } catch {
    // Use raw value for extension validation
  }

  const extFromUrl = extractAllowedVideoExtension(decodedFilename);
  if (!extFromUrl) {
    return c.json({ error: 'Hanya format video .mp4 dan .mkv yang diizinkan.' }, 400);
  }

  const tokenResult = await getValidGdriveAccessToken(c.env);
  if (!tokenResult.ok) {
    return c.json({ error: 'Sumber Google Drive sedang tidak terhubung.' }, 503);
  }

  // Verify Drive file metadata is genuinely an allowed MP4/MKV video (cached at edge for 10m)
  const cacheStorage =
    typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined;
  const metaCacheKey = new Request(`https://gdrive-meta.internal/v1/${fileId}`, { method: 'GET' });
  let validatedMeta: ReturnType<typeof validateDriveVideoFile> = null;

  if (cacheStorage) {
    const cachedMetaRes = await cacheStorage.match(metaCacheKey).catch(() => undefined);
    if (cachedMetaRes) {
      validatedMeta = (await cachedMetaRes.json().catch(() => null)) as ReturnType<
        typeof validateDriveVideoFile
      >;
    }
  }

  if (!validatedMeta) {
    try {
      const metaRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,trashed&supportsAllDrives=true`,
        {
          headers: {
            Authorization: `Bearer ${tokenResult.accessToken}`,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(8000),
        }
      );

      if (metaRes.status === 404) {
        return c.json({ error: 'File video tidak ditemukan di Google Drive.' }, 404);
      }
      if (!metaRes.ok) {
        return c.json({ error: `Gagal memeriksa metadata video (HTTP ${metaRes.status}).` }, 502);
      }

      const rawMeta = (await metaRes.json()) as RawGoogleDriveFile;
      validatedMeta = validateDriveVideoFile(rawMeta);
      if (!validatedMeta) {
        return c.json(
          { error: 'File ini ditolak karena bukan format video .mp4 atau .mkv yang valid.' },
          403
        );
      }

      if (cacheStorage) {
        const metaCacheRes = new Response(JSON.stringify(validatedMeta), {
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'public, max-age=600',
          },
        });
        const putPromise = cacheStorage.put(metaCacheKey, metaCacheRes).catch(() => undefined);
        try {
          c.executionCtx.waitUntil(putPromise);
        } catch {
          // Ignore in unit tests without ExecutionContext
        }
      }
    } catch (err) {
      console.error('GDrive stream metadata verification error:', err);
      return c.json({ error: 'Gagal memverifikasi file Google Drive.' }, 502);
    }
  }

  const upstreamHeaders: Record<string, string> = {
    Authorization: `Bearer ${tokenResult.accessToken}`,
  };
  const rangeHeader = c.req.header('Range');
  const safeRange =
    rangeHeader && /^bytes=\d*-\d*$/i.test(rangeHeader.trim()) ? rangeHeader.trim() : undefined;
  if (safeRange) {
    upstreamHeaders.Range = safeRange;
  }

  const isHead = c.req.method === 'HEAD';
  let usedRangeHeadFallback = false;
  const driveMediaUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&acknowledgeAbuse=true&supportsAllDrives=true`;

  try {
    let upstream: Response | null = null;
    try {
      upstream = await fetch(driveMediaUrl, {
        method: isHead ? 'HEAD' : 'GET',
        headers: upstreamHeaders,
        redirect: 'follow',
      });
    } catch (headErr) {
      if (!isHead) throw headErr;
    }

    if (isHead && (!upstream || (!upstream.ok && upstream.status !== 404))) {
      await upstream?.body?.cancel().catch(() => undefined);
      upstream = await fetch(driveMediaUrl, {
        method: 'GET',
        headers: {
          ...upstreamHeaders,
          Range: safeRange ?? 'bytes=0-0',
        },
        redirect: 'follow',
      });
      usedRangeHeadFallback = true;
    }

    if (!upstream) {
      return c.json({ error: 'Gagal mengalirkan video dari Google Drive.' }, 502);
    }

    if (!upstream.ok && upstream.status !== 206) {
      await upstream.body?.cancel().catch(() => undefined);
      return c.json({ error: `Upstream Google Drive status ${upstream.status}.` }, 502);
    }

    const safeFileName = buildSafeDriveStreamFilename(validatedMeta.name, validatedMeta.extension);
    const headers = new Headers();
    headers.set('Content-Type', validatedMeta.mimeType);
    headers.set('Accept-Ranges', 'bytes');
    headers.set('Content-Disposition', `inline; filename="${safeFileName}"`);
    headers.set('Access-Control-Allow-Origin', '*');
    headers.set('Access-Control-Allow-Headers', 'Range, Content-Type');
    headers.set('Access-Control-Expose-Headers', 'Content-Range, Accept-Ranges, Content-Length');
    headers.set('Cache-Control', 'private, max-age=300');
    headers.set('X-Content-Type-Options', 'nosniff');

    const contentRange = upstream.headers.get('Content-Range');
    const contentLength = upstream.headers.get('Content-Length');
    if (usedRangeHeadFallback && !safeRange) {
      const totalSize =
        parseTotalSizeFromContentRange(contentRange) ||
        (validatedMeta.sizeBytes ? String(validatedMeta.sizeBytes) : contentLength);
      if (totalSize) headers.set('Content-Length', totalSize);
    } else {
      if (contentRange) headers.set('Content-Range', contentRange);
      if (contentLength) {
        headers.set('Content-Length', contentLength);
      } else if (!safeRange && validatedMeta.sizeBytes) {
        headers.set('Content-Length', String(validatedMeta.sizeBytes));
      }
    }

    if (isHead) {
      await upstream.body?.cancel().catch(() => undefined);
    }

    const responseStatus =
      usedRangeHeadFallback && !safeRange ? 200 : upstream.status === 206 ? 206 : 200;

    return new Response(isHead ? null : upstream.body, {
      status: responseStatus,
      headers,
    });
  } catch (err) {
    console.error('GET /api/gdrive/stream error:', err);
    return c.json({ error: 'Gagal mengalirkan video dari Google Drive.' }, 502);
  }
}

app.get('/api/gdrive/stream/:fileId/:filename', handleGdriveVideoStream);
app.on('HEAD', '/api/gdrive/stream/:fileId/:filename', handleGdriveVideoStream);

// ---------- Admin S3-Compatible Bucket Storage (Ceph / Hugging Face / R2 / S3) ----------

app.get('/api/admin/s3/status', async (c) => {
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }

  const config = await getResolvedS3Config(c.env);
  const configured = isS3ConfigReady(config);

  if (!configured) {
    c.header('Cache-Control', 'no-store');
    return c.json({
      configured: false,
      reachable: false,
      provider: config.provider,
      endpoint: config.endpoint,
      region: config.region,
      bucket: config.bucket,
      publicUrl: config.publicUrl,
      forcePathStyle: config.forcePathStyle,
      listVersion: config.listVersion,
      uploadCutoff: config.uploadCutoff,
      chunkSize: config.chunkSize,
      uploadPrefix: config.uploadPrefix,
      hasCredentials: false,
      accessKeyIdMasked: null,
      secretAccessKeyMasked: null,
      source: config.source,
      buckets: [],
      error: null,
    });
  }

  const listed = await listS3Buckets(config, 8000);
  c.header('Cache-Control', 'no-store');

  if (!listed.ok) {
    return c.json({
      configured: true,
      reachable: false,
      provider: config.provider,
      endpoint: config.endpoint,
      region: config.region,
      bucket: config.bucket,
      publicUrl: config.publicUrl,
      forcePathStyle: config.forcePathStyle,
      listVersion: config.listVersion,
      uploadCutoff: config.uploadCutoff,
      chunkSize: config.chunkSize,
      uploadPrefix: config.uploadPrefix,
      hasCredentials: true,
      accessKeyIdMasked: maskS3Credential(config.accessKeyId),
      secretAccessKeyMasked: maskS3Credential(config.secretAccessKey),
      source: config.source,
      buckets: [],
      error: listed.error,
    });
  }

  const effectiveBucket = config.bucket || listed.buckets[0]?.name || '';
  return c.json({
    configured: true,
    reachable: true,
    provider: config.provider,
    endpoint: config.endpoint,
    region: config.region,
    bucket: effectiveBucket,
    publicUrl: config.publicUrl,
    forcePathStyle: config.forcePathStyle,
    listVersion: config.listVersion,
    uploadCutoff: config.uploadCutoff,
    chunkSize: config.chunkSize,
    uploadPrefix: config.uploadPrefix,
    hasCredentials: true,
    accessKeyIdMasked: maskS3Credential(config.accessKeyId),
    secretAccessKeyMasked: maskS3Credential(config.secretAccessKey),
    source: config.source,
    buckets: listed.buckets,
    error: null,
  });
});

app.put('/api/admin/s3/config', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }
  if (!c.env.DB) {
    return c.json({ error: 'Database D1 belum terhubung.' }, 503);
  }

  const rawBody = await c.req
    .json<Record<string, unknown>>()
    .catch((): Record<string, unknown> => ({}));
  const existing = await getResolvedS3Config(c.env);

  let nextCfg: StoredS3Config;

  if (typeof rawBody.rclone_config === 'string' && rawBody.rclone_config.trim()) {
    const parsedIni = parseRcloneS3Config(rawBody.rclone_config);
    if (!parsedIni.ok) {
      return c.json({ error: parsedIni.error }, 400);
    }
    const p = parsedIni.parsed;
    const overrideBucket =
      typeof rawBody.bucket === 'string' && rawBody.bucket.trim()
        ? rawBody.bucket.trim()
        : p.bucket || existing.bucket;
    const overridePublicUrl =
      typeof rawBody.public_url === 'string'
        ? rawBody.public_url.trim().replace(/\/+$/, '')
        : p.public_url;
    const overrideUploadPrefix =
      typeof rawBody.upload_prefix === 'string'
        ? (sanitizeS3Prefix(rawBody.upload_prefix) ?? '')
        : p.upload_prefix;

    nextCfg = {
      provider: p.provider,
      endpoint: p.endpoint,
      region: p.region,
      bucket: overrideBucket,
      access_key_id: p.access_key_id,
      secret_access_key: p.secret_access_key,
      public_url: overridePublicUrl,
      force_path_style: p.force_path_style,
      list_version: p.list_version,
      upload_cutoff: p.upload_cutoff,
      chunk_size: p.chunk_size,
      upload_prefix: overrideUploadPrefix,
    };
  } else {
    const rawEndpoint =
      typeof rawBody.endpoint === 'string' ? rawBody.endpoint.trim() : existing.endpoint;
    const rawAccess =
      typeof rawBody.access_key_id === 'string' && rawBody.access_key_id.trim()
        ? rawBody.access_key_id.trim()
        : existing.accessKeyId;
    const rawSecret =
      typeof rawBody.secret_access_key === 'string' && rawBody.secret_access_key.trim()
        ? rawBody.secret_access_key.trim()
        : existing.secretAccessKey;

    const normalized = normalizeS3Endpoint(rawEndpoint);
    if (!normalized.ok) {
      return c.json({ error: normalized.error }, 400);
    }
    if (!rawAccess || rawAccess.length > 256) {
      return c.json({ error: 'Access Key ID S3 wajib diisi.' }, 400);
    }
    if (!rawSecret || rawSecret.length > 256) {
      return c.json({ error: 'Secret Access Key S3 wajib diisi.' }, 400);
    }

    const rawBucket = typeof rawBody.bucket === 'string' ? rawBody.bucket.trim() : existing.bucket;
    if (rawBucket && !isValidS3BucketName(rawBucket)) {
      return c.json({ error: 'Format nama bucket S3 tidak valid.' }, 400);
    }

    const rawPublicUrl =
      typeof rawBody.public_url === 'string'
        ? rawBody.public_url.trim().replace(/\/+$/, '')
        : existing.publicUrl;
    if (rawPublicUrl && !isSafeHttpUrl(rawPublicUrl)) {
      return c.json({ error: 'Public URL S3 harus berupa URL http/https yang valid.' }, 400);
    }

    const rawUploadPrefix =
      typeof rawBody.upload_prefix === 'string'
        ? sanitizeS3Prefix(rawBody.upload_prefix)
        : existing.uploadPrefix;
    if (rawUploadPrefix === null) {
      return c.json({ error: 'Prefix folder upload S3 tidak valid.' }, 400);
    }

    nextCfg = {
      provider:
        typeof rawBody.provider === 'string' && rawBody.provider.trim()
          ? rawBody.provider.trim().slice(0, 64)
          : existing.provider || 'Ceph',
      endpoint: normalized.url,
      region:
        typeof rawBody.region === 'string' && rawBody.region.trim()
          ? rawBody.region.trim().slice(0, 64)
          : existing.region || 'us-east-1',
      bucket: rawBucket,
      access_key_id: rawAccess,
      secret_access_key: rawSecret,
      public_url: rawPublicUrl,
      force_path_style:
        typeof rawBody.force_path_style === 'boolean'
          ? rawBody.force_path_style
          : existing.forcePathStyle,
      list_version:
        rawBody.list_version === 1 || rawBody.list_version === '1'
          ? 1
          : rawBody.list_version === 2 || rawBody.list_version === '2'
            ? 2
            : existing.listVersion,
      upload_cutoff:
        typeof rawBody.upload_cutoff === 'string' && rawBody.upload_cutoff.trim()
          ? rawBody.upload_cutoff.trim().slice(0, 24)
          : existing.uploadCutoff || DEFAULT_S3_UPLOAD_CUTOFF,
      chunk_size:
        typeof rawBody.chunk_size === 'string' && rawBody.chunk_size.trim()
          ? rawBody.chunk_size.trim().slice(0, 24)
          : existing.chunkSize || DEFAULT_S3_CHUNK_SIZE,
      upload_prefix: rawUploadPrefix,
    };
  }

  const endpointCheck = normalizeS3Endpoint(nextCfg.endpoint);
  if (!endpointCheck.ok) {
    return c.json({ error: endpointCheck.error }, 400);
  }
  if (isBlockedInternalHostname(endpointCheck.hostname)) {
    return c.json({ error: 'Host internal/lokal tidak diizinkan sebagai endpoint S3.' }, 403);
  }
  if (nextCfg.bucket && !isValidS3BucketName(nextCfg.bucket)) {
    return c.json({ error: 'Format nama bucket S3 tidak valid.' }, 400);
  }

  // Test live S3 connection and auto-discover buckets
  const probeConfig = {
    provider: nextCfg.provider,
    endpoint: nextCfg.endpoint,
    region: nextCfg.region,
    bucket: nextCfg.bucket,
    accessKeyId: nextCfg.access_key_id,
    secretAccessKey: nextCfg.secret_access_key,
    publicUrl: nextCfg.public_url,
    forcePathStyle: nextCfg.force_path_style,
    listVersion: nextCfg.list_version,
    uploadCutoff: nextCfg.upload_cutoff,
    uploadCutoffBytes: 2 * 1024 * 1024 * 1024,
    chunkSize: nextCfg.chunk_size,
    chunkSizeBytes: 2 * 1024 * 1024 * 1024,
    uploadPrefix: nextCfg.upload_prefix,
    source: 'd1' as const,
  };

  const probe = await listS3Buckets(probeConfig, 10_000);
  if (!probe.ok && (probe.status === 401 || probe.status === 403)) {
    return c.json({ error: probe.error }, probe.status);
  }

  if (probe.ok && !nextCfg.bucket && probe.buckets.length > 0) {
    nextCfg.bucket = probe.buckets[0].name;
  }

  await saveS3Config(c.env.DB, nextCfg);

  c.header('Cache-Control', 'no-store');
  return c.json({
    ok: true,
    configured: true,
    reachable: probe.ok,
    provider: nextCfg.provider,
    endpoint: nextCfg.endpoint,
    region: nextCfg.region,
    bucket: nextCfg.bucket,
    publicUrl: nextCfg.public_url,
    forcePathStyle: nextCfg.force_path_style,
    listVersion: nextCfg.list_version,
    uploadCutoff: nextCfg.upload_cutoff,
    chunkSize: nextCfg.chunk_size,
    uploadPrefix: nextCfg.upload_prefix,
    hasCredentials: true,
    accessKeyIdMasked: maskS3Credential(nextCfg.access_key_id),
    secretAccessKeyMasked: maskS3Credential(nextCfg.secret_access_key),
    source: 'd1',
    buckets: probe.ok ? probe.buckets : [],
    error: probe.ok ? null : probe.error,
  });
});

app.delete('/api/admin/s3/config', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }
  if (!c.env.DB) {
    return c.json({ error: 'Database D1 belum terhubung.' }, 503);
  }

  await deleteS3Config(c.env.DB);
  c.header('Cache-Control', 'no-store');
  return c.json({ ok: true });
});

app.get('/api/admin/s3/buckets', async (c) => {
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }

  const config = await getResolvedS3Config(c.env);
  const res = await listS3Buckets(config, 10_000);
  c.header('Cache-Control', 'no-store');
  if (!res.ok) {
    return c.json({ ok: false, error: res.error }, res.status);
  }
  return c.json({
    ok: true,
    defaultBucket: config.bucket || res.buckets[0]?.name || '',
    buckets: res.buckets,
  });
});

app.get('/api/admin/s3/files', async (c) => {
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }

  const config = await getResolvedS3Config(c.env);
  if (!isS3ConfigReady(config)) {
    return c.json(
      { ok: false, error: 'S3 Bucket belum dikonfigurasi. Atur S3 di Pengaturan Global CMS.' },
      503
    );
  }

  let bucket = c.req.query('bucket')?.trim() || config.bucket;
  let availableBuckets: { name: string; creationDate: string | null }[] | undefined;

  if (!bucket) {
    const listed = await listS3Buckets(config, 8000);
    if (!listed.ok) {
      return c.json({ ok: false, error: listed.error }, listed.status);
    }
    availableBuckets = listed.buckets;
    bucket = listed.buckets[0]?.name || '';
  }

  if (!bucket || !isValidS3BucketName(bucket)) {
    return c.json(
      { ok: false, error: 'Tidak ada bucket S3 yang ditemukan atau nama bucket tidak valid.' },
      400
    );
  }

  const prefix = c.req.query('prefix')?.trim() || '';
  const q = c.req.query('q')?.trim().slice(0, 100) || '';
  const continuationToken = c.req.query('continuationToken')?.trim() || '';
  const reqOrigin = new URL(c.req.url).origin;

  const res = await listS3Videos(config, {
    bucket,
    prefix,
    search: q,
    continuationToken: continuationToken || undefined,
    reqOrigin,
  });

  c.header('Cache-Control', 'no-store');
  if (!res.ok) {
    return c.json({ ok: false, error: res.error }, res.status);
  }

  return c.json({
    ok: true,
    bucket: res.bucket,
    prefix: res.prefix,
    folders: res.folders,
    videos: res.videos,
    nextContinuationToken: res.nextContinuationToken,
    isTruncated: res.isTruncated,
    ...(availableBuckets ? { buckets: availableBuckets } : {}),
  });
});

async function handleS3VideoStream(c: Context<{ Bindings: Env }>): Promise<Response> {
  const info = extractS3InfoFromStreamUrl(c.req.url);
  if (!info) {
    return c.json(
      { error: 'Path S3 tidak valid atau hanya format video .mp4 dan .mkv yang diizinkan.' },
      400
    );
  }

  const config = await getResolvedS3Config(c.env);
  if (!isS3ConfigReady(config)) {
    return c.json({ error: 'Sumber S3 Bucket sedang tidak dikonfigurasi.' }, 503);
  }

  const rangeHeader = c.req.header('Range')?.trim();
  const safeRange = rangeHeader && /^bytes=\d*-\d*$/i.test(rangeHeader) ? rangeHeader : undefined;
  const isHead = c.req.method === 'HEAD';
  let usedRangeHeadFallback = false;

  try {
    let upstream: Response | null = null;
    try {
      upstream = await fetchS3VideoStream(config, info.bucket, info.key, {
        method: isHead ? 'HEAD' : 'GET',
        range: safeRange,
      });
    } catch (headErr) {
      if (!isHead) throw headErr;
    }

    if (isHead && (!upstream || (!upstream.ok && upstream.status !== 404))) {
      await upstream?.body?.cancel().catch(() => undefined);
      upstream = await fetchS3VideoStream(config, info.bucket, info.key, {
        method: 'GET',
        range: safeRange ?? 'bytes=0-0',
      });
      usedRangeHeadFallback = true;
    }

    if (!upstream) {
      return c.json({ error: 'Gagal mengalirkan video dari S3 Bucket.' }, 502);
    }

    if (upstream.status === 404) {
      await upstream.body?.cancel().catch(() => undefined);
      return c.json({ error: 'File video tidak ditemukan di S3 Bucket.' }, 404);
    }
    if (!upstream.ok && upstream.status !== 206) {
      await upstream.body?.cancel().catch(() => undefined);
      return c.json({ error: `Upstream S3 mengembalikan status ${upstream.status}.` }, 502);
    }

    const safeFileName = buildSafeDriveStreamFilename(info.fileName, info.extension);
    const canonicalMime = info.extension === 'mkv' ? 'video/x-matroska' : 'video/mp4';
    const upstreamMime = (upstream.headers.get('Content-Type') || '').toLowerCase();
    const contentType =
      upstreamMime &&
      upstreamMime !== 'application/octet-stream' &&
      upstreamMime.startsWith('video/')
        ? upstreamMime
        : canonicalMime;

    const headers = new Headers();
    headers.set('Content-Type', contentType);
    headers.set('Accept-Ranges', 'bytes');
    headers.set('Content-Disposition', `inline; filename="${safeFileName}"`);
    headers.set('Access-Control-Allow-Origin', '*');
    headers.set('Access-Control-Allow-Headers', 'Range, Content-Type');
    headers.set('Access-Control-Expose-Headers', 'Content-Range, Accept-Ranges, Content-Length');
    headers.set('Cache-Control', 'private, max-age=300');
    headers.set('X-Content-Type-Options', 'nosniff');

    const contentRange = upstream.headers.get('Content-Range');
    const contentLength = upstream.headers.get('Content-Length');
    if (usedRangeHeadFallback && !safeRange) {
      const totalSize = parseTotalSizeFromContentRange(contentRange) || contentLength;
      if (totalSize) headers.set('Content-Length', totalSize);
    } else {
      if (contentRange) headers.set('Content-Range', contentRange);
      if (contentLength) headers.set('Content-Length', contentLength);
    }
    const etag = upstream.headers.get('ETag');
    if (etag) headers.set('ETag', etag);

    if (isHead) {
      await upstream.body?.cancel().catch(() => undefined);
    }

    const responseStatus =
      usedRangeHeadFallback && !safeRange ? 200 : upstream.status === 206 ? 206 : 200;

    return new Response(isHead ? null : upstream.body, {
      status: responseStatus,
      headers,
    });
  } catch (err) {
    console.error('GET /api/s3/stream error:', err);
    return c.json({ error: 'Gagal mengalirkan video dari S3 Bucket.' }, 502);
  }
}

app.get('/api/s3/stream/:bucket/*', handleS3VideoStream);
app.on('HEAD', '/api/s3/stream/:bucket/*', handleS3VideoStream);

async function handleS3ImageProxy(c: Context<{ Bindings: Env }>): Promise<Response> {
  const info = extractS3ImageInfoFromUrl(c.req.url);
  if (!info) {
    return c.json({ error: 'Path gambar S3 tidak valid atau format gambar tidak didukung.' }, 400);
  }

  const isHead = c.req.method === 'HEAD';
  const cacheStorage =
    typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined;
  const cacheKey = new Request(c.req.url, { method: 'GET' });
  if (!isHead && cacheStorage) {
    const cached = await cacheStorage.match(cacheKey).catch(() => undefined);
    if (cached) {
      return cached;
    }
  }

  const config = await getResolvedS3Config(c.env);
  if (!isS3ConfigReady(config)) {
    return c.json({ error: 'Sumber S3 Bucket sedang tidak dikonfigurasi.' }, 503);
  }

  try {
    const upstream = await fetchS3ImageObject(
      config,
      info.bucket,
      info.key,
      isHead ? 'HEAD' : 'GET'
    );
    if (upstream.status === 404) {
      return c.json({ error: 'Gambar tidak ditemukan di S3 Bucket.' }, 404);
    }
    if (!upstream.ok) {
      return c.json({ error: `Upstream S3 mengembalikan status ${upstream.status}.` }, 502);
    }

    const canonicalMime = getS3ImageMimeType(info.extension);
    const upstreamMime = (upstream.headers.get('Content-Type') || '').toLowerCase();
    const contentType =
      upstreamMime && upstreamMime.startsWith('image/') ? upstreamMime : canonicalMime;

    const headers = new Headers();
    headers.set('Content-Type', contentType);
    headers.set('Cache-Control', 'public, max-age=31536000, immutable');
    headers.set('Access-Control-Allow-Origin', '*');
    headers.set('X-Content-Type-Options', 'nosniff');

    const contentLength = upstream.headers.get('Content-Length');
    if (contentLength) headers.set('Content-Length', contentLength);
    const etag = upstream.headers.get('ETag');
    if (etag) headers.set('ETag', etag);

    const response = new Response(isHead ? null : upstream.body, {
      status: 200,
      headers,
    });

    if (!isHead && cacheStorage) {
      const toCache = response.clone();
      try {
        c.executionCtx.waitUntil(cacheStorage.put(cacheKey, toCache));
      } catch {
        // ExecutionContext unavailable in unit tests
      }
    }

    return response;
  } catch (err) {
    console.error('GET /api/s3/image error:', err);
    return c.json({ error: 'Gagal memuat gambar dari S3 Bucket.' }, 502);
  }
}

app.get('/api/s3/image/:bucket/*', handleS3ImageProxy);
app.on('HEAD', '/api/s3/image/:bucket/*', handleS3ImageProxy);

// ---------- Admin VPS Backend Proxy (FastAPI: Local Browse, aria2c, Drive Copy, FFmpeg/mkvmerge) ----------

app.get('/api/admin/vps/status', async (c) => {
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }

  const config = await getResolvedVpsConfig(c.env);
  const configured = Boolean(config.baseUrl && config.apiKey);

  if (!configured) {
    c.header('Cache-Control', 'no-store');
    return c.json({
      configured: false,
      reachable: false,
      baseUrl: config.baseUrl,
      hasApiKey: Boolean(config.apiKey),
      apiKeyMasked: maskSecretPreview(config.apiKey),
      source: config.source,
      health: null,
      error: null,
    });
  }

  const ping = await callVpsApi(config, '/api/vps/health', { timeoutMs: 6000 });
  c.header('Cache-Control', 'no-store');
  if (!ping.ok) {
    return c.json({
      configured: true,
      reachable: false,
      baseUrl: config.baseUrl,
      hasApiKey: true,
      apiKeyMasked: maskSecretPreview(config.apiKey),
      source: config.source,
      health: null,
      error: ping.error,
      errorCode: ping.code,
    });
  }

  return c.json({
    configured: true,
    reachable: true,
    baseUrl: config.baseUrl,
    hasApiKey: true,
    apiKeyMasked: maskSecretPreview(config.apiKey),
    source: config.source,
    health: ping.data,
    error: null,
  });
});

app.put('/api/admin/vps/config', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }
  if (!c.env.DB) {
    return c.json({ error: 'Database D1 belum terhubung.' }, 503);
  }

  const rawBody = await c.req
    .json<Record<string, unknown>>()
    .catch((): Record<string, unknown> => ({}));

  const existing = await getResolvedVpsConfig(c.env);
  const rawUrl = typeof rawBody.base_url === 'string' ? rawBody.base_url.trim() : existing.baseUrl;
  const rawKey = typeof rawBody.api_key === 'string' ? rawBody.api_key.trim() : '';
  const effectiveKey = rawKey || existing.apiKey;

  const normalized = normalizeVpsBaseUrl(rawUrl);
  if (!normalized.ok) {
    return c.json({ error: normalized.error }, 400);
  }
  if (isBlockedInternalHostname(normalized.hostname)) {
    return c.json({ error: 'Host internal/lokal tidak diizinkan sebagai URL Backend VPS.' }, 403);
  }
  if (!effectiveKey || effectiveKey.length < 8 || effectiveKey.length > 256) {
    return c.json({ error: 'VPS API Key wajib diisi (minimal 8 karakter).' }, 400);
  }

  // Test live connection before saving (or still allow saving with warning? Let's test and fail fast if auth fails!)
  const probe = await callVpsApi(
    { baseUrl: normalized.url, apiKey: effectiveKey, source: 'd1' },
    '/api/vps/health',
    { timeoutMs: 8000 }
  );

  if (!probe.ok && probe.code === 'VPS_AUTH_FAILED') {
    return c.json({ error: probe.error, code: probe.code }, 401);
  }

  await saveVpsConfig(c.env.DB, normalized.url, effectiveKey);

  c.header('Cache-Control', 'no-store');
  return c.json({
    ok: true,
    configured: true,
    reachable: probe.ok,
    baseUrl: normalized.url,
    hasApiKey: true,
    apiKeyMasked: maskSecretPreview(effectiveKey),
    source: 'd1',
    health: probe.ok ? probe.data : null,
    error: probe.ok ? null : probe.error,
  });
});

app.delete('/api/admin/vps/config', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }
  if (!c.env.DB) {
    return c.json({ error: 'Database D1 belum terhubung.' }, 503);
  }

  await deleteVpsConfig(c.env.DB);
  c.header('Cache-Control', 'no-store');
  return c.json({ ok: true });
});

app.get('/api/admin/vps/files', async (c) => {
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }

  const config = await getResolvedVpsConfig(c.env);
  const dir = c.req.query('dir')?.trim() || '';
  const q = c.req.query('q')?.trim().slice(0, 100) || '';
  const includeAll = c.req.query('include_all')?.trim();
  const qs = new URLSearchParams();
  if (dir) qs.set('dir', dir);
  if (q) qs.set('q', q);
  if (includeAll === '1' || includeAll === 'true') qs.set('include_all', '1');

  const res = await callVpsApi(
    config,
    `/api/vps/files${qs.toString() ? `?${qs.toString()}` : ''}`,
    {
      timeoutMs: 12_000,
    }
  );
  c.header('Cache-Control', 'no-store');
  if (!res.ok) {
    return c.json({ ok: false, code: res.code, error: res.error }, res.status);
  }
  return c.json(res.data);
});

function formatVpsDeleteEndpointError(rawError: string): string {
  if (/method not allowed|^not found$|http 405/i.test(rawError.trim())) {
    return 'Endpoint hapus file belum tersedia di service VPS. Perbarui & restart vps-media-server di VPS Anda (git pull && docker compose up -d --build).';
  }
  return rawError;
}

app.delete('/api/admin/vps/files', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }

  const rawPath = c.req.query('path')?.trim() || '';
  const checked = sanitizeVpsDeleteRelPath(rawPath);
  if (!checked.ok) {
    return c.json({ ok: false, error: checked.error }, 400);
  }

  const config = await getResolvedVpsConfig(c.env);
  const res = await callVpsApi(
    config,
    `/api/vps/files?path=${encodeURIComponent(checked.relPath)}`,
    {
      method: 'DELETE',
      timeoutMs: 20_000,
    }
  );
  c.header('Cache-Control', 'no-store');
  if (!res.ok) {
    return c.json(
      { ok: false, code: res.code, error: formatVpsDeleteEndpointError(res.error) },
      res.status
    );
  }
  return c.json(res.data);
});

app.post('/api/admin/vps/files/delete', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }

  const rawBody = await c.req
    .json<Record<string, unknown>>()
    .catch((): Record<string, unknown> => ({}));
  const rawPaths = Array.isArray(rawBody.paths)
    ? rawBody.paths.filter((p): p is string => typeof p === 'string')
    : [];

  if (rawPaths.length === 0 || rawPaths.length > 50) {
    return c.json({ ok: false, error: 'Pilih antara 1 hingga 50 file/folder untuk dihapus.' }, 400);
  }

  const cleanPaths: string[] = [];
  for (const p of rawPaths) {
    const checked = sanitizeVpsDeleteRelPath(p);
    if (!checked.ok) {
      return c.json({ ok: false, error: checked.error }, 400);
    }
    if (!cleanPaths.includes(checked.relPath)) {
      cleanPaths.push(checked.relPath);
    }
  }

  const config = await getResolvedVpsConfig(c.env);
  const res = await callVpsApi(config, '/api/vps/files/delete', {
    method: 'POST',
    body: { paths: cleanPaths },
    timeoutMs: 30_000,
  });
  c.header('Cache-Control', 'no-store');
  if (!res.ok) {
    return c.json(
      { ok: false, code: res.code, error: formatVpsDeleteEndpointError(res.error) },
      res.status
    );
  }
  return c.json(res.data);
});

app.post('/api/admin/vps/subtitles/upload', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }

  const rawBody = await c.req
    .json<Record<string, unknown>>()
    .catch((): Record<string, unknown> => ({}));

  const fileName = typeof rawBody.fileName === 'string' ? rawBody.fileName.trim() : '';
  const content = typeof rawBody.content === 'string' ? rawBody.content : '';
  const contentBase64 = typeof rawBody.contentBase64 === 'string' ? rawBody.contentBase64 : '';

  const ext = extractSubtitleExt(fileName);
  if (!ext) {
    return c.json(
      {
        error:
          'Format subtitle tidak didukung. Hanya file .srt, .vtt, .ass, dan .ssa yang diizinkan.',
      },
      400
    );
  }

  if (!content && !contentBase64) {
    return c.json({ error: 'Konten file subtitle wajib diisi.' }, 400);
  }

  const approxBytes = contentBase64
    ? Math.floor((contentBase64.length * 3) / 4)
    : new TextEncoder().encode(content).byteLength;
  if (approxBytes > MAX_SUBTITLE_BYTES) {
    return c.json({ error: 'Ukuran file subtitle maksimal 5 MB.' }, 413);
  }

  const config = await getResolvedVpsConfig(c.env);
  const res = await callVpsApi(config, '/api/vps/subtitles/upload', {
    method: 'POST',
    body: contentBase64 ? { fileName, contentBase64 } : { fileName, content },
    timeoutMs: 15_000,
  });

  c.header('Cache-Control', 'no-store');
  if (!res.ok) {
    return c.json({ ok: false, code: res.code, error: res.error }, res.status);
  }
  return c.json(res.data, 201);
});

app.post('/api/admin/vps/import/url', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }

  const rawBody = await c.req
    .json<Record<string, unknown>>()
    .catch((): Record<string, unknown> => ({}));
  const url = typeof rawBody.url === 'string' ? rawBody.url.trim() : '';
  if (!isSafeHttpUrl(url)) {
    return c.json({ error: 'URL direct download harus berupa URL http/https yang valid.' }, 400);
  }
  if (isBlockedInternalHostname(new URL(url).hostname)) {
    return c.json({ error: 'Host internal/lokal tidak diizinkan untuk diunduh.' }, 403);
  }

  const config = await getResolvedVpsConfig(c.env);
  const res = await callVpsApi(config, '/api/vps/import/url', {
    method: 'POST',
    body: {
      url,
      fileName: typeof rawBody.fileName === 'string' ? rawBody.fileName.trim() : undefined,
      targetDir: rawBody.targetDir === 'library' ? 'library' : 'downloads',
    },
    timeoutMs: 20_000,
  });

  c.header('Cache-Control', 'no-store');
  if (!res.ok) {
    return c.json({ ok: false, code: res.code, error: res.error }, res.status);
  }
  return c.json(res.data, 202);
});

app.post('/api/admin/vps/import/gdrive', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }

  const rawBody = await c.req
    .json<Record<string, unknown>>()
    .catch((): Record<string, unknown> => ({}));
  const fileId = typeof rawBody.fileId === 'string' ? rawBody.fileId.trim() : '';
  const fileName =
    typeof rawBody.fileName === 'string' ? rawBody.fileName.trim() : 'gdrive-video.mp4';
  const extension = rawBody.extension === 'mkv' ? 'mkv' : 'mp4';

  if (!isValidDriveFileId(fileId)) {
    return c.json({ error: 'ID file Google Drive tidak valid.' }, 400);
  }

  const tokenResult = await getValidGdriveAccessToken(c.env);
  if (!tokenResult.ok) {
    return c.json({ ok: false, code: tokenResult.code, error: tokenResult.error }, 401);
  }

  const config = await getResolvedVpsConfig(c.env);
  const res = await callVpsApi(config, '/api/vps/import/gdrive', {
    method: 'POST',
    body: {
      fileId,
      fileName,
      extension,
      accessToken: tokenResult.accessToken,
    },
    timeoutMs: 15_000,
  });

  c.header('Cache-Control', 'no-store');
  if (!res.ok) {
    return c.json({ ok: false, code: res.code, error: res.error }, res.status);
  }
  return c.json(res.data, 202);
});

app.post('/api/admin/vps/import/s3', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }

  const rawBody = await c.req
    .json<Record<string, unknown>>()
    .catch((): Record<string, unknown> => ({}));
  const bucket = typeof rawBody.bucket === 'string' ? rawBody.bucket.trim() : '';
  const key = sanitizeS3Key(typeof rawBody.key === 'string' ? rawBody.key : '');
  const rawName = typeof rawBody.fileName === 'string' ? rawBody.fileName.trim() : '';

  if (!isValidS3BucketName(bucket)) {
    return c.json({ error: 'Nama bucket S3 tidak valid.' }, 400);
  }
  if (!key) {
    return c.json({ error: 'Path key objek S3 tidak valid.' }, 400);
  }

  const fileName = rawName || key.split('/').pop() || 's3-video.mp4';
  const ext = extractS3VideoExtension(key) || extractS3VideoExtension(fileName);
  if (!ext) {
    return c.json({ error: 'Hanya file video .mp4 dan .mkv yang dapat disalin dari S3.' }, 400);
  }

  const s3Config = await getResolvedS3Config(c.env);
  if (!isS3ConfigReady(s3Config)) {
    return c.json(
      { ok: false, error: 'S3 Bucket belum dikonfigurasi. Atur S3 di Pengaturan Global CMS.' },
      503
    );
  }

  const config = await getResolvedVpsConfig(c.env);
  const res = await callVpsApi(config, '/api/vps/import/s3', {
    method: 'POST',
    body: {
      bucket,
      key,
      fileName,
      extension: ext,
      s3Config: {
        endpoint: s3Config.endpoint,
        region: s3Config.region,
        accessKeyId: s3Config.accessKeyId,
        secretAccessKey: s3Config.secretAccessKey,
        forcePathStyle: s3Config.forcePathStyle,
      },
    },
    timeoutMs: 15_000,
  });

  c.header('Cache-Control', 'no-store');
  if (!res.ok) {
    return c.json({ ok: false, code: res.code, error: res.error }, res.status);
  }
  return c.json(res.data, 202);
});

app.post('/api/admin/vps/process/encode', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }

  const rawBody = await c.req
    .json<Record<string, unknown>>()
    .catch((): Record<string, unknown> => ({}));
  const rawSource =
    rawBody.source && typeof rawBody.source === 'object'
      ? ({ ...(rawBody.source as Record<string, unknown>) } as Record<string, unknown>)
      : null;

  if (!rawSource || !['vps', 'gdrive', 's3', 'url'].includes(String(rawSource.type || ''))) {
    return c.json({ error: 'Sumber video tidak valid (pilih vps, gdrive, s3, atau url).' }, 400);
  }

  // Smart cross-source detection: detect same-site /api/gdrive/stream/... or /api/s3/stream/... URLs
  if (rawSource.type === 'url' && typeof rawSource.url === 'string') {
    const gdriveDetected = extractGdriveInfoFromStreamUrl(rawSource.url);
    const s3Detected = !gdriveDetected ? extractS3InfoFromStreamUrl(rawSource.url) : null;
    if (gdriveDetected) {
      rawSource.type = 'gdrive';
      rawSource.fileId = gdriveDetected.fileId;
      rawSource.fileName = gdriveDetected.fileName;
      rawSource.extension = gdriveDetected.extension;
      delete rawSource.url;
    } else if (s3Detected) {
      rawSource.type = 's3';
      rawSource.bucket = s3Detected.bucket;
      rawSource.key = s3Detected.key;
      rawSource.fileName = s3Detected.fileName;
      rawSource.extension = s3Detected.extension;
      delete rawSource.url;
    } else {
      const cleanUrl = rawSource.url.trim();
      if (!isSafeHttpUrl(cleanUrl)) {
        return c.json({ error: 'URL sumber video harus berupa URL http/https yang valid.' }, 400);
      }
      if (isBlockedInternalHostname(new URL(cleanUrl).hostname)) {
        return c.json({ error: 'Host internal/lokal tidak diizinkan.' }, 403);
      }
      rawSource.url = cleanUrl;
    }
  }

  // Inject server-side Google Drive OAuth accessToken securely when source is Google Drive
  if (rawSource.type === 'gdrive') {
    const fileId = typeof rawSource.fileId === 'string' ? rawSource.fileId.trim() : '';
    if (!isValidDriveFileId(fileId)) {
      return c.json({ error: 'ID file Google Drive tidak valid.' }, 400);
    }
    const tokenResult = await getValidGdriveAccessToken(c.env);
    if (!tokenResult.ok) {
      return c.json({ ok: false, code: tokenResult.code, error: tokenResult.error }, 401);
    }
    rawSource.accessToken = tokenResult.accessToken;
  }

  // Inject server-side S3 credentials securely when source is S3 Bucket
  let cachedS3Config: Awaited<ReturnType<typeof getResolvedS3Config>> | null = null;
  if (rawSource.type === 's3') {
    const bucket = typeof rawSource.bucket === 'string' ? rawSource.bucket.trim() : '';
    const cleanKey = sanitizeS3Key(typeof rawSource.key === 'string' ? rawSource.key : '');
    if (!isValidS3BucketName(bucket)) {
      return c.json({ error: 'Nama bucket S3 sumber tidak valid.' }, 400);
    }
    if (!cleanKey) {
      return c.json({ error: 'Key file S3 sumber tidak valid.' }, 400);
    }
    const ext = extractS3VideoExtension(cleanKey);
    if (!ext) {
      return c.json({ error: 'Hanya file video .mp4 dan .mkv dari S3 yang dapat diproses.' }, 400);
    }
    cachedS3Config = await getResolvedS3Config(c.env);
    if (!isS3ConfigReady(cachedS3Config)) {
      return c.json(
        { ok: false, error: 'S3 Bucket belum dikonfigurasi di Pengaturan Global CMS.' },
        503
      );
    }
    rawSource.bucket = bucket;
    rawSource.key = cleanKey;
    rawSource.fileName =
      typeof rawSource.fileName === 'string' && rawSource.fileName.trim()
        ? rawSource.fileName.trim()
        : cleanKey.split('/').pop() || `s3-video.${ext}`;
    rawSource.extension = ext;
    rawSource.s3Config = {
      endpoint: cachedS3Config.endpoint,
      region: cachedS3Config.region,
      accessKeyId: cachedS3Config.accessKeyId,
      secretAccessKey: cachedS3Config.secretAccessKey,
      forcePathStyle: cachedS3Config.forcePathStyle,
    };
  }

  const outputDestination: 'vps' | 'gdrive' | 's3' =
    rawBody.outputDestination === 'gdrive'
      ? 'gdrive'
      : rawBody.outputDestination === 's3'
        ? 's3'
        : 'vps';
  const requestOrigin = new URL(c.req.url).origin;

  let gdriveUploadAccessToken: string | undefined;
  if (outputDestination === 'gdrive') {
    const tokenResult = await getValidGdriveAccessToken(c.env);
    if (!tokenResult.ok) {
      return c.json({ ok: false, code: tokenResult.code, error: tokenResult.error }, 401);
    }
    if (!hasGdriveUploadScope(tokenResult.tokens.scope)) {
      return c.json(
        {
          ok: false,
          code: 'GDRIVE_UPLOAD_SCOPE_REQUIRED',
          error:
            'Izin upload Google Drive belum aktif pada sesi login saat ini. Buka Pengaturan Global CMS (D1) lalu klik "Aktifkan Izin Upload" pada Google Drive terlebih dahulu.',
        },
        403
      );
    }
    gdriveUploadAccessToken = tokenResult.accessToken;
  }

  let s3UploadConfig:
    | {
        endpoint: string;
        region: string;
        bucket: string;
        prefix: string;
        accessKeyId: string;
        secretAccessKey: string;
        forcePathStyle: boolean;
        uploadCutoffBytes: number;
        chunkSizeBytes: number;
        publicUrl: string;
      }
    | undefined;

  if (outputDestination === 's3') {
    const s3Cfg = cachedS3Config ?? (await getResolvedS3Config(c.env));
    if (!isS3ConfigReady(s3Cfg)) {
      return c.json(
        {
          ok: false,
          code: 'S3_NOT_CONFIGURED',
          error:
            'S3 Bucket belum dikonfigurasi. Buka Pengaturan Global CMS (D1) dan simpan kredensial S3 Bucket terlebih dahulu.',
        },
        503
      );
    }

    let targetBucket =
      typeof rawBody.s3TargetBucket === 'string' && rawBody.s3TargetBucket.trim()
        ? rawBody.s3TargetBucket.trim()
        : s3Cfg.bucket;

    if (!targetBucket) {
      const listed = await listS3Buckets(s3Cfg, 8000);
      if (listed.ok && listed.buckets.length > 0) {
        targetBucket = listed.buckets[0].name;
      }
    }

    if (!targetBucket || !isValidS3BucketName(targetBucket)) {
      return c.json(
        {
          ok: false,
          error:
            'Bucket tujuan S3 belum ditemukan atau tidak valid. Pilih bucket tujuan atau atur bucket default di Pengaturan S3.',
        },
        400
      );
    }

    const rawPrefix =
      typeof rawBody.s3TargetPrefix === 'string' ? rawBody.s3TargetPrefix : s3Cfg.uploadPrefix;
    const cleanPrefix = sanitizeS3Prefix(rawPrefix);
    if (cleanPrefix === null) {
      return c.json({ ok: false, error: 'Prefix folder tujuan S3 tidak valid.' }, 400);
    }

    s3UploadConfig = {
      endpoint: s3Cfg.endpoint,
      region: s3Cfg.region,
      bucket: targetBucket,
      prefix: cleanPrefix,
      accessKeyId: s3Cfg.accessKeyId,
      secretAccessKey: s3Cfg.secretAccessKey,
      forcePathStyle: s3Cfg.forcePathStyle,
      uploadCutoffBytes: s3Cfg.uploadCutoffBytes,
      chunkSizeBytes: s3Cfg.chunkSizeBytes,
      publicUrl: s3Cfg.publicUrl,
    };
  }

  // Parse optional auto-apply target so VPS can automatically update the D1 post on completion
  const rawAutoApply =
    rawBody.autoApply && typeof rawBody.autoApply === 'object'
      ? (rawBody.autoApply as Record<string, unknown>)
      : null;
  const rawPostId = rawAutoApply ? Number(rawAutoApply.postId) : Number.NaN;
  const validPostId = Number.isInteger(rawPostId) && rawPostId > 0 ? rawPostId : null;
  const rawTargetKind = typeof rawAutoApply?.targetKind === 'string' ? rawAutoApply.targetKind : '';
  const validTargetKind: VpsAutoApplyTargetKind | null =
    rawTargetKind === 'main' ||
    rawTargetKind === 'backup' ||
    rawTargetKind === 'episode' ||
    rawTargetKind === 'episode-backup'
      ? rawTargetKind
      : null;
  const rawBackupIdx =
    rawAutoApply && typeof rawAutoApply.backupIndex === 'number'
      ? Math.trunc(rawAutoApply.backupIndex)
      : undefined;
  const validBackupIndex =
    rawBackupIdx !== undefined && rawBackupIdx >= 0 && rawBackupIdx <= 3 ? rawBackupIdx : undefined;
  const rawSeasonNum =
    rawAutoApply && typeof rawAutoApply.seasonNumber === 'number'
      ? Math.trunc(rawAutoApply.seasonNumber)
      : undefined;
  const rawEpNum =
    rawAutoApply && typeof rawAutoApply.episodeNumber === 'number'
      ? Math.trunc(rawAutoApply.episodeNumber)
      : undefined;

  let pendingPublishKey: string | undefined;
  if (
    !validPostId &&
    validTargetKind &&
    c.env.DB &&
    rawAutoApply?.newPostPayload &&
    typeof rawAutoApply.newPostPayload === 'object'
  ) {
    const rawNewPost = rawAutoApply.newPostPayload as Record<string, unknown>;
    const previewCandidate: Record<string, unknown> = {
      ...rawNewPost,
      status: 'published',
      video_url:
        typeof rawNewPost.video_url === 'string' && isSafeHttpUrl(rawNewPost.video_url)
          ? rawNewPost.video_url.trim()
          : 'https://pending.invalid/video.mp4',
    };
    const previewValidated = validatePostPayload(previewCandidate);
    if (previewValidated.ok) {
      const candidateKey = `${VPS_PENDING_PUBLISH_KEY_PREFIX}${crypto.randomUUID()}`;
      const storedNewPost: Record<string, unknown> = {
        ...rawNewPost,
        status: 'published',
      };
      try {
        const nowIso = new Date().toISOString();
        const cutoffIso = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
        await c.env.DB.prepare(
          `INSERT INTO settings (key, value, updated_at)
           VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
        )
          .bind(candidateKey, JSON.stringify(storedNewPost), nowIso)
          .run();
        pendingPublishKey = candidateKey;
        await c.env.DB.prepare('DELETE FROM settings WHERE key LIKE ? AND updated_at < ?')
          .bind(`${VPS_PENDING_PUBLISH_KEY_PREFIX}%`, cutoffIso)
          .run()
          .catch(() => undefined);
      } catch (err) {
        console.error('Failed to stage pending VPS auto-publish payload:', err);
      }
    }
  }

  const config = await getResolvedVpsConfig(c.env);
  const callbackSecret = getJwtSecret(c.env) || config.apiKey;
  let callbackToken: string | undefined;
  let callbackUrl: string | undefined;
  let gdriveRefreshUrl: string | undefined;
  const hasAutoApplyTarget = Boolean((validPostId || pendingPublishKey) && validTargetKind);

  if (callbackSecret && (outputDestination === 'gdrive' || hasAutoApplyTarget)) {
    callbackToken = await signVpsCallbackToken(
      {
        allowGdriveRefresh: outputDestination === 'gdrive',
        ...(hasAutoApplyTarget && validTargetKind
          ? {
              ...(validPostId ? { postId: validPostId } : {}),
              ...(pendingPublishKey ? { pendingPublishKey } : {}),
              targetKind: validTargetKind,
              ...(validBackupIndex !== undefined ? { backupIndex: validBackupIndex } : {}),
              ...(rawSeasonNum !== undefined ? { seasonNumber: rawSeasonNum } : {}),
              ...(rawEpNum !== undefined ? { episodeNumber: rawEpNum } : {}),
            }
          : {}),
      },
      callbackSecret
    );
    if (hasAutoApplyTarget) {
      callbackUrl = `${requestOrigin}/api/internal/vps/job-complete`;
    }
    if (outputDestination === 'gdrive') {
      gdriveRefreshUrl = `${requestOrigin}/api/internal/vps/gdrive-token`;
    }
  }

  const forwardedBody: Record<string, unknown> = {
    source: rawSource,
    optimizeStream: rawBody.optimizeStream,
    convertAudioAac: rawBody.convertAudioAac,
    reencodeVideoMode: rawBody.reencodeVideoMode,
    audioBitrate: rawBody.audioBitrate,
    cropBlackBars: Boolean(rawBody.cropBlackBars),
    burnSubtitle: Boolean(rawBody.burnSubtitle),
    outputContainer: rawBody.outputContainer,
    outputName: rawBody.outputName,
    subtitles: rawBody.subtitles,
    outputDestination,
    workerPublicOrigin: requestOrigin,
    ...(gdriveUploadAccessToken ? { gdriveUploadAccessToken } : {}),
    ...(s3UploadConfig ? { s3UploadConfig } : {}),
    ...(callbackToken ? { callbackToken } : {}),
    ...(callbackUrl ? { callbackUrl } : {}),
    ...(gdriveRefreshUrl ? { gdriveRefreshUrl } : {}),
    ...(rawAutoApply
      ? {
          autoApplyLabel:
            typeof rawAutoApply.targetLabel === 'string'
              ? rawAutoApply.targetLabel.trim().slice(0, 80)
              : undefined,
          autoApplyPostTitle:
            typeof rawAutoApply.postTitle === 'string'
              ? rawAutoApply.postTitle.trim().slice(0, 120)
              : undefined,
          autoApplyPostId: validPostId ?? undefined,
          autoApplyTargetKind: validTargetKind ?? undefined,
        }
      : {}),
  };

  const res = await callVpsApi(config, '/api/vps/process/encode', {
    method: 'POST',
    body: forwardedBody,
    timeoutMs: 20_000,
  });

  c.header('Cache-Control', 'no-store');
  if (!res.ok) {
    if (pendingPublishKey && c.env.DB) {
      await c.env.DB.prepare('DELETE FROM settings WHERE key = ?')
        .bind(pendingPublishKey)
        .run()
        .catch(() => undefined);
    }
    return c.json({ ok: false, code: res.code, error: res.error }, res.status);
  }
  return c.json(res.data, 202);
});

app.post('/api/admin/vps/process/cropdetect', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }

  const rawBody = await c.req
    .json<Record<string, unknown>>()
    .catch((): Record<string, unknown> => ({}));
  const rawSource =
    rawBody.source && typeof rawBody.source === 'object'
      ? ({ ...(rawBody.source as Record<string, unknown>) } as Record<string, unknown>)
      : null;

  if (!rawSource || !['vps', 'gdrive', 's3', 'url'].includes(String(rawSource.type || ''))) {
    return c.json({ error: 'Sumber video tidak valid (pilih vps, gdrive, s3, atau url).' }, 400);
  }

  if (rawSource.type === 'url' && typeof rawSource.url === 'string') {
    const gdriveDetected = extractGdriveInfoFromStreamUrl(rawSource.url);
    const s3Detected = !gdriveDetected ? extractS3InfoFromStreamUrl(rawSource.url) : null;
    if (gdriveDetected) {
      rawSource.type = 'gdrive';
      rawSource.fileId = gdriveDetected.fileId;
      rawSource.fileName = gdriveDetected.fileName;
      rawSource.extension = gdriveDetected.extension;
      delete rawSource.url;
    } else if (s3Detected) {
      rawSource.type = 's3';
      rawSource.bucket = s3Detected.bucket;
      rawSource.key = s3Detected.key;
      rawSource.fileName = s3Detected.fileName;
      rawSource.extension = s3Detected.extension;
      delete rawSource.url;
    } else {
      const cleanUrl = rawSource.url.trim();
      if (!isSafeHttpUrl(cleanUrl)) {
        return c.json({ error: 'URL sumber video harus berupa URL http/https yang valid.' }, 400);
      }
      if (isBlockedInternalHostname(new URL(cleanUrl).hostname)) {
        return c.json({ error: 'Host internal/lokal tidak diizinkan.' }, 403);
      }
      rawSource.url = cleanUrl;
    }
  }

  let allowGdriveRefresh = false;
  if (rawSource.type === 'gdrive') {
    const fileId = typeof rawSource.fileId === 'string' ? rawSource.fileId.trim() : '';
    if (!isValidDriveFileId(fileId)) {
      return c.json({ error: 'ID file Google Drive tidak valid.' }, 400);
    }
    const tokenResult = await getValidGdriveAccessToken(c.env);
    if (!tokenResult.ok) {
      return c.json({ ok: false, code: tokenResult.code, error: tokenResult.error }, 401);
    }
    rawSource.accessToken = tokenResult.accessToken;
    allowGdriveRefresh = hasGdriveUploadScope(tokenResult.tokens.scope);
  }

  if (rawSource.type === 's3') {
    const bucket = typeof rawSource.bucket === 'string' ? rawSource.bucket.trim() : '';
    const cleanKey = sanitizeS3Key(typeof rawSource.key === 'string' ? rawSource.key : '');
    if (!isValidS3BucketName(bucket)) {
      return c.json({ error: 'Nama bucket S3 sumber tidak valid.' }, 400);
    }
    if (!cleanKey) {
      return c.json({ error: 'Key file S3 sumber tidak valid.' }, 400);
    }
    const ext = extractS3VideoExtension(cleanKey);
    if (!ext) {
      return c.json({ error: 'Hanya file video .mp4 dan .mkv dari S3 yang dapat diproses.' }, 400);
    }
    const s3Cfg = await getResolvedS3Config(c.env);
    if (!isS3ConfigReady(s3Cfg)) {
      return c.json(
        { ok: false, error: 'S3 Bucket belum dikonfigurasi di Pengaturan Global CMS.' },
        503
      );
    }
    rawSource.bucket = bucket;
    rawSource.key = cleanKey;
    rawSource.fileName =
      typeof rawSource.fileName === 'string' && rawSource.fileName.trim()
        ? rawSource.fileName.trim()
        : cleanKey.split('/').pop() || `s3-video.${ext}`;
    rawSource.extension = ext;
    rawSource.s3Config = {
      endpoint: s3Cfg.endpoint,
      region: s3Cfg.region,
      accessKeyId: s3Cfg.accessKeyId,
      secretAccessKey: s3Cfg.secretAccessKey,
      forcePathStyle: s3Cfg.forcePathStyle,
    };
  }

  const rawStart = Number(rawBody.startSeconds);
  const startSeconds =
    Number.isFinite(rawStart) && rawStart >= 0 && rawStart <= 36_000 ? rawStart : 240;
  const rawDuration = Number(rawBody.durationSeconds);
  const durationSeconds =
    Number.isFinite(rawDuration) && rawDuration >= 1 && rawDuration <= 30 ? rawDuration : 10;
  const label =
    typeof rawBody.label === 'string' && rawBody.label.trim()
      ? rawBody.label.trim().slice(0, 180)
      : undefined;

  const config = await getResolvedVpsConfig(c.env);
  const requestOrigin = new URL(c.req.url).origin;
  const callbackSecret = getJwtSecret(c.env) || config.apiKey;
  let callbackToken: string | undefined;
  let gdriveRefreshUrl: string | undefined;

  if (callbackSecret && allowGdriveRefresh) {
    callbackToken = await signVpsCallbackToken({ allowGdriveRefresh: true }, callbackSecret);
    gdriveRefreshUrl = `${requestOrigin}/api/internal/vps/gdrive-token`;
  }

  const res = await callVpsApi(config, '/api/vps/process/cropdetect', {
    method: 'POST',
    body: {
      source: rawSource,
      startSeconds,
      durationSeconds,
      ...(label ? { label } : {}),
      ...(callbackToken ? { callbackToken } : {}),
      ...(gdriveRefreshUrl ? { gdriveRefreshUrl } : {}),
    },
    timeoutMs: 20_000,
  });

  c.header('Cache-Control', 'no-store');
  if (!res.ok) {
    return c.json({ ok: false, code: res.code, error: res.error }, res.status);
  }
  return c.json(res.data, 202);
});

// ---------- Internal Signed Callbacks from VPS Backend (Auto-Apply URL & Drive Token Refresh) ----------

app.post('/api/internal/vps/gdrive-token', async (c) => {
  const authHeader = (c.req.header('Authorization') || '').trim();
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const vpsCfg = await getResolvedVpsConfig(c.env);
  const secret = getJwtSecret(c.env) || vpsCfg.apiKey;
  const claims = await verifyVpsCallbackToken(token, secret);
  if (!claims || !claims.allowGdriveRefresh) {
    return c.json({ ok: false, error: 'Token callback tidak valid.' }, 401);
  }

  const tokenResult = await getValidGdriveAccessToken(c.env);
  c.header('Cache-Control', 'no-store');
  if (!tokenResult.ok) {
    return c.json({ ok: false, code: tokenResult.code, error: tokenResult.error }, 401);
  }
  if (!hasGdriveUploadScope(tokenResult.tokens.scope)) {
    return c.json(
      { ok: false, code: 'GDRIVE_UPLOAD_SCOPE_REQUIRED', error: 'Izin upload Drive belum aktif.' },
      403
    );
  }
  return c.json({ ok: true, accessToken: tokenResult.accessToken });
});

function applyStreamUrlToNewPostPayload(
  basePayload: Record<string, unknown>,
  targetKind: VpsAutoApplyTargetKind,
  streamUrl: string,
  opts: { backupIndex?: number; seasonNumber?: number; episodeNumber?: number },
  nowIso: string
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...basePayload };
  const rawPublished = typeof merged.published_at === 'string' ? merged.published_at.trim() : '';
  const publishedMs = rawPublished ? Date.parse(rawPublished) : Number.NaN;
  const nowMs = Date.parse(nowIso);

  merged.status = 'published';
  merged.published_at =
    Number.isFinite(publishedMs) && publishedMs > nowMs
      ? new Date(publishedMs).toISOString()
      : nowIso;

  if (targetKind === 'main') {
    merged.video_url = streamUrl;
  } else if (targetKind === 'backup') {
    const existingServers = Array.isArray(merged.video_servers)
      ? merged.video_servers.filter((s): s is string => typeof s === 'string')
      : [];
    const idx = Math.max(0, Math.min(3, opts.backupIndex ?? existingServers.length));
    while (existingServers.length <= idx) existingServers.push('');
    existingServers[idx] = streamUrl;
    merged.video_servers = existingServers
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
      .slice(0, 4);
    if (typeof merged.video_url !== 'string' || !merged.video_url.trim()) {
      merged.video_url = streamUrl;
    }
  } else if (
    (targetKind === 'episode' || targetKind === 'episode-backup') &&
    typeof opts.seasonNumber === 'number' &&
    typeof opts.episodeNumber === 'number'
  ) {
    const rawEpisodes = Array.isArray(merged.episodes)
      ? (merged.episodes.filter((ep) => ep && typeof ep === 'object') as Record<string, unknown>[])
      : [];
    const nextEpisodes = rawEpisodes.map((ep) => ({ ...ep }));
    const matchIdx = nextEpisodes.findIndex(
      (ep) =>
        Number(ep.season_number) === opts.seasonNumber &&
        Number(ep.episode_number) === opts.episodeNumber
    );

    if (targetKind === 'episode') {
      if (matchIdx >= 0) {
        nextEpisodes[matchIdx].video_url = streamUrl;
      } else {
        nextEpisodes.push({
          season_number: opts.seasonNumber,
          episode_number: opts.episodeNumber,
          title: `Episode ${opts.episodeNumber}`,
          video_url: streamUrl,
        });
      }
    } else if (matchIdx >= 0) {
      const epServers = Array.isArray(nextEpisodes[matchIdx].video_servers)
        ? (nextEpisodes[matchIdx].video_servers as unknown[]).filter(
            (s): s is string => typeof s === 'string'
          )
        : [];
      const idx = Math.max(0, Math.min(3, opts.backupIndex ?? epServers.length));
      while (epServers.length <= idx) epServers.push('');
      epServers[idx] = streamUrl;
      nextEpisodes[matchIdx].video_servers = epServers
        .map((s) => s.trim())
        .filter((s) => s.length > 0)
        .slice(0, 4);
      if (
        typeof nextEpisodes[matchIdx].video_url !== 'string' ||
        !String(nextEpisodes[matchIdx].video_url).trim()
      ) {
        nextEpisodes[matchIdx].video_url = streamUrl;
      }
    } else {
      nextEpisodes.push({
        season_number: opts.seasonNumber,
        episode_number: opts.episodeNumber,
        title: `Episode ${opts.episodeNumber}`,
        video_url: streamUrl,
      });
    }

    merged.episodes = nextEpisodes;
    if (typeof merged.video_url !== 'string' || !merged.video_url.trim()) {
      merged.video_url = streamUrl;
    }
  }

  return merged;
}

app.post('/api/internal/vps/job-complete', async (c) => {
  if (!c.env.DB) {
    return c.json({ ok: false, error: 'Database D1 belum terhubung.' }, 503);
  }

  const authHeader = (c.req.header('Authorization') || '').trim();
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const vpsCfg = await getResolvedVpsConfig(c.env);
  const secret = getJwtSecret(c.env) || vpsCfg.apiKey;
  const claims = await verifyVpsCallbackToken(token, secret);
  const hasPostTarget = Boolean(claims?.postId && claims.targetKind);
  const hasPendingNewPostTarget = Boolean(
    claims?.pendingPublishKey &&
    claims.pendingPublishKey.startsWith(VPS_PENDING_PUBLISH_KEY_PREFIX) &&
    claims.targetKind
  );
  if (!claims || !claims.targetKind || (!hasPostTarget && !hasPendingNewPostTarget)) {
    return c.json({ ok: false, error: 'Token callback auto-apply tidak valid.' }, 401);
  }

  const rawBody = await c.req
    .json<Record<string, unknown>>()
    .catch((): Record<string, unknown> => ({}));
  const streamUrl = typeof rawBody.streamUrl === 'string' ? rawBody.streamUrl.trim() : '';
  if (!isSafeHttpUrl(streamUrl) || streamUrl.length > 2048) {
    return c.json({ ok: false, error: 'streamUrl tidak valid.' }, 400);
  }

  const nowIso = new Date().toISOString();
  const targetKind = claims.targetKind;

  try {
    if (hasPendingNewPostTarget && claims.pendingPublishKey) {
      const pendingRow = await c.env.DB.prepare('SELECT value FROM settings WHERE key = ? LIMIT 1')
        .bind(claims.pendingPublishKey)
        .first<{ value: string | null }>();

      if (!pendingRow?.value) {
        return c.json(
          { ok: false, error: 'Payload publikasi otomatis tidak ditemukan atau sudah diproses.' },
          404
        );
      }

      let storedPayload: Record<string, unknown>;
      try {
        const parsed = JSON.parse(pendingRow.value) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('Invalid JSON object');
        }
        storedPayload = parsed as Record<string, unknown>;
      } catch {
        return c.json({ ok: false, error: 'Payload publikasi otomatis rusak.' }, 400);
      }

      const mergedPayload = applyStreamUrlToNewPostPayload(
        storedPayload,
        targetKind,
        streamUrl,
        {
          backupIndex: claims.backupIndex,
          seasonNumber: claims.seasonNumber,
          episodeNumber: claims.episodeNumber,
        },
        nowIso
      );

      const validated = validatePostPayload(mergedPayload);
      if (!validated.ok) {
        return c.json({ ok: false, error: validated.error }, 400);
      }

      const data = validated.data;
      const uniqueSlug = await ensureUniqueSlug(c.env.DB, data.slug);

      const created = await c.env.DB.prepare(
        `INSERT INTO posts (
          tmdb_id, media_type, title, slug, video_url, video_servers, thumbnail_url,
          backdrop_url, quality_label, release_type, resolution, series_status, release_year, original_language, vote_average,
          markdown_content, is_featured, is_trending, status, published_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        RETURNING *`
      )
        .bind(
          data.tmdb_id,
          data.media_type,
          data.title,
          uniqueSlug,
          data.video_url,
          data.video_servers,
          data.thumbnail_url,
          data.backdrop_url,
          data.quality_label,
          data.release_type,
          data.resolution,
          data.series_status,
          data.release_year,
          data.original_language,
          data.vote_average,
          data.markdown_content,
          data.is_featured,
          data.is_trending,
          'published',
          data.published_at,
          nowIso
        )
        .first<PostRecord>();

      if (created && data.media_type === 'tv' && data.episodes) {
        created.episodes = await syncPostEpisodes(c.env.DB, created.id, data.episodes, nowIso);
      }

      if (created) {
        await deleteMatchingContentRequestsForPost(c.env.DB, {
          tmdb_id: data.tmdb_id,
          media_type: data.media_type,
          title: data.title,
          release_year: data.release_year,
        });
        if (data.is_featured === 1) {
          await enforceHighlightCap(c.env.DB, 'is_featured', MAX_FEATURED_POSTS, created.id);
        }
        if (data.is_trending === 1) {
          await enforceHighlightCap(c.env.DB, 'is_trending', MAX_TRENDING_POSTS, created.id);
        }
      }

      await c.env.DB.prepare('DELETE FROM settings WHERE key = ?')
        .bind(claims.pendingPublishKey)
        .run()
        .catch(() => undefined);

      c.header('Cache-Control', 'no-store');
      return c.json({
        ok: true,
        applied: true,
        autoPublished: true,
        postId: created?.id ?? null,
        slug: created?.slug ?? uniqueSlug,
        targetKind,
        streamUrl,
      });
    }

    const postId = claims.postId!;
    const existingPost = await c.env.DB.prepare(
      'SELECT id, tmdb_id, media_type, title, release_year, video_url, video_servers, status, published_at FROM posts WHERE id = ? LIMIT 1'
    )
      .bind(postId)
      .first<{
        id: number;
        tmdb_id?: number;
        media_type?: MediaType;
        title?: string;
        release_year?: string | null;
        video_url: string;
        video_servers: string | null;
        status?: PostRecord['status'];
        published_at?: string | null;
      }>();

    if (!existingPost) {
      return c.json({ ok: false, error: 'Postingan tujuan tidak ditemukan.' }, 404);
    }

    const shouldAutoPublish = existingPost.status === 'draft';
    const nextPublishedAt =
      existingPost.published_at && existingPost.published_at > nowIso
        ? existingPost.published_at
        : nowIso;

    const runPostTimestampUpdate = async (sqlWithEdited: string, bindArgs: unknown[]) => {
      try {
        await c.env
          .DB!.prepare(sqlWithEdited)
          .bind(...bindArgs)
          .run();
      } catch (err) {
        if (isMissingEditedAtColumnError(err)) {
          await ensurePostsEditedAtColumn(c.env.DB!);
          await c.env
            .DB!.prepare(sqlWithEdited)
            .bind(...bindArgs)
            .run();
          return;
        }
        throw err;
      }
    };

    if (targetKind === 'main') {
      if (shouldAutoPublish) {
        await runPostTimestampUpdate(
          "UPDATE posts SET video_url = ?, status = 'published', published_at = ?, updated_at = ?, edited_at = ? WHERE id = ?",
          [streamUrl, nextPublishedAt, nowIso, nowIso, postId]
        );
      } else {
        await runPostTimestampUpdate(
          'UPDATE posts SET video_url = ?, updated_at = ?, edited_at = ? WHERE id = ?',
          [streamUrl, nowIso, nowIso, postId]
        );
      }
    } else if (targetKind === 'backup') {
      let servers: string[] = [];
      if (existingPost.video_servers) {
        try {
          const parsed = JSON.parse(existingPost.video_servers);
          if (Array.isArray(parsed)) {
            servers = parsed.filter((s): s is string => typeof s === 'string');
          }
        } catch {
          servers = [];
        }
      }
      const idx = Math.max(0, Math.min(3, claims.backupIndex ?? servers.length));
      while (servers.length <= idx) servers.push('');
      servers[idx] = streamUrl;
      const cleaned = servers
        .map((s) => s.trim())
        .filter((s) => s.length > 0)
        .slice(0, 4);
      const serializedServers = cleaned.length > 0 ? JSON.stringify(cleaned) : null;
      if (shouldAutoPublish) {
        await runPostTimestampUpdate(
          "UPDATE posts SET video_servers = ?, status = 'published', published_at = ?, updated_at = ?, edited_at = ? WHERE id = ?",
          [serializedServers, nextPublishedAt, nowIso, nowIso, postId]
        );
      } else {
        await runPostTimestampUpdate(
          'UPDATE posts SET video_servers = ?, updated_at = ?, edited_at = ? WHERE id = ?',
          [serializedServers, nowIso, nowIso, postId]
        );
      }
    } else if (
      (targetKind === 'episode' || targetKind === 'episode-backup') &&
      typeof claims.seasonNumber === 'number' &&
      typeof claims.episodeNumber === 'number'
    ) {
      const epRow = await c.env.DB.prepare(
        'SELECT id, video_url, video_servers FROM episodes WHERE post_id = ? AND season_number = ? AND episode_number = ? LIMIT 1'
      )
        .bind(postId, claims.seasonNumber, claims.episodeNumber)
        .first<{ id: number; video_url: string; video_servers: string | null }>();

      if (targetKind === 'episode') {
        if (epRow) {
          await c.env.DB.prepare('UPDATE episodes SET video_url = ? WHERE id = ?')
            .bind(streamUrl, epRow.id)
            .run();
        } else {
          await c.env.DB.prepare(
            `INSERT INTO episodes (post_id, season_number, episode_number, title, video_url, video_servers, created_at)
             VALUES (?, ?, ?, ?, ?, NULL, ?)`
          )
            .bind(
              postId,
              claims.seasonNumber,
              claims.episodeNumber,
              `Episode ${claims.episodeNumber}`,
              streamUrl,
              nowIso
            )
            .run();
        }
      } else if (epRow) {
        let epServers: string[] = [];
        if (epRow.video_servers) {
          try {
            const parsed = JSON.parse(epRow.video_servers);
            if (Array.isArray(parsed)) {
              epServers = parsed.filter((s): s is string => typeof s === 'string');
            }
          } catch {
            epServers = [];
          }
        }
        const idx = Math.max(0, Math.min(3, claims.backupIndex ?? epServers.length));
        while (epServers.length <= idx) epServers.push('');
        epServers[idx] = streamUrl;
        const cleaned = epServers
          .map((s) => s.trim())
          .filter((s) => s.length > 0)
          .slice(0, 4);
        await c.env.DB.prepare('UPDATE episodes SET video_servers = ? WHERE id = ?')
          .bind(cleaned.length > 0 ? JSON.stringify(cleaned) : null, epRow.id)
          .run();
      }
      if (shouldAutoPublish) {
        await runPostTimestampUpdate(
          "UPDATE posts SET status = 'published', published_at = ?, updated_at = ?, edited_at = ? WHERE id = ?",
          [nextPublishedAt, nowIso, nowIso, postId]
        );
      } else {
        await runPostTimestampUpdate(
          'UPDATE posts SET updated_at = ?, edited_at = ? WHERE id = ?',
          [nowIso, nowIso, postId]
        );
      }
    }

    if (
      shouldAutoPublish &&
      existingPost.tmdb_id &&
      existingPost.media_type &&
      existingPost.title
    ) {
      await deleteMatchingContentRequestsForPost(c.env.DB, {
        tmdb_id: existingPost.tmdb_id,
        media_type: existingPost.media_type,
        title: existingPost.title,
        release_year: existingPost.release_year ?? null,
      });
    }

    c.header('Cache-Control', 'no-store');
    return c.json({
      ok: true,
      applied: true,
      autoPublished: shouldAutoPublish,
      postId,
      targetKind,
      streamUrl,
    });
  } catch (err) {
    console.error('POST /api/internal/vps/job-complete error:', err);
    return c.json({ ok: false, error: 'Gagal memperbarui URL postingan di database D1.' }, 500);
  }
});

app.get('/api/admin/vps/jobs', async (c) => {
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }

  const emptySummary = {
    total: 0,
    active: 0,
    running: 0,
    queued: 0,
    completed: 0,
    failed: 0,
    unread: 0,
  };
  const config = await getResolvedVpsConfig(c.env);
  if (!config.baseUrl || !config.apiKey) {
    c.header('Cache-Control', 'no-store');
    return c.json({
      ok: true,
      configured: false,
      reachable: false,
      jobs: [],
      summary: emptySummary,
      error: null,
    });
  }

  const rawLimit = Number.parseInt(c.req.query('limit') || '50', 10);
  const limit = Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= 100 ? rawLimit : 50;

  const res = await callVpsApi<{
    ok?: boolean;
    jobs?: unknown[];
    summary?: typeof emptySummary;
  }>(config, `/api/vps/jobs?limit=${limit}`, { timeoutMs: 8000 });

  c.header('Cache-Control', 'no-store');
  if (!res.ok) {
    return c.json({
      ok: true,
      configured: true,
      reachable: false,
      jobs: [],
      summary: emptySummary,
      error: res.error,
      errorCode: res.code,
    });
  }

  return c.json({
    ok: true,
    configured: true,
    reachable: true,
    jobs: Array.isArray(res.data?.jobs) ? res.data.jobs : [],
    summary: res.data?.summary ?? emptySummary,
    error: null,
  });
});

app.post('/api/admin/vps/jobs/mark-read', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }

  const rawBody = await c.req
    .json<Record<string, unknown>>()
    .catch((): Record<string, unknown> => ({}));
  const jobId = typeof rawBody.jobId === 'string' ? rawBody.jobId.trim() : '';

  const config = await getResolvedVpsConfig(c.env);
  const res = await callVpsApi(config, '/api/vps/jobs/mark-read', {
    method: 'POST',
    body: jobId ? { jobId } : {},
    timeoutMs: 8000,
  });

  c.header('Cache-Control', 'no-store');
  if (!res.ok) {
    return c.json({ ok: false, code: res.code, error: res.error }, res.status);
  }
  return c.json(res.data);
});

app.post('/api/admin/vps/jobs/clear', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }

  const config = await getResolvedVpsConfig(c.env);
  const res = await callVpsApi(config, '/api/vps/jobs/clear', {
    method: 'POST',
    timeoutMs: 8000,
  });

  c.header('Cache-Control', 'no-store');
  if (!res.ok) {
    return c.json({ ok: false, code: res.code, error: res.error }, res.status);
  }
  return c.json(res.data);
});

app.delete('/api/admin/vps/jobs/:jobId', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }

  const jobId = c.req.param('jobId')?.trim() || '';
  if (!/^[a-zA-Z0-9_-]{4,80}$/.test(jobId)) {
    return c.json({ error: 'ID job tidak valid.' }, 400);
  }

  const config = await getResolvedVpsConfig(c.env);
  const res = await callVpsApi(config, `/api/vps/jobs/${encodeURIComponent(jobId)}`, {
    method: 'DELETE',
    timeoutMs: 8000,
  });

  c.header('Cache-Control', 'no-store');
  if (!res.ok) {
    return c.json({ ok: false, code: res.code, error: res.error }, res.status);
  }
  return c.json(res.data);
});

app.get('/api/admin/vps/jobs/:jobId', async (c) => {
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }

  const jobId = c.req.param('jobId')?.trim() || '';
  if (!/^[a-zA-Z0-9_-]{4,80}$/.test(jobId)) {
    return c.json({ error: 'ID job tidak valid.' }, 400);
  }

  const config = await getResolvedVpsConfig(c.env);
  const res = await callVpsApi(config, `/api/vps/jobs/${encodeURIComponent(jobId)}`, {
    timeoutMs: 8000,
  });

  c.header('Cache-Control', 'no-store');
  if (!res.ok) {
    return c.json({ ok: false, code: res.code, error: res.error }, res.status);
  }
  return c.json(res.data);
});

app.post('/api/admin/vps/jobs/:jobId/cancel', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }

  const jobId = c.req.param('jobId')?.trim() || '';
  if (!/^[a-zA-Z0-9_-]{4,80}$/.test(jobId)) {
    return c.json({ error: 'ID job tidak valid.' }, 400);
  }

  const config = await getResolvedVpsConfig(c.env);
  const res = await callVpsApi(config, `/api/vps/jobs/${encodeURIComponent(jobId)}/cancel`, {
    method: 'POST',
    timeoutMs: 8000,
  });

  c.header('Cache-Control', 'no-store');
  if (!res.ok) {
    return c.json({ ok: false, code: res.code, error: res.error }, res.status);
  }
  return c.json(res.data);
});

// ---------- SubSource Online Subtitle API (Indonesian & English Only) ----------

app.get('/api/admin/subsource/status', async (c) => {
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }

  const config = await getResolvedSubsourceConfig(c.env);
  const configured = Boolean(config.apiKey);
  const shouldTest = c.req.query('test') === '1';

  let verified: boolean | null = null;
  let error: string | null = null;

  if (configured && shouldTest) {
    const probe = await callSubsourceJson(
      config.apiKey,
      '/movies/search?searchType=text&q=Matrix&limit=1',
      8000
    );
    verified = probe.ok;
    error = probe.ok ? null : probe.error;
  }

  c.header('Cache-Control', 'no-store');
  return c.json({
    configured,
    hasApiKey: configured,
    apiKeyMasked: configured ? maskSubsourceApiKey(config.apiKey) : null,
    source: config.source,
    verified,
    error,
  });
});

app.put('/api/admin/subsource/config', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }
  if (!c.env.DB) {
    return c.json({ error: 'Database D1 belum terhubung.' }, 503);
  }

  const rawBody = await c.req
    .json<Record<string, unknown>>()
    .catch((): Record<string, unknown> => ({}));
  const apiKey = typeof rawBody.api_key === 'string' ? rawBody.api_key.trim() : '';

  if (!apiKey || apiKey.length < 12 || apiKey.length > 256) {
    return c.json({ error: 'SubSource API Key wajib diisi (minimal 12 karakter).' }, 400);
  }

  // Verify live key against SubSource API before saving
  const probe = await callSubsourceJson(
    apiKey,
    '/movies/search?searchType=text&q=Matrix&limit=1',
    8000
  );
  if (!probe.ok && probe.code === 'SUBSOURCE_AUTH_FAILED') {
    return c.json({ error: probe.error, code: probe.code }, 401);
  }

  await saveSubsourceApiKey(c.env.DB, apiKey);

  c.header('Cache-Control', 'no-store');
  return c.json({
    ok: true,
    configured: true,
    hasApiKey: true,
    apiKeyMasked: maskSubsourceApiKey(apiKey),
    source: 'd1',
    verified: probe.ok,
    error: probe.ok ? null : probe.error,
  });
});

app.delete('/api/admin/subsource/config', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }
  if (!c.env.DB) {
    return c.json({ error: 'Database D1 belum terhubung.' }, 503);
  }

  await deleteSubsourceApiKey(c.env.DB);
  c.header('Cache-Control', 'no-store');
  return c.json({ ok: true });
});

app.get('/api/admin/subsource/movies', async (c) => {
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }

  const config = await getResolvedSubsourceConfig(c.env);
  if (!config.apiKey) {
    return c.json(
      {
        ok: false,
        code: 'SUBSOURCE_NOT_CONFIGURED',
        error:
          'SubSource API Key belum dikonfigurasi. Atur API Key di Pengaturan Global CMS (D1) terlebih dahulu.',
      },
      503
    );
  }

  const manualQuery = (c.req.query('q') || '').trim().slice(0, 140);
  const rawTmdbId = Number.parseInt(c.req.query('tmdbId') || '', 10);
  const tmdbId = Number.isInteger(rawTmdbId) && rawTmdbId > 0 ? rawTmdbId : null;
  const rawMediaType = c.req.query('mediaType');
  const mediaType: MediaType | null =
    rawMediaType === 'tv' ? 'tv' : rawMediaType === 'movie' ? 'movie' : null;
  const titleHint = (c.req.query('title') || '').trim().slice(0, 140);
  const rawYear = Number.parseInt(c.req.query('year') || '', 10);
  const year = Number.isInteger(rawYear) && rawYear > 1800 && rawYear < 2200 ? rawYear : null;
  const rawSeason = Number.parseInt(c.req.query('season') || '', 10);
  const season =
    Number.isInteger(rawSeason) && rawSeason >= 0 && rawSeason <= 100 ? rawSeason : null;
  let imdbId = /^tt\d+$/i.test((c.req.query('imdbId') || '').trim())
    ? (c.req.query('imdbId') || '').trim()
    : null;

  if (!manualQuery && !tmdbId && !titleHint && !imdbId) {
    return c.json(
      { ok: false, error: 'Masukkan kata kunci judul atau pilih konten TMDB terlebih dahulu.' },
      400
    );
  }

  let matchMethod: 'imdb' | 'text' = 'text';
  let movies: SubsourceMovieItem[] = [];

  // Automatic TMDB -> IMDb lookup when searching without an explicit manual query override
  if (!manualQuery && tmdbId && !imdbId) {
    const tmdbKey = await getResolvedTmdbApiKey(c.env);
    if (tmdbKey) {
      const ext = await lookupTmdbExternalIds(tmdbKey, mediaType || 'movie', tmdbId);
      imdbId = ext.imdbId;
    }
  }

  if (!manualQuery && imdbId) {
    const imdbRes = await callSubsourceJson<{ data?: unknown[] }>(
      config.apiKey,
      `/movies/search?searchType=imdb&imdb=${encodeURIComponent(imdbId)}`
    );
    if (!imdbRes.ok) {
      return c.json({ ok: false, code: imdbRes.code, error: imdbRes.error }, imdbRes.status);
    }
    const parsed = Array.isArray(imdbRes.data?.data)
      ? imdbRes.data.data
          .map((item) => normalizeSubsourceMovie(item))
          .filter((item): item is SubsourceMovieItem => item !== null)
      : [];
    if (parsed.length > 0) {
      movies = parsed;
      matchMethod = 'imdb';
    }
  }

  // Fallback to text search (or direct manual query)
  const effectiveTextQuery = manualQuery || titleHint;
  if (movies.length === 0 && effectiveTextQuery) {
    const qs = new URLSearchParams({
      searchType: 'text',
      q: effectiveTextQuery,
    });
    if (!manualQuery && mediaType) {
      qs.set('type', mediaType === 'tv' ? 'tvseries' : 'movie');
    }
    if (!manualQuery && year) {
      qs.set('year', String(year));
    }

    let textRes = await callSubsourceJson<{ data?: unknown[] }>(
      config.apiKey,
      `/movies/search?${qs.toString()}`
    );
    if (!textRes.ok) {
      return c.json({ ok: false, code: textRes.code, error: textRes.error }, textRes.status);
    }

    let parsed = Array.isArray(textRes.data?.data)
      ? textRes.data.data
          .map((item) => normalizeSubsourceMovie(item))
          .filter((item): item is SubsourceMovieItem => item !== null)
      : [];

    // Retry without year/type filter if strict auto-search found nothing
    if (parsed.length === 0 && !manualQuery && (year || mediaType)) {
      const relaxedQs = new URLSearchParams({
        searchType: 'text',
        q: effectiveTextQuery,
      });
      textRes = await callSubsourceJson<{ data?: unknown[] }>(
        config.apiKey,
        `/movies/search?${relaxedQs.toString()}`
      );
      if (textRes.ok && Array.isArray(textRes.data?.data)) {
        parsed = textRes.data.data
          .map((item) => normalizeSubsourceMovie(item))
          .filter((item): item is SubsourceMovieItem => item !== null);
      }
    }

    movies = parsed;
    matchMethod = 'text';
  }

  const ranked = rankSubsourceMovies(movies, {
    mediaType,
    year,
    season,
    imdbId,
    title: manualQuery || titleHint,
  });

  c.header('Cache-Control', 'no-store');
  return c.json({
    ok: true,
    matchMethod,
    imdbId,
    movies: ranked.slice(0, 20),
  });
});

app.get('/api/admin/subsource/subtitles', async (c) => {
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }

  const config = await getResolvedSubsourceConfig(c.env);
  if (!config.apiKey) {
    return c.json(
      {
        ok: false,
        code: 'SUBSOURCE_NOT_CONFIGURED',
        error: 'SubSource API Key belum dikonfigurasi.',
      },
      503
    );
  }

  const movieId = Number.parseInt(c.req.query('movieId') || '', 10);
  if (!Number.isInteger(movieId) || movieId <= 0) {
    return c.json({ ok: false, error: 'movieId SubSource tidak valid.' }, 400);
  }

  const rawLang = (c.req.query('lang') || 'all').trim().toLowerCase();
  const singleLang = rawLang === 'all' ? null : normalizeAllowedSubsourceLanguage(rawLang);
  if (rawLang !== 'all' && !singleLang) {
    return c.json(
      {
        ok: false,
        error: 'Filter bahasa hanya mendukung Indonesia (indonesian) dan English (english).',
      },
      400
    );
  }

  const releaseQuery = (c.req.query('q') || '').trim().slice(0, 120);
  const rawPage = Number.parseInt(c.req.query('page') || '1', 10);
  const page = Number.isInteger(rawPage) && rawPage >= 1 && rawPage <= 50 ? rawPage : 1;
  const rawLimit = Number.parseInt(c.req.query('limit') || '40', 10);
  const limit = Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= 60 ? rawLimit : 40;

  const langParam = buildSubsourceLanguageParam(singleLang);
  const qs = new URLSearchParams({
    movieId: String(movieId),
    language: langParam,
    page: String(page),
    limit: String(limit),
  });

  const res = await callSubsourceJson<{
    data?: unknown[];
    pagination?: { page?: number; limit?: number; total?: number; pages?: number };
  }>(config.apiKey, `/subtitles?${qs.toString()}`);

  c.header('Cache-Control', 'no-store');
  if (!res.ok) {
    return c.json({ ok: false, code: res.code, error: res.error }, res.status);
  }

  const subtitles = normalizeAndFilterSubsourceSubtitles(res.data?.data, singleLang, releaseQuery);
  return c.json({
    ok: true,
    movieId,
    allowedLanguages: ['indonesian', 'english'],
    subtitles,
    pagination: res.data?.pagination ?? {
      page,
      limit,
      total: subtitles.length,
      pages: 1,
    },
  });
});

app.post('/api/admin/vps/subtitles/subsource', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }

  const rawBody = await c.req
    .json<Record<string, unknown>>()
    .catch((): Record<string, unknown> => ({}));

  const subtitleId = Number(rawBody.subtitleId);
  if (!Number.isInteger(subtitleId) || subtitleId <= 0) {
    return c.json({ error: 'subtitleId SubSource tidak valid.' }, 400);
  }

  const language = normalizeAllowedSubsourceLanguage(rawBody.language);
  if (!language) {
    return c.json({ error: 'Hanya subtitle bahasa Indonesia dan English yang diizinkan.' }, 400);
  }

  const subsourceCfg = await getResolvedSubsourceConfig(c.env);
  if (!subsourceCfg.apiKey) {
    return c.json(
      {
        ok: false,
        code: 'SUBSOURCE_NOT_CONFIGURED',
        error: 'SubSource API Key belum dikonfigurasi di Pengaturan Global CMS (D1).',
      },
      503
    );
  }

  const vpsConfig = await getResolvedVpsConfig(c.env);
  const seasonNum =
    typeof rawBody.seasonNumber === 'number' && Number.isInteger(rawBody.seasonNumber)
      ? rawBody.seasonNumber
      : undefined;
  const episodeNum =
    typeof rawBody.episodeNumber === 'number' && Number.isInteger(rawBody.episodeNumber)
      ? rawBody.episodeNumber
      : undefined;

  const vpsRes = await callVpsApi<{ requiresSelection?: boolean }>(
    vpsConfig,
    '/api/vps/subtitles/import-subsource',
    {
      method: 'POST',
      body: {
        subtitleId,
        apiKey: subsourceCfg.apiKey,
        language,
        releaseName:
          typeof rawBody.releaseName === 'string'
            ? rawBody.releaseName.trim().slice(0, 180)
            : undefined,
        preferredEntry:
          typeof rawBody.preferredEntry === 'string'
            ? rawBody.preferredEntry.trim().slice(0, 260)
            : undefined,
        seasonNumber: seasonNum,
        episodeNumber: episodeNum,
      },
      timeoutMs: 25_000,
    }
  );

  c.header('Cache-Control', 'no-store');
  if (!vpsRes.ok) {
    return c.json({ ok: false, code: vpsRes.code, error: vpsRes.error }, vpsRes.status);
  }

  const statusCode = vpsRes.data?.requiresSelection ? 200 : 201;
  return c.json(vpsRes.data, statusCode);
});

// ---------- Optional S3-Compatible Image Upload Endpoint ----------

app.post('/api/upload', async (c) => {
  if (!isAllowedOrigin(c)) {
    return c.json({ error: 'Origin tidak diizinkan.' }, 403);
  }
  const auth = await requireAdminSession(c);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }

  const s3Config = await getResolvedS3Config(c.env);
  if (!isS3ConfigReady(s3Config)) {
    return c.json(
      {
        error:
          'S3 Object Storage belum dikonfigurasi. Gunakan URL TMDB CDN atau masukkan URL gambar eksternal.',
      },
      501
    );
  }

  const formData = await c.req.formData().catch(() => null);
  const file = formData ? (formData.get('file') as unknown) : null;
  if (!(file instanceof File)) {
    return c.json({ error: 'Field file wajib disertakan.' }, 400);
  }

  const rawKind = formData ? formData.get('kind') : null;
  const kind: 'poster' | 'backdrop' = rawKind === 'backdrop' ? 'backdrop' : 'poster';
  const reqOrigin = new URL(c.req.url).origin;
  const result = await uploadImageToS3(c.env, file, { reqOrigin, kind });
  if (!result.ok) {
    return c.json({ error: result.error }, result.status as 400 | 501 | 502);
  }

  return c.json({ url: result.url, key: result.key });
});

function formatIsoDuration(minutes: number | null | undefined): string {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes <= 0) {
    return 'PT0M0S';
  }
  const totalMinutes = Math.round(minutes);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours > 0) {
    return `PT${hours}H${mins}M0S`;
  }
  return `PT${mins}M0S`;
}

function toHighResTmdbUrl(url: string | null | undefined): string {
  if (!url) return '';
  return url.replace(
    /^(https:\/\/image\.tmdb\.org\/t\/p\/)(?:w185|w342|w500)(\/.+)$/,
    '$1original$2'
  );
}

function toIsoUploadDate(
  cmsPublishedAt?: string | null,
  releaseDate?: string | null,
  releaseYear?: string | null
): string {
  for (const candidate of [cmsPublishedAt, releaseDate]) {
    if (candidate && candidate.trim()) {
      const parsed = new Date(candidate.trim());
      if (!Number.isNaN(parsed.getTime())) {
        return parsed.toISOString();
      }
    }
  }
  if (releaseYear && /^\d{4}$/.test(releaseYear.trim())) {
    return `${releaseYear.trim()}-01-01T00:00:00.000Z`;
  }
  return new Date().toISOString();
}

interface TmdbWatchMeta {
  title: string;
  overview: string | null;
  genres: string[];
  voteAverage: number | null;
  releaseDate: string | null;
  releaseYear: string | null;
  runtimeMinutes: number | null;
  backdropUrl: string | null;
  posterUrl: string | null;
}

async function fetchTmdbWatchMeta(
  env: Env,
  mediaType: MediaType,
  tmdbId: number
): Promise<TmdbWatchMeta | null> {
  const cred = await getResolvedTmdbApiKey(env);
  if (!cred || cred === 'your_tmdb_api_key_or_read_access_token') {
    return null;
  }

  const isBearer = cred.startsWith('eyJ') || cred.length > 40;
  const url = new URL(`https://api.themoviedb.org/3/${mediaType}/${tmdbId}`);
  url.searchParams.set('language', 'en-US');
  if (!isBearer) {
    url.searchParams.set('api_key', cred);
  }

  try {
    const res = await fetch(url.toString(), {
      headers: {
        Accept: 'application/json',
        ...(isBearer ? { Authorization: `Bearer ${cred}` } : {}),
      },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      title?: string;
      name?: string;
      overview?: string;
      genres?: { id: number; name: string }[];
      vote_average?: number;
      release_date?: string;
      first_air_date?: string;
      runtime?: number | null;
      episode_run_time?: number[];
      last_episode_to_air?: { runtime?: number | null } | null;
      next_episode_to_air?: { runtime?: number | null } | null;
      backdrop_path?: string | null;
      poster_path?: string | null;
    };
    const releaseDate = data.release_date || data.first_air_date || null;
    const releaseYear = releaseDate && releaseDate.length >= 4 ? releaseDate.slice(0, 4) : null;
    const runtimeMinutes =
      (typeof data.runtime === 'number' && data.runtime > 0 ? data.runtime : null) ??
      (Array.isArray(data.episode_run_time)
        ? (data.episode_run_time.find((v) => typeof v === 'number' && v > 0) ?? null)
        : null) ??
      (typeof data.last_episode_to_air?.runtime === 'number' && data.last_episode_to_air.runtime > 0
        ? data.last_episode_to_air.runtime
        : null) ??
      (typeof data.next_episode_to_air?.runtime === 'number' && data.next_episode_to_air.runtime > 0
        ? data.next_episode_to_air.runtime
        : null);

    return {
      title: (data.title || data.name || '').trim() || `TMDB #${tmdbId}`,
      overview: data.overview?.trim() || null,
      genres: (data.genres ?? []).map((g) => g.name).filter(Boolean),
      voteAverage: typeof data.vote_average === 'number' ? data.vote_average : null,
      releaseDate,
      releaseYear,
      runtimeMinutes,
      backdropUrl: data.backdrop_path
        ? `https://image.tmdb.org/t/p/w1280${data.backdrop_path}`
        : null,
      posterUrl: data.poster_path ? `https://image.tmdb.org/t/p/original${data.poster_path}` : null,
    };
  } catch {
    return null;
  }
}

async function findPublishedWatchPost(
  db: D1Database,
  mediaType: MediaType,
  tmdbId: number,
  postParam: string | null
): Promise<PostRecord | null> {
  const nowIso = new Date().toISOString();
  let post: PostRecord | null = null;

  try {
    if (postParam) {
      const isNumeric = /^\d+$/.test(postParam);
      post = await db
        .prepare(
          `SELECT ${POST_COLUMNS}
           FROM posts
           WHERE ${isNumeric ? 'id = ?' : 'slug = ?'} AND status = 'published' AND published_at <= ?
           LIMIT 1`
        )
        .bind(isNumeric ? Number(postParam) : postParam, nowIso)
        .first<PostRecord>();
    }

    if (!post) {
      post = await db
        .prepare(
          `SELECT ${POST_COLUMNS}
           FROM posts
           WHERE tmdb_id = ? AND media_type = ? AND status = 'published' AND published_at <= ?
           ORDER BY published_at DESC
           LIMIT 1`
        )
        .bind(tmdbId, mediaType, nowIso)
        .first<PostRecord>();
    }

    if (post && post.media_type === 'tv') {
      post.episodes = await fetchEpisodesForPost(db, post.id);
    }
  } catch (err) {
    console.error('Watch SSR D1 lookup error:', err);
    return null;
  }

  return post;
}

async function fetchSpaIndexHtml(c: Context<{ Bindings: Env }>): Promise<Response | null> {
  if (!c.env.ASSETS) return null;
  const rootUrl = new URL('/', c.req.url).toString();
  const rootRes = await c.env.ASSETS.fetch(
    new Request(rootUrl, {
      method: 'GET',
      headers: { Accept: 'text/html' },
    })
  );
  if (rootRes.ok) return rootRes;
  return c.env.ASSETS.fetch(c.req.raw);
}

function resolvePositiveIntParam(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const parsed = Number.parseInt(raw.trim(), 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function resolveWatchEpisode(
  episodes: readonly EpisodeRecord[],
  seasonNum: number | null,
  epNum: number | null
): EpisodeRecord | null {
  if (episodes.length === 0) return null;
  if (seasonNum !== null && epNum !== null) {
    const exact = episodes.find(
      (ep) => ep.season_number === seasonNum && ep.episode_number === epNum
    );
    if (exact) return exact;
  }
  if (seasonNum !== null) {
    const bySeason = episodes.find((ep) => ep.season_number === seasonNum);
    if (bySeason) return bySeason;
  }
  if (epNum !== null) {
    const byEp = episodes.find((ep) => ep.episode_number === epNum);
    if (byEp) return byEp;
  }
  return episodes.find((ep) => isSafeHttpUrl(ep.video_url)) ?? episodes[0] ?? null;
}

function buildVideoSourceContentUrl(
  workerBaseUrl: string,
  mediaType: MediaType,
  tmdbId: number,
  slug: string | null,
  season: string | null,
  episode: string | null,
  fallbackUrl: string,
  server?: string | null
): string {
  const cleanBase = workerBaseUrl.trim().replace(/\/+$/, '');
  if (!cleanBase || !isSafeHttpUrl(cleanBase)) {
    return fallbackUrl;
  }

  const target = new URL(`${cleanBase}/v/${mediaType}/${tmdbId}`);
  if (slug) {
    target.searchParams.set('post', slug);
  }
  if (mediaType === 'tv') {
    if (season) target.searchParams.set('season', season);
    if (episode) target.searchParams.set('ep', episode);
  }
  const serverNum = resolvePositiveIntParam(server);
  if (serverNum !== null && serverNum > 1) {
    target.searchParams.set('server', String(serverNum));
  }
  return target.toString();
}

app.get('/robots.txt', (c) => {
  const origin = new URL(c.req.url).origin;
  c.header('Cache-Control', 'public, max-age=3600');
  return c.text(buildRobotsTxt(origin), 200);
});

app.get('/sitemap.xml', async (c) => {
  const origin = new URL(c.req.url).origin;
  let posts: SitemapPostEntry[] = [];
  let episodes: SitemapEpisodeEntry[] = [];
  if (c.env.DB) {
    try {
      const nowIso = new Date().toISOString();
      const [postRows, episodeRows] = await Promise.all([
        c.env.DB.prepare(
          `SELECT tmdb_id, media_type, slug, updated_at, published_at
           FROM posts
           WHERE status = 'published' AND published_at <= ?
           ORDER BY published_at DESC
           LIMIT 5000`
        )
          .bind(nowIso)
          .all<SitemapPostEntry>(),
        c.env.DB.prepare(
          `SELECT p.tmdb_id, p.slug, e.season_number, e.episode_number, e.created_at, p.updated_at, p.published_at
           FROM episodes e
           INNER JOIN posts p ON p.id = e.post_id
           WHERE p.media_type = 'tv' AND p.status = 'published' AND p.published_at <= ?
           ORDER BY p.published_at DESC, e.season_number ASC, e.episode_number ASC
           LIMIT 10000`
        )
          .bind(nowIso)
          .all<SitemapEpisodeEntry>(),
      ]);
      posts = postRows.results ?? [];
      episodes = episodeRows.results ?? [];
    } catch (err) {
      console.error('GET /sitemap.xml DB error:', err);
    }
  }
  return new Response(buildSitemapXml(origin, posts, episodes), {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=300, stale-while-revalidate=600',
    },
  });
});

app.get('/watch/:mediaType/:tmdbId', async (c) => {
  const assetResponse = await fetchSpaIndexHtml(c);
  if (!assetResponse) {
    return c.text('Not Found', 404);
  }

  const reqUrl = new URL(c.req.url);
  const rawType = c.req.param('mediaType');
  const tmdbId = Number.parseInt(c.req.param('tmdbId'), 10);
  if ((rawType !== 'movie' && rawType !== 'tv') || !Number.isInteger(tmdbId) || tmdbId <= 0) {
    const fallbackSeo = buildWatchSeoMetadata({
      origin: reqUrl.origin,
      mediaType: rawType === 'tv' ? 'tv' : 'movie',
      tmdbId: Number.isInteger(tmdbId) && tmdbId > 0 ? tmdbId : 0,
      slug: null,
      title: 'Konten Tidak Ditemukan',
      releaseYear: null,
      hasMetadata: false,
    });
    return injectSeoIntoHtml(assetResponse, fallbackSeo);
  }

  const mediaType: MediaType = rawType;
  const postParam = c.req.query('post')?.trim() || null;
  const seasonParam = c.req.query('season')?.trim() || null;
  const episodeParam = c.req.query('ep')?.trim() || c.req.query('episode')?.trim() || null;
  const serverParam = c.req.query('server')?.trim() || null;

  const [post, tmdbMeta, videoSourceWorkerUrl] = await Promise.all([
    c.env.DB
      ? findPublishedWatchPost(c.env.DB, mediaType, tmdbId, postParam)
      : Promise.resolve(null),
    fetchTmdbWatchMeta(c.env, mediaType, tmdbId),
    getResolvedVideoSourceWorkerUrl(c.env),
  ]);

  if (!post && !tmdbMeta) {
    const missingSeo = buildWatchSeoMetadata({
      origin: reqUrl.origin,
      mediaType,
      tmdbId,
      slug: postParam,
      title: `TMDB #${tmdbId}`,
      releaseYear: null,
      hasMetadata: false,
    });
    return injectSeoIntoHtml(assetResponse, missingSeo);
  }

  const title = post?.title || tmdbMeta?.title || `TMDB #${tmdbId}`;
  const releaseYear = post?.release_year || tmdbMeta?.releaseYear || null;
  const uploadDate = toIsoUploadDate(post?.published_at, tmdbMeta?.releaseDate, releaseYear);
  const duration = formatIsoDuration(tmdbMeta?.runtimeMinutes ?? null);
  const thumbnail =
    post?.backdrop_url ||
    tmdbMeta?.backdropUrl ||
    toHighResTmdbUrl(post?.thumbnail_url) ||
    tmdbMeta?.posterUrl ||
    '';

  const resolvedSlug = post?.slug || postParam;
  const requestedSeason = resolvePositiveIntParam(seasonParam);
  const requestedEpisode = resolvePositiveIntParam(episodeParam);
  const matchedEpisode =
    mediaType === 'tv'
      ? resolveWatchEpisode(post?.episodes ?? [], requestedSeason, requestedEpisode)
      : null;
  const resolvedSeason =
    mediaType === 'tv' ? String(requestedSeason ?? matchedEpisode?.season_number ?? 1) : null;
  const resolvedEpisode =
    mediaType === 'tv' ? String(requestedEpisode ?? matchedEpisode?.episode_number ?? 1) : null;

  const baseVideoName = releaseYear ? `${title} (${releaseYear})` : title;
  const name =
    mediaType === 'tv' && resolvedSeason && resolvedEpisode
      ? `${baseVideoName} - S${resolvedSeason}E${resolvedEpisode}`
      : baseVideoName;

  const contentUrl = buildVideoSourceContentUrl(
    videoSourceWorkerUrl,
    mediaType,
    tmdbId,
    resolvedSlug,
    resolvedSeason,
    resolvedEpisode,
    c.req.url,
    serverParam
  );

  const schemaPayload = {
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    suportplataform: ['https://schema.org/IOSPlatform', 'https://schema.org/AndroidPlatform'],
    name,
    uploadDate,
    duration,
    thumbnailUrl: thumbnail ? [thumbnail] : [],
    contentUrl,
  };

  const hasExplicitEpisode =
    mediaType === 'tv' && (requestedSeason !== null || requestedEpisode !== null);

  const seoMeta = buildWatchSeoMetadata({
    origin: reqUrl.origin,
    mediaType,
    tmdbId,
    slug: resolvedSlug,
    title,
    releaseYear,
    releaseDate: tmdbMeta?.releaseDate || post?.published_at || null,
    overview: tmdbMeta?.overview ?? null,
    markdownContent: post?.markdown_content ?? null,
    imageUrl: thumbnail || null,
    genres: tmdbMeta?.genres ?? [],
    voteAverage: tmdbMeta?.voteAverage ?? post?.vote_average ?? null,
    resolution: post?.resolution ?? null,
    season: hasExplicitEpisode ? resolvedSeason : null,
    episode: hasExplicitEpisode ? resolvedEpisode : null,
    hasMetadata: true,
  });

  return injectSeoIntoHtml(assetResponse, seoMeta, schemaPayload);
});

const SEO_SPA_ROUTES = [
  '/',
  '/movies',
  '/tv',
  '/genre',
  '/request',
  '/bookmark',
  '/history',
  '/admin',
] as const;

for (const routePath of SEO_SPA_ROUTES) {
  app.get(routePath, async (c) => {
    const assetResponse = await fetchSpaIndexHtml(c);
    if (!assetResponse) {
      return c.text('Not Found', 404);
    }

    const reqUrl = new URL(c.req.url);
    let featuredImageUrl: string | null = null;
    if (c.env.DB && (routePath === '/' || routePath === '/movies' || routePath === '/tv')) {
      try {
        const nowIso = new Date().toISOString();
        const mediaClause =
          routePath === '/movies'
            ? "AND media_type = 'movie'"
            : routePath === '/tv'
              ? "AND media_type = 'tv'"
              : '';
        const row = await c.env.DB.prepare(
          `SELECT backdrop_url, thumbnail_url
           FROM posts
           WHERE status = 'published' AND published_at <= ? ${mediaClause}
           ORDER BY is_featured DESC, published_at DESC
           LIMIT 1`
        )
          .bind(nowIso)
          .first<{ backdrop_url: string | null; thumbnail_url: string | null }>();
        featuredImageUrl = row?.backdrop_url || toHighResTmdbUrl(row?.thumbnail_url) || null;
      } catch {
        featuredImageUrl = null;
      }
    }

    const seoMeta = buildStaticRouteSeoMetadata(
      reqUrl.origin,
      routePath,
      reqUrl.searchParams,
      featuredImageUrl
    );
    return injectSeoIntoHtml(assetResponse, seoMeta);
  });
}

app.all('/api/*', (c) => c.json({ error: 'Endpoint API tidak ditemukan.' }, 404));

app.all('*', async (c) => {
  if (c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.text('Not Found', 404);
});

export default app;
