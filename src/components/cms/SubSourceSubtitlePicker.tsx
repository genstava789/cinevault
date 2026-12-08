import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  FileArchive,
  Film,
  Globe,
  Loader2,
  Search,
  Sparkles,
  Tv,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  fetchSubsourceSubtitles,
  searchSubsourceMovies,
  stageSubsourceSubtitleToVps,
} from '@/lib/api';
import { showToast } from '@/lib/uiPrompt';
import { cn } from '@/lib/utils';
import type {
  MediaType,
  SubsourceAllowedLanguage,
  SubsourceArchiveEntry,
  SubsourceSubtitleItem,
  VpsUploadedSubtitle,
} from '@/types/media';

export interface SubsourceTmdbContext {
  tmdbId: number | null;
  mediaType: MediaType;
  title: string;
  releaseYear: string | null;
  seasonNumber?: number | null;
  episodeNumber?: number | null;
}

interface SubSourceSubtitlePickerProps {
  tmdbContext?: SubsourceTmdbContext;
  disabled?: boolean;
  maxReached?: boolean;
  onClose?: () => void;
  onAddStagedSubtitle: (payload: {
    subtitle: VpsUploadedSubtitle;
    isoLang: 'ind' | 'eng';
    languageLabel: 'Indonesia' | 'English';
  }) => void;
}

const INITIAL_VISIBLE_SUBTITLES = 5;
const LOAD_MORE_SUBTITLES_STEP = 8;
const INITIAL_VISIBLE_ARCHIVE_ENTRIES = 6;

