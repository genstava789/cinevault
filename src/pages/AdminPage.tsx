import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowUpDown,
  ArrowUpRight,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  Edit3,
  ExternalLink,
  Film,
  Flame,
  Globe,
  KeyRound,
  Layers,
  LayoutGrid,
  LayoutList,
  Loader2,
  Lock,
  LogOut,
  Plus,
  Search,
  Settings2,
  ShieldAlert,
  Sparkles,
  Star,
  Trash2,
  Tv,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { AuthForm, type AuthModalMode } from '@/components/AuthModal';
import { GoogleDriveAuthCard } from '@/components/cms/GoogleDriveAuthCard';
import { PostFormDialog } from '@/components/cms/PostFormDialog';
import { S3BucketSettingsCard } from '@/components/cms/S3BucketSettingsCard';
import { SubSourceSettingsCard } from '@/components/cms/SubSourceSettingsCard';
import { VpsBackendSettingsCard } from '@/components/cms/VpsBackendSettingsCard';
import { getReleaseTypeStyle } from '@/components/MovieCard';
import { PosterImage } from '@/components/PosterImage';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { PaginationBar } from '@/components/ui/pagination';
import {
  type AdminDashboardSnapshot,
  type AdminSystemStatusSnapshotItem,
  clearAdminDashboardSnapshot,
  mergeAdminDashboardSnapshot,
  readAdminDashboardSnapshot,
} from '@/lib/adminDashboardCache';
import {
  type AdminPostHighlightFilter,
  type AdminPostSortOption,
  deleteAdminPost,
  fetchAdminPosts,
  fetchAuthSession,
  fetchCapabilities,
  fetchGoogleDriveStatus,
  fetchPublicConfig,
  fetchS3Status,
  fetchSubsourceStatus,
  fetchVpsStatus,
  logoutAccount,
  saveAppSettings,
} from '@/lib/api';
import {
  clearPendingPostDraft,
  type PendingNewPostDraft,
  readPendingPostDraft,
  subscribePendingPostDraft,
} from '@/lib/pendingPostDraft';
import { SITE_NAME, usePageSeo } from '@/lib/seo';
import {
  getTmdbCredential,
  hydrateRemoteTmdbConfig,
  isTmdbConfigured,
  setTmdbCredentialOverride,
} from '@/lib/tmdb';
import { showToast } from '@/lib/uiPrompt';
import { cn, formatDisplayUsername, formatFullDateTime } from '@/lib/utils';
import type { MediaType, PostRecord, PostStatus } from '@/types/media';

type AdminViewMode = 'list' | 'grid';
type CategoryTab = 'all' | MediaType;

const POSTS_PER_PAGE = 12;
const VIEW_MODE_STORAGE_KEY = 'cv_admin_view_mode';
const DEFAULT_FEATURED_LIMIT = 12;
const DEFAULT_TRENDING_LIMIT = 20;

const COMMON_LANGUAGE_LABELS: Record<string, string> = {
  id: 'Indonesia',
  en: 'Inggris',
  ko: 'Korea',
  ja: 'Jepang',
  zh: 'Mandarin',
  cn: 'Mandarin (CN)',
  th: 'Thailand',
  hi: 'India (Hindi)',
  es: 'Spanyol',
  fr: 'Prancis',
  de: 'Jerman',
  it: 'Italia',
  ru: 'Rusia',
  tr: 'Turki',
  tl: 'Filipina',
  vi: 'Vietnam',
  ms: 'Melayu',
  ar: 'Arab',
  pt: 'Portugis',
};

const PRESET_LANGUAGE_CODES = ['id', 'en', 'ko', 'ja', 'zh', 'th'] as const;

const ADMIN_SORT_OPTIONS: { value: AdminPostSortOption; label: string; shortLabel: string }[] = [
  { value: 'updated_desc', label: 'Baru Diperbarui', shortLabel: 'Diperbarui' },
  { value: 'published_desc', label: 'Terbaru Dipublikasi', shortLabel: 'Terbaru' },
  { value: 'published_asc', label: 'Terlama Dipublikasi', shortLabel: 'Terlama' },
  { value: 'featured_first', label: 'Featured & Trending Dulu', shortLabel: 'Sorotan' },
  { value: 'rating_desc', label: 'Rating Tertinggi', shortLabel: 'Rating' },
  { value: 'year_desc', label: 'Tahun Rilis Terbaru', shortLabel: 'Tahun Rilis' },
  { value: 'title_asc', label: 'Judul A–Z', shortLabel: 'Judul A–Z' },
];

function formatLanguageLabel(code: string): string {
  const norm = code.trim().toLowerCase();
  if (!norm || norm === 'unknown') return 'Tanpa Bahasa';
  if (COMMON_LANGUAGE_LABELS[norm]) return COMMON_LANGUAGE_LABELS[norm];
  try {
    const dn = new Intl.DisplayNames(['id', 'en'], { type: 'language' });
    const resolved = dn.of(norm);
    if (resolved && resolved.toLowerCase() !== norm) {
      return resolved.charAt(0).toUpperCase() + resolved.slice(1);
    }
  } catch {
    // Ignore unsupported Intl.DisplayNames environments
  }
  return norm.toUpperCase();
}

function readInitialViewMode(): AdminViewMode {
  if (typeof window === 'undefined') return 'list';
  return window.localStorage.getItem(VIEW_MODE_STORAGE_KEY) === 'grid' ? 'grid' : 'list';
}

function getPostTimestampMeta(post: PostRecord): { isEdited: boolean; timestamp: string } {
  if (post.edited_at) {
    return { isEdited: true, timestamp: post.edited_at };
  }
  const pubMs = Date.parse(post.published_at);
  const updMs = Date.parse(post.updated_at);
  if (!Number.isNaN(pubMs) && !Number.isNaN(updMs) && updMs - pubMs > 15 * 60_000) {
    return { isEdited: true, timestamp: post.updated_at };
  }
  return { isEdited: false, timestamp: post.published_at };
}

