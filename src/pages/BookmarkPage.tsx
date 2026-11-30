import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bookmark, Calendar, Film, Play, Star, Trash2, Tv } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { PosterImage } from '@/components/PosterImage';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { fetchAuthSession, fetchBookmarks, removeBookmark } from '@/lib/api';
import { cn, formatDisplayUsername, formatRelativeDate } from '@/lib/utils';
import type { BookmarkItem, MediaType } from '@/types/media';

function buildBookmarkWatchUrl(item: BookmarkItem): string {
  const base = `/watch/${item.media_type}/${item.tmdb_id}`;
  return item.post_slug ? `${base}?post=${encodeURIComponent(item.post_slug)}` : base;
}

export function BookmarkPage() {
  const queryClient = useQueryClient();
  const [mediaFilter, setMediaFilter] = useState<'all' | MediaType>('all');
  const [removingKey, setRemovingKey] = useState<string | null>(null);

  const authQuery = useQuery({
    queryKey: ['auth'],
    queryFn: fetchAuthSession,
    staleTime: 60_000,
    retry: false,
  });

  const sessionUser = authQuery.data?.authenticated ? authQuery.data.user : null;
  const isAuthenticated = Boolean(sessionUser);

  const bookmarksQuery = useQuery({
    queryKey: ['bookmarks', isAuthenticated],
    queryFn: () => fetchBookmarks(isAuthenticated),
    staleTime: 30_000,
  });

  const items = useMemo(() => {
    const list = bookmarksQuery.data ?? [];
    if (mediaFilter === 'all') return list;
    return list.filter((item) => item.media_type === mediaFilter);
  }, [bookmarksQuery.data, mediaFilter]);

  const handleRemove = async (item: BookmarkItem) => {
    const key = `${item.media_type}:${item.tmdb_id}`;
    setRemovingKey(key);
    try {
      await removeBookmark(isAuthenticated, item.media_type, item.tmdb_id);
      await queryClient.invalidateQueries({ queryKey: ['bookmarks', isAuthenticated] });
    } finally {
      setRemovingKey(null);
    }
  };

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-20 pb-16 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">
              <Bookmark className="size-6 text-indigo-400" />
              Bookmark
            </h1>
            <Badge variant="accent">{bookmarksQuery.data?.length ?? 0} Tersimpan</Badge>
          </div>
          <p className="mt-1 text-xs text-zinc-400 sm:text-sm">
            {sessionUser
              ? `Daftar film dan serial tersimpan untuk ${formatDisplayUsername(sessionUser.username)}.`
              : 'Tersimpan di browser ini. Masuk untuk menyinkronkan bookmark antar perangkat.'}
          </p>
        </div>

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
      </div>

      {bookmarksQuery.isLoading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="aspect-[2/3] animate-pulse rounded-xl bg-white/6" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-[#12131a] p-10 text-center sm:p-12">
          <Bookmark className="mx-auto mb-3 size-9 text-zinc-500" />
          <p className="text-base font-semibold text-white">Belum ada bookmark</p>
          <p className="mx-auto mt-1 max-w-md text-xs text-zinc-400 sm:text-sm">
            Tekan tombol Bookmark di halaman video film atau serial favorit Anda untuk menyimpannya
            di sini.
          </p>
          <div className="mt-5 flex justify-center gap-2">
            <Button asChild size="sm">
              <Link to="/movies">Jelajahi Film</Link>
            </Button>
            <Button asChild variant="glass" size="sm">
              <Link to="/tv">Serial TV</Link>
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {items.map((item) => {
            const watchUrl = buildBookmarkWatchUrl(item);
            const itemKey = `${item.media_type}:${item.tmdb_id}`;
            const isRemoving = removingKey === itemKey;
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
                        <Tv className="size-2.5" /> TV
                      </>
                    ) : (
                      <>
                        <Film className="size-2.5" /> Movie
                      </>
                    )}
                  </span>

                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-linear-to-t from-[#12131a] to-transparent" />

                  <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/55 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white">
                      <Play className="size-3.5 fill-current" />
                      Tonton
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

                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-zinc-400">
                      {item.release_year ? (
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="size-2.5" />
                          {item.release_year}
                        </span>
                      ) : null}
                      {item.created_at ? <span>• {formatRelativeDate(item.created_at)}</span> : null}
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
                      onClick={() => void handleRemove(item)}
                      aria-label={`Hapus ${item.title} dari bookmark`}
                      title="Hapus bookmark"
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
