import { Play, Star } from 'lucide-react';
import { Link } from 'react-router';
import { PosterImage } from '@/components/PosterImage';
import { cn } from '@/lib/utils';
import type { MediaCardItem } from '@/types/media';

interface MovieCardProps {
  item: MediaCardItem;
  className?: string;
}

export function getWatchUrl(item: MediaCardItem): string {
  if (item.slug) {
    return `/watch/${item.mediaType}/${item.tmdbId}?post=${encodeURIComponent(item.slug)}`;
  }
  return `/watch/${item.mediaType}/${item.tmdbId}`;
}

function getResolutionStyle(label: string): string {
  const upper = label.toUpperCase();
  if (upper.includes('4K') || upper.includes('2160')) {
    return 'border-violet-400/35 bg-violet-500/15 text-violet-200';
  }
  if (upper.includes('HDR') || upper.includes('DOLBY')) {
    return 'border-amber-400/35 bg-amber-500/15 text-amber-200';
  }
  return 'border-sky-400/30 bg-sky-500/15 text-sky-200';
}

export function MovieCard({ item, className }: MovieCardProps) {
  const watchUrl = getWatchUrl(item);
  const mediaLabel = item.mediaType === 'tv' ? 'TV' : 'Movie';
  const releaseType = item.releaseType || 'WEB-DL';
  const resolution = item.resolution || item.qualityLabel || '1080p';

  return (
    <article
      className={cn(
        'group relative flex flex-col overflow-hidden rounded-xl border border-white/10 bg-[#12131a] transition-colors duration-200 hover:border-white/25',
        className
      )}
    >
      <Link to={watchUrl} className="relative aspect-[2/3] w-full overflow-hidden bg-[#0c0d12]">
        <PosterImage src={item.posterUrl} alt={item.title} hideFallbackTitle />

        {/* Top-Left: Rating Only */}
        {typeof item.rating === 'number' && item.rating > 0 ? (
          <span className="pointer-events-none absolute top-2 left-2 z-10 inline-flex items-center gap-1 rounded-md border border-white/10 bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-100">
            <Star className="size-2.5 fill-amber-400 text-amber-400" />
            {item.rating.toFixed(1)}
          </span>
        ) : null}

        {/* Top-Right: Media Type Category Only (Movie / TV) */}
        <span className="pointer-events-none absolute top-2 right-2 z-10 rounded-md border border-white/12 bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-zinc-100 uppercase">
          {mediaLabel}
        </span>

        {/* Subtle Bottom Fade */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-linear-to-t from-[#12131a] to-transparent" />

        {/* Lightweight Hover Play Overlay */}
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/55 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white">
            <Play className="size-3.5 fill-current" />
            Tonton
          </span>
        </div>
      </Link>

      {/* Card Footer: Title + Release Type & Resolution Pills */}
      <div className="flex flex-1 flex-col justify-between gap-1.5 p-2.5">
        <Link
          to={watchUrl}
          className="line-clamp-2 min-h-[2.25rem] text-[13px] leading-tight font-semibold text-zinc-100 transition-colors group-hover:text-indigo-300 sm:text-sm"
          title={item.title}
        >
          {item.title}
        </Link>

        <div className="flex items-center gap-1.5">
          <span className="truncate rounded border border-white/10 bg-white/6 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300">
            {releaseType}
          </span>
          <span
            className={cn(
              'truncate rounded border px-1.5 py-0.5 text-[10px] font-semibold',
              getResolutionStyle(resolution)
            )}
          >
            {resolution}
          </span>
        </div>
      </div>
    </article>
  );
}
