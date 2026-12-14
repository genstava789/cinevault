import { cn } from '@/lib/utils';

export function MovieCardSkeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'flex flex-col overflow-hidden rounded-xl border border-line bg-card',
        className
      )}
    >
      <div className="aspect-[2/3] w-full skeleton-block" />
      <div className="flex flex-1 flex-col justify-between gap-1.5 p-2.5 sm:p-3">
        <div className="min-h-[2.25rem] space-y-1.5">
          <div className="h-3.5 w-4/5 skeleton-block rounded" />
          <div className="h-3.5 w-1/2 skeleton-block rounded" />
        </div>
        <div className="h-5 w-14 skeleton-block rounded-md" />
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
            <div className="inline-flex items-center gap-1 rounded-xl border border-line bg-card p-1">
              <div className="h-6 w-14 skeleton-block rounded-lg" />
              <div className="h-6 w-11 skeleton-block rounded-lg" />
              <div className="h-6 w-14 skeleton-block rounded-lg" />
            </div>
          ) : null}
          {showViewAll ? <div className="h-4 w-20 skeleton-block rounded" /> : null}
        </div>
      </div>

      <div className="flex gap-3 overflow-hidden pb-1 md:gap-4">
        {Array.from({ length: 7 }).map((_, idx) => (
          <div key={idx} className="w-36 shrink-0 sm:w-42 md:w-48 lg:w-52 xl:w-56 2xl:w-60">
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
        <div className="relative aspect-[16/10] min-h-[224px] w-full sm:aspect-[16/9] sm:min-h-[300px] md:aspect-auto md:h-[min(78vh,740px)] md:min-h-[540px]">
          <div className="absolute inset-0 animate-pulse bg-linear-to-br from-elevated via-card to-background" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[58%] bg-linear-to-t from-background via-background/35 via-32% to-transparent md:h-[52%] md:via-background/28 md:via-34%" />
          <div className="pointer-events-none absolute inset-y-0 left-0 w-[62%] bg-linear-to-r from-background/58 via-background/18 via-52% to-transparent md:w-[50%] md:from-background/62 md:via-background/20 md:via-48%" />

          <div className="relative z-10 flex h-full flex-col items-start justify-end px-3.5 pb-12 sm:px-6 sm:pb-15 md:px-14 md:pb-22 lg:px-16">
            <div className="flex w-full max-w-md flex-col items-start space-y-2 sm:max-w-xl sm:space-y-3 md:max-w-2xl md:space-y-4">
              <div className="h-8 w-44 skeleton-block rounded-lg sm:h-12 sm:w-64 md:h-16 md:w-96" />

              <div className="flex flex-wrap items-center gap-2">
                <div className="h-5 w-11 skeleton-block rounded-md" />
                <div className="h-4 w-10 skeleton-block rounded" />
                <div className="h-4 w-14 skeleton-block rounded" />
                <div className="h-5 w-14 skeleton-block rounded-md" />
              </div>

              <div className="hidden w-full max-w-xl space-y-2 md:block">
                <div className="h-4 w-11/12 skeleton-block rounded" />
                <div className="h-4 w-3/4 skeleton-block rounded" />
              </div>

              <div className="pt-0.5 md:pt-2">
                <div className="h-8 w-24 skeleton-block rounded-lg sm:h-10 sm:w-28 md:h-12 md:w-36 md:rounded-xl" />
              </div>
            </div>
          </div>

          <div className="pointer-events-none absolute inset-x-0 bottom-2.5 z-10 flex items-center justify-between px-3.5 sm:bottom-4 sm:px-6 md:bottom-6 md:px-14 lg:px-16">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <div className="size-8 skeleton-block rounded-lg sm:size-9 md:size-10" />
              <div className="size-8 skeleton-block rounded-lg sm:size-9 md:size-10" />
            </div>
            <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-black/35 px-3 py-2 md:absolute md:left-1/2 md:-translate-x-1/2">
              <div className="h-1.5 w-6 skeleton-block rounded-full sm:w-7" />
              <div className="size-1.5 rounded-full bg-white/20" />
              <div className="size-1.5 rounded-full bg-white/20" />
              <div className="size-1.5 rounded-full bg-white/20" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export function HomeSkeleton() {
  return (
    <main className="flex-1 pb-8 md:pb-12" aria-busy="true" aria-label="Memuat beranda">
      <HeroBannerSkeleton />
      <div className="mt-6 space-y-8 px-4 sm:px-6 md:mt-5 md:space-y-10 md:px-14 lg:px-16">
        <CarouselRowSkeleton showFilterPills />
        <CarouselRowSkeleton showViewAll />
        <CarouselRowSkeleton showViewAll />
        <CarouselRowSkeleton showViewAll />
      </div>
    </main>
  );
}

export function WatchDetailSkeleton() {
  return (
    <main className="relative flex-1 pb-10" aria-busy="true" aria-label="Memuat halaman video">
      <div className="mx-auto max-w-[1600px] px-4 pt-18 pb-10 sm:px-6 md:px-10 md:pt-24 lg:px-14">
        {/* 1. Top action bar: Back + Bookmark left, Server pill right */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <div className="h-8 w-24 skeleton-block rounded-lg" />
            <div className="h-8 w-28 skeleton-block rounded-lg" />
          </div>
          <div className="h-8 w-24 skeleton-block rounded-lg" />
        </div>

        {/* 2. 16:9 Video Player container */}
        <div className="mb-5 aspect-video w-full skeleton-block rounded-xl border border-line sm:mb-6" />

        {/* 3. Poster + Metadata + Synopsis + Cast */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8">
          <div className="hidden lg:col-span-3 lg:block">
            <div className="aspect-[2/3] w-full skeleton-block rounded-2xl border border-line" />
          </div>

          <div className="space-y-5 lg:col-span-9">
            <div className="flex items-start gap-3.5 lg:block">
              <div className="aspect-[2/3] w-20 shrink-0 skeleton-block rounded-xl border border-line lg:hidden" />
              <div className="min-w-0 flex-1 space-y-3">
                <div className="h-7 w-3/4 skeleton-block rounded-lg sm:h-10 lg:h-12" />
                <div className="flex flex-wrap gap-2">
                  <div className="h-5 w-16 skeleton-block rounded-md" />
                  <div className="h-5 w-14 skeleton-block rounded-md" />
                  <div className="h-5 w-18 skeleton-block rounded-md" />
                  <div className="h-5 w-14 skeleton-block rounded-md" />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <div className="h-6 w-16 skeleton-block rounded-md border border-line" />
              <div className="h-6 w-20 skeleton-block rounded-md border border-line" />
              <div className="h-6 w-18 skeleton-block rounded-md border border-line" />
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
        <div className="mt-10">
          <CarouselRowSkeleton />
        </div>
      </div>
    </main>
  );
}

export const DetailSkeleton = WatchDetailSkeleton;

export function GridSkeleton({ variant = 'catalog' }: { variant?: 'catalog' | 'library' }) {
  if (variant === 'library') {
    return (
      <main
        className="mx-auto w-full max-w-[1600px] flex-1 px-4 pt-18 pb-10 sm:px-6 md:px-10 md:pt-24 lg:px-14"
        aria-busy="true"
        aria-label="Memuat daftar"
      >
        <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-40 skeleton-block rounded-lg sm:h-10 sm:w-48" />
              <div className="h-5 w-20 skeleton-block rounded-md" />
            </div>
            <div className="h-3.5 w-64 max-w-full skeleton-block rounded" />
          </div>

          <div className="inline-flex w-fit items-center gap-1 rounded-xl border border-line bg-card p-1">
            <div className="h-7 w-16 skeleton-block rounded-lg" />
            <div className="h-7 w-14 skeleton-block rounded-lg" />
            <div className="h-7 w-18 skeleton-block rounded-lg" />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {Array.from({ length: 12 }).map((_, idx) => (
            <MovieCardSkeleton key={idx} />
          ))}
        </div>
      </main>
    );
  }

  return (
    <main
      className="mx-auto w-full max-w-[1600px] flex-1 px-4 pt-18 pb-10 sm:px-6 md:px-10 md:pt-24 lg:px-14"
      aria-busy="true"
      aria-label="Memuat katalog"
    >
      <div className="mb-4 space-y-2 md:mb-6">
        <div className="h-3 w-18 skeleton-block rounded" />
        <div className="h-8 w-36 skeleton-block rounded-lg md:h-12 md:w-48" />
      </div>

      {/* Responsive 2-card filter stack (mobile) + sticky sidebar (desktop) matching /movies & /tv */}
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:gap-7">
        <div className="w-full space-y-3 lg:w-[272px] lg:shrink-0">
          {/* Urutkan collapsed bar skeleton */}
          <div className="flex min-h-12 items-center justify-between rounded-xl border border-line bg-card px-4 py-3">
            <div className="h-4 w-16 skeleton-block rounded" />
            <div className="h-3.5 w-20 skeleton-block rounded" />
          </div>

          {/* Filter card skeleton (collapsed on mobile, expanded on desktop lg+) */}
          <div className="overflow-hidden rounded-xl border border-line bg-card">
            <div className="flex min-h-12 items-center justify-between px-4 py-3">
              <div className="h-4 w-12 skeleton-block rounded" />
              <div className="size-4 skeleton-block rounded" />
            </div>

            <div className="hidden divide-y divide-line border-t border-line lg:block">
              <div className="space-y-2.5 px-4 py-3.5">
                <div className="h-3 w-16 skeleton-block rounded" />
                {Array.from({ length: 5 }).map((_, idx) => (
                  <div key={idx} className="flex items-center gap-2.5 py-1">
                    <div className="size-4 shrink-0 skeleton-block rounded-full" />
                    <div className="h-3.5 w-28 skeleton-block rounded" />
                  </div>
                ))}
              </div>

              <div className="space-y-2.5 px-4 py-3.5">
                <div className="h-3 w-24 skeleton-block rounded" />
                <div className="flex flex-wrap gap-1.5">
                  {Array.from({ length: 6 }).map((_, idx) => (
                    <div key={idx} className="h-8 w-16 skeleton-block rounded-full" />
                  ))}
                </div>
              </div>

              <div className="space-y-2.5 px-4 py-3.5">
                <div className="h-3 w-14 skeleton-block rounded" />
                <div className="flex flex-wrap gap-1.5">
                  {Array.from({ length: 10 }).map((_, idx) => (
                    <div key={idx} className="h-8 w-18 skeleton-block rounded-full" />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 md:gap-x-5 md:gap-y-6 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
            {Array.from({ length: 12 }).map((_, idx) => (
              <MovieCardSkeleton key={idx} />
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}

export function GenreSkeleton() {
  return (
    <main
      className="mx-auto w-full max-w-[1600px] flex-1 px-4 pt-18 pb-10 sm:px-6 md:px-10 md:pt-24 lg:px-14"
      aria-busy="true"
      aria-label="Memuat genre"
    >
      <div className="mb-5 flex flex-col gap-3.5 sm:flex-row sm:items-end sm:justify-between md:mb-6">
        <div className="space-y-2">
          <div className="h-3 w-24 skeleton-block rounded" />
          <div className="h-8 w-44 skeleton-block rounded-lg md:h-12 md:w-56" />
        </div>
        <div className="grid w-full grid-cols-2 items-center gap-1.5 rounded-xl border border-line bg-card p-1 sm:inline-flex sm:w-auto">
          <div className="h-11 w-full skeleton-block rounded-lg sm:h-9.5 sm:w-24" />
          <div className="h-11 w-full skeleton-block rounded-lg sm:h-9.5 sm:w-28" />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4 lg:grid-cols-4 xl:grid-cols-5">
        {Array.from({ length: 16 }).map((_, idx) => (
          <div
            key={idx}
            className="flex items-center justify-between rounded-xl border border-line bg-card px-4 py-4.5 sm:px-5 sm:py-5"
          >
            <div className="h-5 w-24 skeleton-block rounded" />
            <div className="size-4 skeleton-block rounded" />
          </div>
        ))}
      </div>
    </main>
  );
}

export function RequestSkeleton() {
  return (
    <main
      className="mx-auto w-full max-w-5xl flex-1 px-4 pt-18 pb-12 sm:px-6 md:px-10 md:pt-24 lg:px-14"
      aria-busy="true"
      aria-label="Memuat halaman request"
    >
      <div className="mb-5 flex flex-col justify-between gap-4 sm:flex-row sm:items-end md:mb-6">
        <div className="space-y-2">
          <div className="h-3 w-28 skeleton-block rounded" />
          <div className="h-8 w-64 max-w-full skeleton-block rounded-lg sm:h-12 sm:w-88" />
        </div>
        <div className="h-10 w-full skeleton-block rounded-lg sm:w-36" />
      </div>

      <div className="mb-4 flex flex-col justify-between gap-2.5 sm:flex-row sm:items-center">
        <div className="h-9 w-full skeleton-block rounded-lg sm:w-64" />
        <div className="inline-flex w-fit items-center gap-1 rounded-xl border border-line bg-card p-1">
          <div className="h-7 w-22 skeleton-block rounded-lg" />
          <div className="h-7 w-18 skeleton-block rounded-lg" />
        </div>
      </div>

      <div className="space-y-3">
        {Array.from({ length: 5 }).map((_, idx) => (
          <div
            key={idx}
            className="flex items-center gap-4 rounded-xl border border-line bg-card p-3.5 sm:p-4"
          >
            <div className="aspect-[2/3] w-14 shrink-0 skeleton-block rounded-lg sm:w-16" />
            <div className="flex-1 space-y-2">
              <div className="h-4 w-48 max-w-full skeleton-block rounded" />
              <div className="h-3 w-28 skeleton-block rounded" />
            </div>
            <div className="h-9 w-24 skeleton-block rounded-xl" />
          </div>
        ))}
      </div>
    </main>
  );
}
