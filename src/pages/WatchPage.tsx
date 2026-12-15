import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Bookmark,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Film,
  LayoutGrid,
  List,
  Play,
  RefreshCw,
  Server,
  Sparkles,
  Star,
  Tv,
  Users,
} from 'lucide-react';
import {
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { WatchDetailSkeleton } from '@/components/DetailSkeleton';
import { MediaCarousel } from '@/components/MediaCarousel';
import { PosterImage } from '@/components/PosterImage';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { VideoPlayer } from '@/components/VideoPlayer';
import {
  fetchAuthSession,
  fetchBookmarks,
  fetchPostBySlugOrId,
  fetchPostByTmdb,
  fetchPublicConfig,
  fetchPublicPosts,
  fetchWatchHistory,
  parseVideoServers,
  postRecordToCard,
  removeBookmark,
  saveBookmark,
  saveWatchHistory,
} from '@/lib/api';
import {
  clampEpisodePage,
  computeEpisodeScrollAdjustment,
  EPISODES_PER_PAGE,
  findPageForEpisode,
  getEpisodePageCount,
  getPagedEpisodes,
} from '@/lib/episodePagination';
import { buildVideoSourceContentUrl, buildWatchSeoConfig, usePageSeo } from '@/lib/seo';
import { fetchHeroSlideAssets, fetchMediaDetails, fetchTmdbSeasonEpisodes } from '@/lib/tmdb';
import { openAuthPrompt, showToast } from '@/lib/uiPrompt';
import { cn, formatFullDateTime } from '@/lib/utils';
import type { BookmarkItem, MediaType, WatchHistoryItem } from '@/types/media';

const MarkdownRenderer = lazy(() =>
  import('@/components/MarkdownRenderer').then((m) => ({ default: m.MarkdownRenderer }))
);

interface DisplayEpisode {
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  videoUrl: string | null;
  videoServers: string[];
  stillUrl: string | null;
  runtimeMinutes: number | null;
}

function formatIsoDuration(minutes: number | null | undefined): string {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes <= 0) {
    return 'PT0M0S';
  }
  const totalMinutes = Math.round(minutes);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours > 0) {
    return `PT${hours}H${mins}M0S`;
  }
  return `PT${mins}M0S`;
}

function toHighResThumbnailUrl(url: string | null | undefined): string {
  if (!url) return '';
  return url.replace(
    /^(https:\/\/image\.tmdb\.org\/t\/p\/)(?:w185|w342|w500)(\/.+)$/,
    '$1original$2'
  );
}

function toIsoUploadDate(
  cmsPublishedAt?: string | null,
  releaseDate?: string | null,
  releaseYear?: string | null
): string | null {
  for (const candidate of [cmsPublishedAt, releaseDate]) {
    if (candidate && candidate.trim()) {
      const parsed = new Date(candidate.trim());
      if (!Number.isNaN(parsed.getTime())) {
        return parsed.toISOString();
      }
    }
  }
  if (releaseYear && /^\d{4}$/.test(releaseYear.trim())) {
    return `${releaseYear.trim()}-01-01T00:00:00.000Z`;
  }
  return null;
}

function readInitialVideoSourceWorkerBase(): string {
  if (typeof document === 'undefined') return '';
  const el = document.getElementById('video-schema');
  const raw = el?.textContent?.trim();
  if (!raw) return '';
  try {
    const parsed = JSON.parse(raw) as { contentUrl?: unknown };
    if (typeof parsed.contentUrl !== 'string') return '';
    const parsedUrl = new URL(parsed.contentUrl);
    if (/^\/v\/(movie|tv)\//i.test(parsedUrl.pathname)) {
      return parsedUrl.origin;
    }
  } catch {
    // Ignore malformed JSON-LD
  }
  return '';
}

function EpisodeStepButton({
  disabled,
  onClick,
  ariaLabel,
  children,
}: {
  disabled: boolean;
  onClick: () => void;
  ariaLabel: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-label={ariaLabel}
      className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-line bg-card text-zinc-300 transition-colors hover:border-white/20 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
    >
      {children}
    </button>
  );
}

export function WatchPage() {
  const { mediaType: rawType, tmdbId: rawId } = useParams<{
    mediaType: string;
    tmdbId: string;
  }>();
  const mediaType: MediaType = rawType === 'tv' ? 'tv' : 'movie';
  const tmdbId = Number.parseInt(rawId || '0', 10);

  return <WatchPageInner key={`${mediaType}:${tmdbId}`} mediaType={mediaType} tmdbId={tmdbId} />;
}

