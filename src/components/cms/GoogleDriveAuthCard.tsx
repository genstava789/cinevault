import {
  Check,
  CheckCircle2,
  Copy,
  FileJson,
  HardDrive,
  HelpCircle,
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
  const [guideOpen, setGuideOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<'auth' | 'logout' | 'clear' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedUri, setCopiedUri] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const rawUrlInput = rawUrlDraft ?? status?.credentialsUrl ?? '';

  // Sync error/closing state when OAuth popup notifies parent window
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as {
        type?: string;
        ok?: boolean;
        error?: string | null;
      } | null;
      if (!data || data.type !== 'cv-gdrive-auth') return;

      setBusyAction(null);
      if (data.ok) {
        setError(null);
        setEditingConfig(false);
      } else {
        setError(data.error || 'Otorisasi Google Drive gagal.');
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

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

  const handleTriggerQuickAuth = () => {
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

  const sampleCredentialsSnippet = JSON.stringify(
    {
      web: {
        client_id: '1234567890-xxxx.apps.googleusercontent.com',
        project_id: 'cinevault-drive',
        auth_uri: 'https://accounts.google.com/o/oauth2/auth',
        token_uri: 'https://oauth2.googleapis.com/token',
        client_secret: 'GOCSPX-xxxxxxxxxxxx',
        redirect_uris: [redirectUri || 'https://domain-anda/api/admin/gdrive/callback'],
      },
    },
    null,
    2
  );

  return (
    <div className="space-y-3 rounded-xl border border-line bg-elevated/45 p-3.5">
      {/* Header Row: Icon aligned with Title only; Description uses full card width */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-card text-indigo-300">
              <HardDrive className="size-3.5" />
            </span>
            <h3 className="text-xs font-semibold text-white sm:text-sm">Google Drive Quick Auth</h3>
            <button
              type="button"
              onClick={() => setGuideOpen(true)}
              title="Panduan setup credentials.json"
              aria-label="Panduan setup credentials.json"
              className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full border border-line bg-card text-zinc-400 transition-colors hover:border-indigo-400/50 hover:bg-indigo-500/15 hover:text-indigo-200 focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:outline-none"
            >
              <HelpCircle className="size-3.5" />
            </button>
            {isLoading ? (
              <Badge variant="muted">Memeriksa...</Badge>
            ) : connected ? (
              <Badge variant="emerald">
                <CheckCircle2 className="size-2.5" />
                Terhubung
              </Badge>
            ) : configured ? (
              <Badge variant="amber">JSON Siap</Badge>
            ) : (
              <Badge variant="muted">Belum Terhubung</Badge>
            )}
          </div>
        </div>
        <p className="text-[11px] leading-relaxed text-zinc-400">
          {connected
            ? 'Opsi "Upload from Drive" (MP4/MKV) aktif di form konten.'
            : 'Sisipkan Raw URL credentials.json (Gist / GitHub Raw) untuk login cepat.'}
        </p>
      </div>

      {/* Connected Account Summary */}
      {connected && account ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/8 px-3 py-2">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              {account.picture ? (
                <img
                  src={account.picture}
                  alt={account.name || account.email || 'Akun Google'}
                  className="size-6 shrink-0 rounded-full object-cover ring-1 ring-white/15"
                  referrerPolicy="no-referrer"
                />
              ) : null}
              <div className="min-w-0 flex-1">
                <p
                  className="truncate text-xs font-medium text-white"
                  title={account.name || account.email || 'Akun Google'}
                >
                  {account.name || account.email || 'Akun Google'}
                </p>
                {account.email && account.name ? (
                  <p className="truncate font-mono text-[10px] text-zinc-400" title={account.email}>
                    {account.email}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                type="button"
                variant="glass"
                size="sm"
                onClick={() => setEditingConfig((prev) => !prev)}
                className="h-7 px-2.5 text-[11px]"
              >
                <Link2 className="size-3 text-indigo-300" />
                {editingConfig ? 'Tutup' : 'Ganti'}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busyAction !== null}
                onClick={() => void handleLogoutDrive(false)}
                className="h-7 px-2.5 text-[11px]"
              >
                {busyAction === 'logout' ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <LogOut className="size-3 text-rose-300" />
                )}
                Logout
              </Button>
            </div>
          </div>

          {!status?.canUpload ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
              <span>
                Sesi saat ini hanya izin baca. Aktifkan izin <strong>drive.file</strong> agar hasil
                encode/subtitle VPS bisa langsung diunggah ke Google Drive.
              </span>
              <Button
                type="button"
                size="sm"
                disabled={busyAction !== null}
                onClick={() => handleTriggerQuickAuth()}
                className="h-7 shrink-0 px-2.5 text-[11px]"
              >
                {busyAction === 'auth' ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <HardDrive className="size-3" />
                )}
                Aktifkan Izin Upload
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <div className="rounded-lg border border-rose-500/35 bg-rose-500/12 px-3 py-2 text-[11px] text-rose-200">
          {error}
        </div>
      ) : null}

      {/* Raw URL Input + Quick Auth Controls */}
      {showConfigForm ? (
        <div className="space-y-2.5">
          <div className="relative">
            <Link2 className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-zinc-500" />
            <Input
              type="url"
              value={rawUrlInput}
              onChange={(e) => setRawUrlDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleTriggerQuickAuth();
                }
              }}
              placeholder="https://gist.githubusercontent.com/.../raw/credentials.json"
              className="h-9 pl-8.5 text-xs"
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
              size="sm"
              disabled={busyAction !== null}
              onClick={handleTriggerQuickAuth}
              className="h-8 px-3 text-xs"
            >
              {busyAction === 'auth' ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <LogIn className="size-3.5" />
              )}
              {connected
                ? 'Re-Auth Google'
                : configured && !rawUrlInput.trim()
                  ? 'Quick Login Google'
                  : 'Quick Auth Google'}
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busyAction !== null}
              onClick={() => fileInputRef.current?.click()}
              className="h-8 px-2.5 text-xs"
            >
              <FileJson className="size-3.5 text-indigo-300" />
              Upload JSON
            </Button>

            {configured ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busyAction !== null}
                onClick={() => void handleLogoutDrive(true)}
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

          {/* Compact Redirect URI copy helper */}
          <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-card/80 px-2.5 py-1.5 text-[10px]">
            <p className="min-w-0 flex-1 truncate font-mono" title={redirectUri}>
              <span className="text-zinc-400">Redirect URI: </span>
              <code className="text-indigo-200">{redirectUri}</code>
            </p>
            <button
              type="button"
              onClick={() => void handleCopyRedirectUri()}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-line bg-elevated px-2 py-1 text-[10px] font-medium text-zinc-200 transition-colors hover:border-white/25 hover:text-white"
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
        </div>
      ) : null}

      {/* Credentials.json Setup Guide Popup Modal */}
      <Dialog open={guideOpen} onOpenChange={setGuideOpen}>
        <DialogContent mobileSheet className="gap-0 p-0 sm:max-w-lg">
          <DialogHeader className="mb-0 shrink-0 border-b border-line px-4 pt-2 pr-12 pb-3.5 sm:px-5 sm:py-4 sm:pr-12">
            <div className="flex items-center gap-2">
              <span className="flex size-7 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-300 ring-1 ring-indigo-400/35">
                <FileJson className="size-4" />
              </span>
              <DialogTitle className="text-sm font-semibold sm:text-base">
                Panduan Setup credentials.json
              </DialogTitle>
            </div>
            <DialogDescription className="mt-1 text-xs">
              Langkah cepat membuat Google OAuth Client tipe Web dan menyisipkan Raw URL-nya di CMS.
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-xs text-zinc-300">
            <ol className="space-y-3">
              <li className="flex gap-2.5">
                <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/20 font-mono text-[10px] font-semibold text-indigo-200">
                  1
                </span>
                <div>
                  <p className="font-medium text-white">Aktifkan Google Drive API</p>
                  <p className="mt-0.5 leading-relaxed text-zinc-400">
                    Buka <strong className="text-zinc-200">Google Cloud Console</strong> → pilih
                    atau buat project → masuk ke{' '}
                    <code className="text-zinc-200">APIs &amp; Services → Library</code> → cari{' '}
                    <strong className="text-zinc-200">Google Drive API</strong> lalu klik{' '}
                    <strong className="text-zinc-200">Enable</strong>.
                  </p>
                </div>
              </li>

              <li className="flex gap-2.5">
                <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/20 font-mono text-[10px] font-semibold text-indigo-200">
                  2
                </span>
                <div>
                  <p className="font-medium text-white">Atur OAuth Consent Screen</p>
                  <p className="mt-0.5 leading-relaxed text-zinc-400">
                    Buka <code className="text-zinc-200">OAuth consent screen</code> → pilih{' '}
                    <strong className="text-zinc-200">External</strong>. Jika status masih{' '}
                    <em>Testing</em>, tambahkan alamat email Google Drive Anda pada daftar{' '}
                    <strong className="text-zinc-200">Test users</strong>.
                  </p>
                </div>
              </li>

              <li className="flex gap-2.5">
                <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/20 font-mono text-[10px] font-semibold text-indigo-200">
                  3
                </span>
                <div>
                  <p className="font-medium text-white">
                    Buat OAuth Client ID (Tipe: Web application)
                  </p>
                  <p className="mt-0.5 leading-relaxed text-zinc-400">
                    Masuk ke <code className="text-zinc-200">Credentials → Create Credentials</code>{' '}
                    → pilih <strong className="text-zinc-200">OAuth client ID</strong> → pilih{' '}
                    <strong className="text-zinc-200">Web application</strong>.
                  </p>
                </div>
              </li>

              <li className="flex gap-2.5">
                <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/20 font-mono text-[10px] font-semibold text-indigo-200">
                  4
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-white">Tambahkan Authorized Redirect URI</p>
                  <p className="mt-0.5 leading-relaxed text-zinc-400">
                    Masukkan URL callback berikut pada bagian{' '}
                    <strong className="text-zinc-200">Authorized redirect URIs</strong> lalu klik
                    Save:
                  </p>
                  <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg border border-line bg-elevated px-2.5 py-2">
                    <code className="font-mono text-[11px] break-all text-indigo-200">
                      {redirectUri}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopyRedirectUri()}
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-line bg-card px-2 py-1 text-[10px] font-medium text-zinc-200 hover:border-white/25 hover:text-white"
                    >
                      {copiedUri ? (
                        <>
                          <Check className="size-3 text-emerald-400" />
                          Disalin
                        </>
                      ) : (
                        <>
                          <Copy className="size-3" />
                          Salin
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </li>

              <li className="flex gap-2.5">
                <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/20 font-mono text-[10px] font-semibold text-indigo-200">
                  5
                </span>
                <div>
                  <p className="font-medium text-white">
                    Unduh JSON &amp; Tempel Raw URL (Gist / GitHub)
                  </p>
                  <p className="mt-0.5 leading-relaxed text-zinc-400">
                    Klik <strong className="text-zinc-200">Download JSON</strong> pada OAuth Client
                    tersebut, unggah ke{' '}
                    <strong className="text-zinc-200">GitHub Secret Gist</strong> atau repo, lalu
                    tempel tautan Raw-nya (mis.{' '}
                    <code className="text-zinc-200">gist.githubusercontent.com/.../raw/...</code>)
                    atau klik <strong className="text-zinc-200">Upload JSON</strong> langsung.
                  </p>
                </div>
              </li>
            </ol>

            {/* Valid JSON Structure Example */}
            <div className="space-y-1.5">
              <p className="font-mono text-[10px] font-medium tracking-wider text-zinc-400 uppercase">
                Contoh Struktur credentials.json (Web Client)
              </p>
              <pre className="overflow-x-auto rounded-xl border border-line bg-black/60 p-3 font-mono text-[10px] leading-relaxed text-zinc-300">
                {sampleCredentialsSnippet}
              </pre>
            </div>

            {/* Security Note */}
            <div className="flex items-start gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/8 p-3 text-[11px] leading-relaxed text-emerald-200/90">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-400" />
              <span>
                Sesi menggunakan izin baca saja (<code className="text-white">drive.readonly</code>)
                dan hanya memvalidasi format video <strong className="text-white">.mp4</strong>{' '}
                &amp; <strong className="text-white">.mkv</strong>. Secret &amp; token disimpan aman
                di server D1 tanpa diekspos ke browser.
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-end border-t border-line bg-card/95 px-5 py-3">
            <Button type="button" size="sm" onClick={() => setGuideOpen(false)}>
              Mengerti
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
