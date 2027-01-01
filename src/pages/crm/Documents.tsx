import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Plus, FileText, Trash2, X } from '../../components/shared/icons';
import { NotionEditor } from '../../components/editor/NotionEditor';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  LoadingState,
  PageFrame,
  SearchInput,
  TextField,
  type MenuGroup,
} from '../../components/shared';
import { apiFetch } from '../../lib/apiClient';

interface Document {
  id: string;
  title: string;
  type: string;
  content?: string;
  createdAt: string;
  updatedAt: string;
}

export default function Documents() {
  const queryClient = useQueryClient();
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState(() => new URLSearchParams(window.location.search).get('q') ?? '');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; title: string } | null>(null);

  // Fetch documents list
  const { data: documents = [], isLoading, isError, error: listError, refetch: refetchDocuments } = useQuery<Document[]>({
    queryKey: ['crm', 'documents'],
    queryFn: async () => {
      const res = await apiFetch('/api/crm/documents');
      return res.json();
    }
  });

  // Fetch single document content
  const {
    data: selectedDoc,
    isLoading: isDetailLoading,
    isError: isDetailError,
    error: detailError,
    refetch: refetchDetail,
  } = useQuery<Document | null>({
    queryKey: ['crm', 'documents', selectedDocId],
    queryFn: async () => {
      if (!selectedDocId) return null;
      const res = await apiFetch(`/api/crm/documents/${selectedDocId}`);
      return res.json();
    },
    enabled: !!selectedDocId
  });

  const createDoc = useMutation({
    mutationFn: async () => {
      const res = await apiFetch('/api/crm/documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Untitled Document', content: '' })
      });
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
      const res = await apiFetch(`/api/crm/documents/${data.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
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
      await apiFetch(`/api/crm/documents/${id}`, { method: 'DELETE' });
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

  const menuGroups: MenuGroup[] = [
    {
      label: 'Data',
      items: [
        {
          id: 'delete-document',
          label: 'Delete document',
          icon: <Trash2 className="w-4 h-4" aria-hidden />,
          danger: true,
          disabled: !selectedDocId,
          onSelect: () => {
            if (!selectedDocId) return;
            const doc = documents.find(d => d.id === selectedDocId);
            setDeleteTarget({ id: selectedDocId, title: localTitle || doc?.title || 'Untitled Document' });
          },
        },
        {
          id: 'clear-search',
          label: 'Clear search',
          icon: <X className="w-4 h-4" aria-hidden />,
          disabled: !searchQuery,
          onSelect: () => setSearchQuery(''),
        },
      ],
    },
  ];

  return (
    <PageFrame legacyHeader
      count={
        <>
          {documents.length.toLocaleString()}
          <span className="hidden sm:inline"> document{documents.length === 1 ? '' : 's'}</span>
        </>
      }
      search={
        <SearchInput
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder="Search"
          ariaLabel="Search Documents"
          className="w-[110px] sm:w-[220px]"
        />
      }
      mainAction={
        <Button
          variant="primary"
          icon={<Plus className="w-4 h-4" aria-hidden />}
          loading={createDoc.isPending}
          onClick={() => createDoc.mutate()}
        >
          <span className="hidden sm:inline">New Document</span>
          <span className="sm:hidden">New</span>
        </Button>
      }
      menuGroups={menuGroups}
      banner={
        saveError ? (
          <div
            role="alert"
            className="shrink-0 border-b border-[color-mix(in_srgb,var(--ds-danger)_40%,transparent)] bg-[var(--ds-danger-bg)] px-4 py-2 text-body text-[var(--ds-danger)]"
          >
            Couldn&apos;t save: {saveError}
          </div>
        ) : undefined
      }
    >
      <div className="flex-1 flex min-h-0 w-full bg-[var(--bg)]">
        {/* Document list — one pane at a time under md */}
        <div
          className={`${selectedDocId ? 'hidden md:flex' : 'flex'} w-full md:w-[280px] shrink-0 bg-[var(--bg)] md:border-r border-[var(--ds-page-sidebar-border)] flex-col min-h-0`}
        >
          <div className="flex-1 overflow-y-auto px-2 py-3 space-y-1 min-h-0">
            {isLoading ? (
              <LoadingState label="Loading documents…" />
            ) : isError ? (
              <EmptyState
                title="Couldn't load documents"
                description={listError instanceof Error ? listError.message : 'Request failed'}
                action={
                  <Button variant="secondary" onClick={() => refetchDocuments()}>
                    Retry
                  </Button>
                }
                className="h-full px-4"
              />
            ) : filteredDocs.length === 0 ? (
              searchQuery ? (
                <EmptyState
                  title="No documents match your search"
                  description="Try a different search."
                  action={
                    <Button variant="secondary" onClick={() => setSearchQuery('')}>
                      Clear search
                    </Button>
                  }
                  className="h-full px-4"
                />
              ) : (
                <EmptyState
                  title="No documents yet"
                  description="Documents you create will appear here."
                  action={
                    <Button
                      variant="primary"
                      icon={<Plus className="w-4 h-4" aria-hidden />}
                      loading={createDoc.isPending}
                      onClick={() => createDoc.mutate()}
                    >
                      New Document
                    </Button>
                  }
                  className="h-full px-4"
                />
              )
            ) : (
              filteredDocs.map(doc => {
                const selected = selectedDocId === doc.id;
                return (
                  <div key={doc.id} className="flex items-center gap-1">
                    <Button
                      variant="quiet"
                      aria-current={selected || undefined}
                      onClick={() => setSelectedDocId(doc.id)}
                      className={`flex-1 min-w-0 h-auto min-h-[var(--ds-control-h)] justify-start px-3 py-2 text-left ${
                        selected
                          ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] font-semibold'
                          : 'bg-transparent text-[var(--text-main)] hover:bg-[var(--surface-hover)]'
                      }`}
                    >
                      <FileText
                        className={`w-4 h-4 shrink-0 ${selected ? 'text-[var(--ds-button-text)]' : 'text-[var(--text-muted)]'}`}
                        aria-hidden
                      />
                      <span className="min-w-0 text-left">
                        <span className="block truncate">{doc.title || 'Untitled Document'}</span>
                        <span className="block text-caption font-normal text-[var(--text-muted)]">
                          {doc.updatedAt ? `Updated ${new Date(doc.updatedAt).toLocaleDateString()}` : ''}
                        </span>
                      </span>
                    </Button>
                    <Button
                      variant="quiet"
                      iconOnly
                      aria-label={`Delete ${doc.title || 'Untitled Document'}`}
                      title="Delete document"
                      onClick={() => setDeleteTarget({ id: doc.id, title: doc.title || 'Untitled Document' })}
                      className="bg-transparent text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--ds-danger)] focus-visible:text-[var(--ds-danger)]"
                      icon={<Trash2 className="w-4 h-4" aria-hidden />}
                    />
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Editor pane */}
        <div
          className={`${selectedDocId ? 'flex' : 'hidden md:flex'} flex-1 min-w-0 flex-col bg-[var(--bg)] min-h-0`}
        >
          {selectedDocId && (
            <div className="md:hidden shrink-0 px-3 pt-3">
              <Button
                variant="quiet"
                icon={<ArrowLeft className="w-4 h-4" aria-hidden />}
                onClick={() => setSelectedDocId(null)}
              >
                Back to documents
              </Button>
            </div>
          )}
          <div className="flex-1 overflow-y-auto min-h-0">
            {selectedDocId && isDetailError ? (
              <EmptyState
                title="Couldn't load this document"
                description={detailError instanceof Error ? detailError.message : 'Request failed'}
                action={
                  <Button variant="secondary" onClick={() => refetchDetail()}>
                    Retry
                  </Button>
                }
              />
            ) : selectedDocId && (isDetailLoading || !selectedDoc) ? (
              <LoadingState label="Loading document…" />
            ) : selectedDocId && selectedDoc ? (
              <div className="max-w-[900px] mx-auto py-8 md:py-12 px-5 sm:px-8 md:px-16 pb-32 min-h-full">
                <TextField
                  type="text"
                  value={localTitle}
                  onChange={e => setLocalTitle(e.target.value)}
                  placeholder="Document Title"
                  aria-label="Document title"
                  className="h-auto border-0 bg-transparent px-0 py-0 text-3xl font-bold text-[var(--text-main)] placeholder:text-[var(--text-muted)] mb-8 focus:border-transparent focus:shadow-none"
                />
                <div className="documents-editor-container">
                  <NotionEditor
                    content={localContent}
                    onChange={(html) => setLocalContent(html)}
                    placeholder="Start typing…"
                    minHeight="min-h-[500px]"
                  />
                </div>
              </div>
            ) : (
              <EmptyState
                title="Select a document or create a new one"
                description="Choose a document from the list, or use New Document above."
                className="h-full"
              />
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={!!deleteTarget}
        danger
        title="Delete this document?"
        body={
          deleteTarget
            ? `“${deleteTarget.title}” will be permanently deleted. This cannot be undone.`
            : ''
        }
        confirmLabel="Delete document"
        loading={deleteDoc.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget) return;
          deleteDoc.mutate(deleteTarget.id, {
            onSettled: () => setDeleteTarget(null),
          });
        }}
      />
    </PageFrame>
  );
}
