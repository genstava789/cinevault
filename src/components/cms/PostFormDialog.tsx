import {
  Calendar,
  CheckCircle2,
  Film,
  Image as ImageIcon,
  Loader2,
  Search,
  Sparkles,
  Upload,
  Video,
} from 'lucide-react';
import { useState } from 'react';
import { MarkdownEditor } from '@/components/cms/MarkdownEditor';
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
  type SavePostInput,
  updateAdminPost,
  uploadThumbnailToBucket,
} from '@/lib/api';
import { fetchMediaDetails, searchTmdb } from '@/lib/tmdb';
import { toLocalDateTimeInputValue } from '@/lib/utils';
import type { MediaCardItem, MediaType, PostRecord, PostStatus } from '@/types/media';

interface PostFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingPost: PostRecord | null;
  s3Enabled: boolean;
  onSaved: () => void;
}

const RELEASE_TYPE_PRESETS = ['WEB-DL', 'BluRay', 'HDRip', 'IMAX', 'HDTV'];
const RESOLUTION_PRESETS = ['1080p', '2160p 4K', '720p', '480p'];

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
  const [tmdbQuery, setTmdbQuery] = useState('');
  const [tmdbSearchType, setTmdbSearchType] = useState<'multi' | MediaType>('multi');
  const [tmdbResults, setTmdbResults] = useState<MediaCardItem[]>([]);
  const [searchingTmdb, setSearchingTmdb] = useState(false);

  const [tmdbId, setTmdbId] = useState(() => (editingPost ? String(editingPost.tmdb_id) : ''));
  const [mediaType, setMediaType] = useState<MediaType>(editingPost?.media_type ?? 'movie');
  const [title, setTitle] = useState(editingPost?.title ?? '');
  const [slug] = useState(editingPost?.slug ?? '');
  const [videoUrl, setVideoUrl] = useState(editingPost?.video_url ?? '');
  const [thumbnailUrl, setThumbnailUrl] = useState(editingPost?.thumbnail_url ?? '');
  const [backdropUrl, setBackdropUrl] = useState(editingPost?.backdrop_url ?? '');
  const [releaseType, setReleaseType] = useState(editingPost?.release_type ?? 'WEB-DL');
  const [resolution, setResolution] = useState(
    editingPost?.resolution ?? editingPost?.quality_label ?? '1080p'
  );
  const [releaseYear, setReleaseYear] = useState(editingPost?.release_year ?? '');
  const [originalLanguage, setOriginalLanguage] = useState(editingPost?.original_language ?? '');
  const [voteAverage, setVoteAverage] = useState(() =>
    editingPost && editingPost.vote_average !== null ? String(editingPost.vote_average) : ''
  );
  const [markdownContent, setMarkdownContent] = useState(editingPost?.markdown_content ?? '');
  const [isTrending, setIsTrending] = useState(() => Boolean(editingPost?.is_trending));
  const [status, setStatus] = useState<PostStatus>(editingPost?.status ?? 'published');
  const [publishedAtLocal, setPublishedAtLocal] = useState(() =>
    toLocalDateTimeInputValue(editingPost?.published_at)
  );

  const [uploadingS3, setUploadingS3] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSearchTmdb = async () => {
    if (!tmdbQuery.trim()) return;
    setSearchingTmdb(true);
    setError(null);
    try {
      const res = await searchTmdb(tmdbQuery, tmdbSearchType);
      setTmdbResults(res.items.slice(0, 8));
    } catch {
      setError('Gagal mencari metadata di TMDB.');
    } finally {
      setSearchingTmdb(false);
    }
  };

  const handleSelectTmdbItem = async (item: MediaCardItem) => {
    setTmdbId(String(item.tmdbId));
    setMediaType(item.mediaType);
    setTitle(item.title);
    setThumbnailUrl(item.posterUrl);
    setBackdropUrl(item.backdropUrl || '');
    setReleaseYear(item.releaseYear || '');
    setOriginalLanguage(item.originalLanguage || '');
    setVoteAverage(item.rating !== null ? String(item.rating) : '');
    setTmdbResults([]);

    if (!videoUrl.trim()) {
      const { detail } = await fetchMediaDetails(item.mediaType, item.tmdbId);
      if (detail.trailerUrl) {
        setVideoUrl(detail.trailerUrl);
      }
      if (!item.backdropUrl && detail.backdropUrl) {
        setBackdropUrl(detail.backdropUrl);
      }
    }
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
      setError('Pilih judul dari pencarian TMDB atau masukkan TMDB ID yang valid.');
      return;
    }
    if (!videoUrl.trim()) {
      setError('URL Video wajib diisi.');
      return;
    }
    if (!thumbnailUrl.trim()) {
      setError('URL Gambar / Thumbnail wajib diisi.');
      return;
    }

    const isoPublished = publishedAtLocal
      ? new Date(publishedAtLocal).toISOString()
      : new Date().toISOString();

    const payload: SavePostInput = {
      tmdb_id: parsedTmdbId,
      media_type: mediaType,
      title: title.trim() || `TMDB #${parsedTmdbId}`,
      slug: slug.trim() || undefined,
      video_url: videoUrl.trim(),
      thumbnail_url: thumbnailUrl.trim(),
      backdrop_url: backdropUrl.trim() || null,
      release_type: releaseType.trim() || 'WEB-DL',
      resolution: resolution.trim() || '1080p',
      quality_label: resolution.trim() || '1080p',
      release_year: releaseYear.trim() || null,
      original_language: originalLanguage.trim() || null,
      vote_average: voteAverage ? Number(voteAverage) : null,
      markdown_content: markdownContent.trim() || null,
      is_trending: isTrending,
      status,
      published_at: isoPublished,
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
          Cari judul dari TMDB untuk auto-fill metadata. Cukup isi <strong>URL Video</strong> dan{' '}
          <strong>Thumbnail</strong> — deskripsi Markdown bersifat opsional.
        </DialogDescription>
      </DialogHeader>

      <div className="mb-5 rounded-2xl border border-indigo-500/25 bg-indigo-500/8 p-4">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-300 uppercase">
            <Sparkles className="size-3.5" />
            TMDB Auto-Fill
          </span>
          <div className="flex items-center gap-1">
            {(['multi', 'movie', 'tv'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTmdbSearchType(t)}
                className={`cursor-pointer rounded-md px-2 py-0.5 text-[11px] font-medium ${
                  tmdbSearchType === t
                    ? 'bg-indigo-500 text-white'
                    : 'bg-white/5 text-zinc-400 hover:text-white'
                }`}
              >
                {t === 'multi' ? 'Semua' : t === 'movie' ? 'Movie' : 'TV'}
              </button>
            ))}
          </div>
        </div>

        <div className="flex gap-2">
          <Input
            value={tmdbQuery}
            onChange={(e) => setTmdbQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleSearchTmdb();
              }
            }}
            placeholder="Ketik judul film/serial atau TMDB ID (mis. 157336)..."
          />
          <Button
            type="button"
            variant="glass"
            onClick={() => void handleSearchTmdb()}
            disabled={searchingTmdb}
          >
            {searchingTmdb ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Search className="size-4" />
            )}
            Cari TMDB
          </Button>
        </div>

        {tmdbResults.length > 0 ? (
          <div className="mt-3 grid max-h-60 grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-2">
            {tmdbResults.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => void handleSelectTmdbItem(item)}
                className="flex cursor-pointer items-center gap-3 rounded-xl border border-white/10 bg-black/45 p-2 text-left transition-colors hover:border-indigo-400/50 hover:bg-white/10"
              >
                <img
                  src={item.posterUrl}
                  alt={item.title}
                  className="h-14 w-10 shrink-0 rounded-lg object-cover"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-white">{item.title}</p>
                  <div className="mt-0.5 flex items-center gap-2 text-[11px] text-zinc-400">
                    <span className="uppercase">{item.mediaType}</span>
                    <span>• {item.releaseYear || 'N/A'}</span>
                    <span>• #{item.tmdbId}</span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {error ? (
          <div className="rounded-xl border border-rose-500/35 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300">TMDB ID *</label>
            <Input
              value={tmdbId}
              onChange={(e) => setTmdbId(e.target.value)}
              placeholder="157336"
              required
            />
          </div>

          <div>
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

          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-zinc-300">
              Judul (Auto-fill TMDB / Bisa Diedit)
            </label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Judul film atau serial..."
            />
          </div>
        </div>

        <div>
          <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-zinc-200">
            <Video className="size-3.5 text-indigo-400" />
            URL Video <Badge variant="accent">Wajib</Badge>
          </label>
          <Input
            value={videoUrl}
            onChange={(e) => setVideoUrl(e.target.value)}
            placeholder="https://www.youtube.com/watch?v=... atau https://cdn.example.com/video.mp4 / .m3u8"
            required
          />
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 text-xs font-medium text-zinc-200">
              <ImageIcon className="size-3.5 text-indigo-400" />
              URL Gambar / Thumbnail <Badge variant="accent">Wajib</Badge>
            </label>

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
                Mode Gratis: Menggunakan TMDB CDN / URL Eksternal (S3 nonaktif)
              </span>
            )}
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
              placeholder="https://image.tmdb.org/t/p/w500/..."
              required
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300">Sumber Rilisan</label>
            <Input
              value={releaseType}
              onChange={(e) => setReleaseType(e.target.value)}
              list="release-type-presets"
              placeholder="WEB-DL / BluRay"
            />
            <datalist id="release-type-presets">
              {RELEASE_TYPE_PRESETS.map((r) => (
                <option key={r} value={r} />
              ))}
            </datalist>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300">Resolusi Video</label>
            <Input
              value={resolution}
              onChange={(e) => setResolution(e.target.value)}
              list="resolution-presets"
              placeholder="1080p / 2160p 4K"
            />
            <datalist id="resolution-presets">
              {RESOLUTION_PRESETS.map((q) => (
                <option key={q} value={q} />
              ))}
            </datalist>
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

        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/4 px-3.5 py-2.5">
          <div>
            <p className="text-xs font-medium text-zinc-200">Tampilkan di Trending Beranda</p>
            <p className="text-[11px] text-zinc-500">
              Kurasi postingan ini agar muncul pada baris Trending Hari Ini di halaman utama.
            </p>
          </div>
          <input
            type="checkbox"
            checked={isTrending}
            onChange={(e) => setIsTrending(e.target.checked)}
            className="size-4 accent-indigo-500"
          />
        </label>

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
    </DialogContent>
  );
}
