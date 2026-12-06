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

export function applyCompletedJobToPendingDraft(
  jobId: string,
  streamUrl: string,
  destination: OutputUploadDestination = 'vps'
): PendingNewPostDraft | null {
  const existing = readPendingPostDraft();
  if (!existing || existing.jobId !== jobId) return null;

  const nextForm = { ...existing.form };
  const target = existing.target;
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
