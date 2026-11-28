import Hls from 'hls.js';
import type JASSUB from 'jassub';
import { AlertCircle, ExternalLink, Play } from 'lucide-react';
import Plyr from 'plyr';
import 'plyr/dist/plyr.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PosterImage } from '@/components/PosterImage';
import {
  type ExtractedSubtitleTrack,
  extractEmbeddedSubtitlesFromUrl,
  formatSubtitleTrackLabel,
} from '@/lib/subtitles';

interface VideoPlayerProps {
  url: string;
  poster?: string | null;
  title?: string;
}

const BASE_PLYR_CONTROLS = [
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
];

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
  return /\.(mp4|m4v|webm|ogg|mov|mkv)(\?.*)?$/i.test(url);
}

export function VideoPlayer({ url, poster, title }: VideoPlayerProps) {
  return <VideoPlayerInner key={url} url={url} poster={poster} title={title} />;
}

function VideoPlayerInner({ url, poster, title }: VideoPlayerProps) {
  const playerHostRef = useRef<HTMLDivElement | null>(null);
  const [playerError, setPlayerError] = useState<string | null>(null);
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
    if (!activated || (kind.type !== 'hls' && kind.type !== 'html5')) return;
    const host = playerHostRef.current;
    if (!host) return;

    let disposed = false;
    let plyr: Plyr | null = null;
    let hls: Hls | null = null;
    let jassubInstance: JASSUB | null = null;
    const blobUrls: string[] = [];
    const abortController = new AbortController();

    const video = document.createElement('video');
    video.playsInline = true;
    video.preload = 'metadata';
    video.className = 'size-full object-contain';
    if (previewPoster) {
      video.poster = previewPoster;
    }
    host.replaceChildren(video);

    const destroyJassub = () => {
      if (jassubInstance) {
        const ref = jassubInstance;
        jassubInstance = null;
        void ref.destroy().catch(() => undefined);
      }
    };

    const syncAssRenderer = async (tracks: ExtractedSubtitleTrack[]) => {
      const assTracks = tracks.filter((t) => t.format === 'ass' && t.assContent);
      if (assTracks.length === 0) return;

      const textTrackList = video.textTracks;
      let matchedAssTrack: ExtractedSubtitleTrack | null = null;

      for (let i = 0; i < textTrackList.length; i++) {
        const tt = textTrackList[i];
        if (tt.mode === 'showing' || tt.mode === 'hidden') {
          const found = assTracks.find((a) => a.label === tt.label);
          if (found) {
            matchedAssTrack = found;
            // Suppress native text rendering when JASSUB renders styled ASS on canvas
            tt.mode = 'hidden';
            break;
          }
        }
      }

      const captionsActive =
        (plyr as unknown as { captions?: { active?: boolean } }).captions?.active ?? false;
      if (!matchedAssTrack || !matchedAssTrack.assContent || !captionsActive) {
        destroyJassub();
        return;
      }

      destroyJassub();
      try {
        const { default: JASSUBClass } = await import('jassub');
        if (disposed) return;
        jassubInstance = new JASSUBClass({
          video,
          subContent: matchedAssTrack.assContent,
        });
      } catch {
        // Fallback silently to WebVTT cues if WebAssembly/Worker cannot start
      }
    };

    const mountPlyr = (extraOptions?: Plyr.Options, extractedTracks: ExtractedSubtitleTrack[] = []) => {
      if (disposed) return;
      const hasIndonesian = extractedTracks.some((t) => t.isIndonesian);

      plyr = new Plyr(video, {
        autoplay: true,
        ratio: '16:9',
        controls: BASE_PLYR_CONTROLS,
        captions: {
          active: hasIndonesian,
          language: hasIndonesian ? 'id' : 'auto',
          update: true,
        },
        ...extraOptions,
      });

      if (extractedTracks.some((t) => t.format === 'ass')) {
        const handleCaptionChange = () => {
          void syncAssRenderer(extractedTracks);
        };
        plyr.on('captionsenabled', handleCaptionChange);
        plyr.on('captionsdisabled', handleCaptionChange);
        plyr.on('languagechange', handleCaptionChange);
        void syncAssRenderer(extractedTracks);
      }

      void Promise.resolve(plyr.play()).catch(() => undefined);
    };

    const handleVideoError = () => {
      if (!disposed) {
        setPlayerError(
          'Video tidak dapat dimuat di pemutar web (periksa format, CORS, atau coba buka tautan langsung).'
        );
      }
    };

    const handlePlaying = () => {
      if (!disposed) {
        setPlayerError(null);
      }
    };

    video.addEventListener('playing', handlePlaying);

    if (kind.type === 'html5') {
      video.addEventListener('error', handleVideoError);

      void (async () => {
        // Inspect embedded softsub tracks via HTTP Range Request (with 4s timeout)
        const timeoutId = window.setTimeout(() => abortController.abort(), 4000);
        const extracted = await extractEmbeddedSubtitlesFromUrl(url, abortController.signal).catch(
          () => [] as ExtractedSubtitleTrack[]
        );
        window.clearTimeout(timeoutId);
        if (disposed) return;

        let defaultAssigned = false;
        for (const sub of extracted) {
          const trackEl = document.createElement('track');
          trackEl.kind = 'subtitles';
          trackEl.label = sub.label;
          trackEl.srclang = sub.srclang;
          const blobUrl = URL.createObjectURL(new Blob([sub.vttContent], { type: 'text/vtt' }));
          blobUrls.push(blobUrl);
          trackEl.src = blobUrl;

          if (sub.isIndonesian && !defaultAssigned) {
            trackEl.default = true;
            defaultAssigned = true;
          }
          video.appendChild(trackEl);
        }

        video.src = url;
        mountPlyr(undefined, extracted);
      })();
    } else if (Hls.isSupported()) {
      hls = new Hls({ enableWorker: true });
      hls.loadSource(url);
      hls.attachMedia(video);

      hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, (_evt, data) => {
        if (disposed || !hls) return;
        let indoTrackIdx = -1;
        data.subtitleTracks.forEach((t, idx) => {
          const meta = formatSubtitleTrackLabel(t.lang, t.name, idx);
          t.name = meta.label;
          if (meta.isIndonesian && indoTrackIdx === -1) {
            indoTrackIdx = idx;
          }
        });
        if (indoTrackIdx >= 0) {
          hls.subtitleTrack = indoTrackIdx;
          hls.subtitleDisplay = true;
        }
      });

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (disposed || !hls) return;
        setPlayerError(null);

        const heights = Array.from(
          new Set(hls.levels.map((level) => level.height).filter((h) => h > 0))
        ).sort((a, b) => b - a);

        const activeHls = hls;
        let indoHlsIdx = -1;
        activeHls.subtitleTracks.forEach((t, idx) => {
          const meta = formatSubtitleTrackLabel(t.lang, t.name, idx);
          t.name = meta.label;
          if (meta.isIndonesian && indoHlsIdx === -1) {
            indoHlsIdx = idx;
          }
        });
        if (indoHlsIdx >= 0) {
          activeHls.subtitleTrack = indoHlsIdx;
          activeHls.subtitleDisplay = true;
        }

        const qualityOptions: Plyr.Options | undefined =
          heights.length > 0
            ? {
                quality: {
                  default: 0,
                  forced: true,
                  options: [0, ...heights],
                  onChange: (newQuality: number) => {
                    if (newQuality === 0) {
                      activeHls.currentLevel = -1;
                      return;
                    }
                    activeHls.levels.forEach((level, levelIndex) => {
                      if (level.height === newQuality) {
                        activeHls.currentLevel = levelIndex;
                      }
                    });
                  },
                },
                i18n: {
                  qualityLabel: { 0: 'Auto' },
                },
                captions: {
                  active: indoHlsIdx >= 0,
                  language: indoHlsIdx >= 0 ? 'id' : 'auto',
                  update: true,
                },
              }
            : {
                captions: {
                  active: indoHlsIdx >= 0,
                  language: indoHlsIdx >= 0 ? 'id' : 'auto',
                  update: true,
                },
              };

        mountPlyr(qualityOptions);
      });

      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (data.fatal && !disposed) {
          setPlayerError('Stream HLS tidak dapat dimuat (periksa CORS atau tautan sumber).');
        }
      });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.addEventListener('error', handleVideoError);
      video.src = url;
      mountPlyr();
    } else {
      queueMicrotask(() => {
        if (!disposed) {
          setPlayerError('Browser ini tidak mendukung pemutaran HLS.');
        }
      });
    }

    return () => {
      disposed = true;
      abortController.abort();
      destroyJassub();
      video.removeEventListener('playing', handlePlaying);
      video.removeEventListener('error', handleVideoError);
      plyr?.destroy();
      hls?.destroy();
      for (const blobUrl of blobUrls) {
        URL.revokeObjectURL(blobUrl);
      }
      video.pause();
      video.removeAttribute('src');
      video.load();
      host.replaceChildren();
    };
  }, [activated, kind.type, previewPoster, url]);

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
          <div className="flex size-16 items-center justify-center rounded-full border border-white/25 bg-black/65 text-white transition-transform duration-300 group-hover:scale-110 group-hover:bg-indigo-500 sm:size-20">
            <Play className="ml-1 size-7 fill-current sm:size-8" />
          </div>
          <span className="rounded-full border border-white/15 bg-black/75 px-3.5 py-1 text-xs font-medium text-zinc-100">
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

  // Clean Vimeo embed
  if (kind.type === 'vimeo') {
    const embedSrc = `https://player.vimeo.com/video/${kind.id}?autoplay=1`;
    return (
      <div className="aspect-video w-full overflow-hidden rounded-xl border border-white/10 bg-black shadow-2xl">
        <iframe
          src={embedSrc}
          title={title || 'Vimeo Video Player'}
          className="size-full border-0"
          allow="autoplay; fullscreen; picture-in-picture"
          allowFullScreen
          referrerPolicy="no-referrer"
        />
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
    <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-white/10 bg-black shadow-2xl">
      <div ref={playerHostRef} className="size-full" />
      {playerError ? (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/85 p-4 text-center text-sm text-zinc-300">
          <AlertCircle className="size-6 text-rose-400" />
          <p className="max-w-md">{playerError}</p>
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium text-white glass-pill hover:border-indigo-400/60"
          >
            Buka Video Langsung
            <ExternalLink className="size-3.5" />
          </a>
        </div>
      ) : null}
    </div>
  );
}
