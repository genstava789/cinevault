import type { Env } from '../types';

export const GDRIVE_SETTINGS_KEYS = {
  CREDENTIALS_URL: 'gdrive_credentials_url',
  OAUTH_CONFIG: 'gdrive_oauth_config',
  TOKENS: 'gdrive_tokens',
} as const;

export const GDRIVE_OAUTH_SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
].join(' ');

export function hasGdriveUploadScope(scope: string | null | undefined): boolean {
  if (!scope || typeof scope !== 'string') return false;
  const tokens = scope
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return tokens.some(
    (t) =>
      t === 'https://www.googleapis.com/auth/drive.file' ||
      t === 'https://www.googleapis.com/auth/drive'
  );
}

export const MAX_CREDENTIALS_JSON_BYTES = 64 * 1024; // 64 KB
export const ALLOWED_DRIVE_VIDEO_EXTENSIONS = ['mp4', 'mkv'] as const;
export type AllowedDriveVideoExtension = (typeof ALLOWED_DRIVE_VIDEO_EXTENSIONS)[number];

const ALLOWED_MP4_MIMES = new Set(['video/mp4', 'application/mp4', 'application/octet-stream']);
const ALLOWED_MKV_MIMES = new Set([
  'video/x-matroska',
  'video/matroska',
  'application/x-matroska',
  'application/octet-stream',
]);

const ALLOWED_GOOGLE_AUTH_HOSTS = new Set(['accounts.google.com']);
const ALLOWED_GOOGLE_TOKEN_HOSTS = new Set(['oauth2.googleapis.com', 'www.googleapis.com']);

export interface StoredGoogleOAuthConfig {
  client_id: string;
  client_secret: string;
  project_id: string | null;
  auth_uri: string;
  token_uri: string;
  redirect_uris: string[];
}

export interface StoredGoogleDriveTokens {
  access_token: string;
  refresh_token: string | null;
  expires_at: number; // epoch ms
  scope: string;
  account_email: string | null;
  account_name: string | null;
  account_picture: string | null;
  connected_at: string;
}

export interface RawGoogleDriveFile {
  id?: string;
  name?: string;
  mimeType?: string;
  size?: string | number;
  modifiedTime?: string;
  trashed?: boolean;
  thumbnailLink?: string;
  videoMediaMetadata?: {
    width?: number;
    height?: number;
    durationMillis?: string | number;
  };
}

export interface ValidatedDriveFolder {
  id: string;
  name: string;
  modifiedTime: string | null;
}

export interface ValidatedDriveVideo {
  id: string;
  name: string;
  mimeType: string;
  extension: AllowedDriveVideoExtension;
  sizeBytes: number | null;
  width: number | null;
  height: number | null;
  durationMillis: number | null;
  thumbnailLink: string | null;
  modifiedTime: string | null;
}

export function isValidDriveId(raw: string): boolean {
  return raw === 'root' || /^[a-zA-Z0-9_-]{10,128}$/.test(raw);
}

export function isValidDriveFileId(raw: string): boolean {
  return /^[a-zA-Z0-9_-]{10,128}$/.test(raw);
}

export function normalizeCredentialsRawUrl(
  rawUrl: string
): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    return { ok: false, error: 'URL raw credentials.json tidak valid atau terlalu panjang.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Format URL credentials.json tidak valid.' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'URL raw credentials.json wajib menggunakan protokol HTTPS.' };
  }

  // Auto-convert standard GitHub blob links to raw.githubusercontent.com
  if (parsed.hostname === 'github.com') {
    const blobMatch = parsed.pathname.match(/^\/([^/]+)\/([^/]+)\/blob\/(.+)$/);
    if (blobMatch) {
      return {
        ok: true,
        url: `https://raw.githubusercontent.com/${blobMatch[1]}/${blobMatch[2]}/${blobMatch[3]}`,
      };
    }
  }

  // Auto-convert gist.github.com/<user>/<id> to gist.githubusercontent.com/<user>/<id>/raw
  if (parsed.hostname === 'gist.github.com') {
    const gistMatch = parsed.pathname.match(/^\/([^/]+)\/([a-f0-9]+)\/?$/i);
    if (gistMatch) {
      return {
        ok: true,
        url: `https://gist.githubusercontent.com/${gistMatch[1]}/${gistMatch[2]}/raw`,
      };
    }
  }

  return { ok: true, url: parsed.toString() };
}

