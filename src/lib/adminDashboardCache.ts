export interface AdminSystemStatusSnapshotItem {
  id: string;
  name: string;
  state: 'ok' | 'warn' | 'idle';
  detail: string;
}

export interface AdminStatsSnapshot {
  totalAll: number;
  totalMovies: number;
  totalTv: number;
  totalPublished: number;
  totalDraft: number;
  totalFeatured?: number;
  totalTrending?: number;
  totalFeaturedAndTrending?: number;
  totalMissingLanguage?: number;
}

export interface AdminDashboardSnapshot {
  version: 1;
  savedAt: number;
  tmdbConfigured: boolean | null;
  systemStatuses: AdminSystemStatusSnapshotItem[] | null;
  stats: AdminStatsSnapshot | null;
}

export const ADMIN_DASHBOARD_CACHE_KEY = 'cv_admin_dashboard_snapshot_v1';
const SNAPSHOT_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours

function isValidStats(raw: unknown): raw is AdminStatsSnapshot {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  return (
    typeof obj.totalAll === 'number' &&
    Number.isFinite(obj.totalAll) &&
    obj.totalAll >= 0 &&
    typeof obj.totalMovies === 'number' &&
    Number.isFinite(obj.totalMovies) &&
    obj.totalMovies >= 0 &&
    typeof obj.totalTv === 'number' &&
    Number.isFinite(obj.totalTv) &&
    obj.totalTv >= 0 &&
    typeof obj.totalPublished === 'number' &&
    Number.isFinite(obj.totalPublished) &&
    obj.totalPublished >= 0 &&
    typeof obj.totalDraft === 'number' &&
    Number.isFinite(obj.totalDraft) &&
    obj.totalDraft >= 0
  );
}

function isValidSystemStatuses(raw: unknown): raw is AdminSystemStatusSnapshotItem[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 10) return false;
  return raw.every((item) => {
    if (!item || typeof item !== 'object') return false;
    const obj = item as Record<string, unknown>;
    return (
      typeof obj.id === 'string' &&
      obj.id.length > 0 &&
      typeof obj.name === 'string' &&
      obj.name.length > 0 &&
      (obj.state === 'ok' || obj.state === 'warn' || obj.state === 'idle') &&
      typeof obj.detail === 'string'
    );
  });
}

export function readAdminDashboardSnapshot(nowMs = Date.now()): AdminDashboardSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const rawText = window.localStorage.getItem(ADMIN_DASHBOARD_CACHE_KEY);
    if (!rawText) return null;
    const parsed = JSON.parse(rawText) as Record<string, unknown> | null;
    if (!parsed || parsed.version !== 1 || typeof parsed.savedAt !== 'number') {
      return null;
    }
    if (nowMs - parsed.savedAt > SNAPSHOT_MAX_AGE_MS) {
      window.localStorage.removeItem(ADMIN_DASHBOARD_CACHE_KEY);
      return null;
    }
    const tmdbConfigured =
      typeof parsed.tmdbConfigured === 'boolean' ? parsed.tmdbConfigured : null;
    const systemStatuses = isValidSystemStatuses(parsed.systemStatuses)
      ? parsed.systemStatuses
      : null;
    const stats = isValidStats(parsed.stats) ? parsed.stats : null;
    if (tmdbConfigured === null && systemStatuses === null && stats === null) {
      return null;
    }
    return {
      version: 1,
      savedAt: parsed.savedAt,
      tmdbConfigured,
      systemStatuses,
      stats,
    };
  } catch {
    return null;
  }
}

export function mergeAdminDashboardSnapshot(
  patch: Partial<Pick<AdminDashboardSnapshot, 'tmdbConfigured' | 'systemStatuses' | 'stats'>>,
  nowMs = Date.now()
): AdminDashboardSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const prev = readAdminDashboardSnapshot(nowMs);
    const next: AdminDashboardSnapshot = {
      version: 1,
      savedAt: nowMs,
      tmdbConfigured:
        patch.tmdbConfigured !== undefined ? patch.tmdbConfigured : (prev?.tmdbConfigured ?? null),
      systemStatuses:
        patch.systemStatuses !== undefined ? patch.systemStatuses : (prev?.systemStatuses ?? null),
      stats: patch.stats !== undefined ? patch.stats : (prev?.stats ?? null),
    };
    window.localStorage.setItem(ADMIN_DASHBOARD_CACHE_KEY, JSON.stringify(next));
    return next;
  } catch {
    return null;
  }
}

export function clearAdminDashboardSnapshot(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(ADMIN_DASHBOARD_CACHE_KEY);
  } catch {
    // Ignore storage access errors
  }
}