function formatCompactSize(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

/**
 * Formats dot/underscore-delimited scene release names with visual spaces so years (e.g. 2025)
 * and quality tags (1080p, WEBRip) wrap cleanly at token boundaries while preserving technical
 * tokens such as H.264, H.265, 5.1, 7.1, 2.0, and file extensions.
 */
function formatReleaseDisplayName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return trimmed
    .replace(/_/g, ' ')
    .replace(/\./g, (dot, offset: number, str: string) => {
      const prev = offset > 0 ? str[offset - 1] : '';
      const after = str.slice(offset + 1);
      if (/[HhXx]/.test(prev) && /^26[45]\b/.test(after)) {
        return dot;
      }
      if (/\d/.test(prev) && /^[012](?!\d)/.test(after)) {
        return dot;
      }
      if (/^(srt|ass|ssa|vtt|sub|zip)$/i.test(after)) {
        return dot;
      }
      return ' ';
    })
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function SubSourceSubtitlePicker({
  tmdbContext,
  disabled = false,
  maxReached = false,
  onClose,
  onAddStagedSubtitle,
}: SubSourceSubtitlePickerProps) {
  const hasAutoTmdbContext = Boolean(
    tmdbContext && (tmdbContext.tmdbId || tmdbContext.title.trim().length > 0)
  );

  // Search mode: auto from TMDB context by default, or manual query typed by user
  const [queryInput, setQueryInput] = useState(tmdbContext?.title || '');
  const [submittedManualQuery, setSubmittedManualQuery] = useState<string | null>(null);
  const [selectedMovieId, setSelectedMovieId] = useState<number | null>(null);
  const [langFilter, setLangFilter] = useState<'all' | SubsourceAllowedLanguage>('all');
  const [releaseFilter, setReleaseFilter] = useState('');
  const [previewId, setPreviewId] = useState<number | null>(null);

  // Staging / multi-file ZIP archive selection state
  const [stagingSubId, setStagingSubId] = useState<number | null>(null);
  const [addedSubIds, setAddedSubIds] = useState<number[]>([]);
  const [stageError, setStageError] = useState<string | null>(null);
  const [pendingPack, setPendingPack] = useState<{
    item: SubsourceSubtitleItem;
    entries: SubsourceArchiveEntry[];
  } | null>(null);
  const [expandAllPackEntries, setExpandAllPackEntries] = useState(false);
  const [paginationState, setPaginationState] = useState<{
    scopeKey: string;
    visibleCount: number;
  }>({ scopeKey: '', visibleCount: INITIAL_VISIBLE_SUBTITLES });

  const isManualMode = submittedManualQuery !== null && submittedManualQuery.trim().length > 0;

  const moviesQuery = useQuery({
    queryKey: [
      'subsource-movies',
      isManualMode ? 'manual' : 'auto',
      submittedManualQuery || '',
      tmdbContext?.tmdbId ?? null,
      tmdbContext?.mediaType ?? 'movie',
      tmdbContext?.title ?? '',
      tmdbContext?.releaseYear ?? '',
      tmdbContext?.seasonNumber ?? null,
    ],
    queryFn: () =>
      isManualMode
        ? searchSubsourceMovies({ q: submittedManualQuery || '' })
        : searchSubsourceMovies({
            tmdbId: tmdbContext?.tmdbId ?? null,
            mediaType: tmdbContext?.mediaType ?? 'movie',
            title: tmdbContext?.title ?? '',
            year: tmdbContext?.releaseYear ?? null,
            season: tmdbContext?.seasonNumber ?? null,
          }),
    enabled: isManualMode || hasAutoTmdbContext,
    staleTime: 5 * 60_000,
    retry: false,
  });

  const movies = useMemo(() => moviesQuery.data?.movies ?? [], [moviesQuery.data]);
  const activeMovie = useMemo(() => {
    if (movies.length === 0) return null;
    if (selectedMovieId !== null) {
      const matched = movies.find((m) => m.movieId === selectedMovieId);
      if (matched) return matched;
    }
    return movies[0];
  }, [movies, selectedMovieId]);

  const subtitlesQuery = useQuery({
    queryKey: ['subsource-subtitles', activeMovie?.movieId ?? null, langFilter],
    queryFn: () =>
      fetchSubsourceSubtitles({
        movieId: activeMovie!.movieId,
        lang: langFilter,
        limit: 50,
      }),
    enabled: Boolean(activeMovie?.movieId),
    staleTime: 3 * 60_000,
    retry: false,
  });

  const filteredSubtitles = useMemo(() => {
    const raw = subtitlesQuery.data?.subtitles ?? [];
    const q = releaseFilter.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter((item) => {
      const hay =
        `${item.primaryRelease} ${item.releaseInfo.join(' ')} ${item.commentary || ''} ${item.uploader || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [subtitlesQuery.data, releaseFilter]);

  const currentScopeKey = `${activeMovie?.movieId ?? 0}:${langFilter}:${releaseFilter.trim().toLowerCase()}`;
  const visibleSubtitleCount =
    paginationState.scopeKey === currentScopeKey
      ? paginationState.visibleCount
      : INITIAL_VISIBLE_SUBTITLES;
  const visibleSubtitles = useMemo(
    () => filteredSubtitles.slice(0, visibleSubtitleCount),
    [filteredSubtitles, visibleSubtitleCount]
  );
  const remainingSubtitleCount = Math.max(0, filteredSubtitles.length - visibleSubtitles.length);

  const handleManualSearch = () => {
    const q = queryInput.trim();
    if (!q) {
      setSubmittedManualQuery(null);
      setSelectedMovieId(null);
      return;
    }
    setStageError(null);
    setPendingPack(null);
    setSelectedMovieId(null);
    setSubmittedManualQuery(q);
  };

  const handleResetToAutoTmdb = () => {
    setStageError(null);
    setPendingPack(null);
    setSelectedMovieId(null);
    setSubmittedManualQuery(null);
    setQueryInput(tmdbContext?.title || '');
  };

  const handleDownloadAndStage = async (item: SubsourceSubtitleItem, preferredEntry?: string) => {
    if (disabled || maxReached) return;
    setStageError(null);
    setStagingSubId(item.subtitleId);
    try {
      const res = await stageSubsourceSubtitleToVps({
        subtitleId: item.subtitleId,
        language: item.language,
        releaseName: item.primaryRelease,
        preferredEntry,
        seasonNumber: tmdbContext?.seasonNumber ?? null,
        episodeNumber: tmdbContext?.episodeNumber ?? null,
      });

      if (res.requiresSelection && res.entries && res.entries.length > 0) {
        setExpandAllPackEntries(false);
        setPendingPack({ item, entries: res.entries });
        showToast(
          `Arsip berisi ${res.entries.length} file subtitle. Pilih episode/file yang sesuai.`
        );
        return;
      }

      if (!res.subtitle) {
        throw new Error('Server VPS tidak mengembalikan file subtitle yang valid.');
      }

      setPendingPack(null);
      setAddedSubIds((prev) =>
        prev.includes(item.subtitleId) ? prev : [...prev, item.subtitleId]
      );
      onAddStagedSubtitle({
        subtitle: res.subtitle,
        isoLang: res.isoLang,
        languageLabel: res.languageLabel,
      });
      showToast(
        `Subtitle ${res.languageLabel} (${res.subtitle.fileName}) berhasil diunduh ke VPS`,
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengunduh subtitle SubSource.';
      setStageError(msg);
      showToast(msg, 'error');
    } finally {
      setStagingSubId(null);
    }
  };

  return (
    <div className="space-y-2.5 rounded-xl border border-indigo-500/25 bg-indigo-950/20 p-3">
      {/* Header & Search Input */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Globe className="size-3.5 text-indigo-300" />
          <span className="text-[11px] font-semibold text-white">
            Pencarian Subtitle Online (SubSource)
          </span>
          <Badge variant="emerald" className="text-[9px]">
            ID &amp; EN Only
          </Badge>
        </div>

        <div className="flex items-center gap-2">
          {isManualMode && hasAutoTmdbContext ? (
            <button
              type="button"
              onClick={handleResetToAutoTmdb}
              className="inline-flex cursor-pointer items-center gap-1 text-[10px] font-medium text-indigo-300 hover:text-indigo-200"
            >
              <Sparkles className="size-3" />
              Cocokkan Otomatis TMDB
            </button>
          ) : moviesQuery.data?.matchMethod === 'imdb' && moviesQuery.data.imdbId ? (
            <span className="inline-flex items-center gap-1 font-mono text-[10px] text-emerald-300">
              <Sparkles className="size-2.5" />
              Auto TMDB → {moviesQuery.data.imdbId}
            </span>
          ) : null}
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup panel SubSource"
              className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>
      </div>

      <div className="flex gap-1.5">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-zinc-500" />
          <Input
            value={queryInput}
            disabled={disabled}
            onChange={(e) => setQueryInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleManualSearch();
              }
            }}
            placeholder="Cari judul film / serial di SubSource..."
            className="h-8 pr-7 pl-8 text-xs"
          />
          {queryInput ? (
            <button
              type="button"
              onClick={() => setQueryInput('')}
              aria-label="Bersihkan kata kunci SubSource"
              className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-zinc-400 hover:text-white"
            >
              <X className="size-3" />
            </button>
          ) : null}
        </div>
        <Button
          type="button"
          variant="glass"
          size="sm"
          disabled={disabled || moviesQuery.isFetching}
          onClick={handleManualSearch}
          className="h-8 shrink-0 px-3 text-xs"
        >
          {moviesQuery.isFetching ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Search className="size-3.5" />
          )}
          Cari
        </Button>
      </div>

      {/* Movie / Season Picker Pills */}
      {moviesQuery.isError ? (
        <div className="flex items-start gap-2 rounded-lg border border-rose-500/35 bg-rose-500/12 px-2.5 py-2 text-[11px] text-rose-200">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <span>
            {moviesQuery.error instanceof Error
              ? moviesQuery.error.message
              : 'Gagal mencari judul di SubSource.'}
          </span>
        </div>
      ) : moviesQuery.isLoading ? (
        <div className="flex items-center justify-center gap-2 py-4 text-xs text-zinc-400">
          <Loader2 className="size-3.5 animate-spin text-indigo-400" />
          <span>Mencocokkan judul dengan SubSource API...</span>
        </div>
      ) : movies.length === 0 ? (
        <p className="py-3 text-center text-[11px] text-zinc-400">
          Judul belum ditemukan di SubSource. Coba ketik judul bahasa Inggris atau kata kunci lain.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            {movies.slice(0, 8).map((m) => {
              const selected = activeMovie?.movieId === m.movieId;
              return (
                <button
                  key={m.movieId}
                  type="button"
                  onClick={() => {
                    setSelectedMovieId(m.movieId);
                    setPendingPack(null);
                    setPreviewId(null);
                  }}
                  className={cn(
                    'inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] transition-colors',
                    selected
                      ? 'border-indigo-400/50 bg-indigo-500/20 text-white'
                      : 'border-line bg-card/80 text-zinc-300 hover:border-white/20 hover:text-white'
                  )}
                >
                  {m.type === 'tvseries' ? (
                    <Tv className="size-3 shrink-0 text-indigo-300" />
                  ) : (
                    <Film className="size-3 shrink-0 text-indigo-300" />
                  )}
                  <span className="truncate font-medium">{m.title}</span>
                  {m.season !== null ? (
                    <span className="shrink-0 font-mono text-[10px] text-indigo-200">
                      S{m.season}
                    </span>
                  ) : null}
                  {m.releaseYear ? (
                    <span className="shrink-0 font-mono text-[10px] text-zinc-400">
                      ({m.releaseYear})
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {/* Language Filter (Strictly Indonesia & English) + Release Filter */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/8 pt-2">
            <div className="inline-flex items-center gap-1 rounded-lg border border-line bg-card p-0.5">
              {(
                [
                  { value: 'all', label: 'Semua (ID + EN)' },
                  { value: 'indonesian', label: 'Indonesia' },
                  { value: 'english', label: 'English' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setLangFilter(opt.value)}
                  className={cn(
                    'cursor-pointer rounded-md px-2 py-1 text-[10px] font-medium transition-colors',
                    langFilter === opt.value
                      ? 'bg-primary-strong text-white'
                      : 'text-zinc-400 hover:text-white'
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <Input
              value={releaseFilter}
              onChange={(e) => setReleaseFilter(e.target.value)}
              placeholder="Filter rilisan (1080p, WEB-DL, S01E01)..."
              className="h-7 w-full text-[11px] sm:w-52"
            />
          </div>

          {/* Stage Error */}
          {stageError ? (
            <div className="rounded-lg border border-rose-500/35 bg-rose-500/12 px-2.5 py-1.5 text-[11px] text-rose-200">
              {stageError}
            </div>
          ) : null}

          {/* Multi-file ZIP Archive Entry Picker (for TV season packs — flows with main scroll) */}
          {pendingPack ? (
            <div className="space-y-2 rounded-xl border border-amber-500/35 bg-amber-500/10 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-amber-100">
                  <FileArchive className="size-3.5 shrink-0 text-amber-300" />
                  <span>Pilih file subtitle dari arsip ({pendingPack.entries.length} file):</span>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingPack(null)}
                  className="cursor-pointer text-[10px] text-zinc-300 hover:text-white"
                >
                  Tutup
                </button>
              </div>
              <div className="space-y-1">
                {(expandAllPackEntries
                  ? pendingPack.entries
                  : pendingPack.entries.slice(0, INITIAL_VISIBLE_ARCHIVE_ENTRIES)
                ).map((entry) => (
                  <button
                    key={entry.entryName}
                    type="button"
                    disabled={stagingSubId !== null || maxReached}
                    onClick={() => void handleDownloadAndStage(pendingPack.item, entry.entryName)}
                    className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-white/10 bg-card/90 px-2.5 py-1.5 text-left text-[11px] text-zinc-100 transition-colors hover:border-indigo-400/50 hover:bg-indigo-500/15 disabled:opacity-50"
                  >
                    <span className="min-w-0 flex-1 leading-snug wrap-anywhere">
                      {formatReleaseDisplayName(entry.fileName)}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-zinc-400">
                      {entry.format.toUpperCase()} • {formatCompactSize(entry.sizeBytes)}
                    </span>
                  </button>
                ))}
              </div>
              {pendingPack.entries.length > INITIAL_VISIBLE_ARCHIVE_ENTRIES ? (
                <button
                  type="button"
                  onClick={() => setExpandAllPackEntries((prev) => !prev)}
                  className="inline-flex w-full cursor-pointer items-center justify-center gap-1 rounded-lg border border-amber-400/25 bg-black/25 py-1.5 text-[11px] font-medium text-amber-200 transition-colors hover:bg-black/40 hover:text-white"
                >
                  {expandAllPackEntries ? (
                    <>
                      <ChevronUp className="size-3.5" />
                      Ringkas daftar file arsip
                    </>
                  ) : (
                    <>
                      <ChevronDown className="size-3.5" />
                      Tampilkan semua ({pendingPack.entries.length} file)
                    </>
                  )}
                </button>
              ) : null}
            </div>
          ) : null}

          {/* Subtitle Results List (merged with main modal scroll — no nested scroll) */}
          {subtitlesQuery.isError ? (
            <div className="rounded-lg border border-rose-500/35 bg-rose-500/12 px-2.5 py-2 text-[11px] text-rose-200">
              {subtitlesQuery.error instanceof Error
                ? subtitlesQuery.error.message
                : 'Gagal memuat daftar subtitle SubSource.'}
            </div>
          ) : subtitlesQuery.isLoading ? (
            <div className="flex items-center justify-center gap-2 py-5 text-xs text-zinc-400">
              <Loader2 className="size-3.5 animate-spin text-indigo-400" />
              <span>Memuat subtitle Indonesia &amp; English...</span>
            </div>
          ) : filteredSubtitles.length === 0 ? (
            <p className="py-4 text-center text-[11px] text-zinc-400">
              Tidak ada subtitle{' '}
              {langFilter === 'indonesian'
                ? 'Indonesia'
                : langFilter === 'english'
                  ? 'English'
                  : 'Indonesia / English'}{' '}
              yang cocok untuk judul ini.
            </p>
          ) : (
            <div className="space-y-2">
              <div className="space-y-1.5">
                {visibleSubtitles.map((sub) => {
                  const isStaging = stagingSubId === sub.subtitleId;
                  const wasAdded = addedSubIds.includes(sub.subtitleId);
                  const isPreviewOpen = previewId === sub.subtitleId;
                  return (
                    <div
                      key={sub.subtitleId}
                      className="space-y-1.5 rounded-xl border border-line bg-card/90 p-2.5"
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge
                              variant={sub.language === 'indonesian' ? 'emerald' : 'sky'}
                              className="text-[9px]"
                            >
                              {sub.languageLabel}
                            </Badge>
                            {sub.productionType ? (
                              <Badge variant="muted" className="text-[9px]">
                                {sub.productionType}
                              </Badge>
                            ) : null}
                            {sub.hearingImpaired ? (
                              <Badge variant="amber" className="text-[9px]">
                                HI
                              </Badge>
                            ) : null}
                            {sub.files > 1 ? (
                              <Badge variant="glass" className="text-[9px]">
                                {sub.files} file
                              </Badge>
                            ) : null}
                            <span className="font-mono text-[10px] text-zinc-500">
                              {sub.downloads} unduhan
                              {sub.size ? ` • ${formatCompactSize(sub.size)}` : ''}
                            </span>
                          </div>

                          <p
                            title={sub.primaryRelease}
                            className="line-clamp-2 text-[11px] leading-snug font-medium wrap-anywhere text-zinc-100"
                          >
                            {formatReleaseDisplayName(sub.primaryRelease)}
                          </p>
                          {sub.uploader ? (
                            <p className="text-[10px] text-zinc-500">Uploader: {sub.uploader}</p>
                          ) : null}
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {sub.preview ? (
                            <button
                              type="button"
                              onClick={() => setPreviewId(isPreviewOpen ? null : sub.subtitleId)}
                              title="Lihat cuplikan teks subtitle"
                              className={cn(
                                'flex size-7 cursor-pointer items-center justify-center rounded-lg border transition-colors',
                                isPreviewOpen
                                  ? 'border-indigo-400/50 bg-indigo-500/20 text-indigo-200'
                                  : 'border-line bg-elevated text-zinc-400 hover:text-white'
                              )}
                            >
                              <Eye className="size-3.5" />
                            </button>
                          ) : null}

                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={disabled || maxReached || stagingSubId !== null}
                            onClick={() => void handleDownloadAndStage(sub)}
                            className={cn(
                              'h-7 px-2.5 text-[11px]',
                              wasAdded
                                ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200 hover:border-emerald-400/55 hover:bg-emerald-500/20'
                                : 'border-indigo-400/35 bg-indigo-500/10 text-indigo-100 hover:border-indigo-400/60 hover:bg-indigo-500/20 hover:text-white'
                            )}
                          >
                            {isStaging ? (
                              <Loader2 className="size-3 animate-spin" />
                            ) : wasAdded ? (
                              <Check className="size-3 text-emerald-300" />
                            ) : (
                              <Download className="size-3" />
                            )}
                            {isStaging ? 'Mengunduh...' : wasAdded ? 'Ditambahkan' : 'Pilih'}
                          </Button>
                        </div>
                      </div>

                      {isPreviewOpen && sub.preview ? (
                        <pre className="line-clamp-8 rounded-lg border border-white/8 bg-black/40 p-2 font-mono text-[10px] whitespace-pre-wrap text-zinc-300">
                          {sub.preview}
                        </pre>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              {filteredSubtitles.length > INITIAL_VISIBLE_SUBTITLES ? (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <span className="font-mono text-[10px] text-zinc-400">
                    Menampilkan {visibleSubtitles.length} dari {filteredSubtitles.length} hasil
                  </span>
                  <div className="flex items-center gap-1.5">
                    {visibleSubtitles.length > INITIAL_VISIBLE_SUBTITLES ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setPaginationState({
                            scopeKey: currentScopeKey,
                            visibleCount: INITIAL_VISIBLE_SUBTITLES,
                          })
                        }
                        className="h-7 px-2.5 text-[11px]"
                      >
                        <ChevronUp className="size-3.5" />
                        Ringkas
                      </Button>
                    ) : null}
                    {remainingSubtitleCount > 0 ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setPaginationState({
                            scopeKey: currentScopeKey,
                            visibleCount: visibleSubtitleCount + LOAD_MORE_SUBTITLES_STEP,
                          })
                        }
                        className="h-7 px-3 text-[11px]"
                      >
                        <ChevronDown className="size-3.5" />
                        Muat lebih banyak (
                        {Math.min(LOAD_MORE_SUBTITLES_STEP, remainingSubtitleCount)} lagi)
                      </Button>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </>
      )}
    </div>
  );
}
