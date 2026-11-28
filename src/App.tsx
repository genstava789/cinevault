import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import { GridSkeleton, WatchDetailSkeleton } from '@/components/DetailSkeleton';
import { Footer } from '@/components/Footer';
import { Navbar } from '@/components/Navbar';
import { ScrollToTop } from '@/components/ScrollToTop';
import { HomePage } from '@/pages/HomePage';

const CatalogPage = lazy(() =>
  import('@/pages/CatalogPage').then((m) => ({ default: m.CatalogPage }))
);
const BrowsePage = lazy(() =>
  import('@/pages/BrowsePage').then((m) => ({ default: m.BrowsePage }))
);
const WatchPage = lazy(() => import('@/pages/WatchPage').then((m) => ({ default: m.WatchPage })));
const AdminPage = lazy(() => import('@/pages/AdminPage').then((m) => ({ default: m.AdminPage })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ScrollToTop />
        <div className="flex min-h-dvh flex-col bg-[#06070b] text-zinc-100">
          <Navbar />
          <div className="flex flex-1 flex-col">
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route
                path="/movies"
                element={
                  <Suspense fallback={<GridSkeleton />}>
                    <CatalogPage mediaType="movie" />
                  </Suspense>
                }
              />
              <Route
                path="/tv"
                element={
                  <Suspense fallback={<GridSkeleton />}>
                    <CatalogPage mediaType="tv" />
                  </Suspense>
                }
              />
              <Route
                path="/browse"
                element={
                  <Suspense fallback={<GridSkeleton />}>
                    <BrowsePage />
                  </Suspense>
                }
              />
              <Route
                path="/watch/:mediaType/:tmdbId"
                element={
                  <Suspense fallback={<WatchDetailSkeleton />}>
                    <WatchPage />
                  </Suspense>
                }
              />
              <Route
                path="/admin"
                element={
                  <Suspense fallback={<GridSkeleton />}>
                    <AdminPage />
                  </Suspense>
                }
              />
              <Route path="*" element={<HomePage />} />
            </Routes>
          </div>
          <Footer />
        </div>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;
