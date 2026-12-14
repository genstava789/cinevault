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
        'pointer-events-none fixed inset-x-4 z-[100] flex flex-col items-center gap-2 md:right-6 md:left-auto md:items-end',
        isAdminRoute
          ? 'bottom-[calc(env(safe-area-inset-bottom)+4.75rem)] md:bottom-6'
          : 'bottom-20 md:bottom-8'
      )}
    >
      {items.map((item) => (
        <div
          key={item.id}
          role="status"
          className={cn(
            'pointer-events-auto flex w-fit max-w-sm items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium shadow-2xl backdrop-blur-xl transition-all sm:max-w-md sm:text-sm',
            item.variant === 'error'
              ? 'border-rose-500/35 bg-[#2a171c]/95 text-rose-200'
              : item.variant === 'success'
                ? 'border-emerald-500/35 bg-[#162320]/95 text-emerald-100'
                : 'border-line-strong bg-card/95 text-foreground'
          )}
        >
          {item.variant === 'error' ? (
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-rose-400" />
          ) : item.variant === 'success' ? (
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-400" />
          ) : (
            <Info className="mt-0.5 size-4 shrink-0 text-primary-light" />
          )}
          <span className="line-clamp-3 min-w-0 flex-1 leading-snug wrap-anywhere">
            {item.message}
          </span>
          <button
            type="button"
            onClick={() => dismissToast(item.id)}
            aria-label="Tutup notifikasi"
            className="mt-0.5 ml-0.5 shrink-0 cursor-pointer rounded-full p-0.5 text-muted-foreground transition-colors hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
