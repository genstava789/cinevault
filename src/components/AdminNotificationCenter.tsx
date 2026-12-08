import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCheck,
  CheckCircle2,
  ClipboardCopy,
  Clock,
  Cloud,
  ExternalLink,
  HardDrive,
  ListFilter,
  Loader2,
  RefreshCw,
  Server,
  ServerOff,
  Square,
  Subtitles,
  Trash2,
  Wand2,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  cancelVpsJob,
  clearVpsJobNotifications,
  createAdminPost,
  deleteVpsJobNotification,
  fetchVpsJobs,
  markVpsJobsRead,
} from '@/lib/api';
import {
  applyCompletedJobToPendingDraft,
  buildAutoPublishPayloadFromDraft,
  clearPendingPostDraft,
  readPendingPostDraft,
} from '@/lib/pendingPostDraft';
import { showToast } from '@/lib/uiPrompt';
import { cn } from '@/lib/utils';
import type { VpsJobRecord, VpsJobsListResponse } from '@/types/media';

type FilterTab = 'all' | 'active' | 'done';

const ACTIVE_STATUSES = new Set(['queued', 'running']);

export function useAdminVpsJobs(enabled: boolean, boostPolling = false) {
  return useQuery({
    queryKey: ['admin-vps-jobs'],
    queryFn: () => fetchVpsJobs(50),
    enabled,
    staleTime: 1500,
    refetchOnWindowFocus: true,
    refetchIntervalInBackground: false,
    refetchInterval: (query) => {
      if (!enabled) return false;
      const data = query.state.data;
      if (data && data.summary.active > 0) return 2000;
      if (boostPolling) return 5000;
      return 15_000;
    },
  });
}

