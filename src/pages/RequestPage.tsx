import { useQuery } from '@tanstack/react-query';
import {
  CheckCircle2,
  ExternalLink,
  Film,
  MessageSquarePlus,
  Send,
  Sparkles,
  Tv,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { fetchAuthSession, fetchPublicPosts, submitContentRequest } from '@/lib/api';
import { cn, formatDisplayUsername } from '@/lib/utils';
import type { MediaType } from '@/types/media';

export function RequestPage() {
  const [mediaType, setMediaType] = useState<MediaType>('movie');
  const [title, setTitle] = useState('');
  const [debouncedTitle, setDebouncedTitle] = useState('');
  const [releaseYear, setReleaseYear] = useState('');
  const [requesterName, setRequesterName] = useState('');
  const [notes, setNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const authQuery = useQuery({
    queryKey: ['auth'],
    queryFn: fetchAuthSession,
    staleTime: 60_000,
    retry: false,
  });
  const sessionUser = authQuery.data?.authenticated ? authQuery.data.user : null;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedTitle(title.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [title]);

  const existingCmsQuery = useQuery({
    queryKey: ['request-cms-check', mediaType, debouncedTitle],
    queryFn: () =>
      fetchPublicPosts({
        page: 1,
        limit: 4,
        mediaType,
        q: debouncedTitle,
      }),
    enabled: debouncedTitle.length >= 2,
    staleTime: 30_000,
  });

  const existingMatches = existingCmsQuery.data?.offlineFallback
    ? []
    : (existingCmsQuery.data?.items ?? []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    if (!title.trim()) {
      setError('Judul film atau serial wajib diisi.');
      return;
    }

    if (releaseYear.trim() && !/^\d{4}$/.test(releaseYear.trim())) {
      setError('Tahun rilis harus berupa 4 digit angka (contoh: 2024).');
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitContentRequest({
        title: title.trim(),
        media_type: mediaType,
        release_year: releaseYear.trim(),
        requester_name:
          requesterName.trim() || (sessionUser ? formatDisplayUsername(sessionUser.username) : ''),
        notes: notes.trim(),
      });

      if (!res.ok) {
        setError(res.error || 'Gagal mengirim request.');
        return;
      }

      setSuccessMessage(res.message || 'Request berhasil dikirim ke Telegram admin!');
      setTitle('');
      setDebouncedTitle('');
      setReleaseYear('');
      setNotes('');
    } catch {
      setError('Gagal menghubungi server Workers.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 pt-20 pb-16 sm:px-6 md:px-10 md:pt-28 lg:px-14">
      <div className="mb-8 md:mb-10">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex size-9 items-center justify-center rounded-xl border border-primary/40 bg-primary/15 text-indigo-300">
            <MessageSquarePlus className="size-[18px]" />
          </span>
          <Badge variant="accent">Telegram Bot</Badge>
        </div>
        <h1 className="mt-5 text-[2.25rem] leading-[1.04] font-medium tracking-[-0.045em] text-foreground sm:text-5xl">
          Request film &amp; <span className="text-signal">serial</span>
        </h1>
        <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
          Belum menemukan film atau serial di katalog CMS? Isi form di bawah ini untuk mengirim
          request langsung ke admin.
        </p>
      </div>
      <div className="rounded-2xl p-5 glass-panel sm:p-8">
        {successMessage ? (
          <div className="space-y-4 py-4 text-center">
            <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-emerald-500/15 ring-1 ring-emerald-400/35">
              <CheckCircle2 className="size-6 text-emerald-300" />
            </div>
            <div className="space-y-1">
              <h2 className="text-xl font-medium tracking-[-0.03em] text-white">
                Request Terkirim!
              </h2>
              <p className="text-sm text-zinc-300">{successMessage}</p>
            </div>
            <div className="flex flex-wrap justify-center gap-2 pt-2">
              <Button type="button" onClick={() => setSuccessMessage(null)}>
                <MessageSquarePlus className="size-4" />
                Kirim Request Lainnya
              </Button>
              <Button asChild variant="glass">
                <Link to="/">Kembali ke Beranda</Link>
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error ? (
              <div className="rounded-xl border border-rose-500/35 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200">
                {error}
              </div>
            ) : null}

            {/* Media Type Toggle */}
            <div>
              <label className="mb-2 block font-mono text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">
                Tipe Konten
              </label>
              <div className="inline-flex w-full items-center gap-1 rounded-full p-1 glass-pill sm:w-auto">
                <button
                  type="button"
                  onClick={() => setMediaType('movie')}
                  className={cn(
                    'flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition-colors sm:flex-initial sm:text-sm',
                    mediaType === 'movie'
                      ? 'bg-foreground text-background'
                      : 'text-zinc-400 hover:text-white'
                  )}
                >
                  <Film className="size-3.5" />
                  Film
                </button>
                <button
                  type="button"
                  onClick={() => setMediaType('tv')}
                  className={cn(
                    'flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition-colors sm:flex-initial sm:text-sm',
                    mediaType === 'tv'
                      ? 'bg-foreground text-background'
                      : 'text-zinc-400 hover:text-white'
                  )}
                >
                  <Tv className="size-3.5" />
                  Serial TV
                </button>
              </div>
            </div>

            {/* Title Input */}
            <div>
              <label
                htmlFor="request-title"
                className="mb-2 block font-mono text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase"
              >
                Judul {mediaType === 'tv' ? 'Serial TV' : 'Film'}{' '}
                <span className="text-rose-400">*</span>
              </label>
              <Input
                id="request-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  mediaType === 'tv'
                    ? 'contoh: Arcane Season 2, Breaking Bad...'
                    : 'contoh: Interstellar, Spider-Man: Across the Spider-Verse...'
                }
                maxLength={200}
                required
              />
            </div>

            {/* Non-blocking hint if title already exists in CMS */}
            {existingMatches.length > 0 ? (
              <div className="rounded-2xl border border-indigo-400/25 bg-indigo-500/10 p-3.5">
                <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-indigo-200">
                  <Sparkles className="size-3.5" />
                  Judul serupa sudah tersedia di katalog CMS:
                </p>
                <div className="space-y-1.5">
                  {existingMatches.map((post) => (
                    <Link
                      key={post.id}
                      to={`/watch/${post.media_type}/${post.tmdb_id}?post=${encodeURIComponent(post.slug)}`}
                      className="flex items-center justify-between gap-2 rounded-xl border border-line bg-black/25 px-3 py-2 text-xs text-zinc-200 transition-colors hover:border-indigo-400/40 hover:text-white"
                    >
                      <span className="truncate font-medium">
                        {post.title}
                        {post.release_year ? ` (${post.release_year})` : ''}
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1 text-indigo-300">
                        Tonton <ExternalLink className="size-3" />
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="request-year"
                  className="mb-2 block font-mono text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase"
                >
                  Tahun Rilis (Opsional)
                </label>
                <Input
                  id="request-year"
                  value={releaseYear}
                  onChange={(e) => setReleaseYear(e.target.value)}
                  placeholder="contoh: 2024"
                  inputMode="numeric"
                  maxLength={4}
                />
              </div>

              <div>
                <label
                  htmlFor="request-name"
                  className="mb-2 block font-mono text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase"
                >
                  Nama / Username (Opsional)
                </label>
                <Input
                  id="request-name"
                  value={requesterName}
                  onChange={(e) => setRequesterName(e.target.value)}
                  placeholder={
                    sessionUser ? formatDisplayUsername(sessionUser.username) : 'Nama Anda...'
                  }
                  maxLength={80}
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="request-notes"
                className="mb-2 block font-mono text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase"
              >
                Catatan Tambahan / Link TMDB (Opsional)
              </label>
              <textarea
                id="request-notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Misal: butuh subtitle Indonesia, season/episode tertentu, atau sertakan link TMDB..."
                maxLength={1000}
                className="w-full rounded-lg border border-line bg-card px-3.5 py-2.5 text-sm text-foreground transition-colors placeholder:text-zinc-500 hover:border-white/20 focus:border-primary focus:ring-2 focus:ring-primary/25 focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center sm:justify-between">
              <p className="font-mono text-[10px] tracking-wide text-zinc-500">
                Request dikirim otomatis melalui Telegram Bot ke admin.
              </p>
              <Button type="submit" disabled={submitting} className="w-full sm:w-auto">
                <Send className="size-4" />
                {submitting ? 'Mengirim Request...' : 'Kirim Request'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </main>
  );
}
