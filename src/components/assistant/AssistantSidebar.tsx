import React, { useState, useRef, useEffect, KeyboardEvent } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Search, Pin, Trash2, Edit3, MoreHorizontal, Settings, Loader2, Folder,
  Brain, CalendarClock, ShieldCheck, ChevronDown, Check, Layers,
  Bot, Archive, SquarePen,
} from 'lucide-react';
import { assistantApi, type AssistantConversation, type AssistantProject } from '../../lib/api/assistant';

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
  /** Opens the agents library view in the page canvas. */
  onOpenLibrary?: () => void;
  libraryActive?: boolean;
}

export function AssistantSidebar({
  conversations,
  activeConversationId,
  streamingConversationId,
  onNewChat,
  onRenameChat,
  onTogglePin,
  onDeleteChat,
  searchQuery,
  setSearchQuery,
  onLoadMore,
  hasMore,
  mode,
  onModeChange,
  onOpenLibrary,
  libraryActive = false,
}: AssistantSidebarProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [deleteDialogId, setDeleteDialogId] = useState<string | null>(null);
  const [modeDropdownOpen, setModeDropdownOpen] = useState(false);
  const [showAllOlder, setShowAllOlder] = useState(false);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [archivedProjects, setArchivedProjects] = useState<AssistantProject[]>([]);
  const modeDropdownRef = useRef<HTMLDivElement>(null);
  const editInputRef = useRef<HTMLInputElement>(null);
  const deleteCancelBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (modeDropdownRef.current && !modeDropdownRef.current.contains(e.target as Node)) {
        setModeDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (deleteDialogId && deleteCancelBtnRef.current) deleteCancelBtnRef.current.focus();
  }, [deleteDialogId]);

  useEffect(() => {
    if (editingId && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editingId]);

  // Archived = archived agents/projects (the real archivedAt entity;
  // conversations have no archive state in the API).
  const loadArchived = () => {
    assistantApi.listProjects({ filter: 'archived' })
      .then((p) => setArchivedProjects(p.filter((x) => !!x.archivedAt)))
      .catch(() => setArchivedProjects([]));
  };
  useEffect(loadArchived, []);

  const restoreProject = async (project: AssistantProject) => {
    try {
      await assistantApi.updateProject(project.id, { archived: false });
      loadArchived();
    } catch { /* row stays; user can retry */ }
  };

  const handleStartRename = (convo: AssistantConversation) => {
    setEditingId(convo.id);
    setEditTitle(convo.title);
    setMenuOpenId(null);
  };

  const handleSaveRename = async () => {
    if (!editingId) return;
    const finalTitle = editTitle.trim();
    if (finalTitle && finalTitle.length <= 120) await onRenameChat(editingId, finalTitle);
    setEditingId(null);
  };

  const handleEditKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); handleSaveRename(); }
    else if (e.key === 'Escape') setEditingId(null);
  };

  const pinnedList = conversations.filter((c) => !!c.pinnedAt);
  const unpinnedList = conversations.filter((c) => !c.pinnedAt);
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const sevenDaysStart = todayStart - 7 * 86400000;
  const groups: Record<string, AssistantConversation[]> = { Today: [], 'Previous 7 days': [] };
  const olderList: AssistantConversation[] = [];
  for (const convo of unpinnedList) {
    const time = new Date(convo.updatedAt).getTime();
    if (time >= todayStart) groups.Today.push(convo);
    else if (time >= sevenDaysStart) groups['Previous 7 days'].push(convo);
    else olderList.push(convo);
  }

  const rowProps = (convo: AssistantConversation) => ({
    convo,
    isActive: convo.id === activeConversationId && !libraryActive,
    isStreaming: convo.id === streamingConversationId,
    isEditing: editingId === convo.id,
    editTitle,
    setEditTitle,
    onEditSave: handleSaveRename,
    onEditKeyDown: handleEditKeyDown,
    editInputRef,
    menuOpen: menuOpenId === convo.id,
    setMenuOpen: (open: boolean) => setMenuOpenId(open ? convo.id : null),
    onStartRename: () => handleStartRename(convo),
    onTogglePin: () => onTogglePin(convo.id, !!convo.pinnedAt),
    onOpenDelete: () => setDeleteDialogId(convo.id),
    onClick: () => navigate(`/assistant/c/${convo.id}`),
  });

  const navItem = (
    label: string,
    icon: React.ReactNode,
    onClick: () => void,
    active = false,
  ) => (
    <button type="button" onClick={onClick} className="ma-nav-item" data-active={active}>
      {icon}
      <span className="truncate">{label}</span>
    </button>
  );

  return (
    <aside className="ma-rail w-[240px] h-full flex flex-col shrink-0 select-none overflow-hidden">
      {/* New chat + search */}
      <div className="p-3 pb-2 space-y-2">
        <button
          type="button"
          onClick={onNewChat}
          className="ma-btn-primary w-full justify-center"
          style={{ padding: '8px 16px' }}
        >
          <SquarePen className="w-4 h-4" /> New chat
        </button>
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 ma-muted" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') setSearchQuery(''); }}
            placeholder="Search chats"
            aria-label="Search chats"
            className="ma-input w-full pl-8 pr-3 py-[7px]"
          />
        </div>
      </div>

      {/* Library + preserved destinations */}
      <div className="px-2 pb-2 space-y-0.5">
        {navItem('Agents library', <Bot className="w-4 h-4 shrink-0" />,
          () => (onOpenLibrary ? onOpenLibrary() : navigate('/assistant')), libraryActive)}
        {navItem('Projects', <Folder className="w-4 h-4 shrink-0" />,
          () => navigate('/assistant/projects'), location.pathname.startsWith('/assistant/projects'))}
        {navItem('Scheduled tasks', <CalendarClock className="w-4 h-4 shrink-0" />,
          () => navigate('/assistant/scheduled'), location.pathname.startsWith('/assistant/scheduled'))}
        {navItem('Activity & approvals', <ShieldCheck className="w-4 h-4 shrink-0" />,
          () => navigate('/assistant/activity'), location.pathname.startsWith('/assistant/activity'))}
        {navItem('Artifacts', <Layers className="w-4 h-4 shrink-0" />,
          () => navigate('/assistant/artifacts'), location.pathname.startsWith('/assistant/artifacts'))}
      </div>

      {/* History */}
      <div className="flex-1 overflow-y-auto ma-scroll px-2 py-1 space-y-3">
        {pinnedList.length > 0 && (
          <div>
            <div className="px-2.5 pb-1 text-[12px] ma-muted flex items-center gap-1.5">
              <Pin className="w-3 h-3" /> Pinned
            </div>
            <div className="space-y-0.5">
              {pinnedList.map((convo) => <ConversationRow key={convo.id} {...rowProps(convo)} />)}
            </div>
          </div>
        )}
        {Object.entries(groups).map(([groupTitle, list]) => list.length === 0 ? null : (
          <div key={groupTitle}>
            <div className="px-2.5 pb-1 text-[12px] ma-muted">{groupTitle}</div>
            <div className="space-y-0.5">
              {list.map((convo) => <ConversationRow key={convo.id} {...rowProps(convo)} />)}
            </div>
          </div>
        ))}
        {olderList.length > 0 && (
          <div>
            {showAllOlder ? (
              <>
                <div className="px-2.5 pb-1 text-[12px] ma-muted">Older</div>
                <div className="space-y-0.5">
                  {olderList.map((convo) => <ConversationRow key={convo.id} {...rowProps(convo)} />)}
                </div>
                <button type="button" onClick={() => setShowAllOlder(false)}
                  className="w-full text-center py-1.5 text-[12px] ma-muted hover:ma-text cursor-pointer">
                  Show fewer
                </button>
              </>
            ) : (
              <button type="button" onClick={() => setShowAllOlder(true)}
                className="ma-nav-item justify-between">
                <span>View all ({olderList.length} older)</span>
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
        {conversations.length === 0 && (
          <p className="px-2.5 py-2 text-[12px] ma-muted leading-relaxed">
            {searchQuery ? 'No chats match that search.' : 'No chats yet. Start one above.'}
          </p>
        )}
        {hasMore && (
          <button type="button" onClick={onLoadMore} className="ma-nav-item justify-center">
            Load more
          </button>
        )}

        {/* Archived agents/projects */}
        <div>
          <button
            type="button"
            className="ma-nav-item justify-between"
            aria-expanded={archivedOpen}
            onClick={() => { setArchivedOpen(!archivedOpen); if (!archivedOpen) loadArchived(); }}
          >
            <span className="flex items-center gap-2.5">
              <Archive className="w-4 h-4" /> Archived
              {archivedProjects.length > 0 && <span className="ma-muted text-[12px]">{archivedProjects.length}</span>}
            </span>
            <ChevronDown className="w-3.5 h-3.5" style={{ transform: archivedOpen ? 'rotate(180deg)' : undefined }} />
          </button>
          {archivedOpen && (
            <div className="space-y-0.5 mt-0.5">
              {archivedProjects.length === 0 ? (
                <p className="px-2.5 py-1.5 text-[12px] ma-muted">Nothing archived.</p>
              ) : archivedProjects.map((project) => (
                <div key={project.id} className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg group">
                  <span className="flex-1 truncate text-[13px] ma-secondary">{project.name}</span>
                  <button
                    type="button"
                    className="text-[12px] ma-muted opacity-0 group-hover:opacity-100 focus:opacity-100 cursor-pointer"
                    onClick={() => restoreProject(project)}
                  >
                    Restore
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bottom: access mode, memory, settings */}
      <div className="p-2 space-y-0.5" style={{ borderTop: '1px solid var(--ma-border)' }}>
        {mode && onModeChange && (
          <div ref={modeDropdownRef} className="relative">
            <button
              type="button"
              onClick={() => setModeDropdownOpen(!modeDropdownOpen)}
              className="ma-nav-item justify-between"
              aria-haspopup="menu"
              aria-expanded={modeDropdownOpen}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span className="truncate">
                  {mode === 'full' ? 'Full autonomy' : mode === 'draft' ? 'Draft mode' : 'Read-only'}
                </span>
              </span>
              <ChevronDown className="w-3.5 h-3.5" style={{ transform: modeDropdownOpen ? 'rotate(180deg)' : undefined }} />
            </button>
            {modeDropdownOpen && (
              <div className="ma-menu absolute bottom-full left-0 right-0 mb-1.5" role="menu" aria-label="Access mode">
                {([
                  { id: 'read_only', label: 'Read-only', desc: 'Looks things up, never changes records' },
                  { id: 'draft', label: 'Draft', desc: 'Asks before sending or changing' },
                  { id: 'full', label: 'Full autonomy', desc: 'Acts directly — approval gates still apply' },
                ] as const).map((m) => (
                  <button key={m.id} type="button" className="ma-menu-item"
                    onClick={() => { onModeChange(m.id); setModeDropdownOpen(false); }}>
                    <span className="flex-1">
                      <span className="ma-item-title block">{m.label}</span>
                      <span className="ma-item-desc block">{m.desc}</span>
                    </span>
                    {mode === m.id && <Check className="w-4 h-4 mt-0.5" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {navItem('Memory', <Brain className="w-4 h-4 shrink-0" />,
          () => navigate('/assistant/memory'), location.pathname.startsWith('/assistant/memory'))}
        {navItem('Settings', <Settings className="w-4 h-4 shrink-0" />,
          () => navigate('/assistant/settings'), location.pathname.startsWith('/assistant/settings'))}
      </div>

      {/* Delete confirmation — destructive actions always confirm */}
      {deleteDialogId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,.6)' }}>
          <div role="dialog" aria-modal="true" aria-labelledby="delete-dialog-title"
            className="ma-panel ma-modal w-full max-w-sm p-5" style={{ borderRadius: 16, background: 'var(--ma-raised)' }}>
            <h3 id="delete-dialog-title" className="text-[15px] font-semibold ma-text mb-2">Delete this chat?</h3>
            <p className="text-[13px] ma-secondary leading-relaxed mb-5">
              This permanently deletes the conversation and all its messages. This can’t be undone.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button ref={deleteCancelBtnRef} type="button" className="ma-btn-ghost"
                onClick={() => setDeleteDialogId(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="ma-btn-primary"
                onClick={async () => {
                  const idToDelete = deleteDialogId;
                  setDeleteDialogId(null);
                  await onDeleteChat(idToDelete);
                }}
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
  convo, isActive, isStreaming, isEditing, editTitle, setEditTitle,
  onEditSave, onEditKeyDown, editInputRef, menuOpen, setMenuOpen,
  onStartRename, onTogglePin, onOpenDelete, onClick,
}: ConversationRowProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    }
    if (menuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [menuOpen, setMenuOpen]);

  if (isEditing) {
    return (
      <div className="px-1 py-0.5">
        <input
          ref={editInputRef}
          type="text"
          maxLength={120}
          value={editTitle}
          onChange={(e) => setEditTitle(e.target.value)}
          onBlur={onEditSave}
          onKeyDown={onEditKeyDown}
          aria-label="Rename chat"
          className="ma-input w-full px-2.5 py-1.5"
          style={{ borderRadius: 8 }}
        />
      </div>
    );
  }

  return (
    <div
      className="group relative flex items-center justify-between px-2.5 py-[7px] rounded-lg cursor-pointer"
      data-active={isActive}
      style={isActive ? { background: 'var(--ma-selected)' } : undefined}
      onClick={onClick}
      onMouseEnter={(e) => { if (!isActive) e.currentTarget.style.background = 'var(--ma-hover)'; }}
      onMouseLeave={(e) => { if (!isActive) e.currentTarget.style.background = ''; }}
    >
      <div className="flex items-center gap-1.5 truncate pr-2 min-w-0">
        {isStreaming
          ? <Loader2 className="w-3.5 h-3.5 animate-spin ma-muted shrink-0" />
          : convo.pinnedAt
            ? <Pin className="w-3 h-3 ma-muted shrink-0" style={{ transform: 'rotate(45deg)' }} />
            : null}
        <span className={`truncate text-[13px] leading-tight ${isActive ? 'ma-text' : 'ma-secondary'}`}>
          {convo.title}
        </span>
      </div>
      <div ref={menuRef} className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          aria-label="Conversation options"
          onClick={() => setMenuOpen(!menuOpen)}
          className="ma-icon-btn"
          style={{ width: 22, height: 22, opacity: menuOpen ? 1 : undefined }}
        >
          <MoreHorizontal className="w-3.5 h-3.5" />
        </button>
        {menuOpen && (
          <div className="ma-menu absolute right-0 top-full mt-1 w-[168px]" role="menu">
            <button type="button" className="ma-menu-item" style={{ alignItems: 'center' }} onClick={onStartRename}>
              <Edit3 className="w-3.5 h-3.5" /> Rename
            </button>
            <button type="button" className="ma-menu-item" style={{ alignItems: 'center' }}
              onClick={() => { setMenuOpen(false); onTogglePin(); }}>
              <Pin className="w-3.5 h-3.5" /> {convo.pinnedAt ? 'Unpin' : 'Pin'}
            </button>
            <button type="button" className="ma-menu-item" style={{ alignItems: 'center' }}
              onClick={() => { setMenuOpen(false); onOpenDelete(); }}>
              <Trash2 className="w-3.5 h-3.5" /> Delete
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
