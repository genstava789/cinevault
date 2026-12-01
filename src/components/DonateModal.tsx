import { useQuery } from '@tanstack/react-query';
import { Check, Copy, ExternalLink, Heart, SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { fetchPublicConfig } from '@/lib/api';
import { showToast } from '@/lib/uiPrompt';

interface DonateModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isAdmin?: boolean;
}

function getSafeHttpDonationUrl(rawUrl: string | undefined): string | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function DonateModal({ open, onOpenChange, isAdmin = false }: DonateModalProps) {
  const [copied, setCopied] = useState(false);

  const configQuery = useQuery({
    queryKey: ['app-config-detail'],
    queryFn: () => fetchPublicConfig(),
    enabled: open,
    staleTime: 60_000,
  });

  const donationUrl = getSafeHttpDonationUrl(configQuery.data?.donation_url);
  const donationNote = (configQuery.data?.donation_note || '').trim();
  const hasContent = Boolean(donationUrl || donationNote);

  const handleCopy = async (textToCopy: string, successMessage: string) => {
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      showToast(successMessage, 'success');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast('Gagal menyalin ke clipboard.', 'error');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div className="mb-1 flex items-center gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-rose-500/15 text-rose-400">
              <Heart className="size-4.5 fill-current" />
            </span>
            <div>
              <DialogTitle>Dukung LeviStream</DialogTitle>
              <DialogDescription className="mt-0.5">
                Bantu biaya operasional server, CDN, dan pembaruan katalog harian.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {configQuery.isLoading ? (
          <div className="space-y-3 py-2" aria-busy="true" aria-label="Memuat info donasi">
            <div className="h-16 w-full skeleton-block rounded-xl" />
            <div className="h-10 w-full skeleton-block rounded-full" />
          </div>
        ) : hasContent ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-line bg-elevated/80 p-4 text-sm leading-relaxed text-zinc-200">
              <p className="whitespace-pre-line">
                {donationNote ||
                  'Setiap dukungan sangat berarti untuk menjaga layanan streaming tetap cepat, bersih, dan aktif.'}
              </p>
              {donationUrl ? (
                <p className="mt-2.5 truncate font-mono text-xs text-zinc-400">{donationUrl}</p>
              ) : null}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              {donationUrl ? (
                <Button asChild className="flex-1">
                  <a href={donationUrl} target="_blank" rel="noopener noreferrer">
                    <Heart className="size-4" />
                    Donasi Sekarang
                    <ExternalLink className="size-3.5" />
                  </a>
                </Button>
              ) : null}

              <Button
                type="button"
                variant="glass"
                className={donationUrl ? '' : 'w-full'}
                onClick={() =>
                  void handleCopy(
                    donationUrl || donationNote,
                    donationUrl ? 'Tautan donasi berhasil disalin' : 'Info donasi berhasil disalin'
                  )
                }
              >
                {copied ? (
                  <>
                    <Check className="size-4 text-emerald-400" />
                    Tersalin
                  </>
                ) : (
                  <>
                    <Copy className="size-4" />
                    {donationUrl ? 'Salin Tautan' : 'Salin Info'}
                  </>
                )}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3 rounded-xl border border-line bg-elevated/60 p-4 text-center">
            <p className="text-sm text-zinc-300">
              Saluran donasi belum dikonfigurasi oleh admin saat ini.
            </p>
            {isAdmin ? (
              <Button asChild variant="glass" size="sm" onClick={() => onOpenChange(false)}>
                <Link to="/admin">
                  <SlidersHorizontal className="size-3.5" />
                  Atur di CMS Studio
                </Link>
              </Button>
            ) : null}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
