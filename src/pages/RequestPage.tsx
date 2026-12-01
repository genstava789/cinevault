import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Film,
  Flame,
  Loader2,
  MessageSquarePlus,
  Play,
  Plus,
  Search,
  Send,
  Sparkles,
  Star,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Tv,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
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
import { PaginationBar } from '@/components/ui/pagination';
import {
  deleteContentRequest,
  fetchAuthSession,
  fetchCommunityRequests,
  fetchPublicPosts,
  submitContentRequest,
  voteContentRequest,
} from '@/lib/api';
import { SITE_NAME, usePageSeo } from '@/lib/seo';
import { searchTmdb } from '@/lib/tmdb';
import { openAuthPrompt, showToast } from '@/lib/uiPrompt';
import { cn, formatRelativeDate } from '@/lib/utils';
import type {
  CommunityRequestItem,
  ExistingCmsPostSummary,
  MediaCardItem,
  MediaType,
  PostRecord,
} from '@/types/media';

type BoardSort = 'popular' | 'newest';

const REQUESTS_PER_PAGE = 10;

const RELEASE_YEAR_OPTIONS: readonly string[] = (() => {
  const maxYear = new Date().getFullYear() + 1;
  const years: string[] = [];
  for (let y = maxYear; y >= 1970; y--) {
    years.push(String(y));
  }
  return years;
})();

function normalizeTitleKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

function buildCmsWatchUrl(
  post: Pick<ExistingCmsPostSummary, 'media_type' | 'tmdb_id' | 'slug'>
): string {
  return `/watch/${post.media_type}/${post.tmdb_id}?post=${encodeURIComponent(post.slug)}`;
}

function postToSummary(post: PostRecord): ExistingCmsPostSummary {
  return {
    id: post.id,
    tmdb_id: post.tmdb_id,
    media_type: post.media_type,
    title: post.title,
    slug: post.slug,
    thumbnail_url: post.thumbnail_url,
    release_year: post.release_year,
    vote_average: post.vote_average,
  };
}

