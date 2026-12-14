import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export interface DialogContentProps extends React.ComponentPropsWithoutRef<
  typeof DialogPrimitive.Content
> {
  mobileSheet?: boolean;
  mobileFullScreen?: boolean;
}

export const DialogContent = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(
  (
    { className, children, mobileSheet = false, mobileFullScreen = false, style, ...props },
    ref
  ) => {
    const closeRef = React.useRef<HTMLButtonElement | null>(null);
    const dragStartYRef = React.useRef<number | null>(null);
    const [dragOffsetY, setDragOffsetY] = React.useState(0);

    return (
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm transition-opacity" />
        <DialogPrimitive.Content
          ref={ref}
          style={
            mobileSheet && dragOffsetY > 0
              ? { transform: `translateY(${dragOffsetY}px)`, ...style }
              : style
          }
          className={cn(
            mobileSheet
              ? 'fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-line-strong bg-card text-foreground shadow-2xl focus:outline-none sm:top-1/2 sm:right-auto sm:bottom-auto sm:left-1/2 sm:max-h-[90dvh] sm:w-[94vw] sm:max-w-lg sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border sm:border-line-strong'
              : mobileFullScreen
                ? 'fixed inset-0 z-50 flex h-dvh max-h-dvh w-full flex-col overflow-hidden bg-card text-foreground shadow-2xl focus:outline-none sm:inset-auto sm:top-1/2 sm:left-1/2 sm:h-auto sm:max-h-[90dvh] sm:w-[94vw] sm:max-w-2xl sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border sm:border-line-strong'
                : 'fixed top-1/2 left-1/2 z-50 max-h-[90vh] w-[94vw] max-w-2xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl p-6 text-foreground glass-panel focus:outline-none',
            className
          )}
          {...props}
        >
          {mobileSheet ? (
            <div
              onTouchStart={(e) => {
                dragStartYRef.current = e.touches[0]?.clientY ?? null;
                setDragOffsetY(0);
              }}
              onTouchMove={(e) => {
                if (dragStartYRef.current === null) return;
                const delta = (e.touches[0]?.clientY ?? 0) - dragStartYRef.current;
                if (delta > 0) {
                  setDragOffsetY(delta);
                }
              }}
              onTouchEnd={() => {
                if (dragOffsetY > 72) {
                  closeRef.current?.click();
                }
                dragStartYRef.current = null;
                setDragOffsetY(0);
              }}
              onTouchCancel={() => {
                dragStartYRef.current = null;
                setDragOffsetY(0);
              }}
              aria-hidden="true"
              className="flex shrink-0 cursor-grab touch-none justify-center pt-2.5 pb-1 active:cursor-grabbing sm:hidden"
            >
              <span className="h-1.5 w-10 rounded-full bg-white/20" />
            </div>
          ) : null}
          {children}
          <DialogPrimitive.Close
            ref={closeRef}
            aria-label="Tutup"
            className={cn(
              'absolute z-20 cursor-pointer rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-surface-hover hover:text-white focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:outline-none',
              mobileSheet
                ? 'top-3.5 right-3.5 sm:top-4 sm:right-4'
                : mobileFullScreen
                  ? 'top-[max(0.625rem,env(safe-area-inset-top))] right-3.5 sm:top-3.5 sm:right-4'
                  : 'top-4 right-4'
            )}
          >
            <X className="size-4" />
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    );
  }
);
DialogContent.displayName = DialogPrimitive.Content.displayName;

export function DialogHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('mb-4 space-y-1.5 pr-8', className)} {...props} />;
}

export const DialogTitle = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn('text-lg font-semibold tracking-[-0.025em] text-foreground', className)}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

export const DialogDescription = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn('text-sm text-zinc-400', className)}
    {...props}
  />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;
