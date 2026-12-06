import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  FileCode2,
  Folder,
  Globe,
  KeyRound,
  Link2,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { clearS3Settings, saveS3Settings } from '@/lib/api';
import { showToast } from '@/lib/uiPrompt';
import { cn } from '@/lib/utils';
import type { S3StatusResponse } from '@/types/media';

interface S3BucketSettingsCardProps {
  status?: S3StatusResponse;
  isLoading: boolean;
  onStatusChange: () => void;
}

type InputMode = 'rclone' | 'manual';

export function S3BucketSettingsCard({
  status,
  isLoading,
  onStatusChange,
}: S3BucketSettingsCardProps) {
  const [mode, setMode] = useState<InputMode>('rclone');
  const [editing, setEditing] = useState(false);

  // rclone INI paste state
  const [rcloneText, setRcloneText] = useState('');

  // Manual form fields (fallback to status when untouched)
  const [endpointDraft, setEndpointDraft] = useState<string | null>(null);
  const [regionDraft, setRegionDraft] = useState<string | null>(null);
  const [bucketDraft, setBucketDraft] = useState<string | null>(null);
  const [providerDraft, setProviderDraft] = useState<string | null>(null);
  const [accessKeyInput, setAccessKeyInput] = useState('');
  const [secretKeyInput, setSecretKeyInput] = useState('');
  const [uploadPrefixDraft, setUploadPrefixDraft] = useState<string | null>(null);
  const [publicUrlDraft, setPublicUrlDraft] = useState<string | null>(null);
  const [uploadCutoffDraft, setUploadCutoffDraft] = useState<string | null>(null);
  const [chunkSizeDraft, setChunkSizeDraft] = useState<string | null>(null);
  const [forcePathStyleDraft, setForcePathStyleDraft] = useState<boolean | null>(null);

  const [busyAction, setBusyAction] = useState<'save' | 'clear' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const configured = Boolean(status?.configured);
  const reachable = Boolean(status?.reachable);
  const showForm = !configured || !reachable || editing;

  const endpointVal = endpointDraft ?? status?.endpoint ?? '';
  const regionVal = regionDraft ?? status?.region ?? 'us-east-1';
  const bucketVal = bucketDraft ?? status?.bucket ?? '';
  const providerVal = providerDraft ?? status?.provider ?? 'Ceph';
  const uploadPrefixVal = uploadPrefixDraft ?? status?.uploadPrefix ?? '';
  const publicUrlVal = publicUrlDraft ?? status?.publicUrl ?? '';
  const uploadCutoffVal = uploadCutoffDraft ?? status?.uploadCutoff ?? '2Gi';
  const chunkSizeVal = chunkSizeDraft ?? status?.chunkSize ?? '2Gi';
  const forcePathStyleVal = forcePathStyleDraft ?? status?.forcePathStyle ?? true;

  const handleSave = async () => {
    setError(null);
    if (mode === 'rclone') {
      if (!rcloneText.trim()) {
        setError(
          'Tempel konfigurasi rclone S3 (mis. blok [hf] dengan endpoint & key) terlebih dahulu.'
        );
        return;
      }
      setBusyAction('save');
      try {
        const res = await saveS3Settings({
          rclone_config: rcloneText.trim(),
          ...(bucketVal.trim() ? { bucket: bucketVal.trim() } : {}),
          ...(uploadPrefixVal.trim() ? { upload_prefix: uploadPrefixVal.trim() } : {}),
          ...(publicUrlVal.trim() ? { public_url: publicUrlVal.trim() } : {}),
        });
        setRcloneText('');
        setBucketDraft(res.bucket);
        if (res.reachable) {
          setEditing(false);
          showToast(
            `S3 Bucket terhubung (${res.buckets.length} bucket ditemukan) & tersimpan ke D1`,
            'success'
          );
        } else {
          setError(res.error || 'Konfigurasi tersimpan, namun endpoint S3 belum merespons.');
          showToast('Konfigurasi S3 disimpan, tetapi koneksi belum terverifikasi', 'error');
        }
        onStatusChange();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi rclone S3.';
        setError(msg);
        showToast(msg, 'error');
      } finally {
        setBusyAction(null);
      }
      return;
    }

    if (!endpointVal.trim()) {
      setError('Endpoint S3 wajib diisi (mis. https://nexus49rd.s3.hf.co).');
      return;
    }
    if (!accessKeyInput.trim() && !status?.hasCredentials) {
      setError('Access Key ID S3 wajib diisi.');
      return;
    }
    if (!secretKeyInput.trim() && !status?.hasCredentials) {
      setError('Secret Access Key S3 wajib diisi.');
      return;
    }

    setBusyAction('save');
    try {
      const res = await saveS3Settings({
        endpoint: endpointVal.trim(),
        region: regionVal.trim() || 'us-east-1',
        bucket: bucketVal.trim(),
        provider: providerVal.trim() || 'Ceph',
        ...(accessKeyInput.trim() ? { access_key_id: accessKeyInput.trim() } : {}),
        ...(secretKeyInput.trim() ? { secret_access_key: secretKeyInput.trim() } : {}),
        force_path_style: forcePathStyleVal,
        list_version: 2,
        upload_cutoff: uploadCutoffVal.trim() || '2Gi',
        chunk_size: chunkSizeVal.trim() || '2Gi',
        upload_prefix: uploadPrefixVal.trim(),
        public_url: publicUrlVal.trim(),
      });
      setAccessKeyInput('');
      setSecretKeyInput('');
      setEndpointDraft(res.endpoint);
      setBucketDraft(res.bucket);
      if (res.reachable) {
        setEditing(false);
        showToast(
          `S3 Bucket terhubung (${res.buckets.length} bucket) & konfigurasi tersimpan`,
          'success'
        );
      } else {
        setError(res.error || 'Konfigurasi tersimpan, namun endpoint S3 belum merespons.');
        showToast('Konfigurasi S3 disimpan, tetapi endpoint belum terjangkau', 'error');
      }
      onStatusChange();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi S3 Bucket.';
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
      await clearS3Settings();
      setRcloneText('');
      setEndpointDraft('');
      setBucketDraft('');
      setAccessKeyInput('');
      setSecretKeyInput('');
      setUploadPrefixDraft('');
      setPublicUrlDraft('');
      setEditing(false);
      showToast('Konfigurasi S3 Bucket di D1 berhasil dihapus', 'success');
      onStatusChange();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menghapus konfigurasi S3 Bucket.';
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
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-card text-amber-300">
            <Cloud className="size-4" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="text-xs font-semibold text-white sm:text-sm">
                S3 Bucket Storage ({status?.provider || 'Ceph / S3'})
              </h3>
              {isLoading ? (
                <Badge variant="muted">Memeriksa...</Badge>
              ) : configured && reachable ? (
                <Badge variant="emerald">
                  <CheckCircle2 className="size-2.5" />
                  Terhubung
                </Badge>
              ) : configured ? (
                <Badge variant="amber">
                  <AlertTriangle className="size-2.5" />
                  Periksa Koneksi
                </Badge>
              ) : (
                <Badge variant="muted">Belum Diatur</Badge>
              )}
              {configured && status?.source === 'env' ? (
                <Badge variant="glass">Env Secret</Badge>
              ) : null}
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-400">
              {configured && reachable
                ? 'Browsing video bucket S3 & tujuan upload hasil Encode/Subtitle aktif di form konten.'
                : 'Hubungkan S3-compatible bucket (Hugging Face Ceph, AWS S3, R2, MinIO) untuk browsing & upload video.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onStatusChange}
          disabled={isLoading}
          title="Periksa ulang status S3 Bucket"
          aria-label="Periksa ulang status S3 Bucket"
          className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-line bg-card text-zinc-400 transition-colors hover:border-white/25 hover:text-white disabled:opacity-50"
        >
          <RefreshCw className={cn('size-3.5', isLoading && 'animate-spin')} />
        </button>
      </div>

      {/* Online Status Summary */}
      {configured && reachable ? (
        <div className="space-y-2 rounded-xl border border-amber-500/25 bg-amber-500/8 px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <code className="truncate font-mono text-[11px] text-amber-100">
              {status?.endpoint}
            </code>
            <Button
              type="button"
              variant="glass"
              size="sm"
              onClick={() => {
                setMode('manual');
                setEditing((prev) => !prev);
              }}
              className="h-7 px-2.5 text-[11px]"
            >
              {editing ? 'Tutup' : 'Ubah'}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
            {status?.bucket ? <Badge variant="amber">Bucket: {status.bucket}</Badge> : null}
            {status?.buckets && status.buckets.length > 0 ? (
              <Badge variant="glass">{status.buckets.length} bucket</Badge>
            ) : null}
            <Badge variant="glass">{status?.region || 'us-east-1'}</Badge>
            <Badge variant="glass">
              Chunk {status?.chunkSize || '2Gi'} • Cutoff {status?.uploadCutoff || '2Gi'}
            </Badge>
            {status?.accessKeyIdMasked ? (
              <Badge variant="muted">Key: {status.accessKeyIdMasked}</Badge>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Error Banner */}
      {error || (configured && !reachable && status?.error) ? (
        <div className="rounded-lg border border-rose-500/35 bg-rose-500/12 px-3 py-2 text-[11px] text-rose-200">
          {error || status?.error}
        </div>
      ) : null}

      {/* Configuration Form */}
      {showForm ? (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-1 rounded-lg border border-line bg-card p-0.5">
            <button
              type="button"
              onClick={() => {
                setMode('rclone');
                setError(null);
              }}
              className={cn(
                'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors',
                mode === 'rclone'
                  ? 'bg-primary-strong text-white'
                  : 'text-zinc-400 hover:text-white'
              )}
            >
              <FileCode2 className="size-3" />
              Paste rclone Config
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('manual');
                setError(null);
              }}
              className={cn(
                'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors',
                mode === 'manual'
                  ? 'bg-primary-strong text-white'
                  : 'text-zinc-400 hover:text-white'
              )}
            >
              <SlidersHorizontal className="size-3" />
              Form Manual
            </button>
          </div>

          {mode === 'rclone' ? (
            <div className="space-y-2">
              <textarea
                rows={7}
                value={rcloneText}
                onChange={(e) => setRcloneText(e.target.value)}
                disabled={busyAction !== null}
                placeholder={`[hf]\ntype = s3\nprovider = Ceph\naccess_key_id = ...\nendpoint = https://namespace.s3.hf.co\nsecret_access_key = ...\nregion = us-east-1\nforce_path_style = true\nlist_version = 2\nupload_cutoff = 2Gi\nchunk_size = 2Gi`}
                className="w-full rounded-xl border border-line bg-card px-3 py-2 font-mono text-[11px] text-zinc-100 placeholder:text-zinc-500 focus:border-primary/60 focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-2">
                <div className="relative">
                  <Folder className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-zinc-500" />
                  <Input
                    value={bucketVal}
                    onChange={(e) => setBucketDraft(e.target.value)}
                    placeholder="Bucket default (opsional, auto-deteksi)"
                    className="h-8.5 pl-8.5 text-xs"
                    disabled={busyAction !== null}
                  />
                </div>
                <Input
                  value={uploadPrefixVal}
                  onChange={(e) => setUploadPrefixDraft(e.target.value)}
                  placeholder="Folder upload (opsional, mis. encoded/)"
                  className="h-8.5 text-xs"
                  disabled={busyAction !== null}
                />
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="relative">
                <Link2 className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-zinc-500" />
                <Input
                  type="url"
                  value={endpointVal}
                  onChange={(e) => setEndpointDraft(e.target.value)}
                  placeholder="Endpoint S3 (mis. https://nexus49rd.s3.hf.co)"
                  className="h-9 pl-8.5 text-xs"
                  disabled={busyAction !== null}
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-zinc-500" />
                  <Input
                    value={accessKeyInput}
                    onChange={(e) => setAccessKeyInput(e.target.value)}
                    placeholder={
                      status?.accessKeyIdMasked
                        ? `Access Key (${status.accessKeyIdMasked})`
                        : 'Access Key ID...'
                    }
                    className="h-9 pl-8.5 text-xs"
                    disabled={busyAction !== null}
                  />
                </div>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-zinc-500" />
                  <Input
                    type="password"
                    value={secretKeyInput}
                    onChange={(e) => setSecretKeyInput(e.target.value)}
                    placeholder={
                      status?.secretAccessKeyMasked
                        ? `Secret (${status.secretAccessKeyMasked})`
                        : 'Secret Access Key...'
                    }
                    className="h-9 pl-8.5 text-xs"
                    disabled={busyAction !== null}
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <Input
                  value={bucketVal}
                  onChange={(e) => setBucketDraft(e.target.value)}
                  placeholder="Bucket (mis. cloud)"
                  className="h-8.5 text-xs"
                  disabled={busyAction !== null}
                />
                <Input
                  value={regionVal}
                  onChange={(e) => setRegionDraft(e.target.value)}
                  placeholder="Region (us-east-1)"
                  className="h-8.5 text-xs"
                  disabled={busyAction !== null}
                />
                <Input
                  value={providerVal}
                  onChange={(e) => setProviderDraft(e.target.value)}
                  placeholder="Provider (Ceph)"
                  className="h-8.5 text-xs"
                  disabled={busyAction !== null}
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <Input
                  value={uploadCutoffVal}
                  onChange={(e) => setUploadCutoffDraft(e.target.value)}
                  placeholder="Cutoff (2Gi)"
                  title="Upload Cutoff (mis. 2Gi)"
                  className="h-8.5 font-mono text-xs"
                  disabled={busyAction !== null}
                />
                <Input
                  value={chunkSizeVal}
                  onChange={(e) => setChunkSizeDraft(e.target.value)}
                  placeholder="Chunk (2Gi)"
                  title="Multipart Chunk Size (mis. 2Gi)"
                  className="h-8.5 font-mono text-xs"
                  disabled={busyAction !== null}
                />
                <Input
                  value={uploadPrefixVal}
                  onChange={(e) => setUploadPrefixDraft(e.target.value)}
                  placeholder="Prefix (opsional)"
                  title="Prefix folder default hasil upload"
                  className="h-8.5 text-xs"
                  disabled={busyAction !== null}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1">
                  <Globe className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-zinc-500" />
                  <Input
                    type="url"
                    value={publicUrlVal}
                    onChange={(e) => setPublicUrlDraft(e.target.value)}
                    placeholder="Public CDN URL (opsional — kosongkan untuk Worker stream proxy)"
                    className="h-8.5 pl-8.5 text-xs"
                    disabled={busyAction !== null}
                  />
                </div>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1.5 text-[11px] text-zinc-300">
                  <input
                    type="checkbox"
                    checked={forcePathStyleVal}
                    onChange={(e) => setForcePathStyleDraft(e.target.checked)}
                    disabled={busyAction !== null}
                    className="accent-primary"
                  />
                  Path Style
                </label>
              </div>
            </div>
          )}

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
                <Cloud className="size-3.5" />
              )}
              Simpan &amp; Uji Koneksi S3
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
