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

  const desktopNavItems = [
    { to: '/', label: 'Beranda', icon: LayoutGrid },
    { to: '/browse?type=movie', label: 'Film', icon: Film },
    { to: '/browse?type=tv', label: 'Serial TV', icon: Tv },
  ];

  const mobileNavItems = [
    { to: '/', label: 'Beranda', icon: LayoutGrid },
    { to: '/browse?type=movie', label: 'Film', icon: Film },
    { to: '/browse?type=tv', label: 'Serial TV', icon: Tv },
    { to: '/browse', label: 'Cari', icon: Search },
  ];

  const isNavActive = (to: string) => {
    const current = location.pathname + location.search;
    if (to === '/') return location.pathname === '/';
    if (to === '/browse') {
      return location.pathname === '/browse' && !location.search.includes('type=');
    }
    return current === to;
  };

  return (
    <>
      {/* Top Header Minimalis */}
      <header className="fixed inset-x-0 top-0 z-40 border-b border-white/10 bg-neutral-950/80 backdrop-blur-xl">
        <nav className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link to="/" className="flex shrink-0 items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-xl bg-indigo-500/20 ring-1 ring-indigo-400/40">
              <Film className="size-4 text-indigo-300" />
            </div>
            <span className="text-base font-semibold tracking-tight text-white">
              Cine<span className="text-indigo-400">Vault</span>
            </span>
          </Link>

          {/* Desktop Navigation */}
          <div className="hidden items-center gap-1 md:flex">
            {desktopNavItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-sm font-medium transition-colors',
                    isNavActive(item.to)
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

          {/* Right Actions: Search + CMS */}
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
      </header>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Navigasi Mobile"
        className="fixed inset-x-0 bottom-0 z-50 border-t border-white/10 bg-neutral-950/88 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden"
      >
        <div className="mx-auto grid h-16 max-w-md grid-cols-4 items-center px-2">
          {mobileNavItems.map((item) => {
            const Icon = item.icon;
            const active = isNavActive(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                className={cn(
                  'relative flex flex-col items-center justify-center gap-1 rounded-xl py-1.5 text-[11px] font-medium transition-colors',
                  active ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                )}
              >
                {active ? (
                  <span className="absolute top-0 h-0.5 w-8 rounded-full bg-indigo-400" />
                ) : null}
                <Icon className={cn('size-4.5', active ? 'text-indigo-400' : 'text-zinc-400')} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
