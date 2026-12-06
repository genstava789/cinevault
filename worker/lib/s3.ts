import { AwsClient } from 'aws4fetch';
import type { Env } from '../types';

export const S3_SETTINGS_KEYS = {
  CONFIG: 's3_config',
} as const;

export const ALLOWED_S3_VIDEO_EXTENSIONS = ['mp4', 'mkv'] as const;
export type AllowedS3VideoExtension = (typeof ALLOWED_S3_VIDEO_EXTENSIONS)[number];

export const ALLOWED_S3_IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'avif'] as const;
export type AllowedS3ImageExtension = (typeof ALLOWED_S3_IMAGE_EXTENSIONS)[number];

const ALLOWED_IMAGE_TYPES = new Map<string, string>([
  ['image/jpeg', 'jpg'],
  ['image/jpg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['image/avif', 'avif'],
]);

const IMAGE_EXT_TO_MIME: Record<AllowedS3ImageExtension, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
};

const MAX_IMAGE_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB (supports high-res hero backdrops)
const MIN_S3_PART_BYTES = 5 * 1024 * 1024; // 5 MiB (S3 spec minimum)
const MAX_S3_PART_BYTES = 5 * 1024 * 1024 * 1024; // 5 GiB (S3 spec single-PUT / part max)
export const DEFAULT_S3_UPLOAD_CUTOFF = '2Gi';
export const DEFAULT_S3_CHUNK_SIZE = '2Gi';
export const DEFAULT_S3_UPLOAD_CUTOFF_BYTES = 2 * 1024 * 1024 * 1024; // 2 GiB
export const DEFAULT_S3_CHUNK_SIZE_BYTES = 2 * 1024 * 1024 * 1024; // 2 GiB

export interface StoredS3Config {
  provider: string;
  endpoint: string;
  region: string;
  bucket: string;
  access_key_id: string;
  secret_access_key: string;
  public_url: string;
  force_path_style: boolean;
  list_version: 1 | 2;
  upload_cutoff: string;
  chunk_size: string;
  upload_prefix: string;
}

export interface ResolvedS3Config {
  provider: string;
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicUrl: string;
  forcePathStyle: boolean;
  listVersion: 1 | 2;
  uploadCutoff: string;
  uploadCutoffBytes: number;
  chunkSize: string;
  chunkSizeBytes: number;
  uploadPrefix: string;
  source: 'd1' | 'env' | 'none';
}

export interface S3BucketItem {
  name: string;
  creationDate: string | null;
}

export interface S3FolderItem {
  prefix: string;
  name: string;
}

export interface S3VideoItem {
  bucket: string;
  key: string;
  name: string;
  extension: AllowedS3VideoExtension;
  mimeType: string;
  sizeBytes: number;
  lastModified: string | null;
  etag: string | null;
  streamUrl: string;
}

export function isS3Configured(env: Env): boolean {
  return Boolean(
    env.S3_ENDPOINT?.trim() && env.S3_ACCESS_KEY_ID?.trim() && env.S3_SECRET_ACCESS_KEY?.trim()
  );
}

export function isS3ConfigReady(config: ResolvedS3Config): boolean {
  return Boolean(config.endpoint && config.accessKeyId && config.secretAccessKey);
}

export function parseByteSize(
  raw: string | number | null | undefined,
  fallbackBytes: number
): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.min(MAX_S3_PART_BYTES, Math.max(MIN_S3_PART_BYTES, Math.floor(raw)));
  }
  if (typeof raw !== 'string') return fallbackBytes;
  const trimmed = raw.trim();
  if (!trimmed) return fallbackBytes;

  const match = trimmed.match(
    /^(\d+(?:\.\d+)?)\s*(b|k|ki|kb|kib|m|mi|mb|mib|g|gi|gb|gib|t|ti|tb|tib)?$/i
  );
  if (!match) return fallbackBytes;

  const num = Number.parseFloat(match[1]);
  if (!Number.isFinite(num) || num <= 0) return fallbackBytes;

  const unit = (match[2] || 'b').toLowerCase();
  const multipliers: Record<string, number> = {
    b: 1,
    k: 1024,
    ki: 1024,
    kb: 1000,
    kib: 1024,
    m: 1024 ** 2,
    mi: 1024 ** 2,
    mb: 1000 ** 2,
    mib: 1024 ** 2,
    g: 1024 ** 3,
    gi: 1024 ** 3,
    gb: 1000 ** 3,
    gib: 1024 ** 3,
    t: 1024 ** 4,
    ti: 1024 ** 4,
    tb: 1000 ** 4,
    tib: 1024 ** 4,
  };

  const bytes = Math.floor(num * (multipliers[unit] ?? 1));
  if (!Number.isFinite(bytes) || bytes <= 0) return fallbackBytes;
  return Math.min(MAX_S3_PART_BYTES, Math.max(MIN_S3_PART_BYTES, bytes));
}

