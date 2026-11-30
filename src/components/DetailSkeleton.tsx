import { cn } from '@/lib/utils';

export function MovieCardSkeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'flex flex-col overflow-hidden rounded-xl border border-line bg-card md:overflow-visible md:rounded-none md:border-0 md:bg-transparent',
        className
      )}
    >
      <div className="aspect-[2/3] w-full skeleton-block md:rounded-lg md:ring-1 md:ring-white/8 md:ring-inset" />
      <div className="flex flex-1 flex-col justify-between gap-1.5 p-2.5 md:px-0.5 md:pt-3 md:pb-0">
        <div className="min-h-[2.25rem] space-y-1.5">
          <div className="h-3.5 w-4/5 skeleton-block rounded" />
          <div className="h-3.5 w-1/2 skeleton-block rounded" />
        </div>
        <div className="h-4 w-13 skeleton-block rounded-[4px]" />
      </div>
    </div>
  );
}

export function CarouselRowSkeleton({
  showFilterPills = false,
  showViewAll = false,
}: {
  showFilterPills?: boolean;
  showViewAll?: boolean;
}) {
  return (
    <section aria-hidden="true">
      <div className="mb-4 flex items-center justify-between gap-3 md:mb-5">
        <div className="h-6 w-40 skeleton-block rounded-lg md:h-7 md:w-48" />
        <div className="flex items-center gap-2">
          {showFilterPills ? (
            <div className="h-7 w-40 rounded-full border border-line bg-card p-1">
              <div className="h-full w-14 skeleton-block rounded-full" />
            </div>
          ) : null}
          {showViewAll ? <div className="h-7 w-28 skeleton-block rounded-full" /> : null}
        </div>
      </div>

      <div className="flex gap-3 overflow-hidden pb-1 md:gap-4">
        {Array.from({ length: 7 }).map((_, idx) => (
          <div
            key={idx}
            className="w-36 shrink-0 sm:w-42 md:w-48 lg:w-52 xl:w-56 2xl:w-60"
          >
            <MovieCardSkeleton />
          </div>
        ))}
      </div>
    </section>
  );
}

