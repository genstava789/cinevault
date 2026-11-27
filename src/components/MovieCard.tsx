import { Info, Play, Star } from 'lucide-react';
import { Link } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { cn, formatRelativeDate } from '@/lib/utils';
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

export function MovieCard({ item, className }: MovieCardProps) {
  const watchUrl = getWatchUrl(item);

  return (
    <article
      className={cn(
        'group relative flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0c0f18] transition-all duration-300 hover:-translate-y-1 hover:border-white/25 hover:shadow-2xl hover:shadow-indigo-950/30',
        className
      )}
    >
      <Link to={watchUrl} className="relative aspect-[2/3] w-full overflow-hidden bg-zinc-900">
        {item.posterUrl ? (
          <img
            src={item.posterUrl}
            alt={item.title}
            loading="lazy"
            decoding="async"
            className="size-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
        ) : (
          <div className="flex size-full items-center justify-center bg-linear-to-br from-zinc-800 to-zinc-950 p-4 text-center text-xs text-zinc-400">
            {item.title}
          </div>
        )}

        {/* Top Badges */}
        <div className="pointer-events-none absolute inset-x-2.5 top-2.5 flex items-start justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1">
            {typeof item.rating === 'number' && item.rating > 0 ? (
              <Badge variant="glass" className="gap-1 px-2 py-0.5 text-[11px]">
                <Star className="size-3 fill-amber-400 text-amber-400" />
                {item.rating.toFixed(1)}
              </Badge>
            ) : null}
            <Badge variant="muted" className="bg-black/65 px-2 py-0.5 text-[10px] uppercase">
              {item.mediaType === 'tv' ? 'TV' : 'Movie'}
            </Badge>
          </div>

          {item.qualityLabel ? (
            <Badge
              variant="accent"
              className="bg-indigo-600/75 px-2 py-0.5 text-[10px] text-white backdrop-blur-md"
            >
              {item.qualityLabel}
            </Badge>
          ) : null}
        </div>

        {/* Bottom Subtle Gradient */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-linear-to-t from-[#080a10] via-[#080a10]/60 to-transparent" />

        {/* Hover / Tap Dark Glass Overlay */}
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-black/55 p-3 opacity-0 backdrop-blur-xs transition-opacity duration-200 group-hover:opacity-100">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-indigo-500/30">
            <Play className="size-3.5 fill-current" />
            Tonton
          </span>
          <span className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] font-medium text-zinc-100 backdrop-blur-md">
            <Info className="size-3" />
            Detail
          </span>
        </div>
      </Link>

      {/* Card Footer */}
      <div className="flex flex-1 flex-col justify-between gap-1 p-3">
        <Link
          to={watchUrl}
          className="line-clamp-1 text-sm font-medium text-zinc-100 transition-colors group-hover:text-indigo-300"
          title={item.title}
        >
          {item.title}
        </Link>
        <div className="flex items-center justify-between text-[11px] text-zinc-400">
          <span>{item.releaseYear || '—'}</span>
          {item.publishedAt ? (
            <span className="truncate text-indigo-300/90">
              {formatRelativeDate(item.publishedAt)}
            </span>
          ) : item.hasCmsPost ? (
            <span className="text-emerald-400">Siap Stream</span>
          ) : (
            <span>TMDB</span>
          )}
        </div>
      </div>
    </article>
  );
}
