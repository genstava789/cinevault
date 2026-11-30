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

/** Release-type chip style: BluRay gets the primary signal colour, everything else stays neutral. */
export function getReleaseTypeStyle(releaseType: string): string {
  return releaseType.toUpperCase().includes('BLURAY')
    ? 'border-primary/40 bg-primary/15 text-indigo-200'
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
        // Mobile: bordered slide card. Desktop (md+): borderless poster tile, streaming-TV style.
        'group relative flex flex-col overflow-hidden rounded-xl border border-line bg-card transition-colors duration-200 hover:border-primary/50',
        'md:overflow-visible md:rounded-none md:border-0 md:bg-transparent',
        className
      )}
    >
      <Link
        to={watchUrl}
        className="relative aspect-[2/3] w-full overflow-hidden bg-card md:rounded-lg md:ring-1 md:ring-white/10 md:transition-shadow md:duration-200 md:ring-inset md:group-hover:ring-2 md:group-hover:ring-primary"
      >
        <PosterImage
          src={item.posterUrl}
          alt={item.title}
          hideFallbackTitle
          className="transition-transform duration-500 ease-out md:group-hover:scale-105"
        />

        {/* Top-Left: Rating Only */}
        {typeof item.rating === 'number' && item.rating > 0 ? (
          <span className="pointer-events-none absolute top-2 left-2 z-10 inline-flex items-center gap-1 rounded-[4px] bg-black/75 px-1.5 py-1 font-mono text-[10px] leading-none font-medium text-zinc-100 backdrop-blur-sm">
            <Star className="size-2.5 fill-amber-400 text-amber-400" />
            {item.rating.toFixed(1)}
          </span>
        ) : null}

        {/* Top-Right: Media Type Category Only (Movie / TV) */}
        <span className="pointer-events-none absolute top-2 right-2 z-10 rounded-[4px] bg-black/75 px-1.5 py-1 font-mono text-[10px] leading-none font-medium tracking-wider text-zinc-100 uppercase backdrop-blur-sm">
          {mediaLabel}
        </span>

        {/* Subtle Bottom Fade (mobile card only; desktop tiles sit on the page background) */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-linear-to-t from-card to-transparent md:hidden" />

        {/* Lightweight Hover Play Overlay */}
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/55 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-strong px-4 py-2 text-xs font-medium text-white shadow-lg shadow-primary/30">
            <Play className="size-3.5 fill-current" />
            Tonton
          </span>
        </div>
      </Link>

      {/* Card Footer: Title + Release Type label (resolution label intentionally removed) */}
      <div className="flex flex-1 flex-col justify-between gap-1.5 p-2.5 md:px-0.5 md:pt-3 md:pb-0">
        <Link
          to={watchUrl}
          className="line-clamp-2 min-h-[2.25rem] text-[13px] leading-tight font-medium tracking-[-0.01em] text-foreground transition-colors group-hover:text-indigo-300 sm:text-sm"
          title={item.title}
        >
          {item.title}
        </Link>

        <div className="flex items-center gap-1.5">
          <span
            className={cn(
              'truncate rounded-[4px] border px-1.5 py-1 font-mono text-[10px] leading-none font-medium tracking-wide',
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
