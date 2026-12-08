import { ChevronDown } from 'lucide-react';
import {
  type ResponsiveOptionItem,
  ResponsiveOptionMenu,
} from '@/components/cms/ResponsiveOptionMenu';
import {
  getSeriesCategoryConfig,
  SERIES_CATEGORIES,
  type SeriesCategoryKey,
} from '@/lib/seriesCategories';
import { cn } from '@/lib/utils';

const SERIES_CATEGORY_OPTIONS: ResponsiveOptionItem<SeriesCategoryKey>[] = SERIES_CATEGORIES.map(
  (category) => ({
    value: category.key,
    label: category.dropdownLabel,
  })
);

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
    <ResponsiveOptionMenu
      title="Kategori Series"
      value={value}
      options={SERIES_CATEGORY_OPTIONS}
      onValueChange={onChange}
      align="start"
      contentWidthClass="w-48"
      trigger={
        <button
          type="button"
          aria-label={`Pilih kategori Series Terbaru (${activeConfig.dropdownLabel})`}
          className={cn(
            'group -ml-1.5 inline-flex min-w-0 cursor-pointer items-center gap-1.5 rounded-lg px-1.5 py-0.5 text-left text-xl font-medium tracking-[-0.04em] text-foreground transition-colors hover:bg-white/6 hover:text-white focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:outline-none md:text-2xl',
            className
          )}
        >
          <span className="truncate">{activeConfig.pillLabel}</span>
          <ChevronDown
            aria-hidden="true"
            className="size-4.5 shrink-0 text-muted-foreground transition-all duration-200 group-hover:text-foreground group-data-[state=open]:rotate-180 group-data-[state=open]:text-indigo-300 md:size-5"
          />
        </button>
      }
    />
  );
}
