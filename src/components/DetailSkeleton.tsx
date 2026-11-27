export function DetailSkeleton() {
  return (
    <div className="mx-auto max-w-7xl px-4 pt-20 pb-12 sm:px-6">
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

export function GridSkeleton() {
  return (
    <div className="mx-auto w-full max-w-7xl flex-1 px-4 pt-20 pb-12 sm:px-6">
      <div className="mb-6 h-8 w-48 animate-pulse rounded-lg bg-white/8" />
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
        {Array.from({ length: 12 }).map((_, idx) => (
          <div key={idx} className="aspect-[2/3] animate-pulse rounded-xl bg-white/6" />
        ))}
      </div>
    </div>
  );
}