function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 || i === 0 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`;
}

function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 15) return 'Baru saja';
  if (diffSec < 60) return `${diffSec} dtk lalu`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} mnt lalu`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} jam lalu`;
  const days = Math.floor(hrs / 24);
  return `${days} hr lalu`;
}

function formatEtaIndonesian(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return '';
  const s = Math.max(1, Math.round(seconds));
  if (s < 60) return `~${s} detik`;
  if (s < 120) {
    const remSec = s % 60;
    return remSec >= 10 ? `~1 mnt ${remSec} dtk` : '~1 menit';
  }
  const totalMins = Math.round(s / 60);
  if (totalMins < 60) return `~${totalMins} menit`;
  const hrs = Math.floor(totalMins / 60);
  const remMins = totalMins % 60;
  return remMins > 0 ? `~${hrs} jam ${remMins} mnt` : `~${hrs} jam`;
}

function getJobKindMeta(job: VpsJobRecord): { label: string; isSubtitleOnly: boolean } {
  if (job.kind === 'cropdetect_check') return { label: 'Cropdetect', isSubtitleOnly: false };
  if (job.kind === 'import_url') return { label: 'aria2c URL', isSubtitleOnly: false };
  if (job.kind === 'import_gdrive') return { label: 'Google Drive', isSubtitleOnly: false };
  if (job.kind === 'import_s3') return { label: 'S3 Bucket', isSubtitleOnly: false };
  if (job.kind === 'process_video') {
    if (!job.optimizeStream && (job.subtitleCount ?? 0) > 0) {
      return { label: 'Softsub', isSubtitleOnly: true };
    }
    const parts: string[] = [];
    if (job.cropBlackBars) parts.push('Crop');
    if (job.burnSubtitle) parts.push('Burn Sub');
    else if ((job.subtitleCount ?? 0) > 0) parts.push('Sub');
    if (parts.length > 0) {
      return { label: `Encode + ${parts.join(' + ')}`, isSubtitleOnly: false };
    }
    return { label: 'Encode', isSubtitleOnly: false };
  }
  return { label: 'VPS', isSubtitleOnly: false };
}

function getJobDisplayTitle(job: VpsJobRecord): string {
  if (job.title && job.title.trim()) return job.title.trim();
  if (job.result?.name) return job.result.name;
  if (job.kind === 'cropdetect_check') return 'Cek Cropdetect Manual';
  if (job.kind === 'import_url') return 'Download URL (aria2c)';
  if (job.kind === 'import_gdrive') return 'Salin Google Drive';
  if (job.kind === 'import_s3') return 'Salin S3 Bucket';
  return 'Proses Video VPS';
}

/**
 * Mounted once for Admin users to keep background job state synced globally
 * and show real-time toast alerts whenever a background job completes or fails.
 */
export function AdminJobsWatcher() {
  const queryClient = useQueryClient();
  const jobsQuery = useAdminVpsJobs(true, false);
  const initializedRef = useRef(false);
  const prevStatusRef = useRef<Map<string, string>>(new Map());
  const autoPublishingJobIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const jobs = jobsQuery.data?.jobs;
    if (!jobs) return;

    const invalidateContentQueries = () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-posts'] });
      void queryClient.invalidateQueries({ queryKey: ['home-feed'] });
      void queryClient.invalidateQueries({ queryKey: ['public-posts'] });
      void queryClient.invalidateQueries({ queryKey: ['cms-post'] });
      void queryClient.invalidateQueries({ queryKey: ['catalog-cms'] });
    };

    const publishPendingDraftFallback = (
      job: VpsJobRecord,
      destLabel: string
    ): 'auto-publishing' | 'draft-saved' | 'none' => {
      const currentDraft = readPendingPostDraft();
      if (!currentDraft || currentDraft.jobId !== job.id || !job.result?.streamUrl) {
        return 'none';
      }

      if (job.result.autoApplied) {
        clearPendingPostDraft();
        return 'none';
      }

      const publishPayload = buildAutoPublishPayloadFromDraft(currentDraft, job.result.streamUrl);
      if (publishPayload && !autoPublishingJobIdsRef.current.has(job.id)) {
        autoPublishingJobIdsRef.current.add(job.id);
        void createAdminPost(publishPayload)
          .then(() => {
            clearPendingPostDraft();
            invalidateContentQueries();
            showToast(
              `Selesai (${destLabel}) & "${publishPayload.title}" otomatis dipublikasikan!`,
              'success'
            );
          })
          .catch(() => {
            autoPublishingJobIdsRef.current.delete(job.id);
            applyCompletedJobToPendingDraft(
              job.id,
              job.result!.streamUrl,
              job.result!.destination ?? 'vps'
            );
            showToast(
              `Selesai (${destLabel}), namun publikasi otomatis gagal. Silakan publikasikan dari banner CMS.`,
              'error'
            );
          });
        return 'auto-publishing';
      }

      if (!currentDraft.appliedStreamUrl) {
        applyCompletedJobToPendingDraft(
          job.id,
          job.result.streamUrl,
          job.result.destination ?? 'vps'
        );
        return 'draft-saved';
      }
      return 'none';
    };

    // Reconcile any pending new-post draft if its job finished while the page was closed/refreshed
    const pendingDraft = readPendingPostDraft();
    if (pendingDraft) {
      const matchedDone = jobs.find(
        (j) => j.id === pendingDraft.jobId && j.status === 'completed' && j.result?.streamUrl
      );
      if (matchedDone?.result?.streamUrl) {
        if (matchedDone.result.autoApplied) {
          clearPendingPostDraft();
          invalidateContentQueries();
        } else {
          const destLabel =
            matchedDone.result.destination === 'gdrive'
              ? 'Google Drive'
              : matchedDone.result.destination === 's3'
                ? 'S3 Bucket'
                : 'VPS';
          publishPendingDraftFallback(matchedDone, destLabel);
        }
      }
    }

    const prevMap = prevStatusRef.current;
    if (!initializedRef.current) {
      for (const j of jobs) {
        prevMap.set(j.id, j.status);
      }
      initializedRef.current = true;
      return;
    }

    for (const job of jobs) {
      const prevStatus = prevMap.get(job.id);
      if (prevStatus && ACTIVE_STATUSES.has(prevStatus) && !ACTIVE_STATUSES.has(job.status)) {
        const label = job.result?.name || getJobDisplayTitle(job);
        if (job.status === 'completed') {
          if (job.kind === 'cropdetect_check' && job.result?.cropdetect) {
            showToast(`Cropdetect selesai (${label}): ${job.result.cropdetect.summary}`, 'success');
            prevMap.set(job.id, job.status);
            continue;
          }
          const destLabel =
            job.result?.destination === 'gdrive'
              ? 'Google Drive'
              : job.result?.destination === 's3'
                ? 'S3 Bucket'
                : 'VPS';

          if (job.result?.autoApplied) {
            const currentDraft = readPendingPostDraft();
            if (currentDraft?.jobId === job.id) {
              clearPendingPostDraft();
            }
            invalidateContentQueries();
            showToast(
              `Selesai (${destLabel}) & "${job.result.autoApplyPostTitle || label}" otomatis dipublikasikan!`,
              'success'
            );
          } else {
            const fallbackOutcome = publishPendingDraftFallback(job, destLabel);
            if (fallbackOutcome === 'draft-saved') {
              const updatedDraft = readPendingPostDraft();
              showToast(
                `Selesai (${destLabel})! Lengkapi TMDB/Poster lalu publikasikan "${updatedDraft?.form.title || 'Konten Baru'}".`,
                'success'
              );
            } else if (fallbackOutcome === 'none') {
              showToast(`Proses selesai (${destLabel}): ${label}`, 'success');
            }
          }
        } else if (job.status === 'failed') {
          showToast(`Proses gagal: ${label}`, 'error');
        }
      }
      prevMap.set(job.id, job.status);
    }
  }, [jobsQuery.data?.jobs, queryClient]);

  return null;
}

interface JobNotificationCardProps {
  job: VpsJobRecord;
  busyJobId: string | null;
  copiedJobId: string | null;
  onCancel: (jobId: string) => void;
  onCopyUrl: (job: VpsJobRecord) => void;
  onDismiss: (jobId: string) => void;
  compact?: boolean;
}

function JobNotificationCard({
  job,
  busyJobId,
  copiedJobId,
  onCancel,
  onCopyUrl,
  onDismiss,
  compact = false,
}: JobNotificationCardProps) {
  const isRunning = job.status === 'running';
  const isQueued = job.status === 'queued';
  const isActive = isRunning || isQueued;
  const isCompleted = job.status === 'completed';
  const isFailed = job.status === 'failed';
  const isUnread = !isActive && job.read === false;
  const isBusy = busyJobId === job.id;
  const kindMeta = getJobKindMeta(job);
  const title = getJobDisplayTitle(job);
  const etaLabel = isRunning ? formatEtaIndonesian(job.etaSeconds) : '';

  return (
    <div
      className={cn(
        'relative rounded-xl border p-2.5 transition-colors',
        isRunning
          ? 'border-indigo-500/35 bg-indigo-500/10'
          : isQueued
            ? 'border-amber-500/35 bg-amber-500/8'
            : isUnread
              ? 'border-emerald-500/30 bg-emerald-500/6'
              : 'border-line bg-elevated/45'
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-start gap-2">
          {/* Leading status icon */}
          <span
            className={cn(
              'mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg border',
              isRunning
                ? 'border-indigo-400/35 bg-indigo-500/20 text-indigo-200'
                : isQueued
                  ? 'border-amber-400/35 bg-amber-500/20 text-amber-200'
                  : isCompleted
                    ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300'
                    : isFailed
                      ? 'border-rose-400/35 bg-rose-500/15 text-rose-300'
                      : 'border-amber-400/35 bg-amber-500/15 text-amber-300'
            )}
          >
            {isRunning ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : isQueued ? (
              <Clock className="size-3.5" />
            ) : isCompleted ? (
              <CheckCircle2 className="size-3.5" />
            ) : isFailed ? (
              <XCircle className="size-3.5" />
            ) : (
              <AlertTriangle className="size-3.5" />
            )}
          </span>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {isUnread ? (
                <span
                  aria-label="Belum dibaca"
                  className="size-1.5 shrink-0 rounded-full bg-emerald-400"
                />
              ) : null}
              <p className="truncate text-xs font-semibold text-white" title={title}>
                {title}
              </p>
            </div>

            <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
              {isRunning ? (
                <Badge variant="accent" className="px-1.5 py-0 text-[9px]">
                  <span className="size-1.5 animate-pulse rounded-full bg-indigo-300" />
                  Berjalan
                </Badge>
              ) : isQueued ? (
                <Badge variant="amber" className="px-1.5 py-0 text-[9px]">
                  <Clock className="size-2.5" />
                  {job.queuePosition ? `Antri #${job.queuePosition}` : 'Antri'}
                </Badge>
              ) : null}
              <Badge
                variant={
                  isRunning
                    ? 'accent'
                    : isQueued
                      ? 'amber'
                      : isCompleted
                        ? 'emerald'
                        : isFailed
                          ? 'amber'
                          : 'muted'
                }
                className="px-1.5 py-0 text-[9px]"
              >
                {kindMeta.isSubtitleOnly ? (
                  <Subtitles className="size-2.5" />
                ) : (
                  <Wand2 className="size-2.5" />
                )}
                {kindMeta.label}
              </Badge>
              {job.kind === 'process_video' ? (
                <Badge
                  variant={
                    (job.result?.destination ?? job.outputDestination) === 'gdrive'
                      ? 'emerald'
                      : (job.result?.destination ?? job.outputDestination) === 's3'
                        ? 'amber'
                        : 'sky'
                  }
                  className="px-1.5 py-0 text-[9px]"
                >
                  {(job.result?.destination ?? job.outputDestination) === 'gdrive' ? (
                    <>
                      <HardDrive className="size-2.5" />
                      Drive
                    </>
                  ) : (job.result?.destination ?? job.outputDestination) === 's3' ? (
                    <>
                      <Cloud className="size-2.5" />
                      S3
                    </>
                  ) : (
                    <>
                      <Server className="size-2.5" />
                      VPS
                    </>
                  )}
                </Badge>
              ) : null}
              {job.result?.extension ? (
                <span className="font-mono text-[10px] text-zinc-400 uppercase">
                  {job.result.extension}
                  {job.result.sizeBytes ? ` • ${formatBytes(job.result.sizeBytes)}` : ''}
                </span>
              ) : null}
              {isRunning ? (
                <span className="inline-flex items-center gap-1 font-mono text-[10px] font-medium text-emerald-300">
                  <Clock className="size-2.5 shrink-0" />
                  {etaLabel ? `ETA ${etaLabel}` : 'Menghitung ETA...'}
                </span>
              ) : isQueued ? (
                <span className="inline-flex items-center gap-1 font-mono text-[10px] font-medium text-amber-300">
                  <Clock className="size-2.5 shrink-0" />
                  Menunggu antrian
                </span>
              ) : (
                <span className="inline-flex items-center gap-0.5 font-mono text-[10px] text-zinc-500">
                  <Clock className="size-2.5" />
                  {formatRelativeTime(job.completedAt || job.updatedAt || job.createdAt)}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Action button on top-right: Cancel for running/queued, Dismiss for finished */}
        {isActive ? (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onCancel(job.id)}
            title={isQueued ? 'Batalkan dari antrian' : 'Batalkan proses ini'}
            className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-rose-500/35 bg-rose-500/15 px-1.5 text-[10px] font-medium text-rose-200 transition-colors hover:bg-rose-500/25 disabled:opacity-50"
          >
            {isBusy ? (
              <Loader2 className="size-2.5 animate-spin" />
            ) : (
              <Square className="size-2.5" />
            )}
            Batal
          </button>
        ) : (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onDismiss(job.id)}
            aria-label="Hapus notifikasi ini"
            title="Hapus notifikasi"
            className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-zinc-500 transition-colors hover:bg-white/8 hover:text-zinc-200 disabled:opacity-50"
          >
            {isBusy ? <Loader2 className="size-3 animate-spin" /> : <X className="size-3.5" />}
          </button>
        )}
      </div>

      {/* Live Progress Bar for Running Jobs, Queue Wait Notice for Queued Jobs */}
      {isRunning ? (
        <div className="mt-2 space-y-1">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="truncate text-indigo-100">{job.stage || 'Memproses di VPS...'}</span>
            <span className="shrink-0 font-mono text-[11px] font-semibold text-white">
              {job.encodeSpeed ? `${job.encodeSpeed.toFixed(1)}x • ` : ''}
              {job.progress}%
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-linear-to-r from-indigo-500 via-sky-400 to-emerald-400 transition-all duration-300"
              style={{ width: `${Math.max(4, Math.min(100, job.progress))}%` }}
            />
          </div>
        </div>
      ) : isQueued ? (
        <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-amber-500/25 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-100">
          <span className="truncate">
            {job.stage || 'Menunggu tugas sebelumnya selesai diproses...'}
          </span>
          <span className="shrink-0 font-mono text-[10px] font-semibold text-amber-300">
            {job.queuePosition ? `Antrian #${job.queuePosition}` : 'Antri'}
          </span>
        </div>
      ) : null}

      {/* Completed Result Actions */}
      {isCompleted && job.result ? (
        job.kind === 'cropdetect_check' && job.result.cropdetect ? (
          <div className="mt-2 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge
                  variant={job.result.cropdetect.hasBlackBars ? 'sky' : 'muted'}
                  className="font-mono text-[9px] normal-case"
                >
                  {job.result.cropdetect.recommendedCrop || 'Tidak ada black bar'}
                </Badge>
                <span className="font-mono text-[10px] text-zinc-400">
                  {job.result.cropdetect.sourceWidth}×{job.result.cropdetect.sourceHeight} •{' '}
                  {job.result.cropdetect.sampleWindowLabel}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onCopyUrl(job)}
                className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-sky-400/35 bg-sky-500/15 px-2 text-[10px] font-medium text-sky-100 transition-colors hover:bg-sky-500/25"
              >
                {copiedJobId === job.id ? (
                  <>
                    <Check className="size-2.5" />
                    Disalin
                  </>
                ) : (
                  <>
                    <ClipboardCopy className="size-2.5" />
                    Salin Output
                  </>
                )}
              </button>
            </div>

            {job.result.cropdetect.windowAdjusted && job.result.cropdetect.windowNote ? (
              <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-200">
                {job.result.cropdetect.windowNote}
              </p>
            ) : null}

            <pre
              className={cn(
                'overflow-x-auto rounded-lg border border-white/8 bg-black/45 p-2 font-mono text-[10px] leading-relaxed whitespace-pre-wrap text-zinc-200',
                compact && 'max-h-32 overflow-y-auto'
              )}
            >
              {job.result.cropdetect.outputText}
            </pre>
          </div>
        ) : (
          <div className="mt-2 space-y-1.5">
            {job.result.autoApplied ? (
              <div className="flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/12 px-2 py-1 text-[10px] font-medium text-emerald-200">
                <CheckCircle2 className="size-3 shrink-0 text-emerald-400" />
                <span className="truncate">
                  URL {job.result.autoApplyLabel || 'video'} otomatis diterapkan &amp;
                  dipublikasikan
                  {job.result.autoApplyPostTitle ? ` pada "${job.result.autoApplyPostTitle}"` : ''}
                </span>
              </div>
            ) : job.result.autoApplyError ? (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-200">
                Auto-update gagal ({job.result.autoApplyError}). Gunakan Salin URL di bawah.
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/8 bg-black/30 px-2.5 py-1.5">
              <p
                className={cn(
                  'min-w-0 flex-1 font-mono text-[10px] text-emerald-200',
                  compact ? 'truncate' : 'break-all'
                )}
                title={job.result.name}
              >
                {job.result.name}
              </p>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => onCopyUrl(job)}
                  className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border border-emerald-400/35 bg-emerald-500/15 px-2 text-[10px] font-medium text-emerald-100 transition-colors hover:bg-emerald-500/25"
                >
                  {copiedJobId === job.id ? (
                    <>
                      <Check className="size-2.5" />
                      Disalin
                    </>
                  ) : (
                    <>
                      <ClipboardCopy className="size-2.5" />
                      Salin URL
                    </>
                  )}
                </button>
                <a
                  href={job.result.streamUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Buka stream di tab baru"
                  className="flex size-6 items-center justify-center rounded-md border border-line bg-card text-zinc-300 transition-colors hover:border-white/25 hover:text-white"
                >
                  <ExternalLink className="size-2.5" />
                </a>
              </div>
            </div>
          </div>
        )
      ) : null}

      {/* Failure / Cancellation Reason */}
      {!isActive && !isCompleted ? (
        <p className="mt-1.5 rounded-lg border border-rose-500/25 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-200">
          {job.error || job.stage || 'Proses dihentikan.'}
        </p>
      ) : null}
    </div>
  );
}

