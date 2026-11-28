import * as DialogPrimitive from '@radix-ui/react-dialog';
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  ChevronRight,
  Database,
  Film,
  LayoutDashboard,
  LayoutGrid,
  Lock,
  LogIn,
  LogOut,
  Menu,
  Search,
  Shapes,
  Tv,
  User,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { SearchModal } from '@/components/SearchModal';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { checkAdminSession, fetchCapabilities, loginAdmin, logoutAdmin } from '@/lib/api';
import { hydrateRemoteTmdbConfig, isTmdbConfigured } from '@/lib/tmdb';
import { cn } from '@/lib/utils';

export function Navbar() {
  const location = useLocation();
  const queryClient = useQueryClient();

  const [searchOpen, setSearchOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [loginModalOpen, setLoginModalOpen] = useState(false);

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

  const configQuery = useQuery({
    queryKey: ['app-config'],
    queryFn: () => hydrateRemoteTmdbConfig(),
    staleTime: 60_000,
  });

  const isAuthenticated = authQuery.data === true;
  const dbReady = Boolean(capabilitiesQuery.data?.dbConfigured);
  const tmdbReady = Boolean(configQuery.data?.trim()) || isTmdbConfigured();

  const handleLoginSubmit = async (e: React.FormEvent) => {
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
      setLoginModalOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['admin-auth'] });
    } catch {
      setLoginError('Gagal menghubungi server Workers.');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await logoutAdmin();
    await queryClient.invalidateQueries({ queryKey: ['admin-auth'] });
  };

  const desktopNavItems = [
    { to: '/', label: 'Beranda', icon: LayoutGrid },
    { to: '/movies', label: 'Film', icon: Film },
    { to: '/tv', label: 'Serial TV', icon: Tv },
    { to: '/genre', label: 'Genre', icon: Shapes },
  ];

  const mobileBottomNavItems = [
    { to: '/', label: 'Beranda', icon: LayoutGrid },
    { to: '/movies', label: 'Film', icon: Film },
    { to: '/tv', label: 'Series', icon: Tv },
    { to: '/genre', label: 'Genre', icon: Shapes },
  ];

  const isNavActive = (to: string) => {
    if (to === '/') return location.pathname === '/';
    return location.pathname === to;
  };

  return (
    <>
      {/* Seamless Top Header: Wordmark left, frameless Profile + Hamburger right */}
      <header className="fixed inset-x-0 top-0 z-40 border-b border-white/[0.06] bg-[#0b0c10]/85 backdrop-blur-md">
        <nav className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <Link
            to="/"
            className="inline-flex h-6 shrink-0 items-center font-sans text-[20px] leading-[24px] tracking-tight select-none"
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
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-sm font-medium text-zinc-400 transition-colors hover:bg-white/8 hover:text-zinc-100"
            >
              <Search className="size-3.5" />
              Cari
            </button>
          </div>

          {/* Right Actions: Frameless Profile Dropdown + Mobile Hamburger */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            <DropdownMenuPrimitive.Root>
              <DropdownMenuPrimitive.Trigger asChild>
                <button
                  type="button"
                  aria-label="Menu profil admin"
                  className="relative cursor-pointer border-0 bg-transparent p-2 text-neutral-300 transition-all hover:text-white focus:outline-none active:scale-95"
                >
                  <User className="h-5 w-5" strokeWidth={1.75} />
                </button>
              </DropdownMenuPrimitive.Trigger>

              <DropdownMenuPrimitive.Portal>
                <DropdownMenuPrimitive.Content
                  align="end"
                  sideOffset={10}
                  className="z-50 w-64 rounded-2xl border border-white/10 bg-[#13141b] p-2 text-zinc-100 shadow-2xl focus:outline-none"
                >
                  {isAuthenticated ? (
                    <div className="flex flex-col gap-1">
                      <DropdownMenuPrimitive.Item asChild>
                        <Link
                          to="/admin"
                          className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium text-zinc-200 transition-colors hover:bg-white/8 hover:text-white focus:bg-white/8 focus:outline-none"
                        >
                          <LayoutDashboard className="size-4 text-indigo-400" />
                          <span>CMS Studio</span>
                        </Link>
                      </DropdownMenuPrimitive.Item>

                      <DropdownMenuPrimitive.Item
                        onSelect={() => void handleLogout()}
                        className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium text-rose-400 transition-colors hover:bg-rose-500/10 focus:bg-rose-500/10 focus:outline-none"
                      >
                        <LogOut className="size-4" />
                        <span>Logout</span>
                      </DropdownMenuPrimitive.Item>
                    </div>
                  ) : (
                    <div className="p-1.5">
                      <div className="mb-3 space-y-1 px-1">
                        <p className="text-sm font-semibold text-white">Belum masuk</p>
                        <p className="text-xs text-zinc-400">Masuk untuk mengelola katalog CMS.</p>
                      </div>

                      <DropdownMenuPrimitive.Item asChild>
                        <button
                          type="button"
                          onClick={() => {
                            setLoginError(null);
                            setLoginModalOpen(true);
                          }}
                          className="flex w-full cursor-pointer items-center justify-between rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-500 focus:outline-none"
                        >
                          <span className="inline-flex items-center gap-2">
                            <LogIn className="size-4" />
                            Masuk
                          </span>
                          <ArrowRight className="size-4" />
                        </button>
                      </DropdownMenuPrimitive.Item>
                    </div>
                  )}
                </DropdownMenuPrimitive.Content>
              </DropdownMenuPrimitive.Portal>
            </DropdownMenuPrimitive.Root>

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

      {/* Admin Credential Login Modal */}
      <Dialog open={loginModalOpen} onOpenChange={setLoginModalOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Lock className="size-4 text-indigo-400" />
              Masuk Admin CMS
            </DialogTitle>
            <DialogDescription>
              Masukkan kredensial admin untuk mengelola katalog dan postingan LeviStream.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleLoginSubmit} className="space-y-4">
            {loginError ? (
              <div className="rounded-xl border border-rose-500/35 bg-rose-500/15 px-3.5 py-2 text-xs text-rose-200">
                {loginError}
              </div>
            ) : null}

            <Input
              type="password"
              value={adminPassword}
              onChange={(e) => setAdminPassword(e.target.value)}
              placeholder="Password admin..."
              required
              autoFocus
            />

            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setLoginModalOpen(false)}>
                Batal
              </Button>
              <Button type="submit" disabled={loggingIn}>
                {loggingIn ? 'Memverifikasi...' : 'Masuk'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Command Search Modal */}
      <SearchModal open={searchOpen} onOpenChange={setSearchOpen} />

      {/* Clean Slide-Over Dark-Glass Sidebar Drawer (Navigasi & Status Katalog) */}
      <DialogPrimitive.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/75 transition-opacity" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            className="fixed inset-y-0 right-0 z-50 flex w-80 max-w-[86vw] flex-col border-l border-white/10 bg-[#0b0d14] p-5 text-zinc-100 focus:outline-none"
          >
            <div className="mb-6 flex items-center justify-between border-b border-white/10 pb-4">
              <DialogPrimitive.Title className="inline-flex h-6 items-center font-sans text-[20px] leading-[24px] tracking-tight select-none">
                <span className="font-extrabold tracking-tight text-white">Levi</span>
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
                    Pencarian
                  </span>
                  <ChevronRight className="size-4 text-zinc-500" />
                </button>
              </section>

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
        <div className="mx-auto grid h-16 max-w-md grid-cols-5 items-center px-1.5">
          {mobileBottomNavItems.map((item) => {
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
                  <span className="absolute top-0 h-0.5 w-7 rounded-full bg-indigo-400" />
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
              searchOpen ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
            )}
          >
            <Search className={cn('size-4.5', searchOpen ? 'text-indigo-400' : 'text-zinc-400')} />
            <span>Cari</span>
          </button>
        </div>
      </nav>
    </>
  );
}
