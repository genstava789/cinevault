import { Film, LayoutGrid, Search, ShieldCheck, Tv, X } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export function Navbar() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;
    setSearchOpen(false);
    navigate(`/browse?q=${encodeURIComponent(trimmed)}`);
  };

  const navItems = [
    { to: '/', label: 'Beranda', icon: LayoutGrid },
    { to: '/browse?type=movie', label: 'Film', icon: Film },
    { to: '/browse?type=tv', label: 'Serial TV', icon: Tv },
  ];

  const isActive = (to: string) => {
    if (to === '/') return location.pathname === '/';
    return location.pathname + location.search === to;
  };

  return (
    <header className="fixed inset-x-0 top-3 z-40 mx-auto max-w-7xl px-3 sm:px-6">
      <nav className="flex h-14 items-center justify-between gap-3 rounded-2xl px-4 glass-panel sm:px-5">
        <Link to="/" className="flex shrink-0 items-center gap-2.5">
          <div className="flex size-8 items-center justify-center rounded-xl bg-indigo-500/20 ring-1 ring-indigo-400/40">
            <Film className="size-4 text-indigo-300" />
          </div>
          <span className="text-base font-semibold tracking-tight text-white">
            Cine<span className="text-indigo-400">Vault</span>
          </span>
        </Link>

        {/* Desktop Nav */}
        <div className="hidden items-center gap-1 md:flex">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.to}
                to={item.to}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-sm font-medium transition-colors',
                  isActive(item.to)
                    ? 'bg-white/14 text-white'
                    : 'text-zinc-400 hover:bg-white/8 hover:text-zinc-100'
                )}
              >
                <Icon className="size-3.5" />
                {item.label}
              </Link>
            );
          })}
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-2">
          {searchOpen ? (
            <form onSubmit={handleSearchSubmit} className="flex items-center gap-1.5">
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cari judul..."
                className="h-8 w-36 rounded-lg text-xs sm:w-56 sm:text-sm"
                autoFocus
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8"
                onClick={() => setSearchOpen(false)}
                aria-label="Tutup pencarian"
              >
                <X className="size-4" />
              </Button>
            </form>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-9 rounded-xl text-zinc-300"
              onClick={() => setSearchOpen(true)}
              aria-label="Cari film atau serial"
            >
              <Search className="size-4" />
            </Button>
          )}

          <Button asChild variant="glass" size="sm" className="rounded-xl">
            <Link to="/admin">
              <ShieldCheck className="size-3.5 text-indigo-300" />
              <span className="hidden sm:inline">CMS Admin</span>
              <span className="sm:hidden">CMS</span>
            </Link>
          </Button>
        </div>
      </nav>

      {/* Mobile bottom-pill sub-navigation */}
      <div className="mt-2 flex items-center justify-center gap-1 md:hidden">
        <div className="flex items-center gap-1 rounded-full p-1 glass-pill">
          {navItems.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className={cn(
                'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                isActive(item.to) ? 'bg-white/16 text-white' : 'text-zinc-400 hover:text-white'
              )}
            >
              {item.label}
            </Link>
          ))}
        </div>
      </div>
    </header>
  );
}
