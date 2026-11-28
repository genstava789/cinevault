import { Heart } from 'lucide-react';

export function Footer() {
  return (
    <footer className="border-t border-white/10 bg-[#05060a] pt-6 pb-24 md:py-8">
      <div className="mx-auto flex max-w-7xl items-center justify-center px-4 text-center sm:px-6 lg:px-8">
        <p className="inline-flex items-center gap-1.5 text-xs text-neutral-400 sm:text-sm">
          <span>Made with</span>
          <Heart className="size-3.5 fill-rose-500 text-rose-500" aria-label="love" />
          <span>by Levi</span>
        </p>
      </div>
    </footer>
  );
}
