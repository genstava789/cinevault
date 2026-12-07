import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ADMIN_DASHBOARD_CACHE_KEY,
  clearAdminDashboardSnapshot,
  mergeAdminDashboardSnapshot,
  readAdminDashboardSnapshot,
} from '../src/lib/adminDashboardCache';

function createMemoryLocalStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe('Admin Dashboard SWR Snapshot Cache', () => {
  const originalWindow = globalThis.window;

  beforeEach(() => {
    const storage = createMemoryLocalStorage();
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: { localStorage: storage },
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: originalWindow,
    });
  });

  it('merges partial SWR updates and preserves previous fields across reloads', () => {
    const t0 = 1_700_000_000_000;
    expect(readAdminDashboardSnapshot(t0)).toBeNull();

    mergeAdminDashboardSnapshot({ tmdbConfigured: true }, t0);
    mergeAdminDashboardSnapshot(
      {
        stats: {
          totalAll: 9,
          totalMovies: 9,
          totalTv: 0,
          totalPublished: 9,
          totalDraft: 0,
        },
      },
      t0 + 1000
    );
    mergeAdminDashboardSnapshot(
      {
        systemStatuses: [
          { id: 'd1', name: 'D1 Serverless', state: 'ok', detail: 'Aktif' },
          { id: 's3', name: 'S3 Bucket', state: 'ok', detail: 'cloud' },
        ],
      },
      t0 + 2000
    );

    const snap = readAdminDashboardSnapshot(t0 + 3000);
    expect(snap).toEqual({
      version: 1,
      savedAt: t0 + 2000,
      tmdbConfigured: true,
      stats: {
        totalAll: 9,
        totalMovies: 9,
        totalTv: 0,
        totalPublished: 9,
        totalDraft: 0,
      },
      systemStatuses: [
        { id: 'd1', name: 'D1 Serverless', state: 'ok', detail: 'Aktif' },
        { id: 's3', name: 'S3 Bucket', state: 'ok', detail: 'cloud' },
      ],
    });
  });

  it('expires stale snapshots after 24 hours, ignores corrupt data, and clears on logout', () => {
    const t0 = 1_700_000_000_000;
    mergeAdminDashboardSnapshot({ tmdbConfigured: true }, t0);

    // Still valid within 24h
    expect(readAdminDashboardSnapshot(t0 + 23 * 60 * 60 * 1000)?.tmdbConfigured).toBe(true);
    // Expired past 24h
    expect(readAdminDashboardSnapshot(t0 + 25 * 60 * 60 * 1000)).toBeNull();

    // Corrupt JSON fails gracefully
    window.localStorage.setItem(ADMIN_DASHBOARD_CACHE_KEY, '{bad-json');
    expect(readAdminDashboardSnapshot(t0)).toBeNull();

    // Clear removes stored snapshot
    mergeAdminDashboardSnapshot({ tmdbConfigured: false }, t0);
    clearAdminDashboardSnapshot();
    expect(readAdminDashboardSnapshot(t0)).toBeNull();
  });
});
