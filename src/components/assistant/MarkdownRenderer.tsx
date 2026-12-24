import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy } from 'lucide-react';

interface MarkdownRendererProps {
  content: string;
}

export function MarkdownRenderer({ content }: MarkdownRendererProps) {
  return (
    <div className="prose prose-sm max-w-none break-words text-body-lg leading-relaxed select-text text-text-main [--tw-prose-body:var(--text-main)] [--tw-prose-headings:var(--text-main)] [--tw-prose-bold:var(--text-main)] [--tw-prose-code:var(--text-main)] [--tw-prose-lead:var(--text-main)] [--tw-prose-links:var(--text-main)] [--tw-prose-bullets:var(--text-muted)] [--tw-prose-counters:var(--text-muted)] [--tw-prose-quotes:var(--text-muted)] [--tw-prose-captions:var(--text-muted)] [--tw-prose-hr:var(--border)] [--tw-prose-quote-borders:var(--border)] [--tw-prose-th-borders:var(--border)] [--tw-prose-td-borders:var(--border)]">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          // Remote images must show as plain links with visible domain (Spec Section 2.20)
          img: ({ src, alt }) => {
            if (!src) return null;
            let domain = '';
            try {
              domain = new URL(src).hostname;
            } catch {
              domain = 'external link';
            }
            return (
              <a
                href={src}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 my-1 text-xs rounded bg-surface-hover text-[var(--accent-blue)] hover:underline border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)]"
              >
                <span>[Image: {alt || 'Attachment'}] ({domain})</span>
              </a>
            );
          },
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 border-border/70 pl-3.5 my-2.5 text-text-muted">
              {children}
            </blockquote>
          ),
          // Code block with language tag and Copy button
          code: ({ className, children, ...props }) => {
            const match = /language-(\w+)/.exec(className || '');
            const isInline = !match && !String(children).includes('\n');
            const codeString = String(children).replace(/\n$/, '');

            if (isInline) {
              return (
                <code className="px-1.5 py-0.5 rounded text-body font-mono bg-surface-hover text-text-main border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)]" {...props}>
                  {children}
                </code>
              );
            }

            return <CodeBlock language={match ? match[1] : 'code'} code={codeString} />;
          },
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[var(--accent-blue)] hover:underline font-medium break-all"
            >
              {children}
            </a>
          ),
          table: ({ children }) => (
            <div className="overflow-x-auto my-3 rounded-[var(--radius-panel)] border border-border/80 bg-surface/40 ">
              <table className="min-w-full divide-y divide-border/80 text-left text-xs">
                {children}
              </table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-surface sticky top-0 z-10">{children}</thead>
          ),
          th: ({ children }) => (
            <th className="px-3.5 py-2.5 font-semibold text-text-main border-b border-border text-caption tracking-wide whitespace-nowrap">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="px-3.5 py-2.5 text-text-main/90 border-b border-border/40 text-body leading-relaxed">
              {children}
            </td>
          ),
          tr: ({ children }) => (
            <tr className="hover:bg-surface-hover/40 transition-colors odd:bg-transparent even:bg-surface-hover/15">
              {children}
            </tr>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard write failure
    }
  };

  return (
    <div className="my-3 rounded-[var(--radius-control)] overflow-hidden border border-border bg-surface text-text-muted font-mono text-body">
      <div className="flex items-center justify-between px-3.5 py-1.5 bg-surface  text-xs border-b border-border">
        <span className="uppercase tracking-wider font-semibold text-caption">{language}</span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label="Copy code"
          className="flex items-center gap-1.5 px-2 py-0.5 rounded text-xs  hover:text-text-main  transition-colors"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-[var(--ds-success)]" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Copied' : 'Copy code'}</span>
        </button>
      </div>
      <pre className="p-3.5 overflow-x-auto leading-relaxed m-0 text-text-muted bg-transparent">
        <code>{code}</code>
      </pre>
    </div>
  );
}