interface AdminNotificationBellProps {
  variant: 'mobile' | 'desktop';
}

export function AdminNotificationBell({ variant }: AdminNotificationBellProps) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [allModalOpen, setAllModalOpen] = useState(false);
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [clearingAll, setClearingAll] = useState(false);
  const [markingRead, setMarkingRead] = useState(false);
  const [copiedJobId, setCopiedJobId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const jobsQuery = useAdminVpsJobs(true, open || allModalOpen);
  const data = jobsQuery.data;
  const jobs = useMemo(() => data?.jobs ?? [], [data?.jobs]);
  const summary = data?.summary ?? {
    total: 0,
    active: 0,
    running: 0,
    queued: 0,
    completed: 0,
    failed: 0,
    unread: 0,
  };

  const runningCount = useMemo(
    () => summary.running ?? jobs.filter((j) => j.status === 'running').length,
    [summary.running, jobs]
  );
  const queuedCount = useMemo(
    () => summary.queued ?? jobs.filter((j) => j.status === 'queued').length,
    [summary.queued, jobs]
  );

  const primaryActiveJob = useMemo(
    () =>
      jobs.find((j) => j.status === 'running') ?? jobs.find((j) => j.status === 'queued') ?? null,
    [jobs]
  );

  const primaryEtaText = useMemo(
    () =>
      primaryActiveJob?.status === 'running'
        ? formatEtaIndonesian(primaryActiveJob.etaSeconds)
        : '',
    [primaryActiveJob]
  );

  const activeStatusSummaryText =
    runningCount > 0 && queuedCount > 0
      ? `${runningCount} berjalan • ${queuedCount} antri`
      : runningCount > 0
        ? `${runningCount} proses sedang berjalan`
        : `${queuedCount || summary.active} tugas dalam antrian`;

  const finishedCount = summary.completed + summary.failed;

  const filteredJobs = useMemo(() => {
    if (filterTab === 'active') return jobs.filter((j) => ACTIVE_STATUSES.has(j.status));
    if (filterTab === 'done') return jobs.filter((j) => !ACTIVE_STATUSES.has(j.status));
    return jobs;
  }, [jobs, filterTab]);

  // Automatically clear unread badge as soon as the notification panel or full modal is open
  useEffect(() => {
    if (!(open || allModalOpen) || summary.unread <= 0) return;
    queryClient.setQueryData<VpsJobsListResponse>(['admin-vps-jobs'], (prev) => {
      if (!prev || prev.summary.unread === 0) return prev;
      return {
        ...prev,
        jobs: prev.jobs.map((j) => (ACTIVE_STATUSES.has(j.status) ? j : { ...j, read: true })),
        summary: { ...prev.summary, unread: 0 },
      };
    });
    void markVpsJobsRead();
  }, [open, allModalOpen, summary.unread, queryClient]);

  // Close popover on click outside or Escape
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const refreshJobs = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin-vps-jobs'] });
  };

  const handleMarkAllRead = async (silent = false) => {
    if (markingRead) return;
    // Optimistically clear the unread badge immediately (social-media style)
    queryClient.setQueryData<VpsJobsListResponse>(['admin-vps-jobs'], (prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        jobs: prev.jobs.map((j) => (ACTIVE_STATUSES.has(j.status) ? j : { ...j, read: true })),
        summary: { ...prev.summary, unread: 0 },
      };
    });

    if (summary.unread === 0) return;
    if (!silent) setMarkingRead(true);
    try {
      await markVpsJobsRead();
      refreshJobs();
    } finally {
      if (!silent) setMarkingRead(false);
    }
  };

  const handleToggleOpen = () => {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen && summary.unread > 0) {
      void handleMarkAllRead(true);
    }
  };

  const handleCancelJob = async (jobId: string) => {
    setBusyJobId(jobId);
    try {
      await cancelVpsJob(jobId);
      showToast('Permintaan pembatalan proses dikirim');
      refreshJobs();
    } catch {
      showToast('Gagal membatalkan proses di VPS', 'error');
    } finally {
      setBusyJobId(null);
    }
  };

  const handleDismissJob = async (jobId: string) => {
    setBusyJobId(jobId);
    try {
      await deleteVpsJobNotification(jobId);
      refreshJobs();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus notifikasi', 'error');
    } finally {
      setBusyJobId(null);
    }
  };

  const handleClearFinished = async () => {
    if (clearingAll || finishedCount === 0) return;
    setClearingAll(true);
    try {
      const res = await clearVpsJobNotifications();
      showToast(
        res.cleared > 0
          ? `${res.cleared} notifikasi selesai dibersihkan`
          : 'Tidak ada notifikasi selesai untuk dibersihkan',
        'success'
      );
      refreshJobs();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membersihkan notifikasi', 'error');
    } finally {
      setClearingAll(false);
    }
  };

  const handleCopyUrl = async (job: VpsJobRecord) => {
    const isCropJob =
      job.kind === 'cropdetect_check' && Boolean(job.result?.cropdetect?.outputText);
    const textToCopy = isCropJob ? job.result?.cropdetect?.outputText : job.result?.streamUrl;
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopiedJobId(job.id);
      showToast(
        isCropJob
          ? 'Output cropdetect disalin ke clipboard'
          : 'URL stream hasil proses disalin ke clipboard',
        'success'
      );
      window.setTimeout(() => {
        setCopiedJobId((curr) => (curr === job.id ? null : curr));
      }, 2000);
    } catch {
      showToast(
        isCropJob ? 'Gagal menyalin output cropdetect' : 'Gagal menyalin URL ke clipboard',
        'error'
      );
    }
  };

  const badgeCount = summary.unread > 0 ? summary.unread : 0;

  return (
    <>
      <div ref={containerRef} className="relative">
        {variant === 'mobile' ? (
          <button
            type="button"
            onClick={handleToggleOpen}
            aria-label="Notifikasi proses encoding & subtitle"
            aria-expanded={open}
            aria-haspopup="dialog"
            className={cn(
              'relative grid size-10 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-zinc-300 transition-colors hover:bg-muted-foreground/10 hover:text-white focus:outline-none active:scale-95',
              open && 'bg-white/10 text-white'
            )}
          >
            {summary.active > 0 ? (
              <span className="pointer-events-none absolute inset-1.5 animate-ping rounded-full bg-indigo-500/25" />
            ) : null}
            <Bell className="relative h-5 w-5" strokeWidth={1.75} />

            {badgeCount > 0 ? (
              <span className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 font-mono text-[9px] font-bold text-white ring-2 ring-background">
                {badgeCount > 9 ? '9+' : badgeCount}
              </span>
            ) : summary.active > 0 ? (
              <span
                aria-label="Proses sedang berjalan"
                className="absolute top-1.5 right-1.5 size-2.5 rounded-full bg-indigo-400 ring-2 ring-background"
              />
            ) : null}
          </button>
        ) : (
          <button
            type="button"
            onClick={handleToggleOpen}
            aria-label="Notifikasi proses encoding & subtitle"
            aria-expanded={open}
            aria-haspopup="dialog"
            className={cn(
              'relative inline-flex h-10 cursor-pointer items-center justify-center gap-2 overflow-hidden rounded-full border bg-black/55 text-zinc-200 shadow-2xl shadow-black/50 backdrop-blur-xl transition-all hover:border-white/25 hover:text-white focus:outline-none active:scale-95',
              summary.active > 0 ? 'border-indigo-400/45 px-3.5' : 'w-10 border-line',
              open && 'border-primary/60 bg-black/75 text-white'
            )}
          >
            {summary.active > 0 ? (
              <>
                <span className="relative flex size-4 items-center justify-center">
                  <span className="absolute inset-0 animate-ping rounded-full bg-indigo-400/40" />
                  <Loader2 className="relative size-3.5 animate-spin text-indigo-300" />
                </span>
                <span className="font-mono text-xs font-semibold text-white">
                  {primaryActiveJob?.status === 'running'
                    ? `${primaryActiveJob.progress}%`
                    : 'Antri'}
                  {queuedCount > 0 ? (
                    <span className="ml-1 text-[10px] font-medium text-amber-300">
                      +{queuedCount}
                    </span>
                  ) : null}
                </span>
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-white/10"
                >
                  <span
                    className="block h-full bg-linear-to-r from-indigo-400 to-emerald-400 transition-all duration-300"
                    style={{ width: `${Math.max(8, primaryActiveJob?.progress ?? 15)}%` }}
                  />
                </span>
              </>
            ) : (
              <>
                <Bell className="size-[18px]" strokeWidth={1.75} />
                {badgeCount > 0 ? (
                  <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 font-mono text-[9px] font-bold text-white ring-2 ring-background">
                    {badgeCount > 9 ? '9+' : badgeCount}
                  </span>
                ) : null}
              </>
            )}
          </button>
        )}

        {/* Anchored Notification Panel */}
        {open ? (
          <div
            role="dialog"
            aria-label="Pusat Notifikasi Proses VPS"
            className={cn(
              'z-50 flex max-h-[min(34rem,calc(100dvh-5rem))] flex-col overflow-hidden rounded-2xl border border-white/15 bg-card/95 text-zinc-100 shadow-2xl shadow-black/75 backdrop-blur-2xl',
              variant === 'mobile'
                ? 'fixed top-15 right-2 left-2 sm:right-4 sm:left-auto sm:w-[23.5rem]'
                : 'absolute top-full right-0 mt-2.5 w-[24.5rem]'
            )}
          >
            {/* Panel Header */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-3.5 py-3">
              <div className="flex items-center gap-2">
                <Bell className="size-4 text-indigo-300" />
                <h2 className="text-xs font-semibold text-white sm:text-sm">Notifikasi Proses</h2>
                {summary.unread > 0 ? (
                  <Badge variant="emerald" className="px-1.5 py-0 text-[9px]">
                    {summary.unread} baru
                  </Badge>
                ) : null}
              </div>

              <div className="flex items-center gap-1">
                {summary.unread > 0 ? (
                  <button
                    type="button"
                    disabled={markingRead}
                    onClick={() => void handleMarkAllRead()}
                    title="Tandai semua sudah dibaca"
                    className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-indigo-300 transition-colors hover:bg-white/6 hover:text-indigo-200 disabled:opacity-50"
                  >
                    <CheckCheck className="size-3.5" />
                    <span className="hidden sm:inline">Dibaca</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={refreshJobs}
                  aria-label="Muat ulang notifikasi"
                  className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/8 hover:text-white"
                >
                  <RefreshCw className={cn('size-3.5', jobsQuery.isFetching && 'animate-spin')} />
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Tutup panel notifikasi"
                  className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/8 hover:text-white"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            </div>

            {/* Process Running / Idle Status Indicator */}
            <div className="shrink-0 border-b border-line bg-elevated/40 px-3.5 py-2.5">
              {data && !data.configured ? (
                <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                  <span className="inline-flex items-center gap-2">
                    <ServerOff className="size-3.5 text-zinc-500" />
                    <span>Backend VPS belum dikonfigurasi.</span>
                  </span>
                  <Link
                    to="/admin"
                    onClick={() => setOpen(false)}
                    className="shrink-0 font-medium text-indigo-300 hover:text-indigo-200"
                  >
                    Atur
                  </Link>
                </div>
              ) : data && !data.reachable ? (
                <div className="flex items-center gap-2 text-[11px] text-amber-200">
                  <AlertTriangle className="size-3.5 shrink-0 text-amber-400" />
                  <span className="truncate">
                    {data.error || 'Backend VPS sedang tidak dapat dijangkau.'}
                  </span>
                </div>
              ) : summary.active > 0 ? (
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2 text-xs font-medium text-indigo-100">
                    <span className="relative flex size-2.5 shrink-0">
                      <span className="absolute inline-flex size-full animate-ping rounded-full bg-indigo-400 opacity-75" />
                      <span className="relative inline-flex size-2.5 rounded-full bg-indigo-400" />
                    </span>
                    <span className="truncate">{activeStatusSummaryText}</span>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-emerald-300">
                    {primaryEtaText ? `ETA ${primaryEtaText}` : 'Live'}
                  </span>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-zinc-400">
                    <span className="size-2 shrink-0 rounded-full bg-zinc-500" />
                    <span>Tidak ada proses yang sedang berjalan</span>
                  </div>
                  <span className="font-mono text-[10px] text-zinc-500">Idle</span>
                </div>
              )}

              {/* Compact Filter Pills */}
              <div className="mt-2 flex items-center gap-1">
                {(
                  [
                    { key: 'all', label: `Semua (${summary.total})` },
                    { key: 'active', label: `Aktif (${summary.active})` },
                    { key: 'done', label: `Selesai (${finishedCount})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setFilterTab(tab.key)}
                    className={cn(
                      'cursor-pointer rounded-lg px-2 py-1 text-[10px] font-medium transition-colors',
                      filterTab === tab.key
                        ? 'bg-primary-strong text-white'
                        : 'bg-card/80 text-zinc-400 hover:text-zinc-200'
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Scrollable Notifications List */}
            <div className="flex-1 space-y-2 overflow-y-auto p-3">
              {jobsQuery.isLoading && jobs.length === 0 ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-zinc-400">
                  <Loader2 className="size-4 animate-spin text-indigo-400" />
                  <span>Memuat status proses VPS...</span>
                </div>
              ) : filteredJobs.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-1.5 py-8 text-center">
                  <Bell className="size-6 text-zinc-600" />
                  <p className="text-xs font-medium text-zinc-300">
                    {filterTab === 'active'
                      ? 'Tidak ada task yang sedang berjalan'
                      : filterTab === 'done'
                        ? 'Belum ada notifikasi task selesai'
                        : 'Belum ada aktivitas proses VPS'}
                  </p>
                  <p className="max-w-[17rem] text-[11px] text-zinc-500">
                    Proses encode video, gabung subtitle, atau download aria2c akan tampil otomatis
                    di sini meski halaman di-refresh.
                  </p>
                </div>
              ) : (
                filteredJobs
                  .slice(0, 8)
                  .map((job) => (
                    <JobNotificationCard
                      key={job.id}
                      job={job}
                      busyJobId={busyJobId}
                      copiedJobId={copiedJobId}
                      onCancel={(id) => void handleCancelJob(id)}
                      onCopyUrl={(item) => void handleCopyUrl(item)}
                      onDismiss={(id) => void handleDismissJob(id)}
                      compact
                    />
                  ))
              )}
            </div>

            {/* Footer: View All + Clear Completed */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-t border-line bg-card px-3 py-2.5">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setAllModalOpen(true);
                }}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-indigo-300 transition-colors hover:bg-white/6 hover:text-indigo-200"
              >
                <ListFilter className="size-3.5" />
                <span>Lihat Semua ({summary.total})</span>
              </button>

              <button
                type="button"
                disabled={clearingAll || finishedCount === 0}
                onClick={() => void handleClearFinished()}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-zinc-400 transition-colors hover:bg-rose-500/10 hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {clearingAll ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <Trash2 className="size-3" />
                )}
                <span>Bersihkan</span>
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {/* Full Notification Center Modal ("Lihat Semua Pemberitahuan") */}
      <Dialog open={allModalOpen} onOpenChange={setAllModalOpen}>
        <DialogContent className="flex max-h-[88dvh] max-w-xl flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="mb-0 shrink-0 border-b border-line px-5 py-4 pr-12">
            <DialogTitle className="flex items-center gap-2 text-base font-semibold">
              <Bell className="size-4 text-indigo-400" />
              Semua Pemberitahuan &amp; Riwayat Proses
            </DialogTitle>
            <DialogDescription className="text-xs">
              Seluruh proses encoding, penggabungan subtitle, dan download VPS berjalan di
              background server dan tersinkronisasi lintas browser.
            </DialogDescription>
          </DialogHeader>

          {/* Status Bar + Filter Controls */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-elevated/40 px-5 py-2.5">
            <div className="flex items-center gap-1.5">
              {(
                [
                  { key: 'all', label: `Semua (${summary.total})` },
                  { key: 'active', label: `Aktif (${summary.active})` },
                  { key: 'done', label: `Selesai (${finishedCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFilterTab(tab.key)}
                  className={cn(
                    'cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                    filterTab === tab.key
                      ? 'bg-primary-strong text-white'
                      : 'bg-card text-zinc-400 hover:text-white'
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              {summary.unread > 0 ? (
                <Button
                  type="button"
                  variant="glass"
                  size="sm"
                  disabled={markingRead}
                  onClick={() => void handleMarkAllRead()}
                  className="h-7 px-2.5 text-[11px]"
                >
                  <CheckCheck className="size-3" />
                  Tandai Dibaca
                </Button>
              ) : null}
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={clearingAll || finishedCount === 0}
                onClick={() => void handleClearFinished()}
                className="h-7 px-2.5 text-[11px]"
              >
                {clearingAll ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <Trash2 className="size-3" />
                )}
                Bersihkan Selesai
              </Button>
            </div>
          </div>

          <div className="flex-1 space-y-2.5 overflow-y-auto px-5 py-4">
            {filteredJobs.length === 0 ? (
              <div className="py-12 text-center">
                <Bell className="mx-auto mb-2 size-7 text-zinc-600" />
                <p className="text-sm font-medium text-zinc-300">
                  Tidak ada pemberitahuan pada kategori ini.
                </p>
              </div>
            ) : (
              filteredJobs.map((job) => (
                <JobNotificationCard
                  key={job.id}
                  job={job}
                  busyJobId={busyJobId}
                  copiedJobId={copiedJobId}
                  onCancel={(id) => void handleCancelJob(id)}
                  onCopyUrl={(item) => void handleCopyUrl(item)}
                  onDismiss={(id) => void handleDismissJob(id)}
                />
              ))
            )}
          </div>

          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-line bg-card px-5 py-3">
            <span className="text-[11px] text-zinc-400">
              {summary.active > 0
                ? `${activeStatusSummaryText} di VPS`
                : 'Tidak ada proses aktif saat ini'}
            </span>
            <Button type="button" variant="ghost" size="sm" onClick={() => setAllModalOpen(false)}>
              Tutup
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
