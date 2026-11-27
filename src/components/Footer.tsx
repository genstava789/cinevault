import { Film } from 'lucide-react';
import { Link } from 'react-router';

export function Footer() {
  return (
    <footer className="mt-16 border-t border-white/8 bg-[#05060a] pb-20 md:pb-0">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-10 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="space-y-1.5">
          <Link to="/" className="inline-flex items-center gap-2 text-sm font-semibold text-white">
            <Film className="size-4 text-indigo-400" />
            CineVault
          </Link>
          <p className="max-w-md text-xs text-zinc-500">
            Platform katalog & streaming berbasis Vite 8, Cloudflare Workers, D1, dan TMDB API v3.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-5 text-xs text-zinc-400">
          <Link to="/" className="hover:text-white">
            Beranda
          </Link>
          <Link to="/browse?type=movie" className="hover:text-white">
            Film
          </Link>
          <Link to="/browse?type=tv" className="hover:text-white">
            Serial TV
          </Link>
          <Link to="/admin" className="hover:text-indigo-300">
            CMS Studio
          </Link>
        </div>
      </div>
    </footer>
  );
}
