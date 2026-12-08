import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  ChevronDown,
  Clock,
  Cloud,
  Crop,
  Flame,
  FolderOpen,
  Globe,
  HardDrive,
  Info,
  Link2,
  Loader2,
  Lock,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Subtitles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { GoogleDrivePickerDialog } from '@/components/cms/GoogleDrivePickerDialog';
import { S3BucketPickerDialog } from '@/components/cms/S3BucketPickerDialog';
import {
  SubSourceSubtitlePicker,
  type SubsourceTmdbContext,
} from '@/components/cms/SubSourceSubtitlePicker';
import { VpsMediaPickerDialog } from '@/components/cms/VpsMediaPickerDialog';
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
  cancelVpsJob,
  fetchVpsJobs,
  fetchVpsJobStatus,
  type StartVpsEncodeInput,
  startVpsEncodeProcess,
  uploadVpsSubtitleFile,
} from '@/lib/api';
import { showToast } from '@/lib/uiPrompt';
import { cn } from '@/lib/utils';
import type {
  GoogleDriveVideoItem,
  OutputUploadDestination,
  S3BucketItem,
  S3VideoItem,
  VpsJobRecord,
  VpsUploadedSubtitle,
} from '@/types/media';

interface VpsVideoProcessDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialVideoUrl?: string;
  initialTitleHint?: string;
  targetLabel?: string;
  vpsBaseUrl: string;
  vpsReachable: boolean;
  gdriveConnected: boolean;
  gdriveCanUpload?: boolean;
  gdriveAccountEmail?: string | null;
  s3Configured?: boolean;
  s3Reachable?: boolean;
  s3DefaultBucket?: string;
  s3Buckets?: S3BucketItem[];
  s3UploadPrefix?: string;
  s3Endpoint?: string;
  subsourceConfigured?: boolean;
  tmdbContext?: SubsourceTmdbContext;
  autoApplyTarget?: StartVpsEncodeInput['autoApply'];
  onJobStartedBackground?: (job: VpsJobRecord) => void;
  onCompleteSelectUrl: (result: {
    streamUrl: string;
    name: string;
    extension: 'mp4' | 'mkv';
  }) => void;
}

type SourceKind = 'url' | 'vps' | 'gdrive' | 's3';
type ProcessStepTab = 'video' | 'subtitle';

interface StagedSubtitleTrack {
  subtitle: VpsUploadedSubtitle;
  language: string;
  title: string;
  isDefault: boolean;
}

const SUBTITLE_LANGUAGE_OPTIONS = [
  { value: 'ind', label: 'Indonesia (ind)' },
  { value: 'eng', label: 'English (eng)' },
  { value: 'jpn', label: 'Jepang (jpn)' },
  { value: 'kor', label: 'Korea (kor)' },
  { value: 'zho', label: 'Mandarin (zho)' },
  { value: 'msa', label: 'Melayu (msa)' },
  { value: 'und', label: 'Lainnya (und)' },
] as const;

function parseInitialSource(
  rawUrl: string | undefined,
  vpsBaseUrl: string
): {
  kind: SourceKind;
  url: string;
  vpsRelPath: string;
  vpsName: string;
  driveFile: { id: string; name: string; extension: 'mp4' | 'mkv' } | null;
  s3File: { bucket: string; key: string; name: string; extension: 'mp4' | 'mkv' } | null;
} {
  const trimmed = (rawUrl || '').trim();
  if (trimmed) {
    // 1. Check if it's already a VPS stream URL
    if (vpsBaseUrl) {
      try {
        const parsed = new URL(trimmed);
        const base = new URL(vpsBaseUrl);
        if (parsed.origin === base.origin && parsed.pathname.startsWith('/stream/')) {
          const rel = parsed.pathname
            .slice('/stream/'.length)
            .split('/')
            .map((s) => decodeURIComponent(s))
            .join('/');
          if (rel) {
            return {
              kind: 'vps',
              url: '',
              vpsRelPath: rel,
              vpsName: rel.split('/').pop() || rel,
              driveFile: null,
              s3File: null,
            };
          }
        }
      } catch {
        // Not a valid URL
      }
    }

    // 2. Check if it's already a Worker Google Drive stream URL
    try {
      const parsed = new URL(trimmed);
      const match = parsed.pathname.match(
        /^\/api\/gdrive\/stream\/([a-zA-Z0-9_-]{10,128})\/([^/]+)$/
      );
      if (match) {
        const fileName = decodeURIComponent(match[2]);
        const ext = /\.mkv$/i.test(fileName) ? 'mkv' : 'mp4';
        return {
          kind: 'gdrive',
          url: '',
          vpsRelPath: '',
          vpsName: '',
          driveFile: { id: match[1], name: fileName, extension: ext },
          s3File: null,
        };
      }

      // 3. Check if it's already a Worker S3 stream URL
      const s3Marker = '/api/s3/stream/';
      if (parsed.pathname.startsWith(s3Marker)) {
        const rest = parsed.pathname.slice(s3Marker.length);
        const slashIdx = rest.indexOf('/');
        if (slashIdx > 0) {
          const bucket = decodeURIComponent(rest.slice(0, slashIdx)).trim();
          const keySegs = rest
            .slice(slashIdx + 1)
            .split('/')
            .filter(Boolean)
            .map((s) => decodeURIComponent(s));
          if (bucket && keySegs.length > 0) {
            const key = keySegs.join('/');
            const fileName = keySegs[keySegs.length - 1];
            if (/\.(mp4|mkv)$/i.test(fileName)) {
              const ext = /\.mkv$/i.test(fileName) ? 'mkv' : 'mp4';
              return {
                kind: 's3',
                url: '',
                vpsRelPath: '',
                vpsName: '',
                driveFile: null,
                s3File: { bucket, key, name: fileName, extension: ext },
              };
            }
          }
        }
      }
    } catch {
      // Not a valid URL
    }

    return {
      kind: 'url',
      url: trimmed,
      vpsRelPath: '',
      vpsName: '',
      driveFile: null,
      s3File: null,
    };
  }
  return { kind: 'vps', url: '', vpsRelPath: '', vpsName: '', driveFile: null, s3File: null };
}

const BURNABLE_SUB_FORMATS = new Set(['srt', 'ass', 'ssa']);

function formatEtaShort(seconds: number | null | undefined): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '';
  const s = Math.max(1, Math.round(seconds));
  if (s < 60) return `~${s} dtk`;
  const mins = Math.floor(s / 60);
  if (mins < 60) return `~${Math.round(s / 60)} menit`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `~${hrs} jam ${remMins} mnt` : `~${hrs} jam`;
}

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

export function VpsVideoProcessDialog(props: VpsVideoProcessDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      {props.open ? (
        <VpsVideoProcessDialogBody
          key={`${props.initialVideoUrl || ''}-${props.targetLabel || ''}`}
          {...props}
        />
      ) : null}
    </Dialog>
  );
}

