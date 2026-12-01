import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { SITE_NAME, usePageSeo } from '@/lib/seo';
import { CATALOG_GENRES } from '@/lib/tmdb';
import { cn } from '@/lib/utils';
import type { MediaType } from '@/types/media';

export function GenrePage() {
  const [mediaType, setMediaType] = useState<MediaType>('movie');
  const genreOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const genreDescription = `Temukan film dan serial TV berdasarkan genre favorit seperti Action, Drama, Comedy, Horror, dan Sci-Fi di ${SITE_NAME}.`;

  usePageSeo({
    title: `Jelajahi Genre Film & Serial TV — ${SITE_NAME}`,
    description: genreDescription,
    canonicalPath: '/genre',
    structuredData: genreOrigin
      ? {
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: `Jelajahi Genre — ${SITE_NAME}`,
          description: genreDescription,
          url: `${genreOrigin}/genre`,
        }
      : null,
  });

  return (
    <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 pt-20 pb-12 sm:px-6 md:px-10 md:pt-28 lg:px-14">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Jelajahi</p>
          <h1 className="mt-2 text-[2rem] leading-[1.05] font-medium tracking-[-0.045em] text-foreground md:text-5xl">
            Genre
          </h1>
        </div>

        <div
          role="group"
          aria-label="Pilih kategori genre"
          className="inline-flex items-center gap-1 rounded-full border border-line bg-card p-1"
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
                'cursor-pointer rounded-full px-4 py-1.5 text-xs font-medium transition-colors',
                mediaType === opt.value
                  ? 'bg-foreground text-background'
                  : 'text-zinc-400 hover:text-zinc-200'
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4 lg:grid-cols-4 xl:grid-cols-5">
        {CATALOG_GENRES.map((genre) => {
          const targetBase = mediaType === 'tv' ? '/tv' : '/movies';
          return (
            <Link
              key={genre.id}
              to={`${targetBase}?genre=${genre.id}`}
              className="group flex items-center justify-between rounded-xl border border-line bg-card px-5 py-5 transition-all hover:border-primary/50 hover:bg-elevated"
            >
              <span className="text-base font-medium tracking-[-0.02em] text-zinc-100 transition-colors group-hover:text-white">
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
