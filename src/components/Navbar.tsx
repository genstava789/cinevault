import * as DialogPrimitive from '@radix-ui/react-dialog';
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Bookmark,
  Calendar,
  ChevronRight,
  Film,
  Globe,
  Heart,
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
  SlidersHorizontal,
  Star,
  Tv,
  User,
  X,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import type { AuthModalMode } from '@/components/AuthModal';
import { Badge } from '@/components/ui/badge';
import { clearAdminDashboardSnapshot } from '@/lib/adminDashboardCache';
import { fetchAuthSession, fetchCommunityRequests, logoutAccount } from '@/lib/api';
import { showToast, subscribeAuthPrompt } from '@/lib/uiPrompt';
import { cn, formatDisplayUsername } from '@/lib/utils';
import type { AuthUser } from '@/types/media';

const AuthModal = lazy(() =>
  import('@/components/AuthModal').then((m) => ({ default: m.AuthModal }))
);
const SearchModal = lazy(() =>
  import('@/components/SearchModal').then((m) => ({ default: m.SearchModal }))
);
const DonateModal = lazy(() =>
  import('@/components/DonateModal').then((m) => ({ default: m.DonateModal }))
);
const AdminNotificationBell = lazy(() =>
  import('@/components/AdminNotificationCenter').then((m) => ({
    default: m.AdminNotificationBell,
  }))
);
const AdminJobsWatcher = lazy(() =>
  import('@/components/AdminNotificationCenter').then((m) => ({
    default: m.AdminJobsWatcher,
  }))
);