export function AdminPage() {
  const queryClient = useQueryClient();
  usePageSeo({
    title: `CMS Studio — ${SITE_NAME}`,
    description: `Panel administrasi konten ${SITE_NAME}.`,
    canonicalPath: '/admin',
    robots: 'noindex, nofollow',
  });

  const [authMode, setAuthMode] = useState<AuthModalMode>('login');

  // Content List Filters, View Mode & Pagination
  const [categoryTab, setCategoryTab] = useState<CategoryTab>('all');
  const [statusFilter, setStatusFilter] = useState<PostStatus | 'all'>('all');
  const [highlightFilter, setHighlightFilter] = useState<AdminPostHighlightFilter>('all');
  const [languageFilter, setLanguageFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<AdminPostSortOption>('updated_desc');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [viewMode, setViewMode] = useState<AdminViewMode>(readInitialViewMode);
  const [page, setPage] = useState(1);

  // Modals state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<PostRecord | null>(null);
  const [pendingDraft, setPendingDraft] = useState<PendingNewPostDraft | null>(() =>
    readPendingPostDraft()
  );
  const [deletingPost, setDeletingPost] = useState<PostRecord | null>(null);
  const [deletePending, setDeletePending] = useState(false);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tmdbKeyInput, setTmdbKeyInput] = useState(getTmdbCredential());
  const [videoWorkerUrlInput, setVideoWorkerUrlInput] = useState('');
  const [donationUrlInput, setDonationUrlInput] = useState('');
  const [donationNoteInput, setDonationNoteInput] = useState('');
  const [savingTmdbKey, setSavingTmdbKey] = useState(false);
  const [tmdbKeyError, setTmdbKeyError] = useState<string | null>(null);
  const [nowIso] = useState(() => new Date().toISOString());
  const [cachedSnapshot, setCachedSnapshot] = useState<AdminDashboardSnapshot | null>(() =>
    readAdminDashboardSnapshot()
  );

  useEffect(() => {
    return subscribePendingPostDraft(setPendingDraft);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const handleViewModeChange = (nextMode: AdminViewMode) => {
    setViewMode(nextMode);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, nextMode);
      } catch {
        // Ignore storage quota issues
      }
    }
  };

  const authQuery = useQuery({
    queryKey: ['auth'],
    queryFn: fetchAuthSession,
    retry: false,
  });

  const sessionUser = authQuery.data?.authenticated ? authQuery.data.user : null;
  const isAdmin = sessionUser?.role === 'admin';

  const capabilitiesQuery = useQuery({
    queryKey: ['capabilities'],
    queryFn: fetchCapabilities,
  });

  const configQuery = useQuery({
    queryKey: ['app-config'],
    queryFn: () => hydrateRemoteTmdbConfig(true),
    staleTime: 60_000,
  });

  const fullConfigQuery = useQuery({
    queryKey: ['app-config-detail'],
    queryFn: () => fetchPublicConfig({ bypassCache: true }),
    staleTime: 60_000,
  });

  const postsQuery = useQuery({
    queryKey: [
      'admin-posts',
      categoryTab,
      statusFilter,
      highlightFilter,
      languageFilter,
      sortBy,
      debouncedSearch,
      page,
    ],
    queryFn: () =>
      fetchAdminPosts({
        page,
        limit: POSTS_PER_PAGE,
        mediaType: categoryTab,
        status: statusFilter,
        highlight: highlightFilter,
        lang: languageFilter,
        sort: sortBy,
        q: debouncedSearch,
      }),
    enabled: isAdmin,
    placeholderData: keepPreviousData,
  });

  const gdriveStatusQuery = useQuery({
    queryKey: ['admin-gdrive-status'],
    queryFn: fetchGoogleDriveStatus,
    enabled: isAdmin,
    staleTime: 30_000,
  });

  const vpsStatusQuery = useQuery({
    queryKey: ['admin-vps-status'],
    queryFn: fetchVpsStatus,
    enabled: isAdmin,
    staleTime: 30_000,
  });

  const s3StatusQuery = useQuery({
    queryKey: ['admin-s3-status'],
    queryFn: fetchS3Status,
    enabled: isAdmin,
    staleTime: 30_000,
  });

  const subsourceStatusQuery = useQuery({
    queryKey: ['admin-subsource-status'],
    queryFn: () => fetchSubsourceStatus(false),
    enabled: isAdmin,
    staleTime: 30_000,
  });

  // Always listen for Google Drive OAuth popup / redirect completion on /admin
  useEffect(() => {
    if (!isAdmin || typeof window === 'undefined') return;

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as {
        type?: string;
        ok?: boolean;
        email?: string | null;
        error?: string | null;
      } | null;
      if (!data || data.type !== 'cv-gdrive-auth') return;

      if (data.ok) {
        showToast(
          data.email
            ? `Google Drive berhasil terhubung (${data.email})`
            : 'Google Drive berhasil terhubung',
          'success'
        );
        void queryClient.invalidateQueries({ queryKey: ['admin-gdrive-status'] });
      } else {
        showToast(data.error || 'Otorisasi Google Drive gagal.', 'error');
      }
    };

    window.addEventListener('message', onMessage);

    const params = new URLSearchParams(window.location.search);
    const gdriveState = params.get('gdrive');
    const gdriveError = params.get('gdrive_error');
    if (gdriveState || gdriveError) {
      if (gdriveState === 'connected') {
        showToast('Google Drive berhasil terhubung', 'success');
        void queryClient.invalidateQueries({ queryKey: ['admin-gdrive-status'] });
      } else if (gdriveError) {
        showToast(gdriveError, 'error');
      }
      params.delete('gdrive');
      params.delete('gdrive_error');
      const nextSearch = params.toString();
      const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', cleanUrl);
    }

    return () => window.removeEventListener('message', onMessage);
  }, [isAdmin, queryClient]);

  const posts = postsQuery.data?.items ?? [];
  const totalItems = postsQuery.data?.total ?? 0;
  const totalPages =
    postsQuery.data?.totalPages ?? Math.max(1, Math.ceil(totalItems / POSTS_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const stats = postsQuery.data?.stats;
  const featuredLimit = postsQuery.data?.limits?.featured ?? DEFAULT_FEATURED_LIMIT;
  const trendingLimit = postsQuery.data?.limits?.trending ?? DEFAULT_TRENDING_LIMIT;
  const remoteLanguages = postsQuery.data?.languages;
  const missingLanguageCount =
    stats?.totalMissingLanguage ?? cachedSnapshot?.stats?.totalMissingLanguage;

  const languageOptions = useMemo(() => {
    const countMap = new Map<string, number>();
    for (const item of remoteLanguages ?? []) {
      const code = item.code.trim().toLowerCase();
      if (code) countMap.set(code, item.count);
    }

    const orderedCodes: string[] = [];
    for (const item of remoteLanguages ?? []) {
      const code = item.code.trim().toLowerCase();
      if (code && !orderedCodes.includes(code)) {
        orderedCodes.push(code);
      }
    }
    for (const preset of PRESET_LANGUAGE_CODES) {
      if (!orderedCodes.includes(preset)) {
        orderedCodes.push(preset);
      }
    }
    if (
      languageFilter !== 'all' &&
      languageFilter !== 'unknown' &&
      !orderedCodes.includes(languageFilter)
    ) {
      orderedCodes.unshift(languageFilter);
    }

    const opts: { value: string; label: string; codeTag?: string; count?: number }[] = [
      { value: 'all', label: 'Semua Bahasa' },
      ...orderedCodes.map((code) => ({
        value: code,
        label: formatLanguageLabel(code),
        codeTag: code.toUpperCase(),
        count: countMap.has(code) ? countMap.get(code) : undefined,
      })),
    ];

    if ((missingLanguageCount ?? 0) > 0 || languageFilter === 'unknown') {
      opts.push({
        value: 'unknown',
        label: 'Tanpa Bahasa',
        count: missingLanguageCount,
      });
    }
    return opts;
  }, [remoteLanguages, languageFilter, missingLanguageCount]);

  // Derived system & config readiness (computed before early returns to obey Rules of Hooks)
  const s3Configured = Boolean(s3StatusQuery.data?.configured);
  const s3Reachable = Boolean(s3StatusQuery.data?.reachable);
  const s3DefaultBucket = s3StatusQuery.data?.bucket ?? '';
  const s3Buckets = s3StatusQuery.data?.buckets ?? [];
  const s3UploadPrefix = s3StatusQuery.data?.uploadPrefix ?? '';
  const s3Endpoint = s3StatusQuery.data?.endpoint ?? '';
  const s3Enabled = Boolean(capabilitiesQuery.data?.s3Enabled || s3Configured);
  const gdriveConnected = Boolean(gdriveStatusQuery.data?.connected);
  const gdriveCanUpload = Boolean(gdriveStatusQuery.data?.canUpload);
  const gdriveAccountEmail = gdriveStatusQuery.data?.account?.email ?? null;
  const vpsConfigured = Boolean(vpsStatusQuery.data?.configured);
  const vpsReachable = Boolean(vpsStatusQuery.data?.reachable);
  const vpsBaseUrl = vpsStatusQuery.data?.baseUrl ?? '';
  const subsourceConfigured = Boolean(subsourceStatusQuery.data?.configured);
  const liveTmdbReady = !configQuery.isPending;
  const liveTmdbConfigured = Boolean(configQuery.data?.trim()) || isTmdbConfigured();
  const dbActive = capabilitiesQuery.data?.dbConfigured !== false;
  const s3Healthy = s3Configured ? s3Reachable : s3Enabled;
  const s3Warning = s3Configured && !s3Reachable;
  const gdriveWarning = Boolean(gdriveStatusQuery.data?.configured && !gdriveConnected);
  const vpsHealthy = vpsConfigured && vpsReachable;
  const vpsWarning = vpsConfigured && !vpsReachable;

  const allSystemQueriesSettled =
    isAdmin &&
    !capabilitiesQuery.isPending &&
    !s3StatusQuery.isPending &&
    !gdriveStatusQuery.isPending &&
    !vpsStatusQuery.isPending &&
    !subsourceStatusQuery.isPending;

  const liveSystemStatuses: AdminSystemStatusSnapshotItem[] = [
    {
      id: 'd1',
      name: 'D1 Serverless',
      state: capabilitiesQuery.isPending ? 'idle' : dbActive ? 'ok' : 'warn',
      detail: capabilitiesQuery.isPending ? 'Memeriksa...' : dbActive ? 'Aktif' : 'Belum Diatur',
    },
    {
      id: 's3',
      name: 'S3 Bucket',
      state: s3StatusQuery.isPending ? 'idle' : s3Warning ? 'warn' : s3Healthy ? 'ok' : 'idle',
      detail: s3StatusQuery.isPending
        ? 'Memeriksa...'
        : s3Configured
          ? s3Reachable
            ? s3DefaultBucket || 'Terhubung'
            : 'Perlu Cek'
          : s3Enabled
            ? 'Upload Aktif'
            : 'URL CDN Mode',
    },
    {
      id: 'gdrive',
      name: 'Google Drive',
      state: gdriveStatusQuery.isPending
        ? 'idle'
        : gdriveConnected
          ? 'ok'
          : gdriveWarning
            ? 'warn'
            : 'idle',
      detail: gdriveStatusQuery.isPending
        ? 'Memeriksa...'
        : gdriveConnected
          ? gdriveAccountEmail || 'Terhubung'
          : gdriveWarning
            ? 'JSON Siap'
            : 'Belum Diatur',
    },
    {
      id: 'vps',
      name: 'Backend VPS',
      state: vpsStatusQuery.isPending ? 'idle' : vpsWarning ? 'warn' : vpsHealthy ? 'ok' : 'idle',
      detail: vpsStatusQuery.isPending
        ? 'Memeriksa...'
        : vpsConfigured
          ? vpsReachable
            ? 'Online'
            : 'Offline'
          : 'Belum Diatur',
    },
    {
      id: 'subsource',
      name: 'SubSource API',
      state: subsourceStatusQuery.isPending ? 'idle' : subsourceConfigured ? 'ok' : 'idle',
      detail: subsourceStatusQuery.isPending
        ? 'Memeriksa...'
        : subsourceConfigured
          ? 'Aktif'
          : 'Belum Diatur',
    },
  ];

  // Stale-While-Revalidate localStorage persistence for zero-flicker refresh
  useEffect(() => {
    if (!isAdmin || !liveTmdbReady) return;
    mergeAdminDashboardSnapshot({ tmdbConfigured: liveTmdbConfigured });
  }, [isAdmin, liveTmdbReady, liveTmdbConfigured]);

  const serializedLiveStatuses = allSystemQueriesSettled ? JSON.stringify(liveSystemStatuses) : '';
  useEffect(() => {
    if (!allSystemQueriesSettled || !serializedLiveStatuses) return;
    const parsedStatuses = JSON.parse(serializedLiveStatuses) as AdminSystemStatusSnapshotItem[];
    mergeAdminDashboardSnapshot({ systemStatuses: parsedStatuses });
  }, [allSystemQueriesSettled, serializedLiveStatuses]);

  const statsAll = stats?.totalAll;
  const statsMovies = stats?.totalMovies;
  const statsTv = stats?.totalTv;
  const statsPublished = stats?.totalPublished;
  const statsDraft = stats?.totalDraft;
  const statsFeatured = stats?.totalFeatured;
  const statsTrending = stats?.totalTrending;
  const statsMissingLanguage = stats?.totalMissingLanguage;
  useEffect(() => {
    if (
      !isAdmin ||
      statsAll === undefined ||
      statsMovies === undefined ||
      statsTv === undefined ||
      statsPublished === undefined ||
      statsDraft === undefined
    ) {
      return;
    }
    mergeAdminDashboardSnapshot({
      stats: {
        totalAll: statsAll,
        totalMovies: statsMovies,
        totalTv: statsTv,
        totalPublished: statsPublished,
        totalDraft: statsDraft,
        ...(typeof statsFeatured === 'number' ? { totalFeatured: statsFeatured } : {}),
        ...(typeof statsTrending === 'number' ? { totalTrending: statsTrending } : {}),
        ...(typeof statsMissingLanguage === 'number'
          ? { totalMissingLanguage: statsMissingLanguage }
          : {}),
      },
    });
  }, [
    isAdmin,
    statsAll,
    statsMovies,
    statsTv,
    statsPublished,
    statsDraft,
    statsFeatured,
    statsTrending,
    statsMissingLanguage,
  ]);

  const handleLogout = async () => {
    clearAdminDashboardSnapshot();
    setCachedSnapshot(null);
    await logoutAccount();
    await queryClient.invalidateQueries({ queryKey: ['auth'] });
  };

  const handleConfirmDelete = async () => {
    if (!deletingPost || deletePending) return;
    setDeletePending(true);
    try {
      await deleteAdminPost(deletingPost.id);
      showToast(`"${deletingPost.title}" berhasil dihapus`, 'success');
      setDeletingPost(null);
      if (posts.length === 1 && page > 1) {
        setPage((prev) => Math.max(1, prev - 1));
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-posts'] }),
        queryClient.invalidateQueries({ queryKey: ['home-feed'] }),
        queryClient.invalidateQueries({ queryKey: ['public-posts'] }),
        queryClient.invalidateQueries({ queryKey: ['catalog-cms'] }),
        queryClient.invalidateQueries({ queryKey: ['community-requests'] }),
      ]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus postingan.', 'error');
    } finally {
      setDeletePending(false);
    }
  };

  const openSettingsModal = () => {
    setTmdbKeyError(null);
    setTmdbKeyInput(fullConfigQuery.data?.tmdb_api_key || configQuery.data || getTmdbCredential());
    setVideoWorkerUrlInput(fullConfigQuery.data?.video_source_worker_url || '');
    setDonationUrlInput(fullConfigQuery.data?.donation_url || '');
    setDonationNoteInput(fullConfigQuery.data?.donation_note || '');
    setSettingsOpen(true);
  };

  const handleSaveTmdbKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setTmdbKeyError(null);
    setSavingTmdbKey(true);
    try {
      const saved = await saveAppSettings({
        tmdb_api_key: tmdbKeyInput,
        video_source_worker_url: videoWorkerUrlInput,
        donation_url: donationUrlInput,
        donation_note: donationNoteInput,
      });
      setTmdbCredentialOverride(saved.tmdb_api_key);
      const updatedSnap = mergeAdminDashboardSnapshot({
        tmdbConfigured: Boolean(saved.tmdb_api_key.trim()),
      });
      if (updatedSnap) setCachedSnapshot(updatedSnap);
      setSettingsOpen(false);
      showToast('Pengaturan global CMS berhasil disimpan', 'success');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['app-config'] }),
        queryClient.invalidateQueries({ queryKey: ['app-config-detail'] }),
        queryClient.invalidateQueries({ queryKey: ['tmdb'] }),
        queryClient.invalidateQueries({ queryKey: ['tmdb-detail'] }),
        queryClient.invalidateQueries({ queryKey: ['tmdb-logo'] }),
        queryClient.invalidateQueries({ queryKey: ['tmdb-season'] }),
        queryClient.invalidateQueries({ queryKey: ['catalog-discover'] }),
        queryClient.invalidateQueries({ queryKey: ['browse-tmdb'] }),
        queryClient.invalidateQueries({ queryKey: ['search-modal-trending'] }),
      ]);
    } catch (err) {
      setTmdbKeyError(
        err instanceof Error ? err.message : 'Gagal menyimpan pengaturan ke database D1.'
      );
    } finally {
      setSavingTmdbKey(false);
    }
  };

  if (authQuery.isLoading) {
    return (
      <main className="flex flex-1 items-center justify-center px-4 pt-24 pb-24 md:pt-32">
        <div className="inline-flex items-center gap-2.5 rounded-2xl px-6 py-4 text-sm text-zinc-300 glass-panel">
          <Loader2 className="size-4 animate-spin text-primary" />
          Memeriksa sesi akun...
        </div>
      </main>
    );
  }

  if (!sessionUser) {
    return (
      <main className="flex flex-1 items-center justify-center px-4 pt-24 pb-24 md:pt-32 md:pb-12">
        <div className="w-full max-w-md rounded-3xl p-7 glass-panel">
          <div className="mb-6 flex items-center gap-3">
            <div className="flex size-11 items-center justify-center rounded-2xl bg-indigo-500/20 ring-1 ring-indigo-400/35">
              <Lock className="size-5 text-indigo-300" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-white">LeviStream CMS Studio</h1>
              <p className="text-xs text-zinc-400">Masuk dengan akun Admin atau Pengguna</p>
            </div>
          </div>

          <AuthForm
            mode={authMode}
            onModeChange={setAuthMode}
            loginIdentifierPlaceholder="Username admin (mis. admin)..."
          />

          <div className="mt-5 border-t border-line pt-4 text-xs text-zinc-500">
            Kredensial admin (<code className="text-zinc-300">ADMIN_USERNAME</code> &amp;{' '}
            <code className="text-zinc-300">ADMIN_PASSWORD</code>) serta{' '}
            <code className="text-zinc-300">JWT_SECRET</code> disimpan di{' '}
            <code className="text-zinc-300">.env</code> /{' '}
            <code className="text-zinc-300">.dev.vars</code>.
          </div>
        </div>
      </main>
    );
  }

  if (!isAdmin) {
    return (
      <main className="flex flex-1 items-center justify-center px-4 pt-24 pb-24 md:pt-32 md:pb-12">
        <div className="w-full max-w-md rounded-3xl p-7 text-center glass-panel">
          <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-2xl bg-amber-500/15 ring-1 ring-amber-400/35">
            <ShieldAlert className="size-6 text-amber-300" />
          </div>
          <h1 className="text-xl font-bold text-white">Akses Khusus Admin</h1>
          <p className="mt-2 text-sm text-zinc-400">
            Anda saat ini masuk sebagai{' '}
            <span className="font-semibold text-white">
              {formatDisplayUsername(sessionUser.username)}
            </span>{' '}
            (User). Halaman CMS Studio hanya dapat diakses oleh akun Admin.
          </p>
          <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <Button asChild variant="glass">
              <Link to="/">
                <ArrowLeft className="size-4" />
                Kembali ke Beranda
              </Link>
            </Button>
            <Button type="button" variant="outline" onClick={() => void handleLogout()}>
              <LogOut className="size-4" />
              Keluar &amp; Masuk Admin
            </Button>
          </div>
        </div>
      </main>
    );
  }

  const displayStats = stats ?? cachedSnapshot?.stats ?? null;
  const showTmdbUnconfiguredBanner = liveTmdbReady
    ? !liveTmdbConfigured
    : cachedSnapshot?.tmdbConfigured === false;
  const isSystemStatusLoading = !allSystemQueriesSettled && !cachedSnapshot?.systemStatuses;
  const systemStatuses: AdminSystemStatusSnapshotItem[] = allSystemQueriesSettled
    ? liveSystemStatuses
    : (cachedSnapshot?.systemStatuses ?? liveSystemStatuses);

  const activeSystemsCount = systemStatuses.filter((s) => s.state === 'ok').length;
  const hasSystemWarning = systemStatuses.some((s) => s.state === 'warn');
  const rangeStart = totalItems === 0 ? 0 : (safePage - 1) * POSTS_PER_PAGE + 1;
  const rangeEnd = Math.min(safePage * POSTS_PER_PAGE, totalItems);

  const categoryTabs: {
    value: CategoryTab;
    label: string;
    shortLabel?: string;
    icon: typeof Layers;
    count?: number;
  }[] = [
    {
      value: 'all',
      label: 'Semua Konten',
      shortLabel: 'Semua',
      icon: Layers,
      count: displayStats?.totalAll,
    },
    { value: 'movie', label: 'Movie', icon: Film, count: displayStats?.totalMovies },
    { value: 'tv', label: 'TV Series', icon: Tv, count: displayStats?.totalTv },
  ];

  const statusOptions: {
    value: PostStatus | 'all';
    label: string;
    dotClass: string;
    count?: number;
  }[] = [
    {
      value: 'all',
      label: 'Semua Status',
      dotClass: 'bg-indigo-400',
      count: displayStats?.totalAll,
    },
    {
      value: 'published',
      label: 'Published',
      dotClass: 'bg-emerald-400',
      count: displayStats?.totalPublished,
    },
    {
      value: 'draft',
      label: 'Draft',
      dotClass: 'bg-amber-400',
      count: displayStats?.totalDraft,
    },
  ];

  const highlightOptions: {
    value: AdminPostHighlightFilter;
    label: string;
    countLabel?: string;
    icon: typeof Layers;
    iconClass: string;
  }[] = [
    {
      value: 'all',
      label: 'Semua Sorotan',
      icon: Layers,
      iconClass: 'text-zinc-400',
    },
    {
      value: 'featured',
      label: 'Featured Hero',
      countLabel:
        typeof displayStats?.totalFeatured === 'number'
          ? `${displayStats.totalFeatured}/${featuredLimit}`
          : undefined,
      icon: Sparkles,
      iconClass: 'text-amber-300',
    },
    {
      value: 'trending',
      label: 'Trending',
      countLabel:
        typeof displayStats?.totalTrending === 'number'
          ? `${displayStats.totalTrending}/${trendingLimit}`
          : undefined,
      icon: Flame,
      iconClass: 'text-indigo-300',
    },
    {
      value: 'both',
      label: 'Featured & Trending',
      icon: Star,
      iconClass: 'text-amber-300',
    },
  ];

  const selectedSortOption =
    ADMIN_SORT_OPTIONS.find((opt) => opt.value === sortBy) ?? ADMIN_SORT_OPTIONS[0];

  const hasActiveFilters =
    Boolean(debouncedSearch) ||
    categoryTab !== 'all' ||
    statusFilter !== 'all' ||
    highlightFilter !== 'all' ||
    languageFilter !== 'all' ||
    sortBy !== 'updated_desc';

  const resetAllFilters = () => {
    setCategoryTab('all');
    setStatusFilter('all');
    setHighlightFilter('all');
    setLanguageFilter('all');
    setSortBy('updated_desc');
    setSearchQuery('');
    setDebouncedSearch('');
    setPage(1);
  };

  const openCreateModal = () => {
    setEditingPost(null);
    setEditorOpen(true);
  };

  const openEditModal = (post: PostRecord) => {
    setEditingPost(post);
    setEditorOpen(true);
  };

  return (
    <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 pt-18 pb-10 sm:px-6 md:px-10 md:pt-28 md:pb-16 lg:px-14">
      {/* Pending New-Post Draft Ready Banner (auto-filled from completed VPS/Drive upload) */}
      {pendingDraft?.appliedStreamUrl ? (
        <div className="mb-5 flex flex-col items-start justify-between gap-3 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 rounded-xl bg-emerald-500/20 p-2 text-emerald-300">
              <CheckCircle2 className="size-4" />
            </div>
            <div>
              <p className="text-sm font-semibold text-white">
                Video Selesai Diunggah ke{' '}
                {pendingDraft.appliedDestination === 'gdrive'
                  ? 'Google Drive'
                  : pendingDraft.appliedDestination === 's3'
                    ? 'S3 Bucket'
                    : 'VPS'}
                !
              </p>
              <p className="mt-0.5 text-xs text-zinc-300">
                URL <strong>{pendingDraft.target.label}</strong> sudah otomatis terisi untuk draft{' '}
                <strong>{pendingDraft.form.title || 'Konten Baru'}</strong>. Lanjutkan untuk
                mempublikasikan.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => clearPendingPostDraft()}>
              Buang
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setEditingPost(null);
                setEditorOpen(true);
              }}
            >
              Lanjutkan &amp; Publikasikan
            </Button>
          </div>
        </div>
      ) : null}

      {/* TMDB Unconfigured Banner (held until D1 config resolves to avoid initial flicker) */}
      {showTmdbUnconfiguredBanner ? (
        <div className="mb-6 flex flex-col items-start justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/8 p-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 rounded-xl bg-amber-500/15 p-2 text-amber-300">
              <KeyRound className="size-4" />
            </div>
            <div>
              <p className="text-sm font-medium text-white">
                TMDB API Key Belum Diatur (Mode Fallback Aktif)
              </p>
              <p className="mt-0.5 text-xs text-zinc-400">
                Simpan TMDB API Key ke database Cloudflare D1 agar pencarian otomatis &amp; metadata
                katalog aktif di semua perangkat.
              </p>
            </div>
          </div>
          <Button type="button" variant="glass" size="sm" onClick={openSettingsModal}>
            <KeyRound className="size-3.5 text-amber-300" />
            Atur TMDB Key
          </Button>
        </div>
      ) : null}

      {/* Studio Header */}
      <header className="mb-4 flex flex-col justify-between gap-3.5 border-b border-line pb-4 sm:mb-5 sm:pb-5 lg:flex-row lg:items-end">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="eyebrow">Dashboard Admin</span>
            <DropdownMenuPrimitive.Root>
              <DropdownMenuPrimitive.Trigger asChild>
                <button
                  type="button"
                  aria-label="Lihat detail status layanan sistem"
                  className={cn(
                    'inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[10px] leading-none font-medium transition-colors focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:outline-none',
                    isSystemStatusLoading
                      ? 'border-line bg-elevated/80 text-zinc-400 hover:bg-white/6'
                      : hasSystemWarning
                        ? 'border-amber-400/35 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                        : 'border-emerald-400/30 bg-emerald-500/12 text-emerald-200 hover:bg-emerald-500/20'
                  )}
                >
                  <span
                    className={cn(
                      'size-1.5 shrink-0 rounded-full',
                      isSystemStatusLoading
                        ? 'animate-pulse bg-zinc-400'
                        : hasSystemWarning
                          ? 'bg-amber-400'
                          : 'bg-emerald-400'
                    )}
                  />
                  <span>
                    {isSystemStatusLoading
                      ? 'Memeriksa sistem...'
                      : hasSystemWarning
                        ? `Perlu Cek Sistem (${activeSystemsCount}/${systemStatuses.length})`
                        : activeSystemsCount === systemStatuses.length
                          ? `Semua Sistem Normal (${activeSystemsCount}/${systemStatuses.length})`
                          : `Sistem Aktif (${activeSystemsCount}/${systemStatuses.length})`}
                  </span>
                  <ChevronDown className="size-3 opacity-70" />
                </button>
              </DropdownMenuPrimitive.Trigger>
              <DropdownMenuPrimitive.Portal>
                <DropdownMenuPrimitive.Content
                  side="bottom"
                  align="start"
                  sideOffset={6}
                  collisionPadding={12}
                  className="z-50 w-[min(17.5rem,calc(100vw-2rem))] rounded-2xl border border-line bg-card/98 p-2.5 text-zinc-100 shadow-2xl backdrop-blur-xl focus:outline-none"
                >
                  <p className="px-2 pb-1.5 eyebrow">Status Integrasi Sistem</p>
                  <div className="space-y-1">
                    {systemStatuses.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-xl bg-elevated/60 px-2.5 py-1.5 text-xs"
                      >
                        <span className="inline-flex items-center gap-2 font-medium text-zinc-200">
                          <span
                            className={cn(
                              'size-2 shrink-0 rounded-full',
                              item.state === 'ok'
                                ? 'bg-emerald-400'
                                : item.state === 'warn'
                                  ? 'bg-amber-400'
                                  : 'bg-zinc-500'
                            )}
                          />
                          <span>{item.name}</span>
                        </span>
                        <span
                          className={cn(
                            'max-w-[7.5rem] truncate font-mono text-[10px]',
                            item.state === 'ok'
                              ? 'text-emerald-300'
                              : item.state === 'warn'
                                ? 'text-amber-300'
                                : 'text-zinc-400'
                          )}
                          title={item.detail}
                        >
                          {item.detail}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="my-2 h-px bg-line" />
                  <DropdownMenuPrimitive.Item
                    onSelect={() => openSettingsModal()}
                    className="flex cursor-pointer items-center justify-between rounded-xl bg-primary/15 px-2.5 py-2 text-xs font-medium text-indigo-200 transition-colors hover:bg-primary/25 hover:text-white focus:bg-primary/25 focus:outline-none"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Settings2 className="size-3.5 text-indigo-300" />
                      <span>Pengaturan Global CMS</span>
                    </span>
                    <ArrowUpRight className="size-3.5" />
                  </DropdownMenuPrimitive.Item>
                </DropdownMenuPrimitive.Content>
              </DropdownMenuPrimitive.Portal>
            </DropdownMenuPrimitive.Root>
          </div>
          <div>
            <h1 className="text-2xl font-medium tracking-[-0.04em] text-white sm:text-3xl">
              CMS Studio
            </h1>
            <p className="mt-1 hidden text-xs text-zinc-400 sm:block sm:text-sm">
              Kelola katalog film &amp; serial TV dengan integrasi metadata TMDB, multi-server, dan
              jadwal rilis.
            </p>
          </div>
        </div>

        <div className="flex w-full items-center gap-2 sm:w-auto">
          <Button
            type="button"
            size="sm"
            onClick={openCreateModal}
            className="h-10 flex-1 px-4 text-xs sm:h-9 sm:flex-initial"
          >
            <Plus className="size-4" />
            Tambah Konten
          </Button>
          <Button
            type="button"
            variant="glass"
            size="sm"
            onClick={openSettingsModal}
            aria-label="Pengaturan Global CMS"
            title="Pengaturan Global CMS"
            className="h-10 w-10 shrink-0 px-0 sm:h-9 sm:w-auto sm:px-3.5"
          >
            <Settings2 className="size-4 text-indigo-300 sm:size-3.5" />
            <span className="hidden sm:inline">Pengaturan</span>
          </Button>
        </div>
      </header>

      {/* Quick Summary Metrics (always mounted with fixed value height to prevent layout shift) */}
      <section
        aria-label="Ringkasan katalog"
        className="mb-3.5 grid grid-cols-2 gap-2 sm:mb-4 sm:grid-cols-4 sm:gap-2.5"
      >
        <div className="rounded-xl border border-line bg-card px-3 py-2">
          <p className="font-mono text-[10px] leading-none tracking-wider text-muted-foreground uppercase">
            Total Konten
          </p>
          <div className="mt-1 flex h-6 items-center sm:h-7">
            {displayStats ? (
              <p className="font-mono text-base leading-none font-semibold text-white sm:text-lg">
                {displayStats.totalAll}
              </p>
            ) : (
              <span
                aria-hidden="true"
                className="inline-block h-5 w-10 animate-pulse rounded bg-white/10 sm:h-6"
              />
            )}
          </div>
        </div>
        <div className="rounded-xl border border-line bg-card px-3 py-2">
          <p className="font-mono text-[10px] leading-none tracking-wider text-muted-foreground uppercase">
            Movie / Film
          </p>
          <div className="mt-1 flex h-6 items-center sm:h-7">
            {displayStats ? (
              <p className="font-mono text-base leading-none font-semibold text-indigo-300 sm:text-lg">
                {displayStats.totalMovies}
              </p>
            ) : (
              <span
                aria-hidden="true"
                className="inline-block h-5 w-10 animate-pulse rounded bg-white/10 sm:h-6"
              />
            )}
          </div>
        </div>
        <div className="rounded-xl border border-line bg-card px-3 py-2">
          <p className="font-mono text-[10px] leading-none tracking-wider text-muted-foreground uppercase">
            TV Series
          </p>
          <div className="mt-1 flex h-6 items-center sm:h-7">
            {displayStats ? (
              <p className="font-mono text-base leading-none font-semibold text-sky-300 sm:text-lg">
                {displayStats.totalTv}
              </p>
            ) : (
              <span
                aria-hidden="true"
                className="inline-block h-5 w-10 animate-pulse rounded bg-white/10 sm:h-6"
              />
            )}
          </div>
        </div>
        <div className="rounded-xl border border-line bg-card px-3 py-2">
          <p className="font-mono text-[10px] leading-none tracking-wider text-muted-foreground uppercase">
            Published / Draft
          </p>
          <div className="mt-1 flex h-6 items-center sm:h-7">
            {displayStats ? (
              <p className="font-mono text-base leading-none font-semibold text-emerald-300 sm:text-lg">
                {displayStats.totalPublished}
                <span className="mx-1 text-xs text-zinc-600 sm:text-sm">/</span>
                <span className="text-xs text-amber-300 sm:text-sm">{displayStats.totalDraft}</span>
              </p>
            ) : (
              <span
                aria-hidden="true"
                className="inline-block h-5 w-14 animate-pulse rounded bg-white/10 sm:h-6"
              />
            )}
          </div>
        </div>
      </section>

      {/* Category Tabs (All / Movie / TV) + Search + Status Dropdown + List/Grid Switcher */}
      <section className="mb-4 space-y-2.5 sm:mb-5">
        <div className="flex flex-col justify-between gap-2.5 lg:flex-row lg:items-center">
          {/* Category Tabs: Semua, Movie, TV Series */}
          <div
            role="tablist"
            aria-label="Kategori konten"
            className="scrollbar-none flex w-full items-center gap-1 overflow-x-auto rounded-2xl border border-line bg-card p-1 pr-2.5 sm:inline-flex sm:w-fit sm:pr-1"
          >
            {categoryTabs.map((tab) => {
              const Icon = tab.icon;
              const active = categoryTab === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setCategoryTab(tab.value);
                    setPage(1);
                  }}
                  className={cn(
                    'inline-flex flex-1 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-all last:mr-1 sm:flex-initial sm:gap-2 sm:px-3.5 sm:py-2 sm:last:mr-0',
                    active
                      ? 'bg-primary-strong text-white shadow-sm shadow-primary/25'
                      : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-200'
                  )}
                >
                  <Icon className="size-3.5 shrink-0" />
                  {tab.shortLabel ? (
                    <>
                      <span className="sm:hidden">{tab.shortLabel}</span>
                      <span className="hidden sm:inline">{tab.label}</span>
                    </>
                  ) : (
                    <span>{tab.label}</span>
                  )}
                  {typeof tab.count === 'number' ? (
                    <span
                      className={cn(
                        'min-w-5 rounded-full px-1.5 py-0.5 text-center font-mono text-[10px] leading-none',
                        active ? 'bg-black/30 text-white' : 'bg-elevated text-zinc-400'
                      )}
                    >
                      {tab.count}
                    </span>
                  ) : (
                    <span
                      aria-hidden="true"
                      className={cn(
                        'inline-block h-4 w-5 animate-pulse rounded-full',
                        active ? 'bg-black/30' : 'bg-white/10'
                      )}
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Search Input + List/Grid Mode Toggle */}
          <div className="flex items-center gap-2">
            {/* Search Input */}
            <div className="relative min-w-0 flex-1 sm:w-64 lg:w-72">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-500" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari judul / TMDB ID..."
                className="h-9 pr-8 pl-9 text-xs sm:text-sm"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Bersihkan filter pencarian"
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded-full p-0.5 text-zinc-400 hover:text-white"
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </div>

            {/* List / Grid View Mode Switcher */}
            <div
              role="group"
              aria-label="Mode tampilan daftar konten"
              className="inline-flex h-9 shrink-0 items-center rounded-xl border border-line bg-card p-1"
            >
              <button
                type="button"
                onClick={() => handleViewModeChange('list')}
                aria-label="Mode List"
                aria-pressed={viewMode === 'list'}
                className={cn(
                  'inline-flex h-full cursor-pointer items-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors sm:px-2.5',
                  viewMode === 'list'
                    ? 'bg-primary-strong text-white'
                    : 'text-zinc-400 hover:text-white'
                )}
              >
                <LayoutList className="size-3.5" />
                <span className="hidden sm:inline">List</span>
              </button>
              <button
                type="button"
                onClick={() => handleViewModeChange('grid')}
                aria-label="Mode Grid"
                aria-pressed={viewMode === 'grid'}
                className={cn(
                  'inline-flex h-full cursor-pointer items-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors sm:px-2.5',
                  viewMode === 'grid'
                    ? 'bg-primary-strong text-white'
                    : 'text-zinc-400 hover:text-white'
                )}
              >
                <LayoutGrid className="size-3.5" />
                <span className="hidden sm:inline">Grid</span>
              </button>
            </div>
          </div>
        </div>

        {/* Filter & Sorting Controls Row: Status, Sorotan (Featured/Trending), Bahasa, Urutkan */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Status Filter Dropdown */}
          <DropdownMenuPrimitive.Root>
            <DropdownMenuPrimitive.Trigger asChild>
              <button
                type="button"
                aria-label="Filter status publikasi"
                className={cn(
                  'inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:outline-none',
                  statusFilter !== 'all'
                    ? 'border-primary/45 bg-primary/14 text-white'
                    : 'border-line bg-card text-zinc-200 hover:border-white/20 hover:text-white'
                )}
              >
                <span
                  className={cn(
                    'size-2 shrink-0 rounded-full',
                    statusFilter === 'published'
                      ? 'bg-emerald-400'
                      : statusFilter === 'draft'
                        ? 'bg-amber-400'
                        : 'bg-indigo-400'
                  )}
                />
                <span>
                  {statusFilter === 'published'
                    ? 'Published'
                    : statusFilter === 'draft'
                      ? 'Draft'
                      : 'Status'}
                </span>
                <ChevronDown className="size-3.5 text-zinc-400" />
              </button>
            </DropdownMenuPrimitive.Trigger>
            <DropdownMenuPrimitive.Portal>
              <DropdownMenuPrimitive.Content
                side="bottom"
                align="start"
                sideOffset={6}
                collisionPadding={12}
                className="z-50 w-44 rounded-xl border border-line bg-card/98 p-1.5 text-zinc-100 shadow-2xl backdrop-blur-xl focus:outline-none"
              >
                {statusOptions.map((opt) => {
                  const selected = statusFilter === opt.value;
                  return (
                    <DropdownMenuPrimitive.Item
                      key={opt.value}
                      onSelect={() => {
                        setStatusFilter(opt.value);
                        setPage(1);
                      }}
                      className={cn(
                        'flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors focus:outline-none',
                        selected
                          ? 'bg-primary/18 text-white'
                          : 'text-zinc-300 hover:bg-white/8 hover:text-white focus:bg-white/8'
                      )}
                    >
                      <span className="inline-flex items-center gap-2">
                        <span className={cn('size-2 shrink-0 rounded-full', opt.dotClass)} />
                        <span>{opt.label}</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        {typeof opt.count === 'number' ? (
                          <span className="font-mono text-[10px] text-zinc-400">{opt.count}</span>
                        ) : null}
                        {selected ? <Check className="size-3.5 text-indigo-300" /> : null}
                      </span>
                    </DropdownMenuPrimitive.Item>
                  );
                })}
              </DropdownMenuPrimitive.Content>
            </DropdownMenuPrimitive.Portal>
          </DropdownMenuPrimitive.Root>

          {/* Highlight Filter Dropdown: Featured / Trending */}
          <DropdownMenuPrimitive.Root>
            <DropdownMenuPrimitive.Trigger asChild>
              <button
                type="button"
                aria-label="Filter Featured atau Trending"
                className={cn(
                  'inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:outline-none',
                  highlightFilter === 'featured'
                    ? 'border-amber-400/45 bg-amber-500/14 text-amber-100'
                    : highlightFilter !== 'all'
                      ? 'border-primary/45 bg-primary/14 text-white'
                      : 'border-line bg-card text-zinc-200 hover:border-white/20 hover:text-white'
                )}
              >
                {highlightFilter === 'trending' ? (
                  <Flame className="size-3.5 text-indigo-300" />
                ) : (
                  <Sparkles
                    className={cn(
                      'size-3.5',
                      highlightFilter === 'featured' || highlightFilter === 'both'
                        ? 'text-amber-300'
                        : 'text-zinc-400'
                    )}
                  />
                )}
                <span>
                  {highlightFilter === 'featured'
                    ? typeof displayStats?.totalFeatured === 'number'
                      ? `Featured (${displayStats.totalFeatured}/${featuredLimit})`
                      : 'Featured'
                    : highlightFilter === 'trending'
                      ? typeof displayStats?.totalTrending === 'number'
                        ? `Trending (${displayStats.totalTrending}/${trendingLimit})`
                        : 'Trending'
                      : highlightFilter === 'both'
                        ? 'Featured & Trending'
                        : 'Sorotan'}
                </span>
                <ChevronDown className="size-3.5 text-zinc-400" />
              </button>
            </DropdownMenuPrimitive.Trigger>
            <DropdownMenuPrimitive.Portal>
              <DropdownMenuPrimitive.Content
                side="bottom"
                align="start"
                sideOffset={6}
                collisionPadding={12}
                className="z-50 w-56 rounded-xl border border-line bg-card/98 p-1.5 text-zinc-100 shadow-2xl backdrop-blur-xl focus:outline-none"
              >
                {highlightOptions.map((opt) => {
                  const Icon = opt.icon;
                  const selected = highlightFilter === opt.value;
                  return (
                    <DropdownMenuPrimitive.Item
                      key={opt.value}
                      onSelect={() => {
                        setHighlightFilter(opt.value);
                        setPage(1);
                      }}
                      className={cn(
                        'flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors focus:outline-none',
                        selected
                          ? 'bg-primary/18 text-white'
                          : 'text-zinc-300 hover:bg-white/8 hover:text-white focus:bg-white/8'
                      )}
                    >
                      <span className="inline-flex items-center gap-2">
                        <Icon className={cn('size-3.5 shrink-0', opt.iconClass)} />
                        <span>{opt.label}</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        {opt.countLabel ? (
                          <span className="font-mono text-[10px] text-zinc-400">
                            {opt.countLabel}
                          </span>
                        ) : null}
                        {selected ? <Check className="size-3.5 text-indigo-300" /> : null}
                      </span>
                    </DropdownMenuPrimitive.Item>
                  );
                })}
              </DropdownMenuPrimitive.Content>
            </DropdownMenuPrimitive.Portal>
          </DropdownMenuPrimitive.Root>

          {/* Language Filter Dropdown */}
          <DropdownMenuPrimitive.Root>
            <DropdownMenuPrimitive.Trigger asChild>
              <button
                type="button"
                aria-label="Filter bahasa asli konten"
                className={cn(
                  'inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:outline-none',
                  languageFilter !== 'all'
                    ? 'border-primary/45 bg-primary/14 text-white'
                    : 'border-line bg-card text-zinc-200 hover:border-white/20 hover:text-white'
                )}
              >
                <Globe
                  className={cn(
                    'size-3.5',
                    languageFilter !== 'all' ? 'text-indigo-300' : 'text-zinc-400'
                  )}
                />
                <span>
                  {languageFilter === 'all'
                    ? 'Bahasa'
                    : languageFilter === 'unknown'
                      ? 'Tanpa Bahasa'
                      : `${formatLanguageLabel(languageFilter)} (${languageFilter.toUpperCase()})`}
                </span>
                <ChevronDown className="size-3.5 text-zinc-400" />
              </button>
            </DropdownMenuPrimitive.Trigger>
            <DropdownMenuPrimitive.Portal>
              <DropdownMenuPrimitive.Content
                side="bottom"
                align="start"
                sideOffset={6}
                collisionPadding={12}
                className="z-50 max-h-72 w-56 overflow-y-auto rounded-xl border border-line bg-card/98 p-1.5 text-zinc-100 shadow-2xl backdrop-blur-xl focus:outline-none"
              >
                {languageOptions.map((opt) => {
                  const selected = languageFilter === opt.value;
                  return (
                    <DropdownMenuPrimitive.Item
                      key={opt.value}
                      onSelect={() => {
                        setLanguageFilter(opt.value);
                        setPage(1);
                      }}
                      className={cn(
                        'flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors focus:outline-none',
                        selected
                          ? 'bg-primary/18 text-white'
                          : 'text-zinc-300 hover:bg-white/8 hover:text-white focus:bg-white/8'
                      )}
                    >
                      <span className="inline-flex min-w-0 items-center gap-2">
                        <span className="truncate">{opt.label}</span>
                        {opt.codeTag ? (
                          <span className="rounded bg-white/8 px-1 py-0.5 font-mono text-[9px] text-zinc-400">
                            {opt.codeTag}
                          </span>
                        ) : null}
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1.5">
                        {typeof opt.count === 'number' ? (
                          <span className="font-mono text-[10px] text-zinc-400">{opt.count}</span>
                        ) : null}
                        {selected ? <Check className="size-3.5 text-indigo-300" /> : null}
                      </span>
                    </DropdownMenuPrimitive.Item>
                  );
                })}
              </DropdownMenuPrimitive.Content>
            </DropdownMenuPrimitive.Portal>
          </DropdownMenuPrimitive.Root>

          {/* Sort Dropdown */}
          <DropdownMenuPrimitive.Root>
            <DropdownMenuPrimitive.Trigger asChild>
              <button
                type="button"
                aria-label="Urutkan daftar konten"
                className={cn(
                  'inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:outline-none',
                  sortBy !== 'updated_desc'
                    ? 'border-primary/45 bg-primary/14 text-white'
                    : 'border-line bg-card text-zinc-200 hover:border-white/20 hover:text-white'
                )}
              >
                <ArrowUpDown
                  className={cn(
                    'size-3.5',
                    sortBy !== 'updated_desc' ? 'text-indigo-300' : 'text-zinc-400'
                  )}
                />
                <span className="hidden sm:inline">{selectedSortOption.label}</span>
                <span className="sm:hidden">{selectedSortOption.shortLabel}</span>
                <ChevronDown className="size-3.5 text-zinc-400" />
              </button>
            </DropdownMenuPrimitive.Trigger>
            <DropdownMenuPrimitive.Portal>
              <DropdownMenuPrimitive.Content
                side="bottom"
                align="start"
                sideOffset={6}
                collisionPadding={12}
                className="z-50 w-52 rounded-xl border border-line bg-card/98 p-1.5 text-zinc-100 shadow-2xl backdrop-blur-xl focus:outline-none"
              >
                {ADMIN_SORT_OPTIONS.map((opt) => {
                  const selected = sortBy === opt.value;
                  return (
                    <DropdownMenuPrimitive.Item
                      key={opt.value}
                      onSelect={() => {
                        setSortBy(opt.value);
                        setPage(1);
                      }}
                      className={cn(
                        'flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors focus:outline-none',
                        selected
                          ? 'bg-primary/18 text-white'
                          : 'text-zinc-300 hover:bg-white/8 hover:text-white focus:bg-white/8'
                      )}
                    >
                      <span>{opt.label}</span>
                      {selected ? <Check className="size-3.5 text-indigo-300" /> : null}
                    </DropdownMenuPrimitive.Item>
                  );
                })}
              </DropdownMenuPrimitive.Content>
            </DropdownMenuPrimitive.Portal>
          </DropdownMenuPrimitive.Root>

          {hasActiveFilters ? (
            <button
              type="button"
              onClick={resetAllFilters}
              className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-xl border border-line bg-transparent px-2.5 text-xs font-medium text-zinc-400 transition-colors hover:border-white/20 hover:bg-white/6 hover:text-white"
            >
              <X className="size-3.5" />
              <span>Reset</span>
            </button>
          ) : null}
        </div>

        {/* Active Filter & Result Counter Bar (fixed h-5 slot prevents ~24px shift on load) */}
        <div className="flex h-5 items-center justify-between text-xs text-muted-foreground">
          {postsQuery.isLoading ? (
            <span
              aria-hidden="true"
              className="inline-block h-3.5 w-44 animate-pulse rounded bg-white/10"
            />
          ) : totalItems > 0 ? (
            <span>
              Menampilkan <strong className="font-mono text-zinc-200">{rangeStart}</strong>–
              <strong className="font-mono text-zinc-200">{rangeEnd}</strong> dari{' '}
              <strong className="font-mono text-zinc-200">{totalItems}</strong> konten
            </span>
          ) : (
            <span className="text-zinc-500">Menampilkan 0 konten</span>
          )}
          {!postsQuery.isLoading && postsQuery.isFetching ? (
            <span className="inline-flex items-center gap-1.5 text-indigo-300">
              <Loader2 className="size-3.5 animate-spin" />
              Memperbarui...
            </span>
          ) : null}
        </div>
      </section>

      {/* Content List / Grid */}
      {postsQuery.isLoading ? (
        viewMode === 'grid' ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="overflow-hidden rounded-2xl border border-line bg-card">
                <div className="aspect-[2/3] w-full skeleton-block" />
                <div className="space-y-2 p-3">
                  <div className="h-3.5 w-3/4 skeleton-block rounded" />
                  <div className="h-3 w-1/2 skeleton-block rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-22 skeleton-block rounded-2xl border border-line" />
            ))}
          </div>
        )
      ) : posts.length === 0 ? (
        <div className="rounded-2xl border border-line bg-card p-10 text-center sm:p-14">
          <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl bg-elevated text-indigo-400">
            {categoryTab === 'tv' ? (
              <Tv className="size-5" />
            ) : categoryTab === 'movie' ? (
              <Film className="size-5" />
            ) : (
              <Layers className="size-5" />
            )}
          </div>
          <p className="text-base font-medium text-white">
            {hasActiveFilters
              ? 'Tidak ada konten yang cocok dengan filter saat ini'
              : 'Belum ada konten di katalog D1'}
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-zinc-400 sm:text-sm">
            {hasActiveFilters
              ? 'Coba ubah tab kategori, filter status/sorotan/bahasa, atau kata kunci pencarian.'
              : 'Klik "Tambah Konten" untuk menarik metadata film atau serial TV dari TMDB secara otomatis.'}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            {hasActiveFilters ? (
              <Button type="button" variant="glass" size="sm" onClick={resetAllFilters}>
                Reset Filter
              </Button>
            ) : null}
            <Button type="button" size="sm" onClick={openCreateModal}>
              <Plus className="size-4" />
              Tambah Konten
            </Button>
          </div>
        </div>
      ) : viewMode === 'grid' ? (
        /* ───────── GRID VIEW MODE ───────── */
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-6">
          {posts.map((post) => {
            const isScheduled = post.status === 'published' && post.published_at > nowIso;
            const watchUrl = `/watch/${post.media_type}/${post.tmdb_id}?post=${encodeURIComponent(post.slug)}`;
            const releaseType = post.release_type || 'WEB-DL';

            return (
              <article
                key={post.id}
                className="group flex flex-col overflow-hidden rounded-2xl border border-line bg-card transition-colors hover:border-white/20"
              >
                <div className="relative aspect-[2/3] w-full overflow-hidden bg-elevated">
                  <PosterImage
                    src={post.thumbnail_url}
                    alt={post.title}
                    className="transition-transform duration-300 group-hover:scale-105"
                  />

                  {/* Top-Left: Status */}
                  <div className="absolute top-2 left-2 z-10">
                    {post.status === 'draft' ? (
                      <Badge variant="amber">Draft</Badge>
                    ) : isScheduled ? (
                      <Badge variant="sky">
                        <CalendarClock className="size-2.5" />
                        Jadwal
                      </Badge>
                    ) : (
                      <Badge variant="emerald">Live</Badge>
                    )}
                  </div>

                  {/* Top-Right: Media Type */}
                  <div className="absolute top-2 right-2 z-10">
                    <Badge variant="glass">{post.media_type === 'tv' ? 'TV' : 'Movie'}</Badge>
                  </div>

                  {/* Bottom Gradient + Highlights */}
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-1 bg-linear-to-t from-black/90 via-black/40 to-transparent p-2 pt-8">
                    <div className="flex items-center gap-1">
                      {post.is_featured ? (
                        <span
                          title="Featured Hero"
                          className="flex size-5 items-center justify-center rounded bg-amber-500/25 text-amber-300 ring-1 ring-amber-400/40"
                        >
                          <Sparkles className="size-3" />
                        </span>
                      ) : null}
                      {post.is_trending ? (
                        <span
                          title="Trending"
                          className="flex size-5 items-center justify-center rounded bg-primary/30 text-indigo-200 ring-1 ring-primary/50"
                        >
                          <Flame className="size-3" />
                        </span>
                      ) : null}
                    </div>

                    {typeof post.vote_average === 'number' && post.vote_average > 0 ? (
                      <span className="inline-flex items-center gap-0.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-medium text-zinc-100">
                        <Star className="size-2.5 fill-amber-400 text-amber-400" />
                        {post.vote_average.toFixed(1)}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-1 flex-col justify-between gap-2.5 p-3">
                  <div className="space-y-1.5">
                    <h3
                      className="line-clamp-2 text-xs leading-snug font-semibold text-white sm:text-sm"
                      title={post.title}
                    >
                      {post.title}
                    </h3>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-400">
                      {post.release_year ? (
                        <span className="font-mono">{post.release_year}</span>
                      ) : null}
                      {post.original_language ? (
                        <span
                          title={`Bahasa: ${formatLanguageLabel(post.original_language)}`}
                          className="rounded-[4px] border border-line bg-elevated px-1.5 py-0.5 font-mono text-[10px] leading-none font-medium text-zinc-300 uppercase"
                        >
                          {post.original_language}
                        </span>
                      ) : null}
                      <span
                        className={cn(
                          'rounded-[4px] border px-1.5 py-0.5 font-mono text-[10px] leading-none font-medium',
                          getReleaseTypeStyle(releaseType)
                        )}
                      >
                        {releaseType}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 border-t border-line pt-2.5">
                    <Link
                      to={watchUrl}
                      title="Lihat di halaman tonton"
                      aria-label={`Lihat ${post.title}`}
                      className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-line bg-elevated text-zinc-300 transition-colors hover:border-white/25 hover:text-white"
                    >
                      <ExternalLink className="size-3.5" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => openEditModal(post)}
                      className="inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-white/12 bg-white/6 px-2 text-xs font-medium text-white transition-colors hover:border-white/25 hover:bg-white/12"
                    >
                      <Edit3 className="size-3" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingPost(post)}
                      aria-label={`Hapus ${post.title}`}
                      className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-rose-500/25 bg-rose-500/12 text-rose-300 transition-colors hover:bg-rose-500/25"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        /* ───────── LIST VIEW MODE ───────── */
        <div className="space-y-2.5">
          {posts.map((post) => {
            const isScheduled = post.status === 'published' && post.published_at > nowIso;
            const watchUrl = `/watch/${post.media_type}/${post.tmdb_id}?post=${encodeURIComponent(post.slug)}`;
            const releaseType = post.release_type || 'WEB-DL';
            const timestampMeta = getPostTimestampMeta(post);

            return (
              <article
                key={post.id}
                className="flex flex-col justify-between gap-3.5 rounded-2xl border border-line bg-card p-3.5 transition-colors hover:border-white/20 sm:flex-row sm:items-center sm:p-4"
              >
                <div className="flex min-w-0 items-start gap-3.5 sm:items-center">
                  <div className="aspect-[2/3] w-12 shrink-0 overflow-hidden rounded-xl border border-line bg-elevated sm:w-13">
                    <PosterImage src={post.thumbnail_url} alt={post.title} compact />
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <h3 className="truncate text-sm font-semibold text-white sm:text-base">
                        {post.title}
                      </h3>
                      {post.release_year ? (
                        <span className="font-mono text-xs text-zinc-400">
                          ({post.release_year})
                        </span>
                      ) : null}
                      {typeof post.vote_average === 'number' && post.vote_average > 0 ? (
                        <span className="inline-flex items-center gap-0.5 font-mono text-xs text-amber-300">
                          <Star className="size-3 fill-amber-400 text-amber-400" />
                          {post.vote_average.toFixed(1)}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="muted">
                        {post.media_type === 'tv' ? (
                          <>
                            <Tv className="size-2.5" /> TV
                          </>
                        ) : (
                          <>
                            <Film className="size-2.5" /> Movie
                          </>
                        )}
                      </Badge>

                      <span
                        className={cn(
                          'inline-flex items-center rounded-[4px] border px-1.5 py-1 font-mono text-[10px] leading-none font-medium tracking-wider uppercase',
                          getReleaseTypeStyle(releaseType)
                        )}
                      >
                        {releaseType}
                      </span>

                      {post.media_type === 'tv' && post.series_status ? (
                        <Badge variant="sky">{post.series_status}</Badge>
                      ) : null}

                      {post.status === 'draft' ? (
                        <Badge variant="amber">Draft</Badge>
                      ) : isScheduled ? (
                        <Badge variant="sky">
                          <CalendarClock className="size-2.5" />
                          Terjadwal
                        </Badge>
                      ) : (
                        <Badge variant="emerald">
                          <CheckCircle2 className="size-2.5" />
                          Published
                        </Badge>
                      )}

                      {post.original_language ? (
                        <Badge
                          variant="muted"
                          title={`Bahasa: ${formatLanguageLabel(post.original_language)}`}
                          className="uppercase"
                        >
                          <Globe className="size-2.5" />
                          {post.original_language}
                        </Badge>
                      ) : null}

                      {post.is_featured ? <Badge variant="amber">Featured</Badge> : null}
                      {post.is_trending ? <Badge variant="violet">Trending</Badge> : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-400">
                      <span className="font-mono">TMDB #{post.tmdb_id}</span>
                      <span>•</span>
                      <span
                        title={
                          timestampMeta.isEdited
                            ? `Dipublikasikan: ${formatFullDateTime(post.published_at)}`
                            : undefined
                        }
                        className={timestampMeta.isEdited ? 'text-indigo-200/90' : undefined}
                      >
                        {timestampMeta.isEdited ? 'Edited' : 'Publish'}:{' '}
                        {formatFullDateTime(timestampMeta.timestamp)}
                      </span>
                      {post.markdown_content ? (
                        <>
                          <span>•</span>
                          <span className="text-indigo-300">Markdown Kustom</span>
                        </>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line pt-2.5 sm:border-0 sm:pt-0">
                  <Button asChild variant="ghost" size="sm">
                    <Link to={watchUrl}>
                      <ExternalLink className="size-3.5" />
                      Lihat
                    </Link>
                  </Button>
                  <Button
                    type="button"
                    variant="glass"
                    size="sm"
                    onClick={() => openEditModal(post)}
                  >
                    <Edit3 className="size-3.5" />
                    Edit
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    size="icon"
                    className="size-8"
                    onClick={() => setDeletingPost(post)}
                    aria-label={`Hapus ${post.title}`}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Pagination Controls */}
      {totalPages > 1 ? (
        <PaginationBar
          page={safePage}
          totalPages={totalPages}
          onPageChange={setPage}
          ariaLabel="Navigasi halaman daftar konten CMS"
        />
      ) : null}

      {/* Post Editor Modal */}
      <PostFormDialog
        open={editorOpen}
        onOpenChange={setEditorOpen}
        editingPost={editingPost}
        pendingDraft={pendingDraft}
        s3Enabled={s3Enabled}
        s3Configured={s3Configured}
        s3Reachable={s3Reachable}
        s3DefaultBucket={s3DefaultBucket}
        s3Buckets={s3Buckets}
        s3UploadPrefix={s3UploadPrefix}
        s3Endpoint={s3Endpoint}
        gdriveConnected={gdriveConnected}
        gdriveCanUpload={gdriveCanUpload}
        gdriveAccountEmail={gdriveAccountEmail}
        vpsConfigured={vpsConfigured}
        vpsReachable={vpsReachable}
        vpsBaseUrl={vpsBaseUrl}
        subsourceConfigured={subsourceConfigured}
        onSaved={() => {
          void queryClient.invalidateQueries({ queryKey: ['admin-posts'] });
          void queryClient.invalidateQueries({ queryKey: ['home-feed'] });
          void queryClient.invalidateQueries({ queryKey: ['public-posts'] });
          void queryClient.invalidateQueries({ queryKey: ['catalog-cms'] });
          void queryClient.invalidateQueries({ queryKey: ['community-requests'] });
        }}
      />

      {/* Delete Confirmation Modal */}
      <Dialog
        open={Boolean(deletingPost)}
        onOpenChange={(open) => {
          if (!open && !deletePending) setDeletingPost(null);
        }}
      >
        <DialogContent className="max-w-sm">
          {deletingPost ? (
            <>
              <DialogHeader>
                <DialogTitle>Hapus Konten Katalog?</DialogTitle>
                <DialogDescription>
                  Tindakan ini akan menghapus konten dan seluruh tautan episodenya secara permanen
                  dari database D1.
                </DialogDescription>
              </DialogHeader>

              <div className="flex items-center gap-3 rounded-xl border border-line bg-elevated p-3">
                <div className="aspect-[2/3] w-11 shrink-0 overflow-hidden rounded-lg bg-card">
                  <PosterImage src={deletingPost.thumbnail_url} alt={deletingPost.title} compact />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-white">{deletingPost.title}</p>
                  <p className="mt-0.5 font-mono text-xs text-zinc-400">
                    {deletingPost.media_type.toUpperCase()} • TMDB #{deletingPost.tmdb_id}
                  </p>
                </div>
              </div>

              <div className="mt-4 flex justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={deletePending}
                  onClick={() => setDeletingPost(null)}
                >
                  Batal
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={deletePending}
                  onClick={() => void handleConfirmDelete()}
                >
                  {deletePending ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="size-3.5" />
                  )}
                  {deletePending ? 'Menghapus...' : 'Ya, Hapus'}
                </Button>
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Global D1 Settings Modal (Bottom Sheet on mobile, Centered Modal on desktop) */}
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent mobileSheet className="gap-0 p-0 sm:max-w-lg">
          <DialogHeader className="mb-0 shrink-0 border-b border-line px-4 pt-2 pr-12 pb-3.5 sm:px-5 sm:py-4 sm:pr-12">
            <DialogTitle className="text-base sm:text-lg">Pengaturan Global CMS (D1)</DialogTitle>
            <DialogDescription className="text-xs sm:text-sm">
              Konfigurasi ini disimpan terpusat di database Cloudflare D1 agar langsung aktif di
              semua perangkat dan browser pengunjung.
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 space-y-4 overflow-y-auto px-4 pt-4 pb-8 sm:space-y-5 sm:px-5 sm:pt-4 sm:pb-8">
            {/* Compact Google Drive Quick Auth inside Settings Modal */}
            <GoogleDriveAuthCard
              status={gdriveStatusQuery.data}
              isLoading={gdriveStatusQuery.isLoading}
              onStatusChange={() => {
                void queryClient.invalidateQueries({ queryKey: ['admin-gdrive-status'] });
              }}
            />

            {/* Compact VPS Media Backend (FastAPI) Settings inside Settings Modal */}
            <VpsBackendSettingsCard
              status={vpsStatusQuery.data}
              isLoading={vpsStatusQuery.isLoading}
              onStatusChange={() => {
                void queryClient.invalidateQueries({ queryKey: ['admin-vps-status'] });
              }}
            />

            {/* Compact S3 Bucket Storage Settings inside Settings Modal */}
            <S3BucketSettingsCard
              status={s3StatusQuery.data}
              isLoading={s3StatusQuery.isLoading}
              onStatusChange={() => {
                void queryClient.invalidateQueries({ queryKey: ['admin-s3-status'] });
                void queryClient.invalidateQueries({ queryKey: ['capabilities'] });
              }}
            />

            {/* Compact SubSource Online Subtitle API Settings inside Settings Modal */}
            <SubSourceSettingsCard
              status={subsourceStatusQuery.data}
              isLoading={subsourceStatusQuery.isLoading}
              onStatusChange={() => {
                void queryClient.invalidateQueries({ queryKey: ['admin-subsource-status'] });
              }}
            />

            <div className="h-px bg-line" />

            <form id="cms-global-settings-form" onSubmit={handleSaveTmdbKey} className="space-y-4">
              {tmdbKeyError ? (
                <div className="rounded-xl border border-rose-500/35 bg-rose-500/15 px-3.5 py-2 text-xs text-rose-200">
                  {tmdbKeyError}
                </div>
              ) : null}
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  TMDB API Key (v3 / Bearer Token v4)
                </label>
                <Input
                  value={tmdbKeyInput}
                  onChange={(e) => setTmdbKeyInput(e.target.value)}
                  placeholder="Masukkan API Key v3 atau Bearer Token v4..."
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Video Source Worker URL (Opsional)
                </label>
                <Input
                  value={videoWorkerUrlInput}
                  onChange={(e) => setVideoWorkerUrlInput(e.target.value)}
                  placeholder="https://levistream-source.storage03.workers.dev"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  URL Donasi (Opsional)
                </label>
                <Input
                  type="url"
                  value={donationUrlInput}
                  onChange={(e) => setDonationUrlInput(e.target.value)}
                  placeholder="https://saweria.co/username atau https://trakteer.id/username"
                />
                <p className="mt-1 text-[11px] text-zinc-400">
                  Mendukung tautan Saweria, Trakteer, Ko-fi, QRIS, atau halaman donasi lainnya.
                </p>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Catatan / Info Donasi (Opsional)
                </label>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={donationNoteInput}
                  onChange={(e) => setDonationNoteInput(e.target.value)}
                  placeholder="Dukung operasional server LeviStream atau masukkan info rekening / e-wallet..."
                  className="w-full rounded-xl border border-line bg-elevated px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-primary/60 focus:outline-none"
                />
              </div>
            </form>
          </div>

          <div className="relative z-10 flex shrink-0 items-center justify-end gap-2.5 border-t border-white/10 bg-card/88 px-4 pt-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] backdrop-blur-xl sm:px-5 sm:py-3.5">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 -top-6 h-6 bg-linear-to-t from-card via-card/70 to-transparent"
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={savingTmdbKey}
              onClick={() => setSettingsOpen(false)}
              className="h-9 px-4"
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="cms-global-settings-form"
              size="sm"
              disabled={savingTmdbKey}
              className="h-9 px-5"
            >
              {savingTmdbKey ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </main>
  );
}
