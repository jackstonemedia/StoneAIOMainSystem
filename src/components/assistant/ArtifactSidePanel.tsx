import React, { useState } from 'react';
import {
  X, Copy, Check, Download, Edit3, Eye, Clock, RotateCcw,
  Send, FileText, Table, Mail, Layers
} from 'lucide-react';
import { MarkdownRenderer } from './MarkdownRenderer';
import type { ArtifactItem } from '../../pages/assistant/AssistantArtifactsPage';

interface ArtifactSidePanelProps {
  artifact: ArtifactItem | null;
  isOpen: boolean;
  onClose: () => void;
  onUpdateArtifact: (updated: ArtifactItem) => void;
  onAskChanges: (request: string) => void;
}

export function ArtifactSidePanel({
  artifact,
  isOpen,
  onClose,
  onUpdateArtifact,
  onAskChanges,
}: ArtifactSidePanelProps) {
  const [activeTab, setActiveTab] = useState<'preview' | 'edit' | 'versions'>('preview');
  const [editContent, setEditContent] = useState('');
  const [copied, setCopied] = useState(false);
  const [changePrompt, setChangePrompt] = useState('');

  // Sync draft content when artifact changes
  React.useEffect(() => {
    if (artifact) {
      setEditContent(artifact.content);
    }
  }, [artifact]);

  if (!isOpen || !artifact) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(artifact.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore
    }
  };

  const handleDownload = () => {
    const blob = new Blob([artifact.content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${artifact.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveEdit = () => {
    const newVersionNum = (artifact.version || 1) + 1;
    const newVersionEntry = {
      version: newVersionNum,
      content: editContent,
      createdAt: new Date().toISOString(),
    };
    const updated: ArtifactItem = {
      ...artifact,
      content: editContent,
      version: newVersionNum,
      versions: [...(artifact.versions || []), newVersionEntry],
      updatedAt: new Date().toISOString(),
    };
    onUpdateArtifact(updated);
    setActiveTab('preview');
  };

  const handleRestoreVersion = (verContent: string, verNum: number) => {
    const updated: ArtifactItem = {
      ...artifact,
      content: verContent,
      version: verNum,
      updatedAt: new Date().toISOString(),
    };
    onUpdateArtifact(updated);
    setEditContent(verContent);
    setActiveTab('preview');
  };

  const handleSendPrompt = (promptText?: string) => {
    const text = promptText || changePrompt;
    if (!text.trim()) return;
    onAskChanges(`Please update artifact "${artifact.title}": ${text.trim()}`);
    setChangePrompt('');
  };

  const getTypeIcon = (type: string) => {
    switch (type) {
      case 'table':
        return <Table className="w-3.5 h-3.5 text-[var(--accent-blue)]" />;
      case 'email':
        return <Mail className="w-3.5 h-3.5 text-[var(--ds-success)]" />;
      case 'proposal':
        return <FileText className="w-3.5 h-3.5 text-[var(--ds-warning)]" />;
      default:
        return <Layers className="w-3.5 h-3.5 text-text-main" />;
    }
  };

  return (
    <aside className="w-full md:w-[480px] lg:w-[540px] xl:w-[600px] h-full flex flex-col bg-surface border-l border-border text-text-main shrink-0 animate-in slide-in-from-right-4 duration-200 select-none  overflow-hidden">
      {/* Top Header */}
      <div className="p-3.5 border-b border-border flex items-center justify-between gap-3 bg-surface">
        <div className="flex items-center gap-2 min-w-0">
          <div className="p-1.5 rounded-[var(--radius-control)] bg-surface border border-border">
            {getTypeIcon(artifact.type)}
          </div>
          <div className="min-w-0">
            <h2 className="text-body font-semibold text-text-main truncate leading-tight">
              {artifact.title}
            </h2>
            <div className="flex items-center gap-1.5 text-caption text-text-muted mt-0.5">
              <span className="capitalize">{artifact.type}</span>
              <span>•</span>
              <span className="font-mono bg-surface-hover px-1.5 py-0.2 rounded text-caption ">
                v{artifact.version || 1}
              </span>
            </div>
          </div>
        </div>

        {/* Header Actions */}
        <div className="flex items-center gap-1 shrink-0">
          {/* Tab Selector */}
          <div className="flex items-center bg-surface p-0.5 rounded-[var(--radius-control)] border border-border mr-1">
            <button
              type="button"
              onClick={() => setActiveTab('preview')}
              aria-label="Preview"
              className={`px-2 py-1 rounded text-caption font-medium transition-colors cursor-pointer flex items-center gap-1 ${
                activeTab === 'preview' ? 'bg-surface-hover text-text-main ' : ' hover:text-text-main'
              }`}
            >
              <Eye className="w-3 h-3" />
              <span>Preview</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('edit')}
              aria-label="Edit"
              className={`px-2 py-1 rounded text-caption font-medium transition-colors cursor-pointer flex items-center gap-1 ${
                activeTab === 'edit' ? 'bg-surface-hover text-text-main ' : ' hover:text-text-main'
              }`}
            >
              <Edit3 className="w-3 h-3" />
              <span>Edit</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('versions')}
              aria-label="Versions"
              className={`px-2 py-1 rounded text-caption font-medium transition-colors cursor-pointer flex items-center gap-1 ${
                activeTab === 'versions' ? 'bg-surface-hover text-text-main ' : ' hover:text-text-main'
              }`}
            >
              <Clock className="w-3 h-3" />
              <span>History</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            aria-label="Copy artifact content"
            title="Copy content"
            className="p-1.5 rounded-[var(--radius-control)] hover:bg-surface-hover text-text-muted hover:text-text-main transition-colors cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[var(--ds-success)]" /> : <Copy className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={handleDownload}
            aria-label="Download markdown"
            title="Download markdown"
            className="p-1.5 rounded-[var(--radius-control)] hover:bg-surface-hover text-text-muted hover:text-text-main transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close artifact panel"
            className="p-1.5 rounded-[var(--radius-control)] hover:bg-surface-hover text-text-muted hover:text-text-main transition-colors cursor-pointer ml-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Content Viewport */}
      <div className="flex-1 overflow-y-auto p-4 md:p-5 select-text custom-scrollbar bg-surface">
        {activeTab === 'preview' && (
          <div className="max-w-none text-text-main">
            <MarkdownRenderer content={artifact.content} />
          </div>
        )}

        {activeTab === 'edit' && (
          <div className="flex flex-col h-full space-y-3">
            <textarea
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
              aria-label="Edit artifact content"
              rows={18}
              className="w-full flex-1 p-3.5 text-body font-mono leading-relaxed rounded-[var(--radius-panel)] bg-bg border border-border text-text-main outline-none focus:border-[var(--ds-focus-ring)] resize-none custom-scrollbar"
            />
            <div className="flex items-center justify-between pt-1">
              <span className="text-caption text-text-muted">
                Editing v{artifact.version || 1} • Saving will increment version
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditContent(artifact.content);
                    setActiveTab('preview');
                  }}
                  className="px-3 py-1.5 text-xs  hover:text-text-main transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveEdit}
                  className="px-3.5 py-1.5 text-xs font-medium rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:opacity-90 transition cursor-pointer "
                >
                  Save New Version
                </button>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'versions' && (
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider">
              Version History
            </h3>
            {(!artifact.versions || artifact.versions.length === 0) ? (
              <div className="p-4 rounded-[var(--radius-panel)] border border-border bg-surface text-xs text-text-muted text-center">
                This is initial version v1. Edits will appear here with history and rollback support.
              </div>
            ) : (
              artifact.versions.map((v) => (
                <div
                  key={v.version}
                  className={`p-3 rounded-[var(--radius-panel)] border transition-all ${
                    v.version === artifact.version
                      ? 'border-transparent bg-[var(--ds-selected)]'
                      : 'border-border bg-surface hover:border-border'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-text-main">
                        v{v.version}
                      </span>
                      {v.version === artifact.version && (
                        <span className="text-caption px-1.5 py-0.2 rounded bg-[var(--ds-selected)] text-text-main font-medium">
                          Active
                        </span>
                      )}
                    </div>
                    <span className="text-caption text-text-muted">
                      {new Date(v.createdAt).toLocaleDateString()} {new Date(v.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <p className="text-xs text-text-main line-clamp-2 font-mono">
                    {v.content.slice(0, 140)}...
                  </p>
                  {v.version !== artifact.version && (
                    <div className="mt-2.5 flex justify-end">
                      <button
                        type="button"
                        onClick={() => handleRestoreVersion(v.content, v.version)}
                        className="flex items-center gap-1 px-2.5 py-1 rounded bg-surface-hover  text-caption text-text-main transition-colors cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Restore this version</span>
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Footer: Ask AI for Changes */}
      <div className="p-3 border-t border-border bg-surface space-y-2 select-none">
        {/* Quick Revision Prompts */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          <button
            type="button"
            onClick={() => handleSendPrompt('Make this more concise and executive-focused')}
            className="px-2 py-1 rounded-full text-[10.5px] bg-surface   hover:text-text-main transition-colors whitespace-nowrap border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] cursor-pointer"
          >
            Shorter & Executive
          </button>
          <button
            type="button"
            onClick={() => handleSendPrompt('Add a detailed pricing/metrics table')}
            className="px-2 py-1 rounded-full text-[10.5px] bg-surface   hover:text-text-main transition-colors whitespace-nowrap border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] cursor-pointer"
          >
            Add Metrics Table
          </button>
          <button
            type="button"
            onClick={() => handleSendPrompt('Improve formatting and strengthen key points')}
            className="px-2 py-1 rounded-full text-[10.5px] bg-surface   hover:text-text-main transition-colors whitespace-nowrap border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] cursor-pointer"
          >
            Polish Tone
          </button>
        </div>

        {/* Prompt Input Box */}
        <div className="relative flex items-center">
          <input
            type="text"
            value={changePrompt}
            onChange={(e) => setChangePrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSendPrompt();
            }}
            placeholder="Ask AI to revise this artifact..."
            aria-label="Ask AI to revise this artifact"
            className="w-full pl-3 pr-9 py-2 rounded-[var(--radius-panel)] text-xs bg-surface border border-border text-text-main placeholder:text-text-muted outline-none focus:border-[var(--ds-focus-ring)] transition-colors"
          />
          <button
            type="button"
            onClick={() => handleSendPrompt()}
            disabled={!changePrompt.trim()}
            aria-label="Submit revision request"
            className={`absolute right-1.5 p-1 rounded-[var(--radius-control)] transition-colors cursor-pointer ${
              changePrompt.trim()
                ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:opacity-90'
                : 'text-text-muted cursor-not-allowed'
            }`}
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </aside>
  );
}
