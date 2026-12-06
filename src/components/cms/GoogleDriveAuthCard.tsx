import {
  Check,
  CheckCircle2,
  Copy,
  FileJson,
  HardDrive,
  Link2,
  Loader2,
  LogIn,
  LogOut,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { logoutGoogleDrive, startGoogleDriveAuth } from '@/lib/api';
import { showToast } from '@/lib/uiPrompt';
import type { GoogleDriveStatus } from '@/types/media';

interface GoogleDriveAuthCardProps {
  status?: GoogleDriveStatus;
  isLoading: boolean;
  onStatusChange: () => void;
}

export function GoogleDriveAuthCard({
  status,
  isLoading,
  onStatusChange,
}: GoogleDriveAuthCardProps) {
  const [rawUrlDraft, setRawUrlDraft] = useState<string | null>(null);
  const [editingConfig, setEditingConfig] = useState(false);
  const [busyAction, setBusyAction] = useState<'auth' | 'logout' | 'clear' | null>(null);
  const [error, setError] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('gdrive_error');
  });
  const [copiedUri, setCopiedUri] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const rawUrlInput = rawUrlDraft ?? status?.credentialsUrl ?? '';

  // Listen for OAuth popup completion via postMessage (same-origin only)
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as {
        type?: string;
        ok?: boolean;
        email?: string | null;
        error?: string | null;
      } | null;
      if (!data || data.type !== 'cv-gdrive-auth') return;

      setBusyAction(null);
      if (data.ok) {
        setError(null);
        setEditingConfig(false);
        showToast(
          data.email
            ? `Google Drive berhasil terhubung (${data.email})`
            : 'Google Drive berhasil terhubung',
          'success'
        );
        onStatusChange();
      } else {
        const msg = data.error || 'Otorisasi Google Drive gagal.';
        setError(msg);
        showToast(msg, 'error');
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [onStatusChange]);

  // Handle full-page redirect fallback (?gdrive=connected or ?gdrive_error=...)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const gdriveState = params.get('gdrive');
    const gdriveError = params.get('gdrive_error');
    if (!gdriveState && !gdriveError) return;

    if (gdriveState === 'connected') {
      showToast('Google Drive berhasil terhubung', 'success');
      onStatusChange();
    } else if (gdriveError) {
      showToast(gdriveError, 'error');
    }

    params.delete('gdrive');
    params.delete('gdrive_error');
    const nextSearch = params.toString();
    const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', cleanUrl);
  }, [onStatusChange]);

  const launchOAuthFlow = async (payload?: {
    credentials_url?: string;
    credentials_json?: string;
  }) => {
    setError(null);
    setBusyAction('auth');
    try {
      const result = await startGoogleDriveAuth(payload);
      if (result.credentialsUrl) {
        setRawUrlDraft(result.credentialsUrl);
      }

      const width = 520;
      const height = 640;
      const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
      const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
      const popup = window.open(
        result.authUrl,
        'cv-gdrive-oauth-popup',
        `width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`
      );

      if (!popup || popup.closed) {
        // Fallback when browser blocks popups: redirect current window
        window.location.assign(result.authUrl);
        return;
      }

      popup.focus();
      onStatusChange();
      setBusyAction(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memulai Quick Auth Google Drive.';
      setError(msg);
      showToast(msg, 'error');
      setBusyAction(null);
    }
  };

  const handleQuickAuthSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUrl = rawUrlInput.trim();
    if (trimmedUrl) {
      void launchOAuthFlow({ credentials_url: trimmedUrl });
    } else if (status?.configured) {
      void launchOAuthFlow();
    } else {
      setError(
        'Masukkan Raw URL file credentials.json (Gist / GitHub Raw) atau unggah file credentials.json.'
      );
    }
  };

  const handleLocalJsonUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 64 * 1024) {
      setError('Ukuran file credentials.json terlalu besar (maksimal 64 KB).');
      return;
    }
    try {
      const text = await file.text();
      await launchOAuthFlow({ credentials_json: text });
    } catch {
      setError('Gagal membaca file credentials.json lokal.');
    }
  };

  const handleLogoutDrive = async (clearConfig = false) => {
    setError(null);
    setBusyAction(clearConfig ? 'clear' : 'logout');
    try {
      await logoutGoogleDrive({ clearConfig });
      if (clearConfig) {
        setRawUrlDraft('');
        setEditingConfig(false);
        showToast('Sesi & konfigurasi Google Drive berhasil dihapus', 'success');
      } else {
        showToast('Sesi Google Drive berhasil logout', 'success');
      }
      onStatusChange();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal logout dari Google Drive.';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyRedirectUri = async () => {
    const uri = status?.redirectUri || `${window.location.origin}/api/admin/gdrive/callback`;
    try {
      await navigator.clipboard.writeText(uri);
      setCopiedUri(true);
      showToast('Redirect URI disalin ke clipboard', 'success');
      window.setTimeout(() => setCopiedUri(false), 1800);
    } catch {
      showToast('Gagal menyalin Redirect URI', 'error');
    }
  };

  const connected = Boolean(status?.connected);
  const configured = Boolean(status?.configured);
  const account = status?.account;
  const redirectUri =
    status?.redirectUri ||
    (typeof window !== 'undefined' ? `${window.location.origin}/api/admin/gdrive/callback` : '');

  const showConfigForm = !connected || editingConfig;

  return (
    <section
      aria-label="Integrasi Google Drive Quick Auth"
      className="mb-6 rounded-2xl border border-line bg-card p-4 sm:p-5"
    >
      <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
        <div className="flex min-w-0 items-start gap-3 sm:items-center">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-elevated text-indigo-300">
            <HardDrive className="size-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-white">Google Drive Quick Auth</h2>
              {isLoading ? (
                <Badge variant="muted">Memeriksa...</Badge>
              ) : connected ? (
                <Badge variant="emerald">
                  <CheckCircle2 className="size-2.5" />
                  Terhubung
                </Badge>
              ) : configured ? (
                <Badge variant="amber">credentials.json Siap</Badge>
              ) : (
                <Badge variant="muted">Belum Terhubung</Badge>
              )}
              <Badge variant="glass">OAuth Web • MP4/MKV</Badge>
            </div>

            {connected && account ? (
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-300">
                {account.picture ? (
                  <img
                    src={account.picture}
                    alt={account.name || account.email || 'Google Account'}
                    className="size-4 rounded-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : null}
                <span className="truncate font-medium text-white">
                  {account.name || account.email || 'Akun Google'}
                </span>
                {account.email && account.name ? (
                  <span className="truncate text-zinc-400">({account.email})</span>
                ) : null}
                <span className="hidden text-zinc-600 sm:inline">•</span>
                <span className="text-emerald-300/90">
                  Opsi &ldquo;Upload from Drive&rdquo; aktif di form konten
                </span>
              </div>
            ) : (
              <p className="mt-1 text-xs text-zinc-400">
                Sisipkan Raw URL <code className="text-zinc-200">credentials.json</code> (GitHub Raw
                / Gist Raw) dari Google OAuth Client tipe Web untuk login &amp; browsing video
                MP4/MKV langsung di CMS.
              </p>
            )}
          </div>
        </div>

        {/* Action controls when already connected */}
        {connected ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="glass"
              size="sm"
              onClick={() => setEditingConfig((prev) => !prev)}
            >
              <Link2 className="size-3.5 text-indigo-300" />
              {editingConfig ? 'Tutup Config' : 'Ganti URL / Akun'}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busyAction !== null}
              onClick={() => void handleLogoutDrive(false)}
            >
              {busyAction === 'logout' ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <LogOut className="size-3.5 text-rose-300" />
              )}
              Logout Drive
            </Button>
          </div>
        ) : null}
      </div>

      {error ? (
        <div className="mt-3 rounded-xl border border-rose-500/35 bg-rose-500/12 px-3.5 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      ) : null}

      {showConfigForm ? (
        <div className="mt-3.5 space-y-3 border-t border-line pt-3.5">
          <form
            onSubmit={handleQuickAuthSubmit}
            className="flex flex-col gap-2 sm:flex-row sm:items-center"
          >
            <div className="relative flex-1">
              <Link2 className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-500" />
              <Input
                type="url"
                value={rawUrlInput}
                onChange={(e) => setRawUrlDraft(e.target.value)}
                placeholder="https://gist.githubusercontent.com/.../raw/credentials.json atau raw.githubusercontent.com/..."
                className="h-9 pl-9 text-xs sm:text-sm"
                disabled={busyAction !== null}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleLocalJsonUpload(e)}
                className="hidden"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busyAction !== null}
                onClick={() => fileInputRef.current?.click()}
                className="h-9"
              >
                <FileJson className="size-3.5 text-indigo-300" />
                Upload JSON
              </Button>

              <Button
                type="submit"
                size="sm"
                disabled={busyAction !== null}
                className="h-9 px-4"
              >
                {busyAction === 'auth' ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <LogIn className="size-3.5" />
                )}
                {connected
                  ? 'Ganti Akun / Re-Auth'
                  : configured && !rawUrlInput.trim()
                    ? 'Quick Login Google'
                    : 'Quick Auth Google'}
              </Button>

              {configured ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busyAction !== null}
                  onClick={() => void handleLogoutDrive(true)}
                  className="h-9 text-rose-300 hover:bg-rose-500/12 hover:text-rose-200"
                >
                  {busyAction === 'clear' ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="size-3.5" />
                  )}
                  Hapus Config
                </Button>
              ) : null}
            </div>
          </form>

          {/* Authorized Redirect URI helper + read-only security info */}
          <div className="flex flex-col justify-between gap-2 rounded-xl border border-line bg-elevated/60 px-3 py-2 text-[11px] text-zinc-400 md:flex-row md:items-center">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <ShieldCheck className="size-3.5 shrink-0 text-emerald-400" />
              <span className="shrink-0 font-medium text-zinc-300">Authorized Redirect URI:</span>
              <code className="truncate rounded bg-black/45 px-1.5 py-0.5 font-mono text-[10px] text-indigo-200">
                {redirectUri}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyRedirectUri()}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-line bg-card px-2 py-0.5 text-[10px] font-medium text-zinc-200 transition-colors hover:border-white/25 hover:text-white"
              >
                {copiedUri ? (
                  <>
                    <Check className="size-2.5 text-emerald-400" />
                    Disalin
                  </>
                ) : (
                  <>
                    <Copy className="size-2.5" />
                    Salin
                  </>
                )}
              </button>
            </div>

            {status?.clientIdMasked ? (
              <span className="shrink-0 font-mono text-[10px] text-zinc-500">
                Client: {status.clientIdMasked}
              </span>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
