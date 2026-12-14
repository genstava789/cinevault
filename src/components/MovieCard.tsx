import { Play, Star } from 'lucide-react';
import { Link } from 'react-router';
import { PosterImage } from '@/components/PosterImage';
import { cn } from '@/lib/utils';
import type { MediaCardItem } from '@/types/media';

interface MovieCardProps {
  item: MediaCardItem;
  className?: string;
}

let watchPagePrefetched = false;
function prefetchWatchPage(): void {
  if (watchPagePrefetched) return;
  watchPagePrefetched = true;
  void import('@/pages/WatchPage');
}

export function getWatchUrl(item: MediaCardItem): string {
  if (item.slug) {
    return `/watch/${item.mediaType}/${item.tmdbId}?post=${encodeURIComponent(item.slug)}`;
  }
  return `/watch/${item.mediaType}/${item.tmdbId}`;
}

/** Release-type chip style: BluRay gets the Cobalt primary signal colour, everything else stays neutral. */
export function getReleaseTypeStyle(releaseType: string): string {
  return releaseType.toUpperCase().includes('BLURAY')
    ? 'border-primary/45 bg-[#162442] text-indigo-200'
    : 'border-line bg-elevated text-zinc-300';
}

export function MovieCard({ item, className }: MovieCardProps) {
  const watchUrl = getWatchUrl(item);
  const mediaLabel = item.mediaType === 'tv' ? 'TV' : 'Movie';
  const releaseType = item.releaseType || 'WEB-DL';

  return (
    <article
      onPointerEnter={prefetchWatchPage}
      className={cn(
        // Cobalt Obsidian framed card across mobile & desktop with crisp cobalt hover illumination
        'group relative flex flex-col overflow-hidden rounded-xl border border-line bg-card transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/60 hover:bg-[#151822] hover:shadow-[0_14px_32px_-8px_rgba(0,0,0,0.72),0_0_0_1px_rgba(59,131,246,0.22)]',
        className
      )}
    >
      <Link
        to={watchUrl}
        className="relative aspect-[2/3] w-full overflow-hidden bg-elevated focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:outline-none"
      >
        <PosterImage
          src={item.posterUrl}
          alt={item.title}
          hideFallbackTitle
          className="transition-transform duration-500 ease-out group-hover:scale-105"
        />

        {/* Top-Left: Rating Only */}
        {typeof item.rating === 'number' && item.rating > 0 ? (
          <span className="pointer-events-none absolute top-2 left-2 z-10 inline-flex items-center gap-1 rounded-md border border-white/10 bg-background/85 px-1.5 py-1 font-mono text-[10px] leading-none font-semibold text-amber-300 tabular-nums backdrop-blur-md">
            <Star className="size-2.5 fill-amber-400 text-amber-400" />
            {item.rating.toFixed(1)}
          </span>
        ) : null}

        {/* Top-Right: Media Type Category Only (Movie / TV) */}
        <span className="pointer-events-none absolute top-2 right-2 z-10 rounded-md border border-white/10 bg-background/85 px-1.5 py-1 font-mono text-[10px] leading-none font-semibold tracking-wider text-zinc-100 uppercase backdrop-blur-md">
          {mediaLabel}
        </span>

        {/* Subtle Bottom Fade into card surface */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-linear-to-t from-card via-card/40 to-transparent transition-colors duration-200 group-hover:from-[#151822]" />

        {/* Cobalt Hover Play Overlay */}
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#0b0d14]/55 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-400/35 bg-primary-strong px-4 py-2 text-xs font-semibold text-white shadow-[0_6px_18px_rgba(38,99,235,0.48)] transition-transform duration-150 group-hover:scale-100">
            <Play className="size-3.5 fill-current" />
            Tonton
          </span>
        </div>
      </Link>

      {/* Card Footer: Title + Release Type label */}
      <div className="flex flex-1 flex-col justify-between gap-1.5 p-2.5 sm:p-3">
        <Link
          to={watchUrl}
          className="line-clamp-2 min-h-[2.25rem] text-[13px] leading-tight font-semibold tracking-[-0.01em] text-foreground transition-colors duration-150 group-hover:text-primary-light sm:text-sm"
          title={item.title}
        >
          {item.title}
        </Link>

        <div className="flex items-center gap-1.5">
          <span
            className={cn(
              'truncate rounded-md border px-1.5 py-1 font-mono text-[10px] leading-none font-semibold tracking-wide',
              getReleaseTypeStyle(releaseType)
            )}
          >
            {releaseType}
          </span>
        </div>
      </div>
    </article>
  );
}
