import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Plus, Layers, FileText, Table, Mail,
  Sparkles, Download, Copy, Check, Trash2, Edit3,
  X
} from '../../components/shared/icons';
import { MarkdownRenderer } from '../../components/assistant/MarkdownRenderer';
import { PageFrame, Button, SearchInput, Tag } from '../../components/shared';

export type ArtifactType = 'document' | 'proposal' | 'email' | 'table' | 'research';

export interface ArtifactItem {
  id: string;
  title: string;
  type: ArtifactType;
  content: string;
  version: number;
  versions?: Array<{ version: number; content: string; createdAt: string }>;
  createdAt: string;
  updatedAt: string;
  conversationId?: string;
  tags?: string[];
}


const TYPE_CONFIG: Record<ArtifactType, { label: string; color: string; icon: any }> = {
  document: { label: 'Document', color: 'bg-[var(--primary-light)] text-[var(--accent-blue)] border-transparent', icon: FileText },
  proposal: { label: 'Proposal', color: 'bg-[var(--ds-success-bg)] text-[var(--ds-success)] border-transparent', icon: Sparkles },
  email: { label: 'Email Draft', color: 'bg-[var(--ds-warning-bg)] text-[var(--ds-warning)] border-transparent', icon: Mail },
  table: { label: 'Data Table', color: 'bg-[var(--primary-light)] text-[var(--accent-blue)] border-transparent', icon: Table },
  research: { label: 'Deep Research', color: 'bg-[var(--primary-light)] text-[var(--accent-blue)] border-transparent', icon: Layers },
};

