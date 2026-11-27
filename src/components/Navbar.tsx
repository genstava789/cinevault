import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronRight,
  Database,
  Film,
  LayoutGrid,
  Lock,
  LogOut,
  Menu,
  Search,
  ShieldCheck,
  Tv,
  UserCheck,
  UserCircle2,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { SearchModal } from '@/components/SearchModal';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { checkAdminSession, fetchCapabilities, loginAdmin, logoutAdmin } from '@/lib/api';
import { isTmdbConfigured } from '@/lib/tmdb';
import { cn } from '@/lib/utils';

export function Navbar() {
  const location = useLocation();
  const queryClient = useQueryClient();

  const [searchOpen, setSearchOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Inline admin login inside Sidebar Drawer
  const [loginExpanded, setLoginExpanded] = useState(false);
  const [adminPassword, setAdminPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const authQuery = useQuery({
    queryKey: ['admin-auth'],
    queryFn: checkAdminSession,
    staleTime: 60_000,
    retry: false,
  });

  const capabilitiesQuery = useQuery({
    queryKey: ['capabilities'],
    queryFn: fetchCapabilities,
    staleTime: 5 * 60_000,
  });

  const isAuthenticated = authQuery.data === true;
  const dbReady = Boolean(capabilitiesQuery.data?.dbConfigured);
  const tmdbReady = isTmdbConfigured();

  const handleDrawerLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoggingIn(true);
    try {
      const res = await loginAdmin(adminPassword);
      if (!res.ok) {
        setLoginError(res.error || 'Password admin salah.');
        return;
      }
      setAdminPassword('');
      setLoginExpanded(false);
      await queryClient.invalidateQueries({ queryKey: ['admin-auth'] });
    } catch {
      setLoginError('Gagal menghubungi server Workers.');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleDrawerLogout = async () => {
    await logoutAdmin();
    await queryClient.invalidateQueries({ queryKey: ['admin-auth'] });
  };

  const desktopNavItems = [
    { to: '/', label: 'Beranda', icon: LayoutGrid },
    { to: '/movies', label: 'Film', icon: Film },
    { to: '/tv', label: 'Serial TV', icon: Tv },
  ];

  const isNavActive = (to: string) => {
    if (to === '/') return location.pathname === '/';
    return location.pathname === to;
  };

  return (
    <>
      {/* Seamless Top Header: Wordmark left, frameless Search + Hamburger/CMS right */}
      <header className="fixed inset-x-0 top-0 z-40 border-b border-white/[0.06] bg-[#0b0c10]/85 backdrop-blur-md">
        <nav className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link
            to="/"
            className="flex shrink-0 items-center font-sans text-xl tracking-tight select-none sm:text-2xl"
          >
            <span className="font-extrabold tracking-tight text-white">Levi</span>
            <span className="bg-linear-to-r from-indigo-400 via-violet-400 to-indigo-300 bg-clip-text font-semibold text-transparent">
              Stream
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

          {/* Right Actions: Frameless Search trigger + Mobile Hamburger / Desktop CMS */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              className="cursor-pointer border-0 bg-transparent p-2 text-neutral-300 transition-all hover:text-white active:scale-95"
              onClick={() => setSearchOpen(true)}
              aria-label="Cari film atau serial"
            >
              <Search className="h-5 w-5" strokeWidth={1.75} />
            </button>

            {/* Desktop CMS Quick Link */}
            <Button asChild variant="glass" size="sm" className="hidden rounded-xl md:inline-flex">
              <Link to="/admin">
                <ShieldCheck className="size-3.5 text-indigo-300" />
                <span>{isAuthenticated ? 'CMS Studio' : 'CMS Admin'}</span>
              </Link>
            </Button>

            {/* Mobile Frameless Hamburger Button */}
            <button
              type="button"
              className="cursor-pointer border-0 bg-transparent p-2 text-neutral-300 transition-all hover:text-white active:scale-95 md:hidden"
              onClick={() => setDrawerOpen(true)}
              aria-label="Buka menu navigasi"
            >
              <Menu className="h-5 w-5" strokeWidth={1.75} />
            </button>
          </div>
        </nav>
      </header>

      {/* Command Search Modal */}
      <SearchModal open={searchOpen} onOpenChange={setSearchOpen} />

      {/* Slide-Over Dark-Glass Sidebar Drawer */}
      <DialogPrimitive.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/75 transition-opacity" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            className="fixed inset-y-0 right-0 z-50 flex w-80 max-w-[86vw] flex-col border-l border-white/10 bg-[#0b0d14] p-5 text-zinc-100 focus:outline-none"
          >
            <div className="mb-6 flex items-center justify-between border-b border-white/10 pb-4">
              <DialogPrimitive.Title className="flex items-center font-sans text-xl tracking-tighter select-none">
                <span className="font-extrabold text-white">Levi</span>
                <span className="bg-linear-to-r from-indigo-400 via-violet-400 to-indigo-300 bg-clip-text font-semibold text-transparent">
                  Stream
                </span>
              </DialogPrimitive.Title>
              <DialogPrimitive.Close
                aria-label="Tutup menu"
                className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
              >
                <X className="size-4" />
              </DialogPrimitive.Close>
            </div>

            <div className="flex flex-1 flex-col justify-between gap-6 overflow-y-auto">
              <div className="space-y-6">
                {/* Admin Auth & Profile Section */}
                <section className="rounded-2xl border border-white/10 bg-white/4 p-4">
                  {isAuthenticated ? (
                    <div className="space-y-3">
                      <div className="flex items-center gap-3">
                        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/30">
                          <UserCheck className="size-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="truncate text-sm font-semibold text-white">
                              Administrator
                            </p>
                            <Badge variant="emerald" className="px-1.5 py-0 text-[10px]">
                              Aktif
                            </Badge>
                          </div>
                          <p className="text-xs text-zinc-400">Sesi CMS terverifikasi</p>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <Button asChild size="sm" className="w-full">
                          <Link to="/admin" onClick={() => setDrawerOpen(false)}>
                            <ShieldCheck className="size-3.5" />
                            CMS Studio
                          </Link>
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void handleDrawerLogout()}
                        >
                          <LogOut className="size-3.5" />
                          Logout
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="flex items-center gap-3">
                        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/8 text-zinc-400 ring-1 ring-white/12">
                          <UserCircle2 className="size-5" />
                        </div>
                        <div>
                          <p className="text-sm font-semibold text-white">Pengunjung Tamu</p>
                          <p className="text-xs text-zinc-400">Masuk untuk kelola katalog</p>
                        </div>
                      </div>

                      {loginExpanded ? (
                        <form onSubmit={handleDrawerLogin} className="space-y-2.5 pt-1">
                          {loginError ? (
                            <p className="rounded-lg border border-rose-500/30 bg-rose-500/15 px-2.5 py-1.5 text-[11px] text-rose-200">
                              {loginError}
                            </p>
                          ) : null}
                          <Input
                            type="password"
                            value={adminPassword}
                            onChange={(e) => setAdminPassword(e.target.value)}
                            placeholder="Password admin..."
                            className="h-9 text-xs"
                            required
                            autoFocus
                          />
                          <div className="flex gap-2">
                            <Button type="submit" size="sm" className="flex-1" disabled={loggingIn}>
                              {loggingIn ? 'Masuk...' : 'Masuk'}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setLoginExpanded(false);
                                setLoginError(null);
                              }}
                            >
                              Batal
                            </Button>
                          </div>
                        </form>
                      ) : (
                        <div className="flex gap-2 pt-1">
                          <Button
                            type="button"
                            size="sm"
                            className="flex-1"
                            onClick={() => setLoginExpanded(true)}
                          >
                            <Lock className="size-3.5" />
                            Login Admin
                          </Button>
                          <Button asChild variant="glass" size="sm">
                            <Link to="/admin" onClick={() => setDrawerOpen(false)}>
                              Halaman CMS
                            </Link>
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                </section>

                {/* Navigation List */}
                <section className="space-y-1.5">
                  <p className="px-2 text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
                    Navigasi
                  </p>
                  {desktopNavItems.map((item) => {
                    const Icon = item.icon;
                    const active = isNavActive(item.to);
                    return (
                      <Link
                        key={item.to}
                        to={item.to}
                        onClick={() => setDrawerOpen(false)}
                        className={cn(
                          'flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition-colors',
                          active
                            ? 'bg-indigo-500/20 text-white ring-1 ring-indigo-400/30'
                            : 'text-zinc-300 hover:bg-white/8 hover:text-white'
                        )}
                      >
                        <span className="flex items-center gap-2.5">
                          <Icon
                            className={cn('size-4', active ? 'text-indigo-300' : 'text-zinc-400')}
                          />
                          {item.label}
                        </span>
                        <ChevronRight className="size-4 text-zinc-500" />
                      </Link>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      setSearchOpen(true);
                    }}
                    className="flex w-full cursor-pointer items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium text-zinc-300 transition-colors hover:bg-white/8 hover:text-white"
                  >
                    <span className="flex items-center gap-2.5">
                      <Search className="size-4 text-zinc-400" />
                      Pencarian Katalog
                    </span>
                    <ChevronRight className="size-4 text-zinc-500" />
                  </button>
                </section>
              </div>

              {/* Connection Status Footer */}
              <section className="rounded-xl border border-white/8 bg-white/3 p-3 text-xs text-zinc-400">
                <div className="mb-1.5 flex items-center gap-1.5 font-medium text-zinc-300">
                  <Database className="size-3.5 text-indigo-400" />
                  Status Katalog
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Badge variant={dbReady ? 'emerald' : 'muted'}>
                    {dbReady ? 'D1 Terhubung' : 'Mode Offline'}
                  </Badge>
                  <Badge variant={tmdbReady ? 'accent' : 'muted'}>
                    {tmdbReady ? 'TMDB Aktif' : 'TMDB Fallback'}
                  </Badge>
                </div>
              </section>
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Navigasi Mobile"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-neutral-950/88 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
      >
        <div className="mx-auto grid h-16 max-w-md grid-cols-4 items-center px-2">
          {desktopNavItems.map((item) => {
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

          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className={cn(
              'relative flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl py-1.5 text-[11px] font-medium transition-colors',
              searchOpen || location.pathname === '/browse'
                ? 'text-white'
                : 'text-zinc-400 hover:text-zinc-200'
            )}
          >
            <Search
              className={cn(
                'size-4.5',
                searchOpen || location.pathname === '/browse' ? 'text-indigo-400' : 'text-zinc-400'
              )}
            />
            <span>Cari</span>
          </button>
        </div>
      </nav>
    </>
  );
}
