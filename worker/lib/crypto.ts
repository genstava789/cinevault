const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function hashPasswordPBKDF2(password: string, saltHex?: string): Promise<string> {
  const salt = saltHex ? hexToBytes(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: 100_000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return `pbkdf2$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(derivedBits))}`;
}

export async function verifyPassword(
  input: string,
  configuredSecret: string
): Promise<boolean> {
  if (!input || !configuredSecret) return false;

  if (configuredSecret.startsWith('pbkdf2$')) {
    const parts = configuredSecret.split('$');
    if (parts.length !== 3) return false;
    const [, saltHex, hashHex] = parts;
    const computed = await hashPasswordPBKDF2(input, saltHex);
    const computedHash = computed.split('$')[2] ?? '';
    return timingSafeEqual(textEncoder.encode(computedHash), textEncoder.encode(hashHex));
  }

  // Hash both values with SHA-256 so timingSafeEqual compares fixed 32-byte digests
  const [inputDigest, expectedDigest] = await Promise.all([
    crypto.subtle.digest('SHA-256', textEncoder.encode(input)),
    crypto.subtle.digest('SHA-256', textEncoder.encode(configuredSecret)),
  ]);
  return timingSafeEqual(new Uint8Array(inputDigest), new Uint8Array(expectedDigest));
}

export const verifyAdminPassword = verifyPassword;

export type JwtRole = 'admin' | 'user';

export interface JwtPayload {
  sub: string;
  role: JwtRole;
  username?: string;
  email?: string | null;
  iat: number;
  exp: number;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export async function signJwt(
  subject: string,
  secret: string,
  ttlSeconds = 60 * 60 * 24 * 7,
  claims?: { role?: JwtRole; username?: string; email?: string | null }
): Promise<{ token: string; exp: number }> {
  const now = Math.floor(Date.now() / 1000);
  const exp = now + ttlSeconds;
  const role: JwtRole = claims?.role === 'user' ? 'user' : 'admin';
  const payloadData: JwtPayload = {
    sub: subject,
    role,
    ...(claims?.username ? { username: claims.username } : {}),
    ...(claims?.email !== undefined ? { email: claims.email } : {}),
    iat: now,
    exp,
  };
  const header = toBase64Url(textEncoder.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const payload = toBase64Url(textEncoder.encode(JSON.stringify(payloadData)));
  const signingInput = `${header}.${payload}`;
  const key = await importHmacKey(secret);
  const signature = await crypto.subtle.sign('HMAC', key, textEncoder.encode(signingInput));
  return {
    token: `${signingInput}.${toBase64Url(new Uint8Array(signature))}`,
    exp,
  };
}

export async function verifyJwt(token: string, secret: string): Promise<JwtPayload | null> {
  if (!token || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [headerB64, payloadB64, sigB64] = parts;
  const signingInput = `${headerB64}.${payloadB64}`;
  try {
    const key = await importHmacKey(secret);
    const sigBytes = fromBase64Url(sigB64);
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes,
      textEncoder.encode(signingInput)
    );
    if (!valid) return null;

    const payload = JSON.parse(textDecoder.decode(fromBase64Url(payloadB64))) as JwtPayload;
    const now = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp < now || (payload.role !== 'admin' && payload.role !== 'user')) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (name) {
      result[name] = decodeURIComponent(val);
    }
  }
  return result;
}

export const SESSION_COOKIE_NAME = 'cv_session';
export const LEGACY_ADMIN_COOKIE_NAME = 'cv_admin_session';

export function buildSessionCookie(
  token: string,
  isHttps: boolean,
  maxAgeSeconds: number,
  cookieName = SESSION_COOKIE_NAME
): string {
  const parts = [
    `${cookieName}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttps) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function buildClearSessionCookie(
  isHttps: boolean,
  cookieName = SESSION_COOKIE_NAME
): string {
  const parts = [`${cookieName}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (isHttps) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}
