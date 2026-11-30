import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CalendarClock,
  Edit3,
  ExternalLink,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { AuthForm, type AuthModalMode } from '@/components/AuthModal';
import { PostFormDialog } from '@/components/cms/PostFormDialog';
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
import {
  deleteAdminPost,
  fetchAdminPosts,
  fetchAuthSession,
  fetchCapabilities,
  fetchPublicConfig,
  logoutAccount,
  saveAppSettings,
} from '@/lib/api';
import {
  getTmdbCredential,
  hydrateRemoteTmdbConfig,
  isTmdbConfigured,
  setTmdbCredentialOverride,
} from '@/lib/tmdb';
import { formatDisplayUsername, formatFullDateTime } from '@/lib/utils';
import type { PostRecord, PostStatus } from '@/types/media';

export function AdminPage() {
  const queryClient = useQueryClient();

  const [authMode, setAuthMode] = useState<AuthModalMode>('login');

  const [statusFilter, setStatusFilter] = useState<PostStatus | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<PostRecord | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tmdbKeyInput, setTmdbKeyInput] = useState(getTmdbCredential());
  const [videoWorkerUrlInput, setVideoWorkerUrlInput] = useState('');
  const [savingTmdbKey, setSavingTmdbKey] = useState(false);
  const [tmdbKeyError, setTmdbKeyError] = useState<string | null>(null);
  const [nowIso] = useState(() => new Date().toISOString());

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
    queryKey: ['admin-posts', statusFilter, searchQuery],
    queryFn: () => fetchAdminPosts({ page: 1, limit: 40, status: statusFilter, q: searchQuery }),
    enabled: isAdmin,
  });

  const handleLogout = async () => {
    await logoutAccount();
    await queryClient.invalidateQueries({ queryKey: ['auth'] });
  };

  const handleDelete = async (post: PostRecord) => {
    if (!window.confirm(`Hapus postingan "${post.title}" secara permanen?`)) return;
    await deleteAdminPost(post.id);
    await queryClient.invalidateQueries({ queryKey: ['admin-posts'] });
    await queryClient.invalidateQueries({ queryKey: ['public-posts'] });
  };

  const openSettingsModal = () => {
    setTmdbKeyError(null);
    setTmdbKeyInput(fullConfigQuery.data?.tmdb_api_key || configQuery.data || getTmdbCredential());
    setVideoWorkerUrlInput(fullConfigQuery.data?.video_source_worker_url || '');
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
      });
      setTmdbCredentialOverride(saved.tmdb_api_key);
      setSettingsOpen(false);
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
      <main className="flex flex-1 items-center justify-center px-4 pt-24 md:pt-32">
        <div className="rounded-2xl px-6 py-4 text-sm text-zinc-300 glass-panel">
          Memeriksa sesi akun...
        </div>
      </main>
    );
  }

  if (!sessionUser) {
    return (
      <main className="flex flex-1 items-center justify-center px-4 pt-24 pb-12 md:pt-32">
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
      <main className="flex flex-1 items-center justify-center px-4 pt-24 pb-12 md:pt-32">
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

  const posts = postsQuery.data?.items ?? [];
  const s3Enabled = Boolean(capabilitiesQuery.data?.s3Enabled);
  const tmdbConfigured = Boolean(configQuery.data?.trim()) || isTmdbConfigured();

  return (
    <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 pt-20 pb-16 sm:px-6 md:px-10 md:pt-28 lg:px-14">
      {!tmdbConfigured ? (
        <div className="mb-6 flex flex-col items-start justify-between gap-3 rounded-2xl border-amber-500/25 p-4 glass-panel sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 rounded-xl bg-amber-500/15 p-2 text-amber-300">
              <KeyRound className="size-4" />
            </div>
            <div>
              <p className="text-sm font-medium text-white">
                Mode Katalog Fallback Aktif (TMDB API Key belum diatur)
              </p>
              <p className="text-xs text-zinc-400">
                Atur TMDB API Key melalui tombol di samping untuk menyimpannya secara global di
                database Cloudflare D1 agar aktif di semua perangkat dan browser pengunjung.
              </p>
            </div>
          </div>
          <Button type="button" variant="glass" size="sm" onClick={openSettingsModal}>
            <KeyRound className="size-3.5 text-amber-300" />
            Atur TMDB Key
          </Button>
        </div>
      ) : null}

      {/* Header */}
      <div className="mb-8 flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-medium tracking-[-0.035em] text-white sm:text-3xl">
              CMS Studio
            </h1>
            <Badge variant="emerald">D1 Serverless</Badge>
            <Badge variant={s3Enabled ? 'accent' : 'muted'}>
              {s3Enabled ? 'S3 Upload Aktif' : 'Free-Tier URL Mode'}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-zinc-400">
            Kelola postingan film/serial dengan TMDB Auto-Fill, jadwal publikasi, dan Markdown
            opsional.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="glass" size="sm" onClick={openSettingsModal}>
            <KeyRound className="size-4 text-amber-300" />
            {tmdbConfigured ? 'TMDB Key' : 'Set TMDB Key'}
          </Button>
          <Button
            type="button"
            onClick={() => {
              setEditingPost(null);
              setEditorOpen(true);
            }}
          >
            <Plus className="size-4" />
            Tambah Konten
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={handleLogout}>
            <LogOut className="size-4" />
            Keluar
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="mb-6 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="inline-flex w-fit items-center gap-1 rounded-full p-1 glass-pill">
          {(['all', 'published', 'draft'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              className={`cursor-pointer rounded-full px-3.5 py-1 text-xs font-medium capitalize transition-colors ${
                statusFilter === s ? 'bg-white/16 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              {s === 'all' ? 'Semua' : s}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-500" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter judul..."
            className="pl-9"
          />
        </div>
      </div>

      {/* Posts Table / List */}
      {postsQuery.isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-20 animate-pulse rounded-2xl bg-white/6" />
          ))}
        </div>
      ) : posts.length === 0 ? (
        <div className="rounded-2xl p-12 text-center glass-panel">
          <p className="text-base font-medium text-white">Belum ada postingan di database D1</p>
          <p className="mt-1 text-sm text-zinc-400">
            Klik &ldquo;Tambah Konten&rdquo; untuk menarik metadata film/serial dari TMDB dan
            menambahkan tautan video.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {posts.map((post) => {
            const isScheduled = post.status === 'published' && post.published_at > nowIso;
            return (
              <div
                key={post.id}
                className="flex flex-col justify-between gap-4 rounded-2xl p-4 glass-panel sm:flex-row sm:items-center"
              >
                <div className="flex items-center gap-3.5">
                  <img
                    src={post.thumbnail_url}
                    alt={post.title}
                    className="h-18 w-12 shrink-0 rounded-xl border border-line object-cover"
                  />
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="truncate text-base font-semibold text-white">{post.title}</h3>
                      <Badge variant="muted" className="uppercase">
                        {post.media_type}
                      </Badge>
                      {post.is_featured ? <Badge variant="amber">Featured</Badge> : null}
                      {post.is_trending ? <Badge variant="violet">Trending</Badge> : null}
                      {post.quality_label ? (
                        <Badge variant="accent">{post.quality_label}</Badge>
                      ) : null}
                      {post.status === 'draft' ? (
                        <Badge variant="amber">Draft</Badge>
                      ) : isScheduled ? (
                        <Badge variant="accent">
                          <CalendarClock className="size-3" />
                          Terjadwal
                        </Badge>
                      ) : (
                        <Badge variant="emerald">Published</Badge>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-400">
                      <span>TMDB #{post.tmdb_id}</span>
                      <span>Publish: {formatFullDateTime(post.published_at)}</span>
                      <span>
                        Artikel Markdown: {post.markdown_content ? 'Ada Kustom' : 'Default TMDB'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <Button asChild variant="ghost" size="sm">
                    <Link
                      to={`/watch/${post.media_type}/${post.tmdb_id}?post=${encodeURIComponent(post.slug)}`}
                    >
                      <ExternalLink className="size-3.5" />
                      Lihat
                    </Link>
                  </Button>
                  <Button
                    type="button"
                    variant="glass"
                    size="sm"
                    onClick={() => {
                      setEditingPost(post);
                      setEditorOpen(true);
                    }}
                  >
                    <Edit3 className="size-3.5" />
                    Edit
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    size="icon"
                    onClick={() => void handleDelete(post)}
                    aria-label={`Hapus ${post.title}`}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Post Editor Modal */}
      <PostFormDialog
        open={editorOpen}
        onOpenChange={setEditorOpen}
        editingPost={editingPost}
        s3Enabled={s3Enabled}
        onSaved={() => {
          void queryClient.invalidateQueries({ queryKey: ['admin-posts'] });
          void queryClient.invalidateQueries({ queryKey: ['public-posts'] });
        }}
      />

      {/* Global D1 Settings Modal */}
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Pengaturan Global CMS (D1)</DialogTitle>
            <DialogDescription>
              Konfigurasi ini disimpan terpusat di database Cloudflare D1 agar langsung aktif di
              semua perangkat dan browser pengunjung.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveTmdbKey} className="space-y-4">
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
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                disabled={savingTmdbKey}
                onClick={() => setSettingsOpen(false)}
              >
                Batal
              </Button>
              <Button type="submit" disabled={savingTmdbKey}>
                {savingTmdbKey ? 'Menyimpan...' : 'Simpan'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </main>
  );
}
