import * as DialogPrimitive from '@radix-ui/react-dialog';
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import { Check, X } from 'lucide-react';
import { type ReactNode, useState, useSyncExternalStore } from 'react';
import { cn } from '@/lib/utils';

export interface ResponsiveOptionItem<T extends string = string> {
  value: T;
  label: string;
  leading?: ReactNode;
  codeTag?: string;
  countText?: string;
  isZeroCount?: boolean;
}

interface ResponsiveOptionMenuProps<T extends string> {
  title: string;
  value: T;
  options: ResponsiveOptionItem<T>[];
  onValueChange: (nextValue: T) => void;
  trigger: ReactNode;
  align?: 'start' | 'end';
  contentWidthClass?: string;
}

const MOBILE_MEDIA_QUERY = '(max-width: 639px)';

function subscribeMobileViewport(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const mediaQuery = window.matchMedia(MOBILE_MEDIA_QUERY);
  mediaQuery.addEventListener('change', onStoreChange);
  return () => mediaQuery.removeEventListener('change', onStoreChange);
}

function getMobileViewportSnapshot(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(MOBILE_MEDIA_QUERY).matches;
}

function getMobileViewportServerSnapshot(): boolean {
  return false;
}

function useIsMobileViewport(): boolean {
  return useSyncExternalStore(
    subscribeMobileViewport,
    getMobileViewportSnapshot,
    getMobileViewportServerSnapshot
  );
}

export function ResponsiveOptionMenu<T extends string>({
  title,
  value,
  options,
  onValueChange,
  trigger,
  align = 'start',
  contentWidthClass = 'w-52',
}: ResponsiveOptionMenuProps<T>) {
  const isMobile = useIsMobileViewport();
  const [sheetOpen, setSheetOpen] = useState(false);

  const renderOptionInner = (opt: ResponsiveOptionItem<T>, selected: boolean, mobile: boolean) => (
    <>
      <span className="inline-flex min-w-0 flex-1 items-center gap-2">
        <span
          aria-hidden="true"
          className="inline-flex size-4 shrink-0 items-center justify-center"
        >
          {selected ? <Check className="size-3.5 text-white" /> : null}
        </span>
        {opt.leading ? (
          <span className="inline-flex shrink-0 items-center">{opt.leading}</span>
        ) : null}
        <span className="truncate">{opt.label}</span>
        {opt.codeTag ? (
          <span
            className={cn(
              'shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold',
              selected ? 'bg-white/15 text-white' : 'bg-white/8 text-zinc-400'
            )}
          >
            {opt.codeTag}
          </span>
        ) : null}
      </span>
      {opt.countText !== undefined ? (
        <span
          className={cn(
            'shrink-0 pl-3 text-right font-mono tabular-nums',
            mobile ? 'text-xs' : 'text-[11px]',
            opt.isZeroCount ? 'text-zinc-500/75' : selected ? 'text-indigo-200' : 'text-zinc-400'
          )}
        >
          {opt.countText}
        </span>
      ) : null}
    </>
  );

  if (isMobile) {
    return (
      <DialogPrimitive.Root open={sheetOpen} onOpenChange={setSheetOpen}>
        <DialogPrimitive.Trigger asChild>{trigger}</DialogPrimitive.Trigger>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            className="fixed inset-x-0 bottom-0 z-50 flex max-h-[82dvh] flex-col overflow-hidden rounded-t-2xl border-t border-line bg-card/98 pb-[max(0.875rem,env(safe-area-inset-bottom))] text-zinc-100 shadow-2xl shadow-black/80 backdrop-blur-2xl focus:outline-none"
          >
            {/* Mobile Drag Handle */}
            <div className="flex shrink-0 justify-center pt-2.5 pb-1">
              <span aria-hidden="true" className="h-1 w-10 rounded-full bg-white/20" />
            </div>

            {/* Bottom Sheet Header */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-4 py-2.5">
              <DialogPrimitive.Title className="text-sm font-semibold text-white">
                {title}
              </DialogPrimitive.Title>
              <DialogPrimitive.Close
                aria-label={`Tutup ${title}`}
                className="grid size-8 cursor-pointer place-items-center rounded-lg text-zinc-400 transition-colors hover:bg-white/8 hover:text-white"
              >
                <X className="size-4" />
              </DialogPrimitive.Close>
            </div>

            {/* Scrollable Option List */}
            <div role="listbox" aria-label={title} className="flex-1 space-y-1 overflow-y-auto p-3">
              {options.map((opt) => {
                const selected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => {
                      onValueChange(opt.value);
                      setSheetOpen(false);
                    }}
                    className={cn(
                      'flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors duration-150',
                      selected
                        ? 'bg-primary-strong text-white shadow-[0_2px_10px_rgba(38,99,235,0.3)]'
                        : 'text-zinc-200 hover:bg-nav-hover active:bg-surface-hover'
                    )}
                  >
                    {renderOptionInner(opt, selected, true)}
                  </button>
                );
              })}
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    );
  }

  return (
    <DropdownMenuPrimitive.Root>
      <DropdownMenuPrimitive.Trigger asChild>{trigger}</DropdownMenuPrimitive.Trigger>
      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Content
          side="bottom"
          align={align}
          sideOffset={6}
          collisionPadding={12}
          className={cn(
            'z-50 max-h-72 overflow-y-auto rounded-xl border border-line-strong bg-card/98 p-1.5 text-zinc-100 shadow-2xl backdrop-blur-xl focus:outline-none',
            contentWidthClass
          )}
        >
          {options.map((opt) => {
            const selected = opt.value === value;
            return (
              <DropdownMenuPrimitive.Item
                key={opt.value}
                onSelect={() => onValueChange(opt.value)}
                className={cn(
                  'flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors duration-150 focus:outline-none',
                  selected
                    ? 'bg-primary-strong text-white'
                    : 'text-zinc-300 hover:bg-nav-hover hover:text-white focus:bg-nav-hover'
                )}
              >
                {renderOptionInner(opt, selected, false)}
              </DropdownMenuPrimitive.Item>
            );
          })}
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
  );
}
