import {
  AlertTriangle,
  CheckCircle2,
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

function formatGigabytes(bytes: number | null | undefined): string | null {
  if (!bytes || bytes <= 0) return null;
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
  const freeDisk = formatGigabytes(health?.disk?.freeBytes);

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
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-card text-sky-300">
            <Server className="size-4" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="text-xs font-semibold text-white sm:text-sm">
                Backend VPS (FastAPI)
              </h3>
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
            <p className="mt-0.5 text-[11px] text-zinc-400">
              {configured && reachable
                ? 'Upload from Server (VPS), aria2c, Encode AAC & Softsub aktif di form konten.'
                : 'Hubungkan server FastAPI VPS untuk browsing lokal, download aria2c, encode FFmpeg & mkvmerge.'}
            </p>
          </div>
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

      {/* Online Status Summary & Binary Readiness */}
      {configured && reachable && health ? (
        <div className="space-y-2 rounded-xl border border-emerald-500/25 bg-emerald-500/8 px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <code className="truncate font-mono text-[11px] text-emerald-100">
              {status?.baseUrl}
            </code>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="glass"
                size="sm"
                onClick={() => setEditing((prev) => !prev)}
                className="h-7 px-2.5 text-[11px]"
              >
                {editing ? 'Tutup' : 'Ubah'}
              </Button>
            </div>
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
            {freeDisk ? <Badge variant="glass">Disk bebas: {freeDisk}</Badge> : null}
          </div>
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
