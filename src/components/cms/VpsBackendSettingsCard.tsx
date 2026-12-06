import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Folder,
  FolderOpen,
  HardDrive,
  KeyRound,
  Link2,
  Loader2,
  RefreshCw,
  Search,
  Server,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  browseVpsFiles,
  clearVpsSettings,
  deleteVpsFile,
  deleteVpsFiles,
  saveVpsSettings,
} from '@/lib/api';
import { showToast } from '@/lib/uiPrompt';
import { cn } from '@/lib/utils';
import type { VpsStatusResponse } from '@/types/media';

interface VpsBackendSettingsCardProps {
  status?: VpsStatusResponse;
  isLoading: boolean;
  onStatusChange: () => void;
}

const PROTECTED_ROOT_FOLDERS = new Set(['library', 'downloads', 'encoded', 'tmp']);

function formatStorageBytes(bytes: number | null | undefined): string | null {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return null;
  const tb = bytes / (1024 * 1024 * 1024 * 1024);
  if (tb >= 1) {
    return `${tb >= 10 ? tb.toFixed(1) : tb.toFixed(2)} TB`;
  }
  const gb = bytes / (1024 * 1024 * 1024);
  return `${gb >= 10 ? gb.toFixed(1) : gb.toFixed(2)} GB`;
}

function formatFileSize(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return `${value >= 100 || idx === 0 ? value.toFixed(0) : value.toFixed(2)} ${units[idx]}`;
}

