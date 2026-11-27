import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { MovieCard } from '@/components/MovieCard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { fetchPublicPosts, postRecordToCard } from '@/lib/api';
import { fetchCatalogByType, searchTmdb } from '@/lib/tmdb';
import type { MediaCardItem } from '@/types/media';

type BrowseTab = 'cms' | 'movie' | 'tv';

export function BrowsePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const submittedQuery = searchParams.get('q') || '';
  const rawType = searchParams.get('type');
  const tab: BrowseTab = rawType === 'movie' ? 'movie' : rawType === 'tv' ? 'tv' : 'cms';

  const [searchText, setSearchText] = useState(submittedQuery);
  const [prevUrlQuery, setPrevUrlQuery] = useState(submittedQuery);
  if (submittedQuery !== prevUrlQuery) {
    setPrevUrlQuery(submittedQuery);
    setSearchText(submittedQuery);
  }

  const cmsQuery = useQuery({
    queryKey: ['browse-cms', submittedQuery],
    queryFn: () => fetchPublicPosts({ page: 1, limit: 36, q: submittedQuery }),
    enabled: tab === 'cms' || Boolean(submittedQuery),
  });

  const tmdbQuery = useQuery({
    queryKey: ['browse-tmdb', tab, submittedQuery],
    queryFn: async () => {
      if (submittedQuery.trim()) {
        return searchTmdb(submittedQuery, tab === 'cms' ? 'multi' : tab);
      }
      return fetchCatalogByType(tab === 'tv' ? 'tv' : 'movie', 'popular', 1);
    },
    enabled: tab !== 'cms' || Boolean(submittedQuery),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const next = new URLSearchParams(searchParams);
    if (searchText.trim()) {
      next.set('q', searchText.trim());
    } else {
      next.delete('q');
    }
    setSearchParams(next);
  };

  const handleTabChange = (nextTab: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('type', nextTab);
    setSearchParams(next);
  };

  let items: MediaCardItem[] = [];
  if (submittedQuery.trim()) {
    const cmsCards = (cmsQuery.data?.items ?? []).map(postRecordToCard);
    const tmdbCards = tmdbQuery.data?.items ?? [];
    items = tab === 'cms' ? [...cmsCards, ...tmdbCards] : tmdbCards;
  } else if (tab === 'cms') {
    items = (cmsQuery.data?.items ?? []).map(postRecordToCard);
  } else {
    items = tmdbQuery.data?.items ?? [];
  }

  const isLoading = cmsQuery.isFetching || tmdbQuery.isFetching;

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-20 pb-12 sm:px-6">
      <div className="mb-8 flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Jelajahi Katalog
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Cari dari koleksi CMS maupun database lengkap TMDB.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="flex w-full gap-2 md:w-96">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-500" />
            <Input
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Cari judul film atau serial..."
              className="pl-9"
            />
          </div>
          <Button type="submit">Cari</Button>
        </form>
      </div>

      <div className="mb-6">
        <Tabs value={tab} onValueChange={handleTabChange}>
          <TabsList>
            <TabsTrigger value="cms">Koleksi CMS</TabsTrigger>
            <TabsTrigger value="movie">Film (TMDB)</TabsTrigger>
            <TabsTrigger value="tv">Serial TV (TMDB)</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {Array.from({ length: 12 }).map((_, idx) => (
            <div key={idx} className="aspect-[2/3] animate-pulse rounded-2xl bg-white/6" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl p-12 text-center glass-panel">
          <p className="text-base font-medium text-white">Tidak ada hasil ditemukan</p>
          <p className="mt-1 text-sm text-zinc-400">
            Coba kata kunci lain atau ubah filter kategori di atas.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {items.map((item) => (
            <MovieCard key={item.id} item={item} />
          ))}
        </div>
      )}
    </main>
  );
}
