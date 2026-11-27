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
    return 'border-violet-400/40 bg-violet-950/90 text-violet-200';
  }
  if (upper.includes('HDR') || upper.includes('DOLBY')) {
    return 'border-amber-400/40 bg-amber-950/90 text-amber-200';
  }
  return 'border-sky-400/35 bg-slate-900/90 text-sky-200';
}

export function MovieCard({ item, className }: MovieCardProps) {
  const watchUrl = getWatchUrl(item);
  const resolution = item.qualityLabel || '1080p';
  const mediaLabel = item.mediaType === 'tv' ? 'TV-Shows' : 'Movie';

  return (
    <article
      className={cn(
        'group relative flex flex-col overflow-hidden rounded-xl border border-white/10 bg-[#12131a] transition-colors duration-200 hover:border-white/25',
        className
      )}
    >
      <Link to={watchUrl} className="relative aspect-[2/3] w-full overflow-hidden bg-[#0c0d12]">
        <PosterImage src={item.posterUrl} alt={item.title} />

        {/* Top-Left: Rating Only (No backdrop-blur for low-end GPU performance) */}
        {typeof item.rating === 'number' && item.rating > 0 ? (
          <span className="pointer-events-none absolute top-2 left-2 z-10 inline-flex items-center gap-1 rounded-md border border-white/10 bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-100">
            <Star className="size-2.5 fill-amber-400 text-amber-400" />
            {item.rating.toFixed(1)}
          </span>
        ) : null}

        {/* Top-Right: Resolution / Quality Badge */}
        <span
          className={cn(
            'pointer-events-none absolute top-2 right-2 z-10 max-w-[52%] truncate rounded-md border px-1.5 py-0.5 text-[10px] font-semibold',
            getResolutionStyle(resolution)
          )}
        >
          {resolution}
        </span>

        {/* Subtle Bottom Fade */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-linear-to-t from-[#12131a] to-transparent" />

        {/* Lightweight Hover Play Overlay (No backdrop-blur) */}
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/55 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white">
            <Play className="size-3.5 fill-current" />
            Tonton
          </span>
        </div>
      </Link>

      {/* Card Footer: Title + Media Type & Resolution Micro-Badges */}
      <div className="flex flex-1 flex-col justify-between gap-1.5 p-2.5">
        <Link
          to={watchUrl}
          className="line-clamp-1 text-sm font-semibold text-zinc-100 transition-colors group-hover:text-indigo-300"
          title={item.title}
        >
          {item.title}
        </Link>

        <div className="flex items-center gap-1.5">
          <span className="rounded bg-white/8 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300">
            {mediaLabel}
          </span>
          <span className="truncate rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-medium text-indigo-300">
            {resolution}
          </span>
        </div>
      </div>
    </article>
  );
}
