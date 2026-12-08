import { FALLBACK_SAMPLE_POSTS } from '@/lib/fallbackData';
import type {
  AppConfigResponse,
  AuthSession,
  AuthUser,
  BookmarkItem,
  CapabilitiesResponse,
  CommunityRequestItem,
  EpisodeRecord,
  ExistingCmsPostSummary,
  GoogleDriveBrowseResponse,
  GoogleDriveStatus,
  LibraryMediaInput,
  MediaCardItem,
  MediaType,
  OutputUploadDestination,
  PostRecord,
  PostStatus,
  ReleaseType,
  S3BrowseResponse,
  S3StatusResponse,
  SeriesStatus,
  SubsourceAllowedLanguage,
  SubsourceMovieSearchResponse,
  SubsourceStageResponse,
  SubsourceStatusResponse,
  SubsourceSubtitleListResponse,
  VideoResolution,
  VpsBrowseResponse,
  VpsDeleteFilesResponse,
  VpsJobRecord,
  VpsJobsListResponse,
  VpsStatusResponse,
  VpsUploadedSubtitle,
  WatchHistoryInput,
  WatchHistoryItem,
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
      donation_url?: string;
      donation_note?: string;
    };
    return {
      tmdb_api_key: (data.tmdb_api_key || '').trim(),
      video_source_worker_url: (data.video_source_worker_url || '').trim().replace(/\/+$/, ''),
      donation_url: (data.donation_url || '').trim(),
      donation_note: (data.donation_note || '').trim(),
    };
  } catch {
    return {
      tmdb_api_key: '',
      video_source_worker_url: '',
      donation_url: '',
      donation_note: '',
    };
  }
}

