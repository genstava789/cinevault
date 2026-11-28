import {
  Calendar,
  CheckCircle2,
  Download,
  Film,
  Image as ImageIcon,
  Images,
  Loader2,
  Plus,
  Search,
  Trash2,
  Tv,
  Upload,
  Video,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { MarkdownEditor } from '@/components/cms/MarkdownEditor';
import { TmdbGalleryDialog } from '@/components/cms/TmdbGalleryDialog';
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
  parseVideoServers,
  type SavePostInput,
  updateAdminPost,
  uploadThumbnailToBucket,
} from '@/lib/api';
import {
  fetchMediaDetails,
  fetchTmdbSeasonEpisodes,
  parseTmdbSmartInput,
  searchTmdb,
} from '@/lib/tmdb';
import { cn, toLocalDateTimeInputValue } from '@/lib/utils';
import type {
  EpisodeRecord,
  MediaCardItem,
  MediaType,
  PostRecord,
  PostStatus,
  ReleaseType,
  SeriesStatus,
  VideoResolution,
} from '@/types/media';

interface PostFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingPost: PostRecord | null;
  s3Enabled: boolean;
  onSaved: () => void;
}

const RELEASE_TYPE_OPTIONS: readonly ReleaseType[] = ['WEB-DL', 'BluRay', 'CAM'];
const RESOLUTION_OPTIONS: readonly VideoResolution[] = ['480p', '720p', '1080p', '2160p'];

function normalizeReleaseType(val?: string | null): ReleaseType {
  if (val === 'BluRay' || val === 'CAM') return val;
  return 'WEB-DL';
}

function normalizeResolution(val?: string | null): VideoResolution {
  if (val === '480p' || val === '720p' || val === '2160p') return val;
  return '1080p';
}

export function PostFormDialog({
  open,
  onOpenChange,
  editingPost,
  s3Enabled,
  onSaved,
}: PostFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <PostFormDialogBody
          key={editingPost?.id ?? 'new'}
          editingPost={editingPost}
          s3Enabled={s3Enabled}
          onClose={() => onOpenChange(false)}
          onSaved={onSaved}
        />
      ) : null}
    </Dialog>
  );
}

interface PostFormDialogBodyProps {
  editingPost: PostRecord | null;
  s3Enabled: boolean;
  onClose: () => void;
  onSaved: () => void;
}

