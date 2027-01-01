/**
 * Public view-only Library share page (/library/shared/:token).
 * No login: the revocable token is the credential. Content HTML is
 * sanitized to a small allowlist before rendering; media images resolve
 * through the share token, never a raw storage URL.
 */
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { DownloadSimple, FileText } from '../../components/shared/icons';

interface SharedDoc {
  title: string;
  kind: string;
  content: string;
  tags: string[];
  updatedAt: string;
  file: { fileName: string; mimeType: string; sizeBytes: number } | null;
}

const ALLOWED_TAGS = new Set([
  'P', 'H1', 'H2', 'H3', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'HR', 'BR',
  'STRONG', 'B', 'EM', 'I', 'S', 'CODE', 'PRE', 'IMG', 'INPUT', 'A',
]);

function sanitize(html: string, token: string): string {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const walk = (node: Element) => {
    for (const child of Array.from(node.children)) {
      if (!ALLOWED_TAGS.has(child.tagName)) {
        child.replaceWith(...Array.from(child.childNodes));
        continue;
      }
      for (const attr of Array.from(child.attributes)) {
        const keep =
          (child.tagName === 'IMG' && ['data-file-id', 'alt', 'class'].includes(attr.name)) ||
          (child.tagName === 'INPUT' && ['type', 'checked', 'disabled'].includes(attr.name)) ||
          (child.tagName === 'A' && attr.name === 'href' && /^https?:\/\//i.test(attr.value)) ||
          (child.tagName === 'UL' && attr.name === 'data-type');
        if (!keep) child.removeAttribute(attr.name);
      }
      if (child.tagName === 'IMG') {
        const fileId = child.getAttribute('data-file-id');
        if (fileId) child.setAttribute('src', `/api/public/library/${token}/file/${fileId}`);
        else child.remove();
      }
      if (child.tagName === 'INPUT') child.setAttribute('disabled', '');
      walk(child);
    }
  };
  walk(parsed.body);
  return parsed.body.innerHTML;
}

export default function SharedDocument() {
  const { token } = useParams();
  const [doc, setDoc] = useState<SharedDoc | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    fetch(`/api/public/library/${token}`)
      .then(async (res) => {
        if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error || 'This link is not available.');
        return res.json();
      })
      .then(setDoc)
      .catch((e) => setError(e instanceof Error ? e.message : 'This link is not available.'));
  }, [token]);

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text-main)]">
      <header className="border-b border-[var(--ds-page-sidebar-border)] px-6 py-4 flex items-center gap-2">
        <FileText size={18} aria-hidden />
        <span className="text-[14px] font-semibold">Stone AIO</span>
        <span className="text-[12.5px] text-[var(--text-muted)]">Shared document · View only</span>
      </header>
      <main className="mx-auto w-full max-w-[760px] px-6 py-12">
        {error ? (
          <div className="flex flex-col items-center gap-2 py-24 text-center">
            <p className="text-[17px] font-medium">This link isn&apos;t available</p>
            <p className="text-[13.5px] text-[var(--text-muted)]">{error}</p>
          </div>
        ) : !doc ? (
          <p className="py-24 text-center text-[13.5px] text-[var(--text-muted)]">Loading…</p>
        ) : (
          <>
            <h1 className="text-[36px] font-bold leading-tight">{doc.title || 'Untitled Document'}</h1>
            {doc.tags.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {doc.tags.map((tag) => (
                  <span key={tag} className="rounded-full border border-[var(--ds-page-sidebar-border)] bg-[var(--ds-panel)] px-2.5 py-1 text-[12px]">{tag}</span>
                ))}
              </div>
            )}
            {doc.kind === 'file' && doc.file ? (
              <div className="mt-10 flex flex-col items-center gap-3 rounded-[14px] border border-[var(--ds-page-sidebar-border)] bg-[var(--ds-panel)] px-6 py-12 text-center">
                <FileText size={40} className="text-[var(--text-muted)]" aria-hidden />
                <p className="text-[15px] font-medium">{doc.file.fileName}</p>
                {doc.file.mimeType === 'application/pdf' && (
                  <iframe src={`/api/public/library/${token}/file`} title="PDF preview" className="h-[520px] w-full rounded-[10px] border border-[var(--ds-page-sidebar-border)] bg-white" />
                )}
                <a
                  href={`/api/public/library/${token}/file`}
                  className="flex items-center gap-2 rounded-full bg-[var(--text-main)] px-4 py-2 text-[13.5px] font-medium text-[var(--bg)]"
                >
                  <DownloadSimple size={15} aria-hidden /> Download
                </a>
              </div>
            ) : (
              <div
                className="library-editor mt-6"
                // Sanitized above to a small allowlist; scripts/handlers stripped.
                dangerouslySetInnerHTML={{ __html: sanitize(doc.content || '', token || '') }}
              />
            )}
            <style>{`
              .library-editor { color: var(--text-main); font-size: 15px; line-height: 1.65; }
              .library-editor p { margin: 0.35em 0; }
              .library-editor h1 { font-size: 30px; font-weight: 650; margin: 0.9em 0 0.35em; }
              .library-editor h2 { font-size: 23px; font-weight: 650; margin: 0.9em 0 0.3em; }
              .library-editor h3 { font-size: 18px; font-weight: 600; margin: 0.8em 0 0.25em; }
              .library-editor ul { list-style: disc; padding-left: 1.4em; margin: 0.35em 0; }
              .library-editor ol { list-style: decimal; padding-left: 1.4em; margin: 0.35em 0; }
              .library-editor ul[data-type="taskList"] { list-style: none; padding-left: 0.2em; }
              .library-editor blockquote { border-left: 3px solid var(--ds-border); padding-left: 1em; color: var(--text-muted); margin: 0.6em 0; }
              .library-editor hr { border: none; border-top: 1px solid var(--ds-page-sidebar-border); margin: 1.4em 0; }
              .library-editor img { max-width: 100%; border-radius: 10px; margin: 0.8em 0; display: block; }
            `}</style>
          </>
        )}
      </main>
    </div>
  );
}