export function maskClientId(clientId: string): string {
  const trimmed = clientId.trim();
  if (trimmed.length <= 18) return trimmed;
  return `${trimmed.slice(0, 10)}...${trimmed.slice(-12)}`;
}

export function parseGoogleOAuthCredentialsJson(
  rawInput: unknown
): { ok: true; config: StoredGoogleOAuthConfig } | { ok: false; error: string } {
  let parsed: unknown = rawInput;
  if (typeof rawInput === 'string') {
    const trimmed = rawInput.trim();
    if (!trimmed) {
      return { ok: false, error: 'Isi credentials.json kosong.' };
    }
    if (trimmed.length > MAX_CREDENTIALS_JSON_BYTES) {
      return { ok: false, error: 'Ukuran file credentials.json melebihi batas aman (64 KB).' };
    }
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return {
        ok: false,
        error:
          'Format credentials.json tidak valid. Pastikan URL mengarah ke konten JSON mentah (raw), bukan halaman HTML.',
      };
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Struktur credentials.json harus berupa objek JSON.' };
  }

  const root = parsed as Record<string, unknown>;
  const sectionRaw =
    root.web && typeof root.web === 'object' && !Array.isArray(root.web)
      ? (root.web as Record<string, unknown>)
      : root.client_id
        ? root
        : null;

  if (!sectionRaw) {
    return {
      ok: false,
      error:
        'credentials.json harus bertipe Google OAuth Client "web" (memiliki objek "web" dengan client_id dan client_secret).',
    };
  }

  const clientId = typeof sectionRaw.client_id === 'string' ? sectionRaw.client_id.trim() : '';
  const clientSecret =
    typeof sectionRaw.client_secret === 'string' ? sectionRaw.client_secret.trim() : '';

  if (!clientId || clientId.length > 256 || !/^[a-zA-Z0-9._-]+$/.test(clientId)) {
    return { ok: false, error: 'Field "client_id" di credentials.json tidak valid.' };
  }
  if (!clientSecret || clientSecret.length > 256) {
    return { ok: false, error: 'Field "client_secret" di credentials.json wajib diisi.' };
  }

  const rawAuthUri =
    typeof sectionRaw.auth_uri === 'string' && sectionRaw.auth_uri.trim()
      ? sectionRaw.auth_uri.trim()
      : 'https://accounts.google.com/o/oauth2/auth';
  const rawTokenUri =
    typeof sectionRaw.token_uri === 'string' && sectionRaw.token_uri.trim()
      ? sectionRaw.token_uri.trim()
      : 'https://oauth2.googleapis.com/token';

  try {
    const authUrl = new URL(rawAuthUri);
    if (authUrl.protocol !== 'https:' || !ALLOWED_GOOGLE_AUTH_HOSTS.has(authUrl.hostname)) {
      return { ok: false, error: 'auth_uri harus mengarah ke domain resmi accounts.google.com.' };
    }
  } catch {
    return { ok: false, error: 'auth_uri di credentials.json tidak valid.' };
  }

  try {
    const tokenUrl = new URL(rawTokenUri);
    if (tokenUrl.protocol !== 'https:' || !ALLOWED_GOOGLE_TOKEN_HOSTS.has(tokenUrl.hostname)) {
      return {
        ok: false,
        error: 'token_uri harus mengarah ke domain resmi oauth2.googleapis.com.',
      };
    }
  } catch {
    return { ok: false, error: 'token_uri di credentials.json tidak valid.' };
  }

  const redirectUris: string[] = Array.isArray(sectionRaw.redirect_uris)
    ? sectionRaw.redirect_uris
        .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
        .map((u) => u.trim())
        .slice(0, 20)
    : [];

  const projectId =
    typeof sectionRaw.project_id === 'string' && sectionRaw.project_id.trim()
      ? sectionRaw.project_id.trim().slice(0, 128)
      : null;

  return {
    ok: true,
    config: {
      client_id: clientId,
      client_secret: clientSecret,
      project_id: projectId,
      auth_uri: rawAuthUri,
      token_uri: rawTokenUri,
      redirect_uris: redirectUris,
    },
  };
}

