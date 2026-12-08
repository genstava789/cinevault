import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import { useQuery } from '@tanstack/react-query';
import {
  Calendar,
  CheckCircle2,
  ChevronDown,
  Cloud,
  Download,
  FileText,
  Film,
  Flame,
  Globe,
  HardDrive,
  Image as ImageIcon,
  Images,
  Info,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Server,
  Sparkles,
  Star,
  Trash2,
  Tv,
  Upload,
  Video,
  Wand2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { GoogleDrivePickerDialog } from '@/components/cms/GoogleDrivePickerDialog';
import { MarkdownEditor } from '@/components/cms/MarkdownEditor';
import { S3BucketPickerDialog } from '@/components/cms/S3BucketPickerDialog';
import { TmdbGalleryDialog } from '@/components/cms/TmdbGalleryDialog';
import { VpsMediaPickerDialog } from '@/components/cms/VpsMediaPickerDialog';
import { VpsVideoProcessDialog } from '@/components/cms/VpsVideoProcessDialog';
import { PosterImage } from '@/components/PosterImage';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  createAdminPost,
  fetchAdminPostEpisodes,
  type HighlightReplacementSummary,
  parseVideoServers,
  type SavePostInput,
  updateAdminPost,
  uploadThumbnailToBucket,
} from '@/lib/api';
import {
  autocompleteTmdbInput,
  extractTmdbImagePath,
  fetchMediaDetails,
  fetchMediaImageGallery,
  fetchTmdbSeasonEpisodes,
  parseTmdbSmartInput,
} from '@/lib/tmdb';
import {
  clearPendingPostDraft,
  type PendingNewPostDraft,
  savePendingPostDraft,
} from '@/lib/pendingPostDraft';
import { showToast } from '@/lib/uiPrompt';
import { cn, toLocalDateTimeInputValue } from '@/lib/utils';
import type {
  EpisodeRecord,
  GoogleDriveVideoItem,
  MediaCardItem,
  MediaType,
  PostRecord,
  PostStatus,
  ReleaseType,
  S3BucketItem,
  S3VideoItem,
  SeriesStatus,
} from '@/types/media';

interface PostFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingPost: PostRecord | null;
  pendingDraft?: PendingNewPostDraft | null;
  s3Enabled: boolean;
  s3Configured?: boolean;
  s3Reachable?: boolean;
  s3DefaultBucket?: string;
  s3Buckets?: S3BucketItem[];
  s3UploadPrefix?: string;
  s3Endpoint?: string;
  gdriveConnected?: boolean;
  gdriveCanUpload?: boolean;
  gdriveAccountEmail?: string | null;
  vpsConfigured?: boolean;
  vpsReachable?: boolean;
  vpsBaseUrl?: string;
  subsourceConfigured?: boolean;
  onSaved: () => void;
}

type VideoFieldTarget =
  | { kind: 'main'; label: string; currentUrl?: string }
  | { kind: 'backup'; index: number; label: string; currentUrl?: string }
  | {
      kind: 'episode';
      seasonNumber: number;
      episodeNumber: number;
      label: string;
      currentUrl?: string;
    }
  | {
      kind: 'episode-backup';
      seasonNumber: number;
      episodeNumber: number;
      index: number;
      label: string;
      currentUrl?: string;
    };

const RELEASE_TYPE_OPTIONS: readonly ReleaseType[] = ['WEB-DL', 'BluRay', 'CAM'];

function normalizeReleaseType(val?: string | null): ReleaseType {
  if (val === 'BluRay' || val === 'CAM') return val;
  return 'WEB-DL';
}

function formatTargetUrlLabel(label: string): string {
  const trimmed = label.trim();
  return /^url\b/i.test(trimmed) ? trimmed : `URL ${trimmed}`;
}

interface UploadVideoDropdownProps {
  target: VideoFieldTarget;
  compact?: boolean;
  size?: 'sm' | 'xs';
  gdriveConnected: boolean;
  s3Configured: boolean;
  vpsConfigured: boolean;
  onSelectDrive: (target: VideoFieldTarget) => void;
  onSelectS3: (target: VideoFieldTarget) => void;
  onSelectVps: (target: VideoFieldTarget) => void;
}

function UploadVideoDropdown({
  target,
  compact = false,
  size = 'sm',
  gdriveConnected,
  s3Configured,
  vpsConfigured,
  onSelectDrive,
  onSelectS3,
  onSelectVps,
}: UploadVideoDropdownProps) {
  if (!gdriveConnected && !s3Configured && !vpsConfigured) return null;

  return (
    <DropdownMenuPrimitive.Root>
      <DropdownMenuPrimitive.Trigger asChild>
        {compact ? (
          <button
            type="button"
            title={`Pilih sumber video untuk ${target.label}`}
            aria-label={`Pilih sumber upload video untuk ${target.label}`}
            className={cn(
              'inline-flex shrink-0 cursor-pointer items-center justify-center gap-0.5 rounded-lg border border-line bg-elevated px-2 text-zinc-200 transition-colors hover:border-white/25 hover:bg-white/10 hover:text-white',
              size === 'xs' ? 'h-7 text-[11px]' : 'h-8 text-xs'
            )}
          >
            <Upload className={size === 'xs' ? 'size-3 text-zinc-300' : 'size-3.5 text-zinc-300'} />
            <ChevronDown className="size-3 text-zinc-400" />
          </button>
        ) : (
          <button
            type="button"
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-elevated px-2.5 text-xs font-medium text-zinc-100 transition-colors hover:border-white/25 hover:bg-white/10 hover:text-white"
          >
            <Upload className="size-3.5 text-zinc-300" />
            Upload Video
            <ChevronDown className="size-3.5 text-zinc-400" />
          </button>
        )}
      </DropdownMenuPrimitive.Trigger>

      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Content
          align="start"
          sideOffset={6}
          collisionPadding={12}
          className="z-[70] min-w-[13rem] rounded-xl border border-white/15 bg-card p-1.5 text-xs text-zinc-100 shadow-2xl focus:outline-none"
        >
          <p className="px-2.5 py-1 font-mono text-[10px] tracking-wider text-zinc-500 uppercase">
            Pilih Sumber Video
          </p>
          {gdriveConnected ? (
            <DropdownMenuPrimitive.Item
              onSelect={() => onSelectDrive(target)}
              className="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-zinc-200 transition-colors outline-none hover:bg-white/8 hover:text-white focus:bg-white/8 focus:text-white"
            >
              <span className="inline-flex items-center gap-2 font-medium">
                <HardDrive className="size-3.5 text-emerald-300" />
                Google Drive
              </span>
              <span className="font-mono text-[10px] text-zinc-500">MP4/MKV</span>
            </DropdownMenuPrimitive.Item>
          ) : null}
          {s3Configured ? (
            <DropdownMenuPrimitive.Item
              onSelect={() => onSelectS3(target)}
              className="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-zinc-200 transition-colors outline-none hover:bg-white/8 hover:text-white focus:bg-white/8 focus:text-white"
            >
              <span className="inline-flex items-center gap-2 font-medium">
                <Cloud className="size-3.5 text-amber-300" />
                S3 Bucket
              </span>
              <span className="font-mono text-[10px] text-zinc-500">MP4/MKV</span>
            </DropdownMenuPrimitive.Item>
          ) : null}
          {vpsConfigured ? (
            <DropdownMenuPrimitive.Item
              onSelect={() => onSelectVps(target)}
              className="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-zinc-200 transition-colors outline-none hover:bg-white/8 hover:text-white focus:bg-white/8 focus:text-white"
            >
              <span className="inline-flex items-center gap-2 font-medium">
                <Server className="size-3.5 text-sky-300" />
                Server VPS
              </span>
              <span className="font-mono text-[10px] text-zinc-500">Lokal/URL</span>
            </DropdownMenuPrimitive.Item>
          ) : null}
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
  );
}

function formatHighlightReplacementNote(replaced?: HighlightReplacementSummary): string {
  if (!replaced) return '';
  const parts: string[] = [];
  if (replaced.featured.length > 0) {
    const first = replaced.featured[0];
    parts.push(
      replaced.featured.length === 1 && first
        ? `Featured terlama digantikan (${first})`
        : `${replaced.featured.length} Featured terlama digantikan`
    );
  }
  if (replaced.trending.length > 0) {
    const first = replaced.trending[0];
    parts.push(
      replaced.trending.length === 1 && first
        ? `Trending terlama digantikan (${first})`
        : `${replaced.trending.length} Trending terlama digantikan`
    );
  }
  return parts.length > 0 ? ` • ${parts.join(', ')}` : '';
}

export function PostFormDialog({
  open,
  onOpenChange,
  editingPost,
  pendingDraft = null,
  s3Enabled,
  s3Configured = false,
  s3Reachable = false,
  s3DefaultBucket = '',
  s3Buckets = [],
  s3UploadPrefix = '',
  s3Endpoint = '',
  gdriveConnected = false,
  gdriveCanUpload = false,
  gdriveAccountEmail = null,
  vpsConfigured = false,
  vpsReachable = false,
  vpsBaseUrl = '',
  subsourceConfigured = false,
  onSaved,
}: PostFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <PostFormDialogBody
          key={
            editingPost?.id ??
            (pendingDraft
              ? `draft-${pendingDraft.jobId}-${pendingDraft.appliedStreamUrl ? 'ready' : 'wait'}`
              : 'new')
          }
          editingPost={editingPost}
          pendingDraft={!editingPost ? pendingDraft : null}
          s3Enabled={s3Enabled}
          s3Configured={s3Configured}
          s3Reachable={s3Reachable}
          s3DefaultBucket={s3DefaultBucket}
          s3Buckets={s3Buckets}
          s3UploadPrefix={s3UploadPrefix}
          s3Endpoint={s3Endpoint}
          gdriveConnected={gdriveConnected}
          gdriveCanUpload={gdriveCanUpload}
          gdriveAccountEmail={gdriveAccountEmail}
          vpsConfigured={vpsConfigured}
          vpsReachable={vpsReachable}
          vpsBaseUrl={vpsBaseUrl}
          subsourceConfigured={subsourceConfigured}
          onClose={() => onOpenChange(false)}
          onSaved={onSaved}
        />
      ) : null}
    </Dialog>
  );
}

