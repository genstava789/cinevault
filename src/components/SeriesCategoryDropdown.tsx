import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import { Check, ChevronDown } from 'lucide-react';
import {
  getSeriesCategoryConfig,
  SERIES_CATEGORIES,
  type SeriesCategoryKey,
} from '@/lib/seriesCategories';
import { cn } from '@/lib/utils';

interface SeriesCategoryDropdownProps {
  value: SeriesCategoryKey;
  onChange: (next: SeriesCategoryKey) => void;
  className?: string;
}

export function SeriesCategoryDropdown({
  value,
  onChange,
  className,
}: SeriesCategoryDropdownProps) {
  const activeConfig = getSeriesCategoryConfig(value);

  return (
    <DropdownMenuPrimitive.Root>
      <DropdownMenuPrimitive.Trigger asChild>
        <button
          type="button"
          aria-label={`Pilih kategori Series Terbaru (${activeConfig.dropdownLabel})`}
          className={cn(
            'group inline-flex min-w-0 cursor-pointer items-center gap-1.5 rounded-md text-left text-xl font-medium tracking-[-0.04em] text-foreground transition-colors duration-200 hover:text-white focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:outline-none md:text-2xl',
            className
          )}
        >
          <span className="truncate">{activeConfig.pillLabel}</span>
          <ChevronDown
            aria-hidden="true"
            className="size-4.5 shrink-0 text-muted-foreground transition-all duration-200 group-hover:text-foreground group-data-[state=open]:rotate-180 group-data-[state=open]:text-indigo-300 md:size-5"
          />
        </button>
      </DropdownMenuPrimitive.Trigger>

      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Content
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={12}
          className="z-50 min-w-[10.5rem] rounded-xl border border-line bg-card/98 p-1.5 text-zinc-100 shadow-2xl shadow-black/75 backdrop-blur-xl focus:outline-none"
        >
          {SERIES_CATEGORIES.map((category) => {
            const selected = category.key === value;
            return (
              <DropdownMenuPrimitive.Item
                key={category.key}
                onSelect={() => onChange(category.key)}
                className={cn(
                  'flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors focus:outline-none',
                  selected
                    ? 'bg-primary/18 text-white'
                    : 'text-zinc-300 hover:bg-white/8 hover:text-white focus:bg-white/8 focus:text-white'
                )}
              >
                <span>{category.dropdownLabel}</span>
                {selected ? <Check className="size-3.5 shrink-0 text-indigo-300" /> : null}
              </DropdownMenuPrimitive.Item>
            );
          })}
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
  );
}
