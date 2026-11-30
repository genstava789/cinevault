import { useQuery } from '@tanstack/react-query';
import { Check, Image as ImageIcon, Loader2 } from 'lucide-react';
import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { fetchMediaImageGallery } from '@/lib/tmdb';
import { cn } from '@/lib/utils';
import type { MediaType } from '@/types/media';

interface TmdbGalleryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mediaType: MediaType;
  tmdbId: number;
  initialTab?: 'posters' | 'backdrops';
  targetLabel: string;
  selectedUrl: string;
  onSelectImage: (url: string) => void;
}

function getTmdbFilePath(url: string): string | null {
  const match = url.match(/https:\/\/image\.tmdb\.org\/t\/p\/(?:w\d+|original)(\/.+)$/);
  return match ? match[1] : null;
}

export function TmdbGalleryDialog({
  open,
  onOpenChange,
  mediaType,
  tmdbId,
  initialTab = 'posters',
  targetLabel,
  selectedUrl,
  onSelectImage,
}: TmdbGalleryDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <TmdbGalleryDialogBody
          key={`${mediaType}-${tmdbId}-${initialTab}-${targetLabel}`}
          mediaType={mediaType}
          tmdbId={tmdbId}
          initialTab={initialTab}
          targetLabel={targetLabel}
          selectedUrl={selectedUrl}
          onClose={() => onOpenChange(false)}
          onSelectImage={onSelectImage}
        />
      ) : null}
    </Dialog>
  );
}

interface TmdbGalleryDialogBodyProps {
  mediaType: MediaType;
  tmdbId: number;
  initialTab: 'posters' | 'backdrops';
  targetLabel: string;
  selectedUrl: string;
  onClose: () => void;
  onSelectImage: (url: string) => void;
}

function TmdbGalleryDialogBody({
  mediaType,
  tmdbId,
  initialTab,
  targetLabel,
  selectedUrl,
  onClose,
  onSelectImage,
}: TmdbGalleryDialogBodyProps) {
  const [activeTab, setActiveTab] = useState<'posters' | 'backdrops'>(initialTab);

  const galleryQuery = useQuery({
    queryKey: ['tmdb-gallery', mediaType, tmdbId],
    queryFn: () => fetchMediaImageGallery(mediaType, tmdbId),
    enabled: Number.isInteger(tmdbId) && tmdbId > 0,
    staleTime: 24 * 60 * 60_000,
  });

  const gallery = galleryQuery.data ?? { posters: [], backdrops: [] };
  const activePath = getTmdbFilePath(selectedUrl);

  return (
    <DialogContent className="max-h-[88vh] max-w-3xl overflow-y-auto">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <ImageIcon className="size-4 text-indigo-400" />
          Galeri Gambar TMDB #{tmdbId}
        </DialogTitle>
        <DialogDescription>
          Mengisi kolom <span className="font-medium text-zinc-200">{targetLabel}</span>. Pilih
          poster (2:3) atau backdrop lanskap (16:9) beresolusi tinggi langsung dari TMDB.
        </DialogDescription>
      </DialogHeader>

      <Tabs
        value={activeTab}
        onValueChange={(val) => setActiveTab(val === 'backdrops' ? 'backdrops' : 'posters')}
      >
        <TabsList className="mb-4">
          <TabsTrigger value="posters">Poster ({gallery.posters.length})</TabsTrigger>
          <TabsTrigger value="backdrops">Backdrop ({gallery.backdrops.length})</TabsTrigger>
        </TabsList>

        {galleryQuery.isLoading ? (
          <div className="flex flex-col items-center justify-center gap-2 py-14 text-sm text-zinc-400">
            <Loader2 className="size-6 animate-spin text-indigo-400" />
            Memuat koleksi gambar TMDB...
          </div>
        ) : galleryQuery.isError ? (
          <div className="rounded-xl border border-rose-500/35 bg-rose-500/15 px-4 py-3 text-xs text-rose-200">
            Gagal memuat galeri gambar dari TMDB. Pastikan TMDB API Key aktif.
          </div>
        ) : (
          <>
            <TabsContent value="posters">
              {gallery.posters.length === 0 ? (
                <p className="py-10 text-center text-xs text-zinc-400">
                  Tidak ada poster tersedia di TMDB untuk judul ini.
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                  {gallery.posters.map((img) => {
                    const isSelected =
                      selectedUrl === img.fullUrl ||
                      (activePath !== null && activePath === img.filePath);

                    return (
                      <button
                        key={img.filePath}
                        type="button"
                        onClick={() => {
                          onSelectImage(img.fullUrl);
                          onClose();
                        }}
                        className={cn(
                          'group relative aspect-[2/3] cursor-pointer overflow-hidden rounded-xl border bg-[#0d1018] transition-all',
                          isSelected
                            ? 'border-indigo-500 ring-2 ring-indigo-500/45'
                            : 'border-white/10 hover:border-indigo-400/60'
                        )}
                      >
                        <img
                          src={img.previewUrl}
                          alt={`Poster ${img.width}x${img.height}`}
                          loading="lazy"
                          className="size-full object-cover transition-transform duration-200 group-hover:scale-105"
                        />
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between bg-linear-to-t from-black/85 to-transparent px-2 py-1.5 text-[10px] text-zinc-200">
                          <span>
                            {img.width}×{img.height}
                          </span>
                          {img.language ? <span className="uppercase">{img.language}</span> : null}
                        </div>
                        {isSelected ? (
                          <span className="absolute top-2 right-2 flex size-6 items-center justify-center rounded-full bg-indigo-500 text-white shadow-md">
                            <Check className="size-3.5" />
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              )}
            </TabsContent>

            <TabsContent value="backdrops">
              {gallery.backdrops.length === 0 ? (
                <p className="py-10 text-center text-xs text-zinc-400">
                  Tidak ada backdrop tersedia di TMDB untuk judul ini.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {gallery.backdrops.map((img) => {
                    const isSelected =
                      selectedUrl === img.fullUrl ||
                      (activePath !== null && activePath === img.filePath);

                    return (
                      <button
                        key={img.filePath}
                        type="button"
                        onClick={() => {
                          onSelectImage(img.fullUrl);
                          onClose();
                        }}
                        className={cn(
                          'group relative aspect-video cursor-pointer overflow-hidden rounded-xl border bg-[#0d1018] transition-all',
                          isSelected
                            ? 'border-indigo-500 ring-2 ring-indigo-500/45'
                            : 'border-white/10 hover:border-indigo-400/60'
                        )}
                      >
                        <img
                          src={img.previewUrl}
                          alt={`Backdrop ${img.width}x${img.height}`}
                          loading="lazy"
                          className="size-full object-cover transition-transform duration-200 group-hover:scale-105"
                        />
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between bg-linear-to-t from-black/85 to-transparent px-2.5 py-1.5 text-[10px] text-zinc-200">
                          <span>
                            {img.width}×{img.height}
                          </span>
                          {img.language ? (
                            <span className="uppercase">{img.language}</span>
                          ) : (
                            <span className="rounded bg-emerald-500/25 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-200">
                              Tanpa Teks
                            </span>
                          )}
                        </div>
                        {isSelected ? (
                          <span className="absolute top-2 right-2 flex size-6 items-center justify-center rounded-full bg-indigo-500 text-white shadow-md">
                            <Check className="size-3.5" />
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              )}
            </TabsContent>
          </>
        )}
      </Tabs>
    </DialogContent>
  );
}
