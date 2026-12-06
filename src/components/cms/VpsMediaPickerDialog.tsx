import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Cloud,
  CloudDownload,
  Download,
  Film,
  Folder,
  HardDrive,
  Link2,
  Loader2,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Square,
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
import {
  browseGoogleDriveFiles,
  browseS3Files,
  browseVpsFiles,
  cancelVpsJob,
  fetchVpsJobStatus,
  startVpsImportGdrive,
  startVpsImportS3,
  startVpsImportUrl,
} from '@/lib/api';
import { showToast } from '@/lib/uiPrompt';
import { cn } from '@/lib/utils';
import type {
  GoogleDriveFolderItem,
  GoogleDriveVideoItem,
  S3BucketItem,
  S3FolderItem,
  S3VideoItem,
  VpsJobRecord,
  VpsVideoItem,
} from '@/types/media';

interface VpsMediaPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targetLabel?: string;
  vpsReachable: boolean;
  gdriveConnected: boolean;
  s3Configured?: boolean;
  s3DefaultBucket?: string;
  s3Buckets?: S3BucketItem[];
  onJobStartedBackground?: (job: VpsJobRecord) => void;
  onSelectVideo: (video: {
    streamUrl: string;
    name: string;
    extension: 'mp4' | 'mkv';
    relPath?: string;
  }) => void;
}

type PickerTab = 'local' | 'url' | 'gdrive' | 's3';

