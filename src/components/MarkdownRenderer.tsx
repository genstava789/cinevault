import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

interface MarkdownRendererProps {
  content: string;
}

function isSafeUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url, 'https://example.com');
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return url;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function MarkdownRenderer({ content }: MarkdownRendererProps) {
  return (
    <div className="prose max-w-none prose-zinc prose-invert prose-headings:font-semibold prose-headings:tracking-tight prose-a:text-indigo-400 prose-strong:text-white prose-code:rounded prose-code:bg-white/10 prose-code:px-1.5 prose-code:py-0.5 prose-code:font-mono prose-pre:border prose-pre:border-white/10 prose-pre:bg-[#0b0e16]">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={(url) => isSafeUrl(url) ?? ''}
        components={{
          a: ({ href, children, ...props }) => (
            <a href={isSafeUrl(href)} target="_blank" rel="noopener noreferrer" {...props}>
              {children}
            </a>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