export function normalizeS3Endpoint(
  rawUrl: string
): { ok: true; url: string; hostname: string } | { ok: false; error: string } {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed || trimmed.length > 512) {
    return { ok: false, error: 'Endpoint S3 wajib diisi dan maksimal 512 karakter.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Format URL Endpoint S3 tidak valid.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Endpoint S3 wajib menggunakan protokol https atau http.' };
  }
  return {
    ok: true,
    url: `${parsed.origin}${parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '')}`,
    hostname: parsed.hostname,
  };
}

export function isValidS3BucketName(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 63) return false;
  if (trimmed.includes('..') || trimmed.includes('/') || trimmed.includes('\\')) return false;
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,62}$/.test(trimmed);
}

export function sanitizeS3Prefix(raw: string | null | undefined): string | null {
  if (!raw) return '';
  const cleaned = raw.replace(/\\/g, '/').trim().replace(/^\/+/, '');
  if (!cleaned) return '';
  if (cleaned.includes('\0')) return null;
  const segments = cleaned.split('/').filter(Boolean);
  for (const seg of segments) {
    if (seg === '.' || seg === '..') return null;
  }
  return `${segments.join('/')}/`;
}

export function sanitizeS3Key(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/\\/g, '/').trim().replace(/^\/+/, '');
  if (!cleaned || cleaned.length > 1024 || cleaned.includes('\0')) return null;
  const segments = cleaned.split('/').filter(Boolean);
  if (segments.length === 0) return null;
  for (const seg of segments) {
    if (seg === '.' || seg === '..') return null;
  }
  return segments.join('/');
}

export function extractS3VideoExtension(nameOrKey: string): AllowedS3VideoExtension | null {
  const trimmed = nameOrKey.trim();
  if (!trimmed || trimmed.includes('\0') || trimmed.endsWith('/')) return null;
  const match = trimmed.match(/\.([a-z0-9]+)$/i);
  if (!match) return null;
  const ext = match[1].toLowerCase();
  if (ext === 'mp4' || ext === 'mkv') return ext;
  return null;
}

export function extractS3ImageExtension(nameOrKey: string): AllowedS3ImageExtension | null {
  const trimmed = nameOrKey.trim();
  if (!trimmed || trimmed.includes('\0') || trimmed.endsWith('/')) return null;
  const match = trimmed.match(/\.([a-z0-9]+)$/i);
  if (!match) return null;
  const ext = match[1].toLowerCase();
  if (ext === 'jpg' || ext === 'jpeg' || ext === 'png' || ext === 'webp' || ext === 'avif') {
    return ext;
  }
  return null;
}

export function getS3ImageMimeType(ext: AllowedS3ImageExtension): string {
  return IMAGE_EXT_TO_MIME[ext];
}

