import type { SavePostInput } from '@/lib/api';
import type {
  EpisodeRecord,
  MediaType,
  OutputUploadDestination,
  PostStatus,
  ReleaseType,
  SeriesStatus,
} from '@/types/media';

const STORAGE_KEY = 'cv_pending_post_draft_v1';

export type PendingDraftTarget =
  | { kind: 'main'; label: string }
  | { kind: 'backup'; index: number; label: string }
  | { kind: 'episode'; seasonNumber: number; episodeNumber: number; label: string }
  | {
      kind: 'episode-backup';
      seasonNumber: number;
      episodeNumber: number;
      index: number;
      label: string;
    };

export interface PendingNewPostDraft {
  jobId: string;
  savedAt: string;
  target: PendingDraftTarget;
  appliedStreamUrl: string | null;
  appliedDestination: OutputUploadDestination | null;
  form: {
    isContentLocked: boolean;
    tmdbId: string;
    mediaType: MediaType;
    title: string;
    slug?: string;
    releaseYear: string;
    originalLanguage: string;
    voteAverage: string;
    videoUrl: string;
    backupServers: string[];
    thumbnailUrl: string;
    backdropUrl: string;
    releaseType: ReleaseType;
    markdownContent: string;
    isFeatured: boolean;
    isTrending: boolean;
    status: PostStatus;
    publishedAtLocal: string;
    seriesStatus: SeriesStatus;
    episodes: EpisodeRecord[];
  };
}

type DraftListener = (draft: PendingNewPostDraft | null) => void;
const listeners = new Set<DraftListener>();

