import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar, Clock, Film, History, Play, Star, Trash2, Tv } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { PosterImage } from '@/components/PosterImage';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  clearWatchHistory,
  fetchAuthSession,
  fetchWatchHistory,
  removeWatchHistory,
} from '@/lib/api';
import {
  cn,
  formatDisplayUsername,
  formatRelativeDate,
  formatWatchMinuteLabel,
  formatWatchTimestamp,
} from '@/lib/utils';
import type { MediaType, WatchHistoryItem } from '@/types/media';

function buildHistoryWatchUrl(item: WatchHistoryItem): string {
  const params = new URLSearchParams();
  if (item.post_slug) {
    params.set('post', item.post_slug);
  }
  if (item.media_type === 'tv') {
    if (item.season_number !== null && item.season_number !== undefined) {
      params.set('season', String(item.season_number));
    }
    if (item.episode_number !== null && item.episode_number !== undefined) {
      params.set('ep', String(item.episode_number));
    }
  }
  if (item.position_seconds > 0) {
    params.set('t', String(item.position_seconds));
  }
  const qs = params.toString();
  return `/watch/${item.media_type}/${item.tmdb_id}${qs ? `?${qs}` : ''}`;
}

export function HistoryPage() {
  const queryClient = useQueryClient();
  const [mediaFilter, setMediaFilter] = useState<'all' | MediaType>('all');
  const [removingKey, setRemovingKey] = useState<string | null>(null);
  const [clearingAll, setClearingAll] = useState(false);

  const authQuery = useQuery({
    queryKey: ['auth'],
    queryFn: fetchAuthSession,
    staleTime: 60_000,
    retry: false,
  });

  const sessionUser = authQuery.data?.authenticated ? authQuery.data.user : null;
  const isAuthenticated = Boolean(sessionUser);

  const historyQuery = useQuery({
    queryKey: ['watch-history', isAuthenticated],
    queryFn: () => fetchWatchHistory(isAuthenticated),
    staleTime: 15_000,
  });

  const allItems = historyQuery.data ?? [];
  const items = useMemo(() => {
    const list = historyQuery.data ?? [];
    if (mediaFilter === 'all') return list;
    return list.filter((item) => item.media_type === mediaFilter);
  }, [historyQuery.data, mediaFilter]);

  const handleRemoveItem = async (item: WatchHistoryItem) => {
    const key = `${item.media_type}:${item.tmdb_id}`;
    setRemovingKey(key);
    try {
      await removeWatchHistory(isAuthenticated, item.media_type, item.tmdb_id);
      await queryClient.invalidateQueries({ queryKey: ['watch-history', isAuthenticated] });
    } finally {
      setRemovingKey(null);
    }
  };

  const handleClearAll = async () => {
    if (allItems.length === 0 || clearingAll) return;
    if (!window.confirm('Hapus seluruh riwayat tontonan Anda?')) return;
    setClearingAll(true);
    try {
      await clearWatchHistory(isAuthenticated);
      await queryClient.invalidateQueries({ queryKey: ['watch-history', isAuthenticated] });
    } finally {
      setClearingAll(false);
    }
  };

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-20 pb-16 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">
              <History className="size-6 text-indigo-400" />
              Riwayat Tonton
            </h1>
            <Badge variant="accent">{allItems.length} Judul</Badge>
          </div>
          <p className="mt-1 text-xs text-zinc-400 sm:text-sm">
            {sessionUser
              ? `Catatan menit terakhir ditonton untuk ${formatDisplayUsername(sessionUser.username)}.`
              : 'Tersimpan di browser ini. Masuk untuk menyinkronkan riwayat tonton antar perangkat.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex w-fit items-center gap-1 rounded-full p-1 glass-pill">
            {(
              [
                { value: 'all', label: 'Semua' },
                { value: 'movie', label: 'Film' },
                { value: 'tv', label: 'Serial TV' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.value}
                type="button"
                onClick={() => setMediaFilter(tab.value)}
                className={cn(
                  'cursor-pointer rounded-full px-3.5 py-1 text-xs font-medium transition-colors',
                  mediaFilter === tab.value
                    ? 'bg-white/16 text-white'
                    : 'text-zinc-400 hover:text-white'
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {allItems.length > 0 ? (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={clearingAll}
              onClick={() => void handleClearAll()}
            >
              <Trash2 className="size-3.5" />
              Hapus Semua
            </Button>
          ) : null}
        </div>
      </div>

      {historyQuery.isLoading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="aspect-[2/3] animate-pulse rounded-xl bg-white/6" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-[#12131a] p-10 text-center sm:p-12">
          <History className="mx-auto mb-3 size-9 text-zinc-500" />
          <p className="text-base font-semibold text-white">Belum ada riwayat tonton</p>
          <p className="mx-auto mt-1 max-w-md text-xs text-zinc-400 sm:text-sm">
            Saat Anda memutar film atau serial, progres menit terakhir akan otomatis tercatat di
            sini agar mudah dilanjutkan kembali.
          </p>
          <div className="mt-5 flex justify-center gap-2">
            <Button asChild size="sm">
              <Link to="/">Mulai Menonton</Link>
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {items.map((item) => {
            const watchUrl = buildHistoryWatchUrl(item);
            const itemKey = `${item.media_type}:${item.tmdb_id}`;
            const isRemoving = removingKey === itemKey;
            const progressPercent =
              item.duration_seconds && item.duration_seconds > 0
                ? Math.min(
                    100,
                    Math.max(2, Math.round((item.position_seconds / item.duration_seconds) * 100))
                  )
                : null;

            return (
              <article
                key={itemKey}
                className="group relative flex flex-col overflow-hidden rounded-xl border border-white/10 bg-[#12131a] transition-colors duration-200 hover:border-white/25"
              >
                <Link
                  to={watchUrl}
                  className="relative aspect-[2/3] w-full overflow-hidden bg-[#0c0d12]"
                >
                  <PosterImage src={item.poster_url} alt={item.title} hideFallbackTitle />

                  {typeof item.vote_average === 'number' && item.vote_average > 0 ? (
                    <span className="pointer-events-none absolute top-2 left-2 z-10 inline-flex items-center gap-1 rounded-md border border-white/10 bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-100">
                      <Star className="size-2.5 fill-amber-400 text-amber-400" />
                      {item.vote_average.toFixed(1)}
                    </span>
                  ) : null}

                  <span className="pointer-events-none absolute top-2 right-2 z-10 inline-flex items-center gap-1 rounded-md border border-white/12 bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-zinc-100 uppercase">
                    {item.media_type === 'tv' ? (
                      <>
                        <Tv className="size-2.5" />
                        {item.season_number && item.episode_number
                          ? `S${item.season_number}E${item.episode_number}`
                          : 'TV'}
                      </>
                    ) : (
                      <>
                        <Film className="size-2.5" /> Movie
                      </>
                    )}
                  </span>

                  {/* Watch position badge + optional progress bar */}
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-linear-to-t from-[#12131a] via-[#12131a]/80 to-transparent px-2 pt-8 pb-2">
                    <div className="inline-flex items-center gap-1 rounded-md border border-indigo-400/35 bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-200">
                      <Clock className="size-2.5" />
                      <span>
                        {formatWatchTimestamp(item.position_seconds)}
                        {item.duration_seconds && item.duration_seconds > 0
                          ? ` / ${formatWatchTimestamp(item.duration_seconds)}`
                          : ''}
                      </span>
                    </div>

                    {progressPercent !== null ? (
                      <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/15">
                        <div
                          className="h-full rounded-full bg-indigo-500"
                          style={{ width: `${progressPercent}%` }}
                        />
                      </div>
                    ) : null}
                  </div>

                  <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/55 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white">
                      <Play className="size-3.5 fill-current" />
                      Lanjutkan
                    </span>
                  </div>
                </Link>

                <div className="flex flex-1 flex-col justify-between gap-2 p-2.5">
                  <div className="space-y-1">
                    <Link
                      to={watchUrl}
                      className="line-clamp-2 min-h-[2.25rem] text-[13px] leading-tight font-semibold text-zinc-100 transition-colors group-hover:text-indigo-300 sm:text-sm"
                      title={item.title}
                    >
                      {item.title}
                    </Link>

                    {item.media_type === 'tv' && item.episode_title ? (
                      <p className="line-clamp-1 text-[11px] text-indigo-300/90">
                        S{item.season_number ?? 1} E{item.episode_number ?? 1} •{' '}
                        {item.episode_title}
                      </p>
                    ) : null}

                    <p className="flex items-center gap-1 text-[11px] font-medium text-zinc-300">
                      <Clock className="size-3 shrink-0 text-indigo-400" />
                      <span className="truncate">{formatWatchMinuteLabel(item.position_seconds)}</span>
                    </p>

                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-zinc-400">
                      {item.release_year ? (
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="size-2.5" />
                          {item.release_year}
                        </span>
                      ) : null}
                      {item.watched_at ? <span>• {formatRelativeDate(item.watched_at)}</span> : null}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-1.5 pt-0.5">
                    <div className="flex min-w-0 items-center gap-1">
                      <span className="truncate rounded border border-white/10 bg-white/6 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300">
                        {item.release_type || 'WEB-DL'}
                      </span>
                      <span className="truncate rounded border border-sky-400/30 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-200">
                        {item.resolution || '1080p'}
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={isRemoving}
                      onClick={() => void handleRemoveItem(item)}
                      aria-label={`Hapus ${item.title} dari riwayat`}
                      title="Hapus dari riwayat"
                      className="shrink-0 cursor-pointer rounded-lg border border-white/10 bg-white/4 p-1.5 text-zinc-400 transition-colors hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-40"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