export function Navbar() {
  const location = useLocation();
  const queryClient = useQueryClient();

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchMounted, setSearchMounted] = useState(false);
  const [donateOpen, setDonateOpen] = useState(false);
  const [donateMounted, setDonateMounted] = useState(false);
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

  const openDonate = (nextOpen: boolean) => {
    if (nextOpen) setDonateMounted(true);
    setDonateOpen(nextOpen);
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

  const sessionUser = authQuery.data?.authenticated ? authQuery.data.user : null;
  const isAuthenticated = Boolean(sessionUser);
  const isAdmin = sessionUser?.role === 'admin';
  const isAdminRoute = location.pathname === '/admin' || location.pathname.startsWith('/admin/');

  const adminRequestsQuery = useQuery({
    queryKey: ['community-requests', 'admin-pending-badge'],
    queryFn: () => fetchCommunityRequests({ sort: 'newest' }),
    enabled: isAdmin,
    staleTime: 30_000,
    retry: false,
  });

  const pendingRequestCount = isAdmin
    ? (adminRequestsQuery.data ?? []).filter(
        (req) => !req.available_post_slug && req.status === 'pending'
      ).length
    : 0;

  const displayUsername = sessionUser ? formatDisplayUsername(sessionUser.username) : '';
  const roleLabel = isAdmin ? 'Admin' : 'User';
  const isRoleNameRedundant = displayUsername.trim().toLowerCase() === roleLabel.toLowerCase();
  const accountIdentitySubtitle = sessionUser
    ? sessionUser.email
      ? sessionUser.email
      : isAdmin
        ? `@${sessionUser.username} • Administrator`
        : `@${sessionUser.username} • Akun Pengguna`
    : '';

  const openAuthModal = (mode: AuthModalMode) => {
    setAuthMounted(true);
    setAuthModalMode(mode);
    setAuthReason(null);
    authSuccessCallbackRef.current = undefined;
    setAuthModalOpen(true);
  };

  const handleLogout = async () => {
    clearAdminDashboardSnapshot();
    await logoutAccount();
    queryClient.removeQueries({ queryKey: ['admin-vps-jobs'] });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['auth'] }),
      queryClient.invalidateQueries({ queryKey: ['bookmarks'] }),
      queryClient.invalidateQueries({ queryKey: ['watch-history'] }),
      queryClient.invalidateQueries({ queryKey: ['community-requests'] }),
    ]);
    showToast('Anda telah keluar dari akun');
  };

  const drawerLibraryItems = [
    { to: '/bookmark', label: 'Bookmark', icon: Bookmark },
    { to: '/history', label: 'Riwayat', icon: History },
    {
      to: '/request',
      label: 'Request',
      icon: MessageSquarePlus,
      badgeCount: isAdmin ? pendingRequestCount : 0,
    },
  ];

  // Complementary mobile drawer discovery shortcuts (non-duplicating Bottom Bar)
  const drawerQuickExploreItems = [
    { to: '/movies?sort=release_desc', label: 'Tahun Rilis', icon: Calendar },
    { to: '/movies?sort=rating_desc', label: 'Rating Tertinggi', icon: Star },
  ];

  const drawerRegionChips = [
    { to: '/movies?lang=id', label: 'Indonesia' },
    { to: '/movies?lang=ko', label: 'Korea' },
    { to: '/movies?lang=ja', label: 'Jepang' },
    { to: '/movies?lang=zh', label: 'Mandarin' },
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
    {
      to: '/request',
      label: 'Request',
      icon: MessageSquarePlus,
      badgeCount: isAdmin ? pendingRequestCount : 0,
    },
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
    const [pathPart, queryPart] = to.split('?');
    if (queryPart) {
      if (location.pathname !== pathPart) return false;
      const targetParams = new URLSearchParams(queryPart);
      const currentParams = new URLSearchParams(location.search);
      for (const [k, v] of targetParams.entries()) {
        if (currentParams.get(k) !== v) return false;
      }
      return true;
    }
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
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-sm font-semibold text-white">
                    {displayUsername}
                  </span>
                  {isAdmin && isRoleNameRedundant ? (
                    <ShieldCheck
                      className="size-3.5 shrink-0 text-indigo-400"
                      aria-label="Administrator"
                    />
                  ) : null}
                </div>
                {!isRoleNameRedundant ? (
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
                ) : null}
              </div>
              {accountIdentitySubtitle ? (
                <p className="mt-0.5 truncate text-[11px] text-zinc-400">
                  {accountIdentitySubtitle}
                </p>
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
              {isAdmin && pendingRequestCount > 0 ? (
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-amber-400/40 bg-amber-500/20 px-1.5 font-mono text-[10px] font-semibold text-amber-200">
                  {pendingRequestCount > 99 ? '99+' : pendingRequestCount}
                </span>
              ) : (
                <ChevronRight className="size-3.5 text-zinc-500" />
              )}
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
              <span>Keluar</span>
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

  const avatarInitial = sessionUser ? displayUsername.charAt(0) : '';

  const renderDrawerNavItem = (item: {
    to: string;
    label: string;
    icon: typeof House;
    badgeCount?: number;
  }) => {
    const Icon = item.icon;
    const active = isNavActive(item.to);
    const hasBadge = typeof item.badgeCount === 'number' && item.badgeCount > 0;
    return (
      <Link
        key={item.to}
        to={item.to}
        onClick={() => setDrawerOpen(false)}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'group relative flex items-center gap-3 overflow-hidden rounded-xl border px-3 py-2.5 text-sm transition-all',
          active
            ? 'border-indigo-400/35 bg-indigo-500/18 font-semibold text-white shadow-sm shadow-indigo-950/50'
            : 'border-transparent font-medium text-zinc-300 hover:bg-white/6 hover:text-white'
        )}
      >
        {active ? (
          <span
            aria-hidden="true"
            className="absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-indigo-400 shadow-[0_0_8px_rgba(124,92,255,0.85)]"
          />
        ) : null}
        <Icon
          className={cn(
            'size-[18px] shrink-0 transition-colors',
            active ? 'text-indigo-300' : 'text-zinc-400 group-hover:text-zinc-200'
          )}
          strokeWidth={active ? 2 : 1.75}
        />
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
        {hasBadge ? (
          <span
            aria-label={`${item.badgeCount} permintaan menunggu diproses`}
            className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full border border-amber-400/45 bg-amber-500/20 px-1.5 font-mono text-[10px] font-semibold text-amber-200"
          >
            {item.badgeCount! > 99 ? '99+' : item.badgeCount}
          </span>
        ) : active ? (
          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-indigo-400" />
        ) : null}
      </Link>
    );
  };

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

          <div className="flex items-center gap-1 sm:gap-1.5">
            {isAdmin ? (
              <Suspense fallback={null}>
                <AdminNotificationBell variant="mobile" />
              </Suspense>
            ) : null}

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
            const railBadge =
              'badgeCount' in item && typeof item.badgeCount === 'number' && item.badgeCount > 0
                ? item.badgeCount
                : 0;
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
                {railBadge > 0 ? (
                  <span className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 font-mono text-[9px] font-bold text-black ring-2 ring-background">
                    {railBadge > 9 ? '9+' : railBadge}
                  </span>
                ) : null}
                <span className={railTip}>
                  {railBadge > 0 ? `${item.label} (${railBadge})` : item.label}
                </span>
              </Link>
            );
          })}

          <button
            type="button"
            onClick={() => openDonate(true)}
            aria-label="Donasi"
            className={railButton}
          >
            <Heart className="size-5" strokeWidth={1.75} />
            <span className={railTip}>Donasi</span>
          </button>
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

        {isAdmin ? (
          <div className="pointer-events-auto absolute top-5 right-8">
            <Suspense fallback={null}>
              <AdminNotificationBell variant="desktop" />
            </Suspense>
          </div>
        ) : null}
      </div>

      {/* Global Background VPS Jobs Monitor (Admin-only, mounted once) */}
      {isAdmin ? (
        <Suspense fallback={null}>
          <AdminJobsWatcher />
        </Suspense>
      ) : null}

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

      {/* Donation Modal (lazy-mounted) */}
      {donateMounted ? (
        <Suspense fallback={null}>
          <DonateModal open={donateOpen} onOpenChange={openDonate} isAdmin={isAdmin} />
        </Suspense>
      ) : null}

      {/* Full-Height Right-Edge Dark-Glass Mobile Sidebar Drawer */}
      <DialogPrimitive.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs transition-opacity" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            className="fixed inset-y-0 right-0 z-50 flex h-dvh w-[min(19rem,84vw)] flex-col overflow-hidden rounded-l-2xl border-l border-line bg-card/95 text-zinc-100 shadow-2xl shadow-black/80 backdrop-blur-2xl focus:outline-none"
          >
            {/* Account / Login Header */}
            <div className="shrink-0 border-b border-line px-4 py-3.5">
              {isAuthenticated && sessionUser ? (
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={cn(
                        'relative grid size-10 shrink-0 place-items-center rounded-full border font-mono text-xs font-semibold uppercase',
                        isAdmin
                          ? 'border-indigo-400/40 bg-indigo-500/15 text-indigo-200'
                          : 'border-line bg-elevated text-foreground'
                      )}
                    >
                      {avatarInitial}
                      <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-card bg-emerald-400" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <DialogPrimitive.Title className="truncate text-sm font-semibold text-white">
                          {displayUsername}
                        </DialogPrimitive.Title>
                        {isAdmin && isRoleNameRedundant ? (
                          <ShieldCheck
                            className="size-3.5 shrink-0 text-indigo-400"
                            aria-label="Administrator"
                          />
                        ) : !isRoleNameRedundant ? (
                          <Badge
                            variant={isAdmin ? 'accent' : 'emerald'}
                            className="px-1.5 py-0 text-[10px]"
                          >
                            {roleLabel}
                          </Badge>
                        ) : null}
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-zinc-400">
                        {accountIdentitySubtitle}
                      </p>
                    </div>
                  </div>
                  <DialogPrimitive.Close
                    aria-label="Tutup menu"
                    className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-zinc-400 transition-colors hover:bg-white/8 hover:text-white"
                  >
                    <X className="size-4" />
                  </DialogPrimitive.Close>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="grid size-7 place-items-center rounded-lg bg-linear-to-br from-primary-strong to-signal-cyan font-sans text-xs font-semibold tracking-[-0.06em] text-white">
                        L
                      </span>
                      <DialogPrimitive.Title className="text-sm font-semibold text-white">
                        <span>Levi</span>
                        <span className="text-signal">Stream</span>
                      </DialogPrimitive.Title>
                    </div>
                    <DialogPrimitive.Close
                      aria-label="Tutup menu"
                      className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-zinc-400 transition-colors hover:bg-white/8 hover:text-white"
                    >
                      <X className="size-4" />
                    </DialogPrimitive.Close>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setDrawerOpen(false);
                        openAuthModal('login');
                      }}
                      className="inline-flex h-8.5 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-primary-strong px-3 text-xs font-semibold text-white transition-colors hover:bg-indigo-500"
                    >
                      <LogIn className="size-3.5" />
                      Masuk
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDrawerOpen(false);
                        openAuthModal('register');
                      }}
                      className="inline-flex h-8.5 cursor-pointer items-center justify-center rounded-lg border border-line bg-white/4 px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/8 hover:text-white"
                    >
                      Daftar
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto px-3 py-3">
              <section className="space-y-0.5">
                <p className="px-3 pb-1.5 eyebrow">Pustaka &amp; Aktivitas</p>
                {drawerLibraryItems.map(renderDrawerNavItem)}
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    openDonate(true);
                  }}
                  className="group flex w-full cursor-pointer items-center gap-3 rounded-xl border border-transparent px-3 py-2.5 text-sm font-medium text-zinc-300 transition-colors hover:bg-white/6 hover:text-white"
                >
                  <Heart
                    className="size-[18px] shrink-0 text-zinc-400 transition-colors group-hover:text-rose-300"
                    strokeWidth={1.75}
                  />
                  <span>Donasi</span>
                </button>
              </section>

              {isAdmin ? (
                <>
                  <div className="my-2.5 h-px bg-line" />
                  <section className="space-y-0.5">
                    <p className="px-3 pb-1.5 eyebrow">Pengelolaan</p>
                    {renderDrawerNavItem({
                      to: '/admin',
                      label: 'CMS Studio',
                      icon: SlidersHorizontal,
                    })}
                  </section>
                </>
              ) : null}

              <div className="my-2.5 h-px bg-line" />

              <section className="space-y-1">
                <p className="px-3 pb-1 eyebrow">Jelajahi Cepat</p>
                <div className="space-y-0.5">
                  {drawerQuickExploreItems.map(renderDrawerNavItem)}
                </div>

                <div className="px-3 pt-2">
                  <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-zinc-400">
                    <Globe className="size-3.5 text-zinc-500" />
                    Negara &amp; Bahasa
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {drawerRegionChips.map((chip) => {
                      const active = isNavActive(chip.to);
                      return (
                        <Link
                          key={chip.to}
                          to={chip.to}
                          onClick={() => setDrawerOpen(false)}
                          className={cn(
                            'rounded-lg border px-2.5 py-1.5 text-center text-xs font-medium transition-colors',
                            active
                              ? 'border-indigo-400/45 bg-indigo-500/18 text-white'
                              : 'border-line bg-white/[0.03] text-zinc-300 hover:border-white/20 hover:bg-white/6 hover:text-white'
                          )}
                        >
                          {chip.label}
                        </Link>
                      );
                    })}
                  </div>
                </div>
              </section>
            </div>

            {isAuthenticated && sessionUser ? (
              <div className="shrink-0 border-t border-line px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    void handleLogout();
                  }}
                  className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-rose-400/75 transition-colors hover:bg-rose-500/10 hover:text-rose-300"
                >
                  <LogOut className="size-4 shrink-0" strokeWidth={1.75} />
                  <span>Keluar</span>
                </button>
              </div>
            ) : null}
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      {/* Mobile Bottom Navigation Bar (hidden on /admin CMS Studio) */}
      {!isAdminRoute ? (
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
              <Search
                className={cn('size-4.5', searchOpen ? 'text-indigo-400' : 'text-zinc-400')}
              />
              <span>Cari</span>
            </button>
          </div>
        </nav>
      ) : null}
    </>
  );
}
