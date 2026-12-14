import type Hls from 'hls.js';
import type JASSUB from 'jassub';
import { AlertCircle, ExternalLink, Loader2, Play } from 'lucide-react';
import type Plyr from 'plyr';
import 'plyr/dist/plyr.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PosterImage } from '@/components/PosterImage';
import type { ExtractedSubtitleTrack } from '@/lib/subtitles';
import { formatWatchTimestamp } from '@/lib/utils';

function warmPlayerChunks(type: 'hls' | 'html5' | 'youtube' | 'vimeo' | 'iframe'): void {
  if (type === 'html5') {
    void import('plyr');
    void import('@/lib/subtitles');
  } else if (type === 'hls') {
    void import('plyr');
    void import('hls.js');
    void import('@/lib/subtitles');
  }
}

interface VideoPlayerProps {
  url: string;
  poster?: string | null;
  posterTitleLogoUrl?: string | null;
  showPosterTitleOverlay?: boolean;
  title?: string;
  initialTimeSeconds?: number;
  onProgress?: (positionSeconds: number, durationSeconds: number | null) => void;
}

const BASE_PLYR_CONTROLS = [
  'play-large',
  'play',
  'progress',
  'current-time',
  'duration',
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

export function VideoPlayer({
  url,
  poster,
  posterTitleLogoUrl,
  showPosterTitleOverlay = false,
  title,
  initialTimeSeconds = 0,
  onProgress,
}: VideoPlayerProps) {
  return (
    <VideoPlayerInner
      key={url}
      url={url}
      poster={poster}
      posterTitleLogoUrl={posterTitleLogoUrl}
      showPosterTitleOverlay={showPosterTitleOverlay}
      title={title}
      initialTimeSeconds={initialTimeSeconds}
      onProgress={onProgress}
    />
  );
}

function VideoPlayerInner({
  url,
  poster,
  posterTitleLogoUrl,
  showPosterTitleOverlay = false,
  title,
  initialTimeSeconds = 0,
  onProgress,
}: VideoPlayerProps) {
  const playerHostRef = useRef<HTMLDivElement | null>(null);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [logoError, setLogoError] = useState(false);
  const [activated, setActivated] = useState(false);
  const [engineLoading, setEngineLoading] = useState(false);
  const [activationStartSeconds, setActivationStartSeconds] = useState(0);

  const onProgressRef = useRef(onProgress);
  useEffect(() => {
    onProgressRef.current = onProgress;
  }, [onProgress]);

  const initialSeekRef = useRef(Math.max(0, Math.floor(initialTimeSeconds || 0)));
  useEffect(() => {
    if (!activated) {
      initialSeekRef.current = Math.max(0, Math.floor(initialTimeSeconds || 0));
    }
  }, [activated, initialTimeSeconds]);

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

    const mountPlyr = (
      PlyrCtor: typeof Plyr,
      extraOptions?: Plyr.Options,
      defaultLang = 'id',
      hasSubtitles = false
    ) => {
      if (disposed) return;
      plyr = new PlyrCtor(video, {
        autoplay: true,
        ratio: '16:9',
        invertTime: false,
        controls: BASE_PLYR_CONTROLS,
        captions: {
          active: hasSubtitles,
          language: defaultLang,
          update: true,
        },
        ...extraOptions,
      });
      void Promise.resolve(plyr.play()).catch(() => undefined);
    };

    const attachExtractedTracksToPlayer = (tracks: ExtractedSubtitleTrack[]) => {
      if (disposed || tracks.length === 0) {
        return {
          trackMap: new Map<string, HTMLTrackElement>(),
          enqueueCue: (
            _trackId: string,
            _cue: { startSec: number; endSec: number; text: string }
          ) => undefined,
          getActiveTrackId: () => null as string | null,
        };
      }

      const defaultTrack = tracks.find((t) => t.isDefault) ?? null;
      const trackMap = new Map<string, HTMLTrackElement>();
      const trackLoaded = new Map<string, boolean>();
      const pendingCues = new Map<string, { startSec: number; endSec: number; text: string }[]>();
      const seenCueKeys = new Map<string, Set<string>>();
      for (const sub of tracks) {
        seenCueKeys.set(sub.id, new Set(sub.initialCueKeys));
      }

      const flushPendingCues = (trackId: string) => {
        if (disposed) return;
        const trackEl = trackMap.get(trackId);
        const textTrack = trackEl?.track;
        if (!textTrack || typeof window.VTTCue === 'undefined') return;
        const queued = pendingCues.get(trackId);
        if (!queued || queued.length === 0) return;
        pendingCues.set(trackId, []);

        let addedCurrent = false;
        const now = video.currentTime || 0;
        for (const cue of queued) {
          try {
            textTrack.addCue(new window.VTTCue(cue.startSec, cue.endSec, cue.text));
            if (cue.startSec <= now + 0.25 && now <= cue.endSec + 0.25) {
              addedCurrent = true;
            }
          } catch {
            // Ignore malformed cue range
          }
        }

        if (addedCurrent && textTrack.mode !== 'disabled') {
          try {
            textTrack.dispatchEvent(new Event('cuechange'));
          } catch {
            // Ignore if browser forbids synthetic cuechange
          }
        }
      };

      const enqueueCue = (
        trackId: string,
        cue: { startSec: number; endSec: number; text: string }
      ) => {
        if (disposed || typeof window.VTTCue === 'undefined') return;
        const key = `${cue.startSec.toFixed(3)}:${cue.endSec.toFixed(3)}:${cue.text}`;
        const seen = seenCueKeys.get(trackId);
        if (seen?.has(key)) return;
        seen?.add(key);

        const trackEl = trackMap.get(trackId);
        const textTrack = trackEl?.track;
        if (!trackEl || !textTrack) return;

        // Wait until the <track src="blob:..."> finishes loading so blob parsing never races addCue()
        if (!trackLoaded.get(trackId) && trackEl.readyState < 2) {
          const list = pendingCues.get(trackId) ?? [];
          list.push(cue);
          pendingCues.set(trackId, list);
          return;
        }

        try {
          textTrack.addCue(new window.VTTCue(cue.startSec, cue.endSec, cue.text));
          const now = video.currentTime || 0;
          if (
            textTrack.mode !== 'disabled' &&
            cue.startSec <= now + 0.25 &&
            now <= cue.endSec + 0.25
          ) {
            textTrack.dispatchEvent(new Event('cuechange'));
          }
        } catch {
          // Ignore malformed cue range
        }
      };

      // Set target default language/active state before appending <track> so addtrack update matches immediately
      const plyrAny = plyr as unknown as {
        language?: string;
        currentTrack?: number;
        captions?: {
          active?: boolean;
          language?: string;
          currentTrack?: number;
          toggled?: boolean;
        };
        toggleCaptions: (input?: boolean) => void;
      } | null;
      if (plyrAny?.captions) {
        plyrAny.captions.active = Boolean(defaultTrack);
        plyrAny.captions.language = defaultTrack ? defaultTrack.srclang : 'id';
      }

      for (const sub of tracks) {
        const trackEl = document.createElement('track');
        trackEl.kind = 'subtitles';
        trackEl.label = sub.label;
        trackEl.srclang = sub.srclang;
        const blobUrl = URL.createObjectURL(new Blob([sub.vttContent], { type: 'text/vtt' }));
        blobUrls.push(blobUrl);
        trackEl.src = blobUrl;
        if (defaultTrack && sub.id === defaultTrack.id) {
          trackEl.default = true;
        }
        trackLoaded.set(sub.id, false);
        trackEl.addEventListener('load', () => {
          trackLoaded.set(sub.id, true);
          flushPendingCues(sub.id);
          if (trackEl.track && trackEl.track.mode !== 'disabled') {
            try {
              trackEl.track.dispatchEvent(new Event('cuechange'));
            } catch {
              // Ignore
            }
          }
        });
        trackEl.addEventListener('error', () => {
          trackLoaded.set(sub.id, true);
          flushPendingCues(sub.id);
        });
        video.appendChild(trackEl);
        trackMap.set(sub.id, trackEl);
      }

      // Activate default subtitle track cleanly WITHOUT assigning plyr.currentTrack
      // (Plyr's currentTrack setter calls captions.setup() which resets toggled state & re-reads localStorage)
      if (plyr && plyrAny) {
        const flushVisibleTracks = () => {
          if (disposed) return;
          for (const sub of tracks) {
            const el = trackMap.get(sub.id);
            if (el?.track && el.track.mode !== 'disabled') {
              if (el.readyState >= 2 || el.readyState === 0) {
                trackLoaded.set(sub.id, true);
                flushPendingCues(sub.id);
              }
              try {
                el.track.dispatchEvent(new Event('cuechange'));
              } catch {
                // Ignore
              }
            }
          }
        };

        if (defaultTrack) {
          const ensureDefaultTrackActive = () => {
            if (disposed || !plyr) return;
            plyrAny.language = defaultTrack.srclang;
            plyrAny.toggleCaptions(true);
            const defaultEl = trackMap.get(defaultTrack.id);
            if (defaultEl?.track && defaultEl.track.mode === 'disabled') {
              defaultEl.track.mode = 'hidden';
            }
            if (defaultEl && defaultEl.readyState >= 2) {
              trackLoaded.set(defaultTrack.id, true);
              flushPendingCues(defaultTrack.id);
            }
          };

          window.setTimeout(ensureDefaultTrackActive, 60);
          // Fallback flush in case the browser loaded the blob synchronously without firing 'load'
          window.setTimeout(() => {
            if (disposed) return;
            const defaultEl = trackMap.get(defaultTrack.id);
            if (defaultEl?.track && defaultEl.track.mode === 'disabled') {
              defaultEl.track.mode = 'hidden';
            }
            if (defaultEl && (defaultEl.readyState >= 2 || defaultEl.readyState === 0)) {
              trackLoaded.set(defaultTrack.id, true);
              flushPendingCues(defaultTrack.id);
            }
          }, 400);
        } else {
          // Keep subtitles whose language metadata wasn't detected (e.g. Track 1, Track 2) optional and disabled by default
          const keepOptionalTracksDisabledInitially = () => {
            if (disposed || !plyr) return;
            if (plyrAny.captions?.toggled) {
              plyrAny.toggleCaptions(false);
            }
            for (const sub of tracks) {
              const el = trackMap.get(sub.id);
              if (el?.track) {
                el.track.mode = 'disabled';
              }
            }
          };

          keepOptionalTracksDisabledInitially();
          window.setTimeout(() => {
            if (disposed || !plyr) return;
            if (!plyrAny.captions?.active) {
              keepOptionalTracksDisabledInitially();
            }
          }, 60);
        }

        plyr.on('languagechange', () => {
          window.setTimeout(flushVisibleTracks, 20);
        });
        plyr.on('captionsenabled', () => {
          window.setTimeout(flushVisibleTracks, 20);
        });
      }

      if (tracks.some((t) => t.format === 'ass') && plyr) {
        const handleCaptionChange = () => {
          window.setTimeout(() => {
            if (!disposed) {
              void syncAssRenderer(tracks);
            }
          }, 20);
        };
        plyr.on('captionsenabled', handleCaptionChange);
        plyr.on('captionsdisabled', handleCaptionChange);
        plyr.on('languagechange', handleCaptionChange);
        void syncAssRenderer(tracks);
      }

      const getActiveTrackId = () => {
        for (const sub of tracks) {
          const el = trackMap.get(sub.id);
          if (el?.track && el.track.mode !== 'disabled') {
            return sub.id;
          }
        }
        return defaultTrack?.id ?? tracks[0]?.id ?? null;
      };

      return { trackMap, enqueueCue, getActiveTrackId };
    };

    const isMkv = /\.mkv(\?.*)?$/i.test(url);
    let retriedWebmFallback = false;

    const handleVideoError = () => {
      if (disposed) return;

      // On browsers that reject video/x-matroska MIME but allow WebM/Matroska demuxing, retry once with video/webm
      if (isMkv && !retriedWebmFallback && video.canPlayType('video/webm') !== '') {
        retriedWebmFallback = true;
        video.removeAttribute('src');
        const sourceEl = document.createElement('source');
        sourceEl.src = url;
        sourceEl.type = 'video/webm';
        video.appendChild(sourceEl);
        video.load();
        void Promise.resolve(plyr?.play()).catch(() => undefined);
        return;
      }

      const errCode = video.error?.code;
      if (isMkv && (errCode === 4 || errCode === 3)) {
        setPlayerError(
          'Browser atau perangkat ini tidak mendukung pemutaran file .mkv secara langsung. Pilih Server cadangan (.mp4 / .m3u8) bila tersedia, gunakan Chrome/Edge Desktop, atau buka tautan video langsung di pemutar eksternal (VLC / MX Player).'
        );
        return;
      }
      if (errCode === 3) {
        setPlayerError(
          'Codec video/audio pada sumber ini tidak didukung oleh decoder browser (mis. HEVC/AC3/DTS). Coba Server lain atau buka tautan video langsung.'
        );
        return;
      }
      if (errCode === 2) {
        setPlayerError(
          'Gagal mengunduh stream video karena gangguan jaringan atau tautan sumber kedaluwarsa.'
        );
        return;
      }

      setPlayerError(
        'Video tidak dapat dimuat di pemutar web (periksa format, CORS, atau coba buka tautan langsung).'
      );
    };

    const handlePlaying = () => {
      if (!disposed) {
        setPlayerError(null);
      }
    };

    let initialSeekApplied = false;
    const targetInitialSeek = initialSeekRef.current;
    let lastReportedAt = 0;
    let lastReportedPos = -1;

    const emitProgress = (force = false) => {
      if (!onProgressRef.current) return;
      const nowMs = Date.now();
      if (!force && nowMs - lastReportedAt < 5000) return;

      const rawCurrent = Number.isFinite(video.currentTime) ? Math.floor(video.currentTime) : 0;
      const pos = !initialSeekApplied && targetInitialSeek > 0 ? targetInitialSeek : rawCurrent;
      const dur =
        Number.isFinite(video.duration) && video.duration > 0 ? Math.floor(video.duration) : null;

      if (!force && pos === lastReportedPos) return;
      lastReportedAt = nowMs;
      lastReportedPos = pos;
      onProgressRef.current(pos, dur);
    };

    const applyInitialSeekIfReady = () => {
      if (initialSeekApplied || targetInitialSeek <= 0) {
        initialSeekApplied = true;
        return;
      }
      if (video.readyState >= 1) {
        const maxSeek =
          Number.isFinite(video.duration) && video.duration > 5
            ? Math.max(0, Math.floor(video.duration) - 2)
            : targetInitialSeek;
        const nextTime = Math.min(targetInitialSeek, maxSeek);
        if (nextTime > 0) {
          try {
            video.currentTime = nextTime;
          } catch {
            // Ignore seek failure before buffer ready
          }
        }
        initialSeekApplied = true;
      }
    };

    const handleTimeUpdate = () => emitProgress(false);
    const handlePauseOrSeek = () => emitProgress(true);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        emitProgress(true);
      }
    };

    video.addEventListener('playing', handlePlaying);
    video.addEventListener('loadedmetadata', applyInitialSeekIfReady);
    video.addEventListener('canplay', applyInitialSeekIfReady);
    video.addEventListener('timeupdate', handleTimeUpdate);
    video.addEventListener('pause', handlePauseOrSeek);
    video.addEventListener('seeked', handlePauseOrSeek);
    video.addEventListener('ended', handlePauseOrSeek);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePauseOrSeek);
    emitProgress(true);

    setEngineLoading(true);

    void (async () => {
      try {
        if (kind.type === 'html5') {
          const { default: PlyrClass } = await import('plyr');
          if (disposed) return;
          setEngineLoading(false);

          video.addEventListener('error', handleVideoError);
          if (
            isMkv &&
            !video.canPlayType('video/x-matroska') &&
            video.canPlayType('video/webm') !== ''
          ) {
            retriedWebmFallback = true;
            const sourceEl = document.createElement('source');
            sourceEl.src = url;
            sourceEl.type = 'video/webm';
            video.appendChild(sourceEl);
          } else {
            video.src = url;
          }
          // Mount Plyr immediately so playback starts without delay, then attach softsubs as moov/Tracks finishes
          mountPlyr(PlyrClass, undefined, 'id', false);

          const { startEmbeddedSubtitleExtraction } = await import('@/lib/subtitles');
          if (disposed) return;
          const session = await startEmbeddedSubtitleExtraction(url, abortController.signal).catch(
            () => null
          );
          if (disposed || !session || session.tracks.length === 0) return;

          const { enqueueCue, getActiveTrackId } = attachExtractedTracksToPlayer(session.tracks);

          // Stream remaining subtitle cues across the full video duration into TextTrack
          void session.startBackgroundLoading(
            (trackId, cue) => {
              enqueueCue(trackId, cue);
            },
            () => video.currentTime || 0,
            () => getActiveTrackId()
          );
          return;
        }

        const [{ default: PlyrClass }, { default: HlsClass }, subtitleHelpers] = await Promise.all([
          import('plyr'),
          import('hls.js'),
          import('@/lib/subtitles'),
        ]);
        if (disposed) return;
        setEngineLoading(false);

        const { formatSubtitleTrackLabel, hasDetectedSubtitleLanguage } = subtitleHelpers;

        if (HlsClass.isSupported()) {
          hls = new HlsClass({ enableWorker: true });
          hls.loadSource(url);
          hls.attachMedia(video);

          const resolveDefaultHlsTrack = (activeHls: Hls): { idx: number; lang: string } => {
            let indoIdx = -1;
            let firstDetectedIdx = -1;
            let firstDetectedLang = 'id';
            activeHls.subtitleTracks.forEach((t, idx) => {
              const meta = formatSubtitleTrackLabel(t.lang, t.name, idx);
              t.name = meta.label;
              if (meta.isIndonesian && indoIdx === -1) {
                indoIdx = idx;
              }
              if (firstDetectedIdx === -1 && hasDetectedSubtitleLanguage(meta)) {
                firstDetectedIdx = idx;
                firstDetectedLang = meta.srclang;
              }
            });
            if (indoIdx >= 0) {
              return { idx: indoIdx, lang: 'id' };
            }
            if (firstDetectedIdx >= 0) {
              return { idx: firstDetectedIdx, lang: firstDetectedLang };
            }
            return { idx: -1, lang: 'id' };
          };

          const ensureHlsUndetectedCaptionsOff = (force = false) => {
            if (!plyr) return;
            const plyrAny = plyr as unknown as {
              captions?: { active?: boolean; language?: string; toggled?: boolean };
              toggleCaptions?: (input?: boolean) => void;
            };
            if (plyrAny.captions && (force || !plyrAny.captions.active)) {
              plyrAny.captions.active = false;
              plyrAny.captions.language = 'id';
              if (plyrAny.captions.toggled) {
                plyrAny.toggleCaptions?.(false);
              }
            }
          };

          hls.on(HlsClass.Events.SUBTITLE_TRACKS_UPDATED, () => {
            if (disposed || !hls) return;
            const resolved = resolveDefaultHlsTrack(hls);
            if (resolved.idx >= 0) {
              hls.subtitleTrack = resolved.idx;
              hls.subtitleDisplay = true;
            } else {
              hls.subtitleTrack = -1;
              hls.subtitleDisplay = false;
              ensureHlsUndetectedCaptionsOff(false);
            }
          });

          hls.on(HlsClass.Events.MANIFEST_PARSED, () => {
            if (disposed || !hls) return;
            setPlayerError(null);

            const heights = Array.from(
              new Set(hls.levels.map((level) => level.height).filter((h) => h > 0))
            ).sort((a, b) => b - a);

            const activeHls = hls;
            const resolved = resolveDefaultHlsTrack(activeHls);
            if (resolved.idx >= 0) {
              activeHls.subtitleTrack = resolved.idx;
              activeHls.subtitleDisplay = true;
            } else {
              activeHls.subtitleTrack = -1;
              activeHls.subtitleDisplay = false;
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
                  }
                : undefined;

            mountPlyr(PlyrClass, qualityOptions, resolved.lang, resolved.idx >= 0);
            if (resolved.idx < 0) {
              ensureHlsUndetectedCaptionsOff(true);
            }
          });

          hls.on(HlsClass.Events.ERROR, (_evt, data) => {
            if (data.fatal && !disposed) {
              setPlayerError('Stream HLS tidak dapat dimuat (periksa CORS atau tautan sumber).');
            }
          });
        } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
          video.addEventListener('error', handleVideoError);
          video.src = url;
          mountPlyr(PlyrClass);
        } else if (!disposed) {
          setPlayerError('Browser ini tidak mendukung pemutaran HLS.');
        }
      } catch {
        if (!disposed) {
          setEngineLoading(false);
          setPlayerError('Gagal memuat modul pemutar video. Silakan muat ulang halaman.');
        }
      }
    })();

    return () => {
      emitProgress(true);
      disposed = true;
      abortController.abort();
      destroyJassub();
      video.removeEventListener('playing', handlePlaying);
      video.removeEventListener('loadedmetadata', applyInitialSeekIfReady);
      video.removeEventListener('canplay', applyInitialSeekIfReady);
      video.removeEventListener('timeupdate', handleTimeUpdate);
      video.removeEventListener('pause', handlePauseOrSeek);
      video.removeEventListener('seeked', handlePauseOrSeek);
      video.removeEventListener('ended', handlePauseOrSeek);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePauseOrSeek);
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

  // Track elapsed / YouTube postMessage progress for embedded players (YouTube / Vimeo / iframe)
  useEffect(() => {
    if (!activated || kind.type === 'html5' || kind.type === 'hls') return;

    let currentSec = initialSeekRef.current;
    let durationSec: number | null = null;
    let lastKnownUpdateAt = Date.now();
    let hasPlayerApiTimestamp = false;

    onProgressRef.current?.(currentSec, durationSec);

    const handleMessage = (event: MessageEvent) => {
      if (kind.type !== 'youtube' || typeof event.data !== 'string') return;
      if (!event.origin.includes('youtube')) return;
      try {
        const msg = JSON.parse(event.data) as {
          event?: string;
          info?: { currentTime?: number; duration?: number };
        };
        if (msg.event === 'infoDelivery' && msg.info) {
          if (typeof msg.info.currentTime === 'number' && Number.isFinite(msg.info.currentTime)) {
            currentSec = Math.max(0, Math.floor(msg.info.currentTime));
            hasPlayerApiTimestamp = true;
          }
          if (
            typeof msg.info.duration === 'number' &&
            Number.isFinite(msg.info.duration) &&
            msg.info.duration > 0
          ) {
            durationSec = Math.floor(msg.info.duration);
          }
        }
      } catch {
        // Ignore unrelated postMessages
      }
    };

    const timerId = window.setInterval(() => {
      const now = Date.now();
      if (!hasPlayerApiTimestamp && document.visibilityState === 'visible') {
        currentSec += Math.max(1, Math.round((now - lastKnownUpdateAt) / 1000));
      }
      lastKnownUpdateAt = now;
      onProgressRef.current?.(currentSec, durationSec);
    }, 5000);

    const flush = () => {
      const now = Date.now();
      if (!hasPlayerApiTimestamp && document.visibilityState === 'visible') {
        currentSec += Math.max(0, Math.round((now - lastKnownUpdateAt) / 1000));
      }
      lastKnownUpdateAt = now;
      onProgressRef.current?.(currentSec, durationSec);
    };

    window.addEventListener('message', handleMessage);
    window.addEventListener('pagehide', flush);

    return () => {
      flush();
      window.clearInterval(timerId);
      window.removeEventListener('message', handleMessage);
      window.removeEventListener('pagehide', flush);
    };
  }, [activated, kind.type]);

  // Lite Facade Preview before mounting video player / YouTube iframe
  if (!activated) {
    const resumeSeconds = Math.max(0, Math.floor(initialTimeSeconds || 0));
    return (
      <button
        type="button"
        onPointerEnter={() => warmPlayerChunks(kind.type)}
        onFocus={() => warmPlayerChunks(kind.type)}
        onClick={() => {
          setActivationStartSeconds(resumeSeconds);
          setActivated(true);
        }}
        aria-label={`Putar ${title || 'video'}`}
        className="group relative aspect-video w-full cursor-pointer overflow-hidden rounded-xl border border-line-strong bg-background text-left shadow-2xl transition-colors duration-200 hover:border-primary/60 focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:outline-none"
      >
        <PosterImage
          src={previewPoster}
          alt={title || 'Pratinjau Video'}
          className="transition-transform duration-500 group-hover:scale-103"
        />
        <div className="absolute inset-0 bg-linear-to-t from-background/85 via-background/35 to-background/25 transition-colors group-hover:via-background/20" />

        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4">
          <div className="flex size-16 items-center justify-center rounded-full border border-indigo-400/40 bg-primary-strong/92 text-white shadow-[0_8px_28px_rgba(38,99,235,0.52)] transition-all duration-200 group-hover:scale-110 group-hover:bg-primary group-hover:shadow-[0_10px_34px_rgba(59,131,246,0.68)] group-active:scale-95 sm:size-20">
            <Play className="ml-1 size-7 fill-current sm:size-8" />
          </div>
          <span className="rounded-lg border border-line-strong bg-card/85 px-3.5 py-1 text-xs font-medium text-zinc-100 backdrop-blur-md">
            {resumeSeconds > 0
              ? `Lanjutkan dari ${formatWatchTimestamp(resumeSeconds)}`
              : 'Putar Video'}
          </span>
        </div>

        {/* Official TMDB poster title logo overlay for textless (no-language) backdrops */}
        {showPosterTitleOverlay ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-end p-4 sm:p-6">
            {posterTitleLogoUrl && !logoError ? (
              <img
                src={posterTitleLogoUrl}
                alt={title || ''}
                onError={() => setLogoError(true)}
                className="max-h-10 w-auto max-w-[56%] object-contain object-left drop-shadow-[0_4px_18px_rgba(0,0,0,0.9)] sm:max-h-16 md:max-h-20"
              />
            ) : title ? (
              <span className="line-clamp-1 max-w-[72%] text-base font-semibold tracking-[-0.03em] text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.95)] sm:text-2xl">
                {title}
              </span>
            ) : null}
          </div>
        ) : null}
      </button>
    );
  }

  // Clean YouTube nocookie embed without overlapping Plyr controls
  if (kind.type === 'youtube') {
    const startParam = activationStartSeconds > 0 ? `&start=${activationStartSeconds}` : '';
    const embedSrc = `https://www.youtube-nocookie.com/embed/${kind.id}?autoplay=1&rel=0&modestbranding=1&playsinline=1&enablejsapi=1${startParam}`;
    return (
      <div className="aspect-video w-full overflow-hidden rounded-xl border border-line bg-black shadow-2xl">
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
      <div className="aspect-video w-full overflow-hidden rounded-xl border border-line bg-black shadow-2xl">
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
      <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-line bg-black shadow-2xl">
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
    <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-line bg-black shadow-2xl">
      <div ref={playerHostRef} className="size-full" />
      {engineLoading && !playerError ? (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/70">
          <Loader2 className="size-8 animate-spin text-primary" />
        </div>
      ) : null}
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
