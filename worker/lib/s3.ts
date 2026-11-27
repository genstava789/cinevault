import { AwsClient } from 'aws4fetch';
import type { Env } from '../types';

const ALLOWED_IMAGE_TYPES = new Map<string, string>([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['image/avif', 'avif'],
]);

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

export function isS3Configured(env: Env): boolean {
  return Boolean(
    env.S3_ENDPOINT?.trim() &&
    env.S3_BUCKET?.trim() &&
    env.S3_ACCESS_KEY_ID?.trim() &&
    env.S3_SECRET_ACCESS_KEY?.trim()
  );
}

export async function uploadImageToS3(
  env: Env,
  file: File
): Promise<{ ok: true; url: string; key: string } | { ok: false; status: number; error: string }> {
  if (!isS3Configured(env)) {
    return {
      ok: false,
      status: 501,
      error: 'S3 Object Storage belum dikonfigurasi. Gunakan URL TMDB CDN atau URL eksternal.',
    };
  }

  const ext = ALLOWED_IMAGE_TYPES.get(file.type);
  if (!ext) {
    return {
      ok: false,
      status: 400,
      error: 'Format gambar tidak didukung. Gunakan JPG, PNG, WebP, atau AVIF.',
    };
  }

  if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      status: 400,
      error: 'Ukuran file harus antara 1 byte hingga 5 MB.',
    };
  }

  const endpoint = env.S3_ENDPOINT!.trim().replace(/\/+$/, '');
  const bucket = env.S3_BUCKET!.trim();
  const region = env.S3_REGION?.trim() || 'us-east-1';

  const now = new Date();
  const ym = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const randomId = crypto.randomUUID().slice(0, 12);
  const key = `thumbnails/${ym}/${randomId}.${ext}`;
  const uploadUrl = `${endpoint}/${bucket}/${key}`;

  const client = new AwsClient({
    accessKeyId: env.S3_ACCESS_KEY_ID!.trim(),
    secretAccessKey: env.S3_SECRET_ACCESS_KEY!.trim(),
    service: 's3',
    region,
  });

  const body = await file.arrayBuffer();
  const response = await client.fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': file.type,
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
    body,
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    return {
      ok: false,
      status: 502,
      error: `Upload ke S3 bucket gagal (${response.status}): ${errText.slice(0, 160)}`,
    };
  }

  const publicBase = env.S3_PUBLIC_URL?.trim().replace(/\/+$/, '');
  const publicUrl = publicBase ? `${publicBase}/${key}` : uploadUrl;

  return { ok: true, url: publicUrl, key };
}
