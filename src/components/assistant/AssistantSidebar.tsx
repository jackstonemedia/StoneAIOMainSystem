import React, { useState, useRef, useEffect, KeyboardEvent } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Search, Pin, Trash2, Edit3, MoreHorizontal, Settings, Loader2, Folder,
  Brain, CalendarClock, ShieldCheck, ChevronDown, Check, Layers,
  Archive, Plus,
} from 'lucide-react';
import { Funnel, SidebarSimple, SortAscending, Sparkle, Stack } from '@phosphor-icons/react';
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
  /** Hide icon (top-right of panel) collapses the agents panel. */
  onHide?: () => void;
}

type SortKind = 'recent' | 'title';
type GroupKind = 'flat' | 'date';
type FilterKind = 'all' | 'pinned';

/**
 * Agents panel, 1:1 from Jack's screenshots (1920x919): "Agents" title +
 * chevron, search + hide icons, dark +New pill, "Conversations" with
 * sort/group/filter icons, dot history rows, Agents/Archived pinned at
 * the bottom. Stone destinations (projects, scheduled, activity,
 * artifacts, memory, settings) live in the Agents chevron menu so no
 * feature is lost; access mode lives on the composer context ring.
 */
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
  onOpenLibrary,
  libraryActive = false,
  onHide,
}: AssistantSidebarProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [deleteDialogId, setDeleteDialogId] = useState<string | null>(null);
  const [titleMenuOpen, setTitleMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [sort, setSort] = useState<SortKind>('recent');
  const [group, setGroup] = useState<GroupKind>('flat');
  const [filter, setFilter] = useState<FilterKind>('all');
  const [openTool, setOpenTool] = useState<'sort' | 'group' | 'filter' | null>(null);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [archivedProjects, setArchivedProjects] = useState<AssistantProject[]>([]);
  const titleMenuRef = useRef<HTMLDivElement>(null);
  const toolsRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const editInputRef = useRef<HTMLInputElement>(null);
  const deleteCancelBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (titleMenuRef.current && !titleMenuRef.current.contains(e.target as Node)) setTitleMenuOpen(false);
      if (toolsRef.current && !toolsRef.current.contains(e.target as Node)) setOpenTool(null);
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

  useEffect(() => {
    if (searchOpen && searchInputRef.current) searchInputRef.current.focus();
  }, [searchOpen]);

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

  const visible = conversations
    .filter((c) => filter === 'all' || !!c.pinnedAt)
    .slice()
    .sort((a, b) => sort === 'title'
      ? a.title.localeCompare(b.title)
      : new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const sevenDaysStart = todayStart - 7 * 86400000;
  const dateGroups: Array<[string, AssistantConversation[]]> = [
    ['Pinned', visible.filter((c) => !!c.pinnedAt)],
    ['Today', visible.filter((c) => !c.pinnedAt && new Date(c.updatedAt).getTime() >= todayStart)],
    ['Previous 7 days', visible.filter((c) => !c.pinnedAt && new Date(c.updatedAt).getTime() >= sevenDaysStart && new Date(c.updatedAt).getTime() < todayStart)],
    ['Older', visible.filter((c) => !c.pinnedAt && new Date(c.updatedAt).getTime() < sevenDaysStart)],
  ];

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

  const destinations: Array<{ label: string; icon: React.ReactNode; onClick: () => void; active?: boolean }> = [
    { label: 'Agents', icon: <Sparkle size={16} aria-hidden />, onClick: () => (onOpenLibrary ? onOpenLibrary() : navigate('/assistant')), active: libraryActive },
    { label: 'Projects', icon: <Folder className="w-4 h-4" />, onClick: () => navigate('/assistant/projects'), active: location.pathname.startsWith('/assistant/projects') },
    { label: 'Scheduled tasks', icon: <CalendarClock className="w-4 h-4" />, onClick: () => navigate('/assistant/scheduled'), active: location.pathname.startsWith('/assistant/scheduled') },
    { label: 'Activity & approvals', icon: <ShieldCheck className="w-4 h-4" />, onClick: () => navigate('/assistant/activity'), active: location.pathname.startsWith('/assistant/activity') },
    { label: 'Artifacts', icon: <Layers className="w-4 h-4" />, onClick: () => navigate('/assistant/artifacts'), active: location.pathname.startsWith('/assistant/artifacts') },
    { label: 'Memory', icon: <Brain className="w-4 h-4" />, onClick: () => navigate('/assistant/memory'), active: location.pathname.startsWith('/assistant/memory') },
    { label: 'Settings', icon: <Settings className="w-4 h-4" />, onClick: () => navigate('/assistant/settings'), active: location.pathname.startsWith('/assistant/settings') },
  ];

  const toolMenu = (
    kind: 'sort' | 'group' | 'filter',
    label: string,
    icon: React.ReactNode,
    options: Array<{ id: string; label: string; selected: boolean; onPick: () => void }>,
  ) => (
    <span className="relative">
      <button
        type="button" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={openTool === kind}
        className="ma-icon-btn" style={{ width: 22, height: 24 }}
        onClick={() => setOpenTool(openTool === kind ? null : kind)}
      >
        {icon}
      </button>
      {openTool === kind && (
        <span className="ma-menu absolute right-0 top-full mt-1 w-[180px] block" role="menu" aria-label={label}>
          {options.map((o) => (
            <button key={o.id} type="button" className="ma-menu-item" style={{ alignItems: 'center' }}
              onClick={() => { o.onPick(); setOpenTool(null); }}>
              <span className="flex-1">{o.label}</span>
              {o.selected && <Check className="w-3.5 h-3.5" />}
            </button>
          ))}
        </span>
      )}
    </span>
  );

  return (
    <aside className="ma-agents-panel w-[225px] h-full flex flex-col shrink-0 select-none overflow-hidden">
      {/* Title row: Agents chevron · search · hide. Audit: header sat
          10px low — 42px row lifts the title 10px; the 10px above New
          below keeps New/Conversations where they measured correct. */}
      <div className="h-[42px] px-3 flex items-center gap-1 shrink-0">
        <div ref={titleMenuRef} className="relative flex-1 min-w-0">
          <button
            type="button" aria-haspopup="menu" aria-expanded={titleMenuOpen}
            className="flex h-7 items-center gap-1 text-[14px] font-semibold leading-none ma-text cursor-pointer"
            onClick={() => setTitleMenuOpen(!titleMenuOpen)}
          >
            Agents
            <ChevronDown className="w-3.5 h-3.5 ma-muted" />
          </button>
          {titleMenuOpen && (
            <div className="ma-menu absolute left-0 top-full mt-1 w-[220px]" role="menu" aria-label="Agent destinations">
              {destinations.map((d) => (
                <button key={d.label} type="button" className="ma-menu-item" style={{ alignItems: 'center' }}
                  onClick={() => { setTitleMenuOpen(false); d.onClick(); }}>
                  {d.icon}
                  <span className="flex-1">{d.label}</span>
                  {d.active && <Check className="w-3.5 h-3.5" />}
                </button>
              ))}
            </div>
          )}
        </div>
        <button
          type="button" aria-label="Search chats" title="Search chats"
          className="ma-icon-btn" style={{ width: 28, height: 28 }}
          onClick={() => { if (searchOpen) { setSearchOpen(false); setSearchQuery(''); } else setSearchOpen(true); }}
        >
          <Search className="w-4 h-4" />
        </button>
        {onHide && (
          <button
            type="button" aria-label="Hide agents panel" title="Hide panel"
            className="ma-icon-btn" style={{ width: 28, height: 28 }}
            onClick={onHide}
          >
            <SidebarSimple size={16} aria-hidden />
          </button>
        )}
      </div>

      {/* Dark +New pill */}
      <div className="px-2 pt-[10px] shrink-0">
        <button
          type="button" onClick={onNewChat}
          className="ma-new-pill w-full flex items-center gap-1.5 px-3 text-[13.5px] font-medium cursor-pointer"
        >
          <Plus className="w-4 h-4" /> New
        </button>
        {(searchOpen || searchQuery) && (
          <div className="relative mt-2">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 ma-muted" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Escape') { setSearchQuery(''); setSearchOpen(false); } }}
              placeholder="Search chats"
              aria-label="Search chats"
              className="ma-input w-full pl-8 pr-3 py-[7px]"
            />
          </div>
        )}
      </div>

      {/* Conversations + sort/group/filter */}
      <div ref={toolsRef} className="pl-3.5 pr-[18px] pt-4 pb-2 flex items-center shrink-0">
        <span className="flex-1 text-[12.5px] ma-secondary">Conversations</span>
        {toolMenu('sort', 'Sort conversations', <SortAscending size={14} aria-hidden />, [
          { id: 'recent', label: 'Most recent', selected: sort === 'recent', onPick: () => setSort('recent') },
          { id: 'title', label: 'Title A–Z', selected: sort === 'title', onPick: () => setSort('title') },
        ])}
        {toolMenu('group', 'Group conversations', <Stack size={14} aria-hidden />, [
          { id: 'flat', label: 'No grouping', selected: group === 'flat', onPick: () => setGroup('flat') },
          { id: 'date', label: 'Group by date', selected: group === 'date', onPick: () => setGroup('date') },
        ])}
        {toolMenu('filter', 'Filter conversations', <Funnel size={14} aria-hidden />, [
          { id: 'all', label: 'All conversations', selected: filter === 'all', onPick: () => setFilter('all') },
          { id: 'pinned', label: 'Pinned only', selected: filter === 'pinned', onPick: () => setFilter('pinned') },
        ])}
      </div>

      {/* History */}
      <div className="flex-1 overflow-y-auto ma-scroll px-2 pb-2">
        {group === 'flat' ? (
          <div className="space-y-0.5">
            {visible.map((convo) => <ConversationRow key={convo.id} {...rowProps(convo)} />)}
          </div>
        ) : (
          dateGroups.map(([title, list]) => list.length === 0 ? null : (
            <div key={title} className="mb-2">
              <div className="px-2.5 pb-1 text-[12px] ma-muted">{title}</div>
              <div className="space-y-0.5">
                {list.map((convo) => <ConversationRow key={convo.id} {...rowProps(convo)} />)}
              </div>
            </div>
          ))
        )}
        {visible.length === 0 && (
          <p className="px-2.5 py-2 text-[12px] ma-muted leading-relaxed">
            {searchQuery ? 'No chats match that search.' : filter === 'pinned' ? 'No pinned chats yet.' : 'No chats yet. Start one above.'}
          </p>
        )}
        {hasMore && (
          <button type="button" onClick={onLoadMore} className="ma-nav-item justify-center">
            Load more
          </button>
        )}
      </div>

      {/* Bottom: Agents / Archived */}
      <div className="shrink-0 px-2 pt-[13px] pb-[23px]" style={{ borderTop: '1px solid var(--ds-page-sidebar-border, #383838)' }}>
        {archivedOpen && (
          <div className="space-y-0.5 mb-1 max-h-[180px] overflow-y-auto ma-scroll">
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
        <button
          type="button" className="ma-nav-item" data-active={libraryActive}
          onClick={() => (onOpenLibrary ? onOpenLibrary() : navigate('/assistant'))}
        >
          <Sparkle size={16} className="shrink-0" aria-hidden />
          <span className="truncate">Agents</span>
        </button>
        <button
          type="button" className="ma-nav-item" aria-expanded={archivedOpen}
          onClick={() => { setArchivedOpen(!archivedOpen); if (!archivedOpen) loadArchived(); }}
        >
          <Archive className="w-4 h-4 shrink-0" />
          <span className="truncate flex-1 text-left">Archived</span>
          {archivedProjects.length > 0 && <span className="ma-muted text-[12px]">{archivedProjects.length}</span>}
        </button>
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
      className="ma-history-row group relative flex items-center px-3.5 cursor-pointer"
      data-active={isActive}
      onClick={onClick}
    >
      <span className="flex items-center gap-2.5 truncate pr-1 min-w-0 flex-1">
        {isStreaming
          ? <Loader2 className="w-3 h-3 animate-spin ma-muted shrink-0" />
          : (
            <span
              aria-hidden="true" className="shrink-0 rounded-full"
              style={{
                width: 7, height: 7,
                background: isActive ? '#fff' : 'transparent',
                border: isActive ? '1px solid #fff' : '1px solid #5a5a5a',
              }}
            />
          )}
        <span className={`truncate text-[14px] leading-tight ${isActive ? 'ma-text font-medium' : 'ma-secondary'}`}>
          {convo.title}
        </span>
        {convo.pinnedAt && <Pin className="w-3 h-3 ma-muted shrink-0" style={{ transform: 'rotate(45deg)' }} />}
      </span>
      <div ref={menuRef} className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          aria-label="Conversation options"
          onClick={() => setMenuOpen(!menuOpen)}
          className={`ma-icon-btn ${menuOpen ? '' : 'opacity-0 group-hover:opacity-100 focus:opacity-100'}`}
          style={{ width: 22, height: 22 }}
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
