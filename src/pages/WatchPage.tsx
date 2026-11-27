import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Calendar, Clock, Film, Play, Sparkles, Star, Tv, Users } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { MarkdownRenderer } from '@/components/MarkdownRenderer';
import { MediaCarousel } from '@/components/MediaCarousel';
import { PosterImage } from '@/components/PosterImage';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { VideoPlayer } from '@/components/VideoPlayer';
import { fetchPostBySlugOrId, fetchPostByTmdb } from '@/lib/api';
import { fetchMediaDetails } from '@/lib/tmdb';
import { formatFullDateTime } from '@/lib/utils';
import type { MediaType } from '@/types/media';

function DetailSkeleton() {
  return (
    <div className="mx-auto max-w-7xl px-4 pt-20 sm:px-6">
      {/* Back button skeleton */}
      <div className="mb-4 h-8 w-24 animate-pulse rounded-xl bg-white/8" />

      {/* Video Player skeleton */}
      <div className="mb-6 aspect-video w-full animate-pulse rounded-xl bg-white/6 sm:mb-8" />

      {/* Details Grid skeleton */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        <div className="hidden lg:col-span-3 lg:block">
          <div className="aspect-[2/3] w-full animate-pulse rounded-2xl bg-white/6" />
        </div>

        <div className="space-y-5 lg:col-span-9">
          <div className="flex items-start gap-3.5 lg:block">
            <div className="aspect-[2/3] w-20 shrink-0 animate-pulse rounded-xl bg-white/6 lg:hidden" />
            <div className="min-w-0 flex-1 space-y-3">
              <div className="h-8 w-3/4 animate-pulse rounded-lg bg-white/8 sm:h-10" />
              <div className="flex flex-wrap gap-2">
                <div className="h-6 w-16 animate-pulse rounded-full bg-white/6" />
                <div className="h-6 w-20 animate-pulse rounded-full bg-white/6" />
                <div className="h-6 w-14 animate-pulse rounded-full bg-white/6" />
              </div>
            </div>
          </div>

          <div className="flex gap-2">
            <div className="h-7 w-16 animate-pulse rounded-lg bg-white/6" />
            <div className="h-7 w-20 animate-pulse rounded-lg bg-white/6" />
            <div className="h-7 w-18 animate-pulse rounded-lg bg-white/6" />
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#12131a] p-5 sm:p-6">
            <div className="mb-3 h-4 w-28 animate-pulse rounded bg-white/8" />
            <div className="space-y-2.5">
              <div className="h-4 w-full animate-pulse rounded bg-white/6" />
              <div className="h-4 w-11/12 animate-pulse rounded bg-white/6" />
              <div className="h-4 w-10/12 animate-pulse rounded bg-white/6" />
              <div className="h-4 w-2/3 animate-pulse rounded bg-white/6" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function WatchPage() {
  const { mediaType: rawType, tmdbId: rawId } = useParams<{
    mediaType: string;
    tmdbId: string;
  }>();
  const [searchParams] = useSearchParams();
  const postSlug = searchParams.get('post');

  const mediaType: MediaType = rawType === 'tv' ? 'tv' : 'movie';
  const tmdbId = Number.parseInt(rawId || '0', 10);

  const [videoSourceMode, setVideoSourceMode] = useState<'cms' | 'trailer'>('cms');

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

  const detail = detailQuery.data?.detail;
  const cmsPost = cmsPostQuery.data;

  // Render pure skeleton until detail & CMS data resolve
  const isInitialLoading = detailQuery.isLoading || cmsPostQuery.isLoading;
  if (isInitialLoading && !detail && !cmsPost) {
    return (
      <main className="relative flex-1 pb-12">
        <DetailSkeleton />
      </main>
    );
  }

  const displayTitle = cmsPost?.title || detail?.title || `TMDB #${tmdbId}`;
  const displayPoster = cmsPost?.thumbnail_url || detail?.posterUrl || '';
  const displayBackdrop = cmsPost?.backdrop_url || detail?.backdropUrl || displayPoster;
  const displayRating = detail?.voteAverage ?? cmsPost?.vote_average ?? null;
  const displayYear = detail?.releaseYear || cmsPost?.release_year || null;

  const hasCmsVideo = Boolean(cmsPost?.video_url);
  const hasTrailer = Boolean(detail?.trailerUrl);
  const activeVideoUrl =
    videoSourceMode === 'cms' && hasCmsVideo
      ? cmsPost!.video_url
      : hasTrailer
        ? detail!.trailerUrl!
        : cmsPost?.video_url || '';

  return (
    <main className="relative flex-1 pb-12">
      {/* Ambient Backdrop */}
      {displayBackdrop ? (
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[460px] overflow-hidden opacity-30">
          <img
            src={displayBackdrop}
            alt=""
            className="size-full object-cover object-center blur-xs"
          />
          <div className="absolute inset-0 bg-linear-to-b from-[#06070b]/40 via-[#06070b]/85 to-[#06070b]" />
        </div>
      ) : null}

      <div className="relative z-10 mx-auto max-w-7xl px-4 pt-20 sm:px-6">
        {/* 1. Back button + Video source toggle */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <Button asChild variant="glass" size="sm">
            <Link to="/">
              <ArrowLeft className="size-4" />
              Kembali
            </Link>
          </Button>

          {hasCmsVideo && hasTrailer ? (
            <div className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-[#12131a] p-1">
              <button
                type="button"
                onClick={() => setVideoSourceMode('cms')}
                className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  videoSourceMode === 'cms'
                    ? 'bg-indigo-500 text-white'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                Stream Utama
              </button>
              <button
                type="button"
                onClick={() => setVideoSourceMode('trailer')}
                className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  videoSourceMode === 'trailer'
                    ? 'bg-indigo-500 text-white'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                Trailer Resmi
              </button>
            </div>
          ) : null}
        </div>

        {/* 2. Video Player */}
        <section className="mb-6 sm:mb-8">
          {activeVideoUrl ? (
            <VideoPlayer url={activeVideoUrl} poster={displayBackdrop} title={displayTitle} />
          ) : (
            <div className="flex aspect-video w-full flex-col items-center justify-center gap-3 rounded-xl border border-white/10 bg-[#12131a] p-6 text-center">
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

        {/* 3 & 4. Metadata + Synopsis */}
        <section className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Desktop Full Poster Column */}
          <div className="hidden lg:col-span-3 lg:block">
            <div className="aspect-[2/3] overflow-hidden rounded-2xl border border-white/10 bg-zinc-900">
              <PosterImage src={displayPoster} alt={displayTitle} />
            </div>
          </div>

          <div className="space-y-5 lg:col-span-9">
            {/* Compact Mobile Header (Mini Poster + Title + Metadata Badges) */}
            <div className="flex items-start gap-3.5 lg:block">
              <div className="aspect-[2/3] w-20 shrink-0 overflow-hidden rounded-xl border border-white/12 bg-zinc-900 lg:hidden">
                <PosterImage src={displayPoster} alt={displayTitle} compact />
              </div>

              <div className="min-w-0 flex-1 space-y-2.5">
                <h1 className="text-xl font-bold tracking-tight text-white sm:text-3xl lg:text-4xl">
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
                    <Badge variant="sky">{cmsPost.release_type}</Badge>
                  ) : null}

                  {cmsPost?.resolution || cmsPost?.quality_label ? (
                    <Badge variant="emerald">{cmsPost.resolution || cmsPost.quality_label}</Badge>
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
                    className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-zinc-300"
                  >
                    {genre}
                  </span>
                ))}
              </div>
            ) : null}

            {/* TMDB Overview */}
            {detail?.overview ? (
              <div className="rounded-2xl border border-white/10 bg-[#12131a] p-5 sm:p-6">
                <h2 className="mb-2 text-xs font-semibold tracking-wide text-zinc-400 uppercase sm:text-sm">
                  Sinopsis (TMDB)
                </h2>
                <p className="text-sm leading-relaxed text-zinc-200 sm:text-base">
                  {detail.overview}
                </p>
              </div>
            ) : null}

            {/* Optional CMS Markdown Article */}
            {cmsPost?.markdown_content ? (
              <div className="rounded-2xl border border-indigo-500/25 bg-[#12131a] p-5 sm:p-6">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                  <div className="flex items-center gap-2 text-sm font-semibold text-indigo-300">
                    <Sparkles className="size-4" />
                    Catatan Kurator & Ulasan
                  </div>
                  <span className="text-xs text-zinc-400">
                    Dipublikasikan: {formatFullDateTime(cmsPost.published_at)}
                  </span>
                </div>
                <MarkdownRenderer content={cmsPost.markdown_content} />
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
                      className="w-26 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-[#12131a] sm:w-28"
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
        {detail?.recommendations.length ? (
          <section className="mt-12">
            <MediaCarousel title="Rekomendasi Serupa" items={detail.recommendations.slice(0, 20)} />
          </section>
        ) : null}
      </div>
    </main>
  );
}