export function HeroBannerSkeleton() {
  return (
    <section aria-hidden="true" className="w-full px-4 pt-16 sm:px-6 md:px-0 md:pt-0">
      <div className="relative overflow-hidden rounded-2xl border border-line bg-card md:rounded-none md:border-0">
        <div className="relative aspect-[16/10] min-h-[250px] w-full sm:aspect-[16/9] md:aspect-auto md:h-[min(78vh,740px)] md:min-h-[540px]">
          <div className="absolute inset-0 animate-pulse bg-linear-to-br from-elevated via-card to-background" />
          <div className="pointer-events-none absolute inset-0 bg-linear-to-t from-background via-background/55 via-40% to-transparent md:via-background/40 md:via-35%" />
          <div className="pointer-events-none absolute inset-0 bg-linear-to-r from-background/85 via-background/35 via-50% to-transparent md:from-background/90 md:via-background/40 md:via-45%" />

          <div className="relative z-10 flex h-full flex-col items-start justify-end px-4 pb-11 sm:px-6 sm:pb-12 md:px-14 md:pb-20 lg:px-16">
            <div className="flex w-full max-w-xl flex-col items-start space-y-2.5 sm:space-y-3 md:max-w-2xl md:space-y-4">
              <div className="h-9 w-48 skeleton-block rounded-lg sm:h-12 sm:w-64 md:h-16 md:w-96" />

              <div className="flex flex-wrap items-center gap-2">
                <div className="h-5 w-11 skeleton-block rounded-[4px]" />
                <div className="h-4 w-10 skeleton-block rounded" />
                <div className="h-4 w-14 skeleton-block rounded" />
                <div className="h-5 w-14 skeleton-block rounded-[4px]" />
              </div>

              <div className="hidden w-full max-w-xl space-y-2 md:block">
                <div className="h-4 w-11/12 skeleton-block rounded" />
                <div className="h-4 w-3/4 skeleton-block rounded" />
              </div>

              <div className="pt-0.5 md:pt-2">
                <div className="h-8 w-24 skeleton-block rounded-full sm:h-10 sm:w-28 md:h-12 md:w-36 md:rounded-md" />
              </div>
            </div>
          </div>

          <div className="pointer-events-none absolute inset-x-0 bottom-2.5 z-10 flex items-center justify-between px-4 sm:bottom-4 sm:px-6 md:bottom-6 md:justify-center md:px-14 lg:px-16">
            <div className="flex items-center gap-1.5">
              <div className="h-1.5 w-7 skeleton-block rounded-full" />
              <div className="size-1.5 rounded-full bg-white/15" />
              <div className="size-1.5 rounded-full bg-white/15" />
              <div className="size-1.5 rounded-full bg-white/15" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export function HomeSkeleton() {
  return (
    <main className="flex-1 pb-10 md:pb-16" aria-busy="true" aria-label="Memuat beranda">
      <HeroBannerSkeleton />
      <div className="mt-8 space-y-10 px-4 sm:px-6 md:mt-2 md:space-y-12 md:px-14 lg:px-16">
        <CarouselRowSkeleton showFilterPills />
        <CarouselRowSkeleton showViewAll />
        <CarouselRowSkeleton />
      </div>
    </main>
  );
}

export function WatchDetailSkeleton() {
  return (
    <main className="relative flex-1 pb-12" aria-busy="true" aria-label="Memuat halaman video">
      <div className="mx-auto max-w-[1600px] px-4 pt-20 pb-12 sm:px-6 md:px-10 md:pt-28 lg:px-14">
        {/* 1. Top action bar: Back + Bookmark left, Server pill right */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <div className="h-8 w-24 skeleton-block rounded-full" />
            <div className="h-8 w-28 skeleton-block rounded-full" />
          </div>
          <div className="h-8 w-24 skeleton-block rounded-full" />
        </div>

        {/* 2. 16:9 Video Player container */}
        <div className="mb-6 aspect-video w-full skeleton-block rounded-xl border border-line sm:mb-8" />

        {/* 3. Poster + Metadata + Synopsis + Cast */}
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="hidden lg:col-span-3 lg:block">
            <div className="aspect-[2/3] w-full skeleton-block rounded-2xl border border-line" />
          </div>

          <div className="space-y-5 lg:col-span-9">
            <div className="flex items-start gap-3.5 lg:block">
              <div className="aspect-[2/3] w-20 shrink-0 skeleton-block rounded-xl border border-line lg:hidden" />
              <div className="min-w-0 flex-1 space-y-3">
                <div className="h-7 w-3/4 skeleton-block rounded-lg sm:h-10 lg:h-12" />
                <div className="flex flex-wrap gap-2">
                  <div className="h-5 w-16 skeleton-block rounded-[4px]" />
                  <div className="h-5 w-14 skeleton-block rounded-[4px]" />
                  <div className="h-5 w-18 skeleton-block rounded-[4px]" />
                  <div className="h-5 w-14 skeleton-block rounded-[4px]" />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <div className="h-7 w-16 skeleton-block rounded-full border border-line" />
              <div className="h-7 w-20 skeleton-block rounded-full border border-line" />
              <div className="h-7 w-18 skeleton-block rounded-full border border-line" />
            </div>

            <div className="rounded-2xl border border-line bg-card p-5 sm:p-6">
              <div className="space-y-2.5">
                <div className="h-3.5 w-full skeleton-block rounded" />
                <div className="h-3.5 w-11/12 skeleton-block rounded" />
                <div className="h-3.5 w-10/12 skeleton-block rounded" />
                <div className="h-3.5 w-2/3 skeleton-block rounded" />
              </div>
            </div>

            <div className="space-y-3">
              <div className="h-4 w-32 skeleton-block rounded" />
              <div className="flex gap-3 overflow-hidden pb-2">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="w-26 shrink-0 overflow-hidden rounded-xl border border-line bg-card sm:w-28"
                  >
                    <div className="aspect-[3/4] w-full skeleton-block" />
                    <div className="space-y-1.5 p-2">
                      <div className="h-3 w-4/5 skeleton-block rounded" />
                      <div className="h-2.5 w-3/5 skeleton-block rounded" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* 4. Recommendations Carousel */}
        <div className="mt-12">
          <CarouselRowSkeleton />
        </div>
      </div>
    </main>
  );
}

export const DetailSkeleton = WatchDetailSkeleton;

export function GridSkeleton() {
  return (
    <main
      className="mx-auto w-full max-w-[1600px] flex-1 px-4 pt-20 pb-12 sm:px-6 md:px-10 md:pt-28 lg:px-14"
      aria-busy="true"
      aria-label="Memuat katalog"
    >
      <div className="mb-6 space-y-2.5 md:mb-8">
        <div className="h-3 w-16 skeleton-block rounded" />
        <div className="h-9 w-40 skeleton-block rounded-lg md:h-12 md:w-52" />
      </div>

      <div className="mb-5 flex flex-wrap items-center gap-2 pb-1">
        <div className="h-9 w-36 skeleton-block rounded-full border border-line" />
        <div className="h-9 w-34 skeleton-block rounded-full border border-line" />
        <div className="h-9 w-36 skeleton-block rounded-full border border-line" />
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 md:gap-x-5 md:gap-y-8 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7">
        {Array.from({ length: 14 }).map((_, idx) => (
          <MovieCardSkeleton key={idx} />
        ))}
      </div>
    </main>
  );
}

export function GenreSkeleton() {
  return (
    <main
      className="mx-auto w-full max-w-[1600px] flex-1 px-4 pt-20 pb-12 sm:px-6 md:px-10 md:pt-28 lg:px-14"
      aria-busy="true"
      aria-label="Memuat genre"
    >
      <div className="mb-8 flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-2.5">
          <div className="h-3 w-16 skeleton-block rounded" />
          <div className="h-9 w-32 skeleton-block rounded-lg md:h-12 md:w-44" />
        </div>
        <div className="h-9 w-40 skeleton-block rounded-full border border-line" />
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4 lg:grid-cols-4 xl:grid-cols-5">
        {Array.from({ length: 15 }).map((_, idx) => (
          <div
            key={idx}
            className="h-16 rounded-xl border border-line bg-card px-5 py-5"
          >
            <div className="h-4 w-24 skeleton-block rounded" />
          </div>
        ))}
      </div>
    </main>
  );
}

export function RequestSkeleton() {
  return (
    <main
      className="mx-auto w-full max-w-5xl flex-1 px-4 pt-20 pb-16 sm:px-6 md:px-10 md:pt-28 lg:px-14"
      aria-busy="true"
      aria-label="Memuat halaman request"
    >
      <div className="mb-8 space-y-3 md:mb-10">
        <div className="h-3 w-28 skeleton-block rounded" />
        <div className="h-10 w-72 max-w-full skeleton-block rounded-lg sm:h-12 sm:w-96" />
        <div className="h-4 w-full max-w-xl skeleton-block rounded" />
      </div>

      <div className="space-y-4 rounded-2xl p-5 glass-panel sm:p-7">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="h-10 w-full skeleton-block rounded-lg md:col-span-8" />
          <div className="h-10 w-full skeleton-block rounded-lg md:col-span-4" />
        </div>
        <div className="h-20 w-full skeleton-block rounded-lg" />
        <div className="flex justify-end">
          <div className="h-10 w-36 skeleton-block rounded-full" />
        </div>
      </div>

      <div className="mt-10 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="h-7 w-56 skeleton-block rounded-lg" />
          <div className="h-9 w-44 skeleton-block rounded-full" />
        </div>
        {Array.from({ length: 4 }).map((_, idx) => (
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
    </main>
  );
}
