import React, { useState, useRef, useEffect, KeyboardEvent } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Search, Pin, Trash2, Edit3, MoreHorizontal,
  Settings, Loader2, Folder,
  Brain, CalendarClock, ShieldCheck, ChevronDown, Check,
  Layers
} from 'lucide-react';
import type { AssistantConversation } from '../../lib/api/assistant';

export type AccessMode = 'read_only' | 'draft' | 'full';

interface AssistantSidebarProps {
  mode?: AccessMode;
  onModeChange?: (mode: AccessMode) => void;
  conversations: AssistantConversation[];
  activeConversationId?: string;
  streamingConversationId?: string;
  onNewChat: () => void;
  onRenameChat: (id: string, newTitle: string) => Promise<void>;
  onTogglePin: (id: string, isPinned: boolean) => Promise<void>;
  onDeleteChat: (id: string) => Promise<void>;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  onLoadMore?: () => void;
  hasMore?: boolean;
}

export function AssistantSidebar({
  conversations,
  activeConversationId,
  streamingConversationId,

  onRenameChat,
  onTogglePin,
  onDeleteChat,
  searchQuery,
  setSearchQuery,
  onLoadMore,
  hasMore,
  mode,
  onModeChange,
}: AssistantSidebarProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [deleteDialogId, setDeleteDialogId] = useState<string | null>(null);
  const [modeDropdownOpen, setModeDropdownOpen] = useState(false);
  const [showAllOlder, setShowAllOlder] = useState(false);
  const modeDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (modeDropdownRef.current && !modeDropdownRef.current.contains(e.target as Node)) {
        setModeDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const editInputRef = useRef<HTMLInputElement>(null);
  const deleteCancelBtnRef = useRef<HTMLButtonElement>(null);

  // Focus delete dialog cancel button when modal opens
  useEffect(() => {
    if (deleteDialogId && deleteCancelBtnRef.current) {
      deleteCancelBtnRef.current.focus();
    }
  }, [deleteDialogId]);

  // Focus inline edit input
  useEffect(() => {
    if (editingId && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editingId]);

  // Start inline rename
  const handleStartRename = (convo: AssistantConversation) => {
    setEditingId(convo.id);
    setEditTitle(convo.title);
    setMenuOpenId(null);
  };

  // Submit rename
  const handleSaveRename = async () => {
    if (!editingId) return;
    const finalTitle = editTitle.trim();
    if (finalTitle && finalTitle.length <= 120) {
      await onRenameChat(editingId, finalTitle);
    }
    setEditingId(null);
  };

  const handleEditKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSaveRename();
    } else if (e.key === 'Escape') {
      setEditingId(null);
    }
  };

  // Group conversations
  const pinnedList = conversations.filter((c) => !!c.pinnedAt);
  const unpinnedList = conversations.filter((c) => !c.pinnedAt);

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const sevenDaysStart = todayStart - 7 * 86400000;

  // Split unpinned into Today and Previous 7 days only (Older is revealed via View All)
  const groups: Record<string, AssistantConversation[]> = {
    Today: [],
    'Previous 7 days': [],
  };
  const olderList: AssistantConversation[] = [];

  for (const convo of unpinnedList) {
    const time = new Date(convo.updatedAt).getTime();
    if (time >= todayStart) {
      groups.Today.push(convo);
    } else if (time >= sevenDaysStart) {
      groups['Previous 7 days'].push(convo);
    } else {
      olderList.push(convo);
    }
  }

  return (
    <aside className="w-[220px] md:w-[240px] h-full flex flex-col border-r border-[var(--sidebar-border)] bg-[var(--sidebar-bg)] shrink-0 select-none  overflow-hidden">
      {/* Top Header: Search Chats at the very top */}
      <div className="p-2.5 border-b border-border">
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-text-main" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setSearchQuery('');
            }}
            placeholder="Search chats..."
            aria-label="Search chats"
            className="w-full pl-8 pr-2.5 py-1.5 rounded-[var(--radius-control)] text-caption bg-bg text-text-main placeholder:text-text-muted border border-border outline-none focus:border-border transition-colors"
          />
        </div>
      </div>

      {/* Nav List: Projects, Scheduled Tasks, Activity & Approvals (Exactly 3 items) */}
      <div className="px-2 py-1.5 border-b border-border space-y-0.5 text-[11.5px]">
        <button
          type="button"
          onClick={() => navigate('/assistant/projects')}
          className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[var(--radius-control)] transition-colors text-left ${
            location.pathname.startsWith('/assistant/projects')
              ? 'bg-surface text-text-main font-semibold'
              : 'text-text-main hover:text-text-main hover:bg-surface'
          }`}
        >
          <Folder className="w-3.5 h-3.5 opacity-80" />
          <span>Projects</span>
        </button>
        <button
          type="button"
          onClick={() => navigate('/assistant/scheduled')}
          className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[var(--radius-control)] transition-colors text-left ${
            location.pathname.startsWith('/assistant/scheduled')
              ? 'bg-surface text-text-main font-semibold'
              : 'text-text-main hover:text-text-main hover:bg-surface'
          }`}
        >
          <CalendarClock className="w-3.5 h-3.5 opacity-80" />
          <span>Scheduled Tasks</span>
        </button>
        <button
          type="button"
          onClick={() => navigate('/assistant/activity')}
          className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[var(--radius-control)] transition-colors text-left ${
            location.pathname.startsWith('/assistant/activity')
              ? 'bg-surface text-text-main font-semibold'
              : 'text-text-main hover:text-text-main hover:bg-surface'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5 opacity-80" />
          <span>Activity & Approvals</span>
        </button>
        <button
          type="button"
          onClick={() => navigate('/assistant/artifacts')}
          className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[var(--radius-control)] transition-colors text-left ${
            location.pathname.startsWith('/assistant/artifacts')
              ? 'bg-surface text-text-main font-semibold'
              : 'text-text-main hover:text-text-main hover:bg-surface'
          }`}
        >
          <Layers className="w-3.5 h-3.5 opacity-80" />
          <span>Artifacts</span>
        </button>
      </div>
      {/* Conversations Scroll Area */}
      <div className="flex-1 overflow-y-auto px-2 py-2 space-y-2.5 custom-scrollbar text-xs">
        {/* Pinned Section */}
        {pinnedList.length > 0 && (
          <div>
            <div className="px-2 pb-0.5 pt-1 font-medium text-caption uppercase tracking-wider text-text-muted/60 flex items-center gap-1.5">
              <Pin className="w-2.5 h-2.5 text-text-main/70" />
              <span>Pinned</span>
            </div>
            <div className="space-y-0.5">
              {pinnedList.map((convo) => (
                <ConversationRow
                  key={convo.id}
                  convo={convo}
                  isActive={convo.id === activeConversationId}
                  isStreaming={convo.id === streamingConversationId}
                  isEditing={editingId === convo.id}
                  editTitle={editTitle}
                  setEditTitle={setEditTitle}
                  onEditSave={handleSaveRename}
                  onEditKeyDown={handleEditKeyDown}
                  editInputRef={editInputRef}
                  menuOpen={menuOpenId === convo.id}
                  setMenuOpen={(open) => setMenuOpenId(open ? convo.id : null)}
                  onStartRename={() => handleStartRename(convo)}
                  onTogglePin={() => onTogglePin(convo.id, true)}
                  onOpenDelete={() => setDeleteDialogId(convo.id)}
                  onClick={() => navigate(`/assistant/c/${convo.id}`)}
                />
              ))}
            </div>
          </div>
        )}

        {/* Recent Sections */}
        {Object.entries(groups).map(([groupTitle, list]) => {
          if (list.length === 0) return null;
          return (
            <div key={groupTitle}>
              <div className="px-2 pb-0.5 pt-1 font-medium text-caption uppercase tracking-wider text-text-muted/60">
                {groupTitle}
              </div>
              <div className="space-y-0.5">
                {list.map((convo) => (
                  <ConversationRow
                    key={convo.id}
                    convo={convo}
                    isActive={convo.id === activeConversationId}
                    isStreaming={convo.id === streamingConversationId}
                    isEditing={editingId === convo.id}
                    editTitle={editTitle}
                    setEditTitle={setEditTitle}
                    onEditSave={handleSaveRename}
                    onEditKeyDown={handleEditKeyDown}
                    editInputRef={editInputRef}
                    menuOpen={menuOpenId === convo.id}
                    setMenuOpen={(open) => setMenuOpenId(open ? convo.id : null)}
                    onStartRename={() => handleStartRename(convo)}
                    onTogglePin={() => onTogglePin(convo.id, false)}
                    onOpenDelete={() => setDeleteDialogId(convo.id)}
                    onClick={() => navigate(`/assistant/c/${convo.id}`)}
                  />
                ))}
              </div>
            </div>
          );
        })}

        {/* Older Chats - View All Expander */}
        {olderList.length > 0 && (
          <div className="pt-1.5 pb-2 px-1">
            {showAllOlder ? (
              <div className="space-y-0.5">
                <div className="px-2 pb-0.5 pt-1 font-medium text-caption uppercase tracking-wider text-text-muted/60">
                  Older
                </div>
                {olderList.map((convo) => (
                  <ConversationRow
                    key={convo.id}
                    convo={convo}
                    isActive={convo.id === activeConversationId}
                    isStreaming={convo.id === streamingConversationId}
                    isEditing={editingId === convo.id}
                    editTitle={editTitle}
                    setEditTitle={setEditTitle}
                    onEditSave={handleSaveRename}
                    onEditKeyDown={handleEditKeyDown}
                    editInputRef={editInputRef}
                    menuOpen={menuOpenId === convo.id}
                    setMenuOpen={(open) => setMenuOpenId(open ? convo.id : null)}
                    onStartRename={() => handleStartRename(convo)}
                    onTogglePin={() => onTogglePin(convo.id, false)}
                    onOpenDelete={() => setDeleteDialogId(convo.id)}
                    onClick={() => navigate(`/assistant/c/${convo.id}`)}
                  />
                ))}
                <button
                  type="button"
                  onClick={() => setShowAllOlder(false)}
                  className="w-full text-center py-1 text-caption text-text-main hover:text-text-main transition-colors cursor-pointer"
                >
                  Show fewer
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowAllOlder(true)}
                className="w-full flex items-center justify-between py-1.5 px-2.5 rounded-[var(--radius-control)] bg-surface hover:bg-surface text-caption text-text-main hover:text-text-main transition-colors cursor-pointer border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)]"
              >
                <span>View all ({olderList.length} older)</span>
                <ChevronDown className="w-3 h-3 text-text-main" />
              </button>
            )}
          </div>
        )}

        {hasMore && (
          <div className="pt-2 text-center">
            <button
              type="button"
              onClick={onLoadMore}
              className="text-xs text-text-main hover:underline px-2 py-1 font-medium"
            >
              Load more
            </button>
          </div>
        )}
      </div>

      {/* Bottom Hub Navigation: Mode Selector, Memory, Settings */}
      <div className="p-1.5 border-t border-border space-y-0.5">
        {/* Access Mode Selector Click-in */}
        {mode && onModeChange && (
          <div ref={modeDropdownRef} className="relative">
            <button
              type="button"
              onClick={() => setModeDropdownOpen(!modeDropdownOpen)}
              className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-[var(--radius-control)] text-caption font-medium text-text-main hover:text-text-main hover:bg-surface transition-colors"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    mode === 'full'
                      ? 'bg-[var(--ds-button-bg)]'
                      : mode === 'draft'
                      ? 'bg-[var(--accent-blue)]'
                      : 'bg-[var(--ds-button-bg)]'
                  }`}
                />
                <span className="truncate capitalize">{mode === 'full' ? 'Full Autonomy' : mode === 'draft' ? 'Draft Mode' : 'Read-Only'}</span>
              </div>
              <ChevronDown className={`w-3 h-3 text-text-main transition-transform ${modeDropdownOpen ? 'rotate-180' : ''}`} />
            </button>

            {modeDropdownOpen && (
              <div className="absolute bottom-full left-0 right-0 mb-1 rounded-[var(--radius-panel)] bg-surface border border-border  p-1 z-50 text-caption animate-in fade-in zoom-in-95">
                {(['read_only', 'draft', 'full'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      onModeChange(m);
                      setModeDropdownOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-[var(--radius-control)] text-left transition-colors ${
                      mode === m ? 'bg-surface text-text-main font-semibold' : 'text-text-main hover:text-text-main hover:bg-surface'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          m === 'full' ? 'bg-[var(--ds-button-bg)]' : m === 'draft' ? 'bg-[var(--accent-blue)]' : 'bg-[var(--ds-button-bg)]'
                        }`}
                      />
                      <span>{m === 'full' ? 'Full Autonomy' : m === 'draft' ? 'Draft' : 'Read-Only'}</span>
                    </div>
                    {mode === m && <Check className="w-3 h-3 text-text-main" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Memory Item */}
        <button
          type="button"
          onClick={() => navigate('/assistant/memory')}
          className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[var(--radius-control)] text-caption font-medium transition-colors ${
            location.pathname.startsWith('/assistant/memory')
              ? 'bg-surface text-text-main font-semibold'
              : 'text-text-main hover:text-text-main hover:bg-surface'
          }`}
        >
          <Brain className="w-3.5 h-3.5 opacity-80" />
          <span>Memory</span>
        </button>

        {/* Settings Item */}
        <button
          type="button"
          onClick={() => navigate('/assistant/settings')}
          className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[var(--radius-control)] text-caption font-medium transition-colors ${
            location.pathname.startsWith('/assistant/settings')
              ? 'bg-surface text-text-main font-semibold'
              : 'text-text-main hover:text-text-main hover:bg-surface'
          }`}
        >
          <Settings className="w-3.5 h-3.5 opacity-80" />
          <span>Settings</span>
        </button>
      </div>

      {/* Delete Confirmation Dialog (Spec Section 1.2) */}
      {deleteDialogId && (
        <div className="fixed inset-0 bg-[var(--ds-overlay)] z-50 flex items-center justify-center p-4 animate-in fade-in">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-dialog-title"
            className="w-full max-w-sm rounded-[var(--radius-panel)] bg-surface border border-border p-5  space-y-4"
          >
            <h3 id="delete-dialog-title" className="text-body-lg font-semibold text-text-main">
              Delete this chat?
            </h3>
            <p className="text-xs text-text-main leading-relaxed">
              This permanently deletes the conversation and all its messages. This can’t be undone.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                ref={deleteCancelBtnRef}
                type="button"
                onClick={() => setDeleteDialogId(null)}
                className="px-3.5 py-1.5 rounded-[var(--radius-control)] text-xs font-medium border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] text-text-main hover:text-text-main hover:bg-surface transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const idToDelete = deleteDialogId;
                  setDeleteDialogId(null);
                  await onDeleteChat(idToDelete);
                }}
                className="px-3.5 py-1.5 rounded-[var(--radius-control)] text-xs font-medium bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-bg)] transition-colors "
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}

interface ConversationRowProps {
  convo: AssistantConversation;
  isActive: boolean;
  isStreaming?: boolean;
  isEditing: boolean;
  editTitle: string;
  setEditTitle: (t: string) => void;
  onEditSave: () => void;
  onEditKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void;
  editInputRef: React.RefObject<HTMLInputElement | null>;
  menuOpen: boolean;
  setMenuOpen: (open: boolean) => void;
  onStartRename: () => void;
  onTogglePin: () => void;
  onOpenDelete: () => void;
  onClick: () => void;
}

function ConversationRow({
  convo,
  isActive,
  isStreaming,
  isEditing,
  editTitle,
  setEditTitle,
  onEditSave,
  onEditKeyDown,
  editInputRef,
  menuOpen,
  setMenuOpen,
  onStartRename,
  onTogglePin,
  onOpenDelete,
  onClick,
}: ConversationRowProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    if (menuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [menuOpen, setMenuOpen]);

  if (isEditing) {
    return (
      <div className="px-2 py-1">
        <input
          ref={editInputRef}
          type="text"
          maxLength={120}
          value={editTitle}
          onChange={(e) => setEditTitle(e.target.value)}
          onBlur={onEditSave}
          onKeyDown={onEditKeyDown}
          className="w-full px-2 py-1 text-xs rounded bg-bg border border-transparent text-text-main outline-none"
        />
      </div>
    );
  }

  return (
    <div
      className={`group relative flex items-center justify-between px-2 py-1.5 rounded-[var(--radius-control)] cursor-pointer transition-colors ${
        isActive
          ? 'bg-surface text-text-main font-medium border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] '
          : 'text-text-main hover:text-text-main hover:bg-surface border border-transparent'
      }`}
      onClick={onClick}
    >
      <div className="flex items-center gap-1.5 truncate pr-2">
        {isStreaming ? (
          <Loader2 className="w-3 h-3 animate-spin text-text-main shrink-0" />
        ) : convo.pinnedAt ? (
          <Pin className="w-2.5 h-2.5 text-text-muted/60 shrink-0 rotate-45" />
        ) : null}
        <span className="truncate text-[11.5px] leading-tight">{convo.title}</span>
      </div>

      <div
        ref={menuRef}
        className="relative shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          aria-label="Conversation options"
          onClick={() => setMenuOpen(!menuOpen)}
          className={`w-5 h-5 rounded flex items-center justify-center text-text-muted hover:text-text-main hover:bg-surface-hover transition-colors ${
            menuOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
          }`}
        >
          <MoreHorizontal className="w-3 h-3" />
        </button>

        {menuOpen && (
          <div className="absolute right-0 top-full mt-1 w-36 rounded-[var(--radius-panel)] bg-surface border border-border  p-1 z-50 animate-in fade-in zoom-in-95 text-xs">
            <button
              type="button"
              onClick={onStartRename}
              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[var(--radius-control)] hover:bg-surface text-left text-text-main hover:text-text-main"
            >
              <Edit3 className="w-3.5 h-3.5 opacity-70" />
              <span>Rename</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onTogglePin();
              }}
              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[var(--radius-control)] hover:bg-surface text-left text-text-main hover:text-text-main"
            >
              <Pin className="w-3.5 h-3.5 opacity-70" />
              <span>{convo.pinnedAt ? 'Unpin' : 'Pin'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onOpenDelete();
              }}
              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[var(--radius-control)] hover:bg-[var(--ds-danger-bg)] text-[var(--ds-danger)] text-left"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