export function RequestPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const reqOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const reqDescription = `Ajukan permintaan film dan serial TV favoritmu atau dukung request komunitas di ${SITE_NAME}.`;

  usePageSeo({
    title: `Request Film & Serial TV — ${SITE_NAME}`,
    description: reqDescription,
    canonicalPath: '/request',
    structuredData: reqOrigin
      ? {
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: `Request Film & Serial TV — ${SITE_NAME}`,
          description: reqDescription,
          url: `${reqOrigin}/request`,
        }
      : null,
  });

  // Request Form Modal state
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [debouncedTitle, setDebouncedTitle] = useState('');
  const [selectedMedia, setSelectedMedia] = useState<MediaCardItem | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [releaseYear, setReleaseYear] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Community board state (displayed right at the top of the page)
  const [boardSort, setBoardSort] = useState<BoardSort>('popular');
  const [boardSearch, setBoardSearch] = useState('');
  const [page, setPage] = useState(1);
  const [highlightedRequestId, setHighlightedRequestId] = useState<number | null>(null);
  const [votingId, setVotingId] = useState<number | null>(null);

  // Popups for "Already in CMS" & "Duplicate Community Request"
  const [existingCmsPopup, setExistingCmsPopup] = useState<ExistingCmsPostSummary | null>(null);
  const [duplicateRequestPopup, setDuplicateRequestPopup] = useState<CommunityRequestItem | null>(
    null
  );

  const authQuery = useQuery({
    queryKey: ['auth'],
    queryFn: fetchAuthSession,
    staleTime: 60_000,
    retry: false,
  });
  const sessionUser = authQuery.data?.authenticated ? authQuery.data.user : null;
  const isAuthenticated = Boolean(sessionUser);
  const isAdmin = sessionUser?.role === 'admin';
  const currentAccountKey = sessionUser
    ? sessionUser.role === 'admin'
      ? 'admin'
      : sessionUser.id
        ? `user:${sessionUser.id}`
        : ''
    : '';

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedTitle(title.trim());
    }, 280);
    return () => window.clearTimeout(timer);
  }, [title]);

  // Universal TMDB multi search (Movie + TV simultaneously) when Request Form Modal is open
  const tmdbSuggestQuery = useQuery({
    queryKey: ['request-tmdb-suggest', debouncedTitle],
    queryFn: () => searchTmdb(debouncedTitle, 'multi'),
    enabled: formModalOpen && isAuthenticated && !selectedMedia && debouncedTitle.length >= 2,
    staleTime: 5 * 60_000,
  });

  // Check published CMS posts matching typed query
  const cmsCheckQuery = useQuery({
    queryKey: ['request-cms-check', debouncedTitle],
    queryFn: () =>
      fetchPublicPosts({
        page: 1,
        limit: 8,
        mediaType: 'all',
        q: debouncedTitle,
      }),
    enabled: formModalOpen && isAuthenticated && debouncedTitle.length >= 2,
    staleTime: 30_000,
  });

  // Community Requests list
  const communityQuery = useQuery({
    queryKey: ['community-requests', boardSort, isAuthenticated],
    queryFn: () => fetchCommunityRequests({ sort: boardSort }),
    staleTime: 15_000,
  });

  const allCommunityItems = useMemo(() => communityQuery.data ?? [], [communityQuery.data]);

  const filteredCommunityItems = useMemo(() => {
    const q = boardSearch.trim().toLowerCase();
    if (!q) return allCommunityItems;
    return allCommunityItems.filter(
      (item) =>
        item.title.toLowerCase().includes(q) || (item.release_year && item.release_year.includes(q))
    );
  }, [allCommunityItems, boardSearch]);

  const totalPages = Math.max(1, Math.ceil(filteredCommunityItems.length / REQUESTS_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const pagedCommunityItems = useMemo(() => {
    const start = (safePage - 1) * REQUESTS_PER_PAGE;
    return filteredCommunityItems.slice(start, start + REQUESTS_PER_PAGE);
  }, [filteredCommunityItems, safePage]);

  const cmsMatches = useMemo(
    () => (cmsCheckQuery.data?.offlineFallback ? [] : (cmsCheckQuery.data?.items ?? [])),
    [cmsCheckQuery.data]
  );

  const suggestions = useMemo(
    () => (tmdbSuggestQuery.data?.items ?? []).slice(0, 6),
    [tmdbSuggestQuery.data]
  );

  const findMatchingCmsPost = (
    tmdbId: number | null,
    mediaType: MediaType | null,
    rawTitle: string,
    year?: string | null
  ): ExistingCmsPostSummary | null => {
    if (tmdbId && mediaType) {
      const byId = cmsMatches.find((p) => p.tmdb_id === tmdbId && p.media_type === mediaType);
      if (byId) return postToSummary(byId);
    }
    const norm = normalizeTitleKey(rawTitle);
    if (!norm) return null;
    const byTitle = cmsMatches.find(
      (p) =>
        normalizeTitleKey(p.title) === norm && (!year || !p.release_year || p.release_year === year)
    );
    return byTitle ? postToSummary(byTitle) : null;
  };

  const findMatchingCommunityRequest = (
    tmdbId: number | null,
    mediaType: MediaType | null,
    rawTitle: string,
    year?: string | null
  ): CommunityRequestItem | null => {
    if (tmdbId && mediaType) {
      const byId = allCommunityItems.find(
        (r) => r.tmdb_id === tmdbId && r.media_type === mediaType
      );
      if (byId) return byId;
    }
    const norm = normalizeTitleKey(rawTitle);
    if (!norm) return null;
    return (
      allCommunityItems.find(
        (r) => r.normalized_title === norm && (!year || !r.release_year || r.release_year === year)
      ) ?? null
    );
  };

  const resetForm = () => {
    setTitle('');
    setDebouncedTitle('');
    setSelectedMedia(null);
    setReleaseYear('');
    setNotes('');
    setDropdownOpen(false);
    setError(null);
  };

  const handleOpenRequestModal = () => {
    if (!isAuthenticated) {
      openAuthPrompt({
        mode: 'login',
        reason: 'Masuk atau daftar akun terlebih dahulu untuk mengajukan request film & serial.',
        onSuccess: () => {
          resetForm();
          setFormModalOpen(true);
        },
      });
      return;
    }
    setError(null);
    setFormModalOpen(true);
  };

  const scrollToRequestCard = (requestId: number) => {
    const idx = filteredCommunityItems.findIndex((r) => r.id === requestId);
    if (idx >= 0) {
      setPage(Math.floor(idx / REQUESTS_PER_PAGE) + 1);
    }
    setHighlightedRequestId(requestId);
    window.setTimeout(() => {
      const el = document.getElementById(`request-card-${requestId}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 100);
    window.setTimeout(() => {
      setHighlightedRequestId((curr) => (curr === requestId ? null : curr));
    }, 3500);
  };

  const handleSelectSuggestion = (item: MediaCardItem) => {
    setDropdownOpen(false);
    setError(null);

    // 1. If already available in CMS -> close form modal & pop up direct watch dialog
    const existingCms = findMatchingCmsPost(
      item.tmdbId,
      item.mediaType,
      item.title,
      item.releaseYear
    );
    if (existingCms) {
      setFormModalOpen(false);
      setExistingCmsPopup(existingCms);
      return;
    }

    // 2. If already requested by community -> close form modal & pop up anti-duplicate upvote dialog
    const existingReq = findMatchingCommunityRequest(
      item.tmdbId,
      item.mediaType,
      item.title,
      item.releaseYear
    );
    if (existingReq) {
      setFormModalOpen(false);
      setDuplicateRequestPopup(existingReq);
      return;
    }

    setSelectedMedia(item);
    setTitle(item.title);
    if (item.releaseYear && RELEASE_YEAR_OPTIONS.includes(item.releaseYear)) {
      setReleaseYear(item.releaseYear);
    }
  };

  const handleVote = async (item: CommunityRequestItem, targetDirection: 1 | -1) => {
    if (!isAuthenticated) {
      openAuthPrompt({
        mode: 'login',
        reason: `Masuk atau daftar akun terlebih dahulu untuk memberikan suara pada request "${item.title}".`,
      });
      return;
    }
    if (votingId === item.id) return;

    const nextVote: -1 | 0 | 1 = item.user_vote === targetDirection ? 0 : targetDirection;
    const queryKey = ['community-requests', boardSort, isAuthenticated] as const;
    const prevList = queryClient.getQueryData<CommunityRequestItem[]>(queryKey) ?? [];

    const deltaUp = (nextVote === 1 ? 1 : 0) - (item.user_vote === 1 ? 1 : 0);
    const deltaDown = (nextVote === -1 ? 1 : 0) - (item.user_vote === -1 ? 1 : 0);

    setVotingId(item.id);
    queryClient.setQueryData<CommunityRequestItem[]>(
      queryKey,
      prevList.map((r) =>
        r.id === item.id
          ? {
              ...r,
              upvotes: Math.max(0, r.upvotes + deltaUp),
              downvotes: Math.max(0, r.downvotes + deltaDown),
              score: r.score + deltaUp - deltaDown,
              user_vote: nextVote,
            }
          : r
      )
    );

    try {
      const res = await voteContentRequest(item.id, nextVote);
      if (!res.ok) {
        queryClient.setQueryData<CommunityRequestItem[]>(queryKey, prevList);
        if (res.code === 'AUTH_REQUIRED') {
          openAuthPrompt({
            mode: 'login',
            reason: 'Sesi Anda telah berakhir. Silakan masuk kembali untuk memberikan suara.',
          });
        } else {
          showToast(res.error || 'Gagal menyimpan suara.', 'error');
        }
        return;
      }

      queryClient.setQueryData<CommunityRequestItem[]>(queryKey, (curr = []) =>
        curr.map((r) =>
          r.id === item.id
            ? {
                ...r,
                upvotes: res.upvotes ?? r.upvotes,
                downvotes: res.downvotes ?? r.downvotes,
                score: res.score ?? r.score,
                user_vote: res.user_vote ?? nextVote,
              }
            : r
        )
      );
    } catch {
      queryClient.setQueryData<CommunityRequestItem[]>(queryKey, prevList);
      showToast('Gagal menghubungi server.', 'error');
    } finally {
      setVotingId(null);
    }
  };

  const handleDeleteRequest = async (item: CommunityRequestItem) => {
    if (!window.confirm(`Hapus request "${item.title}"?`)) return;
    const ok = await deleteContentRequest(item.id);
    if (ok) {
      await queryClient.invalidateQueries({ queryKey: ['community-requests'] });
      showToast('Request berhasil dihapus');
    } else {
      showToast('Gagal menghapus request.', 'error');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!isAuthenticated) {
      setFormModalOpen(false);
      openAuthPrompt({
        mode: 'login',
        reason: 'Masuk atau daftar akun terlebih dahulu untuk mengirim request film & serial.',
        onSuccess: () => setFormModalOpen(true),
      });
      return;
    }

    const cleanTitle = (selectedMedia?.title || title).trim();
    if (!cleanTitle) {
      setError('Judul film atau serial wajib diisi.');
      return;
    }

    const inferredMatch =
      selectedMedia ??
      suggestions.find((s) => normalizeTitleKey(s.title) === normalizeTitleKey(cleanTitle)) ??
      null;

    const resolvedMediaType: MediaType = inferredMatch?.mediaType ?? 'movie';
    const resolvedTmdbId = inferredMatch?.tmdbId ?? null;
    const resolvedYear = releaseYear || inferredMatch?.releaseYear || '';

    // Client-side precheck against loaded CMS matches & community board
    const localCmsHit = findMatchingCmsPost(
      resolvedTmdbId,
      resolvedMediaType,
      cleanTitle,
      resolvedYear || null
    );
    if (localCmsHit) {
      setFormModalOpen(false);
      setExistingCmsPopup(localCmsHit);
      return;
    }

    const localDupHit = findMatchingCommunityRequest(
      resolvedTmdbId,
      resolvedMediaType,
      cleanTitle,
      resolvedYear || null
    );
    if (localDupHit) {
      setFormModalOpen(false);
      setDuplicateRequestPopup(localDupHit);
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitContentRequest({
        title: cleanTitle,
        media_type: resolvedMediaType,
        tmdb_id: resolvedTmdbId,
        release_year: resolvedYear,
        poster_url: inferredMatch?.posterUrl ?? null,
        backdrop_url: inferredMatch?.backdropUrl ?? null,
        vote_average: inferredMatch?.rating ?? null,
        notes: notes.trim(),
      });

      if (!res.ok) {
        if (res.code === 'AUTH_REQUIRED') {
          setFormModalOpen(false);
          openAuthPrompt({
            mode: 'login',
            reason: 'Silakan masuk kembali untuk melanjutkan pengiriman request.',
            onSuccess: () => setFormModalOpen(true),
          });
          return;
        }
        if (res.code === 'ALREADY_IN_CMS' && res.existingPost) {
          setFormModalOpen(false);
          setExistingCmsPopup(res.existingPost);
          return;
        }
        if (res.code === 'DUPLICATE_REQUEST' && res.existingRequest) {
          setFormModalOpen(false);
          setDuplicateRequestPopup(res.existingRequest);
          await queryClient.invalidateQueries({ queryKey: ['community-requests'] });
          return;
        }
        setError(res.error || 'Gagal mengirim request.');
        return;
      }

      setFormModalOpen(false);
      resetForm();
      setPage(1);
      await queryClient.invalidateQueries({ queryKey: ['community-requests'] });
      showToast('Request berhasil dipublikasikan!', 'success');
      scrollToRequestCard(res.item.id);
    } catch {
      setError('Gagal menghubungi server Workers.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-20 pb-16 sm:px-6 md:px-10 md:pt-28 lg:px-14">
      {/* Compact Top Header + Primary "Buat Request" Modal Trigger */}
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end md:mb-8">
        <div>
          <p className="eyebrow">Komunitas &amp; Katalog</p>
          <h1 className="mt-2 text-[2rem] leading-[1.05] font-medium tracking-[-0.045em] text-foreground sm:text-5xl">
            Request film &amp; <span className="text-signal">serial</span>
          </h1>
          <p className="mt-2 max-w-xl text-xs leading-relaxed text-muted-foreground sm:text-sm">
            Pantau daftar request komunitas, berikan Upvote agar judul lebih cepat diprioritaskan,
            atau ajukan request baru.
          </p>
        </div>

        <Button
          type="button"
          onClick={handleOpenRequestModal}
          className="w-full shrink-0 sm:w-auto"
        >
          <Plus className="size-4" />
          Buat Request
        </Button>
      </div>

      {/* Community Request Board (Top-most primary content) */}
      <section>
        <div className="mb-4 flex flex-col justify-between gap-2.5 sm:flex-row sm:items-center">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={boardSearch}
              onChange={(e) => {
                setBoardSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Cari di daftar request..."
              className="h-9 w-full rounded-full border border-line bg-card pr-8 pl-9 text-xs text-foreground placeholder:text-zinc-500 focus:border-primary focus:outline-none"
            />
            {boardSearch ? (
              <button
                type="button"
                onClick={() => {
                  setBoardSearch('');
                  setPage(1);
                }}
                aria-label="Bersihkan pencarian"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded-full p-0.5 text-zinc-400 hover:text-white"
              >
                <X className="size-3.5" />
              </button>
            ) : null}
          </div>

          <div
            role="group"
            aria-label="Urutkan request komunitas"
            className="inline-flex w-fit items-center gap-1 rounded-full border border-line bg-card p-1"
          >
            <button
              type="button"
              onClick={() => {
                setBoardSort('popular');
                setPage(1);
              }}
              className={cn(
                'inline-flex cursor-pointer items-center gap-1 rounded-full px-3 py-1 text-xs font-medium transition-colors',
                boardSort === 'popular'
                  ? 'bg-foreground text-background'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Flame className="size-3" />
              Terpopuler
            </button>
            <button
              type="button"
              onClick={() => {
                setBoardSort('newest');
                setPage(1);
              }}
              className={cn(
                'inline-flex cursor-pointer items-center gap-1 rounded-full px-3 py-1 text-xs font-medium transition-colors',
                boardSort === 'newest'
                  ? 'bg-foreground text-background'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Clock className="size-3" />
              Terbaru
            </button>
          </div>
        </div>

        {communityQuery.isLoading ? (
          <div className="space-y-3" aria-hidden="true">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div
                key={idx}
                className="flex items-center gap-4 rounded-2xl border border-line bg-card p-4"
              >
                <div className="aspect-[2/3] w-14 shrink-0 skeleton-block rounded-lg sm:w-16" />
                <div className="flex-1 space-y-2">
                  <div className="h-4 w-48 max-w-full skeleton-block rounded" />
                  <div className="h-3 w-28 skeleton-block rounded" />
                </div>
                <div className="h-9 w-24 skeleton-block rounded-full" />
              </div>
            ))}
          </div>
        ) : filteredCommunityItems.length === 0 ? (
          <div className="rounded-2xl border border-line bg-card p-10 text-center sm:p-12">
            <Sparkles className="mx-auto mb-3 size-8 text-indigo-400" />
            <p className="text-sm font-medium text-white sm:text-base">
              {boardSearch.trim()
                ? `Tidak ada request yang cocok dengan "${boardSearch.trim()}"`
                : 'Belum ada request di daftar komunitas'}
            </p>
            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-muted-foreground sm:text-sm">
              {boardSearch.trim()
                ? 'Coba kata kunci lain atau ajukan judul tersebut lewat tombol Buat Request.'
                : 'Ajukan film atau serial favoritmu agar dapat dipantau dan di-upvote oleh komunitas.'}
            </p>
            <div className="mt-5 flex justify-center">
              <Button type="button" size="sm" onClick={handleOpenRequestModal}>
                <MessageSquarePlus className="size-4" />
                Buat Request Baru
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="space-y-3">
              {pagedCommunityItems.map((req) => {
                const isAvailableInCms = Boolean(
                  req.available_post_slug && req.available_tmdb_id && req.available_media_type
                );
                const availableWatchUrl = isAvailableInCms
                  ? `/watch/${req.available_media_type}/${req.available_tmdb_id}?post=${encodeURIComponent(req.available_post_slug!)}`
                  : null;
                const canDelete =
                  isAdmin || (currentAccountKey !== '' && req.account_key === currentAccountKey);

                return (
                  <article
                    key={req.id}
                    id={`request-card-${req.id}`}
                    className={cn(
                      'flex flex-col justify-between gap-4 rounded-2xl border bg-card p-3.5 transition-all sm:flex-row sm:items-center sm:p-4',
                      highlightedRequestId === req.id
                        ? 'border-primary ring-2 ring-primary/40'
                        : 'border-line hover:border-white/20'
                    )}
                  >
                    <div className="flex min-w-0 items-start gap-3.5">
                      <div className="aspect-[2/3] w-14 shrink-0 overflow-hidden rounded-lg border border-line bg-elevated sm:w-16">
                        <PosterImage src={req.poster_url} alt={req.title} compact />
                      </div>

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h2 className="truncate text-sm font-medium text-white sm:text-base">
                            {req.title}
                          </h2>
                          {req.release_year ? (
                            <span className="font-mono text-xs text-zinc-400">
                              ({req.release_year})
                            </span>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="muted">
                            {req.media_type === 'tv' ? (
                              <>
                                <Tv className="size-2.5" /> Serial TV
                              </>
                            ) : (
                              <>
                                <Film className="size-2.5" /> Film
                              </>
                            )}
                          </Badge>

                          {typeof req.vote_average === 'number' && req.vote_average > 0 ? (
                            <Badge variant="amber">
                              <Star className="size-2.5 fill-amber-400 text-amber-400" />
                              {req.vote_average.toFixed(1)}
                            </Badge>
                          ) : null}

                          {isAvailableInCms || req.status === 'added' ? (
                            <Badge variant="emerald">
                              <CheckCircle2 className="size-2.5" />
                              Tersedia di Katalog
                            </Badge>
                          ) : req.status === 'approved' ? (
                            <Badge variant="accent">Diproses</Badge>
                          ) : (
                            <Badge variant="glass">Menunggu</Badge>
                          )}
                        </div>

                        {req.notes ? (
                          <p className="line-clamp-2 text-xs leading-relaxed text-zinc-300">
                            &ldquo;{req.notes}&rdquo;
                          </p>
                        ) : null}

                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                          <span>{formatRelativeDate(req.created_at)}</span>
                          {canDelete ? (
                            <>
                              <span>•</span>
                              <button
                                type="button"
                                onClick={() => void handleDeleteRequest(req)}
                                aria-label={`Hapus request ${req.title}`}
                                className="inline-flex cursor-pointer items-center gap-1 text-zinc-500 transition-colors hover:text-rose-400"
                              >
                                <Trash2 className="size-3" />
                                Hapus
                              </button>
                            </>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    {/* Right Actions: Watch CTA (if added) + Upvote / Downvote Controls */}
                    <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line pt-2.5 sm:border-0 sm:pt-0">
                      {availableWatchUrl ? (
                        <Button asChild size="sm">
                          <Link to={availableWatchUrl}>
                            <Play className="size-3.5 fill-current" />
                            Tonton
                          </Link>
                        </Button>
                      ) : null}

                      <div className="inline-flex items-center gap-1 rounded-full border border-line bg-elevated p-1">
                        <button
                          type="button"
                          disabled={votingId === req.id}
                          onClick={() => void handleVote(req, 1)}
                          aria-label={`Upvote ${req.title}`}
                          aria-pressed={req.user_vote === 1}
                          className={cn(
                            'inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-xs font-medium transition-colors',
                            req.user_vote === 1
                              ? 'bg-primary-strong text-white shadow-sm'
                              : 'text-zinc-300 hover:bg-white/8 hover:text-white'
                          )}
                        >
                          <ThumbsUp className="size-3.5" />
                          <span>{req.upvotes}</span>
                        </button>

                        <button
                          type="button"
                          disabled={votingId === req.id}
                          onClick={() => void handleVote(req, -1)}
                          aria-label={`Downvote ${req.title}`}
                          aria-pressed={req.user_vote === -1}
                          className={cn(
                            'inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-xs font-medium transition-colors',
                            req.user_vote === -1
                              ? 'bg-rose-500/25 text-rose-200 ring-1 ring-rose-500/40'
                              : 'text-zinc-400 hover:bg-white/8 hover:text-zinc-200'
                          )}
                        >
                          <ThumbsDown className="size-3.5" />
                          <span>{req.downvotes}</span>
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            <PaginationBar
              page={safePage}
              totalPages={totalPages}
              onPageChange={setPage}
              ariaLabel="Navigasi halaman request komunitas"
            />
          </>
        )}
      </section>

      {/* Popup Modal: Request Creation Form (Universal TMDB Search + Year Dropdown, No Requester Label) */}
      <Dialog
        open={formModalOpen}
        onOpenChange={(open) => {
          setFormModalOpen(open);
          if (!open) {
            setDropdownOpen(false);
            setError(null);
          }
        }}
      >
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MessageSquarePlus className="size-4 text-primary" />
              Buat Request Film / Serial
            </DialogTitle>
            <DialogDescription>
              Cari judul secara universal dari TMDB agar poster, tipe konten, dan tahun rilis terisi
              otomatis.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4">
            {error ? (
              <div className="rounded-xl border border-rose-500/35 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200">
                {error}
              </div>
            ) : null}

            {/* Universal Movie + TV TMDB Search Input */}
            <div>
              <label
                htmlFor="request-title"
                className="mb-2 block font-mono text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase"
              >
                Judul Film atau Serial TV <span className="text-rose-400">*</span>
              </label>

              {selectedMedia ? (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-primary/45 bg-primary/10 p-2.5">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="aspect-[2/3] w-10 shrink-0 overflow-hidden rounded-md bg-elevated">
                      <PosterImage
                        src={selectedMedia.posterUrl}
                        alt={selectedMedia.title}
                        compact
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-white">
                        {selectedMedia.title}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <Badge variant="accent">
                          {selectedMedia.mediaType === 'tv' ? (
                            <>
                              <Tv className="size-2.5" /> Serial TV
                            </>
                          ) : (
                            <>
                              <Film className="size-2.5" /> Film
                            </>
                          )}
                        </Badge>
                        {selectedMedia.releaseYear ? (
                          <Badge variant="muted">{selectedMedia.releaseYear}</Badge>
                        ) : null}
                        {typeof selectedMedia.rating === 'number' && selectedMedia.rating > 0 ? (
                          <Badge variant="amber">
                            <Star className="size-2.5 fill-amber-400 text-amber-400" />
                            {selectedMedia.rating.toFixed(1)}
                          </Badge>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedMedia(null);
                      setTitle('');
                      setDebouncedTitle('');
                    }}
                    aria-label="Ganti judul pilihan"
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-line bg-card px-2.5 py-1 text-xs text-zinc-300 transition-colors hover:border-white/25 hover:text-white"
                  >
                    <X className="size-3.5" />
                    Ganti
                  </button>
                </div>
              ) : (
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-zinc-500" />
                  <Input
                    id="request-title"
                    value={title}
                    onFocus={() => setDropdownOpen(true)}
                    onChange={(e) => {
                      setTitle(e.target.value);
                      setDropdownOpen(true);
                    }}
                    placeholder="Ketik judul film atau serial (otomatis cari dari TMDB)..."
                    maxLength={200}
                    autoComplete="off"
                    autoFocus
                    className="pr-9 pl-10"
                    required
                  />
                  {tmdbSuggestQuery.isFetching ? (
                    <Loader2 className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 animate-spin text-primary" />
                  ) : title ? (
                    <button
                      type="button"
                      onClick={() => {
                        setTitle('');
                        setDebouncedTitle('');
                      }}
                      aria-label="Bersihkan judul"
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded-full p-1 text-zinc-400 hover:text-white"
                    >
                      <X className="size-3.5" />
                    </button>
                  ) : null}
                </div>
              )}

              {/* Inline Modal-Safe TMDB Universal Autocomplete Results */}
              {!selectedMedia && dropdownOpen && debouncedTitle.length >= 2 ? (
                <div className="mt-2 max-h-60 overflow-y-auto rounded-xl border border-line bg-elevated/80 p-1.5">
                  {tmdbSuggestQuery.isLoading ? (
                    <div className="flex items-center justify-center gap-2 py-5 text-xs text-muted-foreground">
                      <Loader2 className="size-4 animate-spin text-primary" />
                      <span>Mencari di katalog TMDB...</span>
                    </div>
                  ) : suggestions.length === 0 ? (
                    <div className="px-3 py-3.5 text-center text-xs text-muted-foreground">
                      Tidak ditemukan di TMDB. Anda tetap dapat mengirim judul manual di atas.
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <p className="px-2 py-1 font-mono text-[10px] tracking-wider text-muted-foreground uppercase">
                        Hasil Pencarian TMDB
                      </p>
                      {suggestions.map((item) => {
                        const inCms = findMatchingCmsPost(
                          item.tmdbId,
                          item.mediaType,
                          item.title,
                          item.releaseYear
                        );
                        const inCommunity = !inCms
                          ? findMatchingCommunityRequest(
                              item.tmdbId,
                              item.mediaType,
                              item.title,
                              item.releaseYear
                            )
                          : null;

                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleSelectSuggestion(item)}
                            className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-card"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <div className="aspect-[2/3] w-8 shrink-0 overflow-hidden rounded bg-card">
                                <PosterImage src={item.posterUrl} alt={item.title} compact />
                              </div>
                              <div className="min-w-0">
                                <p className="truncate text-xs font-medium text-white sm:text-sm">
                                  {item.title}
                                </p>
                                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-400">
                                  <span className="inline-flex items-center gap-1 text-zinc-300">
                                    {item.mediaType === 'tv' ? (
                                      <>
                                        <Tv className="size-3 text-indigo-300" /> Serial TV
                                      </>
                                    ) : (
                                      <>
                                        <Film className="size-3 text-indigo-300" /> Film
                                      </>
                                    )}
                                  </span>
                                  {item.releaseYear ? <span>• {item.releaseYear}</span> : null}
                                  {typeof item.rating === 'number' && item.rating > 0 ? (
                                    <span className="inline-flex items-center gap-0.5 text-amber-300">
                                      • <Star className="size-2.5 fill-amber-400 text-amber-400" />
                                      {item.rating.toFixed(1)}
                                    </span>
                                  ) : null}
                                </div>
                              </div>
                            </div>

                            <div className="shrink-0">
                              {inCms ? (
                                <Badge variant="emerald">Tersedia</Badge>
                              ) : inCommunity ? (
                                <Badge variant="accent">Sudah Ada</Badge>
                              ) : (
                                <Badge variant="muted">Pilih</Badge>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : null}
            </div>

            {/* Release Year Dropdown */}
            <div>
              <label
                htmlFor="request-year"
                className="mb-2 block font-mono text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase"
              >
                Tahun Rilis
              </label>
              <div className="relative">
                <Calendar className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-zinc-500" />
                <select
                  id="request-year"
                  value={releaseYear}
                  onChange={(e) => setReleaseYear(e.target.value)}
                  className="flex h-10 w-full cursor-pointer rounded-lg border border-line bg-card pr-8 pl-10 text-sm text-foreground transition-colors hover:border-white/20 focus:border-primary focus:ring-2 focus:ring-primary/25 focus:outline-none"
                >
                  <option value="" className="bg-card text-zinc-300">
                    Pilih Tahun Rilis (Opsional)
                  </option>
                  {RELEASE_YEAR_OPTIONS.map((yr) => (
                    <option key={yr} value={yr} className="bg-card text-foreground">
                      {yr}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Optional Notes */}
            <div>
              <label
                htmlFor="request-notes"
                className="mb-2 block font-mono text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase"
              >
                Catatan Tambahan (Opsional)
              </label>
              <textarea
                id="request-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Misal: butuh subtitle Indonesia, season tertentu, atau resolusi BluRay..."
                maxLength={1000}
                className="w-full rounded-lg border border-line bg-card px-3.5 py-2.5 text-sm text-foreground transition-colors placeholder:text-zinc-500 hover:border-white/20 focus:border-primary focus:ring-2 focus:ring-primary/25 focus:outline-none"
              />
            </div>

            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:items-center sm:justify-end">
              <Button type="button" variant="ghost" onClick={() => setFormModalOpen(false)}>
                Batal
              </Button>
              <Button type="submit" disabled={submitting}>
                <Send className="size-4" />
                {submitting ? 'Memproses...' : 'Kirim Request'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Popup Dialog: Requested Title Already Exists in CMS -> Direct Watch CTA */}
      <Dialog
        open={Boolean(existingCmsPopup)}
        onOpenChange={(open) => {
          if (!open) setExistingCmsPopup(null);
        }}
      >
        <DialogContent className="max-w-md">
          {existingCmsPopup ? (
            <>
              <DialogHeader>
                <div className="mb-1">
                  <Badge variant="emerald">Sudah Tersedia di Katalog</Badge>
                </div>
                <DialogTitle>Judul Ini Siap Ditonton!</DialogTitle>
                <DialogDescription>
                  Film atau serial yang Anda pilih sudah ada di database katalog LeviStream.
                </DialogDescription>
              </DialogHeader>

              <div className="flex items-center gap-3.5 rounded-xl border border-line bg-elevated p-3">
                <div className="aspect-[2/3] w-14 shrink-0 overflow-hidden rounded-lg bg-card">
                  <PosterImage
                    src={existingCmsPopup.thumbnail_url}
                    alt={existingCmsPopup.title}
                    compact
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-white">
                    {existingCmsPopup.title}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <Badge variant="muted">
                      {existingCmsPopup.media_type === 'tv' ? 'Serial TV' : 'Film'}
                    </Badge>
                    {existingCmsPopup.release_year ? (
                      <Badge variant="muted">{existingCmsPopup.release_year}</Badge>
                    ) : null}
                    {typeof existingCmsPopup.vote_average === 'number' &&
                    existingCmsPopup.vote_average > 0 ? (
                      <Badge variant="amber">
                        <Star className="size-2.5 fill-amber-400 text-amber-400" />
                        {existingCmsPopup.vote_average.toFixed(1)}
                      </Badge>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button type="button" variant="ghost" onClick={() => setExistingCmsPopup(null)}>
                  Tutup
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    const targetUrl = buildCmsWatchUrl(existingCmsPopup);
                    setExistingCmsPopup(null);
                    resetForm();
                    navigate(targetUrl);
                  }}
                >
                  <Play className="size-4 fill-current" />
                  Tonton Sekarang
                </Button>
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Popup Dialog: Anti-Duplicate Prompt -> Direct Upvote Instead */}
      <Dialog
        open={Boolean(duplicateRequestPopup)}
        onOpenChange={(open) => {
          if (!open) setDuplicateRequestPopup(null);
        }}
      >
        <DialogContent className="max-w-md">
          {duplicateRequestPopup ? (
            <>
              <DialogHeader>
                <div className="mb-1">
                  <Badge variant="accent">Anti-Duplikat • Sudah Direquest</Badge>
                </div>
                <DialogTitle>Judul Sudah Ada di Daftar Request</DialogTitle>
                <DialogDescription>
                  Judul ini sudah pernah diajukan sebelumnya. Berikan Upvote sebagai gantinya agar
                  lebih cepat diprioritaskan admin!
                </DialogDescription>
              </DialogHeader>

              <div className="flex items-center gap-3.5 rounded-xl border border-line bg-elevated p-3">
                <div className="aspect-[2/3] w-14 shrink-0 overflow-hidden rounded-lg bg-card">
                  <PosterImage
                    src={duplicateRequestPopup.poster_url}
                    alt={duplicateRequestPopup.title}
                    compact
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-white">
                    {duplicateRequestPopup.title}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {duplicateRequestPopup.release_year
                      ? `${duplicateRequestPopup.release_year} • `
                      : ''}
                    {duplicateRequestPopup.upvotes} Upvote saat ini
                  </p>
                </div>
              </div>

              <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setDuplicateRequestPopup(null)}
                >
                  Batal
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    const target = duplicateRequestPopup;
                    setDuplicateRequestPopup(null);
                    resetForm();
                    if (target.user_vote !== 1) {
                      void handleVote(target, 1);
                      showToast(`Upvote ditambahkan untuk "${target.title}"`, 'success');
                    }
                    scrollToRequestCard(target.id);
                  }}
                >
                  <ThumbsUp className="size-4" />
                  {duplicateRequestPopup.user_vote === 1
                    ? 'Lihat di Daftar Request'
                    : 'Upvote Request Ini'}
                </Button>
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </main>
  );
}