function emit(draft: PendingNewPostDraft | null) {
  for (const fn of listeners) {
    try {
      fn(draft);
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function readPendingPostDraft(): PendingNewPostDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingNewPostDraft;
    if (!parsed || typeof parsed.jobId !== 'string' || !parsed.form) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function savePendingPostDraft(draft: PendingNewPostDraft): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // Ignore storage quota issues
  }
  emit(draft);
}

export function clearPendingPostDraft(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
  emit(null);
}

function applyStreamUrlToDraftForm(
  form: PendingNewPostDraft['form'],
  target: PendingDraftTarget,
  streamUrl: string
): PendingNewPostDraft['form'] {
  const nextForm = { ...form };
  if (target.kind === 'main') {
    nextForm.videoUrl = streamUrl;
  } else if (target.kind === 'backup') {
    const servers = [...nextForm.backupServers];
    while (servers.length <= target.index) servers.push('');
    servers[target.index] = streamUrl;
    nextForm.backupServers = servers;
  } else if (target.kind === 'episode') {
    let matched = false;
    nextForm.episodes = nextForm.episodes.map((ep) => {
      if (ep.season_number === target.seasonNumber && ep.episode_number === target.episodeNumber) {
        matched = true;
        return { ...ep, video_url: streamUrl };
      }
      return ep;
    });
    if (!matched) {
      nextForm.episodes = [
        ...nextForm.episodes,
        {
          season_number: target.seasonNumber,
          episode_number: target.episodeNumber,
          title: `Episode ${target.episodeNumber}`,
          video_url: streamUrl,
        },
      ];
    }
  } else if (target.kind === 'episode-backup') {
    nextForm.episodes = nextForm.episodes.map((ep) => {
      if (ep.season_number !== target.seasonNumber || ep.episode_number !== target.episodeNumber) {
        return ep;
      }
      let servers: string[] = [];
      if (Array.isArray(ep.video_servers)) {
        servers = [...ep.video_servers];
      } else if (typeof ep.video_servers === 'string') {
        try {
          const parsed = JSON.parse(ep.video_servers);
          if (Array.isArray(parsed)) servers = parsed.map(String);
        } catch {
          servers = [];
        }
      }
      while (servers.length <= target.index) servers.push('');
      servers[target.index] = streamUrl;
      return { ...ep, video_servers: servers };
    });
  }
  return nextForm;
}

export function buildAutoPublishPayloadFromDraft(
  draft: PendingNewPostDraft,
  streamUrl: string
): SavePostInput | null {
  const cleanStreamUrl = streamUrl.trim();
  if (!cleanStreamUrl) return null;

  const parsedTmdbId = Number.parseInt(draft.form.tmdbId, 10);
  if (!Number.isInteger(parsedTmdbId) || parsedTmdbId <= 0) return null;

  const thumbnailUrl = draft.form.thumbnailUrl.trim();
  if (!thumbnailUrl) return null;

  const nextForm = applyStreamUrlToDraftForm(draft.form, draft.target, cleanStreamUrl);
  const cleanedEpisodes =
    nextForm.mediaType === 'tv'
      ? nextForm.episodes
          .map((ep) => ({
            ...ep,
            video_url: ep.video_url.trim(),
          }))
          .filter((ep) => ep.video_url.length > 0)
      : undefined;

  const effectiveVideoUrl =
    nextForm.videoUrl.trim() || cleanedEpisodes?.[0]?.video_url?.trim() || cleanStreamUrl;
  const cleanedBackupServers = nextForm.backupServers
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .slice(0, 4);

  const nowMs = Date.now();
  const parsedLocalMs = nextForm.publishedAtLocal
    ? Date.parse(nextForm.publishedAtLocal)
    : Number.NaN;
  const publishedAt =
    Number.isFinite(parsedLocalMs) && parsedLocalMs > nowMs
      ? new Date(parsedLocalMs).toISOString()
      : new Date(nowMs).toISOString();

  return {
    tmdb_id: parsedTmdbId,
    media_type: nextForm.mediaType,
    title: nextForm.title.trim() || `TMDB #${parsedTmdbId}`,
    slug: nextForm.slug?.trim() || undefined,
    video_url: effectiveVideoUrl,
    video_servers: cleanedBackupServers,
    thumbnail_url: thumbnailUrl,
    backdrop_url: nextForm.backdropUrl.trim() || null,
    release_type: nextForm.releaseType,
    quality_label: nextForm.releaseType,
    series_status: nextForm.mediaType === 'tv' ? nextForm.seriesStatus : null,
    release_year: nextForm.releaseYear.trim() || null,
    original_language: nextForm.originalLanguage.trim() || null,
    vote_average: nextForm.voteAverage ? Number(nextForm.voteAverage) : null,
    markdown_content: nextForm.markdownContent.trim() || null,
    is_featured: nextForm.isFeatured,
    is_trending: nextForm.isTrending,
    status: 'published',
    published_at: publishedAt,
    episodes: cleanedEpisodes,
  };
}

export function applyCompletedJobToPendingDraft(
  jobId: string,
  streamUrl: string,
  destination: OutputUploadDestination = 'vps'
): PendingNewPostDraft | null {
  const existing = readPendingPostDraft();
  if (!existing || existing.jobId !== jobId) return null;

  const nextForm = applyStreamUrlToDraftForm(existing.form, existing.target, streamUrl);

export function buildAutoPublishPayloadFromDraft(
  draft: PendingNewPostDraft,
  streamUrl: string
): SavePostInput | null {
  const cleanStreamUrl = streamUrl.trim();
  if (!cleanStreamUrl) return null;

  const parsedTmdbId = Number.parseInt(draft.form.tmdbId, 10);
  if (!Number.isInteger(parsedTmdbId) || parsedTmdbId <= 0) return null;

  const thumbnailUrl = draft.form.thumbnailUrl.trim();
  if (!thumbnailUrl) return null;

  const nextForm = applyStreamUrlToDraftForm(draft.form, draft.target, cleanStreamUrl);
  const cleanedEpisodes =
    nextForm.mediaType === 'tv'
      ? nextForm.episodes
          .map((ep) => ({
            ...ep,
            video_url: ep.video_url.trim(),
          }))
          .filter((ep) => ep.video_url.length > 0)
      : undefined;

  const effectiveVideoUrl =
    nextForm.videoUrl.trim() || cleanedEpisodes?.[0]?.video_url?.trim() || cleanStreamUrl;
  const cleanedBackupServers = nextForm.backupServers
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .slice(0, 4);

  const nowMs = Date.now();
  const parsedLocalMs = nextForm.publishedAtLocal ? Date.parse(nextForm.publishedAtLocal) : Number.NaN;
  const publishedAt =
    Number.isFinite(parsedLocalMs) && parsedLocalMs > nowMs
      ? new Date(parsedLocalMs).toISOString()
      : new Date(nowMs).toISOString();

  return {
    tmdb_id: parsedTmdbId,
    media_type: nextForm.mediaType,
    title: nextForm.title.trim() || `TMDB #${parsedTmdbId}`,
    slug: nextForm.slug?.trim() || undefined,
    video_url: effectiveVideoUrl,
    video_servers: cleanedBackupServers,
    thumbnail_url: thumbnailUrl,
    backdrop_url: nextForm.backdropUrl.trim() || null,
    release_type: nextForm.releaseType,
    quality_label: nextForm.releaseType,
    series_status: nextForm.mediaType === 'tv' ? nextForm.seriesStatus : null,
    release_year: nextForm.releaseYear.trim() || null,
    original_language: nextForm.originalLanguage.trim() || null,
    vote_average: nextForm.voteAverage ? Number(nextForm.voteAverage) : null,
    markdown_content: nextForm.markdownContent.trim() || null,
    is_featured: nextForm.isFeatured,
    is_trending: nextForm.isTrending,
    status: 'published',
    published_at: publishedAt,
    episodes: cleanedEpisodes,
  };
}

export function applyCompletedJobToPendingDraft(
  jobId: string,
  streamUrl: string,
  destination: OutputUploadDestination = 'vps'
): PendingNewPostDraft | null {
  const existing = readPendingPostDraft();
  if (!existing || existing.jobId !== jobId) return null;

  const nextForm = applyStreamUrlToDraftForm(existing.form, existing.target, streamUrl);

  const updated: PendingNewPostDraft = {
    ...existing,
    appliedStreamUrl: streamUrl,
    appliedDestination: destination,
    form: nextForm,
  };
  savePendingPostDraft(updated);
  return updated;
}

export function subscribePendingPostDraft(listener: DraftListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
