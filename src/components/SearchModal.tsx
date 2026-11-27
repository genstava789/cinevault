import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Loader2, Search, Star, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { getWatchUrl } from '@/components/MovieCard';
import { PosterImage } from '@/components/PosterImage';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { fetchPublicPosts, postRecordToCard } from '@/lib/api';
import { searchTmdb } from '@/lib/tmdb';
import type { MediaCardItem } from '@/types/media';

interface SearchModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function SearchModal({ open, onOpenChange }: SearchModalProps) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  // Debounce 300ms for instant live search
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  // Keyboard shortcut Cmd/Ctrl + K
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onOpenChange]);

  const searchResultsQuery = useQuery({
    queryKey: ['quick-search', debouncedQuery],
    enabled: open && debouncedQuery.length >= 1,
    staleTime: 60_000,
    queryFn: async () => {
      const [cmsRes, tmdbRes] = await Promise.all([
        fetchPublicPosts({ q: debouncedQuery, limit: 5 }),
        searchTmdb(debouncedQuery, 'multi'),
      ]);

      const cmsCards = cmsRes.items.map(postRecordToCard);
      const seen = new Set(cmsCards.map((c) => `${c.mediaType}-${c.tmdbId}`));
      const tmdbFiltered = tmdbRes.items.filter(
        (item) => !seen.has(`${item.mediaType}-${item.tmdbId}`)
      );

      return [...cmsCards, ...tmdbFiltered].slice(0, 8);
    },
  });

  const handleOpenFullResults = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = query.trim();
    onOpenChange(false);
    if (trimmed) {
      navigate(`/browse?q=${encodeURIComponent(trimmed)}`);
    } else {
      navigate('/browse');
    }
  };

  const handleSelectResult = (item: MediaCardItem) => {
    onOpenChange(false);
    navigate(getWatchUrl(item));
  };

  const results = searchResultsQuery.data ?? [];

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm transition-opacity" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed top-6 left-1/2 z-50 flex max-h-[85vh] w-[94vw] max-w-2xl -translate-x-1/2 flex-col overflow-hidden rounded-2xl border border-white/12 bg-neutral-950/90 text-zinc-100 shadow-2xl backdrop-blur-xl focus:outline-none sm:top-14"
        >
          <DialogPrimitive.Title className="sr-only">
            Pencarian Cepat CineVault
          </DialogPrimitive.Title>

          {/* Search Input Header */}
          <form
            onSubmit={handleOpenFullResults}
            className="flex items-center gap-2 border-b border-white/10 px-4 py-3"
          >
            <Search className="size-4.5 shrink-0 text-indigo-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari film, serial TV, atau judul di CMS..."
              autoFocus
              className="h-9 flex-1 bg-transparent text-sm text-white placeholder:text-zinc-500 focus:outline-none sm:text-base"
            />
            {query ? (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setDebouncedQuery('');
                }}
                aria-label="Hapus kata kunci"
                className="cursor-pointer rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
              >
                <X className="size-4" />
              </button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onOpenChange(false)}
              className="h-8 rounded-lg px-2.5 text-xs text-zinc-400"
            >
              Batal
            </Button>
          </form>

          {/* Live Instant Results */}
          <div className="flex-1 overflow-y-auto p-3">
            {!debouncedQuery ? (
              <div className="py-10 text-center text-xs text-zinc-500 sm:text-sm">
                Ketik judul film atau serial untuk melihat hasil instan.
              </div>
            ) : searchResultsQuery.isFetching ? (
              <div className="flex items-center justify-center gap-2 py-10 text-xs text-zinc-400">
                <Loader2 className="size-4 animate-spin text-indigo-400" />
                Mencari katalog...
              </div>
            ) : results.length === 0 ? (
              <div className="py-10 text-center">
                <p className="text-sm font-medium text-zinc-200">
                  Tidak ada hasil untuk &ldquo;{debouncedQuery}&rdquo;
                </p>
                <p className="mt-1 text-xs text-zinc-500">
                  Coba ejaan lain atau tekan tombol di bawah untuk pencarian katalog lengkap.
                </p>
              </div>
            ) : (
              <div className="space-y-1.5">
                {results.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectResult(item)}
                    className="flex w-full cursor-pointer items-center gap-3 rounded-xl border border-transparent bg-white/3 p-2 text-left transition-colors hover:border-white/10 hover:bg-white/8"
                  >
                    <div className="aspect-[2/3] w-10 shrink-0 overflow-hidden rounded-lg bg-zinc-900">
                      <PosterImage src={item.posterUrl} alt={item.title} compact />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-white">{item.title}</p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-400">
                        <Badge variant="muted" className="px-1.5 py-0 text-[10px]">
                          {item.mediaType === 'tv' ? 'TV' : 'Movie'}
                        </Badge>
                        {item.releaseYear ? <span>{item.releaseYear}</span> : null}
                        {typeof item.rating === 'number' && item.rating > 0 ? (
                          <span className="inline-flex items-center gap-0.5 text-amber-300">
                            <Star className="size-2.5 fill-amber-400 text-amber-400" />
                            {item.rating.toFixed(1)}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <ArrowRight className="size-4 shrink-0 text-zinc-500" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Footer Action */}
          <div className="flex items-center justify-between border-t border-white/10 bg-black/40 px-4 py-2.5">
            <span className="hidden text-[11px] text-zinc-500 sm:inline">
              Tekan <kbd className="rounded bg-white/10 px-1.5 py-0.5 text-zinc-300">ESC</kbd> untuk
              tutup
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => handleOpenFullResults()}
              className="ml-auto text-xs text-indigo-300 hover:text-indigo-200"
            >
              Lihat semua hasil pencarian
              <ArrowRight className="size-3.5" />
            </Button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