export function extractAllowedVideoExtension(fileName: string): AllowedDriveVideoExtension | null {
  const trimmed = fileName.trim();
  if (!trimmed || trimmed.includes('\0')) return null;
  const match = trimmed.match(/\.([a-z0-9]+)$/i);
  if (!match) return null;
  const ext = match[1].toLowerCase();
  if (ext === 'mp4' || ext === 'mkv') return ext;
  return null;
}

export function validateDriveVideoFile(raw: RawGoogleDriveFile): ValidatedDriveVideo | null {
  if (!raw || raw.trashed) return null;
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const mimeType = typeof raw.mimeType === 'string' ? raw.mimeType.trim().toLowerCase() : '';

  if (!isValidDriveFileId(id) || !name) return null;
  if (mimeType === 'application/vnd.google-apps.folder' || mimeType.startsWith('application/vnd.google-apps.')) {
    return null;
  }

  const extension = extractAllowedVideoExtension(name);
  if (!extension) return null;

  const allowedMimes = extension === 'mp4' ? ALLOWED_MP4_MIMES : ALLOWED_MKV_MIMES;
  if (mimeType && !allowedMimes.has(mimeType)) {
    return null;
  }

  const parsedSize =
    raw.size !== undefined && raw.size !== null ? Number.parseInt(String(raw.size), 10) : Number.NaN;
  const sizeBytes = Number.isFinite(parsedSize) && parsedSize > 0 ? parsedSize : null;
  if (parsedSize === 0) return null;

  const meta = raw.videoMediaMetadata;
  const width =
    meta && typeof meta.width === 'number' && Number.isFinite(meta.width) && meta.width > 0
      ? Math.floor(meta.width)
      : null;
  const height =
    meta && typeof meta.height === 'number' && Number.isFinite(meta.height) && meta.height > 0
      ? Math.floor(meta.height)
      : null;
  const parsedDuration =
    meta?.durationMillis !== undefined && meta?.durationMillis !== null
      ? Number.parseInt(String(meta.durationMillis), 10)
      : Number.NaN;
  const durationMillis =
    Number.isFinite(parsedDuration) && parsedDuration > 0 ? parsedDuration : null;

  const canonicalMime = extension === 'mkv' ? 'video/x-matroska' : 'video/mp4';

  return {
    id,
    name: name.slice(0, 255),
    mimeType: mimeType && mimeType !== 'application/octet-stream' ? mimeType : canonicalMime,
    extension,
    sizeBytes,
    width,
    height,
    durationMillis,
    thumbnailLink:
      typeof raw.thumbnailLink === 'string' && raw.thumbnailLink.startsWith('https://')
        ? raw.thumbnailLink
        : null,
    modifiedTime: typeof raw.modifiedTime === 'string' ? raw.modifiedTime : null,
  };
}

export function buildSafeDriveStreamFilename(name: string, extension: AllowedDriveVideoExtension): string {
  const withoutExt = name.replace(/\.[a-z0-9]+$/i, '');
  const sanitized = withoutExt
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96);
  return `${sanitized || 'video'}.${extension}`;
}

export function escapeDriveQueryValue(input: string): string {
  return input
    .trim()
    .slice(0, 100)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'");
}

export function buildDriveBrowseQuery(params: {
  folderId: string;
  search?: string;
  source?: 'my-drive' | 'shared';
}): string {
  const parts: string[] = ['trashed = false'];
  const typeClause =
    "(mimeType = 'application/vnd.google-apps.folder' or mimeType = 'video/mp4' or mimeType = 'video/x-matroska' or mimeType = 'video/matroska' or name contains '.mp4' or name contains '.mkv')";
  parts.push(typeClause);

  const search = params.search?.trim();
  if (search) {
    parts.push(`name contains '${escapeDriveQueryValue(search)}'`);
  } else if (params.source === 'shared' && params.folderId === 'root') {
    parts.push('sharedWithMe = true');
  } else {
    parts.push(`'${params.folderId}' in parents`);
  }

  return parts.join(' and ');
}

