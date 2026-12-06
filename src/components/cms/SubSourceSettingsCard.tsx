import {
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  Subtitles,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { clearSubsourceSettings, fetchSubsourceStatus, saveSubsourceSettings } from '@/lib/api';
import { showToast } from '@/lib/uiPrompt';
import { cn } from '@/lib/utils';
import type { SubsourceStatusResponse } from '@/types/media';

interface SubSourceSettingsCardProps {
  status?: SubsourceStatusResponse;
  isLoading: boolean;
  onStatusChange: () => void;
}

export function SubSourceSettingsCard({
  status,
  isLoading,
  onStatusChange,
}: SubSourceSettingsCardProps) {
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [editing, setEditing] = useState(false);
  const [busyAction, setBusyAction] = useState<'save' | 'test' | 'clear' | null>(null);
  const [testNote, setTestNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const configured = Boolean(status?.configured);
  const showForm = !configured || editing;

  const handleSave = async () => {
    setError(null);
    setTestNote(null);
    const trimmed = apiKeyInput.trim();
    if (trimmed.length < 12) {
      setError('SubSource API Key wajib diisi (minimal 12 karakter, mis. sk_...).');
      return;
    }

    setBusyAction('save');
    try {
      const res = await saveSubsourceSettings(trimmed);
      setApiKeyInput('');
      setEditing(false);
      if (res.verified) {
        setTestNote('API Key valid dan terhubung ke SubSource API v1.');
        showToast('SubSource API Key tersimpan & terverifikasi', 'success');
      } else {
        setTestNote(res.error || 'API Key tersimpan.');
        showToast('SubSource API Key disimpan', 'success');
      }
      onStatusChange();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan SubSource API Key.';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleTest = async () => {
    setError(null);
    setTestNote(null);
    setBusyAction('test');
    try {
      const res = await fetchSubsourceStatus(true);
      if (res.verified) {
        setTestNote('Koneksi SubSource API v1 aktif (filter Indonesia & English siap).');
        showToast('Koneksi SubSource API aktif', 'success');
      } else {
        const msg = res.error || 'SubSource API gagal dihubungi.';
        setError(msg);
        showToast(msg, 'error');
      }
      onStatusChange();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menguji koneksi SubSource API.';
      setError(msg);
    } finally {
      setBusyAction(null);
    }
  };

  const handleClear = async () => {
    setError(null);
    setTestNote(null);
    setBusyAction('clear');
    try {
      await clearSubsourceSettings();
      setApiKeyInput('');
      setEditing(false);
      showToast('SubSource API Key berhasil dihapus', 'success');
      onStatusChange();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menghapus SubSource API Key.';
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
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-card text-emerald-300">
            <Subtitles className="size-4" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="text-xs font-semibold text-white sm:text-sm">
                SubSource Subtitle API
              </h3>
              {isLoading ? (
                <Badge variant="muted">Memeriksa...</Badge>
              ) : configured ? (
                <Badge variant="emerald">
                  <CheckCircle2 className="size-2.5" />
                  Aktif
                </Badge>
              ) : (
                <Badge variant="muted">Belum Diatur</Badge>
              )}
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-400">
              Cari &amp; unduh subtitle online otomatis (khusus{' '}
              <strong className="text-zinc-200">Indonesia</strong> &amp;{' '}
              <strong className="text-zinc-200">English</strong>) langsung untuk digabung ke video.
            </p>
          </div>
        </div>

        <a
          href="https://subsource.net/api-docs"
          target="_blank"
          rel="noopener noreferrer"
          title="Dokumentasi SubSource API"
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-line bg-card px-2 text-[10px] font-medium text-zinc-400 transition-colors hover:border-white/25 hover:text-white"
        >
          Docs
          <ExternalLink className="size-2.5" />
        </a>
      </div>

      {configured && !editing ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/8 px-3 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <KeyRound className="size-3.5 shrink-0 text-emerald-300" />
            <code className="truncate font-mono text-[11px] text-emerald-100">
              {status?.apiKeyMasked || 'sk_••••'}
            </code>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="glass"
              size="sm"
              disabled={busyAction !== null}
              onClick={() => void handleTest()}
              className="h-7 px-2.5 text-[11px]"
            >
              <RefreshCw className={cn('size-3', busyAction === 'test' && 'animate-spin')} />
              Uji
            </Button>
            <Button
              type="button"
              variant="glass"
              size="sm"
              disabled={busyAction !== null}
              onClick={() => setEditing(true)}
              className="h-7 px-2.5 text-[11px]"
            >
              Ubah
            </Button>
          </div>
        </div>
      ) : null}

      {testNote ? (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-[11px] text-emerald-200">
          {testNote}
        </div>
      ) : null}

      {error ? (
        <div className="rounded-lg border border-rose-500/35 bg-rose-500/12 px-3 py-2 text-[11px] text-rose-200">
          {error}
        </div>
      ) : null}

      {showForm ? (
        <div className="space-y-2">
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
                configured
                  ? `API Key tersimpan (${status?.apiKeyMasked || 'sk_••••'}) — tempel key baru`
                  : 'Masukkan SubSource API Key (sk_...)...'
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
                <Subtitles className="size-3.5" />
              )}
              Simpan &amp; Verifikasi
            </Button>

            {editing ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busyAction !== null}
                onClick={() => {
                  setEditing(false);
                  setApiKeyInput('');
                  setError(null);
                }}
                className="h-8 px-2.5 text-xs"
              >
                Batal
              </Button>
            ) : null}

            {configured && status?.source === 'd1' ? (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={busyAction !== null}
                onClick={() => void handleClear()}
                className="ml-auto h-8 px-2.5 text-xs"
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
