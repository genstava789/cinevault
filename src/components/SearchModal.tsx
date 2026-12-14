import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  ChevronLeft,
  Clock,
  Flame,
  Loader2,
  Search,
  SlidersHorizontal,
  Star,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { getWatchUrl } from '@/components/MovieCard';
import { PosterImage } from '@/components/PosterImage';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { fetchPublicPosts, postRecordToCard } from '@/lib/api';
import { fetchTrendingAllDay, searchTmdb } from '@/lib/tmdb';
import { cn } from '@/lib/utils';
import type { MediaCardItem, MediaType } from '@/types/media';

interface SearchModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type SearchFilterType = 'multi' | MediaType;

const HISTORY_STORAGE_KEY = 'cv_search_history_v1';
const MAX_HISTORY_ITEMS = 8;

function readHistory(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

function writeHistory(items: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota issues
  }
}

export function SearchModal({ open, onOpenChange }: SearchModalProps) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [filterType, setFilterType] = useState<SearchFilterType>('multi');
  const [showFilters, setShowFilters] = useState(false);
  const [history, setHistory] = useState<string[]>(readHistory);

  // Debounce 300ms for instant live search
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  const addToHistory = (term: string) => {
    const clean = term.trim();
    if (!clean) return;
    const next = [clean, ...history.filter((h) => h.toLowerCase() !== clean.toLowerCase())].slice(
      0,
      MAX_HISTORY_ITEMS
    );
    setHistory(next);
    writeHistory(next);
  };

  const removeHistoryItem = (term: string) => {
    const next = history.filter((h) => h !== term);
    setHistory(next);
    writeHistory(next);
  };

  const clearHistory = () => {
    setHistory([]);
    writeHistory([]);
  };

  // Trending list for empty input default view
  const trendingFallbackQuery = useQuery({
    queryKey: ['search-modal-trending'],
    enabled: open && !debouncedQuery,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const [cmsRes, tmdbRes] = await Promise.all([
        fetchPublicPosts({ page: 1, limit: 8, trending: true }),
        fetchTrendingAllDay(),
      ]);
      const cmsCards = cmsRes.items.map(postRecordToCard);
      const seen = new Set(cmsCards.map((c) => `${c.mediaType}-${c.tmdbId}`));
      const tmdbFiltered = tmdbRes.items.filter(
        (item) => !seen.has(`${item.mediaType}-${item.tmdbId}`)
      );
      return [...cmsCards, ...tmdbFiltered].slice(0, 12);
    },
  });

  const trendingList = useMemo(() => {
    const raw = trendingFallbackQuery.data ?? [];
    const filtered =
      filterType === 'multi' ? raw : raw.filter((item) => item.mediaType === filterType);
    return filtered.slice(0, 8);
  }, [trendingFallbackQuery.data, filterType]);

  // Live instant search results
  const searchResultsQuery = useQuery({
    queryKey: ['quick-search', debouncedQuery, filterType],
    enabled: open && debouncedQuery.length >= 1,
    staleTime: 60_000,
    queryFn: async () => {
      const [cmsRes, tmdbRes] = await Promise.all([
        fetchPublicPosts({
          q: debouncedQuery,
          mediaType: filterType === 'multi' ? 'all' : filterType,
          limit: 8,
        }),
        searchTmdb(debouncedQuery, filterType),
      ]);

      const cmsCards = cmsRes.items.map(postRecordToCard);
      const seen = new Set(cmsCards.map((c) => `${c.mediaType}-${c.tmdbId}`));
      const tmdbFiltered = tmdbRes.items.filter(
        (item) => !seen.has(`${item.mediaType}-${item.tmdbId}`)
      );

      return [...cmsCards, ...tmdbFiltered];
    },
  });

  const handleOpenFullResults = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = query.trim();
    if (trimmed) addToHistory(trimmed);
    onOpenChange(false);
    const params = new URLSearchParams();
    if (trimmed) params.set('q', trimmed);
    const qs = params.toString();
    const basePath = filterType === 'tv' ? '/tv' : '/movies';
    navigate(qs ? `${basePath}?${qs}` : basePath);
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  };

  const handleSelectResult = (item: MediaCardItem) => {
    if (query.trim()) {
      addToHistory(query.trim());
    } else {
      addToHistory(item.title);
    }
    onOpenChange(false);
    navigate(getWatchUrl(item));
  };

  const results = searchResultsQuery.data ?? [];

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-50 flex flex-col app-canvas text-zinc-100 focus:outline-none"
        >
          <DialogPrimitive.Title className="sr-only">Pencarian LeviStream</DialogPrimitive.Title>

          {/* Top Search Bar */}
          <div className="border-b border-line bg-sidebar/90 backdrop-blur-xl">
            <div className="mx-auto max-w-4xl px-3 py-3 sm:px-6">
              <form onSubmit={handleOpenFullResults} className="flex items-center gap-2 sm:gap-3">
                <button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  aria-label="Kembali"
                  className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-zinc-300 transition-colors hover:bg-nav-hover hover:text-white"
                >
                  <ChevronLeft className="size-5" />
                </button>

                <div className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-lg border border-line-strong bg-elevated px-3 transition-all duration-150 focus-within:border-primary focus-within:bg-[#141720] focus-within:ring-2 focus-within:ring-primary/25 hover:border-zinc-600">
                  <Search className="size-4 shrink-0 text-zinc-400" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Cari judul film atau serial..."
                    autoFocus
                    className="h-full min-w-0 flex-1 bg-transparent text-sm text-white placeholder:text-zinc-500 focus:outline-none sm:text-base"
                  />

                  {query ? (
                    <button
                      type="button"
                      onClick={() => {
                        setQuery('');
                        setDebouncedQuery('');
                      }}
                      aria-label="Hapus kata kunci"
                      className="cursor-pointer rounded-lg p-1 text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
                    >
                      <X className="size-4" />
                    </button>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => setShowFilters((v) => !v)}
                    aria-label="Filter kategori pencarian"
                    className={cn(
                      'relative flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors',
                      showFilters || filterType !== 'multi'
                        ? 'bg-indigo-500/20 text-indigo-300'
                        : 'text-zinc-400 hover:bg-white/10 hover:text-white'
                    )}
                  >
                    <SlidersHorizontal className="size-4" />
                    {filterType !== 'multi' ? (
                      <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-indigo-400" />
                    ) : null}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  className="shrink-0 cursor-pointer px-1.5 py-2 text-xs font-medium text-zinc-300 transition-colors hover:text-white sm:text-sm"
                >
                  Batal
                </button>
              </form>

              {/* Quick Filter Row */}
              {showFilters || filterType !== 'multi' ? (
                <div className="mt-2.5 flex items-center gap-1.5 pl-11">
                  {(
                    [
                      { key: 'multi', label: 'Semua' },
                      { key: 'movie', label: 'Movie' },
                      { key: 'tv', label: 'TV' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setFilterType(opt.key)}
                      className={cn(
                        'cursor-pointer rounded-lg border px-3 py-1 text-xs font-medium transition-all duration-150',
                        filterType === opt.key
                          ? 'border-indigo-400/35 bg-primary-strong text-white shadow-[0_2px_10px_rgba(38,99,235,0.3)]'
                          : 'border-line bg-elevated text-zinc-400 hover:border-line-strong hover:bg-surface-hover hover:text-white'
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto">
            <div className="mx-auto max-w-4xl px-4 py-5 sm:px-6">
              {!debouncedQuery ? (
                <div className="space-y-8">
                  {/* Search History Section */}
                  <section>
                    <div className="mb-3 flex items-center justify-between">
                      <h2 className="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                        Riwayat Pencarian
                      </h2>
                      {history.length > 0 ? (
                        <button
                          type="button"
                          onClick={clearHistory}
                          className="cursor-pointer text-xs text-zinc-500 transition-colors hover:text-zinc-300"
                        >
                          Hapus Semua
                        </button>
                      ) : null}
                    </div>

                    {history.length === 0 ? (
                      <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-line bg-white/3 py-7 text-center">
                        <Clock className="size-7 text-zinc-600" />
                        <p className="text-sm font-medium text-zinc-300">
                          Belum ada riwayat pencarian
                        </p>
                        <p className="text-xs text-zinc-500">
                          Coba cari judul film atau serial favoritmu
                        </p>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {history.map((term) => (
                          <div
                            key={term}
                            className="inline-flex items-center gap-1 rounded-full border border-line bg-white/5 py-1 pr-1.5 pl-3 text-xs text-zinc-200"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setQuery(term);
                                setDebouncedQuery(term);
                              }}
                              className="cursor-pointer hover:text-white"
                            >
                              {term}
                            </button>
                            <button
                              type="button"
                              onClick={() => removeHistoryItem(term)}
                              aria-label={`Hapus ${term} dari riwayat`}
                              className="cursor-pointer rounded-full p-0.5 text-zinc-500 hover:bg-white/10 hover:text-white"
                            >
                              <X className="size-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  {/* LAGI TRENDING Section */}
                  <section>
                    <div className="mb-3 flex items-center gap-2">
                      <Flame className="size-4 text-rose-400" />
                      <h2 className="text-xs font-semibold tracking-wider text-zinc-300 uppercase">
                        LAGI TRENDING
                      </h2>
                    </div>

                    {trendingFallbackQuery.isLoading ? (
                      <div className="space-y-2">
                        {Array.from({ length: 5 }).map((_, idx) => (
                          <div
                            key={idx}
                            aria-hidden="true"
                            className="flex items-center gap-3 rounded-xl border border-line bg-card p-2.5"
                          >
                            <div className="h-15 w-11 shrink-0 skeleton-block rounded-lg" />
                            <div className="flex-1 space-y-2">
                              <div className="h-3.5 w-44 max-w-full skeleton-block rounded" />
                              <div className="h-3 w-20 skeleton-block rounded" />
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {trendingList.map((item, idx) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleSelectResult(item)}
                            className="flex w-full cursor-pointer items-center gap-3 rounded-xl border border-line bg-card p-2.5 text-left transition-all duration-150 hover:border-primary/50 hover:bg-elevated"
                          >
                            <div className="h-15 w-11 shrink-0 overflow-hidden rounded-lg bg-zinc-900">
                              <PosterImage src={item.posterUrl} alt={item.title} compact />
                            </div>

                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-semibold text-white">
                                {item.title}
                              </p>
                              <div className="mt-1 flex items-center gap-2 text-xs text-zinc-400">
                                {typeof item.rating === 'number' && item.rating > 0 ? (
                                  <span className="inline-flex items-center gap-1 text-amber-300">
                                    <Star className="size-3 fill-amber-400 text-amber-400" />
                                    {item.rating.toFixed(1)}
                                  </span>
                                ) : null}
                                {item.releaseYear ? (
                                  <>
                                    {item.rating ? <span>•</span> : null}
                                    <span>{item.releaseYear}</span>
                                  </>
                                ) : null}
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              <Badge variant="muted" className="px-2 py-0.5 text-[10px] uppercase">
                                {item.mediaType === 'tv' ? 'TV' : 'Movie'}
                              </Badge>
                              <Badge variant="accent" className="px-2 py-0.5 text-[10px] font-bold">
                                #{idx + 1}
                              </Badge>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              ) : searchResultsQuery.isFetching ? (
                <div className="flex items-center justify-center gap-2 py-16 text-sm text-zinc-400">
                  <Loader2 className="size-5 animate-spin text-indigo-400" />
                  <span>Mencari judul...</span>
                </div>
              ) : results.length === 0 ? (
                <div className="py-16 text-center">
                  <p className="text-sm font-medium text-zinc-200">
                    Tidak ada hasil untuk &ldquo;{debouncedQuery}&rdquo;
                  </p>
                  <p className="mt-1 text-xs text-zinc-500">
                    Coba kata kunci lain atau ubah filter Movie/TV.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {results.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectResult(item)}
                      className="flex w-full cursor-pointer items-center gap-3 rounded-xl border border-line bg-card p-2.5 text-left transition-all duration-150 hover:border-primary/50 hover:bg-elevated"
                    >
                      <div className="h-15 w-11 shrink-0 overflow-hidden rounded-lg bg-zinc-900">
                        <PosterImage src={item.posterUrl} alt={item.title} compact />
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-white">{item.title}</p>
                        <div className="mt-1 flex items-center gap-2 text-xs text-zinc-400">
                          {typeof item.rating === 'number' && item.rating > 0 ? (
                            <span className="inline-flex items-center gap-1 text-amber-300">
                              <Star className="size-3 fill-amber-400 text-amber-400" />
                              {item.rating.toFixed(1)}
                            </span>
                          ) : null}
                          {item.releaseYear ? (
                            <>
                              {item.rating ? <span>•</span> : null}
                              <span>{item.releaseYear}</span>
                            </>
                          ) : null}
                        </div>
                      </div>

                      <Badge variant="muted" className="shrink-0 px-2 py-0.5 text-[10px] uppercase">
                        {item.mediaType === 'tv' ? 'TV' : 'Movie'}
                      </Badge>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Bottom Bar (Result Count & Full Search CTA when typing) */}
          {debouncedQuery && results.length > 0 ? (
            <div className="border-t border-line bg-card">
              <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3 sm:px-6">
                <span className="text-xs font-medium text-zinc-400">{results.length} judul</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => handleOpenFullResults()}
                  className="text-xs text-indigo-300 hover:text-indigo-200"
                >
                  Lihat semua hasil
                  <ArrowRight className="size-3.5" />
                </Button>
              </div>
            </div>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
