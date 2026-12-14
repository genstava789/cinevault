import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar, Clock, Film, History, LogIn, Play, Star, Trash2, Tv } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { MovieCardSkeleton } from '@/components/DetailSkeleton';
import { PosterImage } from '@/components/PosterImage';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PaginationBar } from '@/components/ui/pagination';
import {
  clearWatchHistory,
  fetchAuthSession,
  fetchWatchHistory,
  removeWatchHistory,
} from '@/lib/api';
import { SITE_NAME, usePageSeo } from '@/lib/seo';
import { openAuthPrompt, showToast } from '@/lib/uiPrompt';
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

const HISTORY_PER_PAGE = 12;

export function HistoryPage() {
  const queryClient = useQueryClient();
  usePageSeo({
    title: `Riwayat Tonton — ${SITE_NAME}`,
    description: `Lanjutkan tontonan film dan serial TV terakhirmu di ${SITE_NAME}.`,
    canonicalPath: '/history',
    robots: 'noindex, nofollow',
  });
  const [mediaFilter, setMediaFilter] = useState<'all' | MediaType>('all');
  const [page, setPage] = useState(1);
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

  const totalPages = Math.max(1, Math.ceil(items.length / HISTORY_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const pagedItems = useMemo(() => {
    const start = (safePage - 1) * HISTORY_PER_PAGE;
    return items.slice(start, start + HISTORY_PER_PAGE);
  }, [items, safePage]);

  const handleRemoveItem = async (item: WatchHistoryItem) => {
    const key = `${item.media_type}:${item.tmdb_id}`;
    setRemovingKey(key);
    try {
      await removeWatchHistory(isAuthenticated, item.media_type, item.tmdb_id);
      await queryClient.invalidateQueries({ queryKey: ['watch-history', isAuthenticated] });
      showToast('Dihapus dari riwayat tonton');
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
      showToast('Seluruh riwayat tonton dihapus');
    } finally {
      setClearingAll(false);
    }
  };

  return (
    <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 pt-20 pb-16 sm:px-6 md:px-10 md:pt-28 lg:px-14">
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-[-0.03em] text-foreground sm:text-4xl">
              <History className="size-6 text-primary-light" />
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
          {!isAuthenticated && !authQuery.isLoading ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                openAuthPrompt({
                  mode: 'login',
                  reason: 'Masuk untuk menyinkronkan riwayat tontonan Anda antar perangkat.',
                })
              }
            >
              <LogIn className="size-3.5" />
              Masuk Akun
            </Button>
          ) : null}
          <div className="inline-flex w-fit items-center gap-1 rounded-xl border border-line bg-card p-1">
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
                onClick={() => {
                  setMediaFilter(tab.value);
                  setPage(1);
                }}
                className={cn(
                  'cursor-pointer rounded-lg px-3.5 py-1.5 text-xs font-medium transition-all duration-150',
                  mediaFilter === tab.value
                    ? 'bg-primary-strong font-semibold text-white shadow-[0_2px_10px_rgba(38,99,235,0.34)]'
                    : 'text-muted-foreground hover:bg-nav-hover hover:text-foreground'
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
            <MovieCardSkeleton key={idx} />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-line bg-card p-10 text-center sm:p-12">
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
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {pagedItems.map((item) => {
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
                  className="group relative flex flex-col overflow-hidden rounded-xl border border-line bg-card transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/60 hover:bg-[#151822] hover:shadow-[0_14px_32px_-8px_rgba(0,0,0,0.72),0_0_0_1px_rgba(59,131,246,0.22)]"
                >
                  <Link
                    to={watchUrl}
                    className="relative aspect-[2/3] w-full overflow-hidden bg-card"
                  >
                    <PosterImage src={item.poster_url} alt={item.title} hideFallbackTitle />

                    {typeof item.vote_average === 'number' && item.vote_average > 0 ? (
                      <span className="pointer-events-none absolute top-2 left-2 z-10 inline-flex items-center gap-1 rounded-md border border-line bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-100">
                        <Star className="size-2.5 fill-amber-400 text-amber-400" />
                        {item.vote_average.toFixed(1)}
                      </span>
                    ) : null}

                    <span className="pointer-events-none absolute top-2 right-2 z-10 inline-flex items-center gap-1 rounded-md border border-line bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-zinc-100 uppercase">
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
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-linear-to-t from-card via-card/80 to-transparent px-2 pt-8 pb-2">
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
                            className="h-full rounded-full bg-linear-to-r from-signal-indigo via-primary to-signal-cyan"
                            style={{ width: `${progressPercent}%` }}
                          />
                        </div>
                      ) : null}
                    </div>

                    <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#0b0d14]/55 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                      <span className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-400/35 bg-primary-strong px-4 py-2 text-xs font-semibold text-white shadow-[0_6px_18px_rgba(38,99,235,0.48)]">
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
                        <span className="truncate">
                          {formatWatchMinuteLabel(item.position_seconds)}
                        </span>
                      </p>

                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-zinc-400">
                        {item.release_year ? (
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="size-2.5" />
                            {item.release_year}
                          </span>
                        ) : null}
                        {item.watched_at ? (
                          <span>• {formatRelativeDate(item.watched_at)}</span>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-1.5 pt-0.5">
                      <div className="flex min-w-0 items-center gap-1">
                        <span className="truncate rounded-[4px] border border-line bg-elevated px-1.5 py-1 font-mono text-[10px] leading-none font-medium tracking-wide text-zinc-300">
                          {item.release_type || 'WEB-DL'}
                        </span>
                      </div>

                      <button
                        type="button"
                        disabled={isRemoving}
                        onClick={() => void handleRemoveItem(item)}
                        aria-label={`Hapus ${item.title} dari riwayat`}
                        title="Hapus dari riwayat"
                        className="shrink-0 cursor-pointer rounded-lg border border-line bg-white/4 p-1.5 text-zinc-400 transition-colors hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-40"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          <PaginationBar
            page={safePage}
            totalPages={totalPages}
            onPageChange={setPage}
            ariaLabel="Navigasi halaman riwayat tonton"
          />
        </>
      )}
    </main>
  );
}
