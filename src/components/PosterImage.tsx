import { Film } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/lib/utils';

interface PosterImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  compact?: boolean;
  hideFallbackTitle?: boolean;
}

export function PosterImage({
  src,
  alt,
  className,
  compact = false,
  hideFallbackTitle = false,
}: PosterImageProps) {
  return (
    <PosterImageInner
      key={src || 'empty'}
      src={src}
      alt={alt}
      className={className}
      compact={compact}
      hideFallbackTitle={hideFallbackTitle}
    />
  );
}

function PosterImageInner({
  src,
  alt,
  className,
  compact,
  hideFallbackTitle,
}: PosterImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={cn(
          'flex size-full flex-col items-center justify-center gap-2 overflow-hidden bg-linear-to-br from-zinc-800/90 via-zinc-900 to-[#06070b] p-3 text-center',
          className
        )}
      >
        <div className="flex size-10 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-zinc-400">
          <Film className={compact ? 'size-4' : 'size-5'} />
        </div>
        {!compact && !hideFallbackTitle ? (
          <span className="line-clamp-2 max-w-full px-1 text-xs font-medium text-zinc-400">
            {alt}
          </span>
        ) : null}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={cn('size-full object-cover', className)}
    />
  );
}
