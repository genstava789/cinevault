import { useQueryClient } from '@tanstack/react-query';
import { Bookmark, Eye, EyeOff, Lock, LogIn, Mail, User, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { loginAccount, registerAccount } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { AuthUser } from '@/types/media';

export type AuthModalMode = 'login' | 'register';

interface AuthFormProps {
  mode: AuthModalMode;
  onModeChange: (mode: AuthModalMode) => void;
  onSuccess?: (user?: AuthUser) => void;
  onCancel?: () => void;
  showCancel?: boolean;
  loginIdentifierPlaceholder?: string;
  tabsListClassName?: string;
  reason?: string | null;
}

export function AuthForm({
  mode,
  onModeChange,
  onSuccess,
  onCancel,
  showCancel = false,
  loginIdentifierPlaceholder = 'Username atau email...',
  tabsListClassName,
  reason,
}: AuthFormProps) {
  const queryClient = useQueryClient();

  const [identifier, setIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleTabChange = (nextMode: string) => {
    if (nextMode === 'login' || nextMode === 'register') {
      setError(null);
      onModeChange(nextMode);
    }
  };

  const invalidateSessionQueries = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['auth'] }),
      queryClient.invalidateQueries({ queryKey: ['bookmarks'] }),
      queryClient.invalidateQueries({ queryKey: ['watch-history'] }),
      queryClient.invalidateQueries({ queryKey: ['community-requests'] }),
    ]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!identifier.trim() || !loginPassword) {
      setError('Username/email dan password wajib diisi.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await loginAccount({ identifier, password: loginPassword });
      if (!res.ok) {
        setError(res.error || 'Username/email atau password salah.');
        return;
      }
      setLoginPassword('');
      await invalidateSessionQueries();
      onSuccess?.(res.user);
    } catch {
      setError('Gagal menghubungi server Workers.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedUsername = regUsername.trim();
    const trimmedEmail = regEmail.trim();

    if (trimmedUsername.length < 3 || trimmedUsername.length > 30) {
      setError('Username harus terdiri dari 3 hingga 30 karakter.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Format email tidak valid.');
      return;
    }
    if (regPassword.length < 6) {
      setError('Password minimal 6 karakter.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setError('Konfirmasi password tidak cocok.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await registerAccount({
        username: trimmedUsername,
        email: trimmedEmail,
        password: regPassword,
      });
      if (!res.ok) {
        setError(res.error || 'Gagal mendaftar akun baru.');
        return;
      }
      setRegPassword('');
      setRegConfirmPassword('');
      await invalidateSessionQueries();
      onSuccess?.(res.user);
    } catch {
      setError('Gagal menghubungi server Workers.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Tabs value={mode} onValueChange={handleTabChange} className="w-full">
      <TabsList
        className={cn(
          'mb-4 grid w-full grid-cols-2 gap-1 rounded-xl border border-line bg-background p-1',
          tabsListClassName
        )}
      >
        <TabsTrigger
          value="login"
          className="w-full rounded-lg border border-transparent py-2 text-xs font-medium text-muted-foreground transition-all duration-150 hover:bg-nav-hover hover:text-foreground data-[state=active]:border-indigo-400/30 data-[state=active]:bg-primary-strong data-[state=active]:font-semibold data-[state=active]:text-white data-[state=active]:shadow-[0_2px_10px_rgba(38,99,235,0.34)] sm:text-sm"
        >
          Masuk
        </TabsTrigger>
        <TabsTrigger
          value="register"
          className="w-full rounded-lg border border-transparent py-2 text-xs font-medium text-muted-foreground transition-all duration-150 hover:bg-nav-hover hover:text-foreground data-[state=active]:border-indigo-400/30 data-[state=active]:bg-primary-strong data-[state=active]:font-semibold data-[state=active]:text-white data-[state=active]:shadow-[0_2px_10px_rgba(38,99,235,0.34)] sm:text-sm"
        >
          Daftar
        </TabsTrigger>
      </TabsList>

      {reason ? (
        <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-primary/40 bg-primary/12 px-3.5 py-2.5 text-xs leading-relaxed text-indigo-100">
          <Bookmark className="mt-0.5 size-4 shrink-0 text-primary" />
          <span>{reason}</span>
        </div>
      ) : null}

      {error ? (
        <div className="mb-4 rounded-lg border border-rose-500/35 bg-[#2a171c] px-3.5 py-2.5 text-xs text-rose-300">
          {error}
        </div>
      ) : null}

      <TabsContent value="login">
        <form onSubmit={handleLoginSubmit} className="space-y-3.5">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              Username atau Email
            </label>
            <div className="relative">
              <User className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-500" />
              <Input
                type="text"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder={loginIdentifierPlaceholder}
                autoComplete="username"
                className="pl-9"
                required
                autoFocus
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">Password</label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-500" />
              <Input
                type={showLoginPassword ? 'text' : 'password'}
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="Masukkan password..."
                autoComplete="current-password"
                className="pr-10 pl-9"
                required
              />
              <button
                type="button"
                onClick={() => setShowLoginPassword((prev) => !prev)}
                aria-label={showLoginPassword ? 'Sembunyikan password' : 'Lihat password'}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded-md p-1 text-zinc-400 transition-colors hover:text-zinc-200"
              >
                {showLoginPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            {showCancel && onCancel ? (
              <Button type="button" variant="ghost" onClick={onCancel}>
                Batal
              </Button>
            ) : null}
            <Button type="submit" className={showCancel ? '' : 'w-full'} disabled={submitting}>
              <LogIn className="size-4" />
              {submitting ? 'Memverifikasi...' : 'Masuk'}
            </Button>
          </div>
        </form>
      </TabsContent>

      <TabsContent value="register">
        <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">Username</label>
            <div className="relative">
              <User className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-500" />
              <Input
                type="text"
                value={regUsername}
                onChange={(e) => setRegUsername(e.target.value)}
                placeholder="contoh: johndoe"
                autoComplete="username"
                className="pl-9"
                minLength={3}
                maxLength={30}
                required
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">Email</label>
            <div className="relative">
              <Mail className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-500" />
              <Input
                type="email"
                value={regEmail}
                onChange={(e) => setRegEmail(e.target.value)}
                placeholder="nama@email.com"
                autoComplete="email"
                className="pl-9"
                required
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">Password</label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-500" />
              <Input
                type={showRegPassword ? 'text' : 'password'}
                value={regPassword}
                onChange={(e) => setRegPassword(e.target.value)}
                placeholder="Minimal 6 karakter"
                autoComplete="new-password"
                className="pr-10 pl-9"
                minLength={6}
                required
              />
              <button
                type="button"
                onClick={() => setShowRegPassword((prev) => !prev)}
                aria-label={showRegPassword ? 'Sembunyikan password' : 'Lihat password'}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded-md p-1 text-zinc-400 transition-colors hover:text-zinc-200"
              >
                {showRegPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              Konfirmasi Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-500" />
              <Input
                type={showRegPassword ? 'text' : 'password'}
                value={regConfirmPassword}
                onChange={(e) => setRegConfirmPassword(e.target.value)}
                placeholder="Ulangi password..."
                autoComplete="new-password"
                className="pl-9"
                minLength={6}
                required
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            {showCancel && onCancel ? (
              <Button type="button" variant="ghost" onClick={onCancel}>
                Batal
              </Button>
            ) : null}
            <Button type="submit" className={showCancel ? '' : 'w-full'} disabled={submitting}>
              <UserPlus className="size-4" />
              {submitting ? 'Mendaftarkan...' : 'Daftar Akun'}
            </Button>
          </div>
        </form>
      </TabsContent>
    </Tabs>
  );
}

interface AuthModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode?: AuthModalMode;
  onModeChange?: (mode: AuthModalMode) => void;
  reason?: string | null;
  onSuccess?: (user?: AuthUser) => void;
}

export function AuthModal({
  open,
  onOpenChange,
  mode,
  onModeChange,
  reason,
  onSuccess,
}: AuthModalProps) {
  const [internalMode, setInternalMode] = useState<AuthModalMode>('login');
  const activeMode = mode ?? internalMode;
  const handleModeChange = onModeChange ?? setInternalMode;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        className="max-w-sm px-5 pt-4 pb-5 sm:px-6 sm:pt-5 sm:pb-6"
      >
        {/* Brand Header aligned symmetrically with top-right close button */}
        <div className="mb-4 flex items-center gap-3 pr-9">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-linear-to-br from-primary-strong to-signal-cyan font-sans text-base font-semibold tracking-[-0.06em] text-white shadow-md shadow-primary/25">
            L
          </span>
          <div className="min-w-0">
            <DialogTitle className="flex items-center text-[17px] leading-tight font-semibold tracking-[-0.03em]">
              <span className="text-foreground">Levi</span>
              <span className="text-signal">Stream</span>
            </DialogTitle>
            <p className="mt-0.5 truncate text-xs text-zinc-400">
              {activeMode === 'login'
                ? 'Masuk untuk sinkronisasi bookmark & riwayat'
                : 'Buat akun gratis untuk mulai menyimpan favorit'}
            </p>
          </div>
        </div>

        <AuthForm
          mode={activeMode}
          onModeChange={handleModeChange}
          reason={reason}
          onSuccess={(user) => {
            onOpenChange(false);
            onSuccess?.(user);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