function WatchPageInner({ mediaType, tmdbId }: { mediaType: MediaType; tmdbId: number }) {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const postSlug = searchParams.get('post');
  const seasonParam = Number.parseInt(searchParams.get('season') || '', 10);
  const epParam = Number.parseInt(searchParams.get('ep') || searchParams.get('episode') || '', 10);
  const serverParam = Number.parseInt(searchParams.get('server') || '', 10);
  const timeParam = Number.parseInt(searchParams.get('t') || '', 10);

  const [ssrVideoSourceWorkerUrl] = useState<string>(readInitialVideoSourceWorkerBase);
  const [selectedServerIndex, setSelectedServerIndex] = useState<number>(() =>
    Number.isInteger(serverParam) && serverParam > 1 ? serverParam - 1 : 0
  );
  const [serverMenuOpen, setServerMenuOpen] = useState(false);
  const [selectedSeason, setSelectedSeason] = useState<number | null>(null);
  const [activeEpisodeKey, setActiveEpisodeKey] = useState<string | null>(null);
  const [episodeViewMode, setEpisodeViewMode] = useState<'list' | 'grid'>('list');
  const [episodePageState, setEpisodePageState] = useState<{
    season: number;
    page: number;
  } | null>(null);
  const [bookmarkPending, setBookmarkPending] = useState(false);

  const episodeSectionRef = useRef<HTMLElement | null>(null);
  const serverMenuRef = useRef<HTMLDivElement | null>(null);
  const pendingEpisodeScrollRef = useRef(false);

  useEffect(() => {
    if (!serverMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (
        serverMenuRef.current &&
        event.target instanceof Node &&
        !serverMenuRef.current.contains(event.target)
      ) {
        setServerMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setServerMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [serverMenuOpen]);

  const authQuery = useQuery({
    queryKey: ['auth'],
    queryFn: fetchAuthSession,
    staleTime: 60_000,
    retry: false,
  });
  const isAuthenticated = Boolean(authQuery.data?.authenticated);

  const bookmarksQuery = useQuery({
    queryKey: ['bookmarks', isAuthenticated],
    queryFn: () => fetchBookmarks(isAuthenticated),
    enabled: isAuthenticated,
    staleTime: 30_000,
  });

  const historyQuery = useQuery({
    queryKey: ['watch-history', isAuthenticated],
    queryFn: () => fetchWatchHistory(isAuthenticated),
    staleTime: 30_000,
  });

  const isBookmarked = useMemo(
    () =>
      isAuthenticated &&
      (bookmarksQuery.data ?? []).some((b) => b.media_type === mediaType && b.tmdb_id === tmdbId),
    [isAuthenticated, bookmarksQuery.data, mediaType, tmdbId]
  );

  const savedHistoryItem = useMemo(
    () =>
      (historyQuery.data ?? []).find((h) => h.media_type === mediaType && h.tmdb_id === tmdbId) ??
      null,
    [historyQuery.data, mediaType, tmdbId]
  );

  const handleBack = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx;
    if (typeof idx === 'number' && idx > 0) {
      navigate(-1);
    } else {
      navigate(mediaType === 'tv' ? '/tv' : '/movies', { replace: true });
    }
  };

  const detailQuery = useQuery({
    queryKey: ['tmdb-detail', mediaType, tmdbId],
    queryFn: () => fetchMediaDetails(mediaType, tmdbId),
    enabled: Number.isInteger(tmdbId) && tmdbId > 0,
    staleTime: 30 * 60_000,
  });

  const cmsPostQuery = useQuery({
    queryKey: ['cms-post', postSlug || `${mediaType}-${tmdbId}`],
    queryFn: async () => {
      if (postSlug) {
        const bySlug = await fetchPostBySlugOrId(postSlug);
        if (bySlug) return bySlug;
      }
      return fetchPostByTmdb(mediaType, tmdbId);
    },
    enabled: Number.isInteger(tmdbId) && tmdbId > 0,
    staleTime: 60_000,
  });

  const appConfigQuery = useQuery({
    queryKey: ['app-config-detail'],
    queryFn: () => fetchPublicConfig(),
    staleTime: 60_000,
  });

  const detail = detailQuery.data?.detail;
  const cmsPost = cmsPostQuery.data;

  const availableSeasons = useMemo(() => {
    const set = new Set<number>();
    for (const ep of cmsPost?.episodes ?? []) {
      set.add(ep.season_number);
    }
    for (const s of detail?.seasons ?? []) {
      set.add(s.seasonNumber);
    }
    if (set.size === 0 && mediaType === 'tv') {
      set.add(1);
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [cmsPost?.episodes, detail?.seasons, mediaType]);

  const currentSeason =
    selectedSeason !== null && availableSeasons.includes(selectedSeason)
      ? selectedSeason
      : Number.isInteger(seasonParam) && availableSeasons.includes(seasonParam)
        ? seasonParam
        : savedHistoryItem?.season_number &&
            availableSeasons.includes(savedHistoryItem.season_number)
          ? savedHistoryItem.season_number
          : (availableSeasons[0] ?? 1);

  const seasonEpisodesQuery = useQuery({
    queryKey: ['tmdb-season', tmdbId, currentSeason],
    queryFn: () => fetchTmdbSeasonEpisodes(tmdbId, currentSeason),
    enabled: mediaType === 'tv' && Number.isInteger(tmdbId) && tmdbId > 0,
    staleTime: 60 * 60_000,
  });

  const displayEpisodes: DisplayEpisode[] = useMemo(() => {
    if (mediaType !== 'tv') return [];
    const cmsSeasonEps = (cmsPost?.episodes ?? []).filter(
      (ep) => ep.season_number === currentSeason
    );
    const tmdbSeasonEps = seasonEpisodesQuery.data ?? [];
    const tmdbByEpNum = new Map(tmdbSeasonEps.map((e) => [e.episodeNumber, e]));

    if (cmsSeasonEps.length > 0) {
      return cmsSeasonEps.map((ep) => {
        const meta = tmdbByEpNum.get(ep.episode_number);
        return {
          seasonNumber: ep.season_number,
          episodeNumber: ep.episode_number,
          title: ep.title || meta?.name || `Episode ${ep.episode_number}`,
          videoUrl: ep.video_url,
          videoServers: parseVideoServers(ep.video_servers),
          stillUrl: meta?.stillUrl ?? null,
          runtimeMinutes: meta?.runtimeMinutes ?? null,
        };
      });
    }

    return tmdbSeasonEps.map((ep) => ({
      seasonNumber: currentSeason,
      episodeNumber: ep.episodeNumber,
      title: ep.name,
      videoUrl: null,
      videoServers: [],
      stillUrl: ep.stillUrl,
      runtimeMinutes: ep.runtimeMinutes,
    }));
  }, [mediaType, cmsPost?.episodes, currentSeason, seasonEpisodesQuery.data]);

  const activeEpisode = useMemo(() => {
    if (displayEpisodes.length === 0) return null;
    if (activeEpisodeKey) {
      const found = displayEpisodes.find(
        (ep) => `${ep.seasonNumber}:${ep.episodeNumber}` === activeEpisodeKey
      );
      if (found) return found;
    }
    if (Number.isInteger(epParam) && epParam > 0) {
      const targetSeason =
        Number.isInteger(seasonParam) && seasonParam > 0 ? seasonParam : currentSeason;
      const fromUrl = displayEpisodes.find(
        (ep) => ep.seasonNumber === targetSeason && ep.episodeNumber === epParam
      );
      if (fromUrl) return fromUrl;
    }
    if (savedHistoryItem?.season_number && savedHistoryItem?.episode_number) {
      const fromHistory = displayEpisodes.find(
        (ep) =>
          ep.seasonNumber === savedHistoryItem.season_number &&
          ep.episodeNumber === savedHistoryItem.episode_number
      );
      if (fromHistory) return fromHistory;
    }
    return displayEpisodes.find((ep) => Boolean(ep.videoUrl)) ?? displayEpisodes[0];
  }, [displayEpisodes, activeEpisodeKey, seasonParam, epParam, currentSeason, savedHistoryItem]);

  const totalEpisodePages = getEpisodePageCount(displayEpisodes.length, EPISODES_PER_PAGE);
  const defaultEpisodePage = activeEpisode
    ? findPageForEpisode(
        displayEpisodes,
        activeEpisode.seasonNumber,
        activeEpisode.episodeNumber,
        EPISODES_PER_PAGE
      )
    : 1;
  const rawEpisodePage =
    episodePageState?.season === currentSeason ? episodePageState.page : defaultEpisodePage;
  const safeEpisodePage = clampEpisodePage(rawEpisodePage, totalEpisodePages);
  const pagedEpisodes = useMemo(
    () => getPagedEpisodes(displayEpisodes, safeEpisodePage, EPISODES_PER_PAGE),
    [displayEpisodes, safeEpisodePage]
  );

  const handleEpisodePageChange = (nextPage: number) => {
    const clamped = clampEpisodePage(nextPage, totalEpisodePages);
    if (clamped === safeEpisodePage) return;
    pendingEpisodeScrollRef.current = true;
    setEpisodePageState({ season: currentSeason, page: clamped });
  };

  useLayoutEffect(() => {
    if (!pendingEpisodeScrollRef.current) return;
    pendingEpisodeScrollRef.current = false;

    const sectionEl = episodeSectionRef.current;
    if (!sectionEl) return;

    const targetScrollY = computeEpisodeScrollAdjustment(
      sectionEl.getBoundingClientRect().top,
      window.scrollY,
      window.innerWidth
    );
    if (targetScrollY !== null) {
      window.scrollTo({ top: targetScrollY, left: window.scrollX, behavior: 'instant' });
    }
  }, [safeEpisodePage, currentSeason]);

  // Wait for both CMS post and TMDB detail so the watch page always renders complete metadata,
  // synopsis, cast, and recommendations in one shot without partial blank UI.
  const isInitialLoading = cmsPostQuery.isLoading || detailQuery.isLoading;
  const isDetailFallback = Boolean(detailQuery.data?.isFallback);

  const fallbackRecsQuery = useQuery({
    queryKey: ['watch-cms-recs', mediaType],
    queryFn: () => fetchPublicPosts({ page: 1, limit: 12, mediaType }),
    enabled: !isInitialLoading && (detail?.recommendations.length ?? 0) === 0,
    staleTime: 5 * 60_000,
  });

  const tmdbRecommendations = detail?.recommendations;
  const recommendationItems = useMemo(() => {
    if (tmdbRecommendations && tmdbRecommendations.length > 0) {
      return tmdbRecommendations.slice(0, 20);
    }
    return (fallbackRecsQuery.data?.items ?? [])
      .filter((p) => !(p.media_type === mediaType && p.tmdb_id === tmdbId))
      .map(postRecordToCard)
      .slice(0, 20);
  }, [tmdbRecommendations, fallbackRecsQuery.data, mediaType, tmdbId]);
  const displayTitle = cmsPost?.title || detail?.title || `TMDB #${tmdbId}`;
  const displayPoster = cmsPost?.thumbnail_url || detail?.posterUrl || '';
  const displayBackdrop = cmsPost?.backdrop_url || detail?.backdropUrl || displayPoster;
  const usingEpisodeStill = Boolean(!cmsPost?.backdrop_url && activeEpisode?.stillUrl);
  const playerHeroAssetsQuery = useQuery({
    queryKey: [
      'tmdb-hero-assets',
      mediaType,
      tmdbId,
      cmsPost?.backdrop_url || detail?.backdropUrl || '',
      detail?.originalLanguage || cmsPost?.original_language || '',
    ],
    queryFn: () =>
      fetchHeroSlideAssets({
        mediaType,
        tmdbId,
        savedBackdropUrl: cmsPost?.backdrop_url || detail?.backdropUrl || null,
        originalLanguage: detail?.originalLanguage || cmsPost?.original_language || null,
      }),
    enabled: !isInitialLoading && Number.isInteger(tmdbId) && tmdbId > 0 && !usingEpisodeStill,
    staleTime: 24 * 60 * 60_000,
  });
  const playerPoster = usingEpisodeStill
    ? activeEpisode?.stillUrl || displayBackdrop
    : cmsPost?.backdrop_url || playerHeroAssetsQuery.data?.backdropUrl || displayBackdrop;
  const showPlayerTitleOverlay =
    !usingEpisodeStill &&
    Boolean(playerHeroAssetsQuery.data && !playerHeroAssetsQuery.data.suppressTitleOverlay);
  const playerTitleLogoUrl = showPlayerTitleOverlay
    ? (playerHeroAssetsQuery.data?.logoUrl ?? null)
    : null;
  const displayRating = detail?.voteAverage ?? cmsPost?.vote_average ?? null;
  const displayYear = detail?.releaseYear || cmsPost?.release_year || null;
  const resolvedSeriesStatus = cmsPost?.series_status ?? detail?.seriesStatus ?? null;

  const serverList = useMemo(() => {
    if (!cmsPost) return [];
    const rawUrls =
      mediaType === 'tv' && activeEpisode?.videoUrl
        ? [activeEpisode.videoUrl, ...activeEpisode.videoServers]
        : [cmsPost.video_url, ...parseVideoServers(cmsPost.video_servers)];

    return rawUrls
      .map((u) => (typeof u === 'string' ? u.trim() : ''))
      .filter((u) => u.length > 0)
      .slice(0, 5)
      .map((u, idx) => ({
        label: `Server ${idx + 1}`,
        url: u,
      }));
  }, [cmsPost, mediaType, activeEpisode]);

  const safeServerIndex = Math.min(selectedServerIndex, Math.max(0, serverList.length - 1));
  const activeVideoUrl = cmsPost
    ? (serverList[safeServerIndex]?.url ?? '')
    : (detail?.trailerUrl ?? '');

  const readyForSchema = Number.isInteger(tmdbId) && tmdbId > 0 && !isInitialLoading;
  const activeRuntimeMinutes =
    mediaType === 'tv'
      ? (activeEpisode?.runtimeMinutes ?? detail?.runtimeMinutes ?? null)
      : (detail?.runtimeMinutes ?? null);
  const baseSchemaTitle = displayYear ? `${displayTitle} (${displayYear})` : displayTitle;
  const resolvedSlug = cmsPost?.slug || postSlug || null;
  const resolvedSeason = activeEpisode?.seasonNumber ?? currentSeason;
  const resolvedEpisode =
    activeEpisode?.episodeNumber ?? (Number.isInteger(epParam) && epParam > 0 ? epParam : 1);
  const schemaTitle =
    mediaType === 'tv'
      ? `${baseSchemaTitle} - S${resolvedSeason}E${resolvedEpisode}`
      : baseSchemaTitle;
  const schemaThumbnail = toHighResThumbnailUrl(displayBackdrop || displayPoster);
  const schemaUploadDate = toIsoUploadDate(cmsPost?.published_at, detail?.releaseDate, displayYear);
  const schemaDuration = formatIsoDuration(activeRuntimeMinutes);
  const videoSourceWorkerUrl =
    appConfigQuery.data?.video_source_worker_url || ssrVideoSourceWorkerUrl;
  const isVideoSourceConfigReady = Boolean(videoSourceWorkerUrl) || !appConfigQuery.isLoading;

  const syncEpisodeUrl = useCallback(
    (
      seasonNum: number,
      epNum: number,
      options?: { clearResume?: boolean; serverIndex?: number }
    ) => {
      if (mediaType !== 'tv') return;
      if (!Number.isInteger(seasonNum) || seasonNum <= 0) return;
      if (!Number.isInteger(epNum) || epNum <= 0) return;

      if (cmsPost?.slug && !postSlug) {
        queryClient.setQueryData(['cms-post', cmsPost.slug], cmsPost);
      }

      const next = new URLSearchParams(searchParams);
      const targetSlug = cmsPost?.slug || postSlug;
      if (targetSlug) {
        next.set('post', targetSlug);
      }
      next.set('season', String(seasonNum));
      next.set('ep', String(epNum));
      next.delete('episode');
      if (options?.clearResume) {
        next.delete('t');
      }
      if (options?.serverIndex !== undefined) {
        if (options.serverIndex > 0) {
          next.set('server', String(options.serverIndex + 1));
        } else {
          next.delete('server');
        }
      }

      if (next.toString() !== searchParams.toString()) {
        setSearchParams(next, { replace: true });
      }
    },
    [mediaType, cmsPost, postSlug, queryClient, searchParams, setSearchParams]
  );

  const syncServerUrl = useCallback(
    (serverIndex: number) => {
      const next = new URLSearchParams(searchParams);
      if (serverIndex > 0) {
        next.set('server', String(serverIndex + 1));
      } else {
        next.delete('server');
      }
      if (next.toString() !== searchParams.toString()) {
        setSearchParams(next, { replace: true });
      }
    },
    [searchParams, setSearchParams]
  );

  useEffect(() => {
    if (mediaType !== 'tv' || isInitialLoading || !activeEpisode) return;
    const urlSeason = Number.parseInt(searchParams.get('season') || '', 10);
    const urlEp = Number.parseInt(searchParams.get('ep') || '', 10);
    const hasLegacyEpisodeParam = searchParams.has('episode');
    if (
      urlSeason !== activeEpisode.seasonNumber ||
      urlEp !== activeEpisode.episodeNumber ||
      hasLegacyEpisodeParam
    ) {
      syncEpisodeUrl(activeEpisode.seasonNumber, activeEpisode.episodeNumber);
    }
  }, [mediaType, isInitialLoading, activeEpisode, searchParams, syncEpisodeUrl]);

  const hasWatchMetadata = Boolean(cmsPost || (detail && !isDetailFallback));
  const seoSeason =
    mediaType === 'tv' && (activeEpisode || Number.isInteger(seasonParam))
      ? resolvedSeason
      : Number.NaN;
  const seoEpisode =
    mediaType === 'tv' && (activeEpisode || Number.isInteger(epParam))
      ? resolvedEpisode
      : Number.NaN;
  const watchSeo = buildWatchSeoConfig({
    mediaType,
    tmdbId,
    resolvedSlug,
    displayTitle,
    displayYear,
    seasonParam: seoSeason,
    epParam: seoEpisode,
    hasWatchMetadata,
    overview: detail?.overview ?? null,
    markdownContent: cmsPost?.markdown_content ?? null,
    resolution: cmsPost?.resolution ?? null,
    releaseDate: detail?.releaseDate ?? null,
    genres: detail?.genres ?? [],
    rating: displayRating,
    imageUrl: schemaThumbnail || displayBackdrop || displayPoster || null,
  });

  usePageSeo({ ...watchSeo, enabled: readyForSchema });

  // Only auto-seek / show resume timestamp when explicitly opened from Riwayat (?t=...)
  const initialWatchSeconds = useMemo(
    () => (Number.isInteger(timeParam) && timeParam > 0 ? timeParam : 0),
    [timeParam]
  );

  const handleToggleBookmark = async () => {
    if (!Number.isInteger(tmdbId) || tmdbId <= 0 || bookmarkPending) return;

    const bookmarkPayload = {
      tmdb_id: tmdbId,
      media_type: mediaType,
      post_slug: resolvedSlug,
      title: displayTitle,
      poster_url: displayPoster,
      backdrop_url: displayBackdrop || null,
      release_year: displayYear,
      vote_average: displayRating,
      release_type: cmsPost?.release_type ?? 'WEB-DL',
      resolution: cmsPost?.resolution || cmsPost?.quality_label || '1080p',
    };

    if (!isAuthenticated) {
      openAuthPrompt({
        mode: 'login',
        reason: `Masuk atau daftar akun terlebih dahulu untuk menyimpan "${displayTitle}" ke daftar Bookmark Anda.`,
        onSuccess: () => {
          void (async () => {
            try {
              const saved = await saveBookmark(true, bookmarkPayload);
              queryClient.setQueryData<BookmarkItem[]>(['bookmarks', true], (prev = []) => [
                saved,
                ...prev.filter((b) => !(b.media_type === mediaType && b.tmdb_id === tmdbId)),
              ]);
              await queryClient.invalidateQueries({ queryKey: ['bookmarks'] });
              showToast('Ditambahkan ke Bookmark', 'success');
            } catch {
              showToast('Berhasil masuk. Klik Bookmark sekali lagi untuk menyimpan.');
            }
          })();
        },
      });
      return;
    }

    const queryKey = ['bookmarks', true] as const;
    const previous = queryClient.getQueryData<BookmarkItem[]>(queryKey) ?? [];
    const wasBookmarked = isBookmarked;

    setBookmarkPending(true);
    if (wasBookmarked) {
      queryClient.setQueryData<BookmarkItem[]>(
        queryKey,
        previous.filter((b) => !(b.media_type === mediaType && b.tmdb_id === tmdbId))
      );
    } else {
      const optimisticItem: BookmarkItem = {
        ...bookmarkPayload,
        created_at: new Date().toISOString(),
      };
      queryClient.setQueryData<BookmarkItem[]>(queryKey, [optimisticItem, ...previous]);
    }

    try {
      if (wasBookmarked) {
        await removeBookmark(true, mediaType, tmdbId);
        showToast('Dihapus dari Bookmark');
      } else {
        const saved = await saveBookmark(true, bookmarkPayload);
        queryClient.setQueryData<BookmarkItem[]>(queryKey, (curr = []) => [
          saved,
          ...curr.filter((b) => !(b.media_type === mediaType && b.tmdb_id === tmdbId)),
        ]);
        showToast('Ditambahkan ke Bookmark', 'success');
      }
      void queryClient.invalidateQueries({ queryKey });
    } catch {
      queryClient.setQueryData<BookmarkItem[]>(queryKey, previous);
      showToast('Gagal memperbarui Bookmark. Silakan coba lagi.', 'error');
    } finally {
      setBookmarkPending(false);
    }
  };

  const handleWatchProgress = useCallback(
    (positionSeconds: number, durationSeconds: number | null) => {
      if (!Number.isInteger(tmdbId) || tmdbId <= 0 || isInitialLoading) return;
      const payload = {
        tmdb_id: tmdbId,
        media_type: mediaType,
        post_slug: resolvedSlug,
        title: displayTitle,
        poster_url: displayPoster,
        backdrop_url: displayBackdrop || null,
        release_year: displayYear,
        vote_average: displayRating,
        release_type: cmsPost?.release_type ?? 'WEB-DL',
        resolution: cmsPost?.resolution || cmsPost?.quality_label || '1080p',
        season_number: mediaType === 'tv' ? resolvedSeason : null,
        episode_number: mediaType === 'tv' ? resolvedEpisode : null,
        episode_title: mediaType === 'tv' ? (activeEpisode?.title ?? null) : null,
        position_seconds: positionSeconds,
        duration_seconds: durationSeconds,
      };
      void saveWatchHistory(isAuthenticated, payload, { keepalive: true }).then((saved) => {
        if (!saved) return;
        queryClient.setQueryData<WatchHistoryItem[]>(
          ['watch-history', isAuthenticated],
          (prev = []) => {
            const filtered = prev.filter(
              (item) => !(item.media_type === mediaType && item.tmdb_id === tmdbId)
            );
            return [saved, ...filtered].slice(0, 100);
          }
        );
      });
    },
    [
      tmdbId,
      isInitialLoading,
      mediaType,
      resolvedSlug,
      displayTitle,
      displayPoster,
      displayBackdrop,
      displayYear,
      displayRating,
      cmsPost?.release_type,
      cmsPost?.resolution,
      cmsPost?.quality_label,
      resolvedSeason,
      resolvedEpisode,
      activeEpisode?.title,
      isAuthenticated,
      queryClient,
    ]
  );

  useEffect(() => {
    return () => {
      document.getElementById('video-schema')?.remove();
    };
  }, []);

  useEffect(() => {
    const existing = document.getElementById('video-schema');
    if (!Number.isInteger(tmdbId) || tmdbId <= 0) {
      existing?.remove();
      return;
    }
    if (!readyForSchema || !isVideoSourceConfigReady) {
      return;
    }

    const contentUrl = buildVideoSourceContentUrl(
      videoSourceWorkerUrl,
      mediaType,
      tmdbId,
      resolvedSlug,
      resolvedSeason,
      resolvedEpisode,
      window.location.href,
      safeServerIndex + 1
    );

    const schemaPayload = {
      '@context': 'https://schema.org',
      '@type': 'VideoObject',
      suportplataform: ['https://schema.org/IOSPlatform', 'https://schema.org/AndroidPlatform'],
      name: schemaTitle,
      uploadDate: schemaUploadDate ?? new Date().toISOString(),
      duration: schemaDuration,
      thumbnailUrl: schemaThumbnail ? [schemaThumbnail] : [],
      contentUrl,
    };

    let scriptEl = existing as HTMLScriptElement | null;
    if (!scriptEl) {
      scriptEl = document.createElement('script');
      scriptEl.id = 'video-schema';
      scriptEl.type = 'application/ld+json';
      document.body.appendChild(scriptEl);
    } else if (scriptEl.parentElement !== document.body) {
      document.body.appendChild(scriptEl);
    }
    scriptEl.textContent = `\n${JSON.stringify(schemaPayload, null, 2)}\n`;
  }, [
    mediaType,
    tmdbId,
    readyForSchema,
    isVideoSourceConfigReady,
    schemaTitle,
    schemaUploadDate,
    schemaDuration,
    schemaThumbnail,
    videoSourceWorkerUrl,
    resolvedSlug,
    resolvedSeason,
    resolvedEpisode,
    safeServerIndex,
    location.pathname,
    location.search,
  ]);

  if (isInitialLoading) {
    return <WatchDetailSkeleton />;
  }

  return (
    <main className="relative flex-1 pb-10" style={{ overflowAnchor: 'none' }}>
      {/* Ambient Backdrop */}
      {displayBackdrop ? (
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[460px] overflow-hidden opacity-30">
          <img
            src={displayBackdrop}
            alt=""
            className="size-full object-cover object-center blur-xs"
          />
          <div className="absolute inset-0 bg-linear-to-b from-background/40 via-background/85 to-background" />
        </div>
      ) : null}

      <div className="relative z-10 mx-auto max-w-[1600px] px-4 pt-18 sm:px-6 md:px-10 md:pt-24 lg:px-14">
        {/* 1. History-aware Back button + Bookmark + Video source toggle */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="glass" size="sm" onClick={handleBack}>
              <ArrowLeft className="size-4" />
              Kembali
            </Button>

            <Button
              type="button"
              variant={isBookmarked ? 'default' : 'glass'}
              size="sm"
              disabled={bookmarkPending}
              onClick={() => void handleToggleBookmark()}
              aria-pressed={isBookmarked}
            >
              <Bookmark className={cn('size-4', isBookmarked && 'fill-current')} />
              {isBookmarked ? 'Tersimpan' : 'Bookmark'}
            </Button>
          </div>

          {serverList.length === 1 ? (
            <div className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-indigo-400/25 bg-primary-strong px-3.5 text-xs font-semibold text-white shadow-[0_4px_14px_rgba(38,99,235,0.34)]">
              <Server className="size-3.5 text-white/90" />
              <span>{serverList[0].label}</span>
            </div>
          ) : serverList.length >= 2 ? (
            <div ref={serverMenuRef} className="relative">
              <button
                type="button"
                aria-haspopup="listbox"
                aria-expanded={serverMenuOpen}
                aria-label="Pilih server video"
                onClick={() => setServerMenuOpen((prev) => !prev)}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-indigo-400/25 bg-primary-strong px-3.5 text-xs font-semibold text-white shadow-[0_4px_14px_rgba(38,99,235,0.34)] transition-all duration-150 hover:bg-primary active:scale-[0.98]"
              >
                <Server className="size-3.5 text-white/90" />
                <span>{serverList[safeServerIndex]?.label ?? 'Server 1'}</span>
                <ChevronDown
                  className={cn(
                    'size-3.5 text-white/85 transition-transform duration-150',
                    serverMenuOpen && 'rotate-180'
                  )}
                />
              </button>

              {serverMenuOpen ? (
                <div
                  role="listbox"
                  aria-label="Daftar server video"
                  className="absolute right-0 z-30 mt-1.5 min-w-[168px] overflow-hidden rounded-xl border border-line-strong bg-card/98 p-1 shadow-2xl backdrop-blur-xl"
                >
                  <p className="px-2.5 py-1 font-mono text-[10px] tracking-wider text-zinc-500 uppercase">
                    Pilih Server
                  </p>
                  {serverList.map((srv, idx) => {
                    const isSelected = safeServerIndex === idx;
                    return (
                      <button
                        key={srv.label}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => {
                          setSelectedServerIndex(idx);
                          setServerMenuOpen(false);
                          syncServerUrl(idx);
                        }}
                        className={cn(
                          'flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors duration-150',
                          isSelected
                            ? 'bg-primary-strong font-semibold text-white'
                            : 'text-zinc-300 hover:bg-nav-hover hover:text-white'
                        )}
                      >
                        <span className="inline-flex items-center gap-2">
                          <Server
                            className={cn('size-3.5', isSelected ? 'text-white' : 'text-zinc-500')}
                          />
                          <span>{srv.label}</span>
                          {idx === 0 ? (
                            <span
                              className={cn(
                                'font-mono text-[10px]',
                                isSelected ? 'text-indigo-100' : 'text-zinc-400'
                              )}
                            >
                              Utama
                            </span>
                          ) : null}
                        </span>
                        {isSelected ? <Check className="size-3.5 text-white" /> : null}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* 2. Video Player */}
        <section className="mb-5 sm:mb-6">
          {activeVideoUrl ? (
            <VideoPlayer
              url={activeVideoUrl}
              poster={playerPoster}
              posterTitleLogoUrl={playerTitleLogoUrl}
              showPosterTitleOverlay={showPlayerTitleOverlay}
              title={
                activeEpisode
                  ? `${displayTitle} - S${activeEpisode.seasonNumber}E${activeEpisode.episodeNumber}`
                  : displayTitle
              }
              initialTimeSeconds={initialWatchSeconds}
              onProgress={handleWatchProgress}
            />
          ) : (
            <div className="flex aspect-video w-full flex-col items-center justify-center gap-3 rounded-xl border border-line bg-card p-6 text-center">
              <Play className="size-10 text-zinc-500" />
              <div className="space-y-1">
                <p className="text-base font-medium text-white">
                  Tautan video belum tersedia untuk judul ini
                </p>
                <p className="text-xs text-zinc-400">
                  Admin dapat menambahkan tautan video (.mp4 / .m3u8 / YouTube) melalui CMS Studio.
                </p>
              </div>
              <Button asChild variant="glass" size="sm">
                <Link to="/admin">Tambahkan di CMS</Link>
              </Button>
            </div>
          )}
        </section>

        {/* Netflix-style Season & Episode Selector with List/Grid Toggle & 10-item Pagination */}
        {mediaType === 'tv' && availableSeasons.length > 0 ? (
          <section
            ref={episodeSectionRef}
            style={{ overflowAnchor: 'none' }}
            className="mb-8 rounded-2xl border border-line bg-card p-4 sm:p-5"
          >
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
              <div className="flex items-center gap-2.5">
                <h2 className="text-base font-medium tracking-[-0.035em] text-white sm:text-lg">
                  Episode
                </h2>
                {resolvedSeriesStatus ? (
                  <Badge variant={resolvedSeriesStatus === 'Ongoing' ? 'emerald' : 'accent'}>
                    {resolvedSeriesStatus}
                  </Badge>
                ) : null}
              </div>

              <div className="flex items-center gap-2">
                <select
                  aria-label="Pilih Season"
                  value={currentSeason}
                  onChange={(e) => {
                    const nextSeason = Number.parseInt(e.target.value, 10);
                    setSelectedSeason(nextSeason);
                    setActiveEpisodeKey(null);
                    setSelectedServerIndex(0);
                    setEpisodePageState({ season: nextSeason, page: 1 });
                    const seasonCmsEps = (cmsPost?.episodes ?? []).filter(
                      (ep) => ep.season_number === nextSeason
                    );
                    const firstEpNum =
                      seasonCmsEps.find((ep) => Boolean(ep.video_url))?.episode_number ??
                      seasonCmsEps[0]?.episode_number ??
                      1;
                    syncEpisodeUrl(nextSeason, firstEpNum, {
                      clearResume: true,
                      serverIndex: 0,
                    });
                  }}
                  className="h-9 cursor-pointer rounded-lg border border-line bg-elevated px-3 text-xs font-medium text-zinc-100 transition-colors hover:border-line-strong hover:bg-surface-hover focus:border-primary focus:outline-none sm:text-sm"
                >
                  {availableSeasons.map((sNum) => (
                    <option key={sNum} value={sNum} className="bg-card text-zinc-100">
                      Season {sNum}
                    </option>
                  ))}
                </select>

                {/* List vs Grid View Mode Toggle */}
                <div
                  role="group"
                  aria-label="Mode tampilan episode"
                  className="inline-flex items-center gap-0.5 rounded-lg border border-line bg-elevated p-0.5"
                >
                  <button
                    type="button"
                    onClick={() => setEpisodeViewMode('list')}
                    aria-label="Tampilan List"
                    className={cn(
                      'cursor-pointer rounded-md p-1.5 transition-all duration-150',
                      episodeViewMode === 'list'
                        ? 'bg-primary-strong text-white shadow-[0_2px_8px_rgba(38,99,235,0.34)]'
                        : 'text-muted-foreground hover:bg-surface-hover hover:text-white'
                    )}
                  >
                    <List className="size-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEpisodeViewMode('grid')}
                    aria-label="Tampilan Grid"
                    className={cn(
                      'cursor-pointer rounded-md p-1.5 transition-all duration-150',
                      episodeViewMode === 'grid'
                        ? 'bg-primary-strong text-white shadow-[0_2px_8px_rgba(38,99,235,0.34)]'
                        : 'text-muted-foreground hover:bg-surface-hover hover:text-white'
                    )}
                  >
                    <LayoutGrid className="size-4" />
                  </button>
                </div>
              </div>
            </div>

            {seasonEpisodesQuery.isLoading && displayEpisodes.length === 0 ? (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2" aria-hidden="true">
                {Array.from({ length: 4 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="flex items-center gap-3 rounded-xl border border-line bg-card p-2.5"
                  >
                    <div className="aspect-video w-24 shrink-0 skeleton-block rounded-lg" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3 w-14 skeleton-block rounded" />
                      <div className="h-3.5 w-36 max-w-full skeleton-block rounded" />
                    </div>
                  </div>
                ))}
              </div>
            ) : displayEpisodes.length === 0 ? (
              <p className="py-6 text-center text-xs text-zinc-400">
                Daftar episode untuk Season {currentSeason} belum tersedia.
              </p>
            ) : episodeViewMode === 'grid' ? (
              /* Compact Grid Mode */
              <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                {pagedEpisodes.map((ep) => {
                  const key = `${ep.seasonNumber}:${ep.episodeNumber}`;
                  const isActive =
                    activeEpisode?.seasonNumber === ep.seasonNumber &&
                    activeEpisode?.episodeNumber === ep.episodeNumber &&
                    Boolean(ep.videoUrl);

                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={!ep.videoUrl}
                      onClick={() => {
                        setActiveEpisodeKey(key);
                        setSelectedServerIndex(0);
                        syncEpisodeUrl(ep.seasonNumber, ep.episodeNumber, {
                          clearResume: true,
                          serverIndex: 0,
                        });
                      }}
                      title={ep.title}
                      className={cn(
                        'flex h-11 items-center justify-center rounded-lg border text-xs font-semibold tabular-nums transition-all duration-150',
                        isActive
                          ? 'border-indigo-400/45 bg-primary-strong text-white shadow-[0_4px_14px_rgba(38,99,235,0.36)]'
                          : ep.videoUrl
                            ? 'cursor-pointer border-line bg-elevated text-zinc-200 hover:border-primary/50 hover:bg-surface-hover hover:text-white active:scale-[0.97]'
                            : 'cursor-not-allowed border-line bg-background/60 text-zinc-500 opacity-50'
                      )}
                    >
                      Ep {ep.episodeNumber}
                    </button>
                  );
                })}
              </div>
            ) : (
              /* Default List Mode */
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {pagedEpisodes.map((ep) => {
                  const key = `${ep.seasonNumber}:${ep.episodeNumber}`;
                  const isActive =
                    activeEpisode?.seasonNumber === ep.seasonNumber &&
                    activeEpisode?.episodeNumber === ep.episodeNumber &&
                    Boolean(ep.videoUrl);

                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={!ep.videoUrl}
                      onClick={() => {
                        setActiveEpisodeKey(key);
                        setSelectedServerIndex(0);
                        syncEpisodeUrl(ep.seasonNumber, ep.episodeNumber, {
                          clearResume: true,
                          serverIndex: 0,
                        });
                      }}
                      className={cn(
                        'group flex items-center gap-3 rounded-xl border p-2.5 text-left transition-all duration-150',
                        isActive
                          ? 'border-primary/70 bg-[#141d33] shadow-[0_4px_18px_rgba(38,99,235,0.18)]'
                          : ep.videoUrl
                            ? 'cursor-pointer border-line bg-elevated/70 hover:border-line-strong hover:bg-elevated'
                            : 'cursor-not-allowed border-line bg-background/40 opacity-55'
                      )}
                    >
                      <div className="relative aspect-video w-24 shrink-0 overflow-hidden rounded-lg bg-zinc-900">
                        <PosterImage src={ep.stillUrl || displayBackdrop} alt={ep.title} compact />
                        <div className="absolute inset-0 flex items-center justify-center bg-black/40">
                          <Play
                            className={cn(
                              'size-4 fill-current',
                              isActive ? 'text-primary-light' : 'text-white'
                            )}
                          />
                        </div>
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={cn(
                              'font-mono text-[11px] font-semibold',
                              isActive ? 'text-primary-light' : 'text-zinc-400'
                            )}
                          >
                            Ep {ep.episodeNumber}
                          </span>
                          {isActive ? (
                            <span className="rounded-md bg-primary-strong px-2 py-0.5 text-[10px] font-semibold text-white">
                              Sedang Diputar
                            </span>
                          ) : ep.runtimeMinutes ? (
                            <span className="font-mono text-[10px] text-zinc-500">
                              {ep.runtimeMinutes} mnt
                            </span>
                          ) : null}
                        </div>

                        <p className="line-clamp-1 text-xs font-semibold text-white sm:text-sm">
                          {ep.title}
                        </p>
                        {!ep.videoUrl ? (
                          <p className="text-[10px] text-zinc-500">Belum ada tautan stream</p>
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Bottom Episode Pagination Controls (> 10 episodes) */}
            {totalEpisodePages > 1 ? (
              <div className="mt-4 flex items-center justify-center gap-2 border-t border-line pt-3">
                <EpisodeStepButton
                  disabled={safeEpisodePage <= 1}
                  onClick={() => handleEpisodePageChange(safeEpisodePage - 1)}
                  ariaLabel="Halaman episode sebelumnya"
                >
                  <ChevronLeft className="size-4" />
                </EpisodeStepButton>

                <span className="px-2 text-xs font-medium text-zinc-300">
                  {safeEpisodePage} / {totalEpisodePages}
                </span>

                <EpisodeStepButton
                  disabled={safeEpisodePage >= totalEpisodePages}
                  onClick={() => handleEpisodePageChange(safeEpisodePage + 1)}
                  ariaLabel="Halaman episode berikutnya"
                >
                  <ChevronRight className="size-4" />
                </EpisodeStepButton>
              </div>
            ) : null}
          </section>
        ) : null}

        {/* 3 & 4. Metadata + Synopsis */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8">
          {/* Desktop Full Poster Column */}
          <div className="hidden lg:col-span-3 lg:block">
            <div className="aspect-[2/3] overflow-hidden rounded-2xl border border-line bg-zinc-900">
              <PosterImage src={displayPoster} alt={displayTitle} />
            </div>
          </div>

          <div className="space-y-5 lg:col-span-9">
            {/* Compact Mobile Header (Mini Poster + Title + Metadata Badges) */}
            <div className="flex items-start gap-3.5 lg:block">
              <div className="aspect-[2/3] w-20 shrink-0 overflow-hidden rounded-xl border border-line bg-zinc-900 lg:hidden">
                <PosterImage src={displayPoster} alt={displayTitle} compact />
              </div>

              <div className="min-w-0 flex-1 space-y-2.5">
                <h1 className="text-2xl font-semibold tracking-[-0.03em] text-foreground sm:text-4xl lg:text-5xl">
                  {displayTitle}
                </h1>

                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                  <Badge variant="accent">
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

                  {cmsPost?.release_type ? (
                    <Badge
                      variant={
                        cmsPost.release_type.toUpperCase().includes('BLURAY') ? 'accent' : 'muted'
                      }
                    >
                      {cmsPost.release_type}
                    </Badge>
                  ) : null}
                  {typeof displayRating === 'number' && displayRating > 0 ? (
                    <Badge variant="amber">
                      <Star className="size-3 fill-amber-400 text-amber-400" />
                      {displayRating.toFixed(1)} TMDB
                    </Badge>
                  ) : null}

                  {displayYear ? (
                    <Badge variant="muted">
                      <Calendar className="size-3" />
                      {displayYear}
                    </Badge>
                  ) : null}

                  {detail?.runtimeMinutes ? (
                    <Badge variant="muted">
                      <Clock className="size-3" />
                      {detail.runtimeMinutes} mnt
                    </Badge>
                  ) : null}
                </div>

                {detail?.tagline ? (
                  <p className="text-xs text-indigo-300/90 italic sm:text-sm">“{detail.tagline}”</p>
                ) : null}
              </div>
            </div>

            {detail?.genres.length ? (
              <div className="flex flex-wrap gap-1.5">
                {detail.genres.map((genre) => (
                  <span
                    key={genre}
                    className="rounded-md border border-line bg-elevated px-2.5 py-1 text-xs font-medium text-zinc-300"
                  >
                    {genre}
                  </span>
                ))}
              </div>
            ) : null}

            {/* TMDB Overview (with resilient fallback if TMDB is temporarily unreachable) */}
            {detail?.overview ? (
              <div className="rounded-2xl border border-line bg-card p-5 sm:p-6">
                <p className="text-sm leading-relaxed text-zinc-200 sm:text-base">
                  {detail.overview}
                </p>
              </div>
            ) : !cmsPost?.markdown_content ? (
              <div className="flex flex-col items-start justify-between gap-3 rounded-2xl border border-line bg-card p-5 sm:flex-row sm:items-center sm:p-6">
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {isDetailFallback
                    ? 'Detail sinopsis dan daftar pemeran sedang tidak dapat dimuat dari server metadata.'
                    : 'Sinopsis untuk judul ini belum tersedia.'}
                </p>
                {isDetailFallback ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={detailQuery.isFetching}
                    onClick={() => void detailQuery.refetch()}
                  >
                    <RefreshCw
                      className={cn('size-3.5', detailQuery.isFetching && 'animate-spin')}
                    />
                    Muat Ulang Detail
                  </Button>
                ) : null}
              </div>
            ) : null}

            {/* Optional CMS Markdown Article */}
            {cmsPost?.markdown_content ? (
              <div className="rounded-2xl border border-indigo-500/25 bg-card p-5 sm:p-6">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
                  <div className="flex items-center gap-2 text-sm font-semibold text-indigo-300">
                    <Sparkles className="size-4" />
                    Catatan Kurator & Ulasan
                  </div>
                  <span className="text-xs text-zinc-400">
                    Dipublikasikan: {formatFullDateTime(cmsPost.published_at)}
                  </span>
                </div>
                <Suspense
                  fallback={
                    <div className="space-y-2.5" aria-hidden="true">
                      <div className="h-3.5 w-full skeleton-block rounded" />
                      <div className="h-3.5 w-5/6 skeleton-block rounded" />
                      <div className="h-3.5 w-2/3 skeleton-block rounded" />
                    </div>
                  }
                >
                  <MarkdownRenderer content={cmsPost.markdown_content} />
                </Suspense>
              </div>
            ) : null}

            {/* Cast Strip */}
            {detail?.cast.length ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-zinc-200">
                  <Users className="size-4 text-indigo-400" />
                  Pemeran Utama
                </div>
                <div className="scrollbar-none flex gap-3 overflow-x-auto pb-2">
                  {detail.cast.map((actor) => (
                    <div
                      key={actor.id}
                      className="w-26 shrink-0 overflow-hidden rounded-xl border border-line bg-card transition-colors duration-150 hover:border-primary/45 hover:bg-elevated sm:w-28"
                    >
                      <div className="aspect-[3/4] w-full overflow-hidden bg-zinc-900">
                        <PosterImage src={actor.profileUrl} alt={actor.name} compact />
                      </div>
                      <div className="p-2">
                        <p className="line-clamp-1 text-xs font-medium text-white">{actor.name}</p>
                        <p className="line-clamp-1 text-[11px] text-zinc-400">{actor.character}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </section>

        {/* 5. Recommendations */}
        {recommendationItems.length > 0 || fallbackRecsQuery.isLoading ? (
          <section className="mt-10">
            <MediaCarousel
              title="Rekomendasi Serupa"
              items={recommendationItems}
              loading={recommendationItems.length === 0 && fallbackRecsQuery.isLoading}
            />
          </section>
        ) : null}
      </div>
    </main>
  );
}