export async function readGdriveSettingJson<T>(db: D1Database, key: string): Promise<T | null> {
  try {
    const row = await db
      .prepare('SELECT value FROM settings WHERE key = ? LIMIT 1')
      .bind(key)
      .first<{ value: string | null }>();
    if (!row?.value) return null;
    return JSON.parse(row.value) as T;
  } catch {
    return null;
  }
}

export async function readGdriveSettingText(db: D1Database, key: string): Promise<string | null> {
  try {
    const row = await db
      .prepare('SELECT value FROM settings WHERE key = ? LIMIT 1')
      .bind(key)
      .first<{ value: string | null }>();
    const trimmed = row?.value?.trim();
    return trimmed || null;
  } catch {
    return null;
  }
}

export async function writeGdriveSettings(
  db: D1Database,
  entries: { key: string; value: string }[],
  nowIso = new Date().toISOString()
): Promise<void> {
  if (entries.length === 0) return;
  await db.batch(
    entries.map((entry) =>
      db
        .prepare(
          `INSERT INTO settings (key, value, updated_at)
           VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET
             value = excluded.value,
             updated_at = excluded.updated_at`
        )
        .bind(entry.key, entry.value, nowIso)
    )
  );
}

export async function deleteGdriveSettings(db: D1Database, keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  await db.batch(keys.map((key) => db.prepare('DELETE FROM settings WHERE key = ?').bind(key)));
}

export async function getValidGdriveAccessToken(
  env: Env
): Promise<
  | { ok: true; accessToken: string; tokens: StoredGoogleDriveTokens }
  | { ok: false; code: 'NOT_CONNECTED' | 'REFRESH_FAILED'; error: string }
> {
  if (!env.DB) {
    return { ok: false, code: 'NOT_CONNECTED', error: 'Database D1 belum terhubung.' };
  }

  const [config, tokens] = await Promise.all([
    readGdriveSettingJson<StoredGoogleOAuthConfig>(env.DB, GDRIVE_SETTINGS_KEYS.OAUTH_CONFIG),
    readGdriveSettingJson<StoredGoogleDriveTokens>(env.DB, GDRIVE_SETTINGS_KEYS.TOKENS),
  ]);

  if (!tokens?.access_token) {
    return {
      ok: false,
      code: 'NOT_CONNECTED',
      error: 'Sesi Google Drive belum terhubung. Silakan login terlebih dahulu di halaman /admin.',
    };
  }

  // Still valid with 60s safety margin
  if (tokens.expires_at > Date.now() + 60_000) {
    return { ok: true, accessToken: tokens.access_token, tokens };
  }

  if (!tokens.refresh_token || !config) {
    return {
      ok: false,
      code: 'REFRESH_FAILED',
      error: 'Sesi Google Drive kedaluwarsa. Silakan lakukan Quick Auth ulang di halaman /admin.',
    };
  }

  try {
    const body = new URLSearchParams({
      client_id: config.client_id,
      client_secret: config.client_secret,
      refresh_token: tokens.refresh_token,
      grant_type: 'refresh_token',
    });

    const tokenRes = await fetch(config.token_uri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(8000),
    });

    const tokenJson = (await tokenRes.json().catch(() => null)) as {
      access_token?: string;
      expires_in?: number;
      scope?: string;
      error?: string;
      error_description?: string;
    } | null;

    if (!tokenRes.ok || !tokenJson?.access_token) {
      return {
        ok: false,
        code: 'REFRESH_FAILED',
        error:
          tokenJson?.error_description ||
          'Gagal memperbarui token Google Drive. Silakan login ulang.',
      };
    }

    const updatedTokens: StoredGoogleDriveTokens = {
      ...tokens,
      access_token: tokenJson.access_token,
      expires_at: Date.now() + Math.max(60, Number(tokenJson.expires_in ?? 3500)) * 1000,
      scope: tokenJson.scope || tokens.scope,
    };

    await writeGdriveSettings(env.DB, [
      { key: GDRIVE_SETTINGS_KEYS.TOKENS, value: JSON.stringify(updatedTokens) },
    ]);

    return { ok: true, accessToken: updatedTokens.access_token, tokens: updatedTokens };
  } catch {
    return {
      ok: false,
      code: 'REFRESH_FAILED',
      error: 'Gagal menghubungi server OAuth Google untuk memperbarui sesi.',
    };
  }
}
