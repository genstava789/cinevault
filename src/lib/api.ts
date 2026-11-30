import { FALLBACK_SAMPLE_POSTS } from '@/lib/fallbackData';
import type {
  AppConfigResponse,
  AuthSession,
  AuthUser,
  CapabilitiesResponse,
  EpisodeRecord,
  MediaCardItem,
  MediaType,
  PostRecord,
  PostStatus,
  ReleaseType,
  SeriesStatus,
  VideoResolution,
} from '@/types/media';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
const TOKEN_STORAGE_KEY = 'cv_auth_bearer_token';

function buildUrl(path: string): string {
  return `${API_BASE}${path}`;
}

function getAuthHeaders(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  const token = window.sessionStorage.getItem(TOKEN_STORAGE_KEY);
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function parseVideoServers(raw: unknown): string[] {
  if (!raw) return [];
  let list: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    try {
      list = JSON.parse(trimmed);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];
  return list
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((s) => s.trim())
    .slice(0, 4);
}

export function postRecordToCard(post: PostRecord): MediaCardItem {
  return {
    id: `cms-${post.id}`,
    tmdbId: post.tmdb_id,
    mediaType: post.media_type,
    title: post.title,
    posterUrl: post.thumbnail_url,
    backdropUrl: post.backdrop_url,
    rating: post.vote_average,
    releaseYear: post.release_year,
    originalLanguage: post.original_language ?? null,
    releaseType: post.release_type || 'WEB-DL',
    resolution: post.resolution || post.quality_label || '1080p',
    qualityLabel: post.quality_label || '1080p',
    publishedAt: post.published_at,
    slug: post.slug,
    hasCmsPost: true,
    isFeatured: Boolean(post.is_featured),
    isTrending: Boolean(post.is_trending),
    videoUrl: post.video_url,
    videoServers: parseVideoServers(post.video_servers),
  };
}

export async function fetchCapabilities(): Promise<CapabilitiesResponse> {
  try {
    const res = await fetch(buildUrl('/api/capabilities'), { credentials: 'include' });
    if (!res.ok) throw new Error('HTTP error');
    return (await res.json()) as CapabilitiesResponse;
  } catch {
    return { s3Enabled: false, dbConfigured: false };
  }
}

export async function fetchPublicConfig(options?: {
  bypassCache?: boolean;
}): Promise<AppConfigResponse> {
  try {
    const res = await fetch(buildUrl('/api/config'), {
      credentials: 'include',
      cache: options?.bypassCache ? 'no-store' : 'default',
    });
    if (!res.ok) throw new Error('HTTP error');
    const data = (await res.json()) as {
      tmdb_api_key?: string;
      video_source_worker_url?: string;
    };
    return {
      tmdb_api_key: (data.tmdb_api_key || '').trim(),
      video_source_worker_url: (data.video_source_worker_url || '').trim().replace(/\/+$/, ''),
    };
  } catch {
    return { tmdb_api_key: '', video_source_worker_url: '' };
  }
}

export async function saveAppSettings(input: {
  tmdb_api_key?: string;
  video_source_worker_url?: string;
}): Promise<{
  tmdb_api_key: string;
  video_source_worker_url: string;
  updated_at: string;
}> {
  const payload: Record<string, string> = {};
  if (input.tmdb_api_key !== undefined) {
    payload.tmdb_api_key = input.tmdb_api_key.trim();
  }
  if (input.video_source_worker_url !== undefined) {
    payload.video_source_worker_url = input.video_source_worker_url.trim().replace(/\/+$/, '');
  }

  const res = await fetch(buildUrl('/api/settings'), {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    tmdb_api_key?: string;
    video_source_worker_url?: string;
    updated_at?: string;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Gagal menyimpan pengaturan ke database D1.');
  }
  return {
    tmdb_api_key: (data.tmdb_api_key || '').trim(),
    video_source_worker_url: (data.video_source_worker_url || '').trim().replace(/\/+$/, ''),
    updated_at: data.updated_at || new Date().toISOString(),
  };
}

export interface PublicPostsResponse {
  items: PostRecord[];
  page: number;
  limit: number;
  total: number;
  hasMore: boolean;
  offlineFallback?: boolean;
}

export async function fetchPublicPosts(params?: {
  page?: number;
  limit?: number;
  mediaType?: MediaType | 'all';
  featured?: boolean;
  trending?: boolean;
  q?: string;
}): Promise<PublicPostsResponse> {
  const url = new URL(
    buildUrl('/api/posts'),
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost'
  );
  if (params?.page) url.searchParams.set('page', String(params.page));
  if (params?.limit) url.searchParams.set('limit', String(params.limit));
  if (params?.mediaType && params.mediaType !== 'all') {
    url.searchParams.set('media_type', params.mediaType);
  }
  if (params?.featured) url.searchParams.set('featured', '1');
  if (params?.trending) url.searchParams.set('trending', '1');
  if (params?.q?.trim()) url.searchParams.set('q', params.q.trim());

  try {
    const res = await fetch(url.pathname + url.search, { credentials: 'include' });
    if (!res.ok) throw new Error(`HTTP_${res.status}`);
    return (await res.json()) as PublicPostsResponse;
  } catch {
    // Decoupled graceful fallback: filter curated sample posts locally
    let items = [...FALLBACK_SAMPLE_POSTS];
    if (params?.featured) {
      items = items.filter((p) => Boolean(p.is_featured));
    }
    if (params?.trending) {
      items = items.filter((p) => Boolean(p.is_trending));
    }
    if (params?.mediaType && params.mediaType !== 'all') {
      items = items.filter((p) => p.media_type === params.mediaType);
    }
    if (params?.q?.trim()) {
      const q = params.q.trim().toLowerCase();
      items = items.filter((p) => p.title.toLowerCase().includes(q));
    }
    return {
      items,
      page: 1,
      limit: items.length || 20,
      total: items.length,
      hasMore: false,
      offlineFallback: true,
    };
  }
}

export async function fetchPostBySlugOrId(slugOrId: string): Promise<PostRecord | null> {
  try {
    const res = await fetch(buildUrl(`/api/posts/${encodeURIComponent(slugOrId)}`), {
      credentials: 'include',
    });
    if (!res.ok) {
      return (
        FALLBACK_SAMPLE_POSTS.find((p) => p.slug === slugOrId || String(p.id) === slugOrId) ?? null
      );
    }
    const data = (await res.json()) as { post?: PostRecord };
    return data.post ?? null;
  } catch {
    return (
      FALLBACK_SAMPLE_POSTS.find((p) => p.slug === slugOrId || String(p.id) === slugOrId) ?? null
    );
  }
}

export async function fetchPostByTmdb(
  mediaType: MediaType,
  tmdbId: number
): Promise<PostRecord | null> {
  try {
    const res = await fetch(buildUrl(`/api/posts/by-tmdb/${mediaType}/${tmdbId}`), {
      credentials: 'include',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { post?: PostRecord | null };
    return data.post ?? null;
  } catch {
    return (
      FALLBACK_SAMPLE_POSTS.find((p) => p.media_type === mediaType && p.tmdb_id === tmdbId) ?? null
    );
  }
}

// ---------- User & Admin Auth + CMS API ----------

export async function fetchAuthSession(): Promise<AuthSession> {
  try {
    const res = await fetch(buildUrl('/api/auth/me'), {
      credentials: 'include',
      headers: getAuthHeaders(),
    });
    if (!res.ok) return { authenticated: false, user: null };
    const data = (await res.json()) as { authenticated?: boolean; user?: AuthUser | null };
    if (!data.authenticated || !data.user) {
      return { authenticated: false, user: null };
    }
    return { authenticated: true, user: data.user };
  } catch {
    return { authenticated: false, user: null };
  }
}

export async function loginAccount(input: {
  identifier: string;
  password: string;
}): Promise<{ ok: boolean; user?: AuthUser; error?: string }> {
  const res = await fetch(buildUrl('/api/auth/login'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      identifier: input.identifier.trim(),
      password: input.password,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    token?: string;
    user?: AuthUser;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    return { ok: false, error: data.error || 'Gagal masuk ke akun.' };
  }
  if (data.token && typeof window !== 'undefined') {
    window.sessionStorage.setItem(TOKEN_STORAGE_KEY, data.token);
  }
  return { ok: true, user: data.user };
}

export async function registerAccount(input: {
  username: string;
  email: string;
  password: string;
}): Promise<{ ok: boolean; user?: AuthUser; error?: string }> {
  const res = await fetch(buildUrl('/api/auth/register'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: input.username.trim(),
      email: input.email.trim(),
      password: input.password,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    token?: string;
    user?: AuthUser;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    return { ok: false, error: data.error || 'Gagal mendaftar akun baru.' };
  }
  if (data.token && typeof window !== 'undefined') {
    window.sessionStorage.setItem(TOKEN_STORAGE_KEY, data.token);
  }
  return { ok: true, user: data.user };
}

export async function logoutAccount(): Promise<void> {
  if (typeof window !== 'undefined') {
    window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  }
  await fetch(buildUrl('/api/auth/logout'), {
    method: 'POST',
    credentials: 'include',
  }).catch(() => undefined);
}

export async function fetchAdminPosts(params?: {
  page?: number;
  limit?: number;
  status?: PostStatus | 'all';
  q?: string;
}): Promise<{ items: PostRecord[]; total: number }> {
  const url = new URL(
    buildUrl('/api/admin/posts'),
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost'
  );
  if (params?.page) url.searchParams.set('page', String(params.page));
  if (params?.limit) url.searchParams.set('limit', String(params.limit));
  if (params?.status && params.status !== 'all') url.searchParams.set('status', params.status);
  if (params?.q?.trim()) url.searchParams.set('q', params.q.trim());

  const res = await fetch(url.pathname + url.search, {
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Gagal memuat daftar postingan admin.');
  }
  return (await res.json()) as { items: PostRecord[]; total: number };
}

export interface SavePostInput {
  tmdb_id: number;
  media_type: MediaType;
  title: string;
  slug?: string;
  video_url: string;
  video_servers?: string[];
  thumbnail_url: string;
  backdrop_url?: string | null;
  quality_label?: string | null;
  release_type?: ReleaseType;
  resolution: VideoResolution;
  series_status?: SeriesStatus | null;
  release_year?: string | null;
  original_language?: string | null;
  vote_average?: number | null;
  markdown_content?: string | null;
  is_featured?: boolean | number;
  is_trending?: boolean | number;
  status: PostStatus;
  published_at: string;
  episodes?: EpisodeRecord[];
}

export async function fetchAdminPostEpisodes(postId: number): Promise<EpisodeRecord[]> {
  const res = await fetch(buildUrl(`/api/admin/posts/${postId}/episodes`), {
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  if (!res.ok) return [];
  const data = (await res.json().catch(() => ({}))) as { episodes?: EpisodeRecord[] };
  return data.episodes ?? [];
}

export async function createAdminPost(input: SavePostInput): Promise<PostRecord> {
  const res = await fetch(buildUrl('/api/admin/posts'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => ({}))) as { post?: PostRecord; error?: string };
  if (!res.ok || !data.post) {
    throw new Error(data.error || 'Gagal menyimpan postingan baru.');
  }
  return data.post;
}

export async function updateAdminPost(id: number, input: SavePostInput): Promise<PostRecord> {
  const res = await fetch(buildUrl(`/api/admin/posts/${id}`), {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => ({}))) as { post?: PostRecord; error?: string };
  if (!res.ok || !data.post) {
    throw new Error(data.error || 'Gagal memperbarui postingan.');
  }
  return data.post;
}

export async function deleteAdminPost(id: number): Promise<void> {
  const res = await fetch(buildUrl(`/api/admin/posts/${id}`), {
    method: 'DELETE',
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Gagal menghapus postingan.');
  }
}

export async function uploadThumbnailToBucket(file: File): Promise<string> {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(buildUrl('/api/upload'), {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: form,
  });
  const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!res.ok || !data.url) {
    throw new Error(data.error || 'Gagal mengunggah gambar ke bucket.');
  }
  return data.url;
}
