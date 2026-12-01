import { useQuery } from '@tanstack/react-query';
import { Check, Globe, Image as ImageIcon, Loader2, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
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
  title?: string;
  originalLanguage?: string | null;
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
  title,
  originalLanguage,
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
          title={title}
          originalLanguage={originalLanguage}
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
  title?: string;
  originalLanguage?: string | null;
  initialTab: 'posters' | 'backdrops';
  targetLabel: string;
  selectedUrl: string;
  onClose: () => void;
  onSelectImage: (url: string) => void;
}

function TmdbGalleryDialogBody({
  mediaType,
  tmdbId,
  title,
  originalLanguage,
  initialTab,
  targetLabel,
  selectedUrl,
  onClose,
  onSelectImage,
}: TmdbGalleryDialogBodyProps) {
  const [activeTab, setActiveTab] = useState<'posters' | 'backdrops'>(initialTab);
  // Default to TMDB language backdrops ('with_language') instead of No Language
  const [backdropLangFilter, setBackdropLangFilter] = useState<string>('with_language');
  const [logoFailed, setLogoFailed] = useState(false);

  const galleryQuery = useQuery({
    queryKey: ['tmdb-gallery', mediaType, tmdbId, originalLanguage || ''],
    queryFn: () => fetchMediaImageGallery(mediaType, tmdbId, originalLanguage),
    enabled: Number.isInteger(tmdbId) && tmdbId > 0,
    staleTime: 24 * 60 * 60_000,
  });

  const gallery = useMemo(
    () =>
      galleryQuery.data ?? {
        posters: [],
        backdrops: [],
        logos: [],
        preferredLogoUrl: null,
        preferredLanguageBackdropUrl: null,
      },
    [galleryQuery.data]
  );

  const activePath = getTmdbFilePath(selectedUrl);
  const logoOverlayUrl = !logoFailed ? gallery.preferredLogoUrl : null;

  const languageBackdropCount = useMemo(
    () => gallery.backdrops.filter((img) => img.language !== null).length,
    [gallery.backdrops]
  );
  const textlessBackdropCount = useMemo(
    () => gallery.backdrops.filter((img) => img.language === null).length,
    [gallery.backdrops]
  );

  const availableBackdropLanguages = useMemo(() => {
    const counts = new Map<string, number>();
    for (const img of gallery.backdrops) {
      if (!img.language) continue;
      const code = img.language.toLowerCase();
      counts.set(code, (counts.get(code) ?? 0) + 1);
    }
    return Array.from(counts.entries()).map(([code, count]) => ({ code, count }));
  }, [gallery.backdrops]);

  // If the title has zero language backdrops on TMDB, automatically fall back to showing textless/all
  const effectiveLangFilter =
    backdropLangFilter === 'with_language' && languageBackdropCount === 0
      ? 'all'
      : backdropLangFilter;

  const filteredBackdrops = useMemo(() => {
    if (effectiveLangFilter === 'all') return gallery.backdrops;
    if (effectiveLangFilter === 'with_language') {
      return gallery.backdrops.filter((img) => img.language !== null);
    }
    if (effectiveLangFilter === 'null') {
      return gallery.backdrops.filter((img) => img.language === null);
    }
    return gallery.backdrops.filter((img) => img.language?.toLowerCase() === effectiveLangFilter);
  }, [gallery.backdrops, effectiveLangFilter]);

  return (
    <DialogContent className="max-h-[88vh] max-w-3xl overflow-y-auto">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <ImageIcon className="size-4 text-indigo-400" />
          Galeri Gambar TMDB #{tmdbId}
        </DialogTitle>
        <DialogDescription>
          Mengisi kolom <span className="font-medium text-zinc-200">{targetLabel}</span>. Default
          backdrop menampilkan versi berbahasa dari TMDB; backdrop tanpa teks otomatis dipasangkan
          logo judul poster aslinya.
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
                          'group relative aspect-[2/3] cursor-pointer overflow-hidden rounded-xl border bg-card transition-all',
                          isSelected
                            ? 'border-indigo-500 ring-2 ring-indigo-500/45'
                            : 'border-line hover:border-indigo-400/60'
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
                          {img.language ? (
                            <span className="rounded bg-primary/35 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-indigo-100 uppercase">
                              {img.language}
                            </span>
                          ) : null}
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

            <TabsContent value="backdrops" className="space-y-3">
              {/* Language Filter Chips */}
              {gallery.backdrops.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-elevated/50 p-2">
                  <span className="mr-1 inline-flex items-center gap-1 px-1.5 font-mono text-[10px] tracking-wider text-muted-foreground uppercase">
                    <Globe className="size-3 text-indigo-400" />
                    Bahasa
                  </span>

                  {languageBackdropCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => setBackdropLangFilter('with_language')}
                      className={cn(
                        'cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors',
                        effectiveLangFilter === 'with_language'
                          ? 'bg-primary-strong text-white'
                          : 'bg-card text-zinc-300 hover:bg-white/10 hover:text-white'
                      )}
                    >
                      Dengan Bahasa ({languageBackdropCount})
                    </button>
                  ) : null}

                  {availableBackdropLanguages.map(({ code, count }) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setBackdropLangFilter(code)}
                      className={cn(
                        'cursor-pointer rounded-lg px-2 py-1 font-mono text-[11px] font-medium uppercase transition-colors',
                        effectiveLangFilter === code
                          ? 'bg-primary-strong text-white'
                          : 'bg-card text-zinc-300 hover:bg-white/10 hover:text-white'
                      )}
                    >
                      {code} ({count})
                    </button>
                  ))}

                  {textlessBackdropCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => setBackdropLangFilter('null')}
                      className={cn(
                        'cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors',
                        effectiveLangFilter === 'null'
                          ? 'bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-400/40'
                          : 'bg-card text-zinc-300 hover:bg-white/10 hover:text-white'
                      )}
                    >
                      Tanpa Teks ({textlessBackdropCount})
                    </button>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => setBackdropLangFilter('all')}
                    className={cn(
                      'cursor-pointer rounded-lg px-2 py-1 text-[11px] font-medium transition-colors',
                      effectiveLangFilter === 'all'
                        ? 'bg-white/15 text-white'
                        : 'bg-card text-zinc-400 hover:bg-white/10 hover:text-white'
                    )}
                  >
                    Semua ({gallery.backdrops.length})
                  </button>
                </div>
              ) : null}

              {filteredBackdrops.length === 0 ? (
                <p className="py-10 text-center text-xs text-zinc-400">
                  Tidak ada backdrop tersedia di TMDB untuk filter bahasa ini.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {filteredBackdrops.map((img) => {
                    const isSelected =
                      selectedUrl === img.fullUrl ||
                      (activePath !== null && activePath === img.filePath);
                    const isTextless = img.language === null;

                    return (
                      <button
                        key={img.filePath}
                        type="button"
                        onClick={() => {
                          onSelectImage(img.fullUrl);
                          onClose();
                        }}
                        className={cn(
                          'group relative aspect-video cursor-pointer overflow-hidden rounded-xl border bg-card text-left transition-all',
                          isSelected
                            ? 'border-indigo-500 ring-2 ring-indigo-500/45'
                            : 'border-line hover:border-indigo-400/60'
                        )}
                      >
                        <img
                          src={img.previewUrl}
                          alt={`Backdrop ${img.width}x${img.height}`}
                          loading="lazy"
                          className="size-full object-cover transition-transform duration-200 group-hover:scale-105"
                        />

                        {/* Official poster title logo preview on textless backdrops */}
                        {isTextless ? (
                          <div className="pointer-events-none absolute inset-0 flex flex-col justify-end bg-linear-to-t from-black/85 via-black/25 to-transparent p-3 pb-8">
                            {logoOverlayUrl ? (
                              <img
                                src={logoOverlayUrl}
                                alt={title || 'Judul Poster'}
                                onError={() => setLogoFailed(true)}
                                className="max-h-10 w-auto max-w-[68%] object-contain object-left drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]"
                              />
                            ) : title ? (
                              <span className="line-clamp-1 text-sm font-semibold tracking-tight text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.95)]">
                                {title}
                              </span>
                            ) : null}
                          </div>
                        ) : null}

                        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between bg-linear-to-t from-black/90 to-transparent px-2.5 py-1.5 text-[10px] text-zinc-200">
                          <span className="font-mono">
                            {img.width}×{img.height}
                          </span>
                          {img.language ? (
                            <span className="rounded bg-primary/35 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-indigo-100 uppercase">
                              {img.language}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-500/25 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-200">
                              <Sparkles className="size-2.5" />
                              Tanpa Teks + Judul Poster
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
