import Hls from 'hls.js';
import { AlertCircle, ExternalLink, Play } from 'lucide-react';
import { Plyr, type PlyrOptions, type PlyrSource } from 'plyr-react';
import 'plyr-react/plyr.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PosterImage } from '@/components/PosterImage';

interface VideoPlayerProps {
  url: string;
  poster?: string | null;
  title?: string;
}

function extractYouTubeId(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.includes('youtu.be')) {
      return parsed.pathname.slice(1).split('/')[0] || null;
    }
    if (parsed.hostname.includes('youtube.com')) {
      if (parsed.pathname.startsWith('/embed/')) {
        return parsed.pathname.split('/')[2] || null;
      }
      if (parsed.pathname.startsWith('/shorts/')) {
        return parsed.pathname.split('/')[2] || null;
      }
      return parsed.searchParams.get('v');
    }
  } catch {
    return null;
  }
  return null;
}

function extractVimeoId(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.includes('vimeo.com')) {
      const match = parsed.pathname.match(/\/(\d+)/);
      return match ? match[1] : null;
    }
  } catch {
    return null;
  }
  return null;
}

function isHlsUrl(url: string): boolean {
  return /\.m3u8(\?.*)?$/i.test(url);
}

function isDirectVideoUrl(url: string): boolean {
  return /\.(mp4|webm|ogg|mov)(\?.*)?$/i.test(url);
}

export function VideoPlayer({ url, poster, title }: VideoPlayerProps) {
  return <VideoPlayerInner key={url} url={url} poster={poster} title={title} />;
}

function VideoPlayerInner({ url, poster, title }: VideoPlayerProps) {
  const hlsVideoRef = useRef<HTMLVideoElement | null>(null);
  const [hlsError, setHlsError] = useState<string | null>(null);
  const [activated, setActivated] = useState(false);

  const kind = useMemo(() => {
    const yt = extractYouTubeId(url);
    if (yt) return { type: 'youtube' as const, id: yt };
    const vimeo = extractVimeoId(url);
    if (vimeo) return { type: 'vimeo' as const, id: vimeo };
    if (isHlsUrl(url)) return { type: 'hls' as const };
    if (isDirectVideoUrl(url)) return { type: 'html5' as const };
    return { type: 'iframe' as const };
  }, [url]);

  const previewPoster = useMemo(() => {
    if (poster) return poster;
    if (kind.type === 'youtube') {
      return `https://i.ytimg.com/vi/${kind.id}/hqdefault.jpg`;
    }
    return null;
  }, [poster, kind]);

  useEffect(() => {
    if (!activated || kind.type !== 'hls' || !hlsVideoRef.current) return;
    const video = hlsVideoRef.current;

    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = url;
      return;
    }

    if (Hls.isSupported()) {
      const hls = new Hls({ enableWorker: true });
      hls.loadSource(url);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        setHlsError(null);
        void video.play().catch(() => undefined);
      });
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (data.fatal) {
          setHlsError('Stream HLS tidak dapat dimuat (periksa CORS atau tautan sumber).');
        }
      });
      return () => hls.destroy();
    }

    queueMicrotask(() => setHlsError('Browser ini tidak mendukung pemutaran HLS.'));
  }, [activated, kind.type, url]);

  const plyrSource: PlyrSource | null = useMemo(() => {
    if (kind.type === 'vimeo') {
      return { type: 'video', sources: [{ src: kind.id, provider: 'vimeo' }] };
    }
    if (kind.type === 'html5') {
      return {
        type: 'video',
        poster: previewPoster || undefined,
        sources: [{ src: url, type: 'video/mp4' }],
      };
    }
    return null;
  }, [kind, previewPoster, url]);

  const plyrOptions: PlyrOptions = useMemo(
    () => ({
      autoplay: true,
      ratio: '16:9',
      playsinline: true,
      controls: [
        'play-large',
        'play',
        'progress',
        'current-time',
        'mute',
        'volume',
        'captions',
        'settings',
        'pip',
        'fullscreen',
      ],
    }),
    []
  );

  // Lite Facade Preview before mounting video player / YouTube iframe
  if (!activated) {
    return (
      <button
        type="button"
        onClick={() => setActivated(true)}
        aria-label={`Putar ${title || 'video'}`}
        className="group relative aspect-video w-full cursor-pointer overflow-hidden rounded-xl border border-white/10 bg-[#080a10] text-left shadow-2xl"
      >
        <PosterImage
          src={previewPoster}
          alt={title || 'Pratinjau Video'}
          className="transition-transform duration-500 group-hover:scale-103"
        />
        <div className="absolute inset-0 bg-linear-to-t from-black/80 via-black/30 to-black/25 transition-colors group-hover:via-black/20" />

        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4">
          <div className="flex size-16 items-center justify-center rounded-full border border-white/25 bg-white/15 text-white shadow-2xl backdrop-blur-xl transition-transform duration-300 group-hover:scale-110 group-hover:bg-indigo-500 sm:size-20">
            <Play className="ml-1 size-7 fill-current sm:size-8" />
          </div>
          <span className="rounded-full px-3.5 py-1 text-xs font-medium text-zinc-100 glass-pill">
            Putar Video
          </span>
        </div>
      </button>
    );
  }

  // Clean YouTube nocookie embed without overlapping Plyr controls
  if (kind.type === 'youtube') {
    const embedSrc = `https://www.youtube-nocookie.com/embed/${kind.id}?autoplay=1&rel=0&modestbranding=1&playsinline=1`;
    return (
      <div className="aspect-video w-full overflow-hidden rounded-xl border border-white/10 bg-black shadow-2xl">
        <iframe
          src={embedSrc}
          title={title || 'YouTube Video Player'}
          className="size-full border-0"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
    );
  }

  if (kind.type === 'hls') {
    return (
      <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-white/10 bg-black shadow-2xl">
        <video
          ref={hlsVideoRef}
          controls
          playsInline
          autoPlay
          poster={previewPoster || undefined}
          className="size-full object-contain"
        />
        {hlsError ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/80 p-4 text-center text-sm text-zinc-300">
            <AlertCircle className="size-6 text-rose-400" />
            <p>{hlsError}</p>
          </div>
        ) : null}
      </div>
    );
  }

  if (kind.type === 'iframe') {
    return (
      <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-white/10 bg-black shadow-2xl">
        <iframe
          src={url}
          title={title || 'Video Player'}
          className="size-full border-0"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="no-referrer"
        />
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="absolute right-3 bottom-3 inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs text-zinc-200 glass-pill hover:text-white"
        >
          Buka Sumber
          <ExternalLink className="size-3" />
        </a>
      </div>
    );
  }

  return (
    <div className="aspect-video w-full overflow-hidden rounded-xl border border-white/10 bg-black shadow-2xl">
      <Plyr source={plyrSource} options={plyrOptions} />
    </div>
  );
}
