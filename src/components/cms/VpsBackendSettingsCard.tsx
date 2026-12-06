import {
  AlertTriangle,
  CheckCircle2,
  HardDrive,
  KeyRound,
  Link2,
  Loader2,
  RefreshCw,
  Server,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { clearVpsSettings, saveVpsSettings } from '@/lib/api';
import { showToast } from '@/lib/uiPrompt';
import { cn } from '@/lib/utils';
import type { VpsStatusResponse } from '@/types/media';

interface VpsBackendSettingsCardProps {
  status?: VpsStatusResponse;
  isLoading: boolean;
  onStatusChange: () => void;
}

function formatStorageBytes(bytes: number | null | undefined): string | null {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return null;
  const tb = bytes / (1024 * 1024 * 1024 * 1024);
  if (tb >= 1) {
    return `${tb >= 10 ? tb.toFixed(1) : tb.toFixed(2)} TB`;
  }
  const gb = bytes / (1024 * 1024 * 1024);
  return `${gb >= 10 ? gb.toFixed(1) : gb.toFixed(2)} GB`;
}

export function VpsBackendSettingsCard({
  status,
  isLoading,
  onStatusChange,
}: VpsBackendSettingsCardProps) {
  const [urlDraft, setUrlDraft] = useState<string | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [editing, setEditing] = useState(false);
  const [busyAction, setBusyAction] = useState<'save' | 'clear' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const baseUrlValue = urlDraft ?? status?.baseUrl ?? '';
  const configured = Boolean(status?.configured);
  const reachable = Boolean(status?.reachable);
  const health = status?.health;
  const freeBytes = health?.disk?.freeBytes ?? null;
  const totalBytes = health?.disk?.totalBytes ?? null;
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
            onClick={onStatusChange}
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

      {/* Online Status Summary, Binary Readiness & Disk Storage Bar */}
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
