import {
  Bold,
  Code,
  Eye,
  Heading2,
  Heading3,
  Italic,
  Link as LinkIcon,
  List,
  PenLine,
  Quote,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { MarkdownRenderer } from '@/components/MarkdownRenderer';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface MarkdownEditorProps {
  value: string;
  onChange: (value: string) => void;
}

const TOOLBAR_ACTIONS = [
  { icon: Heading2, label: 'Heading 2', before: '\n## ', after: '\n', placeholder: 'Subjudul' },
  { icon: Heading3, label: 'Heading 3', before: '\n### ', after: '\n', placeholder: 'Bagian' },
  { icon: Bold, label: 'Tebal', before: '**', after: '**', placeholder: 'teks tebal' },
  { icon: Italic, label: 'Miring', before: '*', after: '*', placeholder: 'teks miring' },
  { icon: List, label: 'Daftar', before: '\n- ', after: '', placeholder: 'Item daftar' },
  { icon: Quote, label: 'Kutipan', before: '\n> ', after: '', placeholder: 'Kutipan ulasan' },
  { icon: Code, label: 'Kode', before: '`', after: '`', placeholder: 'kode' },
  {
    icon: LinkIcon,
    label: 'Tautan',
    before: '[',
    after: '](https://example.com)',
    placeholder: 'teks tautan',
  },
];

export function MarkdownEditor({ value, onChange }: MarkdownEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [mode, setMode] = useState<'write' | 'preview'>('write');

  const applyFormat = (before: string, after = '', placeholder = 'teks') => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = value.slice(start, end) || placeholder;
    const next = `${value.slice(0, start)}${before}${selected}${after}${value.slice(end)}`;
    onChange(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const cursorStart = start + before.length;
      el.setSelectionRange(cursorStart, cursorStart + selected.length);
    });
  };

  return (
    <div className="overflow-hidden rounded-xl border border-white/12 bg-white/4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-white/4 px-3 py-2">
        <div className="flex flex-wrap items-center gap-1">
          {TOOLBAR_ACTIONS.map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.label}
                type="button"
                title={action.label}
                onClick={() => applyFormat(action.before, action.after, action.placeholder)}
                disabled={mode === 'preview'}
                className="cursor-pointer rounded-lg p-1.5 text-zinc-300 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-40"
              >
                <Icon className="size-3.5" />
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-black/30 p-0.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setMode('write')}
            className={cn(
              'h-7 rounded-md px-2.5 text-xs',
              mode === 'write' ? 'bg-white/15 text-white' : 'text-zinc-400'
            )}
          >
            <PenLine className="size-3" />
            Editor
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setMode('preview')}
            className={cn(
              'h-7 rounded-md px-2.5 text-xs',
              mode === 'preview' ? 'bg-white/15 text-white' : 'text-zinc-400'
            )}
          >
            <Eye className="size-3" />
            Preview
          </Button>
        </div>
      </div>

      {mode === 'write' ? (
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={6}
          placeholder="Opsional: Tambahkan ulasan, catatan kualitas rilis, atau modifikasi deskripsi dalam format Markdown..."
          className="w-full resize-y bg-transparent p-3.5 font-mono text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:outline-none sm:text-sm"
        />
      ) : (
        <div className="min-h-36 p-4">
          {value.trim() ? (
            <MarkdownRenderer content={value} />
          ) : (
            <p className="text-sm text-zinc-500 italic">
              Kosong — halaman publik akan langsung menampilkan sinopsis murni dari TMDB API.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