interface PostFormDialogBodyProps {
  editingPost: PostRecord | null;
  pendingDraft: PendingNewPostDraft | null;
  s3Enabled: boolean;
  s3Configured: boolean;
  s3Reachable: boolean;
  s3DefaultBucket: string;
  s3Buckets: S3BucketItem[];
  s3UploadPrefix: string;
  s3Endpoint: string;
  gdriveConnected: boolean;
  gdriveCanUpload: boolean;
  gdriveAccountEmail: string | null;
  vpsConfigured: boolean;
  vpsReachable: boolean;
  vpsBaseUrl: string;
  subsourceConfigured: boolean;
  onClose: () => void;
  onSaved: () => void;
}

function PostFormDialogBody({
  editingPost,
  pendingDraft,
  s3Enabled,
  s3Configured,
  s3Reachable,
  s3DefaultBucket,
  s3Buckets,
  s3UploadPrefix,
  s3Endpoint,
  gdriveConnected,
  gdriveCanUpload,
  gdriveAccountEmail,
  vpsConfigured,
  vpsReachable,
  vpsBaseUrl,
  subsourceConfigured,
  onClose,
  onSaved,
}: PostFormDialogBodyProps) {
  const searchWrapperRef = useRef<HTMLDivElement | null>(null);

  // Unified single-input TMDB search state (Title, TMDB ID, or TMDB URL)
  const [searchInput, setSearchInput] = useState('');
  const [debouncedInput, setDebouncedInput] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [applyingDetail, setApplyingDetail] = useState(false);

  // Content identity & locked metadata state (only Type & Release Year stay locked on TMDB switch)
  const draftForm = !editingPost ? pendingDraft?.form : undefined;
  const [isContentLocked, setIsContentLocked] = useState(() =>
    Boolean(editingPost || draftForm?.isContentLocked)
  );
  const [previousSelection, setPreviousSelection] = useState<{
    tmdbId: string;
    mediaType: MediaType;
    title: string;
    releaseYear: string;
    originalLanguage: string;
    voteAverage: string;
    thumbnailUrl: string;
    backdropUrl: string;
  } | null>(null);
  const [tmdbId, setTmdbId] = useState(() =>
    editingPost ? String(editingPost.tmdb_id) : (draftForm?.tmdbId ?? '')
  );
  const [mediaType, setMediaType] = useState<MediaType>(
    editingPost?.media_type ?? draftForm?.mediaType ?? 'movie'
  );
  const [title, setTitle] = useState(editingPost?.title ?? draftForm?.title ?? '');
  const [slug] = useState(editingPost?.slug ?? '');
  const [releaseYear, setReleaseYear] = useState(
    editingPost?.release_year ?? draftForm?.releaseYear ?? ''
  );
  const [originalLanguage, setOriginalLanguage] = useState(
    editingPost?.original_language ?? draftForm?.originalLanguage ?? ''
  );
  const [voteAverage, setVoteAverage] = useState(() =>
    editingPost && editingPost.vote_average !== null
      ? String(editingPost.vote_average)
      : (draftForm?.voteAverage ?? '')
  );

  // Stream, artwork & publication settings (Resolution intentionally removed)
  const [videoUrl, setVideoUrl] = useState(editingPost?.video_url ?? draftForm?.videoUrl ?? '');
  const [backupServers, setBackupServers] = useState<string[]>(() =>
    editingPost ? parseVideoServers(editingPost.video_servers) : (draftForm?.backupServers ?? [])
  );
  const [thumbnailUrl, setThumbnailUrl] = useState(
    editingPost?.thumbnail_url ?? draftForm?.thumbnailUrl ?? ''
  );
  const [backdropUrl, setBackdropUrl] = useState(
    editingPost?.backdrop_url ?? draftForm?.backdropUrl ?? ''
  );
  const [releaseType, setReleaseType] = useState<ReleaseType>(() =>
    normalizeReleaseType(editingPost?.release_type ?? draftForm?.releaseType)
  );
  const [markdownContent, setMarkdownContent] = useState(
    editingPost?.markdown_content ?? draftForm?.markdownContent ?? ''
  );
  const [markdownExpanded, setMarkdownExpanded] = useState(() =>
    Boolean((editingPost?.markdown_content ?? draftForm?.markdownContent)?.trim())
  );
  const [isFeatured, setIsFeatured] = useState(() =>
    Boolean(editingPost ? editingPost.is_featured : draftForm?.isFeatured)
  );
  const [isTrending, setIsTrending] = useState(() =>
    Boolean(editingPost ? editingPost.is_trending : draftForm?.isTrending)
  );
  const [status, setStatus] = useState<PostStatus>(
    editingPost?.status ?? draftForm?.status ?? 'published'
  );
  const [publishedAtLocal, setPublishedAtLocal] = useState(() =>
    editingPost
      ? toLocalDateTimeInputValue(editingPost.published_at)
      : (draftForm?.publishedAtLocal ?? toLocalDateTimeInputValue(undefined))
  );
  const [publishedAtTouched, setPublishedAtTouched] = useState(false);

  // TV Series State
  const [seriesStatus, setSeriesStatus] = useState<SeriesStatus>(
    editingPost?.series_status ?? draftForm?.seriesStatus ?? 'Ongoing'
  );
  const [availableSeasons, setAvailableSeasons] = useState<number[]>(() => {
    const initialEps = editingPost?.episodes ?? draftForm?.episodes ?? [];
    const nums = Array.from(new Set(initialEps.map((e) => e.season_number))).sort((a, b) => a - b);
    return nums.length > 0 ? nums : [1];
  });
  const [activeSeason, setActiveSeason] = useState<number>(1);
  const [episodes, setEpisodes] = useState<EpisodeRecord[]>(
    editingPost?.episodes ?? draftForm?.episodes ?? []
  );
  const [initialEpisodesLoaded, setInitialEpisodesLoaded] = useState(
    () => !editingPost || editingPost.media_type !== 'tv'
  );
  const initialEpisodesRef = useRef<EpisodeRecord[]>(editingPost?.episodes ?? []);
  const [loadingSeasonEps, setLoadingSeasonEps] = useState(false);

  const [uploadingS3Target, setUploadingS3Target] = useState<'thumbnail' | 'backdrop' | null>(null);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [galleryInitialTab, setGalleryInitialTab] = useState<'posters' | 'backdrops'>('posters');
  const [galleryTarget, setGalleryTarget] = useState<'thumbnail' | 'backdrop'>('thumbnail');
  const [drivePickerTarget, setDrivePickerTarget] = useState<VideoFieldTarget | null>(null);
  const [s3PickerTarget, setS3PickerTarget] = useState<VideoFieldTarget | null>(null);
  const [vpsPickerTarget, setVpsPickerTarget] = useState<VideoFieldTarget | null>(null);
  const [encodeTarget, setEncodeTarget] = useState<VideoFieldTarget | null>(null);
  const [headerInfoOpen, setHeaderInfoOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsedTmdbIdNum = Number.parseInt(tmdbId, 10);
  const hasValidTmdbId = Number.isInteger(parsedTmdbIdNum) && parsedTmdbIdNum > 0;

  // Shared TMDB gallery query (language backdrops + official poster title PNG logos)
  const mediaGalleryQuery = useQuery({
    queryKey: ['tmdb-gallery', mediaType, parsedTmdbIdNum, originalLanguage || ''],
    queryFn: () => fetchMediaImageGallery(mediaType, parsedTmdbIdNum, originalLanguage),
    enabled: hasValidTmdbId,
    staleTime: 24 * 60 * 60_000,
  });

  const activeHeroBackdropMeta = useMemo(() => {
    const gallery = mediaGalleryQuery.data;
    if (!gallery || !backdropUrl.trim()) {
      return {
        language: null as string | null,
        isTextless: false,
        preferredLanguageBackdropUrl: gallery?.preferredLanguageBackdropUrl ?? null,
        preferredLogoUrl: gallery?.preferredLogoUrl ?? null,
      };
    }
    const path = extractTmdbImagePath(backdropUrl);
    const matched = path ? gallery.backdrops.find((b) => b.filePath === path) : undefined;
    return {
      language: matched?.language ?? null,
      isTextless: matched ? matched.language === null : false,
      preferredLanguageBackdropUrl: gallery.preferredLanguageBackdropUrl,
      preferredLogoUrl: gallery.preferredLogoUrl,
    };
  }, [mediaGalleryQuery.data, backdropUrl]);

  // Close autocomplete dropdown on outside click
  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (
        searchWrapperRef.current &&
        event.target instanceof Node &&
        !searchWrapperRef.current.contains(event.target)
      ) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, []);

  // Debounce unified search input (supports title query, numeric TMDB ID, or TMDB URL)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedInput(searchInput.trim());
    }, 280);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const canAutocomplete = useMemo(() => {
    if (isContentLocked || !debouncedInput) return false;
    const parsed = parseTmdbSmartInput(debouncedInput);
    if (parsed.kind === 'query') return parsed.query.length >= 2;
    return parsed.tmdbId > 0;
  }, [debouncedInput, isContentLocked]);

  const autocompleteQuery = useQuery({
    queryKey: ['cms-tmdb-autocomplete', debouncedInput],
    queryFn: () => autocompleteTmdbInput(debouncedInput),
    enabled: canAutocomplete,
    staleTime: 5 * 60_000,
  });

  const tmdbResults = useMemo(
    () => (canAutocomplete ? (autocompleteQuery.data ?? []) : []),
    [canAutocomplete, autocompleteQuery.data]
  );
  const searchingTmdb = canAutocomplete && autocompleteQuery.isFetching;
  const safeHighlightIndex =
    tmdbResults.length > 0 ? Math.min(highlightedIndex, tmdbResults.length - 1) : 0;

  // Load existing episodes & hydrate missing TMDB metadata (seasons / year) when editing a post
  useEffect(() => {
    if (!editingPost) return;
    let active = true;

    if (editingPost.media_type === 'tv') {
      void fetchAdminPostEpisodes(editingPost.id)
        .then((loaded) => {
          if (!active) return;
          initialEpisodesRef.current = loaded;
          setInitialEpisodesLoaded(true);
          if (loaded.length === 0) return;
          setEpisodes(loaded);
          const seasonNums = Array.from(new Set(loaded.map((e) => e.season_number))).sort(
            (a, b) => a - b
          );
          if (seasonNums.length > 0) {
            setAvailableSeasons((prev) =>
              Array.from(new Set([...prev, ...seasonNums])).sort((a, b) => a - b)
            );
            setActiveSeason(seasonNums[0]);
          }
        })
        .catch(() => {
          if (active) setInitialEpisodesLoaded(true);
        });
    }

    if (editingPost.media_type === 'tv') {
      void fetchMediaDetails(editingPost.media_type, editingPost.tmdb_id).then(
        ({ detail, isFallback }) => {
          if (!active || isFallback) return;
          if (detail.mediaType === 'tv' && detail.seasons.length > 0) {
            const tmdbSeasons = detail.seasons.map((s) => s.seasonNumber);
            setAvailableSeasons((prev) =>
              Array.from(new Set([...prev, ...tmdbSeasons])).sort((a, b) => a - b)
            );
          }
        }
      );
    }

    return () => {
      active = false;
    };
  }, [editingPost]);

  const applyTmdbSelection = async (
    targetType: MediaType,
    targetId: number,
    previewCard?: MediaCardItem
  ) => {
    setApplyingDetail(true);
    setError(null);
    setDropdownOpen(false);
    setSearchInput('');
    setDebouncedInput('');

    // Optimistic lock from autocomplete card so UI responds instantaneously
    if (previewCard) {
      setTmdbId(String(previewCard.tmdbId));
      setMediaType(previewCard.mediaType);
      setTitle(previewCard.title);
      if (previewCard.posterUrl) setThumbnailUrl(previewCard.posterUrl);
      if (previewCard.backdropUrl) setBackdropUrl(previewCard.backdropUrl);
      setReleaseYear(previewCard.releaseYear || '');
      setOriginalLanguage(previewCard.originalLanguage || '');
      setVoteAverage(previewCard.rating !== null ? String(previewCard.rating) : '');
      setIsContentLocked(true);
    }

    try {
      const [{ detail }, gallery] = await Promise.all([
        fetchMediaDetails(targetType, targetId),
        fetchMediaImageGallery(targetType, targetId, previewCard?.originalLanguage).catch(
          () => null
        ),
      ]);
      setTmdbId(String(detail.tmdbId));
      setMediaType(detail.mediaType);
      setTitle(detail.title);
      if (detail.posterUrl) setThumbnailUrl(detail.posterUrl);
      // Prefer a TMDB backdrop with language (EN / ID / original) instead of default No Language
      const preferredBackdrop = gallery?.preferredLanguageBackdropUrl || detail.backdropUrl;
      if (preferredBackdrop) setBackdropUrl(preferredBackdrop);
      setReleaseYear(detail.releaseYear || previewCard?.releaseYear || '');
      setOriginalLanguage(detail.originalLanguage || previewCard?.originalLanguage || '');
      setVoteAverage(
        detail.voteAverage !== null
          ? String(detail.voteAverage)
          : previewCard?.rating !== null && previewCard?.rating !== undefined
            ? String(previewCard.rating)
            : ''
      );
      if (!videoUrl.trim() && detail.trailerUrl) {
        setVideoUrl(detail.trailerUrl);
      }

      if (detail.mediaType === 'tv') {
        if (detail.seriesStatus) setSeriesStatus(detail.seriesStatus);
        if (detail.seasons.length > 0) {
          const nums = detail.seasons.map((s) => s.seasonNumber);
          setAvailableSeasons(nums);
          setActiveSeason(nums[0]);
        } else {
          setAvailableSeasons([1]);
          setActiveSeason(1);
        }
      } else {
        setEpisodes([]);
      }

      setIsContentLocked(true);
      setPreviousSelection(null);
    } catch {
      if (!previewCard) {
        setError('Gagal menarik detail metadata dari TMDB.');
      }
    } finally {
      setApplyingDetail(false);
    }
  };

  const handleResetSelectedContent = () => {
    if (isContentLocked && tmdbId) {
      setPreviousSelection({
        tmdbId,
        mediaType,
        title,
        releaseYear,
        originalLanguage,
        voteAverage,
        thumbnailUrl,
        backdropUrl,
      });
    }
    setIsContentLocked(false);
    if (!editingPost) {
      setTmdbId('');
      setTitle('');
      setMediaType('movie');
      setReleaseYear('');
      setOriginalLanguage('');
      setVoteAverage('');
      setThumbnailUrl('');
      setBackdropUrl('');
      setEpisodes([]);
      setAvailableSeasons([1]);
      setActiveSeason(1);
    }
    setSearchInput('');
    setDebouncedInput('');
    setHighlightedIndex(0);
    setError(null);
  };

  const handleCancelSwitchContent = () => {
    if (!previousSelection) return;
    setTmdbId(previousSelection.tmdbId);
    setMediaType(previousSelection.mediaType);
    setTitle(previousSelection.title);
    setReleaseYear(previousSelection.releaseYear);
    setOriginalLanguage(previousSelection.originalLanguage);
    setVoteAverage(previousSelection.voteAverage);
    setThumbnailUrl(previousSelection.thumbnailUrl);
    setBackdropUrl(previousSelection.backdropUrl);
    setIsContentLocked(true);
    setPreviousSelection(null);
    setSearchInput('');
    setDebouncedInput('');
    setDropdownOpen(false);
  };

  const handleFetchSeasonEpisodesFromTmdb = async () => {
    const parsedId = Number.parseInt(tmdbId, 10);
    if (!Number.isInteger(parsedId) || parsedId <= 0) {
      setError('Pilih konten serial TV dari TMDB terlebih dahulu untuk memuat episode.');
      return;
    }
    setLoadingSeasonEps(true);
    setError(null);
    try {
      const tmdbEps = await fetchTmdbSeasonEpisodes(parsedId, activeSeason);
      if (tmdbEps.length === 0) {
        setError(`Tidak ada daftar episode TMDB untuk Season ${activeSeason}.`);
        return;
      }
      setEpisodes((prev) => {
        const existingMap = new Map(
          prev.filter((e) => e.season_number === activeSeason).map((e) => [e.episode_number, e])
        );
        const otherSeasons = prev.filter((e) => e.season_number !== activeSeason);
        const mergedSeason = tmdbEps.map((ep) => {
          const existing = existingMap.get(ep.episodeNumber);
          return {
            season_number: activeSeason,
            episode_number: ep.episodeNumber,
            title: existing?.title || ep.name,
            video_url: existing?.video_url || '',
            video_servers: existing?.video_servers ?? null,
          };
        });
        return [...otherSeasons, ...mergedSeason].sort(
          (a, b) => a.season_number - b.season_number || a.episode_number - b.episode_number
        );
      });
    } finally {
      setLoadingSeasonEps(false);
    }
  };

  const handleAddSeason = () => {
    const nextNum = availableSeasons.length > 0 ? Math.max(...availableSeasons) + 1 : 1;
    setAvailableSeasons((prev) => [...prev, nextNum]);
    setActiveSeason(nextNum);
  };

  const activeSeasonEpisodes = useMemo(
    () =>
      episodes
        .filter((e) => e.season_number === activeSeason)
        .sort((a, b) => a.episode_number - b.episode_number),
    [episodes, activeSeason]
  );

  const handleAddManualEpisode = () => {
    const nextEpNum =
      activeSeasonEpisodes.length > 0
        ? Math.max(...activeSeasonEpisodes.map((e) => e.episode_number)) + 1
        : 1;
    setEpisodes((prev) => [
      ...prev,
      {
        season_number: activeSeason,
        episode_number: nextEpNum,
        title: `Episode ${nextEpNum}`,
        video_url: '',
      },
    ]);
  };

  const handleUpdateEpisode = (
    seasonNum: number,
    epNum: number,
    patch: Partial<Pick<EpisodeRecord, 'episode_number' | 'title' | 'video_url' | 'video_servers'>>
  ) => {
    setEpisodes((prev) =>
      prev.map((ep) =>
        ep.season_number === seasonNum && ep.episode_number === epNum ? { ...ep, ...patch } : ep
      )
    );
  };

  const handleRemoveEpisode = (seasonNum: number, epNum: number) => {
    setEpisodes((prev) =>
      prev.filter((ep) => !(ep.season_number === seasonNum && ep.episode_number === epNum))
    );
  };

  const applyUrlToVideoTarget = (target: VideoFieldTarget, url: string) => {
    if (target.kind === 'main') {
      setVideoUrl(url);
    } else if (target.kind === 'backup') {
      setBackupServers((prev) => {
        const next = [...prev];
        next[target.index] = url;
        return next;
      });
    } else if (target.kind === 'episode') {
      handleUpdateEpisode(target.seasonNumber, target.episodeNumber, {
        video_url: url,
      });
    } else if (target.kind === 'episode-backup') {
      setEpisodes((prev) =>
        prev.map((ep) => {
          if (
            ep.season_number !== target.seasonNumber ||
            ep.episode_number !== target.episodeNumber
          ) {
            return ep;
          }
          const nextServers = parseVideoServers(ep.video_servers);
          nextServers[target.index] = url;
          return { ...ep, video_servers: nextServers };
        })
      );
    }
  };

  const handleSelectDriveVideo = (video: GoogleDriveVideoItem) => {
    if (!drivePickerTarget) return;
    applyUrlToVideoTarget(drivePickerTarget, video.streamUrl);
    showToast(
      `Video "${video.name}" (${video.extension.toUpperCase()}) dipilih dari Google Drive`,
      'success'
    );
    setDrivePickerTarget(null);
  };

  const handleSelectS3Video = (video: S3VideoItem) => {
    if (!s3PickerTarget) return;
    applyUrlToVideoTarget(s3PickerTarget, video.streamUrl);
    showToast(
      `Video "${video.name}" (${video.extension.toUpperCase()}) dipilih dari S3 Bucket (${video.bucket})`,
      'success'
    );
    setS3PickerTarget(null);
  };

  const handleSelectVpsVideo = (video: {
    streamUrl: string;
    name: string;
    extension: 'mp4' | 'mkv';
  }) => {
    if (!vpsPickerTarget) return;
    applyUrlToVideoTarget(vpsPickerTarget, video.streamUrl);
    showToast(
      `Video "${video.name}" (${video.extension.toUpperCase()}) dipilih dari Server VPS`,
      'success'
    );
    setVpsPickerTarget(null);
  };

  const handleApplyEncodedVideo = (result: {
    streamUrl: string;
    name: string;
    extension: 'mp4' | 'mkv';
  }) => {
    if (!encodeTarget) return;
    applyUrlToVideoTarget(encodeTarget, result.streamUrl);
    showToast(
      `Hasil encode/subtitle "${result.name}" (${result.extension.toUpperCase()}) diterapkan`,
      'success'
    );
    setEncodeTarget(null);
  };

  const handleS3ImageUpload = async (
    target: 'thumbnail' | 'backdrop',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingS3Target(target);
    setError(null);
    try {
      const url = await uploadThumbnailToBucket(
        file,
        target === 'backdrop' ? 'backdrop' : 'poster'
      );
      if (target === 'backdrop') {
        setBackdropUrl(url);
        showToast('Gambar Hero berhasil diunggah ke S3', 'success');
      } else {
        setThumbnailUrl(url);
        showToast('Poster berhasil diunggah ke S3', 'success');
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : target === 'backdrop'
            ? 'Gagal mengunggah gambar Hero ke S3.'
            : 'Gagal mengunggah poster ke S3.';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setUploadingS3Target(null);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsedTmdbId = Number.parseInt(tmdbId, 10);
    if (!isContentLocked || !Number.isInteger(parsedTmdbId) || parsedTmdbId <= 0) {
      setError('Pilih konten melalui pencarian judul atau TMDB ID terlebih dahulu.');
      return;
    }

    const filledEpisodes =
      mediaType === 'tv'
        ? episodes
            .filter((ep) => ep.video_url.trim().length > 0)
            .map((ep) => ({
              ...ep,
              video_servers: parseVideoServers(ep.video_servers),
            }))
        : [];

    const effectiveVideoUrl = videoUrl.trim() || filledEpisodes[0]?.video_url?.trim() || '';
    if (!effectiveVideoUrl) {
      setError('URL Video Server 1 wajib diisi (atau isi minimal 1 URL Episode untuk Serial TV).');
      return;
    }
    if (!thumbnailUrl.trim()) {
      setError('URL Poster / Thumbnail wajib diisi.');
      return;
    }

    const isoPublished = publishedAtTouched
      ? publishedAtLocal
        ? new Date(publishedAtLocal).toISOString()
        : new Date().toISOString()
      : editingPost
        ? editingPost.published_at
        : new Date().toISOString();

    const cleanedBackupServers = backupServers
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
      .slice(0, 4);

    const tmdbChangedOnEdit = Boolean(editingPost && parsedTmdbId !== editingPost.tmdb_id);
    const payload: SavePostInput = {
      tmdb_id: parsedTmdbId,
      media_type: mediaType,
      title: title.trim() || `TMDB #${parsedTmdbId}`,
      slug: tmdbChangedOnEdit ? undefined : slug.trim() || undefined,
      video_url: effectiveVideoUrl,
      video_servers: cleanedBackupServers,
      thumbnail_url: thumbnailUrl.trim(),
      backdrop_url: backdropUrl.trim() || null,
      release_type: releaseType,
      quality_label: releaseType,
      series_status: mediaType === 'tv' ? seriesStatus : null,
      release_year: releaseYear.trim() || null,
      original_language: originalLanguage.trim() || null,
      vote_average: voteAverage ? Number(voteAverage) : null,
      markdown_content: markdownContent.trim() || null,
      is_featured: isFeatured,
      is_trending: isTrending,
      status,
      published_at: isoPublished,
      episodes: mediaType === 'tv' ? filledEpisodes : undefined,
    };

    if (editingPost && (editingPost.media_type !== 'tv' || initialEpisodesLoaded)) {
      const existingServers = parseVideoServers(editingPost.video_servers);
      const existingVote =
        editingPost.vote_average !== null && editingPost.vote_average !== undefined
          ? Math.round(Number(editingPost.vote_average) * 10) / 10
          : null;
      const incomingVote =
        payload.vote_average !== null && payload.vote_average !== undefined
          ? Math.round(Number(payload.vote_average) * 10) / 10
          : null;

      const sameMainFields =
        editingPost.tmdb_id === payload.tmdb_id &&
        editingPost.media_type === payload.media_type &&
        editingPost.title.trim() === payload.title &&
        editingPost.video_url.trim() === payload.video_url &&
        JSON.stringify(existingServers) === JSON.stringify(cleanedBackupServers) &&
        editingPost.thumbnail_url.trim() === payload.thumbnail_url &&
        (editingPost.backdrop_url?.trim() || null) === (payload.backdrop_url || null) &&
        normalizeReleaseType(editingPost.release_type) === payload.release_type &&
        (editingPost.series_status ?? null) === (payload.series_status ?? null) &&
        (editingPost.release_year?.trim() || null) === (payload.release_year || null) &&
        (editingPost.original_language?.trim().toLowerCase() || null) ===
          (payload.original_language?.toLowerCase() || null) &&
        existingVote === incomingVote &&
        (editingPost.markdown_content?.trim() || null) === (payload.markdown_content || null) &&
        Boolean(editingPost.is_featured) === Boolean(payload.is_featured) &&
        Boolean(editingPost.is_trending) === Boolean(payload.is_trending) &&
        editingPost.status === payload.status &&
        editingPost.published_at === payload.published_at;

      const sameEpisodes =
        payload.media_type !== 'tv' ||
        (() => {
          const initEps = initialEpisodesRef.current;
          if (initEps.length !== filledEpisodes.length) return false;
          const sortKey = (s: number, epNum: number) => s * 100_000 + epNum;
          const sortedA = [...initEps].sort(
            (a, b) =>
              sortKey(a.season_number, a.episode_number) -
              sortKey(b.season_number, b.episode_number)
          );
          const sortedB = [...filledEpisodes].sort(
            (a, b) =>
              sortKey(a.season_number, a.episode_number) -
              sortKey(b.season_number, b.episode_number)
          );
          return sortedA.every((a, i) => {
            const b = sortedB[i];
            return (
              a.season_number === b.season_number &&
              a.episode_number === b.episode_number &&
              (a.title?.trim() || null) === (b.title?.trim() || null) &&
              a.video_url.trim() === b.video_url.trim() &&
              JSON.stringify(parseVideoServers(a.video_servers)) ===
                JSON.stringify(parseVideoServers(b.video_servers))
            );
          });
        })();

      if (sameMainFields && sameEpisodes) {
        showToast('Tidak ada perubahan — waktu konten tidak diubah');
        onClose();
        return;
      }
    }

    setSaving(true);
    try {
      if (editingPost) {
        const res = await updateAdminPost(editingPost.id, payload);
        if (res.unchanged) {
          showToast('Tidak ada perubahan — waktu konten tidak diubah');
        } else {
          const replaceNote = formatHighlightReplacementNote(res.replaced);
          showToast(`Perubahan "${payload.title}" disimpan${replaceNote}`, 'success');
          onSaved();
        }
      } else {
        const res = await createAdminPost(payload);
        clearPendingPostDraft();
        const replaceNote = formatHighlightReplacementNote(res.replaced);
        showToast(`"${payload.title}" berhasil dipublikasikan${replaceNote}`, 'success');
        onSaved();
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan postingan.');
    } finally {
      setSaving(false);
    }
  };

  const numericFallbackId = useMemo(() => {
    const parsed = parseTmdbSmartInput(debouncedInput);
    return parsed.kind === 'id' && parsed.tmdbId > 0 ? parsed.tmdbId : null;
  }, [debouncedInput]);

  return (
    <DialogContent mobileFullScreen className="sm:max-w-2xl">
      {/* Compact Sticky Header */}
      <DialogHeader className="mb-0 shrink-0 border-b border-line px-4 pt-[max(0.625rem,env(safe-area-inset-top))] pr-11 pb-2.5 sm:px-6 sm:py-3.5 sm:pr-12">
        <div className="flex items-center gap-2">
          <DialogTitle className="truncate text-base font-semibold sm:text-lg">
            {editingPost ? 'Edit Konten Katalog' : 'Tambah Konten Baru'}
          </DialogTitle>
          <button
            type="button"
            onClick={() => setHeaderInfoOpen((prev) => !prev)}
            aria-expanded={headerInfoOpen}
            aria-label="Informasi pengisian metadata TMDB"
            title="Info pengisian form"
            className={cn(
              'inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors',
              headerInfoOpen
                ? 'bg-indigo-500/20 text-indigo-200 ring-1 ring-indigo-400/40'
                : 'text-zinc-400 hover:bg-white/8 hover:text-white'
            )}
          >
            <Info className="size-3.5" />
          </button>
        </div>
        <DialogDescription className="sr-only">
          {editingPost
            ? 'Ganti data TMDB kapan saja atau perbarui tautan stream, episode, dan status publikasi.'
            : 'Ketik judul atau TMDB ID untuk mengisi metadata secara otomatis.'}
        </DialogDescription>
      </DialogHeader>

      {/* Scrollable Form Body */}
      <form
        id="cms-post-form"
        onSubmit={handleSubmit}
        className="flex-1 space-y-4 overflow-y-auto px-4 py-3.5 sm:px-6 sm:py-4"
      >
        {headerInfoOpen ? (
          <div className="flex items-start justify-between gap-2.5 rounded-xl border border-indigo-400/25 bg-indigo-500/8 px-3 py-2.5 text-xs leading-relaxed text-zinc-300">
            <p>
              {editingPost
                ? 'Ganti data TMDB kapan saja atau perbarui tautan stream, episode, dan status publikasi. Hanya tipe konten & tahun rilis yang terkunci otomatis.'
                : 'Ketik judul atau TMDB ID untuk mengisi metadata secara otomatis (tipe konten & tahun rilis terkunci otomatis).'}
            </p>
            <button
              type="button"
              onClick={() => setHeaderInfoOpen(false)}
              aria-label="Tutup informasi"
              className="mt-0.5 shrink-0 cursor-pointer rounded-md p-0.5 text-zinc-400 hover:text-white"
            >
              <X className="size-3.5" />
            </button>
          </div>
        ) : null}

        {error ? (
          <div className="rounded-xl border border-rose-500/35 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        ) : null}

        {!editingPost && pendingDraft?.appliedStreamUrl ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/12 px-3.5 py-2.5 text-xs text-emerald-100">
            <span className="inline-flex items-center gap-2">
              <CheckCircle2 className="size-4 shrink-0 text-emerald-400" />
              <span>
                <strong>{formatTargetUrlLabel(pendingDraft.target.label)}</strong> otomatis terisi
                dari hasil upload{' '}
                <strong>
                  {pendingDraft.appliedDestination === 'gdrive'
                    ? 'Google Drive'
                    : pendingDraft.appliedDestination === 's3'
                      ? 'S3 Bucket'
                      : 'VPS'}
                </strong>
                . Klik <strong>Publikasikan</strong> untuk menyimpan konten.
              </span>
            </span>
            <button
              type="button"
              onClick={() => clearPendingPostDraft()}
              className="shrink-0 cursor-pointer rounded-md border border-white/15 px-2 py-0.5 text-[11px] text-zinc-200 hover:bg-white/10"
            >
              Buang Draft
            </button>
          </div>
        ) : null}

        {/* 1. Unified Content Picker (Single Form — Title or TMDB ID Autocomplete) + Locked Metadata */}
        <div className="space-y-3 rounded-2xl border border-line bg-elevated/45 p-3.5">
          <div ref={searchWrapperRef} className="relative">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label
                htmlFor="cms-tmdb-autocomplete"
                className="font-mono text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase"
              >
                Konten TMDB (Judul atau ID) <span className="text-rose-400">*</span>
              </label>
              {isContentLocked ? (
                <span className="inline-flex items-center gap-1 font-mono text-[10px] text-emerald-300">
                  <Lock className="size-2.5" />
                  Tipe &amp; Tahun Terkunci
                </span>
              ) : previousSelection ? (
                <button
                  type="button"
                  onClick={handleCancelSwitchContent}
                  className="inline-flex cursor-pointer items-center gap-1 font-mono text-[10px] text-indigo-300 hover:text-indigo-200"
                >
                  <X className="size-2.5" />
                  Batal Ganti
                </button>
              ) : null}
            </div>

            {isContentLocked ? (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-primary/40 bg-primary/10 p-2.5">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="aspect-[2/3] w-10 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-card">
                    <PosterImage src={thumbnailUrl} alt={title} compact />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-semibold text-white">{title}</p>
                      {applyingDetail ? (
                        <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" />
                      ) : null}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <Badge variant="muted" className="normal-case">
                        TMDB #{tmdbId}
                      </Badge>
                      {voteAverage && Number(voteAverage) > 0 ? (
                        <Badge variant="amber">
                          <Star className="size-2.5 fill-amber-400 text-amber-400" />
                          {Number(voteAverage).toFixed(1)}
                        </Badge>
                      ) : null}
                      {originalLanguage ? (
                        <Badge variant="glass">{originalLanguage.toUpperCase()}</Badge>
                      ) : null}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleResetSelectedContent}
                  aria-label="Ganti pilihan konten TMDB"
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-card px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-white/25 hover:text-white"
                >
                  <RefreshCw className="size-3" />
                  Ganti TMDB
                </button>
              </div>
            ) : (
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-zinc-500" />
                <Input
                  id="cms-tmdb-autocomplete"
                  value={searchInput}
                  autoFocus
                  autoComplete="off"
                  placeholder="Ketik judul film/serial atau masukkan TMDB ID (mis. 157336)..."
                  className="pr-9 pl-10"
                  onFocus={() => setDropdownOpen(true)}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSearchInput(val);
                    setHighlightedIndex(0);
                    setDropdownOpen(true);
                    const parsed = parseTmdbSmartInput(val.trim());
                    if (parsed.kind === 'url' && parsed.tmdbId > 0) {
                      void applyTmdbSelection(parsed.mediaType, parsed.tmdbId);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown' && tmdbResults.length > 0) {
                      e.preventDefault();
                      setDropdownOpen(true);
                      setHighlightedIndex((prev) => (prev + 1) % tmdbResults.length);
                    } else if (e.key === 'ArrowUp' && tmdbResults.length > 0) {
                      e.preventDefault();
                      setDropdownOpen(true);
                      setHighlightedIndex(
                        (prev) => (prev - 1 + tmdbResults.length) % tmdbResults.length
                      );
                    } else if (e.key === 'Enter') {
                      e.preventDefault();
                      if (dropdownOpen && tmdbResults[safeHighlightIndex]) {
                        const chosen = tmdbResults[safeHighlightIndex];
                        void applyTmdbSelection(chosen.mediaType, chosen.tmdbId, chosen);
                      }
                    } else if (e.key === 'Escape') {
                      setDropdownOpen(false);
                    }
                  }}
                />
                {searchingTmdb || applyingDetail ? (
                  <Loader2 className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 animate-spin text-primary" />
                ) : searchInput ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput('');
                      setDebouncedInput('');
                      setHighlightedIndex(0);
                    }}
                    aria-label="Bersihkan pencarian"
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded-full p-1 text-zinc-400 transition-colors hover:text-white"
                  >
                    <X className="size-3.5" />
                  </button>
                ) : null}
              </div>
            )}

            {/* Instant Autocomplete Results Dropdown */}
            {!isContentLocked && dropdownOpen && canAutocomplete ? (
              <div className="absolute inset-x-0 top-full z-30 mt-1.5 max-h-64 overflow-y-auto rounded-xl border border-white/15 bg-card p-1.5 shadow-2xl">
                {searchingTmdb && tmdbResults.length === 0 ? (
                  <div className="flex items-center justify-center gap-2 py-6 text-xs text-muted-foreground">
                    <Loader2 className="size-4 animate-spin text-primary" />
                    <span>Mencari otomatis di TMDB...</span>
                  </div>
                ) : tmdbResults.length > 0 ? (
                  <div className="space-y-0.5">
                    <p className="px-2 py-1 font-mono text-[10px] tracking-wider text-muted-foreground uppercase">
                      Pilih Konten TMDB ({tmdbResults.length})
                    </p>
                    {tmdbResults.map((item, idx) => {
                      const active = idx === safeHighlightIndex;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onMouseEnter={() => setHighlightedIndex(idx)}
                          onClick={() => void applyTmdbSelection(item.mediaType, item.tmdbId, item)}
                          className={cn(
                            'flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg p-1.5 text-left transition-colors',
                            active ? 'bg-white/10' : 'hover:bg-white/6'
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <div className="aspect-[2/3] w-8 shrink-0 overflow-hidden rounded bg-elevated">
                              <PosterImage src={item.posterUrl} alt={item.title} compact />
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-xs font-medium text-white sm:text-sm">
                                {item.title}
                              </p>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-400">
                                <span className="inline-flex items-center gap-1 font-medium text-zinc-200">
                                  {item.mediaType === 'tv' ? (
                                    <>
                                      <Tv className="size-3 text-indigo-300" /> Serial TV
                                    </>
                                  ) : (
                                    <>
                                      <Film className="size-3 text-indigo-300" /> Movie
                                    </>
                                  )}
                                </span>
                                <span>• {item.releaseYear || 'N/A'}</span>
                                <span className="font-mono text-[10px] text-zinc-500">
                                  #{item.tmdbId}
                                </span>
                                {typeof item.rating === 'number' && item.rating > 0 ? (
                                  <span className="inline-flex items-center gap-0.5 text-amber-300">
                                    • <Star className="size-2.5 fill-amber-400 text-amber-400" />
                                    {item.rating.toFixed(1)}
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          </div>
                          <Badge variant={active ? 'accent' : 'muted'} className="shrink-0">
                            Pilih
                          </Badge>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="space-y-2.5 px-3 py-4 text-center">
                    <p className="text-xs text-muted-foreground">
                      Tidak ditemukan hasil TMDB untuk &ldquo;{debouncedInput}&rdquo;.
                    </p>
                    {numericFallbackId ? (
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <Button
                          type="button"
                          variant="glass"
                          size="sm"
                          onClick={() => void applyTmdbSelection('movie', numericFallbackId)}
                        >
                          <Film className="size-3.5" />
                          Gunakan ID #{numericFallbackId} (Movie)
                        </Button>
                        <Button
                          type="button"
                          variant="glass"
                          size="sm"
                          onClick={() => void applyTmdbSelection('tv', numericFallbackId)}
                        >
                          <Tv className="size-3.5" />
                          Gunakan ID #{numericFallbackId} (TV)
                        </Button>
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            ) : null}
          </div>

          {/* Editable Display Title once TMDB item is chosen */}
          {isContentLocked ? (
            <div>
              <label
                htmlFor="cms-post-title"
                className="mb-1 block text-[11px] font-medium text-zinc-400"
              >
                Judul Konten (Dapat Diedit)
              </label>
              <Input
                id="cms-post-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Judul film atau serial..."
                className="h-9 text-xs sm:text-sm"
              />
            </div>
          ) : null}

          {/* Locked Critical Fields: Media Type (Movie / TV) & Release Year */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 flex items-center justify-between text-[11px] font-medium text-zinc-400">
                <span>Tipe Konten</span>
                {isContentLocked ? <Lock className="size-3 text-zinc-500" /> : null}
              </label>
              <div
                aria-readonly="true"
                className={cn(
                  'flex h-9 items-center justify-between rounded-xl border px-3 text-xs font-medium select-none',
                  isContentLocked
                    ? 'border-line bg-card/90 text-zinc-100'
                    : 'border-dashed border-line bg-card/40 text-zinc-500'
                )}
              >
                {isContentLocked ? (
                  <span className="inline-flex items-center gap-1.5">
                    {mediaType === 'tv' ? (
                      <>
                        <Tv className="size-3.5 text-indigo-400" />
                        Serial TV
                      </>
                    ) : (
                      <>
                        <Film className="size-3.5 text-indigo-400" />
                        Movie (Film)
                      </>
                    )}
                  </span>
                ) : (
                  <span>Otomatis dari TMDB</span>
                )}
              </div>
            </div>

            <div>
              <label className="mb-1 flex items-center justify-between text-[11px] font-medium text-zinc-400">
                <span>Tahun Rilis</span>
                {isContentLocked ? <Lock className="size-3 text-zinc-500" /> : null}
              </label>
              <div
                aria-readonly="true"
                className={cn(
                  'flex h-9 items-center justify-between rounded-xl border px-3 text-xs font-medium select-none',
                  isContentLocked
                    ? 'border-line bg-card/90 font-mono text-zinc-100'
                    : 'border-dashed border-line bg-card/40 text-zinc-500'
                )}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="size-3.5 text-zinc-500" />
                  {isContentLocked ? releaseYear || '—' : 'Otomatis dari TMDB'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* 2. Video Stream URL (Server 1) + Optional Backup Servers (Server 2-5) */}
        <div className="space-y-2">
          <label
            htmlFor="cms-video-url-main"
            className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-zinc-200"
          >
            <Video className="size-3.5 text-indigo-400" />
            {mediaType === 'tv' ? 'URL Video Default / Trailer' : 'URL Video — Server 1'}
            <Badge variant={mediaType === 'tv' ? 'muted' : 'accent'}>
              {mediaType === 'tv' ? 'Opsional jika Episode diisi' : 'Wajib'}
            </Badge>
          </label>

          <Input
            id="cms-video-url-main"
            value={videoUrl}
            onChange={(e) => setVideoUrl(e.target.value)}
            placeholder="https://cdn.example.com/stream.mp4 atau .m3u8"
            required={mediaType !== 'tv' || episodes.every((e) => !e.video_url.trim())}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <UploadVideoDropdown
                target={{
                  kind: 'main',
                  label: mediaType === 'tv' ? 'URL Video Default' : 'URL Video — Server 1',
                }}
                gdriveConnected={gdriveConnected}
                s3Configured={s3Configured}
                vpsConfigured={vpsConfigured}
                onSelectDrive={setDrivePickerTarget}
                onSelectS3={setS3PickerTarget}
                onSelectVps={setVpsPickerTarget}
              />

              {vpsConfigured ? (
                <button
                  type="button"
                  onClick={() =>
                    setEncodeTarget({
                      kind: 'main',
                      label: mediaType === 'tv' ? 'URL Video Default' : 'URL Video — Server 1',
                      currentUrl: videoUrl,
                    })
                  }
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-indigo-400/35 bg-indigo-500/12 px-2.5 text-xs font-medium text-indigo-200 transition-colors hover:border-indigo-400/60 hover:bg-indigo-500/22 hover:text-white"
                >
                  <Wand2 className="size-3.5 text-indigo-300" />
                  Encode / Subtitle
                </button>
              ) : null}
            </div>

            {backupServers.length < 4 ? (
              <button
                type="button"
                onClick={() => setBackupServers((prev) => [...prev, ''].slice(0, 4))}
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-line bg-transparent px-2.5 text-xs font-medium text-zinc-300 transition-colors hover:border-white/20 hover:bg-white/6 hover:text-white"
              >
                <Plus className="size-3.5 text-indigo-400" />
                Server Cadangan ({backupServers.length}/4)
              </button>
            ) : null}
          </div>

          {backupServers.length > 0 ? (
            <div className="space-y-1.5 rounded-xl border border-line bg-elevated/40 p-2.5">
              {backupServers.map((serverUrl, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <span className="w-15 shrink-0 font-mono text-[11px] text-zinc-400">
                    Server {idx + 2}
                  </span>
                  <Input
                    value={serverUrl}
                    onChange={(e) => {
                      const next = [...backupServers];
                      next[idx] = e.target.value;
                      setBackupServers(next);
                    }}
                    placeholder={`URL Server ${idx + 2} (.mp4 / .m3u8)`}
                    className="h-8 text-xs"
                  />
                  <UploadVideoDropdown
                    compact
                    target={{
                      kind: 'backup',
                      index: idx,
                      label: `Server ${idx + 2}`,
                    }}
                    gdriveConnected={gdriveConnected}
                    s3Configured={s3Configured}
                    vpsConfigured={vpsConfigured}
                    onSelectDrive={setDrivePickerTarget}
                    onSelectS3={setS3PickerTarget}
                    onSelectVps={setVpsPickerTarget}
                  />
                  {vpsConfigured ? (
                    <button
                      type="button"
                      onClick={() =>
                        setEncodeTarget({
                          kind: 'backup',
                          index: idx,
                          label: `Server ${idx + 2}`,
                          currentUrl: serverUrl,
                        })
                      }
                      title="Encode Video / Tambah Subtitle (VPS)"
                      aria-label={`Encode atau tambah subtitle untuk Server ${idx + 2}`}
                      className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-indigo-400/30 bg-indigo-500/12 text-indigo-300 transition-colors hover:bg-indigo-500/20 hover:text-white"
                    >
                      <Wand2 className="size-3.5" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() =>
                      setBackupServers((prev) => prev.filter((_, itemIdx) => itemIdx !== idx))
                    }
                    aria-label={`Hapus Server ${idx + 2}`}
                    className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-zinc-400 hover:bg-rose-500/15 hover:text-rose-300"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}
        </div>

        {/* 3. TV Series Episode Management (Only when locked mediaType === 'tv') */}
        {isContentLocked && mediaType === 'tv' ? (
          <section className="space-y-3 rounded-2xl border border-indigo-500/25 bg-indigo-500/6 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-indigo-300 uppercase">
                <Tv className="size-4" />
                Manajemen Episode Serial TV
              </div>

              <div className="inline-flex items-center rounded-lg border border-line bg-card p-0.5">
                {(['Ongoing', 'Complete'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setSeriesStatus(st)}
                    className={cn(
                      'cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors',
                      seriesStatus === st
                        ? 'bg-primary-strong text-white'
                        : 'text-zinc-400 hover:text-white'
                    )}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {availableSeasons.map((sNum) => (
                  <button
                    key={sNum}
                    type="button"
                    onClick={() => setActiveSeason(sNum)}
                    className={cn(
                      'cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors',
                      activeSeason === sNum
                        ? 'border-indigo-400/60 bg-indigo-500/25 text-white'
                        : 'border-line bg-card/60 text-zinc-400 hover:text-white'
                    )}
                  >
                    S{sNum}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={handleAddSeason}
                  className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-dashed border-line px-2 text-xs text-zinc-300 hover:border-white/25 hover:text-white"
                >
                  <Plus className="size-3" />
                  Season
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="glass"
                  size="sm"
                  onClick={() => void handleFetchSeasonEpisodesFromTmdb()}
                  disabled={loadingSeasonEps}
                  className="h-7 px-2.5 text-xs"
                >
                  {loadingSeasonEps ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : (
                    <Download className="size-3" />
                  )}
                  Auto-Muat TMDB
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleAddManualEpisode}
                  className="h-7 px-2.5 text-xs"
                >
                  <Plus className="size-3" />
                  Episode
                </Button>
              </div>
            </div>

            {activeSeasonEpisodes.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line py-3.5 text-center text-xs text-zinc-500">
                Belum ada episode di Season {activeSeason}. Klik &ldquo;Auto-Muat TMDB&rdquo; atau
                &ldquo;+ Episode&rdquo;.
              </p>
            ) : (
              <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                {activeSeasonEpisodes.map((ep) => {
                  const epServers = parseVideoServers(ep.video_servers);
                  return (
                    <div
                      key={`${ep.season_number}-${ep.episode_number}`}
                      className="space-y-2 rounded-xl border border-line bg-black/35 p-2.5"
                    >
                      <div className="grid grid-cols-12 items-center gap-2">
                        <Input
                          type="number"
                          min={1}
                          value={ep.episode_number}
                          onChange={(e) =>
                            handleUpdateEpisode(ep.season_number, ep.episode_number, {
                              episode_number: Math.max(1, Number.parseInt(e.target.value, 10) || 1),
                            })
                          }
                          aria-label="Nomor episode"
                          className="col-span-3 h-8 px-2 text-center font-mono text-xs sm:col-span-2"
                        />
                        <Input
                          value={ep.title || ''}
                          onChange={(e) =>
                            handleUpdateEpisode(ep.season_number, ep.episode_number, {
                              title: e.target.value,
                            })
                          }
                          placeholder={`Episode ${ep.episode_number}`}
                          className="col-span-8 h-8 px-2 text-xs sm:col-span-4"
                        />
                        <div className="order-last col-span-12 flex items-center gap-1 sm:order-0 sm:col-span-5">
                          <Input
                            value={ep.video_url}
                            onChange={(e) =>
                              handleUpdateEpisode(ep.season_number, ep.episode_number, {
                                video_url: e.target.value,
                              })
                            }
                            placeholder="URL Server 1 (.mp4 / .m3u8)..."
                            className="h-8 px-2 text-xs"
                          />
                          <UploadVideoDropdown
                            compact
                            target={{
                              kind: 'episode',
                              seasonNumber: ep.season_number,
                              episodeNumber: ep.episode_number,
                              label: `Season ${ep.season_number} Episode ${ep.episode_number}`,
                            }}
                            gdriveConnected={gdriveConnected}
                            s3Configured={s3Configured}
                            vpsConfigured={vpsConfigured}
                            onSelectDrive={setDrivePickerTarget}
                            onSelectS3={setS3PickerTarget}
                            onSelectVps={setVpsPickerTarget}
                          />
                          {vpsConfigured ? (
                            <button
                              type="button"
                              onClick={() =>
                                setEncodeTarget({
                                  kind: 'episode',
                                  seasonNumber: ep.season_number,
                                  episodeNumber: ep.episode_number,
                                  label: `Season ${ep.season_number} Episode ${ep.episode_number}`,
                                  currentUrl: ep.video_url,
                                })
                              }
                              title="Encode / Tambah Subtitle (VPS)"
                              aria-label={`Encode atau tambah subtitle untuk S${ep.season_number}E${ep.episode_number}`}
                              className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-indigo-400/30 bg-indigo-500/12 text-indigo-300 transition-colors hover:bg-indigo-500/20 hover:text-white"
                            >
                              <Wand2 className="size-3.5" />
                            </button>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveEpisode(ep.season_number, ep.episode_number)}
                          aria-label={`Hapus episode ${ep.episode_number}`}
                          className="col-span-1 flex h-8 cursor-pointer items-center justify-center rounded-lg text-zinc-400 hover:bg-rose-500/15 hover:text-rose-300"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>

                      {epServers.length > 0 ? (
                        <div className="space-y-1.5 border-t border-line pt-2">
                          {epServers.map((srvUrl, srvIdx) => (
                            <div key={srvIdx} className="flex items-center gap-1.5">
                              <span className="w-14 shrink-0 font-mono text-[10px] text-zinc-400">
                                Server {srvIdx + 2}
                              </span>
                              <Input
                                value={srvUrl}
                                onChange={(e) => {
                                  const next = [...epServers];
                                  next[srvIdx] = e.target.value;
                                  handleUpdateEpisode(ep.season_number, ep.episode_number, {
                                    video_servers: next,
                                  });
                                }}
                                placeholder={`URL Server ${srvIdx + 2} (opsional)`}
                                className="h-7 px-2 text-xs"
                              />
                              <UploadVideoDropdown
                                compact
                                size="xs"
                                target={{
                                  kind: 'episode-backup',
                                  seasonNumber: ep.season_number,
                                  episodeNumber: ep.episode_number,
                                  index: srvIdx,
                                  label: `S${ep.season_number}E${ep.episode_number} — Server ${srvIdx + 2}`,
                                }}
                                gdriveConnected={gdriveConnected}
                                s3Configured={s3Configured}
                                vpsConfigured={vpsConfigured}
                                onSelectDrive={setDrivePickerTarget}
                                onSelectS3={setS3PickerTarget}
                                onSelectVps={setVpsPickerTarget}
                              />
                              {vpsConfigured ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEncodeTarget({
                                      kind: 'episode-backup',
                                      seasonNumber: ep.season_number,
                                      episodeNumber: ep.episode_number,
                                      index: srvIdx,
                                      label: `S${ep.season_number}E${ep.episode_number} — Server ${srvIdx + 2}`,
                                      currentUrl: srvUrl,
                                    })
                                  }
                                  title="Encode / Tambah Subtitle (VPS)"
                                  aria-label={`Encode atau tambah subtitle untuk S${ep.season_number}E${ep.episode_number} Server ${srvIdx + 2}`}
                                  className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-indigo-400/30 bg-indigo-500/12 text-indigo-300 transition-colors hover:bg-indigo-500/20 hover:text-white"
                                >
                                  <Wand2 className="size-3" />
                                </button>
                              ) : null}
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateEpisode(ep.season_number, ep.episode_number, {
                                    video_servers: epServers.filter((_, i) => i !== srvIdx),
                                  })
                                }
                                aria-label={`Hapus Server ${srvIdx + 2}`}
                                className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-zinc-400 hover:bg-rose-500/15 hover:text-rose-300"
                              >
                                <Trash2 className="size-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      ) : null}

                      {epServers.length < 4 ? (
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateEpisode(ep.season_number, ep.episode_number, {
                              video_servers: [...epServers, ''],
                            })
                          }
                          className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-indigo-300 transition-colors hover:text-indigo-200"
                        >
                          <Plus className="size-3" />
                          Server Cadangan ({epServers.length + 2}/5)
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ) : null}

        {/* 4. Compact Side-by-Side Artwork Inputs (Poster Thumbnail & Hero Backdrop) */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5 rounded-xl border border-line bg-elevated/30 p-3">
            <div className="flex items-center justify-between gap-1.5">
              <label className="flex items-center gap-1.5 text-xs font-medium text-zinc-200">
                <ImageIcon className="size-3.5 text-indigo-400" />
                Poster <Badge variant="accent">Wajib</Badge>
              </label>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={!hasValidTmdbId}
                  onClick={() => {
                    setGalleryTarget('thumbnail');
                    setGalleryInitialTab('posters');
                    setGalleryOpen(true);
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-line bg-card px-2 py-1 text-[11px] font-medium text-zinc-200 transition-colors hover:border-white/25 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Images className="size-3 text-indigo-400" />
                  Galeri
                </button>
                {s3Enabled ? (
                  <label
                    title="Unggah poster ke S3 Bucket"
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-1 rounded-md border border-indigo-400/35 bg-indigo-500/15 px-2 py-1 text-[11px] font-medium text-indigo-200 transition-colors hover:bg-indigo-500/25',
                      uploadingS3Target !== null && 'pointer-events-none opacity-60'
                    )}
                  >
                    {uploadingS3Target === 'thumbnail' ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : (
                      <Upload className="size-3" />
                    )}
                    S3
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/avif"
                      className="hidden"
                      onChange={(e) => void handleS3ImageUpload('thumbnail', e)}
                      disabled={uploadingS3Target !== null}
                    />
                  </label>
                ) : null}
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <div className="aspect-[2/3] w-9 shrink-0 overflow-hidden rounded-md border border-line bg-card">
                {thumbnailUrl ? (
                  <PosterImage src={thumbnailUrl} alt="Poster" compact />
                ) : (
                  <div className="flex size-full items-center justify-center text-zinc-600">
                    <Film className="size-3.5" />
                  </div>
                )}
              </div>
              <Input
                value={thumbnailUrl}
                onChange={(e) => setThumbnailUrl(e.target.value)}
                placeholder="https://image.tmdb.org/t/p/w342/..."
                className="h-9 text-xs"
                required
              />
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-line bg-elevated/30 p-3">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <label className="flex items-center gap-1.5 text-xs font-medium text-zinc-200">
                <Globe className="size-3.5 text-indigo-400" />
                URL Hero &amp; Player
                {activeHeroBackdropMeta.language ? (
                  <Badge variant="accent">{activeHeroBackdropMeta.language.toUpperCase()}</Badge>
                ) : activeHeroBackdropMeta.isTextless ? (
                  <Badge variant="emerald">Tanpa Teks + Judul</Badge>
                ) : null}
              </label>
              <div className="flex items-center gap-1">
                {activeHeroBackdropMeta.isTextless &&
                activeHeroBackdropMeta.preferredLanguageBackdropUrl ? (
                  <button
                    type="button"
                    onClick={() =>
                      setBackdropUrl(activeHeroBackdropMeta.preferredLanguageBackdropUrl!)
                    }
                    title="Ganti ke backdrop berbahasa dari TMDB"
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-primary/40 bg-primary/15 px-2 py-1 text-[11px] font-medium text-indigo-200 transition-colors hover:bg-primary/25"
                  >
                    <Globe className="size-3" />
                    Pakai Bahasa
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={!hasValidTmdbId}
                  onClick={() => {
                    setGalleryTarget('backdrop');
                    setGalleryInitialTab('backdrops');
                    setGalleryOpen(true);
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-line bg-card px-2 py-1 text-[11px] font-medium text-zinc-200 transition-colors hover:border-white/25 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Images className="size-3 text-indigo-400" />
                  Galeri
                </button>
                {s3Enabled ? (
                  <label
                    title="Unggah gambar Hero ke S3 Bucket"
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-1 rounded-md border border-indigo-400/35 bg-indigo-500/15 px-2 py-1 text-[11px] font-medium text-indigo-200 transition-colors hover:bg-indigo-500/25',
                      uploadingS3Target !== null && 'pointer-events-none opacity-60'
                    )}
                  >
                    {uploadingS3Target === 'backdrop' ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : (
                      <Upload className="size-3" />
                    )}
                    S3
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/avif"
                      className="hidden"
                      onChange={(e) => void handleS3ImageUpload('backdrop', e)}
                      disabled={uploadingS3Target !== null}
                    />
                  </label>
                ) : null}
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <div className="relative aspect-video w-20 shrink-0 overflow-hidden rounded-md border border-line bg-card">
                {backdropUrl ? (
                  <>
                    <PosterImage src={backdropUrl} alt="Backdrop Hero" compact />
                    {activeHeroBackdropMeta.isTextless ? (
                      <div className="pointer-events-none absolute inset-0 flex items-end bg-linear-to-t from-black/85 via-black/25 to-transparent p-1.5">
                        {activeHeroBackdropMeta.preferredLogoUrl ? (
                          <img
                            src={activeHeroBackdropMeta.preferredLogoUrl}
                            alt={title || 'Judul Poster'}
                            className="max-h-5 w-auto max-w-[85%] object-contain object-left drop-shadow"
                          />
                        ) : title ? (
                          <span className="line-clamp-1 text-[9px] font-semibold text-white">
                            {title}
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </>
                ) : (
                  <div className="flex size-full items-center justify-center text-zinc-600">
                    <ImageIcon className="size-3.5" />
                  </div>
                )}
              </div>
              <Input
                value={backdropUrl}
                onChange={(e) => setBackdropUrl(e.target.value)}
                placeholder="https://image.tmdb.org/t/p/w1280/..."
                className="h-9 text-xs"
              />
            </div>
          </div>
        </div>

        {/* 5. Release Source, Status & Publish Schedule (Resolution Form Removed) */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">Sumber Rilisan</label>
            <div className="grid h-10 grid-cols-3 gap-1 rounded-xl border border-line bg-card p-1">
              {RELEASE_TYPE_OPTIONS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setReleaseType(opt)}
                  className={cn(
                    'cursor-pointer rounded-lg text-xs font-medium transition-colors',
                    releaseType === opt
                      ? 'bg-primary-strong text-white shadow-sm'
                      : 'text-zinc-400 hover:text-white'
                  )}
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">Status</label>
            <div className="grid h-10 grid-cols-2 gap-1 rounded-xl border border-line bg-card p-1">
              {(['published', 'draft'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatus(st)}
                  className={cn(
                    'cursor-pointer rounded-lg text-xs font-medium capitalize transition-colors',
                    status === st
                      ? st === 'published'
                        ? 'bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-400/35'
                        : 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/35'
                      : 'text-zinc-400 hover:text-white'
                  )}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1.5 flex items-center gap-1 text-xs font-medium text-zinc-300">
              <Calendar className="size-3 text-zinc-400" />
              Jadwal Publikasi
            </label>
            <Input
              type="datetime-local"
              value={publishedAtLocal}
              onChange={(e) => {
                setPublishedAtLocal(e.target.value);
                setPublishedAtTouched(true);
              }}
              className="text-xs"
            />
          </div>
        </div>

        {/* 6. Placement Highlights (Featured & Trending) */}
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              role="switch"
              aria-checked={isFeatured}
              onClick={() => setIsFeatured((prev) => !prev)}
              className={cn(
                'flex cursor-pointer items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition-colors',
                isFeatured
                  ? 'border-amber-400/45 bg-amber-500/12 text-white'
                  : 'border-line bg-card text-zinc-300 hover:border-white/20'
              )}
            >
              <span className="inline-flex items-center gap-2 text-xs font-medium">
                <Sparkles
                  className={cn('size-3.5', isFeatured ? 'text-amber-300' : 'text-zinc-500')}
                />
                Featured Hero
              </span>
              <span
                className={cn(
                  'flex h-5 w-9 items-center rounded-full p-0.5 transition-colors',
                  isFeatured ? 'bg-amber-400' : 'bg-zinc-700'
                )}
              >
                <span
                  className={cn(
                    'size-4 rounded-full bg-white transition-transform',
                    isFeatured ? 'translate-x-4' : 'translate-x-0'
                  )}
                />
              </span>
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={isTrending}
              onClick={() => setIsTrending((prev) => !prev)}
              className={cn(
                'flex cursor-pointer items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition-colors',
                isTrending
                  ? 'border-primary/50 bg-primary/14 text-white'
                  : 'border-line bg-card text-zinc-300 hover:border-white/20'
              )}
            >
              <span className="inline-flex items-center gap-2 text-xs font-medium">
                <Flame
                  className={cn('size-3.5', isTrending ? 'text-indigo-300' : 'text-zinc-500')}
                />
                Trending
              </span>
              <span
                className={cn(
                  'flex h-5 w-9 items-center rounded-full p-0.5 transition-colors',
                  isTrending ? 'bg-primary' : 'bg-zinc-700'
                )}
              >
                <span
                  className={cn(
                    'size-4 rounded-full bg-white transition-transform',
                    isTrending ? 'translate-x-4' : 'translate-x-0'
                  )}
                />
              </span>
            </button>
          </div>
          <p className="text-[11px] leading-relaxed text-zinc-400">
            Maksimal <strong className="text-zinc-200">12 Featured</strong> &amp;{' '}
            <strong className="text-zinc-200">20 Trending</strong> di beranda. Jika melebihi batas,
            centang konten terlama otomatis digantikan dengan yang baru.
          </p>
        </div>

        {/* 7. Collapsible Optional Markdown Notes */}
        <div className="rounded-xl border border-line bg-elevated/25">
          <button
            type="button"
            onClick={() => setMarkdownExpanded((prev) => !prev)}
            className="flex w-full cursor-pointer items-center justify-between px-3.5 py-2.5 text-left text-xs font-medium text-zinc-300 transition-colors hover:text-white"
          >
            <span className="inline-flex items-center gap-2">
              <FileText className="size-3.5 text-indigo-400" />
              Catatan / Artikel Markdown
              <span className="text-zinc-500">(Opsional)</span>
              {markdownContent.trim() ? <Badge variant="emerald">Terisi</Badge> : null}
            </span>
            <ChevronDown
              className={cn(
                'size-4 text-zinc-400 transition-transform duration-200',
                markdownExpanded && 'rotate-180'
              )}
            />
          </button>

          {markdownExpanded ? (
            <div className="border-t border-line p-3">
              <MarkdownEditor value={markdownContent} onChange={setMarkdownContent} />
            </div>
          ) : null}
        </div>
      </form>

      {/* Sticky Footer */}
      <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-line bg-card/95 px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-3.5">
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          Batal
        </Button>
        <Button type="submit" form="cms-post-form" size="sm" disabled={saving || applyingDetail}>
          {saving ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <CheckCircle2 className="size-4" />
          )}
          {editingPost ? 'Simpan Perubahan' : 'Publikasikan'}
        </Button>
      </div>

      {gdriveConnected ? (
        <GoogleDrivePickerDialog
          open={Boolean(drivePickerTarget)}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setDrivePickerTarget(null);
          }}
          targetLabel={drivePickerTarget?.label}
          accountEmail={gdriveAccountEmail}
          onSelectVideo={handleSelectDriveVideo}
        />
      ) : null}

      {s3Configured ? (
        <S3BucketPickerDialog
          open={Boolean(s3PickerTarget)}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setS3PickerTarget(null);
          }}
          targetLabel={s3PickerTarget?.label}
          defaultBucket={s3DefaultBucket}
          availableBuckets={s3Buckets}
          endpointLabel={s3Endpoint}
          onSelectVideo={handleSelectS3Video}
        />
      ) : null}

      {vpsConfigured ? (
        <>
          <VpsMediaPickerDialog
            open={Boolean(vpsPickerTarget)}
            onOpenChange={(nextOpen) => {
              if (!nextOpen) setVpsPickerTarget(null);
            }}
            targetLabel={vpsPickerTarget?.label}
            vpsReachable={vpsReachable}
            gdriveConnected={gdriveConnected}
            s3Configured={s3Configured}
            s3DefaultBucket={s3DefaultBucket}
            s3Buckets={s3Buckets}
            onJobStartedBackground={() => {
              setVpsPickerTarget(null);
              onClose();
            }}
            onSelectVideo={handleSelectVpsVideo}
          />
          <VpsVideoProcessDialog
            open={Boolean(encodeTarget)}
            onOpenChange={(nextOpen) => {
              if (!nextOpen) setEncodeTarget(null);
            }}
            initialVideoUrl={encodeTarget?.currentUrl}
            initialTitleHint={title}
            targetLabel={encodeTarget?.label}
            vpsBaseUrl={vpsBaseUrl}
            vpsReachable={vpsReachable}
            gdriveConnected={gdriveConnected}
            gdriveCanUpload={gdriveCanUpload}
            gdriveAccountEmail={gdriveAccountEmail}
            s3Configured={s3Configured}
            s3Reachable={s3Reachable}
            s3DefaultBucket={s3DefaultBucket}
            s3Buckets={s3Buckets}
            s3UploadPrefix={s3UploadPrefix}
            s3Endpoint={s3Endpoint}
            subsourceConfigured={subsourceConfigured}
            autoApplyTarget={
              encodeTarget
                ? {
                    postId: editingPost?.id ?? null,
                    targetKind: encodeTarget.kind,
                    backupIndex:
                      encodeTarget.kind === 'backup' || encodeTarget.kind === 'episode-backup'
                        ? encodeTarget.index
                        : undefined,
                    seasonNumber:
                      encodeTarget.kind === 'episode' || encodeTarget.kind === 'episode-backup'
                        ? encodeTarget.seasonNumber
                        : undefined,
                    episodeNumber:
                      encodeTarget.kind === 'episode' || encodeTarget.kind === 'episode-backup'
                        ? encodeTarget.episodeNumber
                        : undefined,
                    targetLabel: encodeTarget.label,
                    postTitle: title.trim() || undefined,
                    newPostPayload:
                      !editingPost && hasValidTmdbId && thumbnailUrl.trim()
                        ? {
                            tmdb_id: parsedTmdbIdNum,
                            media_type: mediaType,
                            title: title.trim() || `TMDB #${parsedTmdbIdNum}`,
                            slug: slug.trim() || undefined,
                            video_url: videoUrl.trim(),
                            video_servers: backupServers
                              .map((s) => s.trim())
                              .filter((s) => s.length > 0)
                              .slice(0, 4),
                            thumbnail_url: thumbnailUrl.trim(),
                            backdrop_url: backdropUrl.trim() || null,
                            release_type: releaseType,
                            quality_label: releaseType,
                            series_status: mediaType === 'tv' ? seriesStatus : null,
                            release_year: releaseYear.trim() || null,
                            original_language: originalLanguage.trim() || null,
                            vote_average: voteAverage ? Number(voteAverage) : null,
                            markdown_content: markdownContent.trim() || null,
                            is_featured: isFeatured,
                            is_trending: isTrending,
                            status: 'published',
                            published_at:
                              publishedAtTouched && publishedAtLocal
                                ? new Date(publishedAtLocal).toISOString()
                                : undefined,
                            episodes:
                              mediaType === 'tv'
                                ? episodes
                                    .map((ep) => ({
                                      ...ep,
                                      video_url: ep.video_url.trim(),
                                      video_servers: parseVideoServers(ep.video_servers),
                                    }))
                                    .filter((ep) => ep.video_url.length > 0)
                                : undefined,
                          }
                        : undefined,
                  }
                : undefined
            }
            onJobStartedBackground={(job) => {
              if (!editingPost && encodeTarget) {
                const draftTarget =
                  encodeTarget.kind === 'main'
                    ? { kind: 'main' as const, label: encodeTarget.label }
                    : encodeTarget.kind === 'backup'
                      ? {
                          kind: 'backup' as const,
                          index: encodeTarget.index,
                          label: encodeTarget.label,
                        }
                      : encodeTarget.kind === 'episode'
                        ? {
                            kind: 'episode' as const,
                            seasonNumber: encodeTarget.seasonNumber,
                            episodeNumber: encodeTarget.episodeNumber,
                            label: encodeTarget.label,
                          }
                        : {
                            kind: 'episode-backup' as const,
                            seasonNumber: encodeTarget.seasonNumber,
                            episodeNumber: encodeTarget.episodeNumber,
                            index: encodeTarget.index,
                            label: encodeTarget.label,
                          };
                savePendingPostDraft({
                  jobId: job.id,
                  savedAt: new Date().toISOString(),
                  target: draftTarget,
                  appliedStreamUrl: null,
                  appliedDestination: null,
                  form: {
                    isContentLocked,
                    tmdbId,
                    mediaType,
                    title,
                    slug: slug.trim() || undefined,
                    releaseYear,
                    originalLanguage,
                    voteAverage,
                    videoUrl,
                    backupServers,
                    thumbnailUrl,
                    backdropUrl,
                    releaseType,
                    markdownContent,
                    isFeatured,
                    isTrending,
                    status: 'published',
                    publishedAtLocal,
                    seriesStatus,
                    episodes,
                  },
                });
              }
              setEncodeTarget(null);
              onClose();
            }}
            tmdbContext={{
              tmdbId: hasValidTmdbId ? parsedTmdbIdNum : null,
              mediaType,
              title,
              releaseYear: releaseYear || null,
              seasonNumber:
                encodeTarget?.kind === 'episode' || encodeTarget?.kind === 'episode-backup'
                  ? encodeTarget.seasonNumber
                  : null,
              episodeNumber:
                encodeTarget?.kind === 'episode' || encodeTarget?.kind === 'episode-backup'
                  ? encodeTarget.episodeNumber
                  : null,
            }}
            onCompleteSelectUrl={handleApplyEncodedVideo}
          />
        </>
      ) : null}

      {hasValidTmdbId ? (
        <TmdbGalleryDialog
          open={galleryOpen}
          onOpenChange={setGalleryOpen}
          mediaType={mediaType}
          tmdbId={parsedTmdbIdNum}
          title={title}
          originalLanguage={originalLanguage}
          initialTab={galleryInitialTab}
          targetLabel={galleryTarget === 'backdrop' ? 'URL Hero & Player' : 'Poster Thumbnail'}
          selectedUrl={galleryTarget === 'backdrop' ? backdropUrl : thumbnailUrl}
          onSelectImage={(url) => {
            if (galleryTarget === 'backdrop') {
              setBackdropUrl(url);
            } else {
              setThumbnailUrl(url);
            }
          }}
        />
      ) : null}
    </DialogContent>
  );
}
