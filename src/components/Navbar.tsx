import * as DialogPrimitive from '@radix-ui/react-dialog';
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Bookmark,
  ChevronRight,
  Database,
  Film,
  History,
  House,
  LayoutDashboard,
  LayoutGrid,
  LogIn,
  LogOut,
  Menu,
  MessageSquarePlus,
  Search,
  Shapes,
  ShieldCheck,
  Tv,
  User,
  X,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import type { AuthModalMode } from '@/components/AuthModal';
import { Badge } from '@/components/ui/badge';
import { fetchAuthSession, fetchCapabilities, logoutAccount } from '@/lib/api';
import { hydrateRemoteTmdbConfig, isTmdbConfigured } from '@/lib/tmdb';
import { showToast, subscribeAuthPrompt } from '@/lib/uiPrompt';
import { cn, formatDisplayUsername } from '@/lib/utils';
import type { AuthUser } from '@/types/media';

const AuthModal = lazy(() =>
  import('@/components/AuthModal').then((m) => ({ default: m.AuthModal }))
);
const SearchModal = lazy(() =>
  import('@/components/SearchModal').then((m) => ({ default: m.SearchModal }))
);

export function Navbar() {
  const location = useLocation();
  const queryClient = useQueryClient();

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchMounted, setSearchMounted] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authMounted, setAuthMounted] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode>('login');
  const [authReason, setAuthReason] = useState<string | null>(null);
  const authSuccessCallbackRef = useRef<((user?: AuthUser) => void) | undefined>(undefined);

  const openSearch = (nextOpen: boolean) => {
    if (nextOpen) setSearchMounted(true);
    setSearchOpen(nextOpen);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchMounted(true);
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    return subscribeAuthPrompt((req) => {
      setAuthMounted(true);
      setAuthModalMode(req.mode ?? 'login');
      setAuthReason(req.reason ?? null);
      authSuccessCallbackRef.current = req.onSuccess;
      setAuthModalOpen(true);
    });
  }, []);

  const authQuery = useQuery({
    queryKey: ['auth'],
    queryFn: fetchAuthSession,
    staleTime: 60_000,
    retry: false,
  });

  const capabilitiesQuery = useQuery({
    queryKey: ['capabilities'],
    queryFn: fetchCapabilities,
    enabled: drawerOpen,
    staleTime: 5 * 60_000,
  });

  const configQuery = useQuery({
    queryKey: ['app-config'],
    queryFn: () => hydrateRemoteTmdbConfig(),
    enabled: drawerOpen,
    staleTime: 60_000,
  });

  const sessionUser = authQuery.data?.authenticated ? authQuery.data.user : null;
  const isAuthenticated = Boolean(sessionUser);
  const isAdmin = sessionUser?.role === 'admin';
  const dbReady = Boolean(capabilitiesQuery.data?.dbConfigured);
  const tmdbReady = Boolean(configQuery.data?.trim()) || isTmdbConfigured();

  const openAuthModal = (mode: AuthModalMode) => {
    setAuthMounted(true);
    setAuthModalMode(mode);
    setAuthReason(null);
    authSuccessCallbackRef.current = undefined;
    setAuthModalOpen(true);
  };

  const handleLogout = async () => {
    await logoutAccount();
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['auth'] }),
      queryClient.invalidateQueries({ queryKey: ['bookmarks'] }),
      queryClient.invalidateQueries({ queryKey: ['watch-history'] }),
      queryClient.invalidateQueries({ queryKey: ['community-requests'] }),
    ]);
    showToast('Anda telah keluar dari akun');
  };

  const desktopNavItems = [
    { to: '/', label: 'Beranda', icon: LayoutGrid },
    { to: '/movies', label: 'Film', icon: Film },
    { to: '/tv', label: 'Serial TV', icon: Tv },
    { to: '/genre', label: 'Genre', icon: Shapes },
  ];

  // Desktop: floating top tabs (browse) + left icon rail (utility / personal)
  const tabNavItems = [
    { to: '/', label: 'Beranda' },
    { to: '/movies', label: 'Film' },
    { to: '/tv', label: 'Serial TV' },
    { to: '/genre', label: 'Genre' },
  ];

  const railNavItems = [
    { to: '/', label: 'Beranda', icon: House },
    { to: '/request', label: 'Request', icon: MessageSquarePlus },
    { to: '/bookmark', label: 'Bookmark', icon: Bookmark },
    { to: '/history', label: 'Riwayat', icon: History },
    ...(isAdmin ? [{ to: '/admin', label: 'CMS Studio', icon: LayoutDashboard }] : []),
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

  const accountPortal = (side: 'bottom' | 'right', align: 'start' | 'end') => (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content
        side={side}
        align={align}
        collisionPadding={12}
        className="z-50 w-[min(15.5rem,calc(100vw-1.5rem))] rounded-2xl border border-line bg-card p-2 text-zinc-100 shadow-2xl focus:outline-none"
      >
        <div className="flex flex-col gap-1">
          {isAuthenticated && sessionUser ? (
            <div className="mb-0.5 rounded-xl border border-line bg-white/[0.03] px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-semibold text-white">
                  {formatDisplayUsername(sessionUser.username)}
                </span>
                <Badge variant={isAdmin ? 'accent' : 'emerald'}>
                  {isAdmin ? (
                    <span className="inline-flex items-center gap-1">
                      <ShieldCheck className="size-3" />
                      Admin
                    </span>
                  ) : (
                    'User'
                  )}
                </Badge>
              </div>
              {sessionUser.email ? (
                <p className="mt-0.5 truncate text-xs text-zinc-400">{sessionUser.email}</p>
              ) : null}
            </div>
          ) : (
            <div className="px-2 pt-1 pb-1.5">
              <p className="text-sm font-semibold text-white">Belum masuk</p>
              <p className="text-[11px] leading-snug text-zinc-400">
                Masuk untuk sinkronisasi bookmark &amp; riwayat.
              </p>
            </div>
          )}

          <DropdownMenuPrimitive.Item asChild>
            <Link
              to="/bookmark"
              className="flex items-center justify-between rounded-xl px-3 py-2 text-sm font-medium text-zinc-200 transition-colors hover:bg-white/8 hover:text-white focus:bg-white/8 focus:outline-none"
            >
              <span className="inline-flex items-center gap-2.5">
                <Bookmark className="size-4 shrink-0 text-indigo-400" />
                <span>Bookmark</span>
              </span>
              <ChevronRight className="size-3.5 text-zinc-500" />
            </Link>
          </DropdownMenuPrimitive.Item>

          <DropdownMenuPrimitive.Item asChild>
            <Link
              to="/history"
              className="flex items-center justify-between rounded-xl px-3 py-2 text-sm font-medium text-zinc-200 transition-colors hover:bg-white/8 hover:text-white focus:bg-white/8 focus:outline-none"
            >
              <span className="inline-flex items-center gap-2.5">
                <History className="size-4 shrink-0 text-indigo-400" />
                <span>History</span>
              </span>
              <ChevronRight className="size-3.5 text-zinc-500" />
            </Link>
          </DropdownMenuPrimitive.Item>

          <DropdownMenuPrimitive.Item asChild>
            <Link
              to="/request"
              className="flex items-center justify-between rounded-xl px-3 py-2 text-sm font-medium text-zinc-200 transition-colors hover:bg-white/8 hover:text-white focus:bg-white/8 focus:outline-none"
            >
              <span className="inline-flex items-center gap-2.5">
                <MessageSquarePlus className="size-4 shrink-0 text-indigo-400" />
                <span>Request</span>
              </span>
              <ChevronRight className="size-3.5 text-zinc-500" />
            </Link>
          </DropdownMenuPrimitive.Item>

          {isAdmin ? (
            <DropdownMenuPrimitive.Item asChild>
              <Link
                to="/admin"
                className="flex items-center justify-between rounded-xl px-3 py-2 text-sm font-medium text-zinc-200 transition-colors hover:bg-white/8 hover:text-white focus:bg-white/8 focus:outline-none"
              >
                <span className="inline-flex items-center gap-2.5">
                  <LayoutDashboard className="size-4 shrink-0 text-indigo-400" />
                  <span>CMS Studio</span>
                </span>
                <ChevronRight className="size-3.5 text-zinc-500" />
              </Link>
            </DropdownMenuPrimitive.Item>
          ) : null}

          <div className="my-1 h-px bg-white/8" />

          {isAuthenticated && sessionUser ? (
            <DropdownMenuPrimitive.Item
              onSelect={() => void handleLogout()}
              className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-rose-400 transition-colors hover:bg-rose-500/10 focus:bg-rose-500/10 focus:outline-none"
            >
              <LogOut className="size-4 shrink-0" />
              <span>Logout</span>
            </DropdownMenuPrimitive.Item>
          ) : (
            <DropdownMenuPrimitive.Item asChild>
              <button
                type="button"
                onClick={() => openAuthModal('login')}
                className="flex w-full cursor-pointer items-center justify-between rounded-xl bg-indigo-600 px-3 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-500 focus:outline-none"
              >
                <span className="inline-flex items-center gap-2.5">
                  <LogIn className="size-4 shrink-0" />
                  <span>Masuk</span>
                </span>
                <ArrowRight className="size-4 shrink-0" />
              </button>
            </DropdownMenuPrimitive.Item>
          )}
        </div>
      </DropdownMenuPrimitive.Content>
    </DropdownMenuPrimitive.Portal>
  );

  const railButton =
    'group relative grid size-11 cursor-pointer place-items-center rounded-xl text-muted-foreground transition-colors hover:bg-white/8 hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:outline-none';

  const railTip =
    'pointer-events-none absolute left-full z-50 ml-3 -translate-x-1 rounded-md border border-line bg-card px-2 py-1.5 font-mono text-[10px] leading-none font-medium tracking-wider whitespace-nowrap text-foreground uppercase opacity-0 shadow-xl transition-all duration-150 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100';

  const avatarInitial = sessionUser ? formatDisplayUsername(sessionUser.username).charAt(0) : '';

  return (
    <>
      {/* ───────── Mobile top header (unchanged layout: wordmark left, profile + menu right) ───────── */}
      <header className="fixed inset-x-0 top-0 z-40 border-b border-line bg-background/85 backdrop-blur-md md:hidden">
        <nav className="mx-auto flex h-14 items-center justify-between gap-3 px-4 sm:px-6">
          <Link
            to="/"
            className="inline-flex h-6 shrink-0 items-center text-[20px] leading-[24px] font-medium tracking-[-0.04em] select-none"
          >
            <span className="text-foreground">Levi</span>
            <span className="text-signal">Stream</span>
          </Link>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <DropdownMenuPrimitive.Root>
              <DropdownMenuPrimitive.Trigger asChild>
                <button
                  type="button"
                  aria-label="Menu akun"
                  className="relative grid size-10 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-zinc-300 transition-colors hover:bg-muted-foreground/10 hover:text-white focus:outline-none active:scale-95"
                >
                  <User className="h-5 w-5" strokeWidth={1.75} />
                </button>
              </DropdownMenuPrimitive.Trigger>
              {accountPortal('bottom', 'end')}
            </DropdownMenuPrimitive.Root>

            <button
              type="button"
              className="grid size-10 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-zinc-300 transition-colors hover:bg-muted-foreground/10 hover:text-white active:scale-95"
              onClick={() => setDrawerOpen(true)}
              aria-label="Buka menu navigasi"
            >
              <Menu className="h-5 w-5" strokeWidth={1.75} />
            </button>
          </div>
        </nav>
      </header>

      {/* ───────── Desktop left icon rail (streaming-TV style sidebar) ───────── */}
      <aside
        aria-label="Navigasi samping"
        className="fixed inset-y-0 left-0 z-40 hidden w-[72px] flex-col items-center border-r border-line bg-background py-5 md:flex"
      >
        <Link
          to="/"
          aria-label="LeviStream — Beranda"
          className="grid size-10 place-items-center rounded-xl bg-linear-to-br from-primary-strong to-signal-cyan font-sans text-lg font-semibold tracking-[-0.06em] text-white shadow-lg shadow-primary/30 transition-transform hover:scale-105"
        >
          L
        </Link>

        <nav className="mt-8 flex flex-1 flex-col items-center gap-2">
          <button
            type="button"
            onClick={() => openSearch(true)}
            aria-label="Cari"
            className={railButton}
          >
            <Search className="size-5" strokeWidth={1.75} />
            <span className={railTip}>Cari</span>
          </button>

          {railNavItems.map((item) => {
            const Icon = item.icon;
            const active = isNavActive(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                aria-label={item.label}
                aria-current={active ? 'page' : undefined}
                className={cn(railButton, active && 'bg-white/10 text-foreground')}
              >
                {active ? (
                  <span className="absolute -left-[14px] h-5 w-[3px] rounded-r-full bg-primary" />
                ) : null}
                <Icon className={cn('size-5', active && 'fill-current')} strokeWidth={1.75} />
                <span className={railTip}>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <DropdownMenuPrimitive.Root>
          <DropdownMenuPrimitive.Trigger asChild>
            <button
              type="button"
              aria-label="Menu akun"
              className="group relative grid size-10 cursor-pointer place-items-center rounded-full border border-line bg-card text-foreground transition-colors hover:border-primary/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
            >
              {isAuthenticated ? (
                <span className="font-mono text-sm font-medium uppercase">{avatarInitial}</span>
              ) : (
                <User className="size-[18px]" strokeWidth={1.75} />
              )}
              {isAuthenticated ? (
                <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-background bg-emerald-400" />
              ) : null}
            </button>
          </DropdownMenuPrimitive.Trigger>
          {accountPortal('right', 'end')}
        </DropdownMenuPrimitive.Root>
      </aside>

      {/* ───────── Desktop floating top tab pill + wordmark ───────── */}
      <div className="pointer-events-none fixed top-0 right-0 left-[72px] z-30 hidden items-start justify-center px-8 pt-5 md:flex">
        <Link
          to="/"
          className="pointer-events-auto absolute top-6 left-8 hidden items-center text-[22px] leading-none font-medium tracking-[-0.045em] select-none xl:inline-flex"
        >
          <span className="text-foreground">Levi</span>
          <span className="text-signal">Stream</span>
        </Link>

        <nav
          aria-label="Navigasi utama"
          className="pointer-events-auto inline-flex items-center gap-1 rounded-full border border-line bg-black/55 p-1 shadow-2xl shadow-black/50 backdrop-blur-xl"
        >
          {tabNavItems.map((item) => {
            const active = isNavActive(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'rounded-full px-5 py-2 text-sm font-medium tracking-[-0.01em] transition-colors lg:px-6',
                  active
                    ? 'bg-foreground text-background'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>

      {/* Unified User & Admin Login / Register Modal (lazy-mounted) */}
      {authMounted ? (
        <Suspense fallback={null}>
          <AuthModal
            open={authModalOpen}
            onOpenChange={(next) => {
              setAuthModalOpen(next);
              if (!next) {
                setAuthReason(null);
              }
            }}
            mode={authModalMode}
            onModeChange={setAuthModalMode}
            reason={authReason}
            onSuccess={(user) => {
              const cb = authSuccessCallbackRef.current;
              authSuccessCallbackRef.current = undefined;
              setAuthReason(null);
              if (cb) {
                cb(user);
              } else {
                showToast('Berhasil masuk ke akun', 'success');
              }
            }}
          />
        </Suspense>
      ) : null}

      {/* Command Search Modal (lazy-mounted) */}
      {searchMounted ? (
        <Suspense fallback={null}>
          <SearchModal open={searchOpen} onOpenChange={openSearch} />
        </Suspense>
      ) : null}

      {/* Clean Slide-Over Dark-Glass Sidebar Drawer (Navigasi & Status Katalog) */}
      <DialogPrimitive.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/75 transition-opacity" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            className="fixed inset-y-0 right-0 z-50 flex w-80 max-w-[86vw] flex-col border-l border-line bg-card p-5 text-zinc-100 focus:outline-none"
          >
            <div className="mb-6 flex items-center justify-between border-b border-line pb-4">
              <DialogPrimitive.Title className="inline-flex h-6 items-center text-[20px] leading-[24px] font-medium tracking-[-0.04em] select-none">
                <span className="text-foreground">Levi</span>
                <span className="text-signal">Stream</span>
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
                    openSearch(true);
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
              <section className="rounded-xl border border-line bg-white/3 p-3 text-xs text-zinc-400">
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
        className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-neutral-950/88 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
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
            onClick={() => openSearch(true)}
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