function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 || i === 0 ? v.toFixed(0) : v.toFixed(2)} ${units[i]}`;
}

export function VpsMediaPickerDialog({
  open,
  onOpenChange,
  targetLabel = 'URL Video',
  vpsReachable,
  gdriveConnected,
  s3Configured = false,
  s3DefaultBucket = '',
  s3Buckets = [],
  onJobStartedBackground,
  onSelectVideo,
}: VpsMediaPickerDialogProps) {
  const [activeTab, setActiveTab] = useState<PickerTab>('local');

  // Local VPS browsing state
  const [currentDir, setCurrentDir] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  // Direct URL (aria2c) import state
  const [directUrl, setDirectUrl] = useState('');
  const [customFileName, setCustomFileName] = useState('');

  // Google Drive copy-to-VPS browsing state
  const [driveBreadcrumbs, setDriveBreadcrumbs] = useState<{ id: string; name: string }[]>([
    { id: 'root', name: 'Drive Saya' },
  ]);
  const [driveSearch, setDriveSearch] = useState('');
  const [debouncedDriveSearch, setDebouncedDriveSearch] = useState('');

  // S3 Bucket copy-to-VPS browsing state
  const [s3Bucket, setS3Bucket] = useState(s3DefaultBucket || s3Buckets[0]?.name || '');
  const [s3Prefix, setS3Prefix] = useState('');
  const [s3Search, setS3Search] = useState('');
  const [debouncedS3Search, setDebouncedS3Search] = useState('');

  // Active background import job state (aria2c or gdrive copy)
  const [activeJob, setActiveJob] = useState<VpsJobRecord | null>(null);
  const [startingJob, setStartingJob] = useState(false);
  const [cancellingJob, setCancellingJob] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const queryClient = useQueryClient();

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(searchInput.trim()), 260);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedDriveSearch(driveSearch.trim()), 260);
    return () => window.clearTimeout(t);
  }, [driveSearch]);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedS3Search(s3Search.trim()), 260);
    return () => window.clearTimeout(t);
  }, [s3Search]);

  const localQuery = useQuery({
    queryKey: ['admin-vps-files', currentDir, debouncedSearch],
    queryFn: () => browseVpsFiles({ dir: currentDir || undefined, q: debouncedSearch || undefined }),
    enabled: open && activeTab === 'local',
    staleTime: 15_000,
    retry: false,
  });

  const currentDriveFolder = driveBreadcrumbs[driveBreadcrumbs.length - 1] ?? {
    id: 'root',
    name: 'Drive Saya',
  };

  const driveQuery = useQuery({
    queryKey: ['admin-vps-gdrive-list', currentDriveFolder.id, debouncedDriveSearch],
    queryFn: () =>
      browseGoogleDriveFiles({
        folderId: currentDriveFolder.id,
        source: 'my-drive',
        q: debouncedDriveSearch || undefined,
      }),
    enabled: open && activeTab === 'gdrive' && gdriveConnected,
    staleTime: 25_000,
    retry: false,
  });

  const effectiveS3Bucket = s3Bucket || s3DefaultBucket || s3Buckets[0]?.name || '';
  const s3Query = useQuery({
    queryKey: ['admin-vps-s3-list', effectiveS3Bucket, s3Prefix, debouncedS3Search],
    queryFn: () =>
      browseS3Files({
        bucket: effectiveS3Bucket || undefined,
        prefix: s3Prefix || undefined,
        q: debouncedS3Search || undefined,
      }),
    enabled: open && activeTab === 's3' && s3Configured,
    staleTime: 25_000,
    retry: false,
  });

  // Poll active VPS import job while queued or running
  const activeJobId = activeJob?.id ?? null;
  const isJobActive = activeJob?.status === 'queued' || activeJob?.status === 'running';

  useEffect(() => {
    if (!open || !activeJobId || !isJobActive) return;
    let alive = true;
    const poll = async () => {
      try {
        const next = await fetchVpsJobStatus(activeJobId);
        if (!alive) return;
        setActiveJob(next);
        if (next.status === 'completed' || next.status === 'failed' || next.status === 'cancelled') {
          void queryClient.invalidateQueries({ queryKey: ['admin-vps-jobs'] });
        }
        if (next.status === 'completed' && next.result) {
          void localQuery.refetch();
        } else if (next.status === 'failed') {
          setActionError(next.error || 'Proses di VPS gagal.');
        }
      } catch (err) {
        if (!alive) return;
        setActionError(
          err instanceof Error
            ? err.message
            : 'Koneksi ke Backend VPS terputus saat memantau proses.'
        );
      }
    };

    const timer = window.setInterval(() => void poll(), 1200);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [open, activeJobId, isJobActive, localQuery, queryClient]);

  const handleStartUrlDownload = async () => {
    setActionError(null);
    const trimmed = directUrl.trim();
    if (!trimmed) {
      setActionError('Masukkan URL direct download video terlebih dahulu.');
      return;
    }
    setStartingJob(true);
    try {
      const job = await startVpsImportUrl({
        url: trimmed,
        fileName: customFileName.trim() || undefined,
      });
      void queryClient.invalidateQueries({ queryKey: ['admin-vps-jobs'] });
      showToast(
        'Download video (aria2c) dimulai di background VPS. Pantau progresnya di ikon notifikasi header.',
        'success'
      );
      if (onJobStartedBackground) {
        onOpenChange(false);
        onJobStartedBackground(job);
      } else {
        setActiveJob(job);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memulai download aria2c di VPS.';
      setActionError(msg);
      showToast(msg, 'error');
    } finally {
      setStartingJob(false);
    }
  };

  const handleStartDriveCopy = async (video: GoogleDriveVideoItem) => {
    setActionError(null);
    setStartingJob(true);
    try {
      const job = await startVpsImportGdrive({
        fileId: video.id,
        fileName: video.name,
        extension: video.extension,
      });
      void queryClient.invalidateQueries({ queryKey: ['admin-vps-jobs'] });
      showToast(
        `Menyalin "${video.name}" ke VPS di background. Pantau progresnya di ikon notifikasi header.`,
        'success'
      );
      if (onJobStartedBackground) {
        onOpenChange(false);
        onJobStartedBackground(job);
      } else {
        setActiveJob(job);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyalin file dari Google Drive ke VPS.';
      setActionError(msg);
      showToast(msg, 'error');
    } finally {
      setStartingJob(false);
    }
  };

  const handleStartS3Copy = async (video: S3VideoItem) => {
    setActionError(null);
    setStartingJob(true);
    try {
      const job = await startVpsImportS3({
        bucket: video.bucket,
        key: video.key,
        fileName: video.name,
        extension: video.extension,
      });
      void queryClient.invalidateQueries({ queryKey: ['admin-vps-jobs'] });
      showToast(
        `Menyalin "${video.name}" dari S3 Bucket ke VPS di background. Pantau progresnya di ikon notifikasi header.`,
        'success'
      );
      if (onJobStartedBackground) {
        onOpenChange(false);
        onJobStartedBackground(job);
      } else {
        setActiveJob(job);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyalin file dari S3 Bucket ke VPS.';
      setActionError(msg);
      showToast(msg, 'error');
    } finally {
      setStartingJob(false);
    }
  };

  const handleCancelJob = async () => {
    if (!activeJobId || cancellingJob) return;
    setCancellingJob(true);
    try {
      const updated = await cancelVpsJob(activeJobId);
      if (updated) setActiveJob(updated);
      void queryClient.invalidateQueries({ queryKey: ['admin-vps-jobs'] });
      showToast('Proses dibatalkan', 'success');
    } catch {
      showToast('Gagal membatalkan job di VPS', 'error');
    } finally {
      setCancellingJob(false);
    }
  };

  const handleUseLocalVideo = (video: VpsVideoItem) => {
    onSelectVideo({
      streamUrl: video.streamUrl,
      name: video.name,
      extension: video.extension,
      relPath: video.relPath,
    });
    onOpenChange(false);
  };

  const handleUseJobResult = () => {
    if (!activeJob?.result) return;
    onSelectVideo({
      streamUrl: activeJob.result.streamUrl,
      name: activeJob.result.name,
      extension: activeJob.result.extension,
      relPath: activeJob.result.relPath,
    });
    setActiveJob(null);
    onOpenChange(false);
  };

  const dirSegments = currentDir ? currentDir.split('/').filter(Boolean) : [];
  const localError =
    localQuery.error instanceof Error
      ? localQuery.error.message
      : localQuery.isError
        ? 'Gagal terhubung ke Backend VPS.'
        : null;
  const driveError =
    driveQuery.error instanceof Error
      ? driveQuery.error.message
      : driveQuery.isError
        ? 'Gagal memuat daftar file Google Drive.'
        : null;
  const s3Error =
    s3Query.error instanceof Error
      ? s3Query.error.message
      : s3Query.isError
        ? 'Gagal memuat daftar file S3 Bucket.'
        : null;
  const resolvedS3Bucket = s3Query.data?.bucket || effectiveS3Bucket;
  const s3PrefixSegments = s3Prefix ? s3Prefix.split('/').filter(Boolean) : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88dvh] max-w-xl flex-col gap-0 overflow-hidden p-0">
        {/* Header */}
        <DialogHeader className="mb-0 shrink-0 border-b border-line px-4 py-3.5 pr-12 sm:px-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-sky-500/15 text-sky-300 ring-1 ring-sky-400/35">
              <Server className="size-4" />
            </span>
            <DialogTitle className="text-sm font-semibold sm:text-base">
              Upload from Server (VPS)
            </DialogTitle>
            <Badge variant={vpsReachable ? 'emerald' : 'amber'}>
              {vpsReachable ? 'VPS Online' : 'Periksa VPS'}
            </Badge>
            <Badge variant="glass">
              <ShieldCheck className="size-2.5" />
              MP4 &amp; MKV
            </Badge>
          </div>
          <DialogDescription className="mt-1 text-xs">
            Target: {targetLabel} — Pilih file lokal VPS, unduh dari URL via aria2c, atau salin
            langsung dari Google Drive / S3 Bucket.
          </DialogDescription>
        </DialogHeader>

        {/* Tabs */}
        <div className="shrink-0 border-b border-line bg-elevated/40 px-4 py-2.5 sm:px-5">
          <div className="grid grid-cols-4 gap-1 rounded-xl border border-line bg-card p-1">
            {(
              [
                { id: 'local', label: 'Lokal VPS', icon: Folder },
                { id: 'url', label: 'URL', icon: CloudDownload },
                { id: 'gdrive', label: 'Salin Drive', icon: HardDrive },
                { id: 's3', label: 'Salin S3', icon: Cloud },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    setActionError(null);
                  }}
                  className={cn(
                    'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors',
                    active
                      ? 'bg-primary-strong text-white'
                      : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-200'
                  )}
                >
                  <Icon className="size-3.5 shrink-0" />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Active Job Progress / Result Panel */}
        {activeJob ? (
          <div className="shrink-0 border-b border-line bg-elevated/70 px-4 py-3 sm:px-5">
            <div className="space-y-2 rounded-xl border border-line bg-card p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2 text-xs font-medium text-white">
                  {activeJob.status === 'completed' ? (
                    <CheckCircle2 className="size-4 shrink-0 text-emerald-400" />
                  ) : activeJob.status === 'failed' || activeJob.status === 'cancelled' ? (
                    <AlertTriangle className="size-4 shrink-0 text-rose-400" />
                  ) : (
                    <Loader2 className="size-4 shrink-0 animate-spin text-sky-400" />
                  )}
                  <span className="truncate">{activeJob.stage}</span>
                </div>
                <span className="shrink-0 font-mono text-xs text-zinc-300">
                  {activeJob.progress}%
                </span>
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-full bg-elevated">
                <div
                  className={cn(
                    'h-full rounded-full transition-all duration-300',
                    activeJob.status === 'completed'
                      ? 'bg-emerald-400'
                      : activeJob.status === 'failed'
                        ? 'bg-rose-400'
                        : 'bg-sky-400'
                  )}
                  style={{ width: `${Math.max(3, activeJob.progress)}%` }}
                />
              </div>

              {activeJob.status === 'completed' && activeJob.result ? (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-emerald-200">
                      {activeJob.result.name}
                    </p>
                    <p className="font-mono text-[10px] text-zinc-400">
                      {formatBytes(activeJob.result.sizeBytes)} •{' '}
                      {activeJob.result.extension.toUpperCase()}
                      {activeJob.result.probe?.video?.codec
                        ? ` • ${activeJob.result.probe.video.codec.toUpperCase()}`
                        : ''}
                    </p>
                  </div>
                  <Button type="button" size="sm" onClick={handleUseJobResult} className="h-8 text-xs">
                    Pakai Video Ini
                  </Button>
                </div>
              ) : isJobActive ? (
                <div className="flex justify-end pt-0.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={cancellingJob}
                    onClick={() => void handleCancelJob()}
                    className="h-7 px-2.5 text-[11px] text-rose-300"
                  >
                    <Square className="size-3 fill-current" />
                    Batalkan
                  </Button>
                </div>
              ) : activeJob.error ? (
                <p className="text-[11px] text-rose-300">{activeJob.error}</p>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* Body Content */}
        <div className="min-h-[280px] flex-1 overflow-y-auto px-4 py-3 sm:px-5">
          {actionError ? (
            <div className="mb-3 rounded-xl border border-rose-500/35 bg-rose-500/12 px-3 py-2.5 text-xs text-rose-200">
              {actionError}
            </div>
          ) : null}

          {/* TAB 1: LOCAL VPS FILES */}
          {activeTab === 'local' ? (
            <div className="space-y-3">
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-zinc-500" />
                  <Input
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Cari file .mp4 atau .mkv di VPS..."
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
                  onClick={() => void localQuery.refetch()}
                  disabled={localQuery.isFetching}
                  aria-label="Muat ulang file VPS"
                  className="flex size-8.5 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-line bg-card text-zinc-300 hover:border-white/25 hover:text-white"
                >
                  <RefreshCw className={cn('size-3.5', localQuery.isFetching && 'animate-spin')} />
                </button>
              </div>

              {/* Breadcrumbs */}
              {!debouncedSearch ? (
                <div className="scrollbar-none flex items-center gap-1 overflow-x-auto text-xs">
                  {dirSegments.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setCurrentDir(dirSegments.slice(0, -1).join('/'))}
                      aria-label="Folder induk"
                      className="mr-1 inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md border border-line bg-card text-zinc-300 hover:text-white"
                    >
                      <ArrowLeft className="size-3" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setCurrentDir('')}
                    className={cn(
                      'rounded-md px-1.5 py-0.5 text-xs',
                      dirSegments.length === 0
                        ? 'font-medium text-white'
                        : 'cursor-pointer text-zinc-400 hover:text-white'
                    )}
                  >
                    Media VPS
                  </button>
                  {dirSegments.map((seg, idx) => {
                    const targetPath = dirSegments.slice(0, idx + 1).join('/');
                    const isLast = idx === dirSegments.length - 1;
                    return (
                      <div key={targetPath} className="flex shrink-0 items-center gap-1">
                        <ChevronRight className="size-3 text-zinc-600" />
                        <button
                          type="button"
                          disabled={isLast}
                          onClick={() => setCurrentDir(targetPath)}
                          className={cn(
                            'max-w-[140px] truncate rounded-md px-1.5 py-0.5 text-xs',
                            isLast
                              ? 'font-medium text-white'
                              : 'cursor-pointer text-zinc-400 hover:text-white'
                          )}
                        >
                          {seg}
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : null}

              {localError ? (
                <div className="rounded-xl border border-rose-500/35 bg-rose-500/12 p-4 text-center">
                  <p className="text-xs text-rose-200">{localError}</p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void localQuery.refetch()}
                    className="mt-3 h-8 text-xs"
                  >
                    <RefreshCw className="size-3" />
                    Coba Lagi
                  </Button>
                </div>
              ) : localQuery.isPending ? (
                <div className="flex flex-col items-center justify-center gap-2 py-12 text-xs text-zinc-400">
                  <Loader2 className="size-5 animate-spin text-sky-400" />
                  <span>Memuat folder media VPS...</span>
                </div>
              ) : (localQuery.data?.folders.length ?? 0) === 0 &&
                (localQuery.data?.videos.length ?? 0) === 0 ? (
                <div className="rounded-2xl border border-dashed border-line py-10 text-center">
                  <Film className="mx-auto mb-2 size-6 text-zinc-600" />
                  <p className="text-xs font-medium text-zinc-300">
                    Belum ada file video MP4/MKV di folder ini
                  </p>
                  <p className="mt-1 text-[11px] text-zinc-500">
                    Gunakan tab &ldquo;URL (aria2c)&rdquo; atau &ldquo;Salin Drive&rdquo; untuk
                    mengisi media ke VPS.
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {localQuery.data?.folders.map((folder) => (
                    <button
                      key={folder.relPath}
                      type="button"
                      onClick={() => {
                        setSearchInput('');
                        setDebouncedSearch('');
                        setCurrentDir(folder.relPath);
                      }}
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

                  {localQuery.data?.videos.map((video) => (
                    <div
                      key={video.relPath}
                      className="flex items-center justify-between gap-3 rounded-xl border border-line bg-card px-3 py-2.5 transition-colors hover:border-sky-400/45 hover:bg-sky-500/6"
                    >
                      <button
                        type="button"
                        onClick={() => handleUseLocalVideo(video)}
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
                          <p className="mt-0.5 truncate font-mono text-[10px] text-zinc-400">
                            {formatBytes(video.sizeBytes)} • {video.relPath}
                          </p>
                        </div>
                      </button>

                      <Button
                        type="button"
                        size="sm"
                        variant="glass"
                        onClick={() => handleUseLocalVideo(video)}
                        className="h-7.5 shrink-0 px-3 text-xs"
                      >
                        Pilih
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}

          {/* TAB 2: DIRECT URL DOWNLOAD VIA ARIA2C */}
          {activeTab === 'url' ? (
            <div className="space-y-3.5 py-1">
              <div className="rounded-xl border border-line bg-elevated/45 p-3.5 text-xs text-zinc-300">
                <p className="font-medium text-white">Download Direct URL ke VPS via aria2c</p>
                <p className="mt-1 leading-relaxed text-zinc-400">
                  Masukkan tautan direct download video (<code className="text-zinc-200">.mp4</code>{' '}
                  / <code className="text-zinc-200">.mkv</code>). Server VPS akan memvalidasi host
                  secara aman (anti-SSRF), mengunduh multi-koneksi dengan{' '}
                  <code className="text-zinc-200">aria2c</code>, dan memverifikasi stream via{' '}
                  <code className="text-zinc-200">ffprobe</code>.
                </p>
              </div>

              <div className="space-y-2.5">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">
                    URL Direct Download Video
                  </label>
                  <div className="relative">
                    <Link2 className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-zinc-500" />
                    <Input
                      type="url"
                      value={directUrl}
                      onChange={(e) => setDirectUrl(e.target.value)}
                      placeholder="https://cdn.example.com/movies/Film.2025.1080p.mp4"
                      className="pl-8.5 text-xs sm:text-sm"
                      disabled={startingJob || isJobActive}
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">
                    Nama File Output (Opsional)
                  </label>
                  <Input
                    value={customFileName}
                    onChange={(e) => setCustomFileName(e.target.value)}
                    placeholder="Contoh: Interstellar-2014-1080p"
                    className="text-xs sm:text-sm"
                    disabled={startingJob || isJobActive}
                  />
                </div>

                <Button
                  type="button"
                  disabled={startingJob || isJobActive || !directUrl.trim()}
                  onClick={() => void handleStartUrlDownload()}
                  className="w-full"
                >
                  {startingJob || isJobActive ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Download className="size-4" />
                  )}
                  {isJobActive ? 'Sedang Mengunduh di VPS...' : 'Mulai Download ke VPS (aria2c)'}
                </Button>
              </div>
            </div>
          ) : null}

          {/* TAB 3: DIRECT COPY FROM CONNECTED GOOGLE DRIVE */}
          {activeTab === 'gdrive' ? (
            !gdriveConnected ? (
              <div className="rounded-2xl border border-dashed border-line p-8 text-center">
                <HardDrive className="mx-auto mb-2.5 size-7 text-zinc-500" />
                <p className="text-sm font-medium text-white">Google Drive Belum Terhubung</p>
                <p className="mt-1 text-xs text-zinc-400">
                  Hubungkan akun Google Drive melalui menu{' '}
                  <strong className="text-zinc-200">Pengaturan → Google Drive Quick Auth</strong>{' '}
                  untuk menyalin file video langsung dari Drive ke VPS.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-zinc-500" />
                    <Input
                      value={driveSearch}
                      onChange={(e) => setDriveSearch(e.target.value)}
                      placeholder="Cari video MP4/MKV di Google Drive..."
                      className="h-8.5 pr-7 pl-8 text-xs"
                    />
                    {driveSearch ? (
                      <button
                        type="button"
                        onClick={() => setDriveSearch('')}
                        aria-label="Hapus pencarian Drive"
                        className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-zinc-400 hover:text-white"
                      >
                        <X className="size-3.5" />
                      </button>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => void driveQuery.refetch()}
                    disabled={driveQuery.isFetching}
                    aria-label="Muat ulang Drive"
                    className="flex size-8.5 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-line bg-card text-zinc-300 hover:text-white"
                  >
                    <RefreshCw className={cn('size-3.5', driveQuery.isFetching && 'animate-spin')} />
                  </button>
                </div>

                {!debouncedDriveSearch ? (
                  <div className="scrollbar-none flex items-center gap-1 overflow-x-auto text-xs">
                    {driveBreadcrumbs.length > 1 ? (
                      <button
                        type="button"
                        onClick={() => setDriveBreadcrumbs((prev) => prev.slice(0, -1))}
                        aria-label="Kembali"
                        className="mr-1 inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md border border-line bg-card text-zinc-300 hover:text-white"
                      >
                        <ArrowLeft className="size-3" />
                      </button>
                    ) : null}
                    {driveBreadcrumbs.map((c, idx) => (
                      <div key={`${c.id}-${idx}`} className="flex shrink-0 items-center gap-1">
                        {idx > 0 ? <ChevronRight className="size-3 text-zinc-600" /> : null}
                        <button
                          type="button"
                          disabled={idx === driveBreadcrumbs.length - 1}
                          onClick={() => setDriveBreadcrumbs((prev) => prev.slice(0, idx + 1))}
                          className={cn(
                            'max-w-[130px] truncate rounded-md px-1.5 py-0.5 text-xs',
                            idx === driveBreadcrumbs.length - 1
                              ? 'font-medium text-white'
                              : 'cursor-pointer text-zinc-400 hover:text-white'
                          )}
                        >
                          {c.name}
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}

                {driveError ? (
                  <div className="rounded-xl border border-rose-500/35 bg-rose-500/12 p-4 text-center text-xs text-rose-200">
                    {driveError}
                  </div>
                ) : driveQuery.isPending ? (
                  <div className="flex flex-col items-center justify-center gap-2 py-12 text-xs text-zinc-400">
                    <Loader2 className="size-5 animate-spin text-primary" />
                    <span>Memuat Google Drive...</span>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {driveQuery.data?.folders.map((folder: GoogleDriveFolderItem) => (
                      <button
                        key={folder.id}
                        type="button"
                        onClick={() => {
                          setDriveSearch('');
                          setDebouncedDriveSearch('');
                          setDriveBreadcrumbs((prev) => [...prev, { id: folder.id, name: folder.name }]);
                        }}
                        className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-line bg-elevated/45 px-3 py-2 text-left hover:border-white/20 hover:bg-elevated"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-amber-500/12 text-amber-300">
                            <Folder className="size-3.5" />
                          </span>
                          <span className="truncate text-xs font-medium text-zinc-100">
                            {folder.name}
                          </span>
                        </div>
                        <ChevronRight className="size-4 shrink-0 text-zinc-500" />
                      </button>
                    ))}

                    {driveQuery.data?.videos.map((video) => (
                      <div
                        key={video.id}
                        className="flex items-center justify-between gap-2.5 rounded-xl border border-line bg-card px-3 py-2"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          <span
                            className={cn(
                              'flex h-7 w-9 shrink-0 items-center justify-center rounded-lg font-mono text-[10px] font-semibold uppercase',
                              video.extension === 'mkv'
                                ? 'border border-indigo-400/35 bg-indigo-500/15 text-indigo-200'
                                : 'border border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                            )}
                          >
                            {video.extension}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-medium text-white" title={video.name}>
                              {video.name}
                            </p>
                            <p className="font-mono text-[10px] text-zinc-400">
                              {formatBytes(video.sizeBytes)}
                            </p>
                          </div>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="glass"
                          disabled={startingJob || isJobActive}
                          onClick={() => void handleStartDriveCopy(video)}
                          className="h-7 shrink-0 px-2.5 text-[11px]"
                        >
                          <Download className="size-3" />
                          Salin ke VPS
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          ) : null}

          {/* TAB 4: DIRECT COPY FROM CONNECTED S3 BUCKET */}
          {activeTab === 's3' ? (
            !s3Configured ? (
              <div className="rounded-2xl border border-dashed border-line p-8 text-center">
                <Cloud className="mx-auto mb-2.5 size-7 text-zinc-500" />
                <p className="text-sm font-medium text-white">S3 Bucket Belum Dikonfigurasi</p>
                <p className="mt-1 text-xs text-zinc-400">
                  Atur kredensial S3 Bucket melalui menu{' '}
                  <strong className="text-zinc-200">Pengaturan → S3 Bucket Storage</strong> untuk
                  menyalin file video langsung dari S3 ke VPS.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center gap-1.5">
                  {s3Buckets.length > 1 ? (
                    <select
                      value={resolvedS3Bucket}
                      onChange={(e) => {
                        setS3Bucket(e.target.value);
                        setS3Prefix('');
                      }}
                      aria-label="Pilih bucket S3"
                      className="h-8.5 rounded-xl border border-line bg-card px-2 font-mono text-xs text-zinc-100 focus:outline-none"
                    >
                      {s3Buckets.map((b) => (
                        <option key={b.name} value={b.name}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  ) : null}
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-zinc-500" />
                    <Input
                      value={s3Search}
                      onChange={(e) => setS3Search(e.target.value)}
                      placeholder="Cari video MP4/MKV di S3 Bucket..."
                      className="h-8.5 pr-7 pl-8 text-xs"
                    />
                    {s3Search ? (
                      <button
                        type="button"
                        onClick={() => setS3Search('')}
                        aria-label="Hapus pencarian S3"
                        className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-zinc-400 hover:text-white"
                      >
                        <X className="size-3.5" />
                      </button>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => void s3Query.refetch()}
                    disabled={s3Query.isFetching}
                    aria-label="Muat ulang S3 Bucket"
                    className="flex size-8.5 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-line bg-card text-zinc-300 hover:text-white"
                  >
                    <RefreshCw className={cn('size-3.5', s3Query.isFetching && 'animate-spin')} />
                  </button>
                </div>

                {!debouncedS3Search ? (
                  <div className="scrollbar-none flex items-center gap-1 overflow-x-auto text-xs">
                    {s3PrefixSegments.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          const parent = s3PrefixSegments.slice(0, -1).join('/');
                          setS3Prefix(parent ? `${parent}/` : '');
                        }}
                        aria-label="Kembali"
                        className="mr-1 inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md border border-line bg-card text-zinc-300 hover:text-white"
                      >
                        <ArrowLeft className="size-3" />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={s3PrefixSegments.length === 0}
                      onClick={() => setS3Prefix('')}
                      className={cn(
                        'rounded-md px-1.5 py-0.5 font-mono text-xs',
                        s3PrefixSegments.length === 0
                          ? 'font-medium text-white'
                          : 'cursor-pointer text-zinc-400 hover:text-white'
                      )}
                    >
                      {resolvedS3Bucket || 'S3 Bucket'}
                    </button>
                    {s3PrefixSegments.map((seg, idx) => {
                      const nextPref = `${s3PrefixSegments.slice(0, idx + 1).join('/')}/`;
                      const isLast = idx === s3PrefixSegments.length - 1;
                      return (
                        <div key={nextPref} className="flex shrink-0 items-center gap-1">
                          <ChevronRight className="size-3 text-zinc-600" />
                          <button
                            type="button"
                            disabled={isLast}
                            onClick={() => setS3Prefix(nextPref)}
                            className={cn(
                              'max-w-[130px] truncate rounded-md px-1.5 py-0.5 text-xs',
                              isLast
                                ? 'font-medium text-white'
                                : 'cursor-pointer text-zinc-400 hover:text-white'
                            )}
                          >
                            {seg}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : null}

                {s3Error ? (
                  <div className="rounded-xl border border-rose-500/35 bg-rose-500/12 p-4 text-center text-xs text-rose-200">
                    {s3Error}
                  </div>
                ) : s3Query.isPending ? (
                  <div className="flex flex-col items-center justify-center gap-2 py-12 text-xs text-zinc-400">
                    <Loader2 className="size-5 animate-spin text-amber-400" />
                    <span>Memuat S3 Bucket...</span>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {s3Query.data?.folders.map((folder: S3FolderItem) => (
                      <button
                        key={folder.prefix}
                        type="button"
                        onClick={() => {
                          setS3Search('');
                          setDebouncedS3Search('');
                          setS3Prefix(folder.prefix);
                        }}
                        className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-line bg-elevated/45 px-3 py-2 text-left hover:border-white/20 hover:bg-elevated"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-amber-500/12 text-amber-300">
                            <Folder className="size-3.5" />
                          </span>
                          <span className="truncate text-xs font-medium text-zinc-100">
                            {folder.name}
                          </span>
                        </div>
                        <ChevronRight className="size-4 shrink-0 text-zinc-500" />
                      </button>
                    ))}

                    {s3Query.data?.videos.map((video) => (
                      <div
                        key={`${video.bucket}:${video.key}`}
                        className="flex items-center justify-between gap-2.5 rounded-xl border border-line bg-card px-3 py-2"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          <span
                            className={cn(
                              'flex h-7 w-9 shrink-0 items-center justify-center rounded-lg font-mono text-[10px] font-semibold uppercase',
                              video.extension === 'mkv'
                                ? 'border border-indigo-400/35 bg-indigo-500/15 text-indigo-200'
                                : 'border border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                            )}
                          >
                            {video.extension}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-medium text-white" title={video.key}>
                              {video.name}
                            </p>
                            <p className="font-mono text-[10px] text-zinc-400">
                              {formatBytes(video.sizeBytes)}
                            </p>
                          </div>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="glass"
                          disabled={startingJob || isJobActive}
                          onClick={() => void handleStartS3Copy(video)}
                          className="h-7 shrink-0 px-2.5 text-[11px]"
                        >
                          <Download className="size-3" />
                          Salin ke VPS
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          ) : null}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between border-t border-line bg-card/95 px-4 py-2.5 text-[11px] text-zinc-400 sm:px-5">
          <span>Server media VPS • Validasi MP4/MKV aktif</span>
          <Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            Tutup
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
