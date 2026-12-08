import { timingSafeEqual } from './crypto';
import type { Env } from '../types';

export type VpsAutoApplyTargetKind = 'main' | 'backup' | 'episode' | 'episode-backup';

export const VPS_PENDING_PUBLISH_KEY_PREFIX = 'vps_pending_publish:';

export interface VpsCallbackClaims {
  purpose: 'vps_callback_v1';
  allowGdriveRefresh?: boolean;
  postId?: number;
  pendingPublishKey?: string;
  targetKind?: VpsAutoApplyTargetKind;
  backupIndex?: number;
  seasonNumber?: number;
  episodeNumber?: number;
  exp: number;
}

const cbEncoder = new TextEncoder();
const cbDecoder = new TextDecoder();

function toB64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromB64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function signVpsCallbackToken(
  claims: Omit<VpsCallbackClaims, 'purpose' | 'exp'>,
  secret: string,
  ttlSeconds = 60 * 60 * 12
): Promise<string> {
  const payload: VpsCallbackClaims = {
    ...claims,
    purpose: 'vps_callback_v1',
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = toB64Url(cbEncoder.encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey(
    'raw',
    cbEncoder.encode(`vps-cb:${secret}`),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, cbEncoder.encode(encoded));
  return `${encoded}.${toB64Url(new Uint8Array(sig))}`;
}

export async function verifyVpsCallbackToken(
  token: string,
  secret: string
): Promise<VpsCallbackClaims | null> {
  if (!token || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sigB64] = parts;
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      cbEncoder.encode(`vps-cb:${secret}`),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const expectedSig = new Uint8Array(
      await crypto.subtle.sign('HMAC', key, cbEncoder.encode(encoded))
    );
    const providedSig = fromB64Url(sigB64);
    if (!timingSafeEqual(expectedSig, providedSig)) return null;
    const parsed = JSON.parse(cbDecoder.decode(fromB64Url(encoded))) as VpsCallbackClaims;
    if (parsed.purpose !== 'vps_callback_v1') return null;
    if (typeof parsed.exp !== 'number' || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export const VPS_SETTINGS_KEYS = {
  BACKEND_URL: 'vps_backend_url',
  API_KEY: 'vps_api_key',
} as const;

export const ALLOWED_SUBTITLE_EXTENSIONS = new Set(['srt', 'vtt', 'ass', 'ssa']);
export const MAX_SUBTITLE_BYTES = 5 * 1024 * 1024; // 5 MB
const PROTECTED_VPS_ROOT_DIRS = new Set(['library', 'downloads', 'encoded', 'tmp']);

export function sanitizeVpsDeleteRelPath(
  rawPath: string
): { ok: true; relPath: string } | { ok: false; error: string } {
  const trimmed = (rawPath || '').replace(/\\/g, '/').replace(/^\/+/, '').trim();
  if (!trimmed || trimmed.length > 512 || trimmed.includes('\0')) {
    return { ok: false, error: 'Path file VPS tidak valid.' };
  }
  const segments = trimmed.split('/').filter(Boolean);
  if (segments.length === 0) {
    return { ok: false, error: 'Path file VPS wajib diisi.' };
  }
  for (const seg of segments) {
    if (seg === '.' || seg === '..' || seg.startsWith('.')) {
      return { ok: false, error: 'Path file tidak diizinkan (path traversal / tersembunyi).' };
    }
  }
  if (segments[0] === 'tmp') {
    return { ok: false, error: 'Direktori sementara (tmp) tidak dapat dihapus langsung.' };
  }
  if (segments.length === 1 && PROTECTED_VPS_ROOT_DIRS.has(segments[0])) {
    return { ok: false, error: `Folder sistem "${segments[0]}" tidak dapat dihapus.` };
  }
  return { ok: true, relPath: segments.join('/') };
}

export interface ResolvedVpsConfig {
  baseUrl: string;
  apiKey: string;
  source: 'd1' | 'env' | 'none';
}

export function normalizeVpsBaseUrl(
  rawUrl: string
): { ok: true; url: string; hostname: string } | { ok: false; error: string } {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed || trimmed.length > 512) {
    return { ok: false, error: 'URL Backend VPS wajib diisi dan maksimal 512 karakter.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Format URL Backend VPS tidak valid.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'URL Backend VPS wajib menggunakan protokol http atau https.' };
  }
  return {
    ok: true,
    url: `${parsed.origin}${parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '')}`,
    hostname: parsed.hostname,
  };
}

export function maskSecretPreview(secret: string): string | null {
  const trimmed = secret.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export function extractSubtitleExt(fileName: string): 'srt' | 'vtt' | 'ass' | 'ssa' | null {
  const trimmed = fileName.trim();
  if (!trimmed || trimmed.includes('\0')) return null;
  const match = trimmed.match(/\.([a-z0-9]+)$/i);
  if (!match) return null;
  const ext = match[1].toLowerCase();
  if (ext === 'srt' || ext === 'vtt' || ext === 'ass' || ext === 'ssa') return ext;
  return null;
}

export function extractGdriveInfoFromStreamUrl(
  rawUrl: string
): { fileId: string; fileName: string; extension: 'mp4' | 'mkv' } | null {
  try {
    const parsed = new URL(rawUrl.trim());
    const match = parsed.pathname.match(
      /^\/api\/gdrive\/stream\/([a-zA-Z0-9_-]{10,128})\/([^/]+)$/
    );
    if (!match) return null;
    const fileId = match[1];
    const fileName = decodeURIComponent(match[2]);
    const extMatch = fileName.match(/\.(mp4|mkv)$/i);
    if (!extMatch) return null;
    return {
      fileId,
      fileName,
      extension: extMatch[1].toLowerCase() === 'mkv' ? 'mkv' : 'mp4',
    };
  } catch {
    return null;
  }
}

async function readSettingText(db: D1Database, key: string): Promise<string | null> {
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

export async function getResolvedVpsConfig(env: Env): Promise<ResolvedVpsConfig> {
  let dbUrl: string | null = null;
  let dbKey: string | null = null;
  if (env.DB) {
    [dbUrl, dbKey] = await Promise.all([
      readSettingText(env.DB, VPS_SETTINGS_KEYS.BACKEND_URL),
      readSettingText(env.DB, VPS_SETTINGS_KEYS.API_KEY),
    ]);
  }
  const baseUrl = (dbUrl || env.VPS_BACKEND_URL || '').trim().replace(/\/+$/, '');
  const apiKey = (dbKey || env.VPS_API_KEY || '').trim();
  const source: 'd1' | 'env' | 'none' = dbUrl || dbKey ? 'd1' : baseUrl || apiKey ? 'env' : 'none';
  return { baseUrl, apiKey, source };
}

export async function saveVpsConfig(
  db: D1Database,
  baseUrl: string,
  apiKey: string
): Promise<void> {
  const nowIso = new Date().toISOString();
  await db.batch([
    db
      .prepare(
        `INSERT INTO settings (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
      .bind(VPS_SETTINGS_KEYS.BACKEND_URL, baseUrl, nowIso),
    db
      .prepare(
        `INSERT INTO settings (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
      .bind(VPS_SETTINGS_KEYS.API_KEY, apiKey, nowIso),
  ]);
}

export async function deleteVpsConfig(db: D1Database): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM settings WHERE key = ?').bind(VPS_SETTINGS_KEYS.BACKEND_URL),
    db.prepare('DELETE FROM settings WHERE key = ?').bind(VPS_SETTINGS_KEYS.API_KEY),
  ]);
}

export type VpsProxyResult<T = Record<string, unknown>> =
  | { ok: true; status: number; data: T }
  | {
      ok: false;
      status: 400 | 401 | 404 | 409 | 413 | 429 | 502 | 503 | 504;
      code:
        | 'VPS_NOT_CONFIGURED'
        | 'VPS_UNREACHABLE'
        | 'VPS_AUTH_FAILED'
        | 'VPS_TIMEOUT'
        | 'VPS_ERROR';
      error: string;
    };

export async function callVpsApi<T = Record<string, unknown>>(
  config: ResolvedVpsConfig,
  path: string,
  init: {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    body?: unknown;
    timeoutMs?: number;
  } = {}
): Promise<VpsProxyResult<T>> {
  if (!config.baseUrl || !config.apiKey) {
    return {
      ok: false,
      status: 503,
      code: 'VPS_NOT_CONFIGURED',
      error:
        'Backend VPS belum dikonfigurasi. Atur URL Backend VPS dan API Key di Pengaturan Global CMS.',
    };
  }

  const targetUrl = `${config.baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
  const method = init.method || 'GET';
  const timeoutMs = init.timeoutMs ?? 12_000;

  try {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${config.apiKey}`,
      Accept: 'application/json',
    };
    let encodedBody: string | undefined;
    if (init.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      encodedBody = JSON.stringify(init.body);
    }

    const res = await fetch(targetUrl, {
      method,
      headers,
      body: encodedBody,
      signal: AbortSignal.timeout(timeoutMs),
    });

    const parsed = (await res.json().catch(() => null)) as
      | (Record<string, unknown> & {
          error?: string;
          detail?: string;
        })
      | null;

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        status: 401,
        code: 'VPS_AUTH_FAILED',
        error:
          parsed?.error ||
          parsed?.detail ||
          'Autentikasi ke Backend VPS gagal. Periksa kembali VPS API Key.',
      };
    }

    if (!res.ok) {
      const msg =
        parsed?.error || parsed?.detail || `Backend VPS mengembalikan status HTTP ${res.status}.`;
      const mappedStatus =
        res.status === 400 ||
        res.status === 404 ||
        res.status === 409 ||
        res.status === 413 ||
        res.status === 429
          ? (res.status as 400 | 404 | 409 | 413 | 429)
          : 502;
      return {
        ok: false,
        status: mappedStatus,
        code: 'VPS_ERROR',
        error: msg,
      };
    }

    if (!parsed) {
      return {
        ok: false,
        status: 502,
        code: 'VPS_UNREACHABLE',
        error:
          'Backend VPS tidak mengembalikan respons JSON yang valid (kemungkinan server sedang mati atau proxy salah).',
      };
    }

    return { ok: true, status: res.status, data: parsed as T };
  } catch (err) {
    if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      return {
        ok: false,
        status: 504,
        code: 'VPS_TIMEOUT',
        error: 'Koneksi ke Backend VPS timeout. Pastikan service FastAPI di VPS sedang aktif.',
      };
    }
    return {
      ok: false,
      status: 502,
      code: 'VPS_UNREACHABLE',
      error:
        'Tidak dapat terhubung ke Backend VPS. Pastikan server VPS hidup dan URL backend sudah benar.',
    };
  }
}
