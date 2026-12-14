import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bookmark, Calendar, Film, LogIn, Play, Star, Trash2, Tv } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { MovieCardSkeleton } from '@/components/DetailSkeleton';
import { PosterImage } from '@/components/PosterImage';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PaginationBar } from '@/components/ui/pagination';
import { fetchAuthSession, fetchBookmarks, removeBookmark } from '@/lib/api';
import { SITE_NAME, usePageSeo } from '@/lib/seo';
import { openAuthPrompt, showToast } from '@/lib/uiPrompt';
import { cn, formatDisplayUsername, formatRelativeDate } from '@/lib/utils';
import type { BookmarkItem, MediaType } from '@/types/media';

const BOOKMARKS_PER_PAGE = 12;

function buildBookmarkWatchUrl(item: BookmarkItem): string {
  const base = `/watch/${item.media_type}/${item.tmdb_id}`;
  return item.post_slug ? `${base}?post=${encodeURIComponent(item.post_slug)}` : base;
}

export function BookmarkPage() {
  const queryClient = useQueryClient();
  usePageSeo({
    title: `Bookmark Saya — ${SITE_NAME}`,
    description: `Daftar film dan serial TV tersimpan milikmu di ${SITE_NAME}.`,
    canonicalPath: '/bookmark',
    robots: 'noindex, nofollow',
  });
  const [mediaFilter, setMediaFilter] = useState<'all' | MediaType>('all');
  const [page, setPage] = useState(1);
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
    enabled: isAuthenticated,
    staleTime: 30_000,
  });

  const items = useMemo(() => {
    if (!isAuthenticated) return [];
    const list = bookmarksQuery.data ?? [];
    if (mediaFilter === 'all') return list;
    return list.filter((item) => item.media_type === mediaFilter);
  }, [isAuthenticated, bookmarksQuery.data, mediaFilter]);

  const totalPages = Math.max(1, Math.ceil(items.length / BOOKMARKS_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const pagedItems = useMemo(() => {
    const start = (safePage - 1) * BOOKMARKS_PER_PAGE;
    return items.slice(start, start + BOOKMARKS_PER_PAGE);
  }, [items, safePage]);

  const handleRemove = async (item: BookmarkItem) => {
    const key = `${item.media_type}:${item.tmdb_id}`;
    setRemovingKey(key);
    try {
      await removeBookmark(isAuthenticated, item.media_type, item.tmdb_id);
      await queryClient.invalidateQueries({ queryKey: ['bookmarks', isAuthenticated] });
      showToast('Dihapus dari Bookmark');
    } catch {
      showToast('Gagal menghapus Bookmark.', 'error');
    } finally {
      setRemovingKey(null);
    }
  };

  const isLoading = authQuery.isLoading || (isAuthenticated && bookmarksQuery.isLoading);

  return (
    <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 pt-20 pb-16 sm:px-6 md:px-10 md:pt-28 lg:px-14">
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-[-0.03em] text-foreground sm:text-4xl">
              <Bookmark className="size-6 text-primary-light" />
              Bookmark
            </h1>
            {isAuthenticated ? (
              <Badge variant="accent">{bookmarksQuery.data?.length ?? 0} Tersimpan</Badge>
            ) : null}
          </div>
          <p className="mt-1 text-xs text-zinc-400 sm:text-sm">
            {sessionUser
              ? `Daftar film dan serial tersimpan untuk ${formatDisplayUsername(sessionUser.username)}.`
              : 'Masuk ke akun Anda untuk menyimpan dan mengakses daftar Bookmark di semua perangkat.'}
          </p>
        </div>

        {isAuthenticated ? (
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
        ) : null}
      </div>

      {isLoading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {Array.from({ length: 6 }).map((_, idx) => (
            <MovieCardSkeleton key={idx} />
          ))}
        </div>
      ) : !isAuthenticated ? (
        <div className="rounded-2xl border border-line bg-card p-10 text-center sm:p-12">
          <Bookmark className="mx-auto mb-3 size-9 text-indigo-400" />
          <p className="text-base font-medium tracking-[-0.02em] text-white">
            Masuk untuk menggunakan Bookmark
          </p>
          <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-zinc-400 sm:text-sm">
            Simpan film dan serial favorit Anda ke akun LeviStream agar tersinkronisasi otomatis di
            semua perangkat.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() =>
                openAuthPrompt({
                  mode: 'login',
                  reason:
                    'Masuk atau daftar akun terlebih dahulu untuk melihat dan menyimpan daftar Bookmark Anda.',
                })
              }
            >
              <LogIn className="size-4" />
              Masuk / Daftar Akun
            </Button>
            <Button asChild variant="glass" size="sm">
              <Link to="/movies">Jelajahi Katalog</Link>
            </Button>
          </div>
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-line bg-card p-10 text-center sm:p-12">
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
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {pagedItems.map((item) => {
              const watchUrl = buildBookmarkWatchUrl(item);
              const itemKey = `${item.media_type}:${item.tmdb_id}`;
              const isRemoving = removingKey === itemKey;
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
                          <Tv className="size-2.5" /> TV
                        </>
                      ) : (
                        <>
                          <Film className="size-2.5" /> Movie
                        </>
                      )}
                    </span>

                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-linear-to-t from-card to-transparent" />

                    <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#0b0d14]/55 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                      <span className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-400/35 bg-primary-strong px-4 py-2 text-xs font-semibold text-white shadow-[0_6px_18px_rgba(38,99,235,0.48)]">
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
                        {item.created_at ? (
                          <span>• {formatRelativeDate(item.created_at)}</span>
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
                        onClick={() => void handleRemove(item)}
                        aria-label={`Hapus ${item.title} dari bookmark`}
                        title="Hapus bookmark"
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
            ariaLabel="Navigasi halaman bookmark"
          />
        </>
      )}
    </main>
  );
}
