import { Heart } from 'lucide-react';
import { useLocation } from 'react-router';
import { cn } from '@/lib/utils';

export function Footer() {
  const location = useLocation();
  const isAdminRoute = location.pathname === '/admin' || location.pathname.startsWith('/admin/');

  return (
    <footer
      className={cn(
        'border-t border-line bg-sidebar/80 pt-5 md:py-6',
        isAdminRoute ? 'pb-5' : 'pb-20'
      )}
    >
      <div className="mx-auto flex max-w-[1600px] items-center justify-center px-4 text-center sm:px-6 lg:px-10">
        <p className="inline-flex items-center gap-1.5 font-mono text-[10px] tracking-[0.08em] text-zinc-500 uppercase sm:text-[11px]">
          <span>Made with</span>
          <Heart className="size-3 fill-primary text-primary" aria-label="love" />
          <span>by Levi</span>
        </p>
      </div>
    </footer>
  );
}
