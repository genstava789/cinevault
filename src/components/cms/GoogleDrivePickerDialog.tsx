import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  ChevronRight,
  Film,
  Folder,
  HardDrive,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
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
import { browseGoogleDriveFiles } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { GoogleDriveFolderItem, GoogleDriveVideoItem } from '@/types/media';

interface GoogleDrivePickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targetLabel?: string;
  accountEmail?: string | null;
  onSelectVideo: (video: GoogleDriveVideoItem) => void;
}

interface FolderBreadcrumb {
  id: string;
  name: string;
}

function formatFileSize(bytes: number | null): string {
  if (!bytes || bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(2)} ${units[idx]}`;
}

function formatDuration(durationMillis: number | null): string | null {
  if (!durationMillis || durationMillis <= 0) return null;
  const totalSeconds = Math.floor(durationMillis / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (hours > 0) return `${hours}j ${minutes}m`;
  if (minutes > 0) return `${minutes}m`;
  return `${totalSeconds}d`;
}

export function GoogleDrivePickerDialog({
  open,
  onOpenChange,
  targetLabel = 'URL Video',
  accountEmail,
  onSelectVideo,
}: GoogleDrivePickerDialogProps) {
  const [source, setSource] = useState<'my-drive' | 'shared'>('my-drive');
  const [breadcrumbs, setBreadcrumbs] = useState<FolderBreadcrumb[]>([
    { id: 'root', name: 'Drive Saya' },
  ]);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [extraState, setExtraState] = useState<{
    scopeKey: string;
    folders: GoogleDriveFolderItem[];
    videos: GoogleDriveVideoItem[];
    nextPageToken: string | null;
  } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [manualError, setManualError] = useState<string | null>(null);

  const currentFolder = breadcrumbs[breadcrumbs.length - 1] ?? { id: 'root', name: 'Drive Saya' };
  const scopeKey = `${source}:${currentFolder.id}:${debouncedSearch}`;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 280);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const browseQuery = useQuery({
    queryKey: ['admin-gdrive-files', source, currentFolder.id, debouncedSearch],
    queryFn: () =>
      browseGoogleDriveFiles({
        folderId: currentFolder.id,
        source,
        q: debouncedSearch || undefined,
      }),
    enabled: open,
    staleTime: 30_000,
    retry: false,
  });

  const matchingExtra = extraState?.scopeKey === scopeKey ? extraState : null;
  const folders = [...(browseQuery.data?.folders ?? []), ...(matchingExtra?.folders ?? [])];
  const videos = [...(browseQuery.data?.videos ?? []), ...(matchingExtra?.videos ?? [])];
  const nextPageToken =
    matchingExtra !== null ? matchingExtra.nextPageToken : (browseQuery.data?.nextPageToken ?? null);

  const errorMessage =
    manualError ||
    (browseQuery.error instanceof Error
      ? browseQuery.error.message
      : browseQuery.isError
        ? 'Gagal memuat isi Google Drive.'
        : null);

  const handleLoadMore = async () => {
    if (!nextPageToken || loadingMore) return;
    setLoadingMore(true);
    setManualError(null);
    try {
      const res = await browseGoogleDriveFiles({
        folderId: currentFolder.id,
        source,
        q: debouncedSearch || undefined,
        pageToken: nextPageToken,
      });
      setExtraState((prev) => ({
        scopeKey,
        folders: [...(prev?.scopeKey === scopeKey ? prev.folders : []), ...res.folders],
        videos: [...(prev?.scopeKey === scopeKey ? prev.videos : []), ...res.videos],
        nextPageToken: res.nextPageToken,
      }));
    } catch (err) {
      setManualError(err instanceof Error ? err.message : 'Gagal memuat halaman berikutnya.');
    } finally {
      setLoadingMore(false);
    }
  };

  const handleRefresh = () => {
    setManualError(null);
    setExtraState(null);
    void browseQuery.refetch();
  };

  const handleSwitchSource = (nextSource: 'my-drive' | 'shared') => {
    if (nextSource === source) return;
    setSource(nextSource);
    setSearchInput('');
    setDebouncedSearch('');
    setManualError(null);
    setExtraState(null);
    setBreadcrumbs([
      { id: 'root', name: nextSource === 'shared' ? 'Dibagikan dengan Saya' : 'Drive Saya' },
    ]);
  };

  const handleOpenFolder = (folder: GoogleDriveFolderItem) => {
    setSearchInput('');
    setDebouncedSearch('');
    setManualError(null);
    setExtraState(null);
    setBreadcrumbs((prev) => [...prev, { id: folder.id, name: folder.name }]);
  };

  const handleJumpBreadcrumb = (index: number) => {
    setManualError(null);
    setExtraState(null);
    setBreadcrumbs((prev) => prev.slice(0, index + 1));
  };

  const handleChooseVideo = (video: GoogleDriveVideoItem) => {
    // Defense-in-depth client-side extension check matching server validation
    if (video.extension !== 'mp4' && video.extension !== 'mkv') {
      setManualError('Hanya format video .mp4 dan .mkv yang diizinkan.');
      return;
    }
    onSelectVideo(video);
    onOpenChange(false);
  };

  const isLoading = browseQuery.isPending;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85dvh] max-w-xl flex-col gap-0 overflow-hidden p-0">
        {/* Header */}
        <DialogHeader className="mb-0 shrink-0 border-b border-line px-4 py-3.5 pr-12 sm:px-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-primary/15 text-indigo-300 ring-1 ring-primary/35">
              <HardDrive className="size-4" />
            </span>
            <DialogTitle className="text-sm font-semibold sm:text-base">
              Upload from Google Drive
            </DialogTitle>
            <Badge variant="emerald">
              <ShieldCheck className="size-2.5" />
              MP4 &amp; MKV Only
            </Badge>
          </div>
          <DialogDescription className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
            <span>Target: {targetLabel}</span>
            {accountEmail ? (
              <>
                <span className="text-zinc-600">•</span>
                <span className="font-mono text-[11px] text-zinc-300">{accountEmail}</span>
              </>
            ) : null}
          </DialogDescription>
        </DialogHeader>

        {/* Source Switcher + Search + Breadcrumbs */}
        <div className="shrink-0 space-y-2.5 border-b border-line bg-elevated/40 px-4 py-3 sm:px-5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="inline-flex w-fit shrink-0 items-center rounded-xl border border-line bg-card p-0.5">
              <button
                type="button"
                onClick={() => handleSwitchSource('my-drive')}
                className={cn(
                  'inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors',
                  source === 'my-drive'
                    ? 'bg-primary-strong text-white'
                    : 'text-zinc-400 hover:text-white'
                )}
              >
                <HardDrive className="size-3" />
                Drive Saya
              </button>
              <button
                type="button"
                onClick={() => handleSwitchSource('shared')}
                className={cn(
                  'inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors',
                  source === 'shared'
                    ? 'bg-primary-strong text-white'
                    : 'text-zinc-400 hover:text-white'
                )}
              >
                <Users className="size-3" />
                Dibagikan
              </button>
            </div>

            <div className="flex flex-1 items-center gap-1.5">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-zinc-500" />
                <Input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Cari file .mp4 atau .mkv..."
                  className="h-8.5 pr-7 pl-8 text-xs"
                />
                {searchInput ? (
                  <button
                    type="button"
                    onClick={() => setSearchInput('')}
                    aria-label="Hapus pencarian"
                    className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-zinc-400 hover:text-white"
                  >
                    <X className="size-3.5" />
                  </button>
                ) : null}
              </div>

              <button
                type="button"
                onClick={handleRefresh}
                disabled={browseQuery.isFetching}
                aria-label="Muat ulang folder Drive"
                className="flex size-8.5 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-line bg-card text-zinc-300 transition-colors hover:border-white/25 hover:text-white disabled:opacity-50"
              >
                <RefreshCw className={cn('size-3.5', browseQuery.isFetching && 'animate-spin')} />
              </button>
            </div>
          </div>

          {/* Breadcrumbs */}
          {!debouncedSearch ? (
            <div className="scrollbar-none flex items-center gap-1 overflow-x-auto text-xs">
              {breadcrumbs.length > 1 ? (
                <button
                  type="button"
                  onClick={() => handleJumpBreadcrumb(breadcrumbs.length - 2)}
                  aria-label="Kembali ke folder sebelumnya"
                  className="mr-1 inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md border border-line bg-card text-zinc-300 hover:border-white/25 hover:text-white"
                >
                  <ArrowLeft className="size-3" />
                </button>
              ) : null}
              {breadcrumbs.map((crumb, idx) => {
                const isLast = idx === breadcrumbs.length - 1;
                return (
                  <div key={`${crumb.id}-${idx}`} className="flex shrink-0 items-center gap-1">
                    {idx > 0 ? <ChevronRight className="size-3 text-zinc-600" /> : null}
                    <button
                      type="button"
                      disabled={isLast}
                      onClick={() => handleJumpBreadcrumb(idx)}
                      className={cn(
                        'max-w-[140px] truncate rounded-md px-1.5 py-0.5 text-xs transition-colors',
                        isLast
                          ? 'font-medium text-white'
                          : 'cursor-pointer text-zinc-400 hover:bg-white/6 hover:text-white'
                      )}
                    >
                      {crumb.name}
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-[11px] text-zinc-400">
              Menampilkan hasil pencarian{' '}
              <strong className="text-zinc-200">{debouncedSearch}</strong> (hanya folder &amp; video
              MP4/MKV)
            </p>
          )}
        </div>

        {/* File & Folder List */}
        <div className="min-h-[260px] flex-1 overflow-y-auto px-4 py-3 sm:px-5">
          {errorMessage ? (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/12 p-4 text-center">
              <p className="text-xs text-rose-200">{errorMessage}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleRefresh}
                className="mt-3 h-8 text-xs"
              >
                <RefreshCw className="size-3" />
                Coba Lagi
              </Button>
            </div>
          ) : isLoading ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-xs text-zinc-400">
              <Loader2 className="size-5 animate-spin text-primary" />
              <span>Memuat isi Google Drive...</span>
            </div>
          ) : folders.length === 0 && videos.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-line py-12 text-center">
              <Film className="mx-auto mb-2 size-6 text-zinc-600" />
              <p className="text-xs font-medium text-zinc-300">
                Tidak ditemukan folder atau file video MP4/MKV
              </p>
              <p className="mt-1 text-[11px] text-zinc-500">
                Hanya format video .mp4 dan .mkv yang ditampilkan demi keamanan.
              </p>
            </div>
          ) : (
            <div className="space-y-1.5">
              {/* Folders */}
              {folders.map((folder) => (
                <button
                  key={folder.id}
                  type="button"
                  onClick={() => handleOpenFolder(folder)}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-line bg-elevated/45 px-3 py-2.5 text-left transition-colors hover:border-white/20 hover:bg-elevated"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/12 text-amber-300">
                      <Folder className="size-4" />
                    </span>
                    <span className="truncate text-xs font-medium text-zinc-100 sm:text-sm">
                      {folder.name}
                    </span>
                  </div>
                  <ChevronRight className="size-4 shrink-0 text-zinc-500" />
                </button>
              ))}

              {/* Validated MP4 & MKV Videos */}
              {videos.map((video) => {
                const durationLabel = formatDuration(video.durationMillis);
                const resolutionLabel =
                  video.width && video.height ? `${video.width}×${video.height}` : null;
                return (
                  <div
                    key={video.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-line bg-card px-3 py-2.5 transition-colors hover:border-primary/45 hover:bg-primary/6"
                  >
                    <button
                      type="button"
                      onClick={() => handleChooseVideo(video)}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
                    >
                      <span
                        className={cn(
                          'flex h-8 w-10 shrink-0 items-center justify-center rounded-lg font-mono text-[10px] font-semibold uppercase',
                          video.extension === 'mkv'
                            ? 'border border-indigo-400/35 bg-indigo-500/15 text-indigo-200'
                            : 'border border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                        )}
                      >
                        {video.extension}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p
                          className="truncate text-xs font-medium text-white sm:text-sm"
                          title={video.name}
                        >
                          {video.name}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] text-zinc-400">
                          <span>{formatFileSize(video.sizeBytes)}</span>
                          {resolutionLabel ? (
                            <>
                              <span>•</span>
                              <span>{resolutionLabel}</span>
                            </>
                          ) : null}
                          {durationLabel ? (
                            <>
                              <span>•</span>
                              <span>{durationLabel}</span>
                            </>
                          ) : null}
                        </div>
                      </div>
                    </button>

                    <Button
                      type="button"
                      size="sm"
                      variant="glass"
                      onClick={() => handleChooseVideo(video)}
                      className="h-7.5 shrink-0 px-3 text-xs"
                    >
                      Pilih
                    </Button>
                  </div>
                );
              })}

              {nextPageToken ? (
                <div className="pt-2 text-center">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={loadingMore}
                    onClick={() => void handleLoadMore()}
                    className="h-8 text-xs"
                  >
                    {loadingMore ? <Loader2 className="size-3.5 animate-spin" /> : null}
                    Muat Lebih Banyak
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-line bg-card/95 px-4 py-2.5 text-[11px] text-zinc-400 sm:px-5">
          <span>
            {folders.length} folder • {videos.length} video MP4/MKV
          </span>
          <Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            Tutup
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
