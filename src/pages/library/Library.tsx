/**
 * Library (2027-01-01) — Stone's documents + media home.
 * Replaces the old CRM Documents page (/crm/documents redirects here).
 * Written documents and uploaded files live under Documents; photos/video
 * live in the separate-but-connected Media Storage. Same CrmDocument /
 * StoredFile rows as before — nothing orphaned.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../../lib/apiClient';
import {
  Button, ConfirmDialog, EmptyState, LoadingState, Modal, SearchInput,
} from '../../components/shared';
import {
  ArrowLeft, Buildings, CaretDown, Check, ClockCounterClockwise, Copy, DownloadSimple,
  FileText, Folder, Link, MagnifyingGlass, Plus, ShareNetwork, Star, Tag, Trash,
  UploadSimple, Users, VideoCamera, X,
} from '../../components/shared/icons';
import { FileThumb, formatBytes, isImage, isVideo, useFileObjectUrl, type LibraryFile } from '../../components/library/MediaPicker';
import { LibraryEditor } from './LibraryEditor';

interface LibraryDoc {
  id: string;
  kind: 'doc' | 'file';
  title: string;
  content?: string;
  folderId: string | null;
  isFavorite: boolean;
  tags: string[];
  visibility: 'workspace' | 'private' | 'shared';
  sharedWith: string[];
  hasShareLink: boolean;
  contactId: string | null;
  companyId: string | null;
  dealId: string | null;
  createdAt: string;
  updatedAt: string;
  file: { id: string; fileName: string; mimeType: string; sizeBytes: number; contentUrl: string } | null;
}
interface FolderRow { id: string; name: string; kind: 'documents' | 'media' }
interface Usage {
  usedBytes: number; quotaBytes: number; percent: number; fileCount: number;
  alertLevel: 'ok' | 'warning' | 'full';
  storage: { available: boolean; driver: string; reason: string | null; maxFileBytes: number };
}
type View = 'documents' | 'media' | 'recent' | 'favorites' | `folder:${string}`;

const json = async (res: Response) => res.json();
const relDate = (iso: string) => {
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days}d ago`;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
};

export default function Library() {
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const view = (params.get('view') as View) || 'documents';
  const openDocId = params.get('doc');
  const [search, setSearch] = useState('');
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [uploadKind, setUploadKind] = useState<'document' | 'media' | null>(null);
  const [folderDialog, setFolderDialog] = useState<'documents' | 'media' | null>(null);
  const [previewFile, setPreviewFile] = useState<LibraryFile | null>(null);
  const [error, setError] = useState<string | null>(null);

  const setView = (v: View) => setParams((p) => { p.set('view', v); p.delete('doc'); return p; });
  const openDoc = (id: string | null) => setParams((p) => {
    if (id) p.set('doc', id); else p.delete('doc');
    return p;
  });

  const { data: docs = [], isLoading: docsLoading, isError: docsError, error: docsErr, refetch: refetchDocs } =
    useQuery<LibraryDoc[]>({
      queryKey: ['library', 'documents'],
      queryFn: () => apiFetch('/api/library/documents').then(json),
    });
  const { data: media = [], isLoading: mediaLoading } = useQuery<LibraryFile[]>({
    queryKey: ['library', 'media'],
    queryFn: () => apiFetch('/api/files?purpose=media').then(json),
  });
  const { data: folders = [] } = useQuery<FolderRow[]>({
    queryKey: ['library', 'folders'],
    queryFn: () => apiFetch('/api/library/folders').then(json),
  });
  const { data: usage } = useQuery<Usage>({
    queryKey: ['library', 'usage'],
    queryFn: () => apiFetch('/api/files/usage').then(json),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['library'] });
  };

  const createDoc = useMutation({
    mutationFn: async (folderId?: string) => apiFetch('/api/library/documents', {
      method: 'POST',
      body: JSON.stringify({ title: 'Untitled Document', content: '', folderId: folderId ?? null }),
    }).then(json),
    onSuccess: (doc: LibraryDoc) => { invalidate(); openDoc(doc.id); },
    onError: (e: Error) => setError(e.message),
  });

  const patchDoc = useMutation({
    mutationFn: async ({ id, ...data }: { id: string } & Record<string, unknown>) =>
      apiFetch(`/api/library/documents/${id}`, { method: 'PATCH', body: JSON.stringify(data) }).then(json),
    onSuccess: invalidate,
    onError: (e: Error) => setError(e.message),
  });
  const patchFile = useMutation({
    mutationFn: async ({ id, ...data }: { id: string } & Record<string, unknown>) =>
      apiFetch(`/api/files/${id}`, { method: 'PATCH', body: JSON.stringify(data) }).then(json),
    onSuccess: invalidate,
    onError: (e: Error) => setError(e.message),
  });
  const deleteDoc = useMutation({
    mutationFn: async (id: string) => apiFetch(`/api/library/documents/${id}`, { method: 'DELETE' }).then(json),
    onSuccess: () => { invalidate(); openDoc(null); },
    onError: (e: Error) => setError(e.message),
  });
  const deleteFile = useMutation({
    mutationFn: async (id: string) => apiFetch(`/api/files/${id}`, { method: 'DELETE' }).then(json),
    onSuccess: () => { invalidate(); setPreviewFile(null); },
    onError: (e: Error) => setError(e.message),
  });

  const activeFolder = view.startsWith('folder:') ? folders.find((f) => f.id === view.slice(7)) : undefined;
  const q = search.trim().toLowerCase();
  const matchDoc = (d: LibraryDoc) => !q || d.title.toLowerCase().includes(q) || d.tags.some((t) => t.toLowerCase().includes(q));
  const matchFile = (f: LibraryFile) => !q || f.fileName.toLowerCase().includes(q) || f.tags.some((t) => t.toLowerCase().includes(q));

  const shownDocs = useMemo(() => {
    let list = docs.filter(matchDoc);
    if (view === 'favorites') list = list.filter((d) => d.isFavorite);
    if (activeFolder?.kind === 'documents') list = list.filter((d) => d.folderId === activeFolder.id);
    if (view === 'media' || activeFolder?.kind === 'media') list = [];
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docs, view, q, activeFolder?.id]);
  const shownMedia = useMemo(() => {
    let list = media.filter(matchFile);
    if (view === 'favorites') list = list.filter((f) => f.isFavorite);
    if (activeFolder?.kind === 'media') list = list.filter((f) => f.folderId === activeFolder.id);
    if (view === 'documents' || activeFolder?.kind === 'documents') list = [];
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media, view, q, activeFolder?.id]);

  const viewTitle = view === 'documents' ? 'Documents'
    : view === 'media' ? 'Media Storage'
    : view === 'recent' ? 'Recent'
    : view === 'favorites' ? 'Favorites'
    : activeFolder?.name ?? 'Folder';

  const navItem = (v: View, label: string, icon: React.ReactNode) => (
    <button
      key={v}
      type="button"
      onClick={() => setView(v)}
      aria-current={view === v && !openDocId ? 'page' : undefined}
      className={`flex w-full items-center gap-2.5 rounded-[8px] px-2.5 py-[7px] text-[13.5px] text-left transition-colors ${
        view === v && !openDocId
          ? 'bg-[var(--surface-hover)] text-[var(--text-main)] font-medium'
          : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--surface-hover)]'
      }`}
    >
      {icon}
      <span className="truncate">{label}</span>
    </button>
  );

  return (
    <div className="flex h-full min-h-0 w-full bg-[var(--bg)] text-[var(--text-main)]">
      {/* Library page sidebar (#121212, subtle divider) */}
      <aside className="hidden md:flex w-[248px] shrink-0 flex-col border-r border-[var(--ds-page-sidebar-border)] bg-[var(--ds-page-sidebar)] px-3 py-4 min-h-0">
        <h1 className="px-2.5 text-[16px] font-semibold">Library</h1>
        <div className="relative mt-4">
          <button
            type="button"
            onClick={() => setNewMenuOpen((o) => !o)}
            className="flex w-full items-center gap-2 rounded-full border border-[var(--ds-border)] bg-[var(--ds-panel)] px-4 py-2 text-[13.5px] font-medium hover:bg-[var(--surface-hover)] transition-colors"
            aria-haspopup="menu"
            aria-expanded={newMenuOpen}
          >
            <Plus size={16} aria-hidden /> New
            <CaretDown size={14} className="ml-auto text-[var(--text-muted)]" aria-hidden />
          </button>
          {newMenuOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setNewMenuOpen(false)} />
              <div role="menu" className="absolute left-0 right-0 top-full z-20 mt-1.5 rounded-[12px] border border-[var(--ds-border)] bg-[var(--ds-panel)] p-1.5 shadow-xl">
                {[
                  { label: 'New Document', icon: <FileText size={16} aria-hidden />, run: () => createDoc.mutate(activeFolder?.kind === 'documents' ? activeFolder.id : undefined) },
                  { label: 'Upload Document', icon: <UploadSimple size={16} aria-hidden />, run: () => setUploadKind('document') },
                  { label: 'Upload Media', icon: <VideoCamera size={16} aria-hidden />, run: () => setUploadKind('media') },
                  { label: 'New Folder', icon: <Folder size={16} aria-hidden />, run: () => setFolderDialog(view === 'media' || activeFolder?.kind === 'media' ? 'media' : 'documents') },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    role="menuitem"
                    onClick={() => { setNewMenuOpen(false); item.run(); }}
                    className="flex w-full items-center gap-2.5 rounded-[8px] px-2.5 py-2 text-[13.5px] text-left hover:bg-[var(--surface-hover)]"
                  >
                    {item.icon} {item.label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <nav className="mt-4 flex flex-col gap-0.5" aria-label="Library">
          {navItem('documents', 'Documents', <FileText size={17} weight={view === 'documents' ? 'fill' : 'regular'} aria-hidden />)}
          {navItem('media', 'Media Storage', <VideoCamera size={17} weight={view === 'media' ? 'fill' : 'regular'} aria-hidden />)}
          {navItem('recent', 'Recent', <ClockCounterClockwise size={17} aria-hidden />)}
          {navItem('favorites', 'Favorites', <Star size={17} weight={view === 'favorites' ? 'fill' : 'regular'} aria-hidden />)}
        </nav>

        <div className="mt-6 flex items-center justify-between px-2.5">
          <span className="text-[12px] font-medium text-[var(--text-muted)]">Folders</span>
          <button
            type="button"
            aria-label="New folder"
            onClick={() => setFolderDialog(view === 'media' ? 'media' : 'documents')}
            className="text-[var(--text-muted)] hover:text-[var(--text-main)]"
          >
            <Plus size={14} aria-hidden />
          </button>
        </div>
        <div className="mt-1 flex flex-col gap-0.5 overflow-y-auto min-h-0">
          {folders.length === 0 ? (
            <p className="px-2.5 py-1 text-[12.5px] text-[var(--text-muted)]">No folders yet</p>
          ) : folders.map((f) => navItem(`folder:${f.id}`, f.name, <Folder size={16} aria-hidden />))}
        </div>

        {usage && (
          <div className="mt-auto pt-4 px-2.5">
            <div className="flex items-baseline justify-between text-[12px]">
              <span className="text-[var(--text-muted)]">Storage</span>
              <span className={usage.alertLevel === 'ok' ? 'text-[var(--text-muted)]' : 'text-[var(--accent-amber)]'}>
                {formatBytes(usage.usedBytes)} of {formatBytes(usage.quotaBytes)}
              </span>
            </div>
            <div className="mt-1.5 h-1 rounded-full bg-[var(--ds-panel)] overflow-hidden">
              <div
                className={`h-full rounded-full ${usage.alertLevel === 'ok' ? 'bg-[var(--text-muted)]' : 'bg-[var(--accent-amber)]'}`}
                style={{ width: `${Math.min(100, usage.percent)}%` }}
              />
            </div>
            {!usage.storage.available && (
              <p className="mt-2 text-[11.5px] leading-snug text-[var(--accent-amber)]">
                File uploads need storage setup — written documents still work.
              </p>
            )}
          </div>
        )}
      </aside>

      {/* Main */}
      <main className="flex-1 min-w-0 flex flex-col min-h-0">
        {error && (
          <div role="alert" className="shrink-0 border-b border-[var(--ds-page-sidebar-border)] px-5 py-2 text-[13px] text-[var(--accent-red)] flex items-center gap-2">
            <span className="flex-1">{error}</span>
            <button type="button" aria-label="Dismiss" onClick={() => setError(null)}><X size={14} aria-hidden /></button>
          </div>
        )}
        {openDocId ? (
          <DocumentPane
            docId={openDocId}
            folders={folders.filter((f) => f.kind === 'documents')}
            onBack={() => openDoc(null)}
            onPatch={(data) => patchDoc.mutate({ id: openDocId, ...data })}
            onDelete={() => deleteDoc.mutate(openDocId)}
            onError={setError}
          />
        ) : (
          <>
            <header className="shrink-0 flex items-center gap-3 px-5 py-4">
              <h2 className="text-[18px] font-semibold">{viewTitle}</h2>
              <span className="text-[12.5px] text-[var(--text-muted)]">
                {(shownDocs.length + shownMedia.length).toLocaleString()} item{shownDocs.length + shownMedia.length === 1 ? '' : 's'}
              </span>
              <div className="ml-auto flex items-center gap-2">
                <SearchInput value={search} onChange={setSearch} placeholder="Search" ariaLabel="Search Library" className="w-[200px]" />
                <Button
                  variant="primary"
                  icon={<Plus size={15} aria-hidden />}
                  loading={createDoc.isPending}
                  onClick={() => (view === 'media' ? setUploadKind('media') : createDoc.mutate(activeFolder?.kind === 'documents' ? activeFolder.id : undefined))}
                >
                  {view === 'media' ? 'Upload Media' : 'New Document'}
                </Button>
              </div>
            </header>

            {usage && !usage.storage.available && (
              <div className="mx-5 mb-3 shrink-0 rounded-[10px] border border-[var(--ds-border)] bg-[var(--ds-panel)] px-4 py-3 text-[13px]">
                <span className="font-medium">File storage isn&apos;t set up yet.</span>{' '}
                <span className="text-[var(--text-muted)]">
                  Written documents work now. Uploads (PDFs, photos, video) turn on once a storage bucket is connected — no files are faked or silently dropped in the meantime.
                </span>
              </div>
            )}

            <div className="flex-1 overflow-y-auto min-h-0 px-5 pb-8 flex flex-col">
              {docsLoading || mediaLoading ? (
                <LoadingState label="Loading Library…" />
              ) : docsError ? (
                <EmptyState
                  title="Couldn't load your Library"
                  description={docsErr instanceof Error ? docsErr.message : 'Request failed'}
                  action={<Button variant="secondary" onClick={() => refetchDocs()}>Retry</Button>}
                />
              ) : shownDocs.length === 0 && shownMedia.length === 0 ? (
                <EmptyState
                  title={q ? 'Nothing matches your search' : view === 'media' ? 'No media yet' : view === 'favorites' ? 'No favorites yet' : 'Nothing here yet'}
                  description={q
                    ? 'Try a different search.'
                    : view === 'media'
                      ? 'Upload photos and video for your business — they stay here, ready to insert into documents.'
                      : view === 'favorites'
                        ? 'Star a document or media file and it will show up here.'
                        : 'Write a document or upload a file to get started.'}
                  action={q ? (
                    <Button variant="secondary" onClick={() => setSearch('')}>Clear search</Button>
                  ) : (
                    <>
                      <Button variant="primary" icon={<Plus size={15} aria-hidden />} onClick={() => createDoc.mutate(undefined)}>New Document</Button>
                      <Button variant="secondary" icon={<UploadSimple size={15} aria-hidden />} onClick={() => setUploadKind(view === 'media' ? 'media' : 'document')}>
                        {view === 'media' ? 'Upload Media' : 'Upload Document'}
                      </Button>
                    </>
                  )}
                />
              ) : (
                <div className="flex w-full flex-col gap-8">
                  {shownDocs.length > 0 && (
                    <section>
                      {(view === 'recent' || view === 'favorites') && (
                        <h3 className="mb-2 text-[13px] font-medium text-[var(--text-muted)]">Documents</h3>
                      )}
                      <ul className="divide-y divide-[var(--ds-page-sidebar-border)] rounded-[12px] border border-[var(--ds-page-sidebar-border)] bg-[var(--ds-panel)] overflow-hidden">
                        {shownDocs.map((doc) => (
                          <li key={doc.id} className="group flex items-center gap-3 px-4 py-3 hover:bg-[var(--surface-hover)]">
                            <FileText size={18} className="shrink-0 text-[var(--text-muted)]" aria-hidden />
                            <button type="button" onClick={() => openDoc(doc.id)} className="min-w-0 flex-1 text-left">
                              <span className="block truncate text-[14px] font-medium">{doc.title || 'Untitled Document'}</span>
                              <span className="block truncate text-[12px] text-[var(--text-muted)]">
                                {doc.kind === 'file' && doc.file ? `${doc.file.fileName} · ${formatBytes(doc.file.sizeBytes)} · ` : ''}
                                Edited {relDate(doc.updatedAt)}
                                {doc.tags.length > 0 ? ` · ${doc.tags.join(', ')}` : ''}
                                {doc.hasShareLink ? ' · Link sharing on' : ''}
                              </span>
                            </button>
                            <button
                              type="button"
                              aria-label={doc.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
                              onClick={() => patchDoc.mutate({ id: doc.id, isFavorite: !doc.isFavorite })}
                              className={doc.isFavorite ? 'text-[var(--text-main)]' : 'text-[var(--text-muted)] opacity-0 group-hover:opacity-100 hover:text-[var(--text-main)]'}
                            >
                              <Star size={16} weight={doc.isFavorite ? 'fill' : 'regular'} aria-hidden />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                  {shownMedia.length > 0 && (
                    <section>
                      {(view === 'recent' || view === 'favorites') && (
                        <h3 className="mb-2 text-[13px] font-medium text-[var(--text-muted)]">Media Storage</h3>
                      )}
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                        {shownMedia.map((file) => (
                          <div key={file.id} className="group rounded-[12px] border border-[var(--ds-page-sidebar-border)] bg-[var(--ds-panel)] overflow-hidden">
                            <button type="button" onClick={() => setPreviewFile(file)} className="block w-full text-left">
                              <FileThumb file={file} className="w-full h-[132px]" />
                            </button>
                            <div className="flex items-center gap-1.5 px-2.5 py-2">
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-[12.5px] font-medium">{file.fileName}</p>
                                <p className="text-[11.5px] text-[var(--text-muted)]">{formatBytes(file.sizeBytes)} · {relDate(file.createdAt)}</p>
                              </div>
                              <button
                                type="button"
                                aria-label={file.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
                                onClick={() => patchFile.mutate({ id: file.id, isFavorite: !file.isFavorite })}
                                className={file.isFavorite ? 'text-[var(--text-main)]' : 'text-[var(--text-muted)] opacity-0 group-hover:opacity-100 hover:text-[var(--text-main)]'}
                              >
                                <Star size={15} weight={file.isFavorite ? 'fill' : 'regular'} aria-hidden />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </main>

      <UploadDialog
        kind={uploadKind}
        folderId={activeFolder?.id ?? null}
        storageAvailable={usage?.storage.available ?? true}
        storageReason={usage?.storage.reason ?? null}
        maxFileBytes={usage?.storage.maxFileBytes ?? 25 * 1024 * 1024}
        onClose={() => setUploadKind(null)}
        onDone={() => { setUploadKind(null); invalidate(); }}
        onError={setError}
      />
      <FolderDialog
        kind={folderDialog}
        onClose={() => setFolderDialog(null)}
        onDone={() => { setFolderDialog(null); invalidate(); }}
        onError={setError}
      />
      <MediaPreview
        file={previewFile}
        folders={folders.filter((f) => f.kind === 'media')}
        onClose={() => setPreviewFile(null)}
        onPatch={(data) => previewFile && patchFile.mutate({ id: previewFile.id, ...data })}
        onDelete={() => previewFile && deleteFile.mutate(previewFile.id)}
      />
    </div>
  );
}

// ── Upload dialog (centered) ─────────────────────────────────────────────────
function UploadDialog({
  kind, folderId, storageAvailable, storageReason, maxFileBytes, onClose, onDone, onError,
}: {
  kind: 'document' | 'media' | null;
  folderId: string | null;
  storageAvailable: boolean;
  storageReason: string | null;
  maxFileBytes: number;
  onClose: () => void;
  onDone: () => void;
  onError: (msg: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  if (!kind) return null;
  const isMedia = kind === 'media';
  const accept = isMedia
    ? 'image/png,image/jpeg,image/webp,image/gif,video/mp4,video/quicktime,video/webm'
    : '.pdf,.docx,.xlsx,.pptx,.txt,.csv,.md,image/png,image/jpeg,image/webp,image/gif';

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    setLocalError(null);
    try {
      for (const file of Array.from(files)) {
        if (file.size > maxFileBytes) {
          throw new Error(`${file.name} is too large (max ${formatBytes(maxFileBytes)}).`);
        }
        const params = new URLSearchParams({ purpose: kind, fileName: file.name });
        if (folderId) params.set('folderId', folderId);
        await apiFetch(`/api/files?${params}`, {
          method: 'POST',
          headers: { 'Content-Type': file.type || 'application/octet-stream' },
          body: file,
        });
      }
      onDone();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Upload failed';
      setLocalError(msg);
      onError(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open title={isMedia ? 'Upload Media' : 'Upload Document'} onClose={onClose} maxWidth={520}>
      {!storageAvailable ? (
        <div className="flex flex-col gap-3 text-[13.5px]">
          <p className="font-medium">File storage isn&apos;t set up yet.</p>
          <p className="text-[var(--text-muted)]">
            {storageReason || 'Connect a storage bucket to enable uploads.'} Written documents work now;
            uploads turn on as soon as the bucket is connected. Nothing is faked in the meantime.
          </p>
          <div className="flex justify-end"><Button variant="secondary" onClick={onClose}>Close</Button></div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            className="flex flex-col items-center justify-center gap-2 rounded-[12px] border border-dashed border-[var(--ds-border)] px-6 py-10 text-center hover:bg-[var(--surface-hover)] transition-colors disabled:opacity-60"
          >
            <UploadSimple size={26} className="text-[var(--text-muted)]" aria-hidden />
            <span className="text-[14px] font-medium">{busy ? 'Uploading…' : `Choose ${isMedia ? 'photos or video' : 'files'} to upload`}</span>
            <span className="text-[12.5px] text-[var(--text-muted)]">
              {isMedia ? 'PNG, JPG, WebP, GIF, MP4, MOV or WebM' : 'PDF, Word, Excel, PowerPoint, text or images'} · up to {formatBytes(maxFileBytes)} each
            </span>
          </button>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={accept}
            className="hidden"
            aria-label={isMedia ? 'Upload media files' : 'Upload document files'}
            onChange={(e) => { upload(e.target.files); e.target.value = ''; }}
          />
          {localError && <p role="alert" className="text-[13px] text-[var(--accent-red)]">{localError}</p>}
          <div className="flex justify-end"><Button variant="secondary" onClick={onClose}>Cancel</Button></div>
        </div>
      )}
    </Modal>
  );
}

function FolderDialog({
  kind, onClose, onDone, onError,
}: {
  kind: 'documents' | 'media' | null;
  onClose: () => void;
  onDone: () => void;
  onError: (msg: string) => void;
}) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  if (!kind) return null;
  const create = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await apiFetch('/api/library/folders', { method: 'POST', body: JSON.stringify({ name: name.trim(), kind }) });
      setName('');
      onDone();
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Could not create folder');
    } finally { setBusy(false); }
  };
  return (
    <Modal
      open
      title={kind === 'media' ? 'New Media Folder' : 'New Folder'}
      onClose={onClose}
      maxWidth={420}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} disabled={!name.trim()} onClick={create}>Create Folder</Button>
        </>
      )}
    >
      <label className="flex flex-col gap-1.5 text-[13px]">
        <span className="font-medium">Folder name</span>
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') create(); }}
          placeholder={kind === 'media' ? 'e.g. Job photos' : 'e.g. Contracts'}
          className="rounded-[8px] border border-[var(--ds-border)] bg-[var(--ds-panel)] px-3 py-2 text-[14px] outline-none focus:border-[var(--text-muted)]"
        />
      </label>
    </Modal>
  );
}

function MediaPreview({
  file, folders, onClose, onPatch, onDelete,
}: {
  file: LibraryFile | null;
  folders: FolderRow[];
  onClose: () => void;
  onPatch: (data: Record<string, unknown>) => void;
  onDelete: () => void;
}) {
  const url = useFileObjectUrl(file?.id ?? null, !!file && (isImage(file.mimeType) || isVideo(file.mimeType)));
  const [confirmDelete, setConfirmDelete] = useState(false);
  if (!file) return null;
  const download = async () => {
    const res = await apiFetch(`/api/files/${file.id}/content`);
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = file.fileName;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <>
      <Modal open title={file.fileName} onClose={onClose} maxWidth={760}>
        <div className="flex flex-col gap-3">
          {isImage(file.mimeType) && url && <img src={url} alt={file.fileName} className="max-h-[480px] w-full rounded-[10px] object-contain bg-[var(--ds-panel)]" />}
          {isVideo(file.mimeType) && url && <video src={url} controls className="max-h-[480px] w-full rounded-[10px] bg-black" />}
          <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-[var(--text-muted)]">
            <span>{formatBytes(file.sizeBytes)} · Added {relDate(file.createdAt)}</span>
            <span className="flex-1" />
            <label className="flex items-center gap-1.5">
              Folder
              <select
                value={file.folderId ?? ''}
                onChange={(e) => onPatch({ folderId: e.target.value || null })}
                className="rounded-[6px] border border-[var(--ds-border)] bg-[var(--ds-panel)] px-2 py-1 text-[12.5px] text-[var(--text-main)]"
              >
                <option value="">No folder</option>
                {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
            </label>
            <Button variant="secondary" icon={<Star size={14} weight={file.isFavorite ? 'fill' : 'regular'} aria-hidden />} onClick={() => onPatch({ isFavorite: !file.isFavorite })}>
              {file.isFavorite ? 'Favorited' : 'Favorite'}
            </Button>
            <Button variant="secondary" icon={<DownloadSimple size={14} aria-hidden />} onClick={download}>Download</Button>
            <Button variant="danger" icon={<Trash size={14} aria-hidden />} onClick={() => setConfirmDelete(true)}>Delete</Button>
          </div>
        </div>
      </Modal>
      <ConfirmDialog
        open={confirmDelete}
        title="Delete this media?"
        body={`"${file.fileName}" will be permanently deleted from Media Storage.`}
        confirmLabel="Delete"
        danger
        onConfirm={() => { setConfirmDelete(false); onDelete(); }}
        onCancel={() => setConfirmDelete(false)}
      />
    </>
  );
}

// ── Document pane (editor / uploaded-file view) ──────────────────────────────
function DocumentPane({
  docId, folders, onBack, onPatch, onDelete, onError,
}: {
  docId: string;
  folders: FolderRow[];
  onBack: () => void;
  onPatch: (data: Record<string, unknown>) => void;
  onDelete: () => void;
  onError: (msg: string) => void;
}) {
  const queryClient = useQueryClient();
  const { data: doc, isLoading, isError, error } = useQuery<LibraryDoc>({
    queryKey: ['library', 'document', docId],
    queryFn: () => apiFetch(`/api/library/documents/${docId}`).then(json),
  });
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  const [shareOpen, setShareOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [tagDraft, setTagDraft] = useState('');
  const loadedId = useRef<string | null>(null);
  const lastSaved = useRef<{ title: string; content: string } | null>(null);

  useEffect(() => {
    if (doc && loadedId.current !== doc.id) {
      loadedId.current = doc.id;
      lastSaved.current = { title: doc.title, content: doc.content || '' };
      setTitle(doc.title);
      setContent(doc.content || '');
    }
  }, [doc]);

  // Debounced autosave (title + content). Compared against what we last
  // saved/loaded — editor-normalized HTML can differ from stored markup,
  // and comparing against the query cache would save forever.
  useEffect(() => {
    if (!doc || loadedId.current !== doc.id || !lastSaved.current) return;
    if (title === lastSaved.current.title && content === lastSaved.current.content) return;
    setSaveState('saving');
    const timer = setTimeout(async () => {
      try {
        await apiFetch(`/api/library/documents/${doc.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ title, content }),
        });
        lastSaved.current = { title, content };
        setSaveState('saved');
        queryClient.invalidateQueries({ queryKey: ['library', 'documents'] });
      } catch (e) {
        setSaveState('error');
        onError(e instanceof Error ? `Couldn't save: ${e.message}` : "Couldn't save");
      }
    }, 900);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, content, doc?.id]);

  if (isLoading) return <LoadingState label="Loading document…" />;
  if (isError || !doc) {
    return (
      <EmptyState
        title="Couldn't load this document"
        description={error instanceof Error ? error.message : 'It may have been deleted or shared with someone else.'}
        action={<Button variant="secondary" onClick={onBack}>Back to Library</Button>}
      />
    );
  }

  const downloadFile = async () => {
    if (!doc.file) return;
    const res = await apiFetch(`/api/files/${doc.file.id}/content`);
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = doc.file.fileName;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="flex-1 overflow-y-auto min-h-0">
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-[var(--ds-page-sidebar-border)] bg-[var(--bg)] px-5 py-3">
        <button type="button" onClick={onBack} className="flex items-center gap-1.5 text-[13px] text-[var(--text-muted)] hover:text-[var(--text-main)]">
          <ArrowLeft size={15} aria-hidden /> Library
        </button>
        <span className="truncate text-[13.5px] font-medium">{title || 'Untitled Document'}</span>
        <span className="text-[12px] text-[var(--text-muted)]">
          {saveState === 'saving' ? 'Saving…' : saveState === 'error' ? 'Save failed' : 'Saved'}
        </span>
        <span className="flex-1" />
        <button
          type="button"
          aria-label={doc.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
          onClick={() => onPatch({ isFavorite: !doc.isFavorite })}
          className="text-[var(--text-muted)] hover:text-[var(--text-main)]"
        >
          <Star size={17} weight={doc.isFavorite ? 'fill' : 'regular'} aria-hidden />
        </button>
        <Button variant="secondary" icon={<Link size={14} aria-hidden />} onClick={() => setLinkOpen(true)}>Link</Button>
        <Button variant="secondary" icon={<ShareNetwork size={14} aria-hidden />} onClick={() => setShareOpen(true)}>Share</Button>
        <button
          type="button"
          aria-label="Delete document"
          onClick={() => setConfirmDelete(true)}
          className="text-[var(--text-muted)] hover:text-[var(--accent-red)]"
        >
          <Trash size={16} aria-hidden />
        </button>
      </header>

      <div className="mx-auto w-full max-w-[760px] px-6 py-10">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Untitled Document"
          aria-label="Document title"
          className="w-full bg-transparent text-[36px] font-bold leading-tight outline-none placeholder:text-[var(--text-muted)]"
        />
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {doc.tags.map((tag) => (
            <span key={tag} className="flex items-center gap-1 rounded-full bg-[var(--ds-panel)] border border-[var(--ds-page-sidebar-border)] px-2.5 py-1 text-[12px]">
              <Tag size={11} aria-hidden /> {tag}
              <button
                type="button"
                aria-label={`Remove tag ${tag}`}
                onClick={() => onPatch({ tags: doc.tags.filter((t) => t !== tag) })}
                className="text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                <X size={11} aria-hidden />
              </button>
            </span>
          ))}
          <input
            value={tagDraft}
            onChange={(e) => setTagDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && tagDraft.trim()) {
                onPatch({ tags: [...doc.tags, tagDraft.trim()] });
                setTagDraft('');
              }
            }}
            placeholder="+ Add tag"
            aria-label="Add tag"
            className="w-[110px] rounded-full border border-[var(--ds-page-sidebar-border)] bg-transparent px-2.5 py-1 text-[12px] outline-none placeholder:text-[var(--text-muted)]"
          />
          <label className="flex items-center gap-1.5 text-[12px] text-[var(--text-muted)]">
            <Folder size={13} aria-hidden />
            <select
              value={doc.folderId ?? ''}
              onChange={(e) => onPatch({ folderId: e.target.value || null })}
              aria-label="Document folder"
              className="rounded-full border border-[var(--ds-page-sidebar-border)] bg-transparent px-2 py-1 text-[12px] text-[var(--text-main)]"
            >
              <option value="">No folder</option>
              {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </label>
          {(doc.contactId || doc.companyId || doc.dealId) && (
            <span className="flex items-center gap-1 rounded-full bg-[var(--ds-panel)] border border-[var(--ds-page-sidebar-border)] px-2.5 py-1 text-[12px] text-[var(--text-muted)]">
              <Link size={11} aria-hidden /> Linked to {[doc.contactId && 'contact', doc.companyId && 'company', doc.dealId && 'deal'].filter(Boolean).join(', ')}
            </span>
          )}
        </div>

        {doc.kind === 'file' && doc.file ? (
          <div className="mt-10 flex flex-col items-center gap-3 rounded-[14px] border border-[var(--ds-page-sidebar-border)] bg-[var(--ds-panel)] px-6 py-12 text-center">
            <FileText size={40} className="text-[var(--text-muted)]" aria-hidden />
            <p className="text-[15px] font-medium">{doc.file.fileName}</p>
            <p className="text-[13px] text-[var(--text-muted)]">
              {formatBytes(doc.file.sizeBytes)} · Uploaded file — download it to view or edit in its own app.
            </p>
            {doc.file.mimeType === 'application/pdf' && <PdfPreview fileId={doc.file.id} />}
            <Button variant="primary" icon={<DownloadSimple size={15} aria-hidden />} onClick={downloadFile}>
              Download
            </Button>
          </div>
        ) : (
          <div className="mt-6">
            <LibraryEditor content={content} onChange={setContent} />
          </div>
        )}
      </div>

      <ShareDialog doc={doc} open={shareOpen} onClose={() => setShareOpen(false)} onPatch={onPatch} onError={onError} />
      <LinkDialog doc={doc} open={linkOpen} onClose={() => setLinkOpen(false)} onPatch={onPatch} />
      <ConfirmDialog
        open={confirmDelete}
        title="Delete this document?"
        body={`"${doc.title}" will be permanently deleted${doc.kind === 'file' ? ', including the uploaded file' : ''}.`}
        confirmLabel="Delete"
        danger
        onConfirm={() => { setConfirmDelete(false); onDelete(); }}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
}

function PdfPreview({ fileId }: { fileId: string }) {
  const url = useFileObjectUrl(fileId, true);
  if (!url) return null;
  return <iframe src={url} title="PDF preview" className="h-[520px] w-full rounded-[10px] border border-[var(--ds-page-sidebar-border)] bg-white" />;
}

// ── Share dialog ─────────────────────────────────────────────────────────────
function ShareDialog({
  doc, open, onClose, onPatch, onError,
}: {
  doc: LibraryDoc;
  open: boolean;
  onClose: () => void;
  onPatch: (data: Record<string, unknown>) => void;
  onError: (msg: string) => void;
}) {
  const queryClient = useQueryClient();
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const { data: team = [] } = useQuery<Array<{ userId: string; role: string }>>({
    queryKey: ['library', 'team'],
    queryFn: () => apiFetch('/api/library/team').then(json),
    enabled: open,
  });
  if (!open) return null;

  const createLink = async () => {
    setBusy(true);
    try {
      const res = await apiFetch(`/api/library/documents/${doc.id}/share-link`, { method: 'POST', body: '{}' }).then(json);
      setLink(`${window.location.origin}${res.path}`);
      queryClient.invalidateQueries({ queryKey: ['library'] });
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Could not create link');
    } finally { setBusy(false); }
  };
  const revokeLink = async () => {
    setBusy(true);
    try {
      await apiFetch(`/api/library/documents/${doc.id}/share-link`, { method: 'DELETE' });
      setLink(null);
      queryClient.invalidateQueries({ queryKey: ['library'] });
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Could not revoke link');
    } finally { setBusy(false); }
  };

  const visibilityOptions: Array<{ value: LibraryDoc['visibility']; label: string; hint: string }> = [
    { value: 'workspace', label: 'Everyone in workspace', hint: 'All teammates can view and edit' },
    { value: 'shared', label: 'Specific teammates', hint: 'Only people you pick below' },
    { value: 'private', label: 'Only me', hint: 'Hidden from teammates' },
  ];

  return (
    <Modal open title={`Share "${doc.title || 'Untitled Document'}"`} onClose={onClose} maxWidth={520}>
      <div className="flex flex-col gap-5">
        <section>
          <h3 className="mb-2 flex items-center gap-2 text-[13px] font-medium"><Users size={15} aria-hidden /> Teammates</h3>
          <div className="flex flex-col gap-1">
            {visibilityOptions.map((opt) => (
              <label key={opt.value} className="flex cursor-pointer items-start gap-2.5 rounded-[8px] px-2.5 py-2 hover:bg-[var(--surface-hover)]">
                <input
                  type="radio"
                  name="visibility"
                  checked={doc.visibility === opt.value}
                  onChange={() => onPatch({ visibility: opt.value })}
                  className="mt-0.5 accent-[var(--text-main)]"
                />
                <span>
                  <span className="block text-[13.5px] font-medium">{opt.label}</span>
                  <span className="block text-[12px] text-[var(--text-muted)]">{opt.hint}</span>
                </span>
              </label>
            ))}
          </div>
          {doc.visibility === 'shared' && (
            <div className="mt-2 flex flex-col gap-1 rounded-[8px] border border-[var(--ds-page-sidebar-border)] p-2">
              {team.length === 0 && <p className="px-1 text-[12.5px] text-[var(--text-muted)]">No teammates yet.</p>}
              {team.map((member) => {
                const checked = doc.sharedWith.includes(member.userId);
                return (
                  <label key={member.userId} className="flex cursor-pointer items-center gap-2.5 rounded-[6px] px-2 py-1.5 hover:bg-[var(--surface-hover)] text-[13px]">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => onPatch({
                        sharedWith: checked
                          ? doc.sharedWith.filter((u) => u !== member.userId)
                          : [...doc.sharedWith, member.userId],
                      })}
                      className="accent-[var(--text-main)]"
                    />
                    <span className="truncate flex-1">{member.userId}</span>
                    <span className="text-[11.5px] text-[var(--text-muted)]">{member.role}</span>
                  </label>
                );
              })}
            </div>
          )}
        </section>

        <section className="border-t border-[var(--ds-page-sidebar-border)] pt-4">
          <h3 className="mb-1 flex items-center gap-2 text-[13px] font-medium"><Link size={15} aria-hidden /> View-only link</h3>
          <p className="mb-3 text-[12.5px] text-[var(--text-muted)]">
            Anyone with the link can view (not edit) this document. Revoke it any time and it stops working immediately.
          </p>
          {link ? (
            <div className="flex items-center gap-2">
              <input readOnly value={link} aria-label="Share link" className="min-w-0 flex-1 rounded-[8px] border border-[var(--ds-border)] bg-[var(--ds-panel)] px-3 py-2 text-[12.5px] outline-none" />
              <Button
                variant="secondary"
                icon={copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
                onClick={async () => { await navigator.clipboard.writeText(link).catch(() => {}); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
              >
                {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
          ) : doc.hasShareLink ? (
            <p className="mb-3 text-[12.5px] text-[var(--text-muted)]">
              A view-only link is active. For security the link itself isn&apos;t shown again — create a new one to replace it, or revoke it.
            </p>
          ) : null}
          <div className="mt-3 flex gap-2">
            <Button variant="primary" loading={busy} onClick={createLink}>
              {doc.hasShareLink || link ? 'Create New Link' : 'Create View-Only Link'}
            </Button>
            {(doc.hasShareLink || link) && (
              <Button variant="danger" loading={busy} onClick={revokeLink}>Revoke Link</Button>
            )}
          </div>
        </section>
      </div>
    </Modal>
  );
}

// ── Link-to-record dialog ────────────────────────────────────────────────────
function LinkDialog({
  doc, open, onClose, onPatch,
}: {
  doc: LibraryDoc;
  open: boolean;
  onClose: () => void;
  onPatch: (data: Record<string, unknown>) => void;
}) {
  const [q, setQ] = useState('');
  const { data, isLoading } = useQuery<{
    contacts: Array<{ id: string; label: string; sub: string }>;
    companies: Array<{ id: string; label: string; sub: string }>;
    deals: Array<{ id: string; label: string; sub: string }>;
  }>({
    queryKey: ['library', 'records', q],
    queryFn: () => apiFetch(`/api/library/records?q=${encodeURIComponent(q)}`).then(json),
    enabled: open,
  });
  if (!open) return null;

  const section = (
    title: string,
    icon: React.ReactNode,
    items: Array<{ id: string; label: string; sub: string }>,
    key: 'contactId' | 'companyId' | 'dealId',
  ) => (
    <section key={key}>
      <h3 className="mb-1.5 flex items-center gap-2 text-[12.5px] font-medium text-[var(--text-muted)]">{icon} {title}</h3>
      {items.length === 0 ? (
        <p className="px-2 text-[12.5px] text-[var(--text-muted)]">No matches.</p>
      ) : items.map((item) => {
        const active = doc[key] === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => { onPatch({ [key]: active ? null : item.id }); }}
            className={`flex w-full items-center gap-2 rounded-[8px] px-2.5 py-2 text-left text-[13.5px] hover:bg-[var(--surface-hover)] ${active ? 'bg-[var(--surface-hover)] font-medium' : ''}`}
          >
            <span className="min-w-0 flex-1 truncate">{item.label}{item.sub ? <span className="text-[var(--text-muted)]"> · {item.sub}</span> : null}</span>
            {active && <Check size={15} aria-hidden />}
          </button>
        );
      })}
    </section>
  );

  return (
    <Modal open title="Link to a record" subtitle="Keep this document connected to the contact, company, or deal it belongs to." onClose={onClose} maxWidth={520}>
      <div className="flex flex-col gap-4">
        <div className="relative">
          <MagnifyingGlass size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search contacts, companies, deals…"
            aria-label="Search records"
            className="w-full rounded-[8px] border border-[var(--ds-border)] bg-[var(--ds-panel)] py-2 pl-9 pr-3 text-[13.5px] outline-none focus:border-[var(--text-muted)]"
          />
        </div>
        {isLoading ? <LoadingState label="Searching…" /> : data && (
          <div className="flex max-h-[380px] flex-col gap-4 overflow-y-auto">
            {section('Contacts', <Users size={14} aria-hidden />, data.contacts, 'contactId')}
            {section('Companies', <Buildings size={14} aria-hidden />, data.companies, 'companyId')}
            {section('Deals', <FileText size={14} aria-hidden />, data.deals, 'dealId')}
          </div>
        )}
        <div className="flex justify-end"><Button variant="primary" onClick={onClose}>Done</Button></div>
      </div>
    </Modal>
  );
}
