import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { CATALOG_GENRES } from '@/lib/tmdb';
import { cn } from '@/lib/utils';
import type { MediaType } from '@/types/media';

export function GenrePage() {
  const [mediaType, setMediaType] = useState<MediaType>('movie');

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-20 pb-12 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight text-white">Genre</h1>

        <div
          role="group"
          aria-label="Pilih kategori genre"
          className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-[#12131a] p-1"
        >
          {(
            [
              { value: 'movie', label: 'Film' },
              { value: 'tv', label: 'Serial TV' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setMediaType(opt.value)}
              className={cn(
                'cursor-pointer rounded-full px-3.5 py-1 text-xs font-medium transition-colors',
                mediaType === opt.value
                  ? 'bg-indigo-600 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
        {CATALOG_GENRES.map((genre) => {
          const targetBase = mediaType === 'tv' ? '/tv' : '/movies';
          return (
            <Link
              key={genre.id}
              to={`${targetBase}?genre=${genre.id}`}
              className="group flex items-center justify-between rounded-xl border border-white/10 bg-[#13141c] px-4 py-4 transition-all hover:border-indigo-400/35 hover:bg-[#1a1c28]"
            >
              <span className="text-sm font-semibold text-zinc-100 transition-colors group-hover:text-white">
                {genre.name}
              </span>
              <ChevronRight className="size-4 shrink-0 text-zinc-400 transition-transform group-hover:translate-x-0.5 group-hover:text-indigo-300" />
            </Link>
          );
        })}
      </div>
    </main>
  );
}