function VpsVideoProcessDialogBody({
  onOpenChange,
  initialVideoUrl,
  initialTitleHint,
  targetLabel = 'URL Video',
  vpsBaseUrl,
  vpsReachable,
  gdriveConnected,
  gdriveCanUpload = false,
  gdriveAccountEmail,
  s3Configured = false,
  s3Reachable = false,
  s3DefaultBucket = '',
  s3Buckets = [],
  s3UploadPrefix = '',
  s3Endpoint = '',
  subsourceConfigured = false,
  tmdbContext,
  autoApplyTarget,
  onJobStartedBackground,
  onCompleteSelectUrl,
}: VpsVideoProcessDialogProps) {
  const initial = parseInitialSource(initialVideoUrl, vpsBaseUrl);

  const [sourceKind, setSourceKind] = useState<SourceKind>(initial.kind);
  const [manualUrl, setManualUrl] = useState(initial.url);
  const [vpsRelPath, setVpsRelPath] = useState(initial.vpsRelPath);
  const [vpsFileName, setVpsFileName] = useState(initial.vpsName);
  const [driveFile, setDriveFile] = useState<{
    id: string;
    name: string;
    extension: 'mp4' | 'mkv';
  } | null>(initial.driveFile);
  const [s3File, setS3File] = useState<{
    bucket: string;
    key: string;
    name: string;
    extension: 'mp4' | 'mkv';
  } | null>(initial.s3File);

  const [vpsPickerOpen, setVpsPickerOpen] = useState(false);
  const [drivePickerOpen, setDrivePickerOpen] = useState(false);
  const [s3PickerOpen, setS3PickerOpen] = useState(false);

  // UI layout state (2-step tabs, header info disclosure, advanced optimization accordion)
  const [processTab, setProcessTab] = useState<ProcessStepTab>('video');
  const [headerInfoOpen, setHeaderInfoOpen] = useState(false);
  const [optimizationExpanded, setOptimizationExpanded] = useState(false);

  // Encode & Optimization Options
  const [optimizeStream, setOptimizeStream] = useState(true);
  const [convertAudioAac, setConvertAudioAac] = useState(true);
  const [preferredVideoMode, setPreferredVideoMode] = useState<'smart' | 'force'>('smart');
  const [audioBitrate, setAudioBitrate] = useState<'128k' | '192k' | '256k'>('192k');
  const [cropBlackBars, setCropBlackBars] = useState(false);
  const [burnSubtitle, setBurnSubtitle] = useState(false);
  const [outputContainer, setOutputContainer] = useState<'mp4' | 'mkv'>('mp4');
  const [outputDestination, setOutputDestination] = useState<OutputUploadDestination>('vps');
  const [s3TargetBucket, setS3TargetBucket] = useState(s3DefaultBucket || s3Buckets[0]?.name || '');
  const [s3TargetPrefix, setS3TargetPrefix] = useState(s3UploadPrefix || '');
  const [outputName, setOutputName] = useState(initialTitleHint || '');

  // Softsub tracks (no burn / no video re-encode)
  const [subtitles, setSubtitles] = useState<StagedSubtitleTrack[]>([]);
  const [uploadingSub, setUploadingSub] = useState(false);
  const [subsourceOpen, setSubsourceOpen] = useState(false);
  const subInputRef = useRef<HTMLInputElement | null>(null);

  // Active processing job state
  const queryClient = useQueryClient();
  const [activeJob, setActiveJob] = useState<VpsJobRecord | null>(null);
  const [starting, setStarting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const backgroundJobsQuery = useQuery({
    queryKey: ['admin-vps-jobs'],
    queryFn: () => fetchVpsJobs(50),
    staleTime: 1500,
    refetchInterval: (q) => ((q.state.data?.summary.active ?? 0) > 0 ? 2000 : false),
  });

  const activeBackgroundJobs = (backgroundJobsQuery.data?.jobs ?? []).filter(
    (j) => j.status === 'running' || j.status === 'queued'
  );
  const queuedBackgroundCount = activeBackgroundJobs.filter((j) => j.status === 'queued').length;

  const runningBackgroundProcessJob = !activeJob
    ? (activeBackgroundJobs.find((j) => j.kind === 'process_video' && j.status === 'running') ??
      activeBackgroundJobs.find((j) => j.kind === 'process_video') ??
      null)
    : null;

  const activeJobId = activeJob?.id ?? null;
  const isJobActive = activeJob?.status === 'queued' || activeJob?.status === 'running';

  useEffect(() => {
    if (!activeJobId || !isJobActive) return;
    let alive = true;
    const poll = async () => {
      try {
        const next = await fetchVpsJobStatus(activeJobId);
        if (!alive) return;
        setActiveJob(next);
        if (
          next.status === 'completed' ||
          next.status === 'failed' ||
          next.status === 'cancelled'
        ) {
          void queryClient.invalidateQueries({ queryKey: ['admin-vps-jobs'] });
        }
        if (next.status === 'failed') {
          setError(next.error || 'Proses video di VPS gagal.');
        }
      } catch (err) {
        if (!alive) return;
        setError(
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
  }, [activeJobId, isJobActive, queryClient]);

  const handleSubtitleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);

    if (!/\.(srt|vtt|ass|ssa)$/i.test(file.name)) {
      setError('Format subtitle ditolak. Hanya file .srt, .vtt, .ass, dan .ssa yang diizinkan.');
      return;
    }
    if (file.size === 0) {
      setError('File subtitle kosong.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Ukuran file subtitle maksimal 5 MB.');
      return;
    }

    setUploadingSub(true);
    try {
      const uploaded = await uploadVpsSubtitleFile(file);
      const isFirst = subtitles.length === 0;
      const guessedLang = /\b(en|eng|english)\b/i.test(file.name) ? 'eng' : 'ind';
      const guessedTitle = guessedLang === 'eng' ? 'English' : 'Bahasa Indonesia';
      setSubtitles((prev) => [
        ...prev,
        {
          subtitle: uploaded,
          language: guessedLang,
          title: guessedTitle,
          isDefault: isFirst,
        },
      ]);
      // Preserve .ass/.ssa styling automatically by suggesting MKV (mkvmerge) when softsub-only
      if ((uploaded.format === 'ass' || uploaded.format === 'ssa') && !optimizeStream) {
        setOutputContainer('mkv');
      }
      showToast(
        `Subtitle "${uploaded.fileName}" tervalidasi (${uploaded.format.toUpperCase()})`,
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengunggah file subtitle.';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setUploadingSub(false);
    }
  };

  const burnTargetTrack =
    subtitles.find((s) => s.isDefault && BURNABLE_SUB_FORMATS.has(s.subtitle.format)) ??
    subtitles.find((s) => BURNABLE_SUB_FORMATS.has(s.subtitle.format)) ??
    null;
  const effectiveCropBlackBars = optimizeStream && cropBlackBars;
  const effectiveBurnSubtitle = optimizeStream && burnSubtitle && Boolean(burnTargetTrack);
  const requiresVideoReencode = effectiveCropBlackBars || effectiveBurnSubtitle;
  const effectiveVideoMode: 'smart' | 'force' = requiresVideoReencode
    ? 'force'
    : preferredVideoMode;

  const hasSelectedSource =
    sourceKind === 'vps'
      ? Boolean(vpsRelPath.trim())
      : sourceKind === 'gdrive'
        ? Boolean(driveFile)
        : sourceKind === 's3'
          ? Boolean(s3File)
          : Boolean(manualUrl.trim());

  const normalizedTargetUrlLabel = /^url\b/i.test(targetLabel.trim())
    ? targetLabel.trim()
    : `URL ${targetLabel.trim()}`;

  const handleToggleAutoCrop = () => {
    setCropBlackBars((prev) => {
      const next = !prev;
      if (next && !optimizeStream) {
        setOptimizeStream(true);
      }
      return next;
    });
  };

  const handleToggleBurnSubtitle = () => {
    if (!burnTargetTrack) return;
    setBurnSubtitle((prev) => {
      const next = !prev;
      if (next && !optimizeStream) {
        setOptimizeStream(true);
      }
      return next;
    });
  };

  const handleStartProcess = async () => {
    setError(null);
    if (!optimizeStream && subtitles.length === 0) {
      setError('Aktifkan Optimisasi Streaming / Audio AAC atau tambahkan minimal 1 file subtitle.');
      return;
    }

    if (burnSubtitle && optimizeStream && !burnTargetTrack) {
      setProcessTab('subtitle');
      setError(
        'Burn subtitle memerlukan minimal 1 subtitle berformat .srt, .ass, atau .ssa (format .vtt tidak didukung untuk hardsub).'
      );
      return;
    }

    if (outputDestination === 'gdrive') {
      if (!gdriveConnected) {
        setProcessTab('video');
        setError(
          'Google Drive belum terhubung. Hubungkan Google Drive di Pengaturan Global CMS (D1) terlebih dahulu atau pilih Server VPS / S3 Bucket.'
        );
        return;
      }
      if (!gdriveCanUpload) {
        setProcessTab('video');
        setError(
          'Izin upload Google Drive belum aktif. Buka Pengaturan Global CMS (D1) lalu klik "Aktifkan Izin Upload" pada Google Drive.'
        );
        return;
      }
    }

    if (outputDestination === 's3' && !s3Configured) {
      setProcessTab('video');
      setError(
        'S3 Bucket belum dikonfigurasi. Atur kredensial S3 Bucket di Pengaturan Global CMS (D1) terlebih dahulu.'
      );
      return;
    }

    let sourcePayload: StartVpsEncodeInput['source'];
    if (sourceKind === 'vps') {
      if (!vpsRelPath.trim()) {
        setProcessTab('video');
        setError('Pilih file lokal dari VPS terlebih dahulu.');
        return;
      }
      sourcePayload = { type: 'vps', relPath: vpsRelPath.trim() };
    } else if (sourceKind === 'gdrive') {
      if (!driveFile) {
        setProcessTab('video');
        setError('Pilih file video dari Google Drive terlebih dahulu.');
        return;
      }
      sourcePayload = {
        type: 'gdrive',
        fileId: driveFile.id,
        fileName: driveFile.name,
        extension: driveFile.extension,
      };
    } else if (sourceKind === 's3') {
      if (!s3File) {
        setProcessTab('video');
        setError('Pilih file video dari S3 Bucket terlebih dahulu.');
        return;
      }
      sourcePayload = {
        type: 's3',
        bucket: s3File.bucket,
        key: s3File.key,
        fileName: s3File.name,
        extension: s3File.extension,
      };
    } else {
      if (!manualUrl.trim()) {
        setProcessTab('video');
        setError('Masukkan URL sumber video terlebih dahulu.');
        return;
      }
      sourcePayload = { type: 'url', url: manualUrl.trim() };
    }

    setStarting(true);
    try {
      const effectiveS3Bucket =
        s3TargetBucket.trim() || s3DefaultBucket || s3Buckets[0]?.name || '';
      const job = await startVpsEncodeProcess({
        source: sourcePayload,
        optimizeStream,
        convertAudioAac: optimizeStream && convertAudioAac,
        reencodeVideoMode: effectiveVideoMode,
        audioBitrate,
        cropBlackBars: effectiveCropBlackBars,
        burnSubtitle: effectiveBurnSubtitle,
        outputContainer,
        outputDestination,
        ...(outputDestination === 's3'
          ? {
              ...(effectiveS3Bucket ? { s3TargetBucket: effectiveS3Bucket } : {}),
              ...(s3TargetPrefix.trim() ? { s3TargetPrefix: s3TargetPrefix.trim() } : {}),
            }
          : {}),
        outputName: outputName.trim() || undefined,
        subtitles: subtitles.map((s) => ({
          subtitleId: s.subtitle.id,
          language: s.language,
          title: s.title.trim() || s.language.toUpperCase(),
          isDefault: s.isDefault,
        })),
        ...(autoApplyTarget ? { autoApply: autoApplyTarget } : {}),
      });
      void queryClient.invalidateQueries({ queryKey: ['admin-vps-jobs'] });
      const actionLabel = effectiveBurnSubtitle
        ? 'Encode & burn subtitle'
        : optimizeStream && subtitles.length > 0
          ? 'Encode & gabung subtitle'
          : subtitles.length > 0
            ? 'Penggabungan subtitle'
            : effectiveCropBlackBars
              ? 'Encode & crop black bar'
              : 'Encode video';
      const destLabel =
        outputDestination === 'gdrive'
          ? 'Google Drive'
          : outputDestination === 's3'
            ? `S3 Bucket${effectiveS3Bucket ? ` (${effectiveS3Bucket})` : ''}`
            : 'VPS';
      if (job.status === 'queued') {
        showToast(
          `${actionLabel} → ${destLabel} masuk antrian (#${job.queuePosition ?? 1}). Akan diproses otomatis setelah tugas sebelumnya selesai.`,
          'success'
        );
      } else {
        showToast(
          `${actionLabel} → ${destLabel} dimulai di background. URL video akan otomatis diperbarui saat selesai.`,
          'success'
        );
      }
      onOpenChange(false);
      onJobStartedBackground?.(job);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memulai pemrosesan video di VPS.';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setStarting(false);
    }
  };

  const handleCancel = async () => {
    if (!activeJobId || cancelling) return;
    setCancelling(true);
    try {
      const updated = await cancelVpsJob(activeJobId);
      if (updated) setActiveJob(updated);
      void queryClient.invalidateQueries({ queryKey: ['admin-vps-jobs'] });
      showToast('Proses dibatalkan', 'success');
    } catch {
      showToast('Gagal membatalkan proses', 'error');
    } finally {
      setCancelling(false);
    }
  };

  const handleApplyResult = () => {
    if (!activeJob?.result) return;
    onCompleteSelectUrl({
      streamUrl: activeJob.result.streamUrl,
      name: activeJob.result.name,
      extension: activeJob.result.extension,
    });
    onOpenChange(false);
  };

  const hasAssSub = subtitles.some(
    (s) => s.subtitle.format === 'ass' || s.subtitle.format === 'ssa'
  );

  const optimizationSummaryText = !optimizeStream
    ? 'Nonaktif (hanya muxing subtitle tanpa re-encode)'
    : [
        effectiveVideoMode === 'force' ? 'Re-encode H.264' : 'Smart Copy',
        effectiveCropBlackBars ? 'Auto-Crop' : null,
        effectiveBurnSubtitle ? 'Hardsub' : null,
        convertAudioAac ? `AAC 2ch ${audioBitrate}` : 'Audio Copy',
      ]
        .filter(Boolean)
        .join(' • ');

  return (
    <>
      <DialogContent mobileFullScreen className="sm:max-w-xl">
        {/* Compact Sticky Header (Title + Info Toggle + Close Button only) */}
        <DialogHeader className="mb-0 shrink-0 border-b border-line px-4 pt-[max(0.625rem,env(safe-area-inset-top))] pr-11 pb-2.5 sm:px-5 sm:py-3 sm:pr-12">
          <div className="flex items-center gap-2">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-300 ring-1 ring-indigo-400/35">
              <Wand2 className="size-3.5" />
            </span>
            <DialogTitle className="truncate text-sm font-semibold sm:text-base">
              Encode Video &amp; Subtitle
            </DialogTitle>
            <span
              title={vpsReachable ? 'FFmpeg + mkvmerge Ready' : 'Cek Koneksi VPS'}
              className={cn(
                'size-2 shrink-0 rounded-full',
                vpsReachable ? 'bg-emerald-400' : 'bg-amber-400'
              )}
            />
            <button
              type="button"
              onClick={() => setHeaderInfoOpen((prev) => !prev)}
              aria-expanded={headerInfoOpen}
              aria-label="Tampilkan detail informasi fitur encode & subtitle"
              title="Info fitur & target"
              className={cn(
                'inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors',
                headerInfoOpen
                  ? 'bg-indigo-500/20 text-indigo-200 ring-1 ring-indigo-400/40'
                  : 'text-zinc-400 hover:bg-white/8 hover:text-white'
              )}
            >
              <Info className="size-3.5" />
            </button>
          </div>
          <DialogDescription className="sr-only">
            Target {targetLabel} — Optimisasi streaming, audio AAC 2ch, auto-crop black bar, serta
            softsub atau burn subtitle di VPS.
          </DialogDescription>
        </DialogHeader>

        {/* 2-Step Segmented Navigation Bar */}
        <div className="shrink-0 border-b border-line bg-elevated/45 px-4 py-2 sm:px-5">
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-card p-1">
            <button
              type="button"
              onClick={() => setProcessTab('video')}
              className={cn(
                'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors',
                processTab === 'video'
                  ? 'bg-primary-strong text-white shadow-sm'
                  : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-200'
              )}
            >
              <span>1. Video &amp; Tujuan</span>
              {hasSelectedSource ? (
                <CheckCircle2
                  className={cn(
                    'size-3.5 shrink-0',
                    processTab === 'video' ? 'text-emerald-300' : 'text-emerald-400'
                  )}
                />
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => setProcessTab('subtitle')}
              className={cn(
                'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors',
                processTab === 'subtitle'
                  ? 'bg-primary-strong text-white shadow-sm'
                  : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-200'
              )}
            >
              <span>2. Subtitle</span>
              {subtitles.length > 0 ? (
                <span
                  className={cn(
                    'inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 font-mono text-[10px] font-semibold',
                    processTab === 'subtitle'
                      ? 'bg-white/20 text-white'
                      : 'bg-emerald-500/20 text-emerald-300'
                  )}
                >
                  {subtitles.length}
                </span>
              ) : (
                <span
                  className={cn(
                    'text-[10px]',
                    processTab === 'subtitle' ? 'text-indigo-200' : 'text-zinc-500'
                  )}
                >
                  Opsional
                </span>
              )}
              {effectiveBurnSubtitle ? <Flame className="size-3 shrink-0 text-amber-300" /> : null}
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-3.5 overflow-y-auto px-4 py-3.5 sm:px-5 sm:py-4">
          {/* Non-sticky Target Context & Optional Expanded Info */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
            <span className="truncate">
              Target: <strong className="font-medium text-zinc-200">{targetLabel}</strong>
            </span>
            <Badge variant={vpsReachable ? 'emerald' : 'amber'} className="text-[9px]">
              {vpsReachable ? 'FFmpeg + mkvmerge Ready' : 'Cek Koneksi VPS'}
            </Badge>
          </div>

          {headerInfoOpen ? (
            <div className="flex items-start justify-between gap-2.5 rounded-xl border border-indigo-400/25 bg-indigo-500/8 px-3 py-2.5 text-xs leading-relaxed text-zinc-300">
              <p>
                Optimisasi streaming MP4 faststart, konversi audio AAC 2ch stereo, auto-crop black
                bar, serta penggabungan softsub atau burn hardsub (<code>.srt</code>/
                <code>.ass</code>/<code>.ssa</code>). Tugas berjalan berurutan dengan antrian
                otomatis agar CPU VPS tetap stabil.
              </p>
              <button
                type="button"
                onClick={() => setHeaderInfoOpen(false)}
                aria-label="Sembunyikan info"
                className="mt-0.5 shrink-0 cursor-pointer rounded-md p-0.5 text-zinc-400 hover:text-white"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ) : null}

          {error ? (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/12 px-3.5 py-2.5 text-xs text-rose-200">
              {error}
            </div>
          ) : null}

          {/* Resumable Background Job Banner (survives refresh / different browser) */}
          {runningBackgroundProcessJob ? (
            <div className="space-y-2 rounded-xl border border-indigo-400/35 bg-indigo-500/10 p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2 text-xs font-medium text-indigo-100">
                  {runningBackgroundProcessJob.status === 'queued' ? (
                    <Clock className="size-3.5 shrink-0 text-amber-300" />
                  ) : (
                    <Loader2 className="size-3.5 shrink-0 animate-spin text-indigo-300" />
                  )}
                  <span className="truncate">
                    {runningBackgroundProcessJob.status === 'queued'
                      ? 'Dalam antrian:'
                      : 'Sedang berjalan:'}{' '}
                    <strong className="text-white">
                      {runningBackgroundProcessJob.title || runningBackgroundProcessJob.stage}
                    </strong>
                  </span>
                </div>
                <span className="shrink-0 font-mono text-xs text-white">
                  {runningBackgroundProcessJob.status === 'queued'
                    ? `Antri #${runningBackgroundProcessJob.queuePosition ?? 1}`
                    : `${runningBackgroundProcessJob.progress}%`}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/45">
                <div
                  className="h-full rounded-full bg-linear-to-r from-indigo-500 to-emerald-400 transition-all duration-300"
                  style={{ width: `${Math.max(4, runningBackgroundProcessJob.progress)}%` }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="truncate text-[11px] text-zinc-300">
                  {runningBackgroundProcessJob.etaSeconds
                    ? `ETA ${formatEtaShort(runningBackgroundProcessJob.etaSeconds)} • `
                    : ''}
                  {runningBackgroundProcessJob.stage}
                </span>
                <Button
                  type="button"
                  variant="glass"
                  size="sm"
                  onClick={() => setActiveJob(runningBackgroundProcessJob)}
                  className="h-7 shrink-0 px-2.5 text-[11px]"
                >
                  Pantau &amp; Ambil Hasil
                </Button>
              </div>
              <p className="text-[10px] text-indigo-200/80">
                Antrian otomatis aktif
                {queuedBackgroundCount > 0 ? ` (${queuedBackgroundCount} tugas menunggu)` : ''}:
                Anda tetap dapat mengirim tugas baru — akan diproses setelah tugas ini selesai.
              </p>
            </div>
          ) : null}

          {/* Active Job Live Progress */}
          {activeJob ? (
            <div className="space-y-2.5 rounded-xl border border-primary/35 bg-primary/8 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2 text-xs font-medium text-white">
                  {activeJob.status === 'completed' ? (
                    <CheckCircle2 className="size-4 shrink-0 text-emerald-400" />
                  ) : activeJob.status === 'failed' || activeJob.status === 'cancelled' ? (
                    <AlertTriangle className="size-4 shrink-0 text-rose-400" />
                  ) : activeJob.status === 'queued' ? (
                    <Clock className="size-4 shrink-0 text-amber-300" />
                  ) : (
                    <Loader2 className="size-4 shrink-0 animate-spin text-indigo-300" />
                  )}
                  <span className="truncate">{activeJob.stage}</span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5 font-mono text-xs text-zinc-200">
                  {activeJob.status === 'running' && activeJob.etaSeconds ? (
                    <span className="text-[11px] text-emerald-300">
                      ETA {formatEtaShort(activeJob.etaSeconds)}
                    </span>
                  ) : null}
                  <span>
                    {activeJob.status === 'queued'
                      ? `Antri #${activeJob.queuePosition ?? 1}`
                      : `${activeJob.progress}%`}
                  </span>
                </div>
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-black/50">
                <div
                  className={cn(
                    'h-full rounded-full transition-all duration-300',
                    activeJob.status === 'completed'
                      ? 'bg-emerald-400'
                      : activeJob.status === 'failed'
                        ? 'bg-rose-400'
                        : 'bg-primary'
                  )}
                  style={{ width: `${Math.max(3, activeJob.progress)}%` }}
                />
              </div>

              {activeJob.status === 'completed' && activeJob.result ? (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-emerald-200">
                      {activeJob.result.name}
                    </p>
                    <p className="font-mono text-[10px] text-zinc-300">
                      {formatBytes(activeJob.result.sizeBytes)} •{' '}
                      {activeJob.result.extension.toUpperCase()}
                      {activeJob.result.probe?.video?.codec
                        ? ` • ${activeJob.result.probe.video.codec.toUpperCase()}`
                        : ''}
                      {activeJob.result.probe?.audio?.[0]?.codec
                        ? ` / ${activeJob.result.probe.audio[0].codec.toUpperCase()}`
                        : ''}
                      {activeJob.result.probe?.subtitles?.length
                        ? ` • ${activeJob.result.probe.subtitles.length} sub`
                        : ''}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleApplyResult}
                    className="h-8 text-xs"
                  >
                    Pakai URL Hasil di Form
                  </Button>
                </div>
              ) : isJobActive ? (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-300">
                    <Bell className="size-3 text-indigo-300" />
                    Aman ditutup / refresh — tetap jalan di background.
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="glass"
                      size="sm"
                      onClick={() => {
                        showToast(
                          'Proses tetap berjalan di background. Pantau progresnya di ikon notifikasi header.'
                        );
                        onOpenChange(false);
                      }}
                      className="h-7 px-2.5 text-[11px]"
                    >
                      Jalan di Background
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={cancelling}
                      onClick={() => void handleCancel()}
                      className="h-7 px-2.5 text-[11px] text-rose-300"
                    >
                      <Square className="size-3 fill-current" />
                      Batalkan
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {processTab === 'video' ? (
            <>
              {/* 1. Cross-Source Video Selector */}
              <div className="space-y-2.5 rounded-xl border border-line bg-elevated/35 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-medium tracking-wider text-zinc-400 uppercase">
                    1. Sumber Video
                  </span>
                  <div className="inline-flex items-center rounded-lg border border-line bg-card p-0.5">
                    {(
                      [
                        { id: 'vps', label: 'VPS', icon: Server },
                        { id: 'gdrive', label: 'Drive', icon: HardDrive },
                        { id: 's3', label: 'S3', icon: Cloud },
                        { id: 'url', label: 'URL', icon: Link2 },
                      ] as const
                    ).map((opt) => {
                      const Icon = opt.icon;
                      const active = sourceKind === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={isJobActive}
                          onClick={() => setSourceKind(opt.id)}
                          className={cn(
                            'inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors',
                            active
                              ? 'bg-primary-strong text-white'
                              : 'text-zinc-400 hover:text-white'
                          )}
                        >
                          <Icon className="size-3" />
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {sourceKind === 'vps' ? (
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1 rounded-xl border border-line bg-card px-3 py-2 text-xs">
                      {vpsRelPath ? (
                        <div className="min-w-0">
                          <p className="truncate font-medium text-white">
                            {vpsFileName || vpsRelPath}
                          </p>
                          <p className="truncate font-mono text-[10px] text-zinc-400">
                            {vpsRelPath}
                          </p>
                        </div>
                      ) : (
                        <span className="text-zinc-500">Belum ada file lokal VPS dipilih...</span>
                      )}
                    </div>
                    <Button
                      type="button"
                      variant="glass"
                      size="sm"
                      disabled={isJobActive}
                      onClick={() => setVpsPickerOpen(true)}
                      className="h-9 shrink-0 text-xs"
                    >
                      <FolderOpen className="size-3.5 text-sky-300" />
                      Pilih VPS
                    </Button>
                  </div>
                ) : sourceKind === 'gdrive' ? (
                  !gdriveConnected ? (
                    <p className="rounded-xl border border-dashed border-line p-3 text-center text-xs text-zinc-400">
                      Google Drive belum terhubung. Hubungkan melalui{' '}
                      <strong className="text-zinc-200">
                        Pengaturan → Google Drive Quick Auth
                      </strong>
                      .
                    </p>
                  ) : (
                    <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1 rounded-xl border border-line bg-card px-3 py-2 text-xs">
                        {driveFile ? (
                          <div className="min-w-0">
                            <p className="truncate font-medium text-white">{driveFile.name}</p>
                            <p className="font-mono text-[10px] text-emerald-300">
                              Google Drive • {driveFile.extension.toUpperCase()}
                            </p>
                          </div>
                        ) : (
                          <span className="text-zinc-500">
                            Belum ada file Google Drive dipilih...
                          </span>
                        )}
                      </div>
                      <Button
                        type="button"
                        variant="glass"
                        size="sm"
                        disabled={isJobActive}
                        onClick={() => setDrivePickerOpen(true)}
                        className="h-9 shrink-0 text-xs"
                      >
                        <HardDrive className="size-3.5 text-emerald-300" />
                        Pilih Drive
                      </Button>
                    </div>
                  )
                ) : sourceKind === 's3' ? (
                  !s3Configured ? (
                    <p className="rounded-xl border border-dashed border-line p-3 text-center text-xs text-zinc-400">
                      S3 Bucket belum dikonfigurasi. Atur melalui{' '}
                      <strong className="text-zinc-200">Pengaturan → S3 Bucket Storage</strong>.
                    </p>
                  ) : (
                    <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1 rounded-xl border border-line bg-card px-3 py-2 text-xs">
                        {s3File ? (
                          <div className="min-w-0">
                            <p className="truncate font-medium text-white">{s3File.name}</p>
                            <p className="truncate font-mono text-[10px] text-amber-300">
                              s3://{s3File.bucket}/{s3File.key}
                            </p>
                          </div>
                        ) : (
                          <span className="text-zinc-500">Belum ada file S3 Bucket dipilih...</span>
                        )}
                      </div>
                      <Button
                        type="button"
                        variant="glass"
                        size="sm"
                        disabled={isJobActive}
                        onClick={() => setS3PickerOpen(true)}
                        className="h-9 shrink-0 text-xs"
                      >
                        <Cloud className="size-3.5 text-amber-300" />
                        Pilih S3
                      </Button>
                    </div>
                  )
                ) : (
                  <div className="relative">
                    <Link2 className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-zinc-500" />
                    <Input
                      type="url"
                      value={manualUrl}
                      onChange={(e) => setManualUrl(e.target.value)}
                      placeholder="https://cdn.example.com/movie.mkv atau URL video direct..."
                      className="h-9 pl-8.5 text-xs"
                      disabled={isJobActive}
                    />
                  </div>
                )}
              </div>

              {/* 2. Output Destination, Container & Filename */}
              <div className="space-y-3 rounded-xl border border-line bg-elevated/35 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-medium tracking-wider text-zinc-400 uppercase">
                    2. Tujuan Simpan &amp; Format Output
                  </span>
                  <Badge
                    variant={
                      outputDestination === 'gdrive'
                        ? 'emerald'
                        : outputDestination === 's3'
                          ? 'amber'
                          : 'sky'
                    }
                    className="text-[9px]"
                  >
                    {outputDestination === 'gdrive'
                      ? 'Upload ke Google Drive'
                      : outputDestination === 's3'
                        ? 'Upload ke S3 Bucket'
                        : 'Simpan di VPS'}
                  </Badge>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    disabled={isJobActive}
                    onClick={() => {
                      setOutputDestination('vps');
                      setError(null);
                    }}
                    className={cn(
                      'flex cursor-pointer items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors sm:px-3',
                      outputDestination === 'vps'
                        ? 'border-sky-400/50 bg-sky-500/15 text-white'
                        : 'border-line bg-card/80 text-zinc-400 hover:border-white/20 hover:text-zinc-200'
                    )}
                  >
                    <Server
                      className={cn(
                        'size-4 shrink-0',
                        outputDestination === 'vps' ? 'text-sky-300' : 'text-zinc-500'
                      )}
                    />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold">VPS</p>
                      <p className="truncate text-[10px] text-zinc-400">Lokal VPS</p>
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={isJobActive}
                    onClick={() => {
                      setOutputDestination('gdrive');
                      setError(null);
                    }}
                    className={cn(
                      'flex cursor-pointer items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors sm:px-3',
                      outputDestination === 'gdrive'
                        ? 'border-emerald-400/50 bg-emerald-500/15 text-white'
                        : 'border-line bg-card/80 text-zinc-400 hover:border-white/20 hover:text-zinc-200'
                    )}
                  >
                    <HardDrive
                      className={cn(
                        'size-4 shrink-0',
                        outputDestination === 'gdrive' ? 'text-emerald-300' : 'text-zinc-500'
                      )}
                    />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold">Drive</p>
                      <p className="truncate text-[10px] text-zinc-400">
                        {!gdriveConnected
                          ? 'Belum aktif'
                          : !gdriveCanUpload
                            ? 'Izin baca'
                            : 'Siap unggah'}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={isJobActive}
                    onClick={() => {
                      setOutputDestination('s3');
                      setError(null);
                    }}
                    className={cn(
                      'flex cursor-pointer items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors sm:px-3',
                      outputDestination === 's3'
                        ? 'border-amber-400/50 bg-amber-500/15 text-white'
                        : 'border-line bg-card/80 text-zinc-400 hover:border-white/20 hover:text-zinc-200'
                    )}
                  >
                    <Cloud
                      className={cn(
                        'size-4 shrink-0',
                        outputDestination === 's3' ? 'text-amber-300' : 'text-zinc-500'
                      )}
                    />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold">S3 Bucket</p>
                      <p className="truncate text-[10px] text-zinc-400">
                        {!s3Configured
                          ? 'Belum diatur'
                          : s3TargetBucket ||
                            s3DefaultBucket ||
                            (s3Reachable ? 'Siap unggah' : 'Cek S3')}
                      </p>
                    </div>
                  </button>
                </div>

                {outputDestination === 's3' && s3Configured ? (
                  <div className="grid grid-cols-1 gap-2 rounded-xl border border-amber-500/25 bg-amber-500/6 p-2.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[10px] font-medium text-amber-200/90">
                        Bucket S3 Tujuan
                      </label>
                      {s3Buckets.length > 0 ? (
                        <select
                          value={s3TargetBucket || s3DefaultBucket || s3Buckets[0]?.name || ''}
                          disabled={isJobActive}
                          onChange={(e) => setS3TargetBucket(e.target.value)}
                          className="h-8 w-full rounded-lg border border-line bg-card px-2 font-mono text-xs text-zinc-100 focus:border-amber-400/60 focus:outline-none"
                        >
                          {s3Buckets.map((b) => (
                            <option key={b.name} value={b.name}>
                              {b.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <Input
                          value={s3TargetBucket}
                          disabled={isJobActive}
                          onChange={(e) => setS3TargetBucket(e.target.value)}
                          placeholder={s3DefaultBucket || 'Auto-deteksi bucket (mis. cloud)'}
                          className="h-8 font-mono text-xs"
                        />
                      )}
                    </div>
                    <div>
                      <label className="mb-1 block text-[10px] font-medium text-amber-200/90">
                        Folder / Prefix (Opsional)
                      </label>
                      <Input
                        value={s3TargetPrefix}
                        disabled={isJobActive}
                        onChange={(e) => setS3TargetPrefix(e.target.value)}
                        placeholder="Root bucket (atau mis. movies/)"
                        className="h-8 font-mono text-xs"
                      />
                    </div>
                  </div>
                ) : null}

                <div className="grid grid-cols-1 gap-2.5 border-t border-line pt-2.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                      Format Output Container
                    </label>
                    <div className="grid grid-cols-2 gap-1 rounded-lg border border-line bg-card p-0.5">
                      <button
                        type="button"
                        disabled={isJobActive}
                        onClick={() => setOutputContainer('mp4')}
                        className={cn(
                          'cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium transition-colors',
                          outputContainer === 'mp4'
                            ? 'bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-400/35'
                            : 'text-zinc-400 hover:text-white'
                        )}
                      >
                        MP4 (Faststart)
                      </button>
                      <button
                        type="button"
                        disabled={isJobActive}
                        onClick={() => setOutputContainer('mkv')}
                        className={cn(
                          'cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium transition-colors',
                          outputContainer === 'mkv'
                            ? 'bg-indigo-500/25 text-indigo-200 ring-1 ring-indigo-400/35'
                            : 'text-zinc-400 hover:text-white'
                        )}
                      >
                        MKV (mkvmerge)
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                      Nama File Output (Opsional)
                    </label>
                    <Input
                      value={outputName}
                      onChange={(e) => setOutputName(e.target.value)}
                      placeholder="Otomatis dari nama sumber"
                      className="h-8 text-xs"
                      disabled={isJobActive}
                    />
                  </div>
                </div>

                {outputDestination === 'gdrive' && (!gdriveConnected || !gdriveCanUpload) ? (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-200">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                    <span>
                      {!gdriveConnected
                        ? 'Google Drive belum terhubung. Hubungkan akun Google Drive di Pengaturan Global CMS (D1) terlebih dahulu.'
                        : 'Akun Google Drive terhubung dengan izin baca saja. Buka Pengaturan Global CMS (D1) lalu klik "Aktifkan Izin Upload" sekali agar VPS dapat mengunggah video ke Drive.'}
                    </span>
                  </div>
                ) : outputDestination === 's3' && !s3Configured ? (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-200">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                    <span>
                      S3 Bucket belum dikonfigurasi. Buka{' '}
                      <strong>Pengaturan Global CMS (D1) → S3 Bucket Storage</strong> dan simpan
                      kredensial S3 Anda terlebih dahulu.
                    </span>
                  </div>
                ) : autoApplyTarget ? (
                  <div className="flex items-center gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/8 px-2.5 py-1.5 text-[11px] text-emerald-200">
                    <CheckCircle2 className="size-3.5 shrink-0 text-emerald-400" />
                    <span>
                      {autoApplyTarget.postId
                        ? `Saat selesai diunggah ke ${outputDestination === 'gdrive' ? 'Google Drive' : outputDestination === 's3' ? 'S3 Bucket' : 'VPS'}, ${normalizedTargetUrlLabel} konten ini akan otomatis diperbarui.`
                        : `Saat selesai diunggah ke ${outputDestination === 'gdrive' ? 'Google Drive' : outputDestination === 's3' ? 'S3 Bucket' : 'VPS'}, ${normalizedTargetUrlLabel} akan otomatis mengisi draft konten baru Anda.`}
                    </span>
                  </div>
                ) : null}
              </div>

              {/* 3. Advanced Streaming Optimization Accordion */}
              <div className="rounded-xl border border-line bg-elevated/35">
                <div className="flex items-center justify-between gap-2 p-3.5">
                  <button
                    type="button"
                    onClick={() => setOptimizationExpanded((prev) => !prev)}
                    aria-expanded={optimizationExpanded}
                    className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 text-left"
                  >
                    <div className="flex min-w-0 items-start gap-2">
                      <SlidersHorizontal className="mt-0.5 size-3.5 shrink-0 text-indigo-400" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white">
                          3. Optimisasi Streaming &amp; Audio AAC
                        </p>
                        <p className="mt-0.5 truncate font-mono text-[10px] text-zinc-400">
                          {optimizationSummaryText}
                        </p>
                      </div>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line bg-card px-2 py-0.5 text-[10px] font-medium text-zinc-300">
                      Atur
                      <ChevronDown
                        className={cn(
                          'size-3 text-zinc-400 transition-transform duration-200',
                          optimizationExpanded && 'rotate-180'
                        )}
                      />
                    </span>
                  </button>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={optimizeStream}
                    aria-label="Aktifkan Optimisasi Streaming & Audio AAC"
                    disabled={isJobActive}
                    onClick={() => setOptimizeStream((prev) => !prev)}
                    className={cn(
                      'ml-1 flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors',
                      optimizeStream ? 'bg-primary' : 'bg-zinc-700'
                    )}
                  >
                    <span
                      className={cn(
                        'size-4 rounded-full bg-white transition-transform',
                        optimizeStream ? 'translate-x-4' : 'translate-x-0'
                      )}
                    />
                  </button>
                </div>

                {optimizationExpanded ? (
                  <div className="space-y-3 border-t border-line px-3.5 pt-3 pb-3.5">
                    {!optimizeStream ? (
                      <p className="text-[11px] text-zinc-400">
                        Optimisasi dinonaktifkan. Aktifkan sakelar di kanan atas untuk mengatur mode
                        encode H.264, bitrate audio AAC 2ch, atau pemotongan black bar otomatis.
                      </p>
                    ) : (
                      <>
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          <div>
                            <label className="mb-1 flex items-center justify-between text-[11px] font-medium text-zinc-400">
                              <span>Mode Video</span>
                              {requiresVideoReencode ? (
                                <span className="inline-flex items-center gap-1 font-mono text-[10px] text-amber-300">
                                  <Lock className="size-2.5" />
                                  Auto Re-encode
                                </span>
                              ) : null}
                            </label>
                            <div className="grid grid-cols-2 gap-1 rounded-lg border border-line bg-card p-0.5">
                              <button
                                type="button"
                                disabled={isJobActive || requiresVideoReencode}
                                onClick={() => setPreferredVideoMode('smart')}
                                title={
                                  requiresVideoReencode
                                    ? 'Smart Copy tidak tersedia saat Auto-Crop atau Hardsub aktif'
                                    : undefined
                                }
                                className={cn(
                                  'cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                                  effectiveVideoMode === 'smart'
                                    ? 'bg-primary-strong text-white'
                                    : 'text-zinc-400 hover:text-white'
                                )}
                              >
                                Smart Copy
                              </button>
                              <button
                                type="button"
                                disabled={isJobActive}
                                onClick={() => setPreferredVideoMode('force')}
                                className={cn(
                                  'cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium transition-colors',
                                  effectiveVideoMode === 'force'
                                    ? 'bg-primary-strong text-white'
                                    : 'text-zinc-400 hover:text-white'
                                )}
                              >
                                Re-encode H.264
                              </button>
                            </div>
                            {requiresVideoReencode ? (
                              <p className="mt-1 text-[10px] text-amber-200/90">
                                Otomatis disinkronkan ke <strong>Re-encode H.264</strong> karena{' '}
                                {effectiveCropBlackBars && effectiveBurnSubtitle
                                  ? 'Auto-Crop & Hardsub'
                                  : effectiveBurnSubtitle
                                    ? 'Burn Subtitle (Hardsub)'
                                    : 'Auto-Crop Black Bar'}{' '}
                                sedang aktif.
                              </p>
                            ) : null}
                          </div>

                          <div>
                            <label className="mb-1 flex items-center justify-between text-[11px] font-medium text-zinc-400">
                              <span>Audio AAC 2ch (Stereo)</span>
                              <label className="inline-flex cursor-pointer items-center gap-1 text-[10px] text-zinc-300">
                                <input
                                  type="checkbox"
                                  checked={convertAudioAac}
                                  disabled={isJobActive}
                                  onChange={(e) => setConvertAudioAac(e.target.checked)}
                                  className="accent-primary"
                                />
                                AAC 2ch
                              </label>
                            </label>
                            <div className="grid grid-cols-3 gap-1 rounded-lg border border-line bg-card p-0.5">
                              {(['128k', '192k', '256k'] as const).map((br) => (
                                <button
                                  key={br}
                                  type="button"
                                  disabled={isJobActive || !convertAudioAac}
                                  onClick={() => setAudioBitrate(br)}
                                  className={cn(
                                    'cursor-pointer rounded-md py-1 font-mono text-[11px] font-medium transition-colors disabled:opacity-40',
                                    audioBitrate === br && convertAudioAac
                                      ? 'bg-primary-strong text-white'
                                      : 'text-zinc-400 hover:text-white'
                                  )}
                                >
                                  {br}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>

                        {/* Auto-Crop Black Bars (FFmpeg cropdetect) */}
                        <div
                          className={cn(
                            'space-y-1.5 rounded-xl border px-3 py-2.5 transition-colors',
                            effectiveCropBlackBars
                              ? 'border-sky-400/40 bg-sky-500/8'
                              : 'border-line bg-card/75'
                          )}
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex min-w-0 items-start gap-2">
                              <Crop className="mt-0.5 size-3.5 shrink-0 text-sky-400" />
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <p className="text-xs font-semibold text-white">
                                    Potong Black Bar Otomatis
                                  </p>
                                  <Badge variant="sky" className="px-1.5 py-0 text-[9px]">
                                    cropdetect
                                  </Badge>
                                </div>
                                <p className="mt-0.5 text-[11px] text-zinc-400">
                                  Deteksi &amp; potong garis hitam letterbox/pillarbox otomatis.
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={effectiveCropBlackBars}
                              aria-label="Potong Black Bar Otomatis"
                              disabled={isJobActive}
                              onClick={handleToggleAutoCrop}
                              className={cn(
                                'flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors',
                                effectiveCropBlackBars ? 'bg-sky-500' : 'bg-zinc-700'
                              )}
                            >
                              <span
                                className={cn(
                                  'size-4 rounded-full bg-white transition-transform',
                                  effectiveCropBlackBars ? 'translate-x-4' : 'translate-x-0'
                                )}
                              />
                            </button>
                          </div>
                          {effectiveCropBlackBars ? (
                            <p className="pl-5.5 text-[10px] text-sky-200/90">
                              Mode video otomatis diubah ke <strong>Re-encode H.264</strong> karena
                              pemotongan frame membutuhkan proses encode ulang.
                            </p>
                          ) : null}
                        </div>
                      </>
                    )}
                  </div>
                ) : null}
              </div>

              {/* Shortcut to Step 2 (Subtitles) */}
              <button
                type="button"
                onClick={() => setProcessTab('subtitle')}
                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-line bg-card/70 px-3.5 py-2.5 text-left text-xs text-zinc-300 transition-colors hover:border-white/20 hover:bg-elevated hover:text-white"
              >
                <span className="inline-flex items-center gap-2">
                  <Subtitles className="size-3.5 text-emerald-400" />
                  <span>
                    {subtitles.length > 0
                      ? `${subtitles.length} track subtitle siap digabung${effectiveBurnSubtitle ? ' (Hardsub)' : ''}`
                      : 'Ingin menambah subtitle (SubSource / Upload .srt/.ass)?'}
                  </span>
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 font-medium text-indigo-300">
                  Langkah 2
                  <ArrowRight className="size-3.5" />
                </span>
              </button>
            </>
          ) : (
            /* STEP 2: SUBTITLES (SOFTSUB / SUBSOURCE / HARDSUB) */
            <div className="space-y-3 rounded-xl border border-line bg-elevated/35 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Subtitles className="size-3.5 text-emerald-400" />
                  <div>
                    <p className="text-xs font-semibold text-white">
                      {effectiveBurnSubtitle
                        ? 'Subtitle (Burn Hardsub ke Video)'
                        : 'Tambah Subtitle (Softsub / Hardsub)'}
                    </p>
                    <p className="text-[11px] text-zinc-400">
                      Format <code className="text-zinc-200">.srt</code>,{' '}
                      <code className="text-zinc-200">.vtt</code>,{' '}
                      <code className="text-zinc-200">.ass</code>,{' '}
                      <code className="text-zinc-200">.ssa</code> (maks. 5 MB, maks. 6 track).
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    ref={subInputRef}
                    type="file"
                    accept=".srt,.vtt,.ass,.ssa"
                    onChange={(e) => void handleSubtitleFileChange(e)}
                    className="hidden"
                  />
                  <Button
                    type="button"
                    variant={subsourceOpen ? 'outline' : 'glass'}
                    size="sm"
                    disabled={isJobActive}
                    onClick={() => setSubsourceOpen((prev) => !prev)}
                    className="h-8 text-xs"
                  >
                    {subsourceOpen ? (
                      <>
                        <X className="size-3.5 text-zinc-400" />
                        Tutup SubSource
                      </>
                    ) : (
                      <>
                        <Globe className="size-3.5 text-indigo-300" />
                        Cari Online (SubSource)
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="glass"
                    size="sm"
                    disabled={uploadingSub || isJobActive || subtitles.length >= 6}
                    onClick={() => subInputRef.current?.click()}
                    className="h-8 text-xs"
                  >
                    {uploadingSub ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Upload className="size-3.5 text-emerald-300" />
                    )}
                    Upload File
                  </Button>
                </div>
              </div>

              {subsourceOpen ? (
                subsourceConfigured ? (
                  <SubSourceSubtitlePicker
                    tmdbContext={tmdbContext}
                    disabled={isJobActive}
                    maxReached={subtitles.length >= 6}
                    onClose={() => setSubsourceOpen(false)}
                    onAddStagedSubtitle={({ subtitle, isoLang, languageLabel }) => {
                      setSubtitles((prev) => {
                        if (prev.length >= 6) return prev;
                        const alreadyHasDefault = prev.some((t) => t.isDefault);
                        return [
                          ...prev,
                          {
                            subtitle,
                            language: isoLang,
                            title: languageLabel,
                            isDefault: !alreadyHasDefault && isoLang === 'ind',
                          },
                        ];
                      });
                    }}
                  />
                ) : (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2.5 text-[11px] text-amber-200">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                    <span>
                      <strong>SubSource API Key belum diatur.</strong> Buka{' '}
                      <strong>Pengaturan Global CMS (D1)</strong> di halaman{' '}
                      <code className="text-white">/admin</code> dan simpan API Key SubSource untuk
                      mencari &amp; mengunduh subtitle Indonesia/English secara online.
                    </span>
                  </div>
                )
              ) : null}

              {subtitles.length > 0 ? (
                <div className="space-y-2">
                  {subtitles.map((track, idx) => (
                    <div
                      key={track.subtitle.id}
                      className="space-y-2 rounded-xl border border-line bg-card p-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <Badge variant="emerald">{track.subtitle.format.toUpperCase()}</Badge>
                          {effectiveBurnSubtitle &&
                          burnTargetTrack?.subtitle.id === track.subtitle.id ? (
                            <Badge variant="amber" className="px-1.5 py-0 text-[9px]">
                              <Flame className="size-2.5" />
                              Burn
                            </Badge>
                          ) : null}
                          <span className="truncate text-xs font-medium text-white">
                            {track.subtitle.fileName}
                          </span>
                          <span className="shrink-0 font-mono text-[10px] text-zinc-500">
                            {formatBytes(track.subtitle.sizeBytes)}
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={isJobActive}
                          onClick={() =>
                            setSubtitles((prev) => prev.filter((_, itemIdx) => itemIdx !== idx))
                          }
                          aria-label={`Hapus subtitle ${track.subtitle.fileName}`}
                          className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-zinc-400 hover:bg-rose-500/15 hover:text-rose-300"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>

                      <div className="grid grid-cols-12 items-center gap-2">
                        <select
                          value={track.language}
                          disabled={isJobActive}
                          onChange={(e) => {
                            const nextLang = e.target.value;
                            setSubtitles((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, language: nextLang } : item
                              )
                            );
                          }}
                          className="col-span-5 h-8 rounded-lg border border-line bg-elevated px-2 text-xs text-zinc-100 focus:border-primary/60 focus:outline-none"
                        >
                          {SUBTITLE_LANGUAGE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>

                        <Input
                          value={track.title}
                          disabled={isJobActive}
                          onChange={(e) => {
                            const nextTitle = e.target.value;
                            setSubtitles((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, title: nextTitle } : item
                              )
                            );
                          }}
                          placeholder="Label track (mis. Indonesia)"
                          className="col-span-5 h-8 text-xs"
                        />

                        <label className="col-span-2 flex cursor-pointer items-center justify-end gap-1 text-[11px] text-zinc-300">
                          <input
                            type="checkbox"
                            checked={track.isDefault}
                            disabled={isJobActive}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setSubtitles((prev) =>
                                prev.map((item, i) => ({
                                  ...item,
                                  isDefault: i === idx ? checked : checked ? false : item.isDefault,
                                }))
                              );
                            }}
                            className="accent-primary"
                          />
                          Default
                        </label>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-lg border border-dashed border-line px-3 py-2 text-[11px] text-zinc-500">
                  <ShieldCheck className="size-3.5 shrink-0 text-emerald-500/70" />
                  <span>
                    Belum ada file subtitle ditambahkan (opsional jika hanya ingin optimisasi AAC /
                    streaming).
                  </span>
                </div>
              )}

              {hasAssSub && outputContainer === 'mp4' && !effectiveBurnSubtitle ? (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                  <span>
                    File <strong>.ass/.ssa</strong> terdeteksi. Format{' '}
                    <strong>MKV (mkvmerge)</strong> atau aktifkan <strong>Burn Subtitle</strong>{' '}
                    disarankan agar gaya subtitle tetap utuh.
                  </span>
                  <button
                    type="button"
                    onClick={() => setOutputContainer('mkv')}
                    className="shrink-0 cursor-pointer rounded-md border border-amber-400/40 bg-amber-500/20 px-2 py-1 text-[10px] font-medium text-white hover:bg-amber-500/30"
                  >
                    Pakai MKV
                  </button>
                </div>
              ) : null}

              {/* Burn Subtitle (Hardsub) Toggle — Auto-Syncs to Re-encode H.264 */}
              <div
                className={cn(
                  'space-y-1.5 rounded-xl border px-3 py-2.5 transition-colors',
                  effectiveBurnSubtitle
                    ? 'border-amber-400/40 bg-amber-500/10'
                    : 'border-line bg-card/75'
                )}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-2">
                    <Flame
                      className={cn(
                        'mt-0.5 size-3.5 shrink-0',
                        effectiveBurnSubtitle ? 'text-amber-300' : 'text-zinc-400'
                      )}
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-xs font-semibold text-white">
                          Burn Subtitle (Hardsub ke Frame Video)
                        </p>
                        <Badge variant="amber" className="px-1.5 py-0 text-[9px]">
                          SRT • ASS • SSA
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-[11px] text-zinc-400">
                        {subtitles.length === 0
                          ? 'Tambahkan subtitle (.srt, .ass, atau .ssa) terlebih dahulu untuk mengaktifkan hardsub.'
                          : !burnTargetTrack
                            ? 'Hanya subtitle .srt, .ass, dan .ssa yang dapat di-burn ke video (.vtt hanya untuk softsub).'
                            : effectiveBurnSubtitle
                              ? `Track "${burnTargetTrack.subtitle.fileName}" akan ditanam permanen ke frame video.`
                              : 'Opsional — tanam subtitle secara permanen ke frame video (menjaga gaya .ass/.ssa).'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={effectiveBurnSubtitle}
                    aria-label="Burn Subtitle saat Re-encode"
                    disabled={isJobActive || !burnTargetTrack}
                    onClick={handleToggleBurnSubtitle}
                    className={cn(
                      'flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                      effectiveBurnSubtitle ? 'bg-amber-500' : 'bg-zinc-700'
                    )}
                  >
                    <span
                      className={cn(
                        'size-4 rounded-full bg-white transition-transform',
                        effectiveBurnSubtitle ? 'translate-x-4' : 'translate-x-0'
                      )}
                    />
                  </button>
                </div>
                {effectiveBurnSubtitle ? (
                  <p className="pl-5.5 text-[10px] text-amber-200/90">
                    Mode video otomatis disinkronkan ke <strong>Re-encode H.264</strong> agar
                    subtitle dapat ditanam permanen ke video.
                  </p>
                ) : null}
              </div>
            </div>
          )}
        </div>

        {/* Compact Single-Row Sticky Footer */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-line bg-card/95 px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5 sm:py-3">
          <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-zinc-400">
            {optimizeStream
              ? `${outputContainer.toUpperCase()} • ${effectiveVideoMode === 'force' ? 'H.264' : 'Smart Copy'}${effectiveCropBlackBars ? ' + Crop' : ''}${effectiveBurnSubtitle ? ' + Hardsub' : subtitles.length > 0 ? ` + ${subtitles.length} Sub` : ''}${convertAudioAac ? ` • AAC ${audioBitrate}` : ''} → ${outputDestination === 'gdrive' ? 'Drive' : outputDestination === 's3' ? 'S3' : 'VPS'}`
              : `Softsub ${outputContainer.toUpperCase()}${subtitles.length > 0 ? ` (${subtitles.length} Sub)` : ''} → ${outputDestination === 'gdrive' ? 'Drive' : outputDestination === 's3' ? 'S3' : 'VPS'}`}
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onOpenChange(false)}
              className="h-8 px-3 text-xs"
            >
              Tutup
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={starting || isJobActive}
              onClick={() => void handleStartProcess()}
              className="h-8 px-3.5 text-xs"
            >
              {starting || isJobActive ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Wand2 className="size-3.5" />
              )}
              {isJobActive
                ? 'Memproses...'
                : activeBackgroundJobs.length > 0
                  ? 'Antrikan di VPS'
                  : 'Mulai Proses di VPS'}
            </Button>
          </div>
        </div>
      </DialogContent>

      {/* Nested Pickers for Cross-Source Selection */}
      <VpsMediaPickerDialog
        open={vpsPickerOpen}
        onOpenChange={setVpsPickerOpen}
        targetLabel="Sumber Encode / Subtitle"
        vpsReachable={vpsReachable}
        gdriveConnected={gdriveConnected}
        s3Configured={s3Configured}
        s3DefaultBucket={s3DefaultBucket}
        s3Buckets={s3Buckets}
        onSelectVideo={(video) => {
          if (video.relPath) {
            setSourceKind('vps');
            setVpsRelPath(video.relPath);
            setVpsFileName(video.name);
            if (!outputName) setOutputName(video.name.replace(/\.(mp4|mkv)$/i, ''));
          } else {
            setSourceKind('url');
            setManualUrl(video.streamUrl);
          }
        }}
      />

      {gdriveConnected ? (
        <GoogleDrivePickerDialog
          open={drivePickerOpen}
          onOpenChange={setDrivePickerOpen}
          targetLabel="Sumber Encode / Subtitle (Drive)"
          accountEmail={gdriveAccountEmail}
          onSelectVideo={(video: GoogleDriveVideoItem) => {
            setSourceKind('gdrive');
            setDriveFile({ id: video.id, name: video.name, extension: video.extension });
            if (!outputName) setOutputName(video.name.replace(/\.(mp4|mkv)$/i, ''));
          }}
        />
      ) : null}

      {s3Configured ? (
        <S3BucketPickerDialog
          open={s3PickerOpen}
          onOpenChange={setS3PickerOpen}
          targetLabel="Sumber Encode / Subtitle (S3 Bucket)"
          defaultBucket={s3DefaultBucket}
          availableBuckets={s3Buckets}
          endpointLabel={s3Endpoint}
          onSelectVideo={(video: S3VideoItem) => {
            setSourceKind('s3');
            setS3File({
              bucket: video.bucket,
              key: video.key,
              name: video.name,
              extension: video.extension,
            });
            if (!outputName) setOutputName(video.name.replace(/\.(mp4|mkv)$/i, ''));
          }}
        />
      ) : null}
    </>
  );
}