export async function saveAppSettings(input: {
  tmdb_api_key?: string;
  video_source_worker_url?: string;
  donation_url?: string;
  donation_note?: string;
}): Promise<{
  tmdb_api_key: string;
  video_source_worker_url: string;
  donation_url: string;
  donation_note: string;
  updated_at: string;
}> {
  const payload: Record<string, string> = {};
  if (input.tmdb_api_key !== undefined) {
    payload.tmdb_api_key = input.tmdb_api_key.trim();
  }
  if (input.video_source_worker_url !== undefined) {
    payload.video_source_worker_url = input.video_source_worker_url.trim().replace(/\/+$/, '');
  }
  if (input.donation_url !== undefined) {
    payload.donation_url = input.donation_url.trim();
  }
  if (input.donation_note !== undefined) {
    payload.donation_note = input.donation_note.trim();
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
    donation_url?: string;
    donation_note?: string;
    updated_at?: string;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Gagal menyimpan pengaturan ke database D1.');
  }
  return {
    tmdb_api_key: (data.tmdb_api_key || '').trim(),
    video_source_worker_url: (data.video_source_worker_url || '').trim().replace(/\/+$/, ''),
    donation_url: (data.donation_url || '').trim(),
    donation_note: (data.donation_note || '').trim(),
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

export interface HomeFeedResponse {
  featured: PostRecord[];
  latestMovies: PostRecord[];
  latestSeries: PostRecord[];
  trending: PostRecord[];
  indonesianMovies: PostRecord[];
  offlineFallback?: boolean;
}

export async function fetchHomeFeed(): Promise<HomeFeedResponse> {
  try {
    const res = await fetch(buildUrl('/api/home'), {
      credentials: 'include',
      signal: AbortSignal.timeout(6500),
    });
    if (!res.ok) throw new Error(`HTTP_${res.status}`);
    const data = (await res.json()) as Partial<HomeFeedResponse>;
    const latestMovies = Array.isArray(data.latestMovies) ? data.latestMovies : [];
    const indonesianMovies = Array.isArray(data.indonesianMovies)
      ? data.indonesianMovies
      : latestMovies.filter((p) => p.original_language?.trim().toLowerCase() === 'id');
    return {
      featured: Array.isArray(data.featured) ? data.featured : [],
      latestMovies,
      latestSeries: Array.isArray(data.latestSeries) ? data.latestSeries : [],
      trending: Array.isArray(data.trending) ? data.trending : [],
      indonesianMovies,
    };
  } catch {
    return {
      featured: FALLBACK_SAMPLE_POSTS.filter((p) => Boolean(p.is_featured)),
      latestMovies: FALLBACK_SAMPLE_POSTS.filter((p) => p.media_type === 'movie'),
      latestSeries: FALLBACK_SAMPLE_POSTS.filter((p) => p.media_type === 'tv'),
      trending: FALLBACK_SAMPLE_POSTS.filter((p) => Boolean(p.is_trending)),
      indonesianMovies: FALLBACK_SAMPLE_POSTS.filter(
        (p) => p.media_type === 'movie' && p.original_language?.trim().toLowerCase() === 'id'
      ),
      offlineFallback: true,
    };
  }
}

export async function fetchPublicPosts(params?: {
  page?: number;
  limit?: number;
  mediaType?: MediaType | 'all';
  featured?: boolean;
  trending?: boolean;
  lang?: string;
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
  if (params?.lang?.trim() && params.lang !== 'all') {
    url.searchParams.set('lang', params.lang.trim().toLowerCase());
  }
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
    if (params?.lang?.trim() && params.lang !== 'all') {
      const targetLang = params.lang.trim().toLowerCase();
      items = items.filter((p) => p.original_language?.trim().toLowerCase() === targetLang);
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

export type AdminPostHighlightFilter = 'all' | 'featured' | 'trending' | 'both';

export type AdminPostSortOption =
  | 'updated_desc'
  | 'published_desc'
  | 'published_asc'
  | 'featured_first'
  | 'rating_desc'
  | 'year_desc'
  | 'title_asc';

export interface AdminLanguageOptionStat {
  code: string;
  count: number;
}

export interface HighlightReplacementSummary {
  featured: string[];
  trending: string[];
}

export interface AdminPostsStats {
  totalAll: number;
  totalMovies: number;
  totalTv: number;
  totalPublished: number;
  totalDraft: number;
  totalFeatured?: number;
  totalTrending?: number;
  totalFeaturedAndTrending?: number;
  totalMissingLanguage?: number;
}

export interface AdminPostsResponse {
  items: PostRecord[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  languages?: AdminLanguageOptionStat[];
  limits?: {
    featured: number;
    trending: number;
  };
  stats?: AdminPostsStats;
}

export async function fetchAdminPosts(params?: {
  page?: number;
  limit?: number;
  mediaType?: MediaType | 'all';
  status?: PostStatus | 'all';
  highlight?: AdminPostHighlightFilter;
  lang?: string;
  sort?: AdminPostSortOption;
  q?: string;
}): Promise<AdminPostsResponse> {
  const url = new URL(
    buildUrl('/api/admin/posts'),
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost'
  );
  if (params?.page) url.searchParams.set('page', String(params.page));
  if (params?.limit) url.searchParams.set('limit', String(params.limit));
  if (params?.mediaType && params.mediaType !== 'all') {
    url.searchParams.set('media_type', params.mediaType);
  }
  if (params?.status && params.status !== 'all') url.searchParams.set('status', params.status);
  if (params?.highlight && params.highlight !== 'all') {
    url.searchParams.set('highlight', params.highlight);
  }
  if (params?.lang && params.lang !== 'all') {
    url.searchParams.set('lang', params.lang);
  }
  if (params?.sort && params.sort !== 'updated_desc') {
    url.searchParams.set('sort', params.sort);
  }
  if (params?.q?.trim()) url.searchParams.set('q', params.q.trim());

  const res = await fetch(url.pathname + url.search, {
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Gagal memuat daftar postingan admin.');
  }
  const data = (await res.json()) as Partial<AdminPostsResponse>;
  const items = Array.isArray(data.items) ? data.items : [];
  const page = typeof data.page === 'number' && data.page > 0 ? data.page : (params?.page ?? 1);
  const limit =
    typeof data.limit === 'number' && data.limit > 0 ? data.limit : (params?.limit ?? 12);
  const total = typeof data.total === 'number' ? data.total : items.length;
  const totalPages =
    typeof data.totalPages === 'number' && data.totalPages > 0
      ? data.totalPages
      : Math.max(1, Math.ceil(total / limit));

  return {
    items,
    page,
    limit,
    total,
    totalPages,
    languages: Array.isArray(data.languages) ? data.languages : undefined,
    limits: data.limits,
    stats: data.stats,
  };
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
  resolution?: VideoResolution;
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

export async function createAdminPost(
  input: SavePostInput
): Promise<{ post: PostRecord; replaced?: HighlightReplacementSummary }> {
  const res = await fetch(buildUrl('/api/admin/posts'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => ({}))) as {
    post?: PostRecord;
    replaced?: HighlightReplacementSummary;
    error?: string;
  };
  if (!res.ok || !data.post) {
    throw new Error(data.error || 'Gagal menyimpan postingan baru.');
  }
  return { post: data.post, replaced: data.replaced };
}

export async function updateAdminPost(
  id: number,
  input: SavePostInput
): Promise<{ post: PostRecord; unchanged: boolean; replaced?: HighlightReplacementSummary }> {
  const res = await fetch(buildUrl(`/api/admin/posts/${id}`), {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => ({}))) as {
    post?: PostRecord;
    unchanged?: boolean;
    replaced?: HighlightReplacementSummary;
    error?: string;
  };
  if (!res.ok || !data.post) {
    throw new Error(data.error || 'Gagal memperbarui postingan.');
  }
  return { post: data.post, unchanged: Boolean(data.unchanged), replaced: data.replaced };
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

export async function uploadThumbnailToBucket(
  file: File,
  kind: 'poster' | 'backdrop' = 'poster'
): Promise<string> {
  const form = new FormData();
  form.append('file', file);
  form.append('kind', kind);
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

// ---------- Bookmarks & Watch History (D1 when logged in, localStorage fallback for guests) ----------

const GUEST_BOOKMARKS_KEY = 'cv_guest_bookmarks';
const GUEST_HISTORY_KEY = 'cv_guest_history';

function readLocalList<T>(key: string): T[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeLocalList<T>(key: string, items: T[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchBookmarks(authenticated: boolean): Promise<BookmarkItem[]> {
  if (!authenticated) {
    return readLocalList<BookmarkItem>(GUEST_BOOKMARKS_KEY);
  }
  const res = await fetch(buildUrl('/api/user/bookmarks'), {
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  if (!res.ok) {
    return [];
  }
  const data = (await res.json().catch(() => ({}))) as { items?: BookmarkItem[] };
  return data.items ?? [];
}

export async function saveBookmark(
  authenticated: boolean,
  input: LibraryMediaInput
): Promise<BookmarkItem> {
  const nowIso = new Date().toISOString();
  if (!authenticated) {
    const current = readLocalList<BookmarkItem>(GUEST_BOOKMARKS_KEY);
    const nextItem: BookmarkItem = {
      tmdb_id: input.tmdb_id,
      media_type: input.media_type,
      post_slug: input.post_slug ?? null,
      title: input.title,
      poster_url: input.poster_url,
      backdrop_url: input.backdrop_url ?? null,
      release_year: input.release_year ?? null,
      vote_average: input.vote_average ?? null,
      release_type: input.release_type ?? null,
      resolution: input.resolution ?? null,
      created_at: nowIso,
    };
    const filtered = current.filter(
      (item) => !(item.media_type === input.media_type && item.tmdb_id === input.tmdb_id)
    );
    writeLocalList(GUEST_BOOKMARKS_KEY, [nextItem, ...filtered].slice(0, 200));
    return nextItem;
  }

  const res = await fetch(buildUrl('/api/user/bookmarks'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => ({}))) as { item?: BookmarkItem; error?: string };
  if (!res.ok || !data.item) {
    throw new Error(data.error || 'Gagal menyimpan bookmark.');
  }
  return data.item;
}

export async function removeBookmark(
  authenticated: boolean,
  mediaType: MediaType,
  tmdbId: number
): Promise<void> {
  if (!authenticated) {
    const current = readLocalList<BookmarkItem>(GUEST_BOOKMARKS_KEY);
    writeLocalList(
      GUEST_BOOKMARKS_KEY,
      current.filter((item) => !(item.media_type === mediaType && item.tmdb_id === tmdbId))
    );
    return;
  }

  const res = await fetch(buildUrl(`/api/user/bookmarks/${mediaType}/${tmdbId}`), {
    method: 'DELETE',
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Gagal menghapus bookmark.');
  }
}

export async function fetchWatchHistory(authenticated: boolean): Promise<WatchHistoryItem[]> {
  if (!authenticated) {
    return readLocalList<WatchHistoryItem>(GUEST_HISTORY_KEY);
  }
  const res = await fetch(buildUrl('/api/user/history'), {
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  if (!res.ok) {
    return [];
  }
  const data = (await res.json().catch(() => ({}))) as { items?: WatchHistoryItem[] };
  return data.items ?? [];
}

export async function saveWatchHistory(
  authenticated: boolean,
  input: WatchHistoryInput,
  options?: { keepalive?: boolean }
): Promise<WatchHistoryItem | null> {
  const nowIso = new Date().toISOString();
  const safePos = Math.max(0, Math.floor(input.position_seconds || 0));
  const safeDuration =
    input.duration_seconds && input.duration_seconds > 0
      ? Math.floor(input.duration_seconds)
      : null;

  if (!authenticated) {
    const current = readLocalList<WatchHistoryItem>(GUEST_HISTORY_KEY);
    const prev = current.find(
      (item) => item.media_type === input.media_type && item.tmdb_id === input.tmdb_id
    );
    const nextItem: WatchHistoryItem = {
      tmdb_id: input.tmdb_id,
      media_type: input.media_type,
      post_slug: input.post_slug ?? prev?.post_slug ?? null,
      title: input.title,
      poster_url: input.poster_url || prev?.poster_url || '',
      backdrop_url: input.backdrop_url ?? prev?.backdrop_url ?? null,
      release_year: input.release_year ?? prev?.release_year ?? null,
      vote_average: input.vote_average ?? prev?.vote_average ?? null,
      release_type: input.release_type ?? prev?.release_type ?? null,
      resolution: input.resolution ?? prev?.resolution ?? null,
      season_number: input.media_type === 'tv' ? (input.season_number ?? null) : null,
      episode_number: input.media_type === 'tv' ? (input.episode_number ?? null) : null,
      episode_title: input.media_type === 'tv' ? (input.episode_title ?? null) : null,
      position_seconds: safePos,
      duration_seconds: safeDuration ?? prev?.duration_seconds ?? null,
      watched_at: nowIso,
    };
    const filtered = current.filter(
      (item) => !(item.media_type === input.media_type && item.tmdb_id === input.tmdb_id)
    );
    writeLocalList(GUEST_HISTORY_KEY, [nextItem, ...filtered].slice(0, 100));
    return nextItem;
  }

  const res = await fetch(buildUrl('/api/user/history'), {
    method: 'POST',
    credentials: 'include',
    keepalive: options?.keepalive,
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify({
      ...input,
      position_seconds: safePos,
      duration_seconds: safeDuration,
    }),
  });
  if (!res.ok) return null;
  const data = (await res.json().catch(() => ({}))) as { item?: WatchHistoryItem };
  return data.item ?? null;
}

export async function removeWatchHistory(
  authenticated: boolean,
  mediaType: MediaType,
  tmdbId: number
): Promise<void> {
  if (!authenticated) {
    const current = readLocalList<WatchHistoryItem>(GUEST_HISTORY_KEY);
    writeLocalList(
      GUEST_HISTORY_KEY,
      current.filter((item) => !(item.media_type === mediaType && item.tmdb_id === tmdbId))
    );
    return;
  }

  const res = await fetch(buildUrl(`/api/user/history/${mediaType}/${tmdbId}`), {
    method: 'DELETE',
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Gagal menghapus riwayat tonton.');
  }
}

export async function clearWatchHistory(authenticated: boolean): Promise<void> {
  if (!authenticated) {
    writeLocalList(GUEST_HISTORY_KEY, []);
    return;
  }

  const res = await fetch(buildUrl('/api/user/history'), {
    method: 'DELETE',
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Gagal mengosongkan riwayat tonton.');
  }
}

export interface ContentRequestInput {
  title: string;
  media_type: MediaType;
  tmdb_id?: number | null;
  release_year?: string;
  poster_url?: string | null;
  backdrop_url?: string | null;
  vote_average?: number | null;
  notes?: string;
}

export type SubmitContentRequestResult =
  | {
      ok: true;
      message: string;
      item: CommunityRequestItem;
    }
  | {
      ok: false;
      code?: 'AUTH_REQUIRED' | 'ALREADY_IN_CMS' | 'DUPLICATE_REQUEST';
      error: string;
      existingPost?: ExistingCmsPostSummary;
      existingRequest?: CommunityRequestItem;
    };

export async function fetchCommunityRequests(params?: {
  sort?: 'popular' | 'newest';
  q?: string;
}): Promise<CommunityRequestItem[]> {
  const url = new URL(
    buildUrl('/api/requests'),
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost'
  );
  if (params?.sort) url.searchParams.set('sort', params.sort);
  if (params?.q?.trim()) url.searchParams.set('q', params.q.trim());

  try {
    const res = await fetch(url.pathname + url.search, {
      credentials: 'include',
      headers: getAuthHeaders(),
    });
    if (!res.ok) return [];
    const data = (await res.json().catch(() => ({}))) as { items?: CommunityRequestItem[] };
    return Array.isArray(data.items) ? data.items : [];
  } catch {
    return [];
  }
}

export async function submitContentRequest(
  input: ContentRequestInput
): Promise<SubmitContentRequestResult> {
  const res = await fetch(buildUrl('/api/requests'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify({
      title: input.title.trim(),
      media_type: input.media_type,
      tmdb_id: input.tmdb_id ?? null,
      release_year: input.release_year?.trim() || '',
      poster_url: input.poster_url ?? null,
      backdrop_url: input.backdrop_url ?? null,
      vote_average: input.vote_average ?? null,
      notes: input.notes?.trim() || '',
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    code?: 'AUTH_REQUIRED' | 'ALREADY_IN_CMS' | 'DUPLICATE_REQUEST';
    message?: string;
    error?: string;
    item?: CommunityRequestItem;
    existingPost?: ExistingCmsPostSummary;
    existingRequest?: CommunityRequestItem;
  };
  if (!res.ok || !data.ok || !data.item) {
    return {
      ok: false,
      code: data.code,
      error: data.error || 'Gagal mengirim request ke server.',
      existingPost: data.existingPost,
      existingRequest: data.existingRequest,
    };
  }
  return {
    ok: true,
    message: data.message || 'Request berhasil dipublikasikan ke daftar komunitas!',
    item: data.item,
  };
}

export async function voteContentRequest(
  requestId: number,
  vote: -1 | 0 | 1
): Promise<{
  ok: boolean;
  code?: 'AUTH_REQUIRED';
  error?: string;
  upvotes?: number;
  downvotes?: number;
  score?: number;
  user_vote?: number;
}> {
  const res = await fetch(buildUrl(`/api/requests/${requestId}/vote`), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify({ vote }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    code?: 'AUTH_REQUIRED';
    error?: string;
    upvotes?: number;
    downvotes?: number;
    score?: number;
    user_vote?: number;
  };
  if (!res.ok || !data.ok) {
    return {
      ok: false,
      code: data.code,
      error: data.error || 'Gagal menyimpan suara.',
    };
  }
  return {
    ok: true,
    upvotes: data.upvotes,
    downvotes: data.downvotes,
    score: data.score,
    user_vote: data.user_vote,
  };
}

export async function deleteContentRequest(requestId: number): Promise<boolean> {
  const res = await fetch(buildUrl(`/api/requests/${requestId}`), {
    method: 'DELETE',
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  return res.ok;
}

// ---------- Admin Google Drive Quick Auth & Video Browser API ----------

export async function fetchGoogleDriveStatus(): Promise<GoogleDriveStatus> {
  const fallbackRedirect =
    typeof window !== 'undefined' ? `${window.location.origin}/api/admin/gdrive/callback` : '';
  try {
    const res = await fetch(buildUrl('/api/admin/gdrive/status'), {
      credentials: 'include',
      headers: getAuthHeaders(),
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`HTTP_${res.status}`);
    return (await res.json()) as GoogleDriveStatus;
  } catch {
    return {
      configured: false,
      connected: false,
      credentialsUrl: '',
      projectId: null,
      clientIdMasked: null,
      redirectUri: fallbackRedirect,
      account: null,
      connectedAt: null,
      expiresAt: null,
    };
  }
}

export async function startGoogleDriveAuth(input?: {
  credentials_url?: string;
  credentials_json?: string;
}): Promise<{
  authUrl: string;
  redirectUri: string;
  projectId: string | null;
  clientIdMasked: string | null;
  credentialsUrl: string;
}> {
  const res = await fetch(buildUrl('/api/admin/gdrive/auth-start'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify(input ?? {}),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    authUrl?: string;
    redirectUri?: string;
    projectId?: string | null;
    clientIdMasked?: string | null;
    credentialsUrl?: string;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.authUrl) {
    throw new Error(data.error || 'Gagal memulai Quick Auth Google Drive.');
  }
  return {
    authUrl: data.authUrl,
    redirectUri: data.redirectUri || '',
    projectId: data.projectId ?? null,
    clientIdMasked: data.clientIdMasked ?? null,
    credentialsUrl: data.credentialsUrl || '',
  };
}

export async function logoutGoogleDrive(options?: { clearConfig?: boolean }): Promise<void> {
  const res = await fetch(buildUrl('/api/admin/gdrive/logout'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify({ clear_config: Boolean(options?.clearConfig) }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Gagal memutuskan sesi Google Drive.');
  }
}

export async function browseGoogleDriveFiles(params?: {
  folderId?: string;
  q?: string;
  pageToken?: string;
  source?: 'my-drive' | 'shared';
}): Promise<GoogleDriveBrowseResponse> {
  const url = new URL(
    buildUrl('/api/admin/gdrive/files'),
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost'
  );
  if (params?.folderId) url.searchParams.set('folderId', params.folderId);
  if (params?.q?.trim()) url.searchParams.set('q', params.q.trim());
  if (params?.pageToken) url.searchParams.set('pageToken', params.pageToken);
  if (params?.source) url.searchParams.set('source', params.source);

  const res = await fetch(url.pathname + url.search, {
    credentials: 'include',
    headers: getAuthHeaders(),
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as Partial<GoogleDriveBrowseResponse> & {
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Gagal memuat file video dari Google Drive.');
  }
  return {
    ok: true,
    folderId: data.folderId || params?.folderId || 'root',
    source: data.source === 'shared' ? 'shared' : 'my-drive',
    folders: Array.isArray(data.folders) ? data.folders : [],
    videos: Array.isArray(data.videos) ? data.videos : [],
    nextPageToken: data.nextPageToken ?? null,
  };
}

// ---------- Admin S3-Compatible Bucket Storage API ----------

export async function fetchS3Status(): Promise<S3StatusResponse> {
  try {
    const res = await fetch(buildUrl('/api/admin/s3/status'), {
      credentials: 'include',
      headers: getAuthHeaders(),
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`HTTP_${res.status}`);
    return (await res.json()) as S3StatusResponse;
  } catch {
    return {
      configured: false,
      reachable: false,
      provider: 'Ceph',
      endpoint: '',
      region: 'us-east-1',
      bucket: '',
      publicUrl: '',
      forcePathStyle: true,
      listVersion: 2,
      uploadCutoff: '2Gi',
      chunkSize: '2Gi',
      uploadPrefix: '',
      hasCredentials: false,
      accessKeyIdMasked: null,
      secretAccessKeyMasked: null,
      source: 'none',
      buckets: [],
      error: 'Gagal memeriksa status S3 Bucket.',
    };
  }
}

export async function saveS3Settings(input: {
  rclone_config?: string;
  provider?: string;
  endpoint?: string;
  region?: string;
  bucket?: string;
  access_key_id?: string;
  secret_access_key?: string;
  public_url?: string;
  force_path_style?: boolean;
  list_version?: 1 | 2;
  upload_cutoff?: string;
  chunk_size?: string;
  upload_prefix?: string;
}): Promise<S3StatusResponse> {
  const res = await fetch(buildUrl('/api/admin/s3/config'), {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<S3StatusResponse> & {
    ok?: boolean;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Gagal menyimpan konfigurasi S3 Bucket.');
  }
  return data as S3StatusResponse;
}

export async function clearS3Settings(): Promise<void> {
  const res = await fetch(buildUrl('/api/admin/s3/config'), {
    method: 'DELETE',
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Gagal menghapus konfigurasi S3 Bucket.');
  }
}

export async function browseS3Files(params?: {
  bucket?: string;
  prefix?: string;
  q?: string;
  continuationToken?: string;
}): Promise<S3BrowseResponse> {
  const url = new URL(
    buildUrl('/api/admin/s3/files'),
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost'
  );
  if (params?.bucket?.trim()) url.searchParams.set('bucket', params.bucket.trim());
  if (params?.prefix) url.searchParams.set('prefix', params.prefix);
  if (params?.q?.trim()) url.searchParams.set('q', params.q.trim());
  if (params?.continuationToken)
    url.searchParams.set('continuationToken', params.continuationToken);

  const res = await fetch(url.pathname + url.search, {
    credentials: 'include',
    headers: getAuthHeaders(),
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as Partial<S3BrowseResponse> & {
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Gagal memuat file video dari S3 Bucket.');
  }
  return {
    ok: true,
    bucket: data.bucket || params?.bucket || '',
    prefix: data.prefix || '',
    folders: Array.isArray(data.folders) ? data.folders : [],
    videos: Array.isArray(data.videos) ? data.videos : [],
    nextContinuationToken: data.nextContinuationToken ?? null,
    isTruncated: Boolean(data.isTruncated),
    buckets: Array.isArray(data.buckets) ? data.buckets : undefined,
  };
}

// ---------- Admin VPS Media Backend API (FastAPI via Worker Proxy) ----------

export async function fetchVpsStatus(): Promise<VpsStatusResponse> {
  try {
    const res = await fetch(buildUrl('/api/admin/vps/status'), {
      credentials: 'include',
      headers: getAuthHeaders(),
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`HTTP_${res.status}`);
    return (await res.json()) as VpsStatusResponse;
  } catch {
    return {
      configured: false,
      reachable: false,
      baseUrl: '',
      hasApiKey: false,
      apiKeyMasked: null,
      source: 'none',
      health: null,
      error: 'Gagal memeriksa status VPS.',
    };
  }
}

export async function saveVpsSettings(input: {
  base_url: string;
  api_key?: string;
}): Promise<VpsStatusResponse> {
  const res = await fetch(buildUrl('/api/admin/vps/config'), {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<VpsStatusResponse> & {
    ok?: boolean;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Gagal menyimpan konfigurasi Backend VPS.');
  }
  return data as VpsStatusResponse;
}

export async function clearVpsSettings(): Promise<void> {
  const res = await fetch(buildUrl('/api/admin/vps/config'), {
    method: 'DELETE',
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Gagal menghapus konfigurasi VPS.');
  }
}

export async function browseVpsFiles(params?: {
  dir?: string;
  q?: string;
  includeAll?: boolean;
}): Promise<VpsBrowseResponse> {
  const url = new URL(
    buildUrl('/api/admin/vps/files'),
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost'
  );
  if (params?.dir) url.searchParams.set('dir', params.dir);
  if (params?.q?.trim()) url.searchParams.set('q', params.q.trim());
  if (params?.includeAll) url.searchParams.set('include_all', '1');

  const res = await fetch(url.pathname + url.search, {
    credentials: 'include',
    headers: getAuthHeaders(),
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as Partial<VpsBrowseResponse> & {
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Gagal memuat file lokal dari Backend VPS.');
  }
  return {
    ok: true,
    dir: data.dir || '',
    folders: Array.isArray(data.folders) ? data.folders : [],
    videos: Array.isArray(data.videos) ? data.videos : [],
    otherFiles: Array.isArray(data.otherFiles) ? data.otherFiles : [],
    disk: data.disk,
  };
}

export async function deleteVpsFile(relPath: string): Promise<VpsDeleteFilesResponse> {
  const res = await fetch(buildUrl(`/api/admin/vps/files?path=${encodeURIComponent(relPath)}`), {
    method: 'DELETE',
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<VpsDeleteFilesResponse> & {
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Gagal menghapus file dari VPS.');
  }
  return {
    ok: true,
    deleted: Array.isArray(data.deleted) ? data.deleted : [relPath],
    failed: Array.isArray(data.failed) ? data.failed : [],
    freedBytes: typeof data.freedBytes === 'number' ? data.freedBytes : 0,
    disk: data.disk,
  };
}

export async function deleteVpsFiles(paths: string[]): Promise<VpsDeleteFilesResponse> {
  const res = await fetch(buildUrl('/api/admin/vps/files/delete'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify({ paths }),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<VpsDeleteFilesResponse> & {
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Gagal menghapus file terpilih dari VPS.');
  }
  return {
    ok: true,
    deleted: Array.isArray(data.deleted) ? data.deleted : [],
    failed: Array.isArray(data.failed) ? data.failed : [],
    freedBytes: typeof data.freedBytes === 'number' ? data.freedBytes : 0,
    disk: data.disk,
  };
}

export async function uploadVpsSubtitleFile(file: File): Promise<VpsUploadedSubtitle> {
  const content = await file.text();
  const res = await fetch(buildUrl('/api/admin/vps/subtitles/upload'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify({ fileName: file.name, content }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    subtitle?: VpsUploadedSubtitle;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.subtitle) {
    throw new Error(data.error || 'Gagal mengunggah dan memvalidasi file subtitle.');
  }
  return data.subtitle;
}

export async function startVpsImportUrl(input: {
  url: string;
  fileName?: string;
  targetDir?: 'downloads' | 'library';
}): Promise<VpsJobRecord> {
  const res = await fetch(buildUrl('/api/admin/vps/import/url'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    job?: VpsJobRecord;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.job) {
    throw new Error(data.error || 'Gagal memulai download URL di VPS (aria2c).');
  }
  return data.job;
}

export async function startVpsImportGdrive(input: {
  fileId: string;
  fileName: string;
  extension: 'mp4' | 'mkv';
}): Promise<VpsJobRecord> {
  const res = await fetch(buildUrl('/api/admin/vps/import/gdrive'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    job?: VpsJobRecord;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.job) {
    throw new Error(data.error || 'Gagal menyalin file dari Google Drive ke VPS.');
  }
  return data.job;
}

export async function startVpsImportS3(input: {
  bucket: string;
  key: string;
  fileName: string;
  extension: 'mp4' | 'mkv';
}): Promise<VpsJobRecord> {
  const res = await fetch(buildUrl('/api/admin/vps/import/s3'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    job?: VpsJobRecord;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.job) {
    throw new Error(data.error || 'Gagal menyalin file dari S3 Bucket ke VPS.');
  }
  return data.job;
}

export interface StartVpsEncodeInput {
  source:
    | { type: 'vps'; relPath: string }
    | { type: 'gdrive'; fileId: string; fileName: string; extension: 'mp4' | 'mkv' }
    | { type: 's3'; bucket: string; key: string; fileName: string; extension: 'mp4' | 'mkv' }
    | { type: 'url'; url: string };
  optimizeStream: boolean;
  convertAudioAac: boolean;
  reencodeVideoMode: 'smart' | 'force';
  audioBitrate: '128k' | '192k' | '256k';
  cropBlackBars?: boolean;
  burnSubtitle?: boolean;
  outputContainer: 'mp4' | 'mkv';
  outputDestination?: OutputUploadDestination;
  s3TargetBucket?: string;
  s3TargetPrefix?: string;
  outputName?: string;
  subtitles: {
    subtitleId: string;
    language: string;
    title: string;
    isDefault: boolean;
  }[];
  autoApply?: {
    postId?: number | null;
    targetKind: 'main' | 'backup' | 'episode' | 'episode-backup';
    backupIndex?: number;
    seasonNumber?: number;
    episodeNumber?: number;
    targetLabel?: string;
    postTitle?: string;
    newPostPayload?: Partial<SavePostInput>;
  };
}

export async function startVpsEncodeProcess(input: StartVpsEncodeInput): Promise<VpsJobRecord> {
  const res = await fetch(buildUrl('/api/admin/vps/process/encode'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    job?: VpsJobRecord;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.job) {
    throw new Error(data.error || 'Gagal memulai proses encode / subtitle di VPS.');
  }
  return data.job;
}

export interface StartVpsCropdetectInput {
  source: StartVpsEncodeInput['source'];
  startSeconds?: number;
  durationSeconds?: number;
  label?: string;
}

export async function startVpsCropdetectCheck(
  input: StartVpsCropdetectInput
): Promise<VpsJobRecord> {
  const res = await fetch(buildUrl('/api/admin/vps/process/cropdetect'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    job?: VpsJobRecord;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.job) {
    throw new Error(data.error || 'Gagal memulai pemeriksaan cropdetect di VPS.');
  }
  return data.job;
}

export async function fetchVpsJobStatus(jobId: string): Promise<VpsJobRecord> {
  const res = await fetch(buildUrl(`/api/admin/vps/jobs/${encodeURIComponent(jobId)}`), {
    credentials: 'include',
    headers: getAuthHeaders(),
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    job?: VpsJobRecord;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.job) {
    throw new Error(data.error || 'Gagal membaca progres job dari Backend VPS.');
  }
  return data.job;
}

export async function cancelVpsJob(jobId: string): Promise<VpsJobRecord | null> {
  const res = await fetch(buildUrl(`/api/admin/vps/jobs/${encodeURIComponent(jobId)}/cancel`), {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; job?: VpsJobRecord };
  return data.job ?? null;
}

export async function fetchVpsJobs(limit = 50): Promise<VpsJobsListResponse> {
  const emptySummary = {
    total: 0,
    active: 0,
    running: 0,
    queued: 0,
    completed: 0,
    failed: 0,
    unread: 0,
  };
  try {
    const res = await fetch(buildUrl(`/api/admin/vps/jobs?limit=${limit}`), {
      credentials: 'include',
      headers: getAuthHeaders(),
      cache: 'no-store',
    });
    if (!res.ok) {
      return {
        ok: false,
        configured: false,
        reachable: false,
        jobs: [],
        summary: emptySummary,
        error: `HTTP_${res.status}`,
      };
    }
    const data = (await res.json()) as VpsJobsListResponse;
    return {
      ok: Boolean(data.ok),
      configured: Boolean(data.configured),
      reachable: Boolean(data.reachable),
      jobs: Array.isArray(data.jobs) ? data.jobs : [],
      summary: data.summary ?? emptySummary,
      error: data.error ?? null,
      errorCode: data.errorCode,
    };
  } catch {
    return {
      ok: false,
      configured: false,
      reachable: false,
      jobs: [],
      summary: emptySummary,
      error: 'Gagal memuat daftar aktivitas VPS.',
    };
  }
}

export async function markVpsJobsRead(jobId?: string): Promise<void> {
  await fetch(buildUrl('/api/admin/vps/jobs/mark-read'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify(jobId ? { jobId } : {}),
  });
}

export async function deleteVpsJobNotification(jobId: string): Promise<void> {
  const res = await fetch(buildUrl(`/api/admin/vps/jobs/${encodeURIComponent(jobId)}`), {
    method: 'DELETE',
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Gagal menghapus notifikasi.');
  }
}

export async function clearVpsJobNotifications(): Promise<{ cleared: number }> {
  const res = await fetch(buildUrl('/api/admin/vps/jobs/clear'), {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    cleared?: number;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Gagal membersihkan notifikasi.');
  }
  return { cleared: Number(data.cleared ?? 0) };
}

// ---------- Admin SubSource Online Subtitle API (Indonesian & English Only) ----------

export async function fetchSubsourceStatus(test = false): Promise<SubsourceStatusResponse> {
  try {
    const res = await fetch(buildUrl(`/api/admin/subsource/status${test ? '?test=1' : ''}`), {
      credentials: 'include',
      headers: getAuthHeaders(),
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`HTTP_${res.status}`);
    return (await res.json()) as SubsourceStatusResponse;
  } catch {
    return {
      configured: false,
      hasApiKey: false,
      apiKeyMasked: null,
      source: 'none',
      verified: null,
      error: null,
    };
  }
}

export async function saveSubsourceSettings(apiKey: string): Promise<SubsourceStatusResponse> {
  const res = await fetch(buildUrl('/api/admin/subsource/config'), {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify({ api_key: apiKey }),
  });
  const data = (await res.json().catch(() => ({}))) as SubsourceStatusResponse & {
    ok?: boolean;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Gagal menyimpan SubSource API Key.');
  }
  return data;
}

export async function clearSubsourceSettings(): Promise<void> {
  const res = await fetch(buildUrl('/api/admin/subsource/config'), {
    method: 'DELETE',
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Gagal menghapus SubSource API Key.');
  }
}

export async function searchSubsourceMovies(params: {
  q?: string;
  tmdbId?: number | null;
  mediaType?: MediaType;
  title?: string;
  year?: string | number | null;
  season?: number | null;
}): Promise<SubsourceMovieSearchResponse> {
  const qs = new URLSearchParams();
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.tmdbId && params.tmdbId > 0) qs.set('tmdbId', String(params.tmdbId));
  if (params.mediaType) qs.set('mediaType', params.mediaType);
  if (params.title?.trim()) qs.set('title', params.title.trim());
  if (params.year !== undefined && params.year !== null && String(params.year).trim()) {
    qs.set('year', String(params.year).trim());
  }
  if (params.season !== undefined && params.season !== null) {
    qs.set('season', String(params.season));
  }

  const res = await fetch(buildUrl(`/api/admin/subsource/movies?${qs.toString()}`), {
    credentials: 'include',
    headers: getAuthHeaders(),
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as SubsourceMovieSearchResponse & {
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Gagal mencari judul di SubSource API.');
  }
  return data;
}

export async function fetchSubsourceSubtitles(params: {
  movieId: number;
  lang?: 'all' | SubsourceAllowedLanguage;
  q?: string;
  page?: number;
  limit?: number;
}): Promise<SubsourceSubtitleListResponse> {
  const qs = new URLSearchParams({
    movieId: String(params.movieId),
    lang: params.lang ?? 'all',
    page: String(params.page ?? 1),
    limit: String(params.limit ?? 40),
  });
  if (params.q?.trim()) qs.set('q', params.q.trim());

  const res = await fetch(buildUrl(`/api/admin/subsource/subtitles?${qs.toString()}`), {
    credentials: 'include',
    headers: getAuthHeaders(),
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as SubsourceSubtitleListResponse & {
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Gagal memuat daftar subtitle dari SubSource.');
  }
  return data;
}

export async function stageSubsourceSubtitleToVps(input: {
  subtitleId: number;
  language: SubsourceAllowedLanguage;
  releaseName?: string;
  preferredEntry?: string;
  seasonNumber?: number | null;
  episodeNumber?: number | null;
}): Promise<SubsourceStageResponse> {
  const res = await fetch(buildUrl('/api/admin/vps/subtitles/subsource'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify({
      subtitleId: input.subtitleId,
      language: input.language,
      ...(input.releaseName ? { releaseName: input.releaseName } : {}),
      ...(input.preferredEntry ? { preferredEntry: input.preferredEntry } : {}),
      ...(typeof input.seasonNumber === 'number' ? { seasonNumber: input.seasonNumber } : {}),
      ...(typeof input.episodeNumber === 'number' ? { episodeNumber: input.episodeNumber } : {}),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as SubsourceStageResponse & {
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Gagal mengunduh subtitle SubSource ke server VPS.');
  }
  return data;
}
