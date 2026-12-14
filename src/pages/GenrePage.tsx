import {
  Baby,
  BookOpen,
  Camera,
  ChevronRight,
  Clapperboard,
  Compass,
  Drama,
  Film,
  Flame,
  Ghost,
  Heart,
  Landmark,
  Laugh,
  type LucideIcon,
  Radio,
  Rocket,
  Search,
  ShieldAlert,
  Sparkles,
  Swords,
  Tv,
  Users,
  Wand2,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { SITE_NAME, usePageSeo } from '@/lib/seo';
import { getGenresByMediaType } from '@/lib/tmdb';
import { cn } from '@/lib/utils';
import type { MediaType } from '@/types/media';

const GENRE_ICON_MAP: Record<number, LucideIcon> = {
  28: Flame,
  12: Compass,
  16: Sparkles,
  35: Laugh,
  80: ShieldAlert,
  99: Camera,
  18: Drama,
  10751: Users,
  14: Wand2,
  36: BookOpen,
  27: Ghost,
  9648: Search,
  10749: Heart,
  878: Rocket,
  53: Clapperboard,
  37: Swords,
  10759: Flame,
  10762: Baby,
  10764: Radio,
  10765: Rocket,
  10768: Landmark,
};

export function GenrePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const mediaType: MediaType = searchParams.get('type') === 'tv' ? 'tv' : 'movie';

  const setMediaType = (nextType: MediaType) => {
    if (nextType === mediaType) return;
    const next = new URLSearchParams(searchParams.toString());
    if (nextType === 'tv') {
      next.set('type', 'tv');
    } else {
      next.delete('type');
    }
    setSearchParams(next, { replace: true });
  };

  const movieGenres = getGenresByMediaType('movie');
  const tvGenres = getGenresByMediaType('tv');
  const activeGenres = mediaType === 'tv' ? tvGenres : movieGenres;
  const targetBase = mediaType === 'tv' ? '/tv' : '/movies';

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
    <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 pt-18 pb-10 sm:px-6 md:px-10 md:pt-24 lg:px-14">
      {/* Header + Segmented Mode Switcher */}
      <div className="mb-4 flex flex-col gap-3.5 sm:flex-row sm:items-end sm:justify-between md:mb-5">
        <div>
          <p className="eyebrow">
            {mediaType === 'tv' ? 'Jelajahi • Serial TV' : 'Jelajahi • Film'}
          </p>
          <h1 className="mt-1.5 text-[2rem] leading-[1.06] font-semibold tracking-[-0.03em] text-foreground md:text-5xl">
            {mediaType === 'tv' ? 'Genre Serial TV' : 'Genre Film'}
          </h1>
        </div>

        <div
          role="tablist"
          aria-label="Pilih kategori genre"
          className="grid w-full grid-cols-2 items-center gap-1 rounded-xl border border-line bg-card p-1 sm:inline-flex sm:w-auto"
        >
          {(
            [
              { value: 'movie', label: 'Film', count: movieGenres.length, icon: Film },
              { value: 'tv', label: 'Serial TV', count: tvGenres.length, icon: Tv },
            ] as const
          ).map((opt) => {
            const Icon = opt.icon;
            const isSelected = mediaType === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setMediaType(opt.value)}
                className={cn(
                  'inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-lg px-3.5 text-xs font-medium whitespace-nowrap transition-all duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:outline-none active:scale-[0.98] sm:h-9.5 sm:px-4',
                  isSelected
                    ? 'bg-primary-strong font-semibold text-white shadow-[0_2px_10px_rgba(38,99,235,0.34)]'
                    : 'text-muted-foreground hover:bg-nav-hover hover:text-foreground'
                )}
              >
                <Icon className="size-3.5 shrink-0" />
                <span>{opt.label}</span>
                <span
                  className={cn(
                    'rounded-md px-1.5 py-0.5 font-mono text-[10px] leading-none font-semibold tabular-nums',
                    isSelected ? 'bg-white/20 text-white' : 'bg-elevated text-zinc-400'
                  )}
                >
                  {opt.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Mode Feedback Strip */}
      <div
        role="status"
        aria-live="polite"
        className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card/90 px-3.5 py-2.5 text-xs text-muted-foreground sm:px-4"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <Badge variant={mediaType === 'tv' ? 'sky' : 'accent'}>
            {mediaType === 'tv' ? (
              <>
                <Tv className="size-3" /> Serial TV
              </>
            ) : (
              <>
                <Film className="size-3" /> Film
              </>
            )}
          </Badge>
          <p className="leading-snug text-zinc-300">
            {mediaType === 'tv'
              ? `Menampilkan ${tvGenres.length} genre khusus Serial TV (termasuk Action & Adventure, Sci-Fi & Fantasy, Reality).`
              : `Menampilkan ${movieGenres.length} genre Film layar lebar — ketuk genre untuk membuka katalog Film.`}
          </p>
        </div>
        <span className="hidden font-mono text-[11px] text-zinc-500 sm:inline">
          Tujuan: {targetBase}
        </span>
      </div>

      {/* Animated Genre Card Grid */}
      <div
        key={mediaType}
        className="grid animate-genre-switch grid-cols-2 gap-3 md:grid-cols-3 md:gap-3.5 lg:grid-cols-4 xl:grid-cols-5"
      >
        {activeGenres.map((genre) => {
          const Icon = GENRE_ICON_MAP[genre.id] ?? Clapperboard;
          return (
            <Link
              key={`${mediaType}-${genre.id}`}
              to={`${targetBase}?genre=${genre.id}`}
              className="group flex items-start justify-between gap-2.5 rounded-xl border border-line bg-card p-3.5 transition-all duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 hover:border-primary/55 hover:bg-[#151822] hover:shadow-[0_12px_28px_-8px_rgba(0,0,0,0.68),0_0_0_1px_rgba(59,131,246,0.2)] focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:outline-none active:scale-[0.99] sm:p-4"
            >
              <div className="flex min-w-0 items-start gap-3">
                <span
                  className={cn(
                    'grid size-9 shrink-0 place-items-center rounded-lg border transition-colors duration-150',
                    mediaType === 'tv'
                      ? 'border-signal-cyan/25 bg-[#0f2630]/80 text-cyan-300 group-hover:border-signal-cyan/50 group-hover:bg-[#123240]'
                      : 'border-primary/25 bg-[#162442]/80 text-primary-light group-hover:border-primary/55 group-hover:bg-[#1b2e54]'
                  )}
                >
                  <Icon className="size-4" />
                </span>
                <div className="min-w-0">
                  <span className="block truncate text-sm font-semibold tracking-[-0.015em] text-zinc-100 transition-colors group-hover:text-primary-light sm:text-[15px]">
                    {genre.name}
                  </span>
                  {genre.description ? (
                    <span className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                      {genre.description}
                    </span>
                  ) : null}
                </div>
              </div>
              <ChevronRight className="mt-1 size-4 shrink-0 text-zinc-500 transition-all duration-150 group-hover:translate-x-0.5 group-hover:text-primary-light" />
            </Link>
          );
        })}
      </div>
    </main>
  );
}
