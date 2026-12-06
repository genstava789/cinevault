import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { dismissToast, subscribeToasts, type ToastItem } from '@/lib/uiPrompt';
import { cn } from '@/lib/utils';

export function ToastViewport() {
  const [items, setItems] = useState<ToastItem[]>([]);
  const location = useLocation();
  const isAdminRoute = location.pathname === '/admin' || location.pathname.startsWith('/admin/');

  useEffect(() => subscribeToasts(setItems), []);

  if (items.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-atomic="true"
      className={cn(
        'pointer-events-none fixed inset-x-4 z-[100] flex flex-col items-center gap-2 md:right-8 md:left-auto md:items-end',
        isAdminRoute
          ? 'top-[max(0.75rem,env(safe-area-inset-top))] md:top-20'
          : 'bottom-20 md:bottom-8'
      )}
    >
      {items.map((item) => (
        <div
          key={item.id}
          role="status"
          className={cn(
            'pointer-events-auto flex max-w-sm items-center gap-2.5 rounded-full border px-4 py-2.5 text-xs font-medium shadow-2xl backdrop-blur-xl transition-all sm:text-sm',
            item.variant === 'error'
              ? 'border-rose-500/40 bg-card/95 text-rose-200'
              : item.variant === 'success'
                ? 'border-primary/45 bg-card/95 text-foreground'
                : 'border-line bg-card/95 text-foreground'
          )}
        >
          {item.variant === 'error' ? (
            <AlertCircle className="size-4 shrink-0 text-rose-400" />
          ) : item.variant === 'success' ? (
            <CheckCircle2 className="size-4 shrink-0 text-primary" />
          ) : (
            <Info className="size-4 shrink-0 text-indigo-300" />
          )}
          <span className="leading-snug">{item.message}</span>
          <button
            type="button"
            onClick={() => dismissToast(item.id)}
            aria-label="Tutup notifikasi"
            className="ml-1 cursor-pointer rounded-full p-0.5 text-muted-foreground transition-colors hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