export default function AssistantArtifactsPage() {
  const navigate = useNavigate();

  const [artifacts, setArtifacts] = useState<ArtifactItem[]>(() => {
    try {
      const saved = localStorage.getItem('assistant_artifacts');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Fallback
    }
    return [];
  });

  const [selectedArtifact, setSelectedArtifact] = useState<ArtifactItem | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [editContent, setEditContent] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedType, setSelectedType] = useState<ArtifactType | 'all'>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Sync to localStorage
  useEffect(() => {
    localStorage.setItem('assistant_artifacts', JSON.stringify(artifacts));
  }, [artifacts]);

  const filteredArtifacts = useMemo(() => {
    return artifacts.filter((item) => {
      if (selectedType !== 'all' && item.type !== selectedType) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchTitle = item.title.toLowerCase().includes(q);
        const matchContent = item.content.toLowerCase().includes(q);
        const matchTags = (item.tags || []).some((t) => t.toLowerCase().includes(q));
        return matchTitle || matchContent || matchTags;
      }
      return true;
    });
  }, [artifacts, selectedType, searchQuery]);

  const handleOpenArtifact = (art: ArtifactItem) => {
    setSelectedArtifact(art);
    setEditContent(art.content);
    setIsEditing(false);
  };

  const handleSaveEdit = () => {
    if (!selectedArtifact) return;
    const newVersion = selectedArtifact.version + 1;
    const nowIso = new Date().toISOString();
    const updated: ArtifactItem = {
      ...selectedArtifact,
      content: editContent,
      version: newVersion,
      updatedAt: nowIso,
      versions: [
        ...(selectedArtifact.versions || [
          {
            version: selectedArtifact.version,
            content: selectedArtifact.content,
            createdAt: selectedArtifact.createdAt,
          },
        ]),
        { version: newVersion, content: editContent, createdAt: nowIso },
      ],
    };

    setArtifacts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
    setSelectedArtifact(updated);
    setIsEditing(false);
  };

  const handleDeleteArtifact = (id: string) => {
    setArtifacts((prev) => prev.filter((a) => a.id !== id));
    if (selectedArtifact?.id === id) {
      setSelectedArtifact(null);
    }
  };

  const handleCopyContent = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleDownloadFile = (item: ArtifactItem) => {
    const ext = item.type === 'table' ? 'csv' : 'md';
    const blob = new Blob([item.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${ext}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleCreateArtifact = () => {
    const newArt: ArtifactItem = {
      id: `art-${Date.now()}`,
      title: 'Untitled Document',
      type: 'document',
      version: 1,
      content: '# Untitled Document\n\nStart drafting your content here...',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      tags: ['Draft'],
    };
    setArtifacts((prev) => [newArt, ...prev]);
    handleOpenArtifact(newArt);
    setIsEditing(true);
  };

  return (
    <PageFrame
      tabs={[{id:'all',label:`All (${artifacts.length})`},{id:'document',label:'Document'},{id:'proposal',label:'Proposal'},{id:'email',label:'Email'},{id:'table',label:'Table'},{id:'research',label:'Research'}]}
      activeTab={selectedType}
      onTabChange={(id)=>setSelectedType(id as ArtifactType | 'all')}
      count={`${artifacts.length} artifacts`}
      search={<SearchInput value={searchQuery} onChange={setSearchQuery} placeholder="Search artifacts" className="w-40 sm:w-56" />}
      mainAction={<Button variant="primary" onClick={handleCreateArtifact} icon={<Plus className="w-3.5 h-3.5" aria-hidden />}>Create Artifact</Button>}
      menuGroups={[{label:'Setup',items:[{id:'back',label:'Back to AI Agent',onSelect:()=>navigate('/assistant')}]}]}
    >
      <div className="flex-1 flex flex-col min-h-0 bg-bg text-text-main overflow-hidden select-none">
      {/* Main Content Area */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Column: Filter & List */}
        <div className={`flex flex-col h-full border-r border-border transition-all ${selectedArtifact ? 'w-[360px] md:w-[420px]' : 'w-full max-w-5xl mx-auto px-6 py-6'}`}>
          {/* Artifact Cards Scroll Area */}
          <div className="flex-1 overflow-y-auto p-4 space-y-2.5 custom-scrollbar">
            {filteredArtifacts.length === 0 ? (
              <div className="text-center py-12 text-text-muted">
                <Layers className="w-8 h-8 mx-auto mb-2 opacity-40" />
                <p className="text-xs font-medium">No artifacts found</p>
                <p className="text-caption opacity-70">Artifacts created during conversations appear here.</p>
              </div>
            ) : (
              filteredArtifacts.map((art) => {
                const conf = TYPE_CONFIG[art.type] || TYPE_CONFIG.document;
                const Icon = conf.icon;
                const isSelected = selectedArtifact?.id === art.id;

                return (
                  <div
                    key={art.id}
                    onClick={() => handleOpenArtifact(art)}
                    className={`group p-3.5 rounded-[var(--radius-panel)] border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-surface border-transparent '
                        : 'bg-surface border-border hover:border-border hover:bg-surface'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-caption font-medium border ${conf.color}`}>
                          <Icon className="w-3 h-3" />
                          <span>{conf.label}</span>
                        </span>
                        <span className="text-caption font-mono text-text-muted">v{art.version}</span>
                      </div>

                      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => handleCopyContent(art.id, art.content)}
                          title="Copy content"
                          className="p-1 rounded hover:bg-[var(--ds-button-bg)]/10 text-text-muted hover:text-text-main transition-colors"
                        >
                          {copiedId === art.id ? <Check className="w-3.5 h-3.5 text-[var(--ds-success)]" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadFile(art)}
                          title="Download file"
                          className="p-1 rounded hover:bg-[var(--ds-button-bg)]/10 text-text-muted hover:text-text-main transition-colors"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteArtifact(art.id)}
                          title="Delete artifact"
                          className="p-1 rounded hover:bg-[var(--ds-danger-bg)] text-text-muted hover:text-[var(--ds-danger)] transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <h3 className="text-xs font-semibold text-text-main truncate mb-1">{art.title}</h3>

                    {/* Preview line */}
                    <p className="text-caption text-text-muted line-clamp-2 leading-relaxed font-normal">
                      {art.content.replace(/[#*`|]/g, '').trim()}
                    </p>

                    {/* Footer Tags & Timestamp */}
                    <div className="flex items-center justify-between pt-2.5 mt-2 border-t border-border/60 text-caption text-text-muted">
                      <div className="flex items-center gap-1.5 truncate">
                        {(art.tags || []).map((tag, idx) => (
                          <Tag key={idx}>{tag}</Tag>
                        ))}
                      </div>
                      <span className="shrink-0">{new Date(art.updatedAt).toLocaleDateString()}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Column: Slide-Over Interactive Viewer & Editor */}
        {selectedArtifact && (
          <div className="flex-1 flex flex-col h-full bg-bg overflow-hidden animate-in fade-in slide-in-from-right-4">
            {/* Viewer Top Bar */}
            <div className="h-[var(--ds-topbar-h)] border-b border-[var(--border)] px-3 sm:px-4 flex items-center justify-between shrink-0 bg-[var(--ds-app)]">
              <div className="flex items-center gap-2 min-w-0">
                <span className={`px-2 py-0.5 rounded text-caption font-medium border ${TYPE_CONFIG[selectedArtifact.type].color}`}>
                  {TYPE_CONFIG[selectedArtifact.type].label}
                </span>
                <span className="text-xs font-semibold text-text-main truncate max-w-[280px]">
                  {selectedArtifact.title}
                </span>
                <span className="text-caption font-mono  px-1.5 py-0.5 rounded bg-surface">
                  v{selectedArtifact.version}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {/* Edit Toggle */}
                {isEditing ? (
                  <button
                    type="button"
                    onClick={handleSaveEdit}
                    className="flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-bg)] transition-colors  cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Save Version</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsEditing(true)}
                    className="flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] hover:bg-surface text-text-main transition-colors cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleCopyContent(selectedArtifact.id, selectedArtifact.content)}
                  title="Copy content"
                  className="p-1.5 rounded hover:bg-surface text-text-muted hover:text-text-main transition-colors"
                >
                  {copiedId === selectedArtifact.id ? <Check className="w-3.5 h-3.5 text-[var(--ds-success)]" /> : <Copy className="w-3.5 h-3.5" />}
                </button>

                <button
                  type="button"
                  onClick={() => handleDownloadFile(selectedArtifact)}
                  title="Export file"
                  className="p-1.5 rounded hover:bg-surface text-text-muted hover:text-text-main transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedArtifact(null)}
                  title="Close viewer"
                  className="p-1.5 rounded hover:bg-surface text-text-muted hover:text-text-main transition-colors ml-1"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Version Switcher Bar */}
            {selectedArtifact.versions && selectedArtifact.versions.length > 1 && (
              <div className="px-5 py-2 border-b border-border bg-bg flex items-center gap-2 text-xs">
                <span className="text-caption uppercase font-semibold text-text-muted tracking-wider">Version History:</span>
                <div className="flex items-center gap-1.5">
                  {selectedArtifact.versions.map((ver) => (
                    <button
                      key={ver.version}
                      type="button"
                      onClick={() => {
                        setEditContent(ver.content);
                        setSelectedArtifact({ ...selectedArtifact, content: ver.content, version: ver.version });
                      }}
                      className={`px-2 py-0.5 rounded text-caption font-mono transition-colors cursor-pointer ${
                        selectedArtifact.version === ver.version
                          ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] font-semibold'
                          : 'bg-surface  hover:text-text-main'
                      }`}
                    >
                      v{ver.version}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Editor or Markdown Body */}
            <div className="flex-1 overflow-y-auto p-6 custom-scrollbar select-text">
              {isEditing ? (
                <textarea
                  value={editContent}
                  onChange={(e) => setEditContent(e.target.value)}
                  className="w-full h-full bg-bg text-text-main font-mono text-xs p-4 rounded-[var(--radius-panel)] border border-border outline-none focus:border-[var(--ds-focus-ring)] resize-none leading-relaxed"
                />
              ) : (
                <div className="max-w-3xl mx-auto prose prose-sm text-text-main [--tw-prose-body:var(--text-main)] [--tw-prose-headings:var(--text-main)] [--tw-prose-bold:var(--text-main)] [--tw-prose-code:var(--text-main)] [--tw-prose-links:var(--accent-blue)] [--tw-prose-bullets:var(--text-muted)] [--tw-prose-counters:var(--text-muted)] [--tw-prose-quotes:var(--text-muted)] [--tw-prose-hr:var(--border)]">
                  <MarkdownRenderer content={selectedArtifact.content} />
                </div>
              )}
            </div>
          </div>
        )}
      </div>
      </div>
    </PageFrame>
  );
}