function PostFormDialogBody({ editingPost, s3Enabled, onClose, onSaved }: PostFormDialogBodyProps) {
  // Universal TMDB input (ID, Title, or Full URL) + instant debounced search
  const [tmdbInput, setTmdbInput] = useState(() =>
    editingPost ? String(editingPost.tmdb_id) : ''
  );
  const [userTypedSearch, setUserTypedSearch] = useState(false);
  const [tmdbResults, setTmdbResults] = useState<MediaCardItem[]>([]);
  const [searchingTmdb, setSearchingTmdb] = useState(false);

  const [tmdbId, setTmdbId] = useState(() => (editingPost ? String(editingPost.tmdb_id) : ''));
  const [mediaType, setMediaType] = useState<MediaType>(editingPost?.media_type ?? 'movie');
  const [title, setTitle] = useState(editingPost?.title ?? '');
  const [slug] = useState(editingPost?.slug ?? '');
  const [videoUrl, setVideoUrl] = useState(editingPost?.video_url ?? '');
  const [backupServers, setBackupServers] = useState<string[]>(() =>
    parseVideoServers(editingPost?.video_servers)
  );
  const [thumbnailUrl, setThumbnailUrl] = useState(editingPost?.thumbnail_url ?? '');
  const [backdropUrl, setBackdropUrl] = useState(editingPost?.backdrop_url ?? '');
  const [releaseType, setReleaseType] = useState<ReleaseType>(() =>
    normalizeReleaseType(editingPost?.release_type)
  );
  const [resolution, setResolution] = useState<VideoResolution>(() =>
    normalizeResolution(editingPost?.resolution ?? editingPost?.quality_label)
  );
  const [releaseYear, setReleaseYear] = useState(editingPost?.release_year ?? '');
  const [originalLanguage, setOriginalLanguage] = useState(editingPost?.original_language ?? '');
  const [voteAverage, setVoteAverage] = useState(() =>
    editingPost && editingPost.vote_average !== null ? String(editingPost.vote_average) : ''
  );
  const [markdownContent, setMarkdownContent] = useState(editingPost?.markdown_content ?? '');
  const [isFeatured, setIsFeatured] = useState(() => Boolean(editingPost?.is_featured));
  const [isTrending, setIsTrending] = useState(() => Boolean(editingPost?.is_trending));
  const [status, setStatus] = useState<PostStatus>(editingPost?.status ?? 'published');
  const [publishedAtLocal, setPublishedAtLocal] = useState(() =>
    toLocalDateTimeInputValue(editingPost?.published_at)
  );

  // TV Series State
  const [seriesStatus, setSeriesStatus] = useState<SeriesStatus>(
    editingPost?.series_status ?? 'Ongoing'
  );
  const [availableSeasons, setAvailableSeasons] = useState<number[]>([1]);
  const [activeSeason, setActiveSeason] = useState<number>(1);
  const [episodes, setEpisodes] = useState<EpisodeRecord[]>(editingPost?.episodes ?? []);
  const [loadingSeasonEps, setLoadingSeasonEps] = useState(false);

  const [uploadingS3, setUploadingS3] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [galleryInitialTab, setGalleryInitialTab] = useState<'posters' | 'backdrops'>('posters');
  const [galleryTarget, setGalleryTarget] = useState<'thumbnail' | 'backdrop'>('thumbnail');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsedTmdbIdNum = Number.parseInt(tmdbId, 10);
  const hasValidTmdbId = Number.isInteger(parsedTmdbIdNum) && parsedTmdbIdNum > 0;

  // Debounced 350ms instant TMDB Quick-Search when admin types >= 2 title chars
  useEffect(() => {
    if (!userTypedSearch) return;
    const raw = tmdbInput.trim();
    const parsed = parseTmdbSmartInput(raw);
    if (raw.length < 2 || parsed.kind !== 'query') {
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      setSearchingTmdb(true);
      void searchTmdb(parsed.query, 'multi')
        .then((res) => {
          if (!cancelled) {
            setTmdbResults(res.items.slice(0, 8));
          }
        })
        .catch(() => {
          if (!cancelled) setTmdbResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearchingTmdb(false);
        });
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [tmdbInput, userTypedSearch]);

  // Load existing episodes when editing a TV post
  useEffect(() => {
    if (!editingPost || editingPost.media_type !== 'tv') return;
    let active = true;
    void fetchAdminPostEpisodes(editingPost.id).then((loaded) => {
      if (!active || loaded.length === 0) return;
      setEpisodes(loaded);
      const seasonNums = Array.from(new Set(loaded.map((e) => e.season_number))).sort(
        (a, b) => a - b
      );
      if (seasonNums.length > 0) {
        setAvailableSeasons(seasonNums);
        setActiveSeason(seasonNums[0]);
      }
    });
    return () => {
      active = false;
    };
  }, [editingPost]);

  const applyTmdbDetail = async (targetType: MediaType, targetId: number) => {
    setSearchingTmdb(true);
    setError(null);
    setTmdbResults([]);
    setUserTypedSearch(false);
    try {
      const { detail } = await fetchMediaDetails(targetType, targetId);
      setTmdbId(String(detail.tmdbId));
      setTmdbInput(String(detail.tmdbId));
      setMediaType(detail.mediaType);
      setTitle(detail.title);
      if (detail.posterUrl) setThumbnailUrl(detail.posterUrl);
      if (detail.backdropUrl) setBackdropUrl(detail.backdropUrl);
      setReleaseYear(detail.releaseYear || '');
      setOriginalLanguage(detail.originalLanguage || '');
      setVoteAverage(detail.voteAverage !== null ? String(detail.voteAverage) : '');
      if (!videoUrl.trim() && detail.trailerUrl) {
        setVideoUrl(detail.trailerUrl);
      }

      if (detail.mediaType === 'tv') {
        if (detail.seriesStatus) setSeriesStatus(detail.seriesStatus);
        if (detail.seasons.length > 0) {
          const nums = detail.seasons.map((s) => s.seasonNumber);
          setAvailableSeasons(nums);
          setActiveSeason(nums[0]);
        }
      }
    } catch {
      setError('Gagal menarik metadata dari TMDB.');
    } finally {
      setSearchingTmdb(false);
    }
  };

  const handleUniversalTmdbLookup = async () => {
    const raw = tmdbInput.trim();
    if (!raw) return;
    const parsed = parseTmdbSmartInput(raw);

    if (parsed.kind === 'url') {
      await applyTmdbDetail(parsed.mediaType, parsed.tmdbId);
      return;
    }

    if (parsed.kind === 'id') {
      await applyTmdbDetail(mediaType, parsed.tmdbId);
      return;
    }

    setSearchingTmdb(true);
    setError(null);
    try {
      const res = await searchTmdb(parsed.query, 'multi');
      setTmdbResults(res.items.slice(0, 8));
      if (res.items.length === 0) {
        setError(`Tidak ditemukan hasil TMDB untuk "${parsed.query}".`);
      }
    } catch {
      setError('Gagal mencari metadata di TMDB.');
    } finally {
      setSearchingTmdb(false);
    }
  };

  const handleSelectTmdbItem = async (item: MediaCardItem) => {
    setTmdbResults([]);
    setUserTypedSearch(false);
    await applyTmdbDetail(item.mediaType, item.tmdbId);
  };

  const handleFetchSeasonEpisodesFromTmdb = async () => {
    const parsedId = Number.parseInt(tmdbId, 10);
    if (!Number.isInteger(parsedId) || parsedId <= 0) {
      setError('Isi TMDB ID terlebih dahulu untuk memuat daftar episode.');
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

  const handleS3Upload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingS3(true);
    setError(null);
    try {
      const url = await uploadThumbnailToBucket(file);
      setThumbnailUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunggah thumbnail.');
    } finally {
      setUploadingS3(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsedTmdbId = Number.parseInt(tmdbId, 10);
    if (!Number.isInteger(parsedTmdbId) || parsedTmdbId <= 0) {
      setError('Cari judul/link atau masukkan TMDB ID yang valid.');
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
      setError('URL Gambar / Thumbnail wajib diisi.');
      return;
    }

    const isoPublished = publishedAtLocal
      ? new Date(publishedAtLocal).toISOString()
      : new Date().toISOString();

    const cleanedBackupServers = backupServers
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
      .slice(0, 4);

    const payload: SavePostInput = {
      tmdb_id: parsedTmdbId,
      media_type: mediaType,
      title: title.trim() || `TMDB #${parsedTmdbId}`,
      slug: slug.trim() || undefined,
      video_url: effectiveVideoUrl,
      video_servers: cleanedBackupServers,
      thumbnail_url: thumbnailUrl.trim(),
      backdrop_url: backdropUrl.trim() || null,
      release_type: releaseType,
      resolution,
      quality_label: `${releaseType} ${resolution}`,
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

    setSaving(true);
    try {
      if (editingPost) {
        await updateAdminPost(editingPost.id, payload);
      } else {
        await createAdminPost(payload);
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan postingan.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogContent className="max-w-3xl">
      <DialogHeader>
        <DialogTitle>
          {editingPost ? `Edit Postingan: ${editingPost.title}` : 'Publikasikan Konten Baru'}
        </DialogTitle>
        <DialogDescription>
          Ketik judul untuk pencarian cepat otomatis, atau tempel ID/URL TMDB.
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4">
        {error ? (
          <div className="rounded-xl border border-rose-500/35 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        ) : null}

        {/* Universal TMDB Smart Input (Debounced Quick Search) + Tipe + Judul */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="relative sm:col-span-6">
            <label className="mb-1 block text-xs font-medium text-zinc-300">
              TMDB ID, Judul, atau Link TMDB *
            </label>
            <div className="flex gap-1.5">
              <Input
                value={tmdbInput}
                onChange={(e) => {
                  const val = e.target.value;
                  setTmdbInput(val);
                  setUserTypedSearch(true);
                  const trimmed = val.trim();
                  if (/^\d+$/.test(trimmed)) {
                    setTmdbId(trimmed);
                  }
                  if (trimmed.length < 2 || parseTmdbSmartInput(trimmed).kind !== 'query') {
                    setTmdbResults([]);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleUniversalTmdbLookup();
                  }
                }}
                placeholder="Ketik judul, ID (157336), atau URL TMDB..."
              />
              <Button
                type="button"
                variant="glass"
                onClick={() => void handleUniversalTmdbLookup()}
                disabled={searchingTmdb}
                className="shrink-0 px-3"
              >
                {searchingTmdb ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Search className="size-4" />
                )}
                Cari
              </Button>
            </div>

            {/* Floating Quick-Result Dropdown */}
            {tmdbResults.length > 0 ? (
              <div className="absolute inset-x-0 top-full z-40 mt-1.5 max-h-64 space-y-1 overflow-y-auto rounded-xl border border-white/15 bg-[#0e1018] p-2 shadow-2xl">
                {tmdbResults.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => void handleSelectTmdbItem(item)}
                    className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg p-1.5 text-left transition-colors hover:bg-white/10"
                  >
                    <img
                      src={item.posterUrl}
                      alt={item.title}
                      className="h-12 w-8 shrink-0 rounded object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-white">{item.title}</p>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-zinc-400">
                        <Badge variant="muted" className="px-1.5 py-0 text-[10px] uppercase">
                          {item.mediaType === 'tv' ? 'TV' : 'Movie'}
                        </Badge>
                        <span>{item.releaseYear || 'N/A'}</span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-zinc-300">Tipe</label>
            <select
              value={mediaType}
              onChange={(e) => setMediaType(e.target.value as MediaType)}
              className="flex h-10 w-full rounded-xl border border-white/12 bg-[#0d1018] px-3 text-sm text-zinc-100 focus:border-indigo-400/60 focus:outline-none"
            >
              <option value="movie">Movie</option>
              <option value="tv">TV Show</option>
            </select>
          </div>

          <div className="sm:col-span-4">
            <label className="mb-1 block text-xs font-medium text-zinc-300">Judul</label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Auto-fill TMDB / edit manual"
            />
          </div>
        </div>

        {/* REQUIRED: URL Video (Server 1) + Optional Backup Servers (Server 2-5) */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 text-xs font-medium text-zinc-200">
              <Video className="size-3.5 text-indigo-400" />
              {mediaType === 'tv' ? 'URL Video Utama (Server 1)' : 'URL Video — Server 1'}{' '}
              <Badge variant="accent">Wajib</Badge>
            </label>
            {backupServers.length < 4 ? (
              <Button
                type="button"
                variant="glass"
                size="sm"
                onClick={() => setBackupServers((prev) => [...prev, ''].slice(0, 4))}
                className="h-7 px-2.5 text-xs"
              >
                <Plus className="size-3.5 text-indigo-400" />
                Tambah Server Cadangan
              </Button>
            ) : null}
          </div>

          <Input
            value={videoUrl}
            onChange={(e) => setVideoUrl(e.target.value)}
            placeholder="https://cdn.example.com/movie.mp4 atau .m3u8"
            required={mediaType !== 'tv' || episodes.every((e) => !e.video_url.trim())}
          />

          {backupServers.length > 0 ? (
            <div className="space-y-2 rounded-xl border border-white/10 bg-white/3 p-3">
              {backupServers.map((serverUrl, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <span className="w-16 shrink-0 text-[11px] font-medium text-zinc-400">
                    Server {idx + 2}
                  </span>
                  <Input
                    value={serverUrl}
                    onChange={(e) => {
                      const next = [...backupServers];
                      next[idx] = e.target.value;
                      setBackupServers(next);
                    }}
                    placeholder={`URL Server ${idx + 2} (opsional: .mp4 / .m3u8)`}
                    className="h-8 text-xs"
                  />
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

        {/* REQUIRED: Thumbnail & Optional Backdrop with TMDB Gallery Picker */}
        <div className="space-y-3">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-xs font-medium text-zinc-200">
                <ImageIcon className="size-3.5 text-indigo-400" />
                URL Gambar / Thumbnail <Badge variant="accent">Wajib</Badge>
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="glass"
                  size="sm"
                  disabled={!hasValidTmdbId}
                  onClick={() => {
                    setGalleryTarget('thumbnail');
                    setGalleryInitialTab('posters');
                    setGalleryOpen(true);
                  }}
                  title={
                    hasValidTmdbId
                      ? 'Pilih poster atau backdrop langsung dari Galeri TMDB'
                      : 'Isi TMDB ID terlebih dahulu untuk membuka Galeri TMDB'
                  }
                  className="h-7 px-2.5 text-xs"
                >
                  <Images className="size-3.5 text-indigo-400" />
                  Galeri TMDB
                </Button>

                {s3Enabled ? (
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-indigo-400/35 bg-indigo-500/15 px-2.5 py-1 text-xs font-medium text-indigo-200 hover:bg-indigo-500/25">
                    {uploadingS3 ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Upload className="size-3.5" />
                    )}
                    Unggah ke S3 Bucket
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/avif"
                      className="hidden"
                      onChange={handleS3Upload}
                      disabled={uploadingS3}
                    />
                  </label>
                ) : (
                  <span className="text-[11px] text-zinc-500">
                    Mode Gratis: TMDB CDN / URL Eksternal
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-3">
              {thumbnailUrl ? (
                <img
                  src={thumbnailUrl}
                  alt="Preview"
                  className="h-14 w-10 shrink-0 rounded-lg border border-white/15 object-cover"
                />
              ) : (
                <div className="flex h-14 w-10 shrink-0 items-center justify-center rounded-lg border border-dashed border-white/15 text-zinc-600">
                  <Film className="size-4" />
                </div>
              )}
              <Input
                value={thumbnailUrl}
                onChange={(e) => setThumbnailUrl(e.target.value)}
                placeholder="https://image.tmdb.org/t/p/w342/..."
                required
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-medium text-zinc-300">
                URL Hero &amp; Player <span className="text-zinc-500">(Backdrop / Poster)</span>
              </label>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="glass"
                  size="sm"
                  disabled={!hasValidTmdbId}
                  onClick={() => {
                    setGalleryTarget('backdrop');
                    setGalleryInitialTab('posters');
                    setGalleryOpen(true);
                  }}
                  className="h-7 px-2.5 text-xs"
                >
                  <Images className="size-3.5 text-indigo-400" />
                  Poster TMDB
                </Button>
                <Button
                  type="button"
                  variant="glass"
                  size="sm"
                  disabled={!hasValidTmdbId}
                  onClick={() => {
                    setGalleryTarget('backdrop');
                    setGalleryInitialTab('backdrops');
                    setGalleryOpen(true);
                  }}
                  className="h-7 px-2.5 text-xs"
                >
                  <ImageIcon className="size-3.5 text-indigo-400" />
                  Backdrop TMDB
                </Button>
              </div>
            </div>
            <div className="flex items-center gap-3">
              {backdropUrl ? (
                <img
                  src={backdropUrl}
                  alt="Preview Hero & Player"
                  className="h-10 w-18 shrink-0 rounded-lg border border-white/15 object-cover"
                />
              ) : (
                <div className="flex h-10 w-18 shrink-0 items-center justify-center rounded-lg border border-dashed border-white/15 text-zinc-600">
                  <ImageIcon className="size-4" />
                </div>
              )}
              <Input
                value={backdropUrl}
                onChange={(e) => setBackdropUrl(e.target.value)}
                placeholder="https://image.tmdb.org/t/p/w1280/... atau URL poster TMDB"
              />
            </div>
          </div>
        </div>

        {/* Strict Release Type + Strict Required Resolution + Status + Timestamp */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-300">Sumber Rilisan</label>
            <select
              value={releaseType}
              onChange={(e) => setReleaseType(e.target.value as ReleaseType)}
              className="flex h-10 w-full rounded-xl border border-white/12 bg-[#0d1018] px-3 text-sm text-zinc-100 focus:border-indigo-400/60 focus:outline-none"
            >
              {RELEASE_TYPE_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
            <div className="flex flex-wrap gap-1">
              {RELEASE_TYPE_OPTIONS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setReleaseType(chip)}
                  className={cn(
                    'cursor-pointer rounded-md border px-2 py-0.5 text-[10px] font-medium transition-colors',
                    releaseType === chip
                      ? 'border-indigo-400/50 bg-indigo-500/25 text-indigo-200'
                      : 'border-white/10 bg-white/4 text-zinc-400 hover:text-white'
                  )}
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-zinc-300">
              Resolusi Video <Badge variant="accent">Wajib</Badge>
            </label>
            <select
              value={resolution}
              onChange={(e) => setResolution(e.target.value as VideoResolution)}
              required
              className="flex h-10 w-full rounded-xl border border-white/12 bg-[#0d1018] px-3 text-sm text-zinc-100 focus:border-indigo-400/60 focus:outline-none"
            >
              {RESOLUTION_OPTIONS.map((resOpt) => (
                <option key={resOpt} value={resOpt}>
                  {resOpt}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300">Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as PostStatus)}
              className="flex h-10 w-full rounded-xl border border-white/12 bg-[#0d1018] px-3 text-sm text-zinc-100 focus:border-indigo-400/60 focus:outline-none"
            >
              <option value="published">Published</option>
              <option value="draft">Draft</option>
            </select>
          </div>

          <div>
            <label className="mb-1 flex items-center gap-1 text-xs font-medium text-zinc-300">
              <Calendar className="size-3 text-zinc-400" />
              Waktu Publikasi
            </label>
            <Input
              type="datetime-local"
              value={publishedAtLocal}
              onChange={(e) => setPublishedAtLocal(e.target.value)}
            />
          </div>
        </div>

        {/* TV Series Panel */}
        {mediaType === 'tv' ? (
          <section className="space-y-3 rounded-2xl border border-indigo-500/25 bg-indigo-500/6 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-indigo-300 uppercase">
                <Tv className="size-4" />
                Manajemen Serial TV
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs text-zinc-400">Status Serial:</span>
                <select
                  value={seriesStatus}
                  onChange={(e) => setSeriesStatus(e.target.value as SeriesStatus)}
                  className="h-8 rounded-lg border border-white/15 bg-[#0d1018] px-2.5 text-xs font-medium text-white focus:border-indigo-400/60 focus:outline-none"
                >
                  <option value="Ongoing">Ongoing</option>
                  <option value="Complete">Complete</option>
                </select>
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
                        : 'border-white/10 bg-white/4 text-zinc-400 hover:text-white'
                    )}
                  >
                    Season {sNum}
                  </button>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleAddSeason}
                  className="h-7 px-2 text-xs"
                >
                  <Plus className="size-3" />
                  Season
                </Button>
              </div>

              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="glass"
                  size="sm"
                  onClick={() => void handleFetchSeasonEpisodesFromTmdb()}
                  disabled={loadingSeasonEps}
                  className="h-7 text-xs"
                >
                  {loadingSeasonEps ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : (
                    <Download className="size-3" />
                  )}
                  Muat Episode TMDB
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleAddManualEpisode}
                  className="h-7 text-xs"
                >
                  <Plus className="size-3" />
                  Episode
                </Button>
              </div>
            </div>

            {activeSeasonEpisodes.length === 0 ? (
              <p className="rounded-xl border border-dashed border-white/10 py-4 text-center text-xs text-zinc-500">
                Belum ada episode pada Season {activeSeason}. Klik &ldquo;Muat Episode TMDB&rdquo;
                atau &ldquo;+ Episode&rdquo;.
              </p>
            ) : (
              <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
                {activeSeasonEpisodes.map((ep) => {
                  const epServers = parseVideoServers(ep.video_servers);
                  return (
                    <div
                      key={`${ep.season_number}-${ep.episode_number}`}
                      className="space-y-2 rounded-xl border border-white/10 bg-black/30 p-2.5"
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
                          className="col-span-2 h-8 px-2 text-center text-xs"
                        />
                        <Input
                          value={ep.title || ''}
                          onChange={(e) =>
                            handleUpdateEpisode(ep.season_number, ep.episode_number, {
                              title: e.target.value,
                            })
                          }
                          placeholder={`Episode ${ep.episode_number}`}
                          className="col-span-4 h-8 px-2 text-xs"
                        />
                        <Input
                          value={ep.video_url}
                          onChange={(e) =>
                            handleUpdateEpisode(ep.season_number, ep.episode_number, {
                              video_url: e.target.value,
                            })
                          }
                          placeholder="URL Server 1 (.mp4 / .m3u8)..."
                          className="col-span-5 h-8 px-2 text-xs"
                        />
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
                        <div className="space-y-1.5 border-t border-white/8 pt-2">
                          {epServers.map((srvUrl, srvIdx) => (
                            <div key={srvIdx} className="flex items-center gap-2">
                              <span className="w-15 shrink-0 text-[10px] font-medium text-zinc-400">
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
                          Tambah Server Cadangan ({epServers.length + 2}/5)
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ) : null}

        {/* Separate Compact Checkboxes: Featured (Hero) & Trending */}
        <div className="grid grid-cols-2 gap-3">
          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-white/10 bg-white/4 px-3.5 py-2.5">
            <span className="text-xs font-semibold text-zinc-200">Featured</span>
            <input
              type="checkbox"
              checked={isFeatured}
              onChange={(e) => setIsFeatured(e.target.checked)}
              className="size-4 accent-indigo-500"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-white/10 bg-white/4 px-3.5 py-2.5">
            <span className="text-xs font-semibold text-zinc-200">Trending</span>
            <input
              type="checkbox"
              checked={isTrending}
              onChange={(e) => setIsTrending(e.target.checked)}
              className="size-4 accent-indigo-500"
            />
          </label>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-zinc-300">
              Artikel / Catatan Markdown <span className="text-zinc-500">(Opsional)</span>
            </label>
            <span className="text-[11px] text-zinc-500">
              Kosongkan untuk memakai sinopsis murni TMDB
            </span>
          </div>
          <MarkdownEditor value={markdownContent} onChange={setMarkdownContent} />
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-white/10 pt-4">
          <Button type="button" variant="ghost" onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <CheckCircle2 className="size-4" />
            )}
            {editingPost ? 'Simpan Perubahan' : 'Publikasikan'}
          </Button>
        </div>
      </form>

      {hasValidTmdbId ? (
        <TmdbGalleryDialog
          open={galleryOpen}
          onOpenChange={setGalleryOpen}
          mediaType={mediaType}
          tmdbId={parsedTmdbIdNum}
          initialTab={galleryInitialTab}
          targetLabel={
            galleryTarget === 'backdrop' ? 'URL Hero & Player' : 'URL Gambar / Thumbnail'
          }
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
