export function WatchDetailSkeleton() {
  return (
    <main className="relative flex-1 pb-12">
      <div className="mx-auto max-w-7xl px-4 pt-20 pb-12 sm:px-6 lg:px-8">
        {/* 1. Pill tombol kembali */}
        <div className="mb-4 h-8 w-24 animate-pulse rounded-full bg-white/8" />

        {/* 2. Kontainer video player */}
        <div className="mb-6 aspect-video w-full animate-pulse rounded-2xl bg-white/6 sm:mb-8" />

        {/* 3-5. Baris info utama + genre + sinopsis */}
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="hidden lg:col-span-3 lg:block">
            <div className="aspect-[2/3] w-full animate-pulse rounded-2xl bg-white/6" />
          </div>

          <div className="space-y-5 lg:col-span-9">
            {/* Baris info utama: poster mini + blok judul + 3 pill badge */}
            <div className="flex items-start gap-3.5 lg:block">
              <div className="aspect-[2/3] w-20 shrink-0 animate-pulse rounded-xl bg-white/6 lg:hidden" />
              <div className="min-w-0 flex-1 space-y-2.5">
                <div className="h-6 w-3/4 animate-pulse rounded-lg bg-white/8 sm:h-8" />
                <div className="flex flex-wrap gap-2">
                  <div className="h-5 w-16 animate-pulse rounded-full bg-white/6" />
                  <div className="h-5 w-16 animate-pulse rounded-full bg-white/6" />
                  <div className="h-5 w-16 animate-pulse rounded-full bg-white/6" />
                </div>
              </div>
            </div>

            {/* Baris genre pills */}
            <div className="flex flex-wrap gap-1.5">
              <div className="h-6 w-16 animate-pulse rounded-full bg-white/6" />
              <div className="h-6 w-16 animate-pulse rounded-full bg-white/6" />
              <div className="h-6 w-16 animate-pulse rounded-full bg-white/6" />
            </div>

            {/* Kartu sinopsis berisi 4 baris shimmer */}
            <div className="rounded-2xl border border-white/10 bg-[#12131a] p-4 sm:p-5">
              <div className="mb-3 h-3.5 w-28 animate-pulse rounded bg-white/8" />
              <div className="space-y-2.5">
                <div className="h-3.5 w-full animate-pulse rounded bg-white/6" />
                <div className="h-3.5 w-11/12 animate-pulse rounded bg-white/6" />
                <div className="h-3.5 w-10/12 animate-pulse rounded bg-white/6" />
                <div className="h-3.5 w-2/3 animate-pulse rounded bg-white/6" />
              </div>
            </div>
          </div>
        </div>

        {/* 6. Section skeleton Rekomendasi Serupa */}
        <section className="mt-12 space-y-4">
          <div className="h-6 w-44 animate-pulse rounded-lg bg-white/8" />
          <div className="flex gap-3.5 overflow-hidden">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="w-36 shrink-0 space-y-2 sm:w-40 md:w-44">
                <div className="aspect-[2/3] w-full animate-pulse rounded-xl bg-white/6" />
                <div className="h-4 w-4/5 animate-pulse rounded bg-white/8" />
              </div>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}

export const DetailSkeleton = WatchDetailSkeleton;

export function GridSkeleton() {
  return (
    <div className="mx-auto w-full max-w-7xl flex-1 px-4 pt-20 pb-12 sm:px-6 lg:px-8">
      <div className="mb-6 h-8 w-48 animate-pulse rounded-lg bg-white/8" />
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
        {Array.from({ length: 12 }).map((_, idx) => (
          <div key={idx} className="aspect-[2/3] animate-pulse rounded-xl bg-white/6" />
        ))}
      </div>
    </div>
  );
}
