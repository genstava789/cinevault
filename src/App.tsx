import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import {
  GenreSkeleton,
  GridSkeleton,
  RequestSkeleton,
  WatchDetailSkeleton,
} from '@/components/DetailSkeleton';
import { Footer } from '@/components/Footer';
import { Navbar } from '@/components/Navbar';
import { ScrollToTop } from '@/components/ScrollToTop';
import { ToastViewport } from '@/components/ToastViewport';
import { HomePage } from '@/pages/HomePage';

const CatalogPage = lazy(() =>
  import('@/pages/CatalogPage').then((m) => ({ default: m.CatalogPage }))
);
const GenrePage = lazy(() => import('@/pages/GenrePage').then((m) => ({ default: m.GenrePage })));
const WatchPage = lazy(() => import('@/pages/WatchPage').then((m) => ({ default: m.WatchPage })));
const BookmarkPage = lazy(() =>
  import('@/pages/BookmarkPage').then((m) => ({ default: m.BookmarkPage }))
);
const HistoryPage = lazy(() =>
  import('@/pages/HistoryPage').then((m) => ({ default: m.HistoryPage }))
);
const RequestPage = lazy(() =>
  import('@/pages/RequestPage').then((m) => ({ default: m.RequestPage }))
);
const AdminPage = lazy(() => import('@/pages/AdminPage').then((m) => ({ default: m.AdminPage })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 60_000,
      gcTime: 10 * 60_000,
      refetchOnWindowFocus: false,
    },
  },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ScrollToTop />
        <div className="flex min-h-dvh flex-col app-canvas text-foreground md:pl-[72px]">
          <Navbar />
          <div className="flex flex-1 flex-col">
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route
                path="/movies"
                element={
                  <Suspense fallback={<GridSkeleton variant="catalog" />}>
                    <CatalogPage mediaType="movie" />
                  </Suspense>
                }
              />
              <Route
                path="/tv"
                element={
                  <Suspense fallback={<GridSkeleton variant="catalog" />}>
                    <CatalogPage mediaType="tv" />
                  </Suspense>
                }
              />
              <Route
                path="/genre"
                element={
                  <Suspense fallback={<GenreSkeleton />}>
                    <GenrePage />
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
                path="/bookmark"
                element={
                  <Suspense fallback={<GridSkeleton variant="library" />}>
                    <BookmarkPage />
                  </Suspense>
                }
              />
              <Route
                path="/history"
                element={
                  <Suspense fallback={<GridSkeleton variant="library" />}>
                    <HistoryPage />
                  </Suspense>
                }
              />
              <Route
                path="/request"
                element={
                  <Suspense fallback={<RequestSkeleton />}>
                    <RequestPage />
                  </Suspense>
                }
              />
              <Route
                path="/admin"
                element={
                  <Suspense fallback={<GridSkeleton variant="library" />}>
                    <AdminPage />
                  </Suspense>
                }
              />
              <Route path="*" element={<HomePage />} />
            </Routes>
          </div>
          <Footer />
          <ToastViewport />
        </div>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;