export function VpsBackendSettingsCard({
  status,
  isLoading,
  onStatusChange,
}: VpsBackendSettingsCardProps) {
  const queryClient = useQueryClient();
  const [urlDraft, setUrlDraft] = useState<string | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [editing, setEditing] = useState(false);
  const [busyAction, setBusyAction] = useState<'save' | 'clear' | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Storage browser & direct file deletion state
  const [browserOpen, setBrowserOpen] = useState(false);
  const [currentDir, setCurrentDir] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [confirmDeletePath, setConfirmDeletePath] = useState<string | null>(null);
  const [confirmBatchDelete, setConfirmBatchDelete] = useState(false);
  const [deletingPath, setDeletingPath] = useState<string | null>(null);
  const [deletingBatch, setDeletingBatch] = useState(false);
  const [browserError, setBrowserError] = useState<string | null>(null);
  const [diskOverride, setDiskOverride] = useState<{
    totalBytes: number | null;
    freeBytes: number | null;
  } | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(searchInput.trim()), 260);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const baseUrlValue = urlDraft ?? status?.baseUrl ?? '';
  const configured = Boolean(status?.configured);
  const reachable = Boolean(status?.reachable);
  const health = status?.health;

  const filesQuery = useQuery({
    queryKey: ['admin-vps-files', 'storage', currentDir, debouncedSearch],
    queryFn: () =>
      browseVpsFiles({
        dir: currentDir || undefined,
        q: debouncedSearch || undefined,
        includeAll: true,
      }),
    enabled: browserOpen && configured && reachable,
    staleTime: 10_000,
    retry: false,
  });

  const liveDisk = diskOverride ?? filesQuery.data?.disk ?? health?.disk ?? null;
  const freeBytes = liveDisk?.freeBytes ?? null;
  const totalBytes = liveDisk?.totalBytes ?? null;
  const freeDisk = formatStorageBytes(freeBytes);
  const totalDisk = formatStorageBytes(totalBytes);
  const usedBytes =
    typeof totalBytes === 'number' &&
    totalBytes > 0 &&
    typeof freeBytes === 'number' &&
    freeBytes >= 0
      ? Math.max(0, totalBytes - freeBytes)
      : null;
  const usedDisk =
    usedBytes !== null ? (usedBytes === 0 ? '0 GB' : formatStorageBytes(usedBytes)) : null;
  const usedPercent =
    typeof totalBytes === 'number' && totalBytes > 0 && usedBytes !== null
      ? Math.min(100, Math.max(0, Math.round((usedBytes / totalBytes) * 100)))
      : null;

  const showForm = !configured || !reachable || editing;

  const allFiles = useMemo(() => {
    const videos = (filesQuery.data?.videos ?? []).map((v) => ({
      relPath: v.relPath,
      name: v.name,
      extension: v.extension,
      sizeBytes: v.sizeBytes,
      modifiedTime: v.modifiedTime,
      streamUrl: v.streamUrl as string | undefined,
      isVideo: true,
    }));
    const others = (filesQuery.data?.otherFiles ?? []).map((f) => ({
      relPath: f.relPath,
      name: f.name,
      extension: f.extension,
      sizeBytes: f.sizeBytes,
      modifiedTime: f.modifiedTime,
      streamUrl: undefined as string | undefined,
      isVideo: false,
    }));
    return [...videos, ...others];
  }, [filesQuery.data?.videos, filesQuery.data?.otherFiles]);

  const folders = filesQuery.data?.folders ?? [];
  const dirSegments = currentDir ? currentDir.split('/').filter(Boolean) : [];

  const fileSizeMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const f of allFiles) {
      map.set(f.relPath, f.sizeBytes);
    }
    return map;
  }, [allFiles]);

  const selectedSet = useMemo(() => new Set(selectedPaths), [selectedPaths]);
  const selectedTotalBytes = useMemo(
    () => selectedPaths.reduce((acc, p) => acc + (fileSizeMap.get(p) ?? 0), 0),
    [selectedPaths, fileSizeMap]
  );

  const navigateDir = (nextDir: string) => {
    setCurrentDir(nextDir);
    setSearchInput('');
    setDebouncedSearch('');
    setSelectedPaths([]);
    setConfirmDeletePath(null);
    setConfirmBatchDelete(false);
    setBrowserError(null);
  };

  const toggleSelectFile = (relPath: string) => {
    setConfirmBatchDelete(false);
    setSelectedPaths((prev) =>
      prev.includes(relPath) ? prev.filter((item) => item !== relPath) : [...prev, relPath]
    );
  };

  const toggleSelectAllFiles = () => {
    setConfirmBatchDelete(false);
    if (allFiles.length === 0) return;
    if (selectedPaths.length === allFiles.length) {
      setSelectedPaths([]);
    } else {
      setSelectedPaths(allFiles.map((f) => f.relPath));
    }
  };

  const handleDeleteSingle = async (relPath: string, displayName: string) => {
    setBrowserError(null);
    setDeletingPath(relPath);
    try {
      const res = await deleteVpsFile(relPath);
      setConfirmDeletePath(null);
      setSelectedPaths((prev) => prev.filter((p) => p !== relPath));
      if (res.disk) setDiskOverride(res.disk);
      const freedLabel =
        res.freedBytes > 0 ? ` (${formatFileSize(res.freedBytes)} dibebaskan)` : '';
      showToast(`"${displayName}" dihapus dari VPS${freedLabel}`, 'success');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-vps-files'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-vps-status'] }),
      ]);
      onStatusChange();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menghapus item dari VPS.';
      setBrowserError(msg);
      showToast(msg, 'error');
    } finally {
      setDeletingPath(null);
    }
  };

  const handleDeleteBatch = async () => {
    if (selectedPaths.length === 0 || deletingBatch) return;
    setBrowserError(null);
    setDeletingBatch(true);
    try {
      const res = await deleteVpsFiles(selectedPaths);
      setConfirmBatchDelete(false);
      const deletedSet = new Set(res.deleted);
      setSelectedPaths((prev) => prev.filter((p) => !deletedSet.has(p)));
      if (res.disk) setDiskOverride(res.disk);
      const freedLabel =
        res.freedBytes > 0 ? ` (${formatFileSize(res.freedBytes)} dibebaskan)` : '';
      showToast(`${res.deleted.length} file dihapus dari VPS${freedLabel}`, 'success');
      if (res.failed.length > 0) {
        setBrowserError(`${res.failed.length} item gagal dihapus: ${res.failed[0].error}`);
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-vps-files'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-vps-status'] }),
      ]);
      onStatusChange();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menghapus file terpilih dari VPS.';
      setBrowserError(msg);
      showToast(msg, 'error');
    } finally {
      setDeletingBatch(false);
    }
  };

  const handleSave = async () => {
    setError(null);
    const trimmedUrl = baseUrlValue.trim();
    if (!trimmedUrl) {
      setError('URL Backend VPS wajib diisi (mis. https://media.rich-isle.nyc.boxd.sh).');
      return;
    }
    if (!apiKeyInput.trim() && !status?.hasApiKey) {
      setError('VPS API Key wajib diisi saat konfigurasi awal.');
      return;
    }
    setBusyAction('save');
    try {
      const res = await saveVpsSettings({
        base_url: trimmedUrl,
        ...(apiKeyInput.trim() ? { api_key: apiKeyInput.trim() } : {}),
      });
      setApiKeyInput('');
      setUrlDraft(res.baseUrl);
      setDiskOverride(null);
      if (res.reachable) {
        setEditing(false);
        showToast('Backend VPS terhubung & konfigurasi tersimpan', 'success');
      } else {
        setError(res.error || 'Konfigurasi tersimpan, namun server VPS belum merespons.');
        showToast('Konfigurasi VPS disimpan, tetapi server belum terjangkau', 'error');
      }
      onStatusChange();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi VPS.';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleClear = async () => {
    setError(null);
    setBusyAction('clear');
    try {
      await clearVpsSettings();
      setUrlDraft('');
      setApiKeyInput('');
      setEditing(false);
      setBrowserOpen(false);
      setDiskOverride(null);
      showToast('Konfigurasi Backend VPS berhasil dihapus', 'success');
      onStatusChange();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menghapus konfigurasi VPS.';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const queryErrorText =
    filesQuery.error instanceof Error
      ? filesQuery.error.message
      : filesQuery.isError
        ? 'Gagal memuat daftar file dari Backend VPS.'
        : null;

  return (
    <div className="space-y-3 rounded-xl border border-line bg-elevated/45 p-3.5">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-card text-sky-300">
              <Server className="size-3.5" />
            </span>
            <h3 className="text-xs font-semibold text-white sm:text-sm">Backend VPS (FastAPI)</h3>
            {isLoading ? (
              <Badge variant="muted">Memeriksa...</Badge>
            ) : configured && reachable ? (
              <Badge variant="emerald">
                <CheckCircle2 className="size-2.5" />
                Online
              </Badge>
            ) : configured ? (
              <Badge variant="amber">
                <AlertTriangle className="size-2.5" />
                Offline / Tidak Terjangkau
              </Badge>
            ) : (
              <Badge variant="muted">Belum Diatur</Badge>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setDiskOverride(null);
              onStatusChange();
              if (browserOpen) void filesQuery.refetch();
            }}
            disabled={isLoading}
            title="Periksa ulang status VPS"
            aria-label="Periksa ulang status VPS"
            className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-line bg-card text-zinc-400 transition-colors hover:border-white/25 hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={cn('size-3.5', isLoading && 'animate-spin')} />
          </button>
        </div>

        <p className="text-[11px] leading-relaxed text-zinc-400">
          {configured && reachable
            ? 'Upload from Server (VPS), aria2c, Encode AAC & Softsub aktif di form konten.'
            : 'Hubungkan server FastAPI VPS untuk browsing lokal, download aria2c, encode FFmpeg & mkvmerge.'}
        </p>
      </div>

      {/* Online Status Summary, Binary Readiness, Disk Bar & File Cleanup Browser */}
      {configured && reachable && health ? (
        <div className="space-y-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/8 p-3">
          <div className="flex items-center justify-between gap-2.5">
            <code
              className="min-w-0 flex-1 truncate font-mono text-[11px] text-emerald-100"
              title={status?.baseUrl}
            >
              {status?.baseUrl}
            </code>
            <Button
              type="button"
              variant="glass"
              size="sm"
              onClick={() => setEditing((prev) => !prev)}
              className="h-7 shrink-0 px-2.5 text-[11px]"
            >
              {editing ? 'Tutup' : 'Ubah'}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
            <Badge variant={health.tools?.ffmpeg?.available ? 'emerald' : 'amber'}>
              ffmpeg {health.tools?.ffmpeg?.available ? '✓' : '✗'}
            </Badge>
            <Badge variant={health.tools?.mkvmerge?.available ? 'emerald' : 'amber'}>
              mkvmerge {health.tools?.mkvmerge?.available ? '✓' : '✗'}
            </Badge>
            <Badge variant={health.tools?.aria2c?.available ? 'emerald' : 'amber'}>
              aria2c {health.tools?.aria2c?.available ? '✓' : '✗'}
            </Badge>
          </div>

          {freeDisk ? (
            <div className="rounded-lg border border-white/10 bg-black/35 px-2.5 py-2">
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 font-mono text-[10px]">
                <span className="inline-flex items-center gap-1.5 text-zinc-300">
                  <HardDrive className="size-3 shrink-0 text-emerald-300" />
                  <span>
                    Disk bebas: <strong className="font-semibold text-white">{freeDisk}</strong>
                  </span>
                </span>
                {usedPercent !== null && usedDisk && totalDisk ? (
                  <span className="text-zinc-400">
                    {usedPercent}% terpakai ({usedDisk} / {totalDisk})
                  </span>
                ) : null}
              </div>
              {usedPercent !== null ? (
                <div
                  role="progressbar"
                  aria-label="Kapasitas penyimpanan VPS terpakai"
                  aria-valuenow={usedPercent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10"
                >
                  <div
                    className={cn(
                      'h-full rounded-full transition-all duration-300',
                      usedPercent >= 90
                        ? 'bg-rose-400'
                        : usedPercent >= 75
                          ? 'bg-amber-400'
                          : 'bg-emerald-400'
                    )}
                    style={{ width: `${Math.max(3, usedPercent)}%` }}
                  />
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Toggle Embedded VPS Storage File Browser & Cleanup */}
          <button
            type="button"
            onClick={() => {
              setBrowserOpen((prev) => !prev);
              setBrowserError(null);
              setConfirmDeletePath(null);
              setConfirmBatchDelete(false);
            }}
            aria-expanded={browserOpen}
            className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-white/10 bg-card/75 px-3 py-2 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-card hover:text-white"
          >
            <span className="inline-flex items-center gap-2">
              <FolderOpen className="size-3.5 shrink-0 text-sky-300" />
              <span>Jelajahi &amp; Bersihkan File VPS</span>
            </span>
            <ChevronDown
              className={cn(
                'size-3.5 shrink-0 text-zinc-400 transition-transform duration-200',
                browserOpen && 'rotate-180'
              )}
            />
          </button>

          {/* Embedded File Browser & Storage Cleanup Panel */}
          {browserOpen ? (
            <div className="space-y-2.5 rounded-xl border border-line bg-card/90 p-2.5">
              {/* Search + Refresh */}
              <div className="flex items-center gap-1.5">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-zinc-500" />
                  <Input
                    value={searchInput}
                    onChange={(e) => {
                      setSearchInput(e.target.value);
                      setSelectedPaths([]);
                      setConfirmDeletePath(null);
                      setConfirmBatchDelete(false);
                    }}
                    placeholder="Cari file di penyimpanan VPS..."
                    className="h-8 pr-7 pl-8 text-xs"
                  />
                  {searchInput ? (
                    <button
                      type="button"
                      onClick={() => setSearchInput('')}
                      aria-label="Hapus pencarian file VPS"
                      className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-zinc-400 hover:text-white"
                    >
                      <X className="size-3.5" />
                    </button>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={() => void filesQuery.refetch()}
                  disabled={filesQuery.isFetching}
                  title="Muat ulang daftar file VPS"
                  aria-label="Muat ulang daftar file VPS"
                  className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-line bg-elevated text-zinc-300 transition-colors hover:border-white/25 hover:text-white disabled:opacity-50"
                >
                  <RefreshCw className={cn('size-3.5', filesQuery.isFetching && 'animate-spin')} />
                </button>
              </div>

              {/* Breadcrumbs */}
              {!debouncedSearch ? (
                <div className="scrollbar-none flex items-center gap-1 overflow-x-auto text-[11px]">
                  {dirSegments.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => navigateDir(dirSegments.slice(0, -1).join('/'))}
                      aria-label="Folder induk"
                      className="mr-0.5 inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md border border-line bg-elevated text-zinc-300 hover:text-white"
                    >
                      <ArrowLeft className="size-3" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => navigateDir('')}
                    className={cn(
                      'shrink-0 rounded-md px-1.5 py-0.5',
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
                          onClick={() => navigateDir(targetPath)}
                          className={cn(
                            'max-w-[120px] truncate rounded-md px-1.5 py-0.5',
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

              {/* Bulk selection & batch delete bar */}
              {allFiles.length > 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-elevated/60 px-2.5 py-1.5 text-[11px]">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-zinc-300 select-none">
                    <input
                      type="checkbox"
                      checked={selectedPaths.length > 0 && selectedPaths.length === allFiles.length}
                      onChange={toggleSelectAllFiles}
                      disabled={deletingBatch || deletingPath !== null}
                      className="size-3.5 cursor-pointer accent-primary"
                    />
                    <span>
                      {selectedPaths.length > 0
                        ? `${selectedPaths.length} dipilih (${formatFileSize(selectedTotalBytes)})`
                        : `Pilih semua (${allFiles.length} file)`}
                    </span>
                  </label>

                  {selectedPaths.length > 0 ? (
                    confirmBatchDelete ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={deletingBatch}
                          onClick={() => setConfirmBatchDelete(false)}
                          className="cursor-pointer rounded-md px-2 py-1 text-[10px] font-medium text-zinc-400 hover:bg-white/8 hover:text-white"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          disabled={deletingBatch}
                          onClick={() => void handleDeleteBatch()}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/25 px-2 py-1 text-[10px] font-semibold text-rose-100 transition-colors hover:bg-rose-500/35 disabled:opacity-50"
                        >
                          {deletingBatch ? (
                            <Loader2 className="size-3 animate-spin" />
                          ) : (
                            <Trash2 className="size-3" />
                          )}
                          Ya, Hapus ({selectedPaths.length})
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={deletingBatch || deletingPath !== null}
                        onClick={() => {
                          setConfirmDeletePath(null);
                          setConfirmBatchDelete(true);
                        }}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-rose-500/35 bg-rose-500/15 px-2 py-1 text-[10px] font-medium text-rose-200 transition-colors hover:bg-rose-500/25 disabled:opacity-50"
                      >
                        <Trash2 className="size-3" />
                        Hapus Terpilih
                      </button>
                    )
                  ) : null}
                </div>
              ) : null}

              {/* Browser / Delete error banner */}
              {browserError || queryErrorText ? (
                <div className="rounded-lg border border-rose-500/35 bg-rose-500/12 px-2.5 py-2 text-[11px] leading-relaxed text-rose-200">
                  {browserError || queryErrorText}
                </div>
              ) : null}

              {/* Folder & File List */}
              {filesQuery.isPending ? (
                <div className="flex items-center justify-center gap-2 py-6 text-xs text-zinc-400">
                  <Loader2 className="size-4 animate-spin text-sky-400" />
                  <span>Memuat daftar file VPS...</span>
                </div>
              ) : folders.length === 0 && allFiles.length === 0 ? (
                <div className="rounded-lg border border-dashed border-line py-6 text-center text-[11px] text-zinc-400">
                  {debouncedSearch
                    ? `Tidak ada file yang cocok dengan "${debouncedSearch}".`
                    : 'Folder ini kosong.'}
                </div>
              ) : (
                <div className="max-h-64 space-y-1.5 overflow-y-auto pr-0.5">
                  {folders.map((folder) => {
                    const isProtected =
                      Boolean(folder.protected) || PROTECTED_ROOT_FOLDERS.has(folder.relPath);
                    const isConfirming = confirmDeletePath === folder.relPath;
                    const isDeletingThis = deletingPath === folder.relPath;
                    return (
                      <div
                        key={folder.relPath}
                        className="flex items-center justify-between gap-2 rounded-lg border border-line bg-elevated/55 px-2.5 py-2 transition-colors hover:border-white/20 hover:bg-elevated"
                      >
                        <button
                          type="button"
                          onClick={() => navigateDir(folder.relPath)}
                          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                        >
                          <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-amber-500/12 text-amber-300">
                            <Folder className="size-3.5" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-medium text-zinc-100">
                              {folder.name}
                            </p>
                            {typeof folder.itemCount === 'number' ? (
                              <p className="font-mono text-[10px] text-zinc-400">
                                {folder.itemCount} file
                                {typeof folder.sizeBytes === 'number'
                                  ? ` • ${formatFileSize(folder.sizeBytes)}`
                                  : ''}
                              </p>
                            ) : null}
                          </div>
                        </button>

                        <div className="flex shrink-0 items-center gap-1">
                          {!isProtected ? (
                            isConfirming ? (
                              <>
                                <button
                                  type="button"
                                  disabled={isDeletingThis}
                                  onClick={() =>
                                    void handleDeleteSingle(folder.relPath, folder.name)
                                  }
                                  className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/25 px-2 text-[10px] font-semibold text-rose-100 hover:bg-rose-500/35 disabled:opacity-50"
                                >
                                  {isDeletingThis ? (
                                    <Loader2 className="size-2.5 animate-spin" />
                                  ) : (
                                    'Hapus?'
                                  )}
                                </button>
                                <button
                                  type="button"
                                  disabled={isDeletingThis}
                                  onClick={() => setConfirmDeletePath(null)}
                                  aria-label="Batal hapus folder"
                                  className="flex size-6 cursor-pointer items-center justify-center rounded-md text-zinc-400 hover:bg-white/10 hover:text-white"
                                >
                                  <X className="size-3" />
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                disabled={deletingBatch || deletingPath !== null}
                                onClick={() => {
                                  setConfirmBatchDelete(false);
                                  setConfirmDeletePath(folder.relPath);
                                }}
                                title={`Hapus folder ${folder.name}`}
                                aria-label={`Hapus folder ${folder.name}`}
                                className="flex size-7 cursor-pointer items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-50"
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                            )
                          ) : null}
                          <button
                            type="button"
                            onClick={() => navigateDir(folder.relPath)}
                            aria-label={`Buka folder ${folder.name}`}
                            className="flex size-6 cursor-pointer items-center justify-center text-zinc-500 hover:text-zinc-200"
                          >
                            <ChevronRight className="size-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  {allFiles.map((file) => {
                    const checked = selectedSet.has(file.relPath);
                    const isConfirming = confirmDeletePath === file.relPath;
                    const isDeletingThis = deletingPath === file.relPath;
                    return (
                      <div
                        key={file.relPath}
                        className={cn(
                          'flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 transition-colors',
                          checked
                            ? 'border-primary/45 bg-primary/10'
                            : 'border-line bg-background/45 hover:border-white/15'
                        )}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelectFile(file.relPath)}
                            disabled={deletingBatch || isDeletingThis}
                            aria-label={`Pilih ${file.name}`}
                            className="size-3.5 shrink-0 cursor-pointer accent-primary"
                          />
                          <span
                            className={cn(
                              'flex h-6 min-w-9 shrink-0 items-center justify-center rounded-md px-1 font-mono text-[9px] font-semibold uppercase',
                              file.extension === 'mkv'
                                ? 'border border-indigo-400/35 bg-indigo-500/15 text-indigo-200'
                                : file.extension === 'mp4'
                                  ? 'border border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                                  : 'border border-line bg-elevated text-zinc-300'
                            )}
                          >
                            {file.extension}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p
                              className="truncate text-xs font-medium text-zinc-100"
                              title={file.name}
                            >
                              {file.name}
                            </p>
                            <p
                              className="truncate font-mono text-[10px] text-zinc-400"
                              title={file.relPath}
                            >
                              {formatFileSize(file.sizeBytes)}
                              {debouncedSearch ? ` • ${file.relPath}` : ''}
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {isConfirming ? (
                            <>
                              <button
                                type="button"
                                disabled={isDeletingThis}
                                onClick={() => void handleDeleteSingle(file.relPath, file.name)}
                                className="inline-flex h-6.5 cursor-pointer items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/25 px-2 text-[10px] font-semibold text-rose-100 hover:bg-rose-500/35 disabled:opacity-50"
                              >
                                {isDeletingThis ? (
                                  <Loader2 className="size-3 animate-spin" />
                                ) : (
                                  'Hapus?'
                                )}
                              </button>
                              <button
                                type="button"
                                disabled={isDeletingThis}
                                onClick={() => setConfirmDeletePath(null)}
                                aria-label="Batal hapus file"
                                className="flex size-6.5 cursor-pointer items-center justify-center rounded-md text-zinc-400 hover:bg-white/10 hover:text-white"
                              >
                                <X className="size-3" />
                              </button>
                            </>
                          ) : (
                            <>
                              {file.streamUrl ? (
                                <a
                                  href={file.streamUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="Buka stream di tab baru"
                                  aria-label={`Buka ${file.name}`}
                                  className="hidden size-7 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-white/8 hover:text-white sm:flex"
                                >
                                  <ExternalLink className="size-3.5" />
                                </a>
                              ) : null}
                              <button
                                type="button"
                                disabled={deletingBatch || deletingPath !== null}
                                onClick={() => {
                                  setConfirmBatchDelete(false);
                                  setConfirmDeletePath(file.relPath);
                                }}
                                title={`Hapus ${file.name}`}
                                aria-label={`Hapus ${file.name}`}
                                className="flex size-7 cursor-pointer items-center justify-center rounded-md border border-rose-500/20 bg-rose-500/10 text-rose-300 transition-colors hover:border-rose-500/40 hover:bg-rose-500/20 disabled:opacity-50"
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Offline / Unreachable Error Banner */}
      {error || (configured && !reachable && status?.error) ? (
        <div className="rounded-lg border border-rose-500/35 bg-rose-500/12 px-3 py-2 text-[11px] text-rose-200">
          {error || status?.error}
        </div>
      ) : null}

      {/* Config Form */}
      {showForm ? (
        <div className="space-y-2">
          <div className="relative">
            <Link2 className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-zinc-500" />
            <Input
              type="url"
              value={baseUrlValue}
              onChange={(e) => setUrlDraft(e.target.value)}
              placeholder="https://media.rich-isle.nyc.boxd.sh"
              className="h-9 pl-8.5 text-xs"
              disabled={busyAction !== null}
            />
          </div>

          <div className="relative">
            <KeyRound className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-zinc-500" />
            <Input
              type="password"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleSave();
                }
              }}
              placeholder={
                status?.hasApiKey
                  ? `API Key tersimpan (${status.apiKeyMasked || '••••'}) — kosongkan jika tetap`
                  : 'Masukkan VPS API Key...'
              }
              className="h-9 pl-8.5 text-xs"
              disabled={busyAction !== null}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <Button
              type="button"
              size="sm"
              disabled={busyAction !== null}
              onClick={() => void handleSave()}
              className="h-8 px-3 text-xs"
            >
              {busyAction === 'save' ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Server className="size-3.5" />
              )}
              Simpan &amp; Uji Koneksi
            </Button>

            {configured && status?.source === 'd1' ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busyAction !== null}
                onClick={() => void handleClear()}
                className="ml-auto h-8 px-2.5 text-xs text-rose-300 hover:bg-rose-500/12 hover:text-rose-200"
              >
                {busyAction === 'clear' ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Trash2 className="size-3.5" />
                )}
                Hapus
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
