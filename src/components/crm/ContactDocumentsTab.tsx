/**
 * ContactDocumentsTab — real documents for one contact (Unified Slice D).
 *
 * Backed by /api/crm/documents?contactId=… (CrmDocument.contactId).
 * Documents are text stored in the database — there is no binary file
 * storage in Stone AIO yet, so "upload" reads text-like files
 * (.txt/.md/.csv/.json/.html) in the browser and saves their contents as
 * a document. Binary files (PDF/images/…) are rejected with an honest
 * error instead of a fake success.
 */
import { useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Search, FileText, UploadCloud, Plus, Trash2, RefreshCw } from '../shared/icons';
import { apiFetch } from '../../lib/apiClient';
import { useToast } from '../ui/Toast';

interface Doc {
  id: string;
  title: string;
  contactId: string | null;
  companyId: string | null;
  dealId: string | null;
  createdAt: string;
  updatedAt: string;
}

const TEXT_EXT = /\.(txt|md|markdown|csv|json|html?|log)$/i;
const MAX_BYTES = 1024 * 1024; // 1 MB of text per document

async function readJsonOrThrow(res: Response) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error || `Request failed (${res.status})`);
  return body;
}

export default function ContactDocumentsTab({ contactId }: { contactId: string }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [uploading, setUploading] = useState(false);

  const { data: docs = [], isLoading, isError, error } = useQuery<Doc[]>({
    queryKey: ['crm', 'documents', 'contact', contactId],
    queryFn: () => apiFetch(`/api/crm/documents?contactId=${contactId}`).then(readJsonOrThrow),
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['crm', 'documents'] });
    qc.invalidateQueries({ queryKey: ['crm', 'timeline'] });
  };

  const createDoc = useMutation({
    mutationFn: (payload: { title: string; content: string }) =>
      apiFetch('/api/crm/documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, contactId }),
      }).then(readJsonOrThrow),
    onSuccess: () => {
      invalidate();
      setShowForm(false);
      setTitle('');
      setContent('');
      toast('success', 'Document saved');
    },
    onError: (e: any) => toast('error', 'Could not save document', e?.message || 'Request failed'),
  });

  const deleteDoc = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/crm/documents/${id}`, { method: 'DELETE' }).then(readJsonOrThrow),
    onSuccess: () => { invalidate(); toast('success', 'Document deleted'); },
    onError: (e: any) => toast('error', 'Could not delete document', e?.message || 'Request failed'),
  });

  const handleFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true);
    let saved = 0;
    for (const file of Array.from(files)) {
      if (!TEXT_EXT.test(file.name) && !file.type.startsWith('text/')) {
        toast('error', `Can't upload ${file.name}`, 'Only text files (.txt, .md, .csv, .json, .html) are supported — binary file storage is not available yet.');
        continue;
      }
      if (file.size > MAX_BYTES) {
        toast('error', `Can't upload ${file.name}`, 'Text documents are limited to 1 MB.');
        continue;
      }
      try {
        const text = await file.text();
        await createDoc.mutateAsync({ title: file.name.replace(/\.[^.]+$/, ''), content: text });
        saved++;
      } catch {
        // createDoc.onError already toasted the real error.
      }
    }
    setUploading(false);
    if (fileRef.current) fileRef.current.value = '';
    if (saved) toast('success', `${saved} document${saved > 1 ? 's' : ''} uploaded`);
  };

  const filtered = docs.filter((d) => d.title.toLowerCase().includes(searchQuery.toLowerCase()));

  return (
    <div className="flex flex-col h-full min-h-[400px] bg-transparent">
      <input ref={fileRef} type="file" multiple accept=".txt,.md,.markdown,.csv,.json,.html,.htm,.log,text/*" className="hidden" onChange={(e) => handleFiles(e.target.files)} />
      <div className="space-y-3 mb-4 shrink-0">
        <div className="relative">
          <Search className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by document name"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-surface border border-border/50 rounded-[var(--radius-control)] pl-9 pr-3 py-1.5 text-[13px] text-text-main placeholder:text-text-muted focus:outline-none focus:border-[var(--primary)]"
          />
        </div>
        <div className="flex gap-2">
          <button onClick={() => setShowForm(!showForm)} className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] border-transparent text-[var(--text-main)] rounded-[var(--radius-control)] text-[12px] font-bold hover:opacity-90">
            <Plus className="w-3.5 h-3.5" /> New document
          </button>
          <button onClick={() => fileRef.current?.click()} disabled={uploading} className="flex items-center gap-1.5 px-3 py-1.5 bg-surface border border-border rounded-[var(--radius-control)] text-[12px] font-semibold text-text-main hover:bg-surface-hover disabled:opacity-50">
            {uploading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <UploadCloud className="w-3.5 h-3.5" />} Upload text file
          </button>
        </div>
        <p className="text-[11px] text-text-muted">Documents are text saved to this contact. Binary files (PDF, images) can't be stored yet.</p>
      </div>

      {showForm && (
        <div className="bg-bg border border-border rounded-[10px] p-4 space-y-3 mb-4">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Document title *"
            className="w-full bg-surface border border-border rounded-[var(--radius-control)] px-3 py-2 text-[13px] text-text-main focus:outline-none focus:border-[var(--primary)]" />
          <textarea value={content} onChange={(e) => setContent(e.target.value)} placeholder="Document content"
            className="w-full bg-surface border border-border rounded-[var(--radius-control)] px-3 py-2 text-[12px] text-text-main focus:outline-none focus:border-[var(--primary)] resize-none min-h-[90px]" />
          <div className="flex gap-2 justify-end">
            <button onClick={() => setShowForm(false)} className="px-3 py-1.5 text-[12px] font-semibold text-text-muted hover:text-text-main">Cancel</button>
            <button onClick={() => createDoc.mutate({ title: title.trim(), content })} disabled={!title.trim() || createDoc.isPending}
              className="px-4 py-1.5 bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] border-transparent text-[var(--text-main)] rounded-[var(--radius-control)] text-[12px] font-bold hover:opacity-90 disabled:opacity-50">
              {createDoc.isPending ? 'Saving…' : 'Save document'}
            </button>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="space-y-2">{[1, 2, 3].map((i) => <div key={i} className="skeleton h-10 rounded" />)}</div>
      ) : isError ? (
        <div className="p-4 text-[13px] text-[var(--ds-danger)] text-center">Couldn't load documents: {error instanceof Error ? error.message : 'Request failed'}</div>
      ) : filtered.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center my-auto min-h-[40vh]">
          <div className="w-10 h-10 bg-surface border border-border/50 rounded-[10px] flex items-center justify-center mb-4">
            <FileText className="w-5 h-5 text-text-main" />
          </div>
          <h3 className="text-[14px] font-bold text-text-main mb-1">{docs.length ? 'No matching documents' : 'No documents yet'}</h3>
          <p className="text-[13px] text-text-muted max-w-[240px] leading-relaxed">
            {docs.length ? 'Try a different search.' : 'Create a document or upload a text file to attach it to this contact.'}
          </p>
        </div>
      ) : (
        <div className="space-y-1.5">
          {filtered.map((d) => (
            <div key={d.id} className="flex items-center gap-3 p-3 bg-bg border border-border rounded-[8px] group hover:border-transparent transition-colors">
              <FileText className="w-4 h-4 text-text-muted shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-[13px] font-semibold text-text-main truncate">{d.title}</p>
                <p className="text-[11px] text-text-muted">Updated {new Date(d.updatedAt).toLocaleDateString()}</p>
              </div>
              <button onClick={() => deleteDoc.mutate(d.id)} title="Delete document"
                className="shrink-0 opacity-0 group-hover:opacity-100 transition-opacity text-text-muted hover:text-[var(--ds-danger)]">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