export function encodeRfc3986Segment(seg: string): string {
  return encodeURIComponent(seg).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

export function encodeS3KeyForUrl(key: string): string {
  return key
    .split('/')
    .filter((s) => s.length > 0)
    .map(encodeRfc3986Segment)
    .join('/');
}

export function buildS3ObjectUrl(
  config: Pick<ResolvedS3Config, 'endpoint' | 'forcePathStyle'>,
  bucket: string,
  key?: string
): string {
  const cleanEndpoint = config.endpoint.trim().replace(/\/+$/, '');
  const encodedKey = key ? encodeS3KeyForUrl(key) : '';
  if (config.forcePathStyle) {
    const encodedBucket = encodeRfc3986Segment(bucket);
    return encodedKey
      ? `${cleanEndpoint}/${encodedBucket}/${encodedKey}`
      : `${cleanEndpoint}/${encodedBucket}`;
  }
  const parsed = new URL(cleanEndpoint);
  parsed.hostname = `${bucket}.${parsed.hostname}`;
  const basePath = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
  return encodedKey ? `${parsed.origin}${basePath}/${encodedKey}` : `${parsed.origin}${basePath}/`;
}

export function buildS3VideoStreamUrl(
  config: Pick<ResolvedS3Config, 'publicUrl'>,
  origin: string,
  bucket: string,
  key: string
): string {
  const encodedKey = encodeS3KeyForUrl(key);
  const publicBase = config.publicUrl.trim().replace(/\/+$/, '');
  if (publicBase) {
    return `${publicBase}/${encodedKey}`;
  }
  const cleanOrigin = origin.trim().replace(/\/+$/, '');
  const streamPath = `/api/s3/stream/${encodeURIComponent(bucket)}/${encodedKey}`;
  return cleanOrigin ? `${cleanOrigin}${streamPath}` : streamPath;
}

export function buildS3ImageProxyUrl(
  config: Pick<ResolvedS3Config, 'publicUrl'>,
  origin: string,
  bucket: string,
  key: string
): string {
  const encodedKey = encodeS3KeyForUrl(key);
  const publicBase = config.publicUrl.trim().replace(/\/+$/, '');
  if (publicBase) {
    return `${publicBase}/${encodedKey}`;
  }
  const cleanOrigin = origin.trim().replace(/\/+$/, '');
  const imagePath = `/api/s3/image/${encodeURIComponent(bucket)}/${encodedKey}`;
  return cleanOrigin ? `${cleanOrigin}${imagePath}` : imagePath;
}

export function extractS3ImageInfoFromUrl(
  rawUrl: string
): { bucket: string; key: string; fileName: string; extension: AllowedS3ImageExtension } | null {
  try {
    const parsed = new URL(rawUrl.trim());
    const marker = '/api/s3/image/';
    if (!parsed.pathname.startsWith(marker)) return null;
    const rest = parsed.pathname.slice(marker.length);
    const slashIdx = rest.indexOf('/');
    if (slashIdx <= 0) return null;
    const bucket = decodeURIComponent(rest.slice(0, slashIdx)).trim();
    if (!isValidS3BucketName(bucket)) return null;

    const rawSegments = rest
      .slice(slashIdx + 1)
      .split('/')
      .filter((s) => s.length > 0);
    if (rawSegments.length === 0) return null;

    const decodedSegments: string[] = [];
    for (const seg of rawSegments) {
      const dec = decodeURIComponent(seg);
      if (!dec || dec === '.' || dec === '..' || dec.includes('\0')) return null;
      decodedSegments.push(dec);
    }
    const key = decodedSegments.join('/');
    const fileName = decodedSegments[decodedSegments.length - 1];
    const extension = extractS3ImageExtension(fileName);
    if (!extension) return null;

    return { bucket, key, fileName, extension };
  } catch {
    return null;
  }
}

export function extractS3InfoFromStreamUrl(
  rawUrl: string
): { bucket: string; key: string; fileName: string; extension: AllowedS3VideoExtension } | null {
  try {
    const parsed = new URL(rawUrl.trim());
    const marker = '/api/s3/stream/';
    if (!parsed.pathname.startsWith(marker)) return null;
    const rest = parsed.pathname.slice(marker.length);
    const slashIdx = rest.indexOf('/');
    if (slashIdx <= 0) return null;
    const bucket = decodeURIComponent(rest.slice(0, slashIdx)).trim();
    if (!isValidS3BucketName(bucket)) return null;

    const rawSegments = rest
      .slice(slashIdx + 1)
      .split('/')
      .filter((s) => s.length > 0);
    if (rawSegments.length === 0) return null;

    const decodedSegments: string[] = [];
    for (const seg of rawSegments) {
      const dec = decodeURIComponent(seg);
      if (!dec || dec === '.' || dec === '..' || dec.includes('\0')) return null;
      decodedSegments.push(dec);
    }
    const key = decodedSegments.join('/');
    const fileName = decodedSegments[decodedSegments.length - 1];
    const extension = extractS3VideoExtension(fileName);
    if (!extension) return null;

    return { bucket, key, fileName, extension };
  } catch {
    return null;
  }
}

export function maskS3Credential(secret: string): string | null {
  const trimmed = secret.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export function parseRcloneS3Config(rawIni: string):
  | {
      ok: true;
      parsed: {
        sectionName: string | null;
        provider: string;
        endpoint: string;
        region: string;
        bucket: string;
        access_key_id: string;
        secret_access_key: string;
        public_url: string;
        force_path_style: boolean;
        list_version: 1 | 2;
        upload_cutoff: string;
        chunk_size: string;
        upload_prefix: string;
      };
    }
  | { ok: false; error: string } {
  const trimmed = rawIni.trim();
  if (!trimmed) {
    return { ok: false, error: 'Konfigurasi rclone S3 kosong.' };
  }
  if (trimmed.length > 16_384) {
    return { ok: false, error: 'Konfigurasi rclone terlalu panjang (maksimal 16 KB).' };
  }

  let sectionName: string | null = null;
  const kv = new Map<string, string>();

  for (const rawLine of trimmed.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    const secMatch = line.match(/^\[([^\]]+)\]$/);
    if (secMatch) {
      if (!sectionName) sectionName = secMatch[1].trim();
      continue;
    }
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const k = line.slice(0, eqIdx).trim().toLowerCase();
    let v = line.slice(eqIdx + 1).trim();
    if (
      (v.startsWith('"') && v.endsWith('"') && v.length >= 2) ||
      (v.startsWith("'") && v.endsWith("'") && v.length >= 2)
    ) {
      v = v.slice(1, -1).trim();
    }
    if (k) kv.set(k, v);
  }

  const typeVal = (kv.get('type') || 's3').toLowerCase();
  if (typeVal !== 's3') {
    return { ok: false, error: `Tipe remote "${typeVal}" tidak didukung. Wajib bertipe "s3".` };
  }

  const endpointRaw = kv.get('endpoint') || kv.get('s3_endpoint') || '';
  const accessKeyId = kv.get('access_key_id') || kv.get('s3_access_key_id') || '';
  const secretAccessKey = kv.get('secret_access_key') || kv.get('s3_secret_access_key') || '';

  if (!endpointRaw) {
    return { ok: false, error: 'Field "endpoint" wajib ada pada konfigurasi S3.' };
  }
  if (!accessKeyId) {
    return { ok: false, error: 'Field "access_key_id" wajib ada pada konfigurasi S3.' };
  }
  if (!secretAccessKey) {
    return { ok: false, error: 'Field "secret_access_key" wajib ada pada konfigurasi S3.' };
  }

  const normalizedEndpoint = normalizeS3Endpoint(endpointRaw);
  if (!normalizedEndpoint.ok) {
    return { ok: false, error: normalizedEndpoint.error };
  }

  const forcePathRaw = (kv.get('force_path_style') ?? 'true').toLowerCase();
  const forcePathStyle = forcePathRaw !== 'false' && forcePathRaw !== '0' && forcePathRaw !== 'no';
  const listVerRaw = Number.parseInt(kv.get('list_version') || '2', 10);
  const listVersion: 1 | 2 = listVerRaw === 1 ? 1 : 2;
  const uploadCutoff = kv.get('upload_cutoff') || DEFAULT_S3_UPLOAD_CUTOFF;
  const chunkSize = kv.get('chunk_size') || DEFAULT_S3_CHUNK_SIZE;
  const bucket = (kv.get('bucket') || kv.get('s3_bucket') || '').trim();
  const publicUrl = (kv.get('public_url') || kv.get('s3_public_url') || '')
    .trim()
    .replace(/\/+$/, '');
  const uploadPrefix = sanitizeS3Prefix(kv.get('upload_prefix') || '') ?? '';

  return {
    ok: true,
    parsed: {
      sectionName,
      provider: (kv.get('provider') || 'S3').trim().slice(0, 64) || 'S3',
      endpoint: normalizedEndpoint.url,
      region: (kv.get('region') || 'us-east-1').trim() || 'us-east-1',
      bucket,
      access_key_id: accessKeyId.trim(),
      secret_access_key: secretAccessKey.trim(),
      public_url: publicUrl,
      force_path_style: forcePathStyle,
      list_version: listVersion,
      upload_cutoff: uploadCutoff,
      chunk_size: chunkSize,
      upload_prefix: uploadPrefix,
    },
  };
}

async function readS3SettingJson(db: D1Database): Promise<Partial<StoredS3Config> | null> {
  try {
    const row = await db
      .prepare('SELECT value FROM settings WHERE key = ? LIMIT 1')
      .bind(S3_SETTINGS_KEYS.CONFIG)
      .first<{ value: string | null }>();
    if (!row?.value) return null;
    const parsed = JSON.parse(row.value) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as Partial<StoredS3Config>;
  } catch {
    return null;
  }
}

export async function getResolvedS3Config(env: Env): Promise<ResolvedS3Config> {
  const dbCfg = env.DB ? await readS3SettingJson(env.DB) : null;
  const hasDb = Boolean(
    dbCfg &&
    dbCfg.endpoint?.trim() &&
    dbCfg.access_key_id?.trim() &&
    dbCfg.secret_access_key?.trim()
  );

  if (hasDb && dbCfg) {
    const uploadCutoff = (dbCfg.upload_cutoff || DEFAULT_S3_UPLOAD_CUTOFF).trim();
    const chunkSize = (dbCfg.chunk_size || DEFAULT_S3_CHUNK_SIZE).trim();
    return {
      provider: (dbCfg.provider || 'S3').trim() || 'S3',
      endpoint: (dbCfg.endpoint || '').trim().replace(/\/+$/, ''),
      region: (dbCfg.region || 'us-east-1').trim() || 'us-east-1',
      bucket: (dbCfg.bucket || '').trim(),
      accessKeyId: (dbCfg.access_key_id || '').trim(),
      secretAccessKey: (dbCfg.secret_access_key || '').trim(),
      publicUrl: (dbCfg.public_url || '').trim().replace(/\/+$/, ''),
      forcePathStyle: dbCfg.force_path_style !== false,
      listVersion: dbCfg.list_version === 1 ? 1 : 2,
      uploadCutoff,
      uploadCutoffBytes: parseByteSize(uploadCutoff, DEFAULT_S3_UPLOAD_CUTOFF_BYTES),
      chunkSize,
      chunkSizeBytes: parseByteSize(chunkSize, DEFAULT_S3_CHUNK_SIZE_BYTES),
      uploadPrefix: sanitizeS3Prefix(dbCfg.upload_prefix) ?? '',
      source: 'd1',
    };
  }

  const envEndpoint = (env.S3_ENDPOINT || '').trim().replace(/\/+$/, '');
  const envAccess = (env.S3_ACCESS_KEY_ID || '').trim();
  const envSecret = (env.S3_SECRET_ACCESS_KEY || '').trim();
  const hasEnv = Boolean(envEndpoint && envAccess && envSecret);

  const uploadCutoff = (env.S3_UPLOAD_CUTOFF || DEFAULT_S3_UPLOAD_CUTOFF).trim();
  const chunkSize = (env.S3_CHUNK_SIZE || DEFAULT_S3_CHUNK_SIZE).trim();
  const forcePathRaw = (env.S3_FORCE_PATH_STYLE || 'true').trim().toLowerCase();
  const forcePathStyle = forcePathRaw !== 'false' && forcePathRaw !== '0' && forcePathRaw !== 'no';
  const listVersion: 1 | 2 = (env.S3_LIST_VERSION || '2').trim() === '1' ? 1 : 2;

  return {
    provider: (env.S3_PROVIDER || 'Ceph').trim() || 'S3',
    endpoint: envEndpoint,
    region: (env.S3_REGION || 'us-east-1').trim() || 'us-east-1',
    bucket: (env.S3_BUCKET || '').trim(),
    accessKeyId: envAccess,
    secretAccessKey: envSecret,
    publicUrl: (env.S3_PUBLIC_URL || '').trim().replace(/\/+$/, ''),
    forcePathStyle,
    listVersion,
    uploadCutoff,
    uploadCutoffBytes: parseByteSize(uploadCutoff, DEFAULT_S3_UPLOAD_CUTOFF_BYTES),
    chunkSize,
    chunkSizeBytes: parseByteSize(chunkSize, DEFAULT_S3_CHUNK_SIZE_BYTES),
    uploadPrefix: sanitizeS3Prefix(env.S3_UPLOAD_PREFIX) ?? '',
    source: hasEnv ? 'env' : 'none',
  };
}

export async function saveS3Config(db: D1Database, config: StoredS3Config): Promise<void> {
  const nowIso = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         value = excluded.value,
         updated_at = excluded.updated_at`
    )
    .bind(S3_SETTINGS_KEYS.CONFIG, JSON.stringify(config), nowIso)
    .run();
}

export async function deleteS3Config(db: D1Database): Promise<void> {
  await db.prepare('DELETE FROM settings WHERE key = ?').bind(S3_SETTINGS_KEYS.CONFIG).run();
}

export function createAwsS3Client(
  config: Pick<ResolvedS3Config, 'accessKeyId' | 'secretAccessKey' | 'region'>
): AwsClient {
  return new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    service: 's3',
    region: config.region || 'us-east-1',
  });
}

// ---------- Lightweight XML Parsing Helpers (Workers-Safe) ----------

export function unescapeXmlEntities(raw: string): string {
  return raw
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function extractXmlTag(xml: string, tagName: string): string | null {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = xml.match(re);
  if (!m) return null;
  return unescapeXmlEntities(m[1]);
}

function extractXmlBlocks(xml: string, tagName: string): string[] {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'gi');
  const out: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml)) !== null) {
    out.push(match[1]);
  }
  return out;
}

export function parseListBucketsXml(xml: string): S3BucketItem[] {
  const blocks = extractXmlBlocks(xml, 'Bucket');
  const buckets: S3BucketItem[] = [];
  for (const block of blocks) {
    const name = extractXmlTag(block, 'Name')?.trim() || '';
    if (!name || !isValidS3BucketName(name)) continue;
    const creationDate = extractXmlTag(block, 'CreationDate')?.trim() || null;
    buckets.push({ name, creationDate });
  }
  return buckets;
}

export function parseListObjectsXml(xml: string): {
  prefixes: string[];
  objects: { key: string; sizeBytes: number; lastModified: string | null; etag: string | null }[];
  isTruncated: boolean;
  nextContinuationToken: string | null;
  nextMarker: string | null;
} {
  const prefixBlocks = extractXmlBlocks(xml, 'CommonPrefixes');
  const prefixes: string[] = [];
  for (const block of prefixBlocks) {
    const p = extractXmlTag(block, 'Prefix');
    if (p) prefixes.push(p);
  }

  const contentBlocks = extractXmlBlocks(xml, 'Contents');
  const objects: {
    key: string;
    sizeBytes: number;
    lastModified: string | null;
    etag: string | null;
  }[] = [];
  for (const block of contentBlocks) {
    const key = extractXmlTag(block, 'Key');
    if (!key) continue;
    const sizeRaw = extractXmlTag(block, 'Size');
    const sizeBytes = sizeRaw ? Number.parseInt(sizeRaw.trim(), 10) : 0;
    const lastModified = extractXmlTag(block, 'LastModified')?.trim() || null;
    const etag = extractXmlTag(block, 'ETag')?.trim().replace(/^"|"$/g, '') || null;
    objects.push({
      key,
      sizeBytes: Number.isFinite(sizeBytes) && sizeBytes > 0 ? sizeBytes : 0,
      lastModified,
      etag,
    });
  }

  const isTruncated = (extractXmlTag(xml, 'IsTruncated') || '').trim().toLowerCase() === 'true';
  const nextContinuationToken = extractXmlTag(xml, 'NextContinuationToken')?.trim() || null;
  const nextMarker = extractXmlTag(xml, 'NextMarker')?.trim() || null;

  return { prefixes, objects, isTruncated, nextContinuationToken, nextMarker };
}

export async function listS3Buckets(
  config: ResolvedS3Config,
  timeoutMs = 10_000
): Promise<
  | { ok: true; buckets: S3BucketItem[] }
  | { ok: false; status: 401 | 403 | 502 | 503 | 504; error: string }
> {
  if (!isS3ConfigReady(config)) {
    return {
      ok: false,
      status: 503,
      error: 'S3 Bucket belum dikonfigurasi. Atur kredensial S3 di Pengaturan Global CMS (D1).',
    };
  }

  const client = createAwsS3Client(config);
  const url = `${config.endpoint.replace(/\/+$/, '')}/`;

  try {
    const res = await client.fetch(url, {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        status: res.status as 401 | 403,
        error:
          'Autentikasi S3 gagal (401/403). Periksa kembali Access Key ID dan Secret Access Key.',
      };
    }

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      const msg =
        extractXmlTag(errBody, 'Message') || `S3 mengembalikan status HTTP ${res.status}.`;
      return { ok: false, status: 502, error: msg };
    }

    const xml = await res.text();
    const buckets = parseListBucketsXml(xml);
    return { ok: true, buckets };
  } catch (err) {
    if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      return { ok: false, status: 504, error: 'Koneksi ke endpoint S3 timeout.' };
    }
    return {
      ok: false,
      status: 502,
      error: 'Tidak dapat terhubung ke endpoint S3. Periksa kembali URL endpoint.',
    };
  }
}

export async function listS3Videos(
  config: ResolvedS3Config,
  options: {
    bucket: string;
    prefix?: string;
    search?: string;
    continuationToken?: string;
    maxKeys?: number;
    reqOrigin: string;
  }
): Promise<
  | {
      ok: true;
      bucket: string;
      prefix: string;
      folders: S3FolderItem[];
      videos: S3VideoItem[];
      nextContinuationToken: string | null;
      isTruncated: boolean;
    }
  | { ok: false; status: 400 | 401 | 403 | 404 | 502 | 503 | 504; error: string }
> {
  if (!isS3ConfigReady(config)) {
    return {
      ok: false,
      status: 503,
      error: 'S3 Bucket belum dikonfigurasi.',
    };
  }
  if (!isValidS3BucketName(options.bucket)) {
    return { ok: false, status: 400, error: 'Nama bucket S3 tidak valid.' };
  }
  const cleanPrefix = sanitizeS3Prefix(options.prefix);
  if (cleanPrefix === null) {
    return { ok: false, status: 400, error: 'Prefix folder S3 tidak valid.' };
  }

  const client = createAwsS3Client(config);
  const bucketBaseUrl = buildS3ObjectUrl(config, options.bucket);
  const searchLower = (options.search || '').trim().toLowerCase();

  const fetchOnePage = async (params: { delimiter?: string; maxKeys: number; token?: string }) => {
    const url = new URL(bucketBaseUrl);
    if (config.listVersion === 2) {
      url.searchParams.set('list-type', '2');
      if (params.token) url.searchParams.set('continuation-token', params.token);
    } else if (params.token) {
      url.searchParams.set('marker', params.token);
    }
    if (cleanPrefix) url.searchParams.set('prefix', cleanPrefix);
    if (params.delimiter) url.searchParams.set('delimiter', params.delimiter);
    url.searchParams.set('max-keys', String(params.maxKeys));

    const res = await client.fetch(url.toString(), {
      method: 'GET',
      signal: AbortSignal.timeout(12_000),
    });

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false as const,
        status: res.status as 401 | 403,
        error: 'Akses ke bucket S3 ditolak (401/403). Periksa kredensial dan izin bucket.',
      };
    }
    if (res.status === 404) {
      return {
        ok: false as const,
        status: 404 as const,
        error: `Bucket "${options.bucket}" tidak ditemukan pada endpoint S3.`,
      };
    }
    if (!res.ok) {
      const errXml = await res.text().catch(() => '');
      const msg =
        extractXmlTag(errXml, 'Message') || `Gagal membaca bucket S3 (HTTP ${res.status}).`;
      return { ok: false as const, status: 502 as const, error: msg };
    }

    const xml = await res.text();
    return { ok: true as const, data: parseListObjectsXml(xml) };
  };

  try {
    if (searchLower) {
      // Recursive search within current prefix (up to 5 pages of 1000 keys, max 100 video matches)
      const videos: S3VideoItem[] = [];
      let token = options.continuationToken || undefined;
      let lastTruncated = false;
      let nextToken: string | null = null;

      for (let pageIdx = 0; pageIdx < 5; pageIdx++) {
        const page = await fetchOnePage({ maxKeys: 1000, token });
        if (!page.ok) return page;

        for (const obj of page.data.objects) {
          if (obj.sizeBytes <= 0) continue;
          const ext = extractS3VideoExtension(obj.key);
          if (!ext) continue;
          const relKey =
            cleanPrefix && obj.key.startsWith(cleanPrefix)
              ? obj.key.slice(cleanPrefix.length)
              : obj.key;
          if (!relKey.toLowerCase().includes(searchLower)) continue;
          const fileName = obj.key.split('/').pop() || obj.key;
          videos.push({
            bucket: options.bucket,
            key: obj.key,
            name: fileName,
            extension: ext,
            mimeType: ext === 'mkv' ? 'video/x-matroska' : 'video/mp4',
            sizeBytes: obj.sizeBytes,
            lastModified: obj.lastModified,
            etag: obj.etag,
            streamUrl: buildS3VideoStreamUrl(config, options.reqOrigin, options.bucket, obj.key),
          });
          if (videos.length >= 100) break;
        }

        lastTruncated = page.data.isTruncated;
        nextToken =
          config.listVersion === 2
            ? page.data.nextContinuationToken
            : page.data.nextMarker ||
              (page.data.isTruncated
                ? page.data.objects[page.data.objects.length - 1]?.key || null
                : null);

        if (!lastTruncated || !nextToken || videos.length >= 100) break;
        token = nextToken;
      }

      videos.sort((a, b) => (b.lastModified || '').localeCompare(a.lastModified || ''));
      return {
        ok: true,
        bucket: options.bucket,
        prefix: cleanPrefix,
        folders: [],
        videos,
        nextContinuationToken: lastTruncated ? nextToken : null,
        isTruncated: Boolean(lastTruncated && nextToken),
      };
    }

    const page = await fetchOnePage({
      delimiter: '/',
      maxKeys: Math.min(200, Math.max(10, options.maxKeys ?? 100)),
      token: options.continuationToken || undefined,
    });
    if (!page.ok) return page;

    const folders: S3FolderItem[] = [];
    for (const rawPrefix of page.data.prefixes) {
      if (!rawPrefix || rawPrefix === cleanPrefix) continue;
      const trimmedPrefix = rawPrefix.endsWith('/') ? rawPrefix : `${rawPrefix}/`;
      const rel =
        cleanPrefix && trimmedPrefix.startsWith(cleanPrefix)
          ? trimmedPrefix.slice(cleanPrefix.length)
          : trimmedPrefix;
      const folderName = rel.replace(/\/+$/, '');
      if (!folderName) continue;
      folders.push({ prefix: trimmedPrefix, name: folderName });
    }
    folders.sort((a, b) => a.name.localeCompare(b.name));

    const videos: S3VideoItem[] = [];
    for (const obj of page.data.objects) {
      if (obj.sizeBytes <= 0 || obj.key === cleanPrefix) continue;
      const ext = extractS3VideoExtension(obj.key);
      if (!ext) continue;
      const fileName = obj.key.split('/').pop() || obj.key;
      videos.push({
        bucket: options.bucket,
        key: obj.key,
        name: fileName,
        extension: ext,
        mimeType: ext === 'mkv' ? 'video/x-matroska' : 'video/mp4',
        sizeBytes: obj.sizeBytes,
        lastModified: obj.lastModified,
        etag: obj.etag,
        streamUrl: buildS3VideoStreamUrl(config, options.reqOrigin, options.bucket, obj.key),
      });
    }
    videos.sort((a, b) => (b.lastModified || '').localeCompare(a.lastModified || ''));

    const nextToken =
      config.listVersion === 2
        ? page.data.nextContinuationToken
        : page.data.nextMarker ||
          (page.data.isTruncated
            ? page.data.objects[page.data.objects.length - 1]?.key || null
            : null);

    return {
      ok: true,
      bucket: options.bucket,
      prefix: cleanPrefix,
      folders,
      videos,
      nextContinuationToken: page.data.isTruncated ? nextToken : null,
      isTruncated: Boolean(page.data.isTruncated && nextToken),
    };
  } catch (err) {
    if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      return { ok: false, status: 504, error: 'Koneksi ke bucket S3 timeout.' };
    }
    return { ok: false, status: 502, error: 'Gagal memuat daftar file dari bucket S3.' };
  }
}

export async function fetchS3VideoStream(
  config: ResolvedS3Config,
  bucket: string,
  key: string,
  init: { method: 'GET' | 'HEAD'; range?: string }
): Promise<Response> {
  const client = createAwsS3Client(config);
  const objectUrl = buildS3ObjectUrl(config, bucket, key);
  const headers: Record<string, string> = {};
  if (init.range) {
    headers.Range = init.range;
  }
  return client.fetch(objectUrl, {
    method: init.method,
    headers,
    redirect: 'follow',
  });
}

export async function fetchS3ImageObject(
  config: ResolvedS3Config,
  bucket: string,
  key: string,
  method: 'GET' | 'HEAD' = 'GET'
): Promise<Response> {
  const client = createAwsS3Client(config);
  const objectUrl = buildS3ObjectUrl(config, bucket, key);
  return client.fetch(objectUrl, {
    method,
    redirect: 'follow',
  });
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export async function uploadImageToS3(
  env: Env,
  file: File,
  options?: { reqOrigin?: string; kind?: 'poster' | 'backdrop' }
): Promise<{ ok: true; url: string; key: string } | { ok: false; status: number; error: string }> {
  const config = await getResolvedS3Config(env);
  if (!isS3ConfigReady(config)) {
    return {
      ok: false,
      status: 501,
      error: 'S3 Object Storage belum dikonfigurasi. Gunakan URL TMDB CDN atau URL eksternal.',
    };
  }

  let bucket = config.bucket;
  if (!bucket) {
    const listed = await listS3Buckets(config, 8000);
    if (listed.ok && listed.buckets.length > 0) {
      bucket = listed.buckets[0].name;
    }
  }
  if (!bucket || !isValidS3BucketName(bucket)) {
    return {
      ok: false,
      status: 501,
      error: 'Bucket S3 belum ditentukan. Pilih bucket default di Pengaturan Global CMS.',
    };
  }

  const normalizedMime = (file.type || '').trim().toLowerCase();
  let ext = ALLOWED_IMAGE_TYPES.get(normalizedMime);
  let contentType = normalizedMime === 'image/jpg' ? 'image/jpeg' : normalizedMime;
  if (!ext && file.name) {
    const fallbackExt = extractS3ImageExtension(file.name);
    if (fallbackExt) {
      ext = fallbackExt === 'jpeg' ? 'jpg' : fallbackExt;
      contentType = getS3ImageMimeType(fallbackExt);
    }
  }
  if (!ext || !contentType) {
    return {
      ok: false,
      status: 400,
      error: 'Format gambar tidak didukung. Gunakan JPG, PNG, WebP, atau AVIF.',
    };
  }

  if (file.size <= 0 || file.size > MAX_IMAGE_UPLOAD_BYTES) {
    return {
      ok: false,
      status: 400,
      error: 'Ukuran file harus antara 1 byte hingga 10 MB.',
    };
  }

  const now = new Date();
  const ym = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const randomId = crypto.randomUUID().slice(0, 12);
  const folder = options?.kind === 'backdrop' ? 'backdrops' : 'thumbnails';
  const key = `${folder}/${ym}/${randomId}.${ext}`;
  const uploadUrl = buildS3ObjectUrl(config, bucket, key);

  const client = createAwsS3Client(config);
  const body = await file.arrayBuffer();
  const payloadHash = await sha256Hex(body);
  const response = await client.fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': contentType,
      'x-amz-content-sha256': payloadHash,
    },
    body,
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    const xmlMsg = extractXmlTag(errText, 'Message');
    return {
      ok: false,
      status: 502,
      error: `Upload ke S3 bucket gagal (${response.status}): ${xmlMsg || errText.slice(0, 160)}`,
    };
  }

  const resolvedUrl = buildS3ImageProxyUrl(config, options?.reqOrigin || '', bucket, key);
  return { ok: true, url: resolvedUrl, key };
}
