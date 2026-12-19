import React, { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, FileText, Search, Trash2 } from 'lucide-react';
import { NotionEditor } from '../../components/editor/NotionEditor';
import { HeaderPortal } from '../../components/layout/HeaderPortal';

interface Document {
  id: string;
  title: string;
  type: string;
  content?: string;
  createdAt: string;
  updatedAt: string;
}

async function throwOnError(res: Response) {
  if (res.ok) return res;
  const body = await res.json().catch(() => null);
  throw new Error(body?.error || res.statusText || `Request failed (${res.status})`);
}

export default function Documents() {
  const queryClient = useQueryClient();
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState(() => new URLSearchParams(window.location.search).get('q') ?? '');
  const [saveError, setSaveError] = useState<string | null>(null);

  // Fetch documents list
  const { data: documents = [], isLoading, isError, error: listError } = useQuery<Document[]>({
    queryKey: ['crm', 'documents'],
    queryFn: async () => {
      const res = await throwOnError(await fetch('/api/crm/documents'));
      return res.json();
    }
  });

  // Fetch single document content
  const { data: selectedDoc } = useQuery({
    queryKey: ['crm', 'documents', selectedDocId],
    queryFn: async () => {
      if (!selectedDocId) return null;
      const res = await throwOnError(await fetch(`/api/crm/documents/${selectedDocId}`));
      return res.json();
    },
    enabled: !!selectedDocId
  });

  const createDoc = useMutation({
    mutationFn: async () => {
      const res = await throwOnError(await fetch('/api/crm/documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Untitled Document', content: '' })
      }));
      return res.json();
    },
    onSuccess: (newDoc) => {
      setSaveError(null);
      if (!newDoc?.id) return;
      queryClient.invalidateQueries({ queryKey: ['crm', 'documents'] });
      setSelectedDocId(newDoc.id);
    },
    onError: (err: Error) => setSaveError(err.message)
  });

  const updateDoc = useMutation({
    mutationFn: async (data: { id: string; title: string; content: string }) => {
      const res = await throwOnError(await fetch(`/api/crm/documents/${data.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      }));
      return res.json();
    },
    onSuccess: () => {
      setSaveError(null);
      queryClient.invalidateQueries({ queryKey: ['crm', 'documents'] });
    },
    onError: (err: Error) => setSaveError(err.message)
  });

  const deleteDoc = useMutation({
    mutationFn: async (id: string) => {
      await throwOnError(await fetch(`/api/crm/documents/${id}`, { method: 'DELETE' }));
    },
    onSuccess: (_, deletedId) => {
      setSaveError(null);
      queryClient.invalidateQueries({ queryKey: ['crm', 'documents'] });
      if (selectedDocId === deletedId) setSelectedDocId(null);
    },
    onError: (err: Error) => setSaveError(err.message)
  });

  // Debounced auto-save for content
  const [localTitle, setLocalTitle] = useState('');
  const [localContent, setLocalContent] = useState('');

  useEffect(() => {
    if (selectedDoc) {
      setLocalTitle(selectedDoc.title);
      setLocalContent(selectedDoc.content || '');
    }
  }, [selectedDoc]);

  useEffect(() => {
    if (!selectedDocId) return;
    const timer = setTimeout(() => {
      if (localTitle !== selectedDoc?.title || localContent !== selectedDoc?.content) {
        updateDoc.mutate({ id: selectedDocId, title: localTitle, content: localContent });
      }
    }, 1000);
    return () => clearTimeout(timer);
  }, [localTitle, localContent, selectedDocId]);

  const filteredDocs = documents.filter(d => d.title.toLowerCase().includes(searchQuery.toLowerCase()));

  return (
    <div className="flex flex-col h-full w-full relative bg-bg overflow-hidden">
      {/* Frosted overlay */}
      

      {/* Top Header Portal matching CRM standard */}
      <HeaderPortal>
        <div className="flex items-center gap-3">
          <div className="relative shadow-sm rounded-full flex items-center mr-2">
            <Search className="w-4 h-4 absolute left-3 text-text-muted" />
            <input
              type="text"
              placeholder="Search documents..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="pl-9 pr-4 py-1.5 w-[220px] border border-border bg-surface-hover text-text-main rounded-full text-[13px] hover:border-primary/50 focus:outline-none focus:border-primary transition-all placeholder:text-text-muted"
            />
          </div>

          <button onClick={() => createDoc.mutate()} disabled={createDoc.isPending} className="btn-secondary">
            <Plus className="w-4 h-4" /> New Document
          </button>
        </div>
      </HeaderPortal>

      {/* Main 2-Panel Content inside Frosted Glass Panel */}
      <div className="flex-1 overflow-hidden w-full bg-bg relative z-10 flex min-h-0">
        {/* Sidebar */}
        <div className="w-[280px] flex-shrink-0 bg-surface/80 border-r border-border/60 flex flex-col h-full backdrop-blur-md">
          <div className="p-4 border-b border-border/50 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h2 className="text-[13px] font-bold text-text-main">All Documents</h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-surface-hover text-text-muted border border-border/40">
                {documents.length}
              </span>
            </div>
            <button 
              onClick={() => createDoc.mutate()}
              disabled={createDoc.isPending}
              className="p-1.5 hover:bg-surface-hover rounded-lg text-text-muted hover:text-text-main transition-colors"
              title="Create Document"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-2 py-3 space-y-1">
            {isLoading ? (
              <div className="p-4 text-[13px] text-text-muted text-center">Loading...</div>
            ) : isError ? (
              <div className="p-4 text-[13px] text-red-400 text-center">Couldn&apos;t load documents: {listError instanceof Error ? listError.message : 'Request failed'}</div>
            ) : filteredDocs.length === 0 ? (
              <div className="p-6 text-center">
                <p className="text-[13px] font-semibold text-text-main">{searchQuery ? 'No documents match your search' : 'No documents yet'}</p>
                <p className="mt-1 text-[12px] text-text-muted">{searchQuery ? 'Try a different search.' : 'Documents hold notes, proposals, and files you can link to contacts, companies, and deals.'}</p>
                {searchQuery ? (
                  <button onClick={() => setSearchQuery('')} className="btn-secondary mt-3">Clear search</button>
                ) : (
                  <button onClick={() => createDoc.mutate()} disabled={createDoc.isPending} className="btn-primary mt-3"><Plus className="w-4 h-4" /> New Document</button>
                )}
              </div>
            ) : (
              filteredDocs.map(doc => (
                <div 
                  key={doc.id}
                  onClick={() => setSelectedDocId(doc.id)}
                  className={`flex items-center justify-between group px-3 py-2.5 rounded-lg cursor-pointer text-[13px] transition-colors ${
                    selectedDocId === doc.id ? 'bg-primary/15 text-primary font-bold shadow-xs' : 'text-text-main hover:bg-surface-hover/70'
                  }`}
                >
                  <div className="flex items-center gap-2.5 truncate">
                    <FileText className={`w-4 h-4 flex-shrink-0 ${selectedDocId === doc.id ? 'text-primary' : 'text-text-muted'}`} />
                    <span className="truncate">{doc.title || 'Untitled Document'}</span>
                  </div>
                  <button 
                    onClick={(e) => {
                      e.stopPropagation();
                      if (confirm('Delete this document?')) deleteDoc.mutate(doc.id);
                    }}
                    className="opacity-0 group-hover:opacity-100 p-1 text-text-muted hover:text-red-400 transition-all rounded"
                    title="Delete document"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Main Canvas Editor */}
        <div className="flex-1 overflow-y-auto bg-surface/30 backdrop-blur-sm h-full">
          {saveError && (
            <div className="mx-6 mt-4 rounded-lg border border-red-400/40 bg-red-500/10 px-4 py-2 text-[13px] text-red-300">
              Couldn&apos;t save: {saveError}
            </div>
          )}
          {selectedDocId && selectedDoc ? (
            <div className="max-w-[900px] mx-auto py-12 px-8 md:px-16 pb-32 min-h-full">
              <input 
                type="text"
                value={localTitle}
                onChange={e => setLocalTitle(e.target.value)}
                placeholder="Document Title"
                className="w-full text-3xl font-bold bg-transparent border-0 outline-none focus:ring-0 text-text-main placeholder:text-text-muted/30 mb-8 p-0"
              />
              <div className="documents-editor-container">
                <NotionEditor 
                  content={localContent}
                  onChange={(html) => setLocalContent(html)}
                  placeholder="Press '/' for commands, or start typing..."
                  minHeight="min-h-[500px]"
                />
              </div>
            </div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-text-muted space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-surface flex items-center justify-center border border-border shadow-sm">
                <FileText className="w-8 h-8 text-text-muted/50" />
              </div>
              <p className="text-[14px] font-medium text-text-main">Select a document or create a new one</p>
              <button 
                onClick={() => createDoc.mutate()}
                className="btn-primary"
              >
                <Plus className="w-4 h-4" /> Create Document
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
