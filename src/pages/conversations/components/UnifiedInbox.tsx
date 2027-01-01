/**
 * Inbox — Macro-standard 1:1 surface, Stone identity (no Macro assets).
 * Page-local dark neutrals (macro-inbox.css): #0E0E0E/#121212/#171717/
 * #1F1F1F, border #262626, text #FFF, secondary #E8E8E8, muted #A3A3A3,
 * white primary, radius 8/12/24/full. Motion: menu 120ms, modal 160ms,
 * hover 100ms, ease-out, no bounce.
 *
 * Live path preserved exactly: /conversations → this component over BOTH
 * conversation stores; a thread's `source` decides where reply/mark-read/
 * assign/snooze/archive goes. AI draft lands in the composer — Send on
 * visible text is the exact approval; nothing auto-sends.
 *
 * Layout matches Jack's Macro screenshots (2026-12-30): Email title +
 * chevron + hide, dark +New, Accounts card with Connect another
 * account, Inbox/Favorites/Drafts/Sent/Scheduled/Reminders, Library
 * All mail/Archived/Shared/Spam/Trash, Saved views create card;
 * header title + Focus/Signal/Noise segmented (Inbox only) with
 * filter / reading-pane / +New / search circles on the right; rows
 * unread dot, type icon, sender ~180px, subject + snippet, date,
 * date groups (today unlabelled). Stone identity only.
 *
 * Texts is Twilio-ready design/data-model only: Email chevron +
 * +New menu + compose preview with a real segment counter. No Twilio
 * account, no spend, no live SMS — the send control is disabled with
 * the reason on screen. Favorites/saved views/drafts are device-local
 * until a server model exists; Scheduled/Spam/Trash say plainly what
 * is not connected. Focus/Signal/Noise is a stated rule over real
 * fields (macroInboxModel.classifyThread), not an invented AI score.
 *
 * Keys: J/K move, X select (bulk pill), Cmd/Ctrl+K command palette
 * (context-first), R reply, F forward, E done, H snooze, L label,
 * A AI draft, / search, Esc closes search/palette.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive, ArchiveRestore, ArrowLeft, Check, CheckSquare,
  ChevronDown, ChevronRight, Clock, Command, FileText, FolderOpen, Globe,
  Image as ImageIcon, Link2, Mail, MessageCircle, MessageSquare,
  PanelLeft, PanelRight, Paperclip, PenLine, Plus, Reply, Search, Send, ShieldAlert,
  Sparkles, Star, Tag as TagIcon, X,
} from 'lucide-react';
import {
  Archive as PhArchive, Bell as PhBell, Clock as PhClock, EnvelopeSimple as PhEnvelope, FileText as PhFileText, Funnel as PhFunnel,
  MagnifyingGlass as PhSearch, PaperPlaneTilt as PhSent, Plus as PhPlus,
  Prohibit as PhSpam, Star as PhStar, Trash as PhTrash, Tray as PhTray,
  Users as PhUsers,
} from '@phosphor-icons/react';
import { useUser } from '@clerk/react';
import {
  Button, Menu, SidePanel, TextAreaField, TextField, useToast, type MenuGroup,
} from '../../../components/shared';
import { apiFetch } from '../../../lib/apiClient';
import { getSelectedWorkspaceId } from '../../../lib/workspaceSelection';
import { loadDraft, saveDraft, clearDraft, type DraftScope } from '../../../lib/inboxDrafts';
import { unifiedInboxApi, type UnifiedMessage, type UnifiedSource, type UnifiedThread } from '../../../lib/api/unified-inbox';
import { conversationsApi } from '../../../lib/api/conversations';
import { crmApi } from '../../../lib/api/crm';
import { useChannelConnections } from '../../../hooks/useConversations';
import { useConnectGmail } from '../../../hooks/useConnectGmail';
import { useConversationsCtx } from '../context/ConversationsContext';
import InboxContextPanel, { type ContextAction } from './InboxContextPanel';
import MacroCompose, { type ComposeInit } from './MacroCompose';
import MacroCommandPalette, { type PaletteGroup } from './MacroCommandPalette';
import {
  dateGroupLabel, extractLibrary, inFolder, inSegment, matchesSavedView,
  parseSavedViews, parseStringSet, rowDateLabel, threadKey, toggleStarred,
  UNCONNECTED_FOLDERS,
  type ChannelChip, type InboxSegment, type MacroFolder, type SavedView,
} from './macroInboxModel';
import { InitialsDisc, clockLabel, dayLabel } from './inboxShared';
import './macro-inbox.css';

type View = 'all' | 'unassigned' | 'mine' | 'unread' | 'snoozed' | 'archived';
const SEGMENTS: { id: InboxSegment; label: string }[] = [
  { id: 'focus', label: 'Focus' },
  { id: 'signal', label: 'Signal' },
  { id: 'noise', label: 'Noise' },
];
const FOLDER_LABELS: Record<MacroFolder, string> = {
  inbox: 'Inbox', favorites: 'Favorites', drafts: 'Drafts', sent: 'Sent',
  scheduled: 'Scheduled', reminders: 'Reminders', all: 'All', archived: 'Archived',
  shared: 'Shared', spam: 'Spam', trash: 'Trash', texts: 'Texts',
};
const MAIN_FOLDERS: { id: MacroFolder; label: string }[] = [
  { id: 'inbox', label: 'Inbox' },
  { id: 'favorites', label: 'Favorites' },
  { id: 'drafts', label: 'Drafts' },
  { id: 'sent', label: 'Sent' },
  { id: 'scheduled', label: 'Scheduled' },
  { id: 'reminders', label: 'Reminders' },
];
const LIBRARY_FOLDERS: { id: MacroFolder; label: string }[] = [
  { id: 'all', label: 'All mail' },
  { id: 'archived', label: 'Archived' },
  { id: 'shared', label: 'Shared' },
  { id: 'spam', label: 'Spam' },
  { id: 'trash', label: 'Trash' },
];

function ChannelIcon({ channel }: { channel: string }) {
  const cls = 'h-3.5 w-3.5 shrink-0';
  if (channel === 'live_chat') return <Globe className={cls} aria-hidden />;
  if (channel === 'sms') return <MessageSquare className={cls} aria-hidden />;
  if (channel === 'email' || channel === 'gmail' || channel === 'outlook') {
    return <PhEnvelope size={15} className="shrink-0" aria-hidden />;
  }
  return <MessageCircle className={cls} aria-hidden />;
}

function useLocalSet(key: string) {
  const [set, setSet] = useState<Set<string>>(() => {
    try { return parseStringSet(localStorage.getItem(key)); } catch { return new Set(); }
  });
  const update = (next: Set<string>) => {
    setSet(next);
    try { localStorage.setItem(key, JSON.stringify([...next])); } catch { /* device-local only */ }
  };
  return [set, update] as const;
}

export default function UnifiedInbox({ initialId }: { initialId?: string | null }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { connectGmail, connectingGmail } = useConnectGmail();
  const { view: ctxView, setView: setCtxView, search, setSearch } = useConversationsCtx();
  const view = (ctxView as View) || 'all';

  const [folder, setFolder] = useState<MacroFolder>('inbox');
  const [segment, setSegment] = useState<InboxSegment>('signal');
  const [chip, setChip] = useState<ChannelChip>('all');
  const [foldersHidden, setFoldersHidden] = useState(false);
  const [menu, setMenu] = useState<'email' | 'new' | 'new-header' | 'filter' | 'account' | null>(null);
  const [connectOpen, setConnectOpen] = useState(false);
  const [createViewOpen, setCreateViewOpen] = useState(false);
  const [activeViewId, setActiveViewId] = useState<string | null>(null);
  const [library, setLibrary] = useState<'attachments' | 'links' | 'images' | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchInput, setSearchInput] = useState(search);
  const [selected, setSelected] = useState<{ source: UnifiedSource; id: string } | null>(null);
  // Jack (2027-01-01): clicking an email opens it IN PLACE OF the email
  // list — folders stay, the list area becomes the opened email, no extra
  // panel. Back returns to the list (folder/search/scroll preserved).
  const [threadOpen, setThreadOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [replyExpanded, setReplyExpanded] = useState(false);
  const [aiDraft, setAiDraft] = useState(false);
  const [privateNote, setPrivateNote] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [compose, setCompose] = useState<ComposeInit | null>(null);
  const [paletteFor, setPaletteFor] = useState<UnifiedThread | 'general' | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [copilotOutput, setCopilotOutput] = useState<{ title: string; content: string } | null>(null);
  const [copilotLoading, setCopilotLoading] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<'ai' | 'profile'>('ai');
  // Jack (2027-01-01): the far-right AI | Contact Profile panel starts
  // folded on every conversation entry and opens only manually. The open
  // state is keyed to the conversation it was opened in, so switching
  // conversations folds it again; manual open/close is respected within
  // that conversation's view.
  const [rightOpenFor, setRightOpenFor] = useState<string | null>(null);
  const [rightSheetFor, setRightSheetFor] = useState<string | null>(null);
  const selectedKey = selected ? `${selected.source}:${selected.id}` : null;
  const showRight = rightOpenFor !== null && rightOpenFor === selectedKey;
  const rightSheet = rightSheetFor !== null && rightSheetFor === selectedKey;
  const [actionRequest, setActionRequest] = useState<{ action: Exclude<ContextAction, null>; nonce: number } | null>(null);
  const [newBelow, setNewBelow] = useState(0);
  const [viewDraft, setViewDraft] = useState({
    name: 'New view', people: '', matchFrom: ['From'] as string[],
    subject: '', tags: '', unreadOnly: false, linkedOnly: false, advanced: false,
  });
  const [foldersOpen, setFoldersOpen] = useState(false); // mobile drawer
  const streamRef = useRef<HTMLDivElement>(null);
  const listScrollRef = useRef<HTMLDivElement>(null);
  const savedListScrollRef = useRef(0);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const nearBottomRef = useRef(true);
  const prevMsgCountRef = useRef(0);

  let clerkUserId = 'dev';
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    clerkUserId = useUser().user?.id ?? 'dev';
  } catch { /* dev auth bypass mounts no ClerkProvider */ }
  const workspaceId = getSelectedWorkspaceId() ?? 'default';
  const [starred, setStarred] = useLocalSet(`stone-inbox-starred:${workspaceId}:${clerkUserId}`);
  const [savedViews, setSavedViews] = useState<SavedView[]>(() => {
    try { return parseSavedViews(localStorage.getItem(`stone-inbox-saved-views:${workspaceId}:${clerkUserId}`)); }
    catch { return []; }
  });
  const persistViews = (next: SavedView[]) => {
    setSavedViews(next);
    try {
      localStorage.setItem(`stone-inbox-saved-views:${workspaceId}:${clerkUserId}`, JSON.stringify(next));
    } catch { /* device-local only */ }
  };

  // Pop menus close on outside click / Escape.
  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      if (!el.closest('.mi-pop') && !el.closest('[aria-haspopup="menu"]')) setMenu(null);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(null); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  // Connect-email / Save-view modals close on Escape, like the menus.
  useEffect(() => {
    if (!connectOpen && !createViewOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setConnectOpen(false);
      setCreateViewOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [connectOpen, createViewOpen]);

  const draftScope: DraftScope | null = selected
    ? { workspaceId, userId: clerkUserId, source: selected.source, threadId: selected.id }
    : null;

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput), 300);
    return () => clearTimeout(t);
  }, [searchInput, setSearch]);
  useEffect(() => { if (searchOpen) searchRef.current?.focus(); }, [searchOpen]);

  useEffect(() => {
    const restored = draftScope ? loadDraft(draftScope) : '';
    setDraft(restored);
    setReplyExpanded(!!restored);
    setAiDraft(false);
    setPrivateNote(false);
    setCopilotOutput(null);
    setSendError(null);
    prevMsgCountRef.current = 0;
    setNewBelow(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.source, selected?.id]);

  const updateDraft = (text: string) => {
    setDraft(text);
    if (draftScope) saveDraft(draftScope, text);
  };

  const listParams = useMemo(() => {
    const p: Record<string, any> = {};
    if (search?.trim()) p.q = search.trim();
    if (folder === 'reminders') p.status = 'snoozed';
    else if (folder === 'archived') p.status = 'archived';
    else if (view === 'unread') p.unreadOnly = true;
    else if (view === 'unassigned') p.assignedUserId = 'unassigned';
    else if (view === 'mine') p.assignedUserId = 'me';
    else if (view === 'snoozed') p.status = 'snoozed';
    else if (view === 'archived') p.status = 'archived';
    if (chip === 'email') p.channel = 'email';
    // Server-side folder filtering: every folder loads its own mail,
    // not a client filter over inbox pages (2027-01-01).
    if (folder !== 'texts' && folder !== 'scheduled') p.folder = folder;
    return p;
  }, [search, view, chip, folder]);

  const listQ = useInfiniteQuery({
    queryKey: ['unified-inbox', 'list', listParams],
    queryFn: ({ pageParam }) => unifiedInboxApi.list({ ...listParams, page: pageParam, pageSize: 25 }),
    initialPageParam: 1,
    getNextPageParam: (last, pages) =>
      pages.reduce((n, p) => n + p.threads.length, 0) < last.total ? pages.length + 1 : undefined,
    staleTime: 5_000,
    refetchInterval: 10_000,
  });
  const threads: UnifiedThread[] = useMemo(() => {
    const seen = new Set<string>();
    const out: UnifiedThread[] = [];
    for (const page of listQ.data?.pages ?? []) {
      for (const t of page.threads) {
        const k = threadKey(t.source, t.id);
        if (!seen.has(k)) { seen.add(k); out.push(t); }
      }
    }
    return out;
  }, [listQ.data]);

  // Device-local draft thread ids (real local drafts, counted honestly).
  const draftThreadKeys = useMemo(() => {
    const keys = new Set<string>();
    try {
      const prefix = `stone-inbox-draft:${workspaceId}:${clerkUserId}:`;
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k?.startsWith(prefix) && localStorage.getItem(k)) keys.add(k.slice(prefix.length));
      }
    } catch { /* storage unavailable */ }
    return keys;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, clerkUserId, draft, selected?.id]);

  const activeView = savedViews.find((v) => v.id === activeViewId) ?? null;
  const visibleThreads = useMemo(() => {
    let out = threads.filter((t) =>
      inFolder(t, folder, { starred, draftKeys: draftThreadKeys }));
    if (folder === 'inbox' && !activeView) {
      out = out.filter((t) => inSegment(t, segment));
    }
    if (activeView) out = out.filter((t) => matchesSavedView(t, activeView));
    return out;
  }, [threads, folder, starred, draftThreadKeys, segment, activeView]);

  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting && listQ.hasNextPage && !listQ.isFetchingNextPage) {
        listQ.fetchNextPage();
      }
    });
    io.observe(el);
    return () => io.disconnect();
  }, [listQ.hasNextPage, listQ.isFetchingNextPage, listQ.fetchNextPage]);

  // Segment/folder filtering is client-side over 25-thread pages: if a
  // page filters down to almost nothing, keep loading instead of
  // stranding imported mail behind an empty-looking list whose
  // sentinel sits below the fold (2026-12-31 all-mail fix).
  useEffect(() => {
    if (visibleThreads.length < 10 && listQ.hasNextPage && !listQ.isFetchingNextPage && !listQ.isLoading) {
      listQ.fetchNextPage();
    }
  }, [visibleThreads.length, listQ.hasNextPage, listQ.isFetchingNextPage, listQ.isLoading, listQ.fetchNextPage]);

  // Deep link: id alone does not say which store; try list, then both.
  useEffect(() => {
    if (!initialId || selected) return;
    const inList = threads.find((t) => t.id === initialId);
    if (inList) {
      setSelected({ source: inList.source, id: inList.id });
      setThreadOpen(true);
      return;
    }
    if (!listQ.isLoading) {
      (async () => {
        for (const source of ['legacy', 'live'] as const) {
          try {
            await unifiedInboxApi.getThread(source, initialId);
            setSelected({ source, id: initialId });
            setThreadOpen(true);
            return;
          } catch { /* not in this store */ }
        }
      })();
    }
  }, [initialId, threads, listQ.isLoading, selected]);

  const selectedThread = selected ? threads.find((t) => t.id === selected.id && t.source === selected.source) ?? null : null;
  const threadQ = useQuery({
    queryKey: ['unified-inbox', 'thread', selected?.source, selected?.id],
    queryFn: () => unifiedInboxApi.getThread(selected!.source, selected!.id),
    enabled: !!selected,
    refetchInterval: 5_000,
  });
  const messages: UnifiedMessage[] = threadQ.data?.messages ?? [];
  const thread = threadQ.data?.thread ?? selectedThread;

  const { data: members = [] } = useQuery({
    queryKey: ['unified-inbox', 'members'],
    queryFn: () => unifiedInboxApi.members(),
    staleTime: 60_000,
  });
  const memberName = (userId: string | null) =>
    userId ? members.find((m) => m.userId === userId)?.displayName ?? 'Assigned' : null;

  const { data: linkedContact } = useQuery({
    queryKey: ['crm-contact', thread?.contactId],
    queryFn: () => crmApi.getContact(thread!.contactId!),
    enabled: !!thread?.contactId,
    staleTime: 30_000,
  });
  const dndBlocked = !!(linkedContact as any)?.dndEnabled && thread?.channel !== 'live_chat' && !privateNote;
  const suppression = (linkedContact as any)?.suppression as { reason: string } | null | undefined;

  useEffect(() => {
    if (!selected) return;
    unifiedInboxApi.markRead(selected.source, selected.id)
      .then(() => qc.invalidateQueries({ queryKey: ['unified-inbox', 'list'] }))
      .catch(() => {});
  }, [selected, qc]);

  const scrollToBottom = (smooth = false) => {
    const el = streamRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    setNewBelow(0);
  };
  useEffect(() => {
    if (messages.length > prevMsgCountRef.current) {
      if (prevMsgCountRef.current === 0 || nearBottomRef.current) {
        requestAnimationFrame(() => scrollToBottom());
      } else {
        setNewBelow((n) => n + (messages.length - prevMsgCountRef.current));
      }
    }
    prevMsgCountRef.current = messages.length;
  }, [messages.length, selected?.id]);

  const invalidateThread = () => {
    qc.invalidateQueries({ queryKey: ['unified-inbox', 'thread', selected?.source, selected?.id] });
    qc.invalidateQueries({ queryKey: ['unified-inbox', 'list'] });
  };

  const sendMutation = useMutation({
    mutationFn: (input: { body: string; private?: boolean }) =>
      unifiedInboxApi.sendMessage(selected!.source, selected!.id, input.body, { private: input.private }),
    onMutate: async (input) => {
      const key = ['unified-inbox', 'thread', selected?.source, selected?.id];
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<any>(key);
      if (prev) {
        qc.setQueryData(key, {
          ...prev,
          messages: [
            ...prev.messages,
            {
              id: `pending-${Date.now()}`, sender: 'agent', body: input.body,
              direction: 'outbound', createdAt: new Date().toISOString(),
              status: 'sending', private: !!input.private,
            },
          ],
        });
      }
      return { prev, key };
    },
    onSuccess: (_data, input) => {
      if (!input.private || draft === input.body) {
        if (draftScope) clearDraft(draftScope);
        setDraft('');
        setAiDraft(false);
      }
      setSendError(null);
      invalidateThread();
    },
    onError: (e: any, _input, ctx: any) => {
      if (ctx?.prev) qc.setQueryData(ctx.key, ctx.prev);
      setSendError(e?.response?.data?.error || e?.message || 'Send failed');
    },
  });

  type Patch = { assignedUserId?: string | null; status?: string; snoozedUntil?: string | null; contactId?: string | null; starred?: boolean };
  const patchMutation = useMutation({
    mutationFn: (input: { source: UnifiedSource; id: string; patch: Patch }) =>
      unifiedInboxApi.patchThread(input.source, input.id, input.patch),
    onSuccess: (_d, input) => {
      invalidateThread();
      const { patch } = input;
      if (patch.assignedUserId !== undefined) {
        toast('success', patch.assignedUserId ? `Assigned to ${memberName(patch.assignedUserId) ?? 'teammate'}` : 'Unassigned');
      } else if (patch.status === 'archived') toast('success', 'Done — archived');
      else if (patch.snoozedUntil) toast('success', 'Snoozed');
      else if (patch.status === 'open') toast('success', 'Reopened');
    },
    onError: (e: any) => toast('error', 'Update failed', e?.response?.data?.error || e?.message),
  });
  const patchFor = (t: { source: UnifiedSource; id: string }, patch: Patch) =>
    patchMutation.mutate({ source: t.source, id: t.id, patch });

  const markUnreadFor = async (t: { source: UnifiedSource; id: string }) => {
    try {
      await unifiedInboxApi.markUnread(t.source, t.id);
      invalidateThread();
      toast('success', 'Marked unread');
    } catch (e: any) {
      toast('error', 'Mark unread failed', e?.response?.data?.error || e?.message);
    }
  };

  // AI in context: draft lands in the composer for exact review;
  // nothing sends without the user pressing Send on visible text.
  const runCopilot = async (
    action: 'draft' | 'summarize' | 'action-items',
    target?: { source: UnifiedSource; id: string },
  ): Promise<string | null> => {
    const t = target ?? selected;
    if (!t) return null;
    setCopilotLoading(action);
    try {
      const res = await apiFetch(`/api/conversations/copilot/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversationId: t.id, source: t.source }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'AI request failed');
      if (action === 'draft') {
        if (selected?.id === t.id) {
          updateDraft(body.draft ?? '');
          setReplyExpanded(true);
          setAiDraft(true);
          setPrivateNote(false);
        }
        return body.draft ?? '';
      }
      setCopilotOutput({
        title: action === 'summarize' ? 'Summary' : 'Action items',
        content: body.summary ?? body.actionItems ?? '',
      });
      openRight('ai', t);
      return body.summary ?? body.actionItems ?? '';
    } catch (err: any) {
      toast('error', 'AI unavailable', err?.message || 'AI request failed');
      return null;
    } finally {
      setCopilotLoading(null);
    }
  };

  const templatesQ = useQuery({
    queryKey: ['conversations', 'templates'],
    queryFn: () => conversationsApi.listTemplates(),
    staleTime: 60_000,
  });
  const cannedQ = useQuery({
    queryKey: ['inbox', 'canned-responses'],
    queryFn: () => apiFetch('/api/inbox/canned-responses').then((r) => (r.ok ? r.json() : [])),
    staleTime: 60_000,
  });
  const insertTemplate = (bodyText: string) => {
    const first = (thread?.contactLabel ?? '').split(' ')[0] ?? '';
    const last = (thread?.contactLabel ?? '').split(' ').slice(1).join(' ');
    const resolved = bodyText
      .replaceAll('{{contact.first_name}}', first)
      .replaceAll('{{contact.last_name}}', last);
    updateDraft(draft ? `${draft}\n${resolved}` : resolved);
  };
  const templateGroups: MenuGroup[] = [
    {
      label: 'Templates',
      items: (templatesQ.data ?? [])
        .filter((t: any) => t.channel !== 'sms')
        .map((t: any) => ({ id: `tpl-${t.id}`, label: t.name, onSelect: () => insertTemplate(t.body ?? '') })),
    },
    {
      label: 'Canned responses',
      items: (Array.isArray(cannedQ.data) ? cannedQ.data : []).map((c: any) => ({
        id: `can-${c.id}`, label: c.name || c.title || 'Response', onSelect: () => insertTemplate(c.body ?? c.content ?? ''),
      })),
    },
    {
      label: 'Setup',
      items: [{ id: 'manage-templates', label: 'Manage templates', onSelect: () => navigate('/conversations/settings/templates') }],
    },
  ];

  const selectThread = (t: UnifiedThread, open = false, viaKeyboard = false) => {
    setSelected({ source: t.source, id: t.id });
    // A click (or explicit open) replaces the list with the email.
    // J/K browsing in the list only highlights; Enter/click opens.
    if (open || !viaKeyboard) {
      if (!threadOpen) savedListScrollRef.current = listScrollRef.current?.scrollTop ?? 0;
      setThreadOpen(true);
    }
  };
  const openRight = (tab: 'ai' | 'profile', target?: { source: UnifiedSource; id: string } | null) => {
    setRightTab(tab);
    const key = target ? `${target.source}:${target.id}` : selectedKey;
    if (!key) return;
    if (window.matchMedia('(max-width: 1499px)').matches) setRightSheetFor(key);
    else setRightOpenFor(key);
  };
  const closeRight = () => {
    setRightOpenFor(null);
    setRightSheetFor(null);
  };
  const backToList = () => {
    setThreadOpen(false);
    closeRight();
    requestAnimationFrame(() => {
      if (listScrollRef.current) listScrollRef.current.scrollTop = savedListScrollRef.current;
    });
  };
  const openContextAction = (action: Exclude<ContextAction, null>) => {
    setActionRequest({ action, nonce: Date.now() });
    openRight('profile');
  };
  const toggleRight = () => {
    if (showRight || rightSheet) closeRight();
    else openRight(rightTab);
  };
  const toggleStar = (t: UnifiedThread) => {
    const nextStarred = !(t.starred === true || starred.has(threadKey(t.source, t.id)));
    setStarred(toggleStarred(starred, threadKey(t.source, t.id)));
    if (t.source === 'legacy') patchFor(t, { starred: nextStarred });
  };
  const toggleChecked = (t: UnifiedThread) => {
    setChecked((prev) => {
      const next = new Set(prev);
      const k = threadKey(t.source, t.id);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  const snoozeUntil = (hours: number) => new Date(Date.now() + hours * 3600_000).toISOString();

  const forwardThread = async (t: UnifiedThread) => {
    let msgs = selected?.id === t.id ? messages : [];
    if (msgs.length === 0) {
      try {
        msgs = (await unifiedInboxApi.getThread(t.source, t.id)).messages;
      } catch { /* compose still opens with subject */ }
    }
    const quoted = msgs
      .map((m) => `${m.direction === 'inbound' ? t.contactLabel : 'You'} · ${new Date(m.createdAt).toLocaleString()}\n${m.body}`)
      .join('\n\n');
    setCompose({
      subject: `Fwd: ${t.subject ?? t.contactLabel}`,
      body: quoted ? `\n\n——— Forwarded conversation ———\n${quoted}` : '',
      contextLabel: `Forwarding from ${t.contactLabel}`,
    });
  };

  // ── Bulk actions (X select) — real per-thread calls, honest count ──
  const checkedThreads = visibleThreads.filter((t) => checked.has(threadKey(t.source, t.id)));
  const bulk = async (label: string, fn: (t: UnifiedThread) => Promise<unknown>) => {
    const results = await Promise.allSettled(checkedThreads.map(fn));
    const ok = results.filter((r) => r.status === 'fulfilled').length;
    qc.invalidateQueries({ queryKey: ['unified-inbox', 'list'] });
    toast(ok === results.length ? 'success' : 'error',
      `${label}: ${ok} of ${results.length} done`);
    if (ok > 0) setChecked(new Set());
  };

  // ── Keyboard: J/K, X, CmdK, single-key actions ──
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        // Context-first inbox palette wins over the global CmdK palette
        // on this page (document fires before window in the bubble path).
        e.preventDefault();
        e.stopPropagation();
        setPaletteFor(selectedThread ?? 'general');
        return;
      }
      if (e.key === 'Escape' && threadOpen && !typing && !paletteFor && !compose) {
        e.preventDefault();
        backToList();
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey || paletteFor || compose) return;
      const key = e.key.toLowerCase();
      const idx = visibleThreads.findIndex((t) => t.id === selected?.id && t.source === selected?.source);
      if (key === 'j' || key === 'k') {
        e.preventDefault();
        const next = key === 'j'
          ? Math.min(visibleThreads.length - 1, idx + 1)
          : Math.max(0, idx - 1);
        if (visibleThreads[next]) selectThread(visibleThreads[next], false, true);
      } else if (key === 'x' && selectedThread) {
        e.preventDefault();
        toggleChecked(selectedThread);
      } else if (key === '/' ) {
        e.preventDefault();
        setSearchOpen(true);
      } else if (key === 'c') {
        setCompose({});
      } else if (selectedThread && key === 'r') {
        setThreadOpen(true); setReplyExpanded(true);
        requestAnimationFrame(() => composerRef.current?.focus());
      } else if (selectedThread && key === 'f') {
        forwardThread(selectedThread);
      } else if (selectedThread && key === 'e') {
        patchFor(selectedThread, { status: selectedThread.status === 'archived' ? 'open' : 'archived' });
      } else if (selectedThread && key === 'h') {
        patchFor(selectedThread, { snoozedUntil: snoozeUntil(24) });
      } else if (selectedThread && key === 'l') {
        openRight('profile');
      } else if (selectedThread && key === 'a') {
        runCopilot('draft', selectedThread);
      } else if (selectedThread && key === 's') {
        toggleStar(selectedThread);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleThreads, selected, selectedThread, paletteFor, compose, starred, threadOpen]);

  const { data: connections = [] } = useChannelConnections();
  const mailAccount = (connections as any[]).find(
    (c) => (c.provider === 'gmail' || c.provider === 'outlook') && c.isActive,
  ) ?? (connections as any[]).find((c) => c.provider === 'gmail' || c.provider === 'outlook');
  const expired = (connections as any[]).filter(
    (c) => c.status === 'expired' || (!c.isActive && c.provider !== 'twilio'),
  );

  const libraryItems = useMemo(
    () => extractLibrary(messages.map((m) => m.body)),
    [messages],
  );

  const mailAccounts = (connections as any[]).filter(
    (c) => c.provider === 'gmail' || c.provider === 'outlook',
  );

  const goFolder = (f: MacroFolder) => {
    setFolder(f);
    setActiveViewId(null);
    setLibrary(null);
    setMenu(null);
    setFoldersOpen(false);
    setThreadOpen(false);
    if (f !== 'texts') setChip((c) => (c === 'texts' ? 'all' : c));
  };
  const applySavedView = (v: SavedView) => {
    setFolder(v.folder === 'texts' ? 'inbox' : v.folder);
    setActiveViewId(v.id);
    setCtxView(v.view as any);
    setChip(v.channel === 'texts' ? 'all' : v.channel);
    setSearchInput(v.search);
    setLibrary(null);
    setFoldersOpen(false);
  };
  const openCreateView = () => {
    setMenu(null);
    setViewDraft({
      name: 'New view', people: '', matchFrom: ['From'], subject: '', tags: '',
      unreadOnly: false, linkedOnly: false, advanced: false,
    });
    setCreateViewOpen(true);
  };
  const saveView = () => {
    const v: SavedView = {
      id: `view-${Date.now()}`,
      name: viewDraft.name.trim() || 'New view',
      folder: folder === 'texts' ? 'inbox' : folder,
      view, channel: chip === 'texts' ? 'all' : chip, search: searchInput,
      people: viewDraft.people, matchFrom: viewDraft.matchFrom,
      subject: viewDraft.subject, tags: viewDraft.tags,
      unreadOnly: viewDraft.unreadOnly, linkedOnly: viewDraft.linkedOnly,
    };
    persistViews([...savedViews, v]);
    setCreateViewOpen(false);
    applySavedView(v);
    toast('success', 'Saved view added on this device');
  };

  const assignGroupsFor = (t: UnifiedThread): MenuGroup[] => [{
    label: 'Assign to',
    items: [
      { id: 'assign-none', label: 'Unassigned', checked: !t.assignedUserId, onSelect: () => patchFor(t, { assignedUserId: null }) },
      ...members.map((m) => ({
        id: `assign-${m.userId}`, label: m.displayName, checked: t.assignedUserId === m.userId,
        onSelect: () => patchFor(t, { assignedUserId: m.userId }),
      })),
    ],
  }];
  const snoozeGroupsFor = (t: UnifiedThread): MenuGroup[] => [{
    label: 'Snooze',
    items: t.status === 'snoozed'
      ? [{ id: 'unsnooze', label: 'Unsnooze', onSelect: () => patchFor(t, { status: 'open' }) }]
      : [
          { id: 'sn-4h', label: 'For 4 hours', onSelect: () => patchFor(t, { snoozedUntil: snoozeUntil(4) }) },
          { id: 'sn-1d', label: 'Until tomorrow', onSelect: () => patchFor(t, { snoozedUntil: snoozeUntil(24) }) },
          { id: 'sn-1w', label: 'Until next week', onSelect: () => patchFor(t, { snoozedUntil: snoozeUntil(24 * 7) }) },
        ],
  }];

  // ── Command palette groups, context-first ──
  const paletteGroups = (target: UnifiedThread | 'general'): PaletteGroup[] => {
    const general: PaletteGroup[] = [
      {
        label: 'Go to',
        items: [
          { id: 'compose', label: 'Compose new message', shortcut: 'C', icon: <PenLine className="h-4 w-4" aria-hidden />, onSelect: () => setCompose({}) },
          { id: 'compose-text', label: 'Compose text (preview)', hint: 'Coming soon', icon: <MessageSquare className="h-4 w-4" aria-hidden />, onSelect: () => setCompose({ channel: 'texts' }) },
          { id: 'search', label: 'Search conversations', shortcut: '/', icon: <Search className="h-4 w-4" aria-hidden />, onSelect: () => setSearchOpen(true) },
          ...(Object.keys(FOLDER_LABELS) as MacroFolder[]).map((f) => ({
            id: `folder-${f}`, label: `Open ${FOLDER_LABELS[f]}`,
            hint: f === 'texts' ? 'Coming soon' : undefined,
            onSelect: () => goFolder(f),
          })),
          { id: 'channels', label: 'Channel settings', onSelect: () => navigate('/conversations/settings/channels') },
          { id: 'templates', label: 'Template settings', onSelect: () => navigate('/conversations/settings/templates') },
          { id: 'tags', label: 'Tag settings', onSelect: () => navigate('/conversations/settings/tags') },
        ],
      },
    ];
    if (target === 'general') return general;
    const t = target;
    const isStarred = t.starred === true || starred.has(threadKey(t.source, t.id));
    return [
      {
        label: t.contactLabel,
        items: [
          {
            id: 'reply', label: `Reply to ${t.contactLabel}`, shortcut: 'R',
            icon: <Reply className="h-4 w-4" aria-hidden />,
            onSelect: () => {
              selectThread(t, true);
              setReplyExpanded(true);
              requestAnimationFrame(() => composerRef.current?.focus());
            },
          },
          {
            id: 'forward', label: 'Forward conversation', shortcut: 'F',
            icon: <Send className="h-4 w-4" aria-hidden />,
            onSelect: () => { selectThread(t); forwardThread(t); },
          },
          {
            id: 'star', label: isStarred ? 'Remove from Favorites' : 'Add to Favorites', shortcut: 'S',
            icon: <Star className="h-4 w-4" aria-hidden />,
            onSelect: () => toggleStar(t),
          },
          {
            id: 'select', label: checked.has(threadKey(t.source, t.id)) ? 'Deselect (bulk)' : 'Select (bulk)', shortcut: 'X',
            icon: <CheckSquare className="h-4 w-4" aria-hidden />,
            onSelect: () => toggleChecked(t),
          },
        ],
      },
      {
        label: 'Triage',
        items: [
          {
            id: 'done', label: t.status === 'archived' ? 'Reopen' : 'Done — archive', shortcut: 'E',
            icon: <Archive className="h-4 w-4" aria-hidden />,
            onSelect: () => patchFor(t, { status: t.status === 'archived' ? 'open' : 'archived' }),
          },
          {
            id: 'snooze-4h', label: 'Snooze 4 hours', shortcut: 'H',
            icon: <Clock className="h-4 w-4" aria-hidden />,
            onSelect: () => patchFor(t, { snoozedUntil: snoozeUntil(4) }),
          },
          {
            id: 'snooze-1d', label: 'Snooze until tomorrow',
            icon: <Clock className="h-4 w-4" aria-hidden />,
            onSelect: () => patchFor(t, { snoozedUntil: snoozeUntil(24) }),
          },
          {
            id: 'snooze-1w', label: 'Snooze until next week',
            icon: <Clock className="h-4 w-4" aria-hidden />,
            onSelect: () => patchFor(t, { snoozedUntil: snoozeUntil(24 * 7) }),
          },
          ...(t.status === 'snoozed'
            ? [{ id: 'unsnooze', label: 'Unsnooze', onSelect: () => patchFor(t, { status: 'open' }) }]
            : []),
          { id: 'mark-unread', label: 'Mark unread', onSelect: () => markUnreadFor(t) },
        ],
      },
      {
        label: 'AI',
        items: [
          {
            id: 'ai-draft', label: 'Draft reply with AI', shortcut: 'A',
            hint: 'Lands in composer — you press Send',
            icon: <Sparkles className="h-4 w-4" aria-hidden />,
            onSelect: () => { selectThread(t, true); runCopilot('draft', t); },
          },
          {
            id: 'ai-summarize', label: 'Summarize thread',
            icon: <FileText className="h-4 w-4" aria-hidden />,
            onSelect: () => { selectThread(t); runCopilot('summarize', t); },
          },
          {
            id: 'ai-actions', label: 'Extract action items',
            icon: <CheckSquare className="h-4 w-4" aria-hidden />,
            onSelect: () => { selectThread(t); runCopilot('action-items', t); },
          },
        ],
      },
      {
        label: 'Label',
        items: [
          ...(t.tags ?? []).map((tag) => ({
            id: `tag-${tag}`, label: tag, hint: 'On this customer',
            icon: <TagIcon className="h-4 w-4" aria-hidden />,
            onSelect: () => { selectThread(t); openRight('profile', t); },
          })),
          {
            id: 'add-label', label: 'Add label…', shortcut: 'L',
            hint: t.contactId ? 'In Contact Profile' : 'Link a customer first',
            icon: <TagIcon className="h-4 w-4" aria-hidden />,
            onSelect: () => { selectThread(t); openRight('profile', t); },
          },
        ],
      },
      {
        label: 'Assign',
        items: [
          { id: 'assign-none', label: 'Unassigned', hint: !t.assignedUserId ? 'Current' : undefined, onSelect: () => patchFor(t, { assignedUserId: null }) },
          ...members.map((m) => ({
            id: `assign-${m.userId}`, label: `Assign to ${m.displayName}`,
            hint: t.assignedUserId === m.userId ? 'Current' : undefined,
            onSelect: () => patchFor(t, { assignedUserId: m.userId }),
          })),
        ],
      },
      {
        label: 'Create',
        items: [
          { id: 'create-task', label: 'Create task', onSelect: () => { selectThread(t); openContextAction('task'); } },
          { id: 'create-estimate', label: 'Create estimate', onSelect: () => { selectThread(t); openContextAction('estimate'); } },
          { id: 'create-invoice', label: 'Create invoice', onSelect: () => { selectThread(t); openContextAction('invoice'); } },
          { id: 'book', label: 'Book appointment', onSelect: () => { selectThread(t); openContextAction('book'); } },
          ...(t.contactId
            ? [{ id: 'view-contact', label: 'View contact', onSelect: () => navigate(`/crm/contacts/${t.contactId}`) }]
            : []),
        ],
      },
      {
        label: 'Texts',
        items: [
          {
            id: 'text-customer', label: `Text ${t.contactLabel}`, hint: 'Coming soon',
            icon: <MessageSquare className="h-4 w-4" aria-hidden />,
            onSelect: () => setCompose({ channel: 'texts', contextLabel: `Text ${t.contactLabel} (preview)` }),
          },
          {
            id: 'text-optin', label: 'Request texting opt-in', hint: 'Coming soon',
            disabled: true,
            onSelect: () => {},
          },
        ],
      },
      ...general,
    ];
  };

  const showThreadPane = !!selected && threadOpen;

  type PopItem = {
    id: string; label: string; hint?: string; checked?: boolean;
    disabled?: boolean; icon?: ReactNode; onSelect: () => void;
  };
  const popMenu = (label: string, items: PopItem[], align: 'left' | 'right' = 'left') => (
    <div role="menu" aria-label={label}
      className={`mi-pop absolute top-[calc(100%+6px)] z-50 w-[264px] max-w-[calc(100vw-24px)] p-1.5 ${align === 'right' ? 'right-0' : 'left-0'}`}>
      {items.map((item) => (
        <Button key={item.id} role="menuitem" disabled={item.disabled}
          aria-checked={item.checked != null ? item.checked : undefined}
          className="mi-pop-item !h-auto min-h-[34px] py-1.5"
          onClick={() => { setMenu(null); item.onSelect(); }}>
          <span className="flex w-4 shrink-0 items-center justify-center text-[var(--mi-muted)]">
            {item.checked ? <Check className="h-4 w-4 text-[var(--mi-text)]" aria-hidden /> : item.icon}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-left">{item.label}</span>
            {item.hint && (
              <span className="block truncate text-left text-[11.5px] leading-4 text-[var(--mi-muted)]">{item.hint}</span>
            )}
          </span>
        </Button>
      ))}
    </div>
  );

  const newMenuItems: PopItem[] = [
    {
      id: 'new-email', label: 'New email', hint: 'Compose to a customer',
      icon: <Mail className="h-4 w-4" aria-hidden />,
      onSelect: () => setCompose({}),
    },
    {
      id: 'new-text', label: 'New text', hint: 'Preview only — texting is not connected',
      icon: <MessageSquare className="h-4 w-4" aria-hidden />,
      onSelect: () => setCompose({ channel: 'texts' }),
    },
    {
      id: 'new-view', label: 'Create saved view',
      icon: <FolderOpen className="h-4 w-4" aria-hidden />,
      onSelect: openCreateView,
    },
    {
      id: 'connect', label: 'Connect another account',
      icon: <Plus className="h-4 w-4" aria-hidden />,
      onSelect: () => setConnectOpen(true),
    },
  ];

  const folderIcon = (f: MacroFolder) => {
    const cls = 'shrink-0 text-[var(--mi-muted)]';
    switch (f) {
      case 'inbox': return <PhTray size={16} className={cls} aria-hidden />;
      case 'favorites': return <PhStar size={16} className={cls} aria-hidden />;
      case 'drafts': return <PhFileText size={16} className={cls} aria-hidden />;
      case 'sent': return <PhSent size={16} className={cls} aria-hidden />;
      case 'scheduled': return <PhClock size={16} className={cls} aria-hidden />;
      case 'reminders': return <PhBell size={16} className={cls} aria-hidden />;
      case 'all': return <PhEnvelope size={16} className={cls} aria-hidden />;
      case 'archived': return <PhArchive size={16} className={cls} aria-hidden />;
      case 'shared': return <PhUsers size={16} className={cls} aria-hidden />;
      case 'spam': return <PhSpam size={16} className={cls} aria-hidden />;
      case 'trash': return <PhTrash size={16} className={cls} aria-hidden />;
      default: return <MessageSquare className="h-4 w-4 shrink-0 text-[var(--mi-muted)]" aria-hidden />;
    }
  };

  const sidebar = (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto px-2 pb-4 pt-[16px]">
      {/* Email title + chevron + hide */}
      <div className="relative flex h-8 items-center">
        <Button className="mi-title-btn" aria-haspopup="menu" aria-expanded={menu === 'email'}
          onClick={() => setMenu(menu === 'email' ? null : 'email')}>
          Email
          <ChevronDown className="h-3.5 w-3.5 text-[var(--mi-muted)]" aria-hidden />
        </Button>
        <span className="flex-1" />
        <Button className="mi-row-action" iconOnly aria-label="Hide folders" title="Hide folders"
          onClick={() => { setFoldersHidden(true); setFoldersOpen(false); }}
          icon={<PanelLeft className="h-4 w-4" aria-hidden />} />
        {menu === 'email' && popMenu('Email', [
          {
            id: 'email', label: 'Email', checked: folder !== 'texts',
            onSelect: () => goFolder('inbox'),
          },
          {
            id: 'texts', label: 'Texts', hint: 'Coming soon — no number connected, nothing can send',
            checked: folder === 'texts',
            onSelect: () => { setChip('texts'); goFolder('texts'); },
          },
          {
            id: 'channels', label: 'Channel settings',
            onSelect: () => navigate('/conversations/settings/channels'),
          },
          {
            id: 'templates', label: 'Templates',
            onSelect: () => navigate('/conversations/settings/templates'),
          },
          {
            id: 'tags', label: 'Tags',
            onSelect: () => navigate('/conversations/settings/tags'),
          },
        ])}
      </div>

      {/* Dark +New */}
      <div className="relative mt-3">
        <Button className="mi-new-wide w-full" aria-haspopup="menu" aria-expanded={menu === 'new'}
          onClick={() => setMenu(menu === 'new' ? null : 'new')}>
          <PhPlus size={15} aria-hidden /> New
        </Button>
        {menu === 'new' && popMenu('New', newMenuItems)}
      </div>

      {/* Accounts card */}
      <div className="mi-accounts relative mt-[18px] px-3 py-2.5">
        <p className="mi-section-label !px-0">Accounts</p>
        {mailAccounts.length > 0 ? mailAccounts.map((c: any) => (
          <div key={c.id ?? c.email} className="mt-3 flex items-center gap-2">
            <span aria-hidden className="mi-account-disc">
              {(c.email || c.label || 'S').replace(/[^a-zA-Z]/g, '').slice(0, 2).toUpperCase() || 'S'}
            </span>
            <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-[var(--mi-text)]"
              title={c.email || c.label}>
              {c.email || c.label}
            </span>
            {!c.isActive && <span className="shrink-0 text-[11px] text-[var(--mi-muted)]">Reconnect</span>}
            <Button className="mi-row-action !h-6 !w-6" iconOnly
              aria-label={`Account options for ${c.email || c.label}`}
              aria-haspopup="menu" aria-expanded={menu === 'account'}
              onClick={() => setMenu(menu === 'account' ? null : 'account')}
              icon={<ChevronDown className="h-3.5 w-3.5" aria-hidden />} />
          </div>
        )) : (
          <p className="mt-1.5 text-[13px] text-[var(--mi-secondary)]">No mailbox connected</p>
        )}
        {menu === 'account' && popMenu('Account', [
          {
            id: 'channels', label: 'Channel settings',
            hint: mailAccount ? `${mailAccount.provider === 'gmail' ? 'Gmail' : 'Outlook'}${mailAccount.isActive ? ' · connected' : ' · reconnect needed'}` : undefined,
            onSelect: () => navigate('/conversations/settings/channels'),
          },
          {
            id: 'live-chat', label: 'Live chat settings',
            onSelect: () => navigate('/conversations/settings/live-chat'),
          },
          {
            id: 'connect', label: 'Connect another account',
            onSelect: () => setConnectOpen(true),
          },
        ])}
        <div className="mt-1 border-t border-[var(--mi-border)] pt-2">
          <Button className="mi-connect-link" onClick={() => setConnectOpen(true)}>
            <Plus className="h-3.5 w-3.5" aria-hidden /> Connect another account
          </Button>
        </div>
      </div>

      {/* Main folders */}
      <nav aria-label="Folders" className="mt-6 space-y-0.5">
        {MAIN_FOLDERS.map(({ id, label }) => (
          <Button key={id} className="mi-folder"
            aria-current={folder === id && !library && !activeView ? 'page' : undefined}
            onClick={() => goFolder(id)}>
            {folderIcon(id)}
            <span className="flex-1 text-left">{label}</span>
            {id === 'drafts' && draftThreadKeys.size > 0 && (
              <span className="mi-count">{draftThreadKeys.size}</span>
            )}
          </Button>
        ))}
      </nav>

      {/* Library */}
      <p className="mi-section-label mt-6">Library</p>
      <nav aria-label="Library" className="mt-2.5 space-y-0.5">
        {LIBRARY_FOLDERS.map(({ id, label }) => (
          <Button key={id} className="mi-folder"
            aria-current={folder === id && !library && !activeView ? 'page' : undefined}
            title={UNCONNECTED_FOLDERS.includes(id) ? 'Not connected yet — open to see what happens today' : undefined}
            onClick={() => goFolder(id)}>
            {folderIcon(id)}
            <span className="flex-1 text-left">{label}</span>
          </Button>
        ))}
      </nav>

      {/* Saved views */}
      <div className="mt-9 flex h-6 items-center">
        <p className="mi-section-label flex-1">Saved views</p>
        <Button className="mi-row-action !h-6 !w-6" iconOnly aria-label="Create saved view"
          onClick={openCreateView}
          icon={<Plus className="h-4 w-4" aria-hidden />} />
      </div>
      {savedViews.length > 0 && (
        <nav aria-label="Saved views" className="mt-2.5 space-y-0.5">
          {savedViews.map((v) => (
            <div key={v.id} className="group flex items-center">
              <Button className="mi-folder flex-1"
                aria-current={activeViewId === v.id ? 'page' : undefined}
                onClick={() => applySavedView(v)}>
                <FolderOpen className="h-4 w-4 shrink-0 text-[var(--mi-muted)]" aria-hidden />
                <span className="flex-1 truncate text-left">{v.name}</span>
              </Button>
              <Button className="mi-row-action opacity-0 group-hover:opacity-100" iconOnly
                aria-label={`Delete saved view ${v.name}`}
                onClick={() => {
                  persistViews(savedViews.filter((x) => x.id !== v.id));
                  if (activeViewId === v.id) setActiveViewId(null);
                }}
                icon={<X className="h-3.5 w-3.5" aria-hidden />} />
            </div>
          ))}
        </nav>
      )}
      {savedViews.length === 0 && (
        <div className="mi-saved-card mt-2.5 px-3 py-3">
          <p className="text-[13px] font-semibold text-[var(--mi-text)]">Your go-to views</p>
          <p className="mt-1 text-[12.5px] leading-[18px] text-[var(--mi-secondary)] opacity-80">
            Save a set of senders, subjects, or filters to triage first.
          </p>
          <Button className="mi-create-view-btn mt-2" onClick={openCreateView}>
            <PhPlus size={13} aria-hidden /> Create view
          </Button>
        </div>
      )}

    </div>
  );

  // ── Empty state (dashed tray, Jack's Favorites screenshot) ──
  const emptyPanel = (title: string, body: string, action?: ReactNode) => (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-start px-6 pb-16 pt-[29vh] text-center">
      <svg width="190" height="120" viewBox="0 0 190 120" fill="none" aria-hidden
        className="text-[var(--mi-muted)] opacity-70">
        <path d="M95 6 182 48 95 90 8 48Z" stroke="currentColor" strokeDasharray="4 5" />
        <path d="M42 46 78 28h34l10 6 26 12-53 26-53-26Z" stroke="currentColor" />
        <path d="M42 46v14l53 26 53-26V46" stroke="currentColor" />
        <path d="M8 68l87 42 87-42" stroke="currentColor" strokeDasharray="4 5" opacity="0.6" />
      </svg>
      <p className="mt-10 text-[15px] font-semibold text-[var(--mi-text)]">{title}</p>
      <p className="mx-auto mt-2 max-w-[440px] text-[13.5px] leading-5 text-[var(--mi-secondary)] opacity-80">{body}</p>
      {action && <div className="mi-empty-action mt-5 flex justify-center gap-2">{action}</div>}
    </div>
  );

  // ── List rows with date groups ──
  let lastGroup = '';
  const listBody = (
    <div ref={listScrollRef} className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-16">
      {listQ.isLoading && threads.length === 0 && (
        <div aria-hidden className="space-y-1 px-2">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="mi-skeleton h-[44px]" />
          ))}
        </div>
      )}
      {listQ.isError && threads.length === 0 && (
        <div className="px-6 py-16 text-center">
          <p className="text-[15px] font-semibold text-[var(--mi-text)]">Conversations could not load</p>
          <p className="mt-1 text-[13px] text-[var(--mi-muted)]">This is a load failure, not an empty inbox.</p>
          <Button className="mi-btn mt-4" onClick={() => listQ.refetch()}>Retry</Button>
        </div>
      )}
      {!listQ.isLoading && !listQ.isError && visibleThreads.length === 0 && (
        search.trim()
          ? emptyPanel(`No matches for “${search.trim()}”`, 'Try a sender, subject, or customer name.',
              <Button className="mi-btn" onClick={() => { setSearchInput(''); setSearch(''); }}>Clear search</Button>)
          : activeView
            ? emptyPanel(`Nothing in ${activeView.name} yet`,
                'This saved view matches on senders, subjects, and tags saved on this device. New matching mail will land here.',
                <Button className="mi-btn" onClick={() => setActiveViewId(null)}>Back to Inbox</Button>)
            : threads.length > 0 && folder === 'inbox' && segment !== 'noise'
              ? emptyPanel('No mail in this segment',
                  `${threads.length} conversation${threads.length === 1 ? '' : 's'} loaded — read mail with nobody waiting collects under Noise, and everything is under All mail. Nothing is hidden.`,
                  <>
                    <Button className="mi-btn" onClick={() => setSegment('noise')}>Show Noise</Button>
                    <Button className="mi-btn" onClick={() => goFolder('all')}>All mail</Button>
                  </>)
            : folder === 'favorites'
              ? emptyPanel('No favorite emails', 'Star an email in Stone or Gmail to keep it here. Gmail starred mail syncs here automatically.',
                  <Button className="mi-btn" onClick={() =>
                    toast('success', 'Favorites', 'Hover a row and press the star, or select a row and press S. Favorites are saved on this device.')}>
                    Documentation
                  </Button>)
              : folder === 'drafts'
                ? emptyPanel('No drafts', 'Gmail drafts sync here, and reply drafts you start in Stone are saved on this device until you send them.',
                    <Button className="mi-btn" onClick={() => setCompose({})}>New email</Button>)
                : folder === 'reminders'
                  ? emptyPanel('No reminders', 'Snooze an email to return to it later. It comes back to your inbox at the time you pick.',
                      <Button className="mi-btn" onClick={() => goFolder('inbox')}>Back to Inbox</Button>)
                  : folder === 'sent'
                    ? emptyPanel('Nothing sent yet', 'Mail you sent from Gmail or Stone lands here, in order. Nothing is hidden.')
                    : folder === 'shared'
                      ? emptyPanel('Nothing shared yet', 'Conversations assigned to a teammate land here, so the whole team can see who owns what.')
                      : folder === 'spam'
                      ? emptyPanel('No spam', 'Gmail spam syncs here. There is none in the last 90 days.')
                      : folder === 'trash'
                        ? emptyPanel('Trash is empty', 'Gmail trash syncs here. Done archives a thread instead of deleting it.')
                        : folder === 'archived'
                        ? emptyPanel('Nothing archived yet', 'Done archives a thread here instead of deleting it, so customer history is never destroyed.')
                        : folder === 'inbox' && segment === 'focus'
                          ? emptyPanel('Nothing needs you right now', 'Focus is mail waiting on your reply, plus unread mail from linked CRM customers.')
                          : folder === 'inbox' && segment === 'noise'
                            ? emptyPanel('No noise', 'Read mail with nobody waiting and no CRM link — bulk and notification-like — collects here, out of Signal.')
                            : mailAccount?.provider === 'gmail' && (mailAccount.gmailSyncStatus === 'syncing' || !mailAccount.gmailBackfillCompletedAt)
                              ? emptyPanel('Syncing your Gmail inbox…', 'Importing the last 90 days of your Gmail inbox now (up to 2,000 emails per sync; more continues automatically). Refresh in a moment, or use Sync now in Conversations settings.')
                              : mailAccount?.provider === 'gmail' && mailAccount.gmailSyncStatus === 'error'
                                ? emptyPanel('Gmail sync hit a problem', `Your mailbox is connected, but the last sync failed${mailAccount.gmailSyncError ? `: ${mailAccount.gmailSyncError}` : ''}. Try Sync now in Conversations settings.`)
                                : mailAccount?.provider === 'gmail'
                                  ? emptyPanel('No email to show yet', mailAccount.allowColdInbound === false
                                      ? 'Gmail is connected and synced, but no recent inbox mail passed the filters for this account (promotions, social, and automated mail are excluded, and new senders are filtered). Turn on "Receive email from new senders" in Conversations settings to let all mail through.'
                                      : 'Gmail is connected and synced, and all inbox mail comes through — there is just no recent email to show yet. New mail will land here.')
                                  : emptyPanel('No conversations yet', 'Customer email and live chat land here in one inbox.',
                                <>
                                  <Button className="mi-btn" onClick={() => setCompose({})}>New email</Button>
                                  <Button className="mi-btn" onClick={() => setConnectOpen(true)}>Connect Gmail</Button>
                                </>)
      )}
      {visibleThreads.map((t) => {
        const key = threadKey(t.source, t.id);
        const isSelected = selected?.id === t.id && selected?.source === t.source;
        const unread = t.unreadCount > 0;
        const isChecked = checked.has(key);
        const isStarred = t.starred === true || starred.has(key);
        const group = dateGroupLabel(t.lastActivityAt);
        const showGroup = group !== lastGroup;
        lastGroup = group;
        return (
          <div key={key}>
            {showGroup && group !== 'Today' && <p className="mi-date-group">{group}</p>}
            <div
              role="button"
              tabIndex={0}
              data-checked={isChecked || undefined}
              aria-current={isSelected || undefined}
              aria-label={`${unread ? `Unread, ${t.unreadCount} messages, ` : ''}from ${t.contactLabel}${t.subject ? `, ${t.subject}` : ''}`}
              onClick={() => selectThread(t)}
              onDoubleClick={() => selectThread(t, true)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectThread(t, true); }
              }}
              className="mi-row flex cursor-pointer items-center gap-2 focus-visible:outline-2 focus-visible:outline-[var(--mi-secondary)]"
            >
              <span className="flex w-4 shrink-0 items-center justify-center">
                {isChecked ? (
                  <Button className="mi-check" iconOnly role="checkbox" aria-checked
                    aria-label={`Deselect ${t.contactLabel}`}
                    onClick={(e) => { e.stopPropagation(); toggleChecked(t); }}
                    icon={<Check className="h-3 w-3" aria-hidden />} />
                ) : unread ? (
                  <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-[var(--mi-text)]" />
                ) : null}
              </span>
              <span className={unread ? 'text-[var(--mi-secondary)]' : 'text-[var(--mi-muted)]'}><ChannelIcon channel={t.channel} /></span>
              <span className="mi-sender flex w-[150px] shrink-0 items-center gap-1.5">
                {draftThreadKeys.has(key) && <span className="mi-draft-pill">Draft</span>}
                <span
                  className={`min-w-0 truncate text-[13.5px] ${unread ? 'font-semibold text-[var(--mi-text)]' : 'font-medium text-[var(--mi-secondary)]'}`}
                  title={t.contactLabel}
                >
                  {folder === 'sent' ? 'me' : t.contactLabel}
                </span>
              </span>
              <span className="ml-1 min-w-0 flex-1 truncate text-[13.5px]">
                <span className="font-medium text-[var(--mi-text)]">
                  {t.subject
                    || (['email', 'gmail', 'outlook'].includes(t.channel)
                      ? '(no subject)'
                      : t.preview || '(no subject)')}
                </span>
                {t.preview && t.preview !== t.subject
                  && (t.subject || ['email', 'gmail', 'outlook'].includes(t.channel)) && (
                  <span className="text-[var(--mi-muted)]"> {t.preview}</span>
                )}
                {t.status === 'snoozed' && t.snoozedUntil && (
                  <span className="ml-2 text-[12px] text-[var(--mi-muted)]">
                    snoozed until {new Date(t.snoozedUntil).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                  </span>
                )}
              </span>
              <span className="mi-date-cell relative flex w-[72px] shrink-0 items-center justify-end pr-1.5">
                <span className="mi-row-date whitespace-nowrap text-[12.5px] tabular-nums text-[var(--mi-muted)]"
                  title={t.lastActivityAt ? new Date(t.lastActivityAt).toLocaleString() : undefined}>
                  {rowDateLabel(t.lastActivityAt)}
                </span>
                <span className="mi-hover-actions absolute right-0 flex items-center gap-0.5">
                  <Button className="mi-row-action" iconOnly aria-pressed={isStarred}
                    aria-label={isStarred ? `Remove ${t.contactLabel} from Favorites` : `Add ${t.contactLabel} to Favorites`}
                    title="Favorite (S)"
                    onClick={(e) => { e.stopPropagation(); toggleStar(t); }}
                    icon={<Star className="h-4 w-4" fill={isStarred ? 'currentColor' : 'none'} aria-hidden />} />
                  <Button className="mi-row-action" iconOnly
                    aria-label={t.status === 'archived' ? `Reopen ${t.contactLabel}` : `Done — archive ${t.contactLabel}`}
                    title="Done (E)"
                    onClick={(e) => {
                      e.stopPropagation();
                      patchFor(t, { status: t.status === 'archived' ? 'open' : 'archived' });
                    }}
                    icon={t.status === 'archived'
                      ? <ArchiveRestore className="h-4 w-4" aria-hidden />
                      : <Check className="h-4 w-4" aria-hidden />} />
                  <Button className="mi-row-action" iconOnly
                    aria-label={`Actions for ${t.contactLabel}`}
                    title="Actions (⌘K)"
                    onClick={(e) => { e.stopPropagation(); setSelected({ source: t.source, id: t.id }); setPaletteFor(t); }}
                    icon={<Command className="h-4 w-4" aria-hidden />} />
                </span>
              </span>
            </div>
          </div>
        );
      })}
      <div ref={sentinelRef} aria-hidden className="h-1" />
      {listQ.isFetchingNextPage ? (
        <p className="px-4 py-3 text-center text-[12.5px] text-[var(--mi-muted)]">Loading more…</p>
      ) : listQ.hasNextPage ? (
        <div className="flex justify-center px-4 py-3">
          <Button className="mi-btn" onClick={() => listQ.fetchNextPage()}>Load more conversations</Button>
        </div>
      ) : null}
    </div>
  );

  const rightPanel = selected && thread ? (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-1 px-3 py-3" role="tablist" aria-label="AI and contact">
        <Button className="mi-right-tab flex-1" role="tab" aria-selected={rightTab === 'ai'}
          icon={<Sparkles className="h-3.5 w-3.5" aria-hidden />}
          onClick={() => setRightTab('ai')}>AI</Button>
        <Button className="mi-right-tab flex-1" role="tab" aria-selected={rightTab === 'profile'}
          onClick={() => setRightTab('profile')}>Contact Profile</Button>
        <Button className="mi-icon-btn" iconOnly aria-label="Close AI and contact profile panel" title="Close panel"
          onClick={closeRight}
          icon={<X className="h-4 w-4" aria-hidden />} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {rightTab === 'ai' ? (
          <div className="px-4 pb-6">
            <p className="text-[13px] leading-5 text-[var(--mi-muted)]">
              AI works inside this conversation. A draft lands in the reply box for
              your exact review — nothing sends until you press Send.
            </p>
            <div className="mt-4 space-y-2">
              <Button className="mi-btn w-full justify-start" loading={copilotLoading === 'draft'}
                disabled={!!copilotLoading}
                icon={<Sparkles className="h-4 w-4" aria-hidden />}
                onClick={() => runCopilot('draft')}>
                Draft reply
                <span className="mi-kbd ml-auto">A</span>
              </Button>
              <Button className="mi-btn w-full justify-start" loading={copilotLoading === 'summarize'}
                disabled={!!copilotLoading}
                icon={<FileText className="h-4 w-4" aria-hidden />}
                onClick={() => runCopilot('summarize')}>
                Summarize thread
              </Button>
              <Button className="mi-btn w-full justify-start" loading={copilotLoading === 'action-items'}
                disabled={!!copilotLoading}
                icon={<CheckSquare className="h-4 w-4" aria-hidden />}
                onClick={() => runCopilot('action-items')}>
                Extract action items
              </Button>
            </div>
            {copilotOutput && (
              <div className="mi-thread-card mt-4 p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[13.5px] font-semibold text-[var(--mi-text)]">{copilotOutput.title}</p>
                  <Button className="mi-row-action" iconOnly aria-label="Dismiss AI output"
                    onClick={() => setCopilotOutput(null)}
                    icon={<X className="h-4 w-4" aria-hidden />} />
                </div>
                <p className="mt-2 whitespace-pre-wrap text-[13.5px] leading-5 text-[var(--mi-secondary)]">
                  {copilotOutput.content}
                </p>
                {copilotOutput.title === 'Action items' && (
                  <Button className="mi-btn mt-3" icon={<CheckSquare className="h-4 w-4" aria-hidden />}
                    onClick={() => openContextAction('task')}>
                    Create task
                  </Button>
                )}
              </div>
            )}
            <div className="mt-6 border-t border-[var(--mi-border)] pt-4">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--mi-muted)]">
                Coming with Texts
              </p>
              <p className="mt-2 text-[13px] leading-5 text-[var(--mi-muted)]">
                When texting is connected, the same AI draft, summary and action
                items will work on text threads, with opt-in checked before any send.
              </p>
            </div>
          </div>
        ) : (
          <InboxContextPanel
            key={`${selected.source}:${selected.id}`}
            thread={thread}
            actionRequest={actionRequest}
            onLinkContact={async (contactId) => {
              await patchMutation.mutateAsync({ source: selected.source, id: selected.id, patch: { contactId } });
            }}
          />
        )}
      </div>
    </div>
  ) : null;

  const threadPane = selected && thread ? (
    <main aria-label="Conversation" className="flex min-h-0 min-w-0 flex-1 flex-col">
      {/* Thread header */}
      <div className="flex shrink-0 items-center gap-1.5 px-3 py-3 sm:px-4">
        <Button className="mi-btn mi-btn-ghost shrink-0" aria-label="Back to list"
          onClick={backToList}
          icon={<ArrowLeft className="h-4 w-4" aria-hidden />}>
          Back
        </Button>
        <InitialsDisc label={thread.contactLabel} avatarUrl={thread.contactAvatarUrl} size={30} />
        <div className="min-w-0 flex-1 px-1">
          <p className="truncate text-[14px] font-semibold text-[var(--mi-text)]">{thread.contactLabel}</p>
          <p className="truncate text-[12px] text-[var(--mi-muted)]">
            {thread.channelLabel}
            {thread.contactEmail ? ` · ${thread.contactEmail}` : ''}
            {thread.status !== 'open' ? ` · ${thread.status}` : ''}
            {thread.assignedUserId ? ` · ${memberName(thread.assignedUserId)}` : ' · Unassigned'}
          </p>
        </div>
        <span className="hidden lg:contents">
          <Menu groups={assignGroupsFor(thread)} label="Assign" />
          <Menu groups={snoozeGroupsFor(thread)} label="Snooze" />
        </span>
        <Button className="mi-icon-btn" iconOnly
          aria-label={thread.status === 'archived' ? 'Reopen' : 'Done — archive'}
          title="Done (E)"
          disabled={patchMutation.isPending}
          onClick={() => patchFor(thread, { status: thread.status === 'archived' ? 'open' : 'archived' })}
          icon={thread.status === 'archived'
            ? <ArchiveRestore className="h-4 w-4" aria-hidden />
            : <Archive className="h-4 w-4" aria-hidden />} />
        <Button className="mi-icon-btn" iconOnly aria-label="Conversation actions" title="Actions (⌘K)"
          onClick={() => setPaletteFor(thread)}
          icon={<Command className="h-4 w-4" aria-hidden />} />
        <Button className="mi-icon-btn" iconOnly
          aria-label={showRight || rightSheet ? 'Hide AI and contact profile panel' : 'Show AI and contact profile panel'}
          title={showRight || rightSheet ? 'Hide profile panel' : 'Show profile panel'}
          aria-pressed={showRight || rightSheet}
          onClick={toggleRight}
          icon={<PanelRight className="h-4 w-4" aria-hidden />} />
      </div>

      <div
        ref={streamRef}
        className="relative min-h-0 flex-1 overflow-y-auto px-3 pb-4 sm:px-5"
        onScroll={(e) => {
          const el = e.currentTarget;
          nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
          if (nearBottomRef.current) setNewBelow(0);
        }}
      >
        {thread.subject && (
          <h2 className="mx-auto max-w-[76ch] pb-1 pt-2 text-[24px] font-semibold leading-8 text-[var(--mi-text)]">
            {thread.subject}
          </h2>
        )}
        <div className="mx-auto flex max-w-[76ch] flex-wrap items-center gap-x-2 gap-y-1.5 pb-2 text-[12.5px] text-[var(--mi-muted)]">
          <span>
            {thread.contactLabel}
            {thread.contactEmail ? ` <${thread.contactEmail}>` : ''} · You
            {thread.assignedUserId ? ` · Assigned to ${memberName(thread.assignedUserId)}` : ''}
          </span>
          {(thread.tags ?? []).map((tag) => (
            <span key={tag} className="rounded-full border border-[var(--mi-border)] bg-[var(--mi-card)] px-2 py-0.5 text-[11px] font-medium text-[var(--mi-secondary)]">
              {tag}
            </span>
          ))}
          <Button className="mi-btn mi-btn-ghost" onClick={() => openRight('profile')}>
            <TagIcon className="h-3.5 w-3.5" aria-hidden /> Details
          </Button>
          {!thread.contactId && thread.contactEmail && (
            <Button className="mi-btn mi-btn-ghost" onClick={() => openRight('profile')}>
              <Plus className="h-3.5 w-3.5" aria-hidden /> Add to contacts
            </Button>
          )}
        </div>
        {threadQ.isLoading && messages.length === 0 && (
          <p className="mx-auto max-w-[76ch] py-4 text-[13px] text-[var(--mi-muted)]">Loading messages…</p>
        )}
        {threadQ.isError && (
          <div className="mx-auto max-w-[76ch] py-10 text-center">
            <p className="text-[15px] font-semibold text-[var(--mi-text)]">This conversation could not load</p>
            <Button className="mi-btn mt-4" onClick={() => threadQ.refetch()}>Retry</Button>
          </div>
        )}
        <MessageStream
          messages={messages}
          customerLabel={thread.contactLabel}
          channelLabel={thread.channelLabel}
          onRetry={(body) => sendMutation.mutate({ body })}
        />
      </div>
      {newBelow > 0 && (
        <div className="flex shrink-0 justify-center pb-2">
          <Button className="mi-btn" onClick={() => scrollToBottom(true)}>
            <ChevronDown className="h-4 w-4" aria-hidden /> {newBelow} new
          </Button>
        </div>
      )}

      {/* Reply composer */}
      <div className="shrink-0 px-3 pb-3 sm:px-5 sm:pb-4">
        <div className="mx-auto max-w-[76ch]">
          {dndBlocked && (
            <p role="alert" className="mb-2 flex items-center gap-1.5 rounded-[12px] border border-[var(--mi-border)] bg-[var(--mi-card)] px-3 py-2 text-[13px] text-[var(--mi-text)]">
              <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden />
              Do Not Contact is on for this customer — email replies are blocked.
            </p>
          )}
          {!dndBlocked && suppression && thread.channel !== 'live_chat' && (
            <p role="alert" className="mb-2 flex items-center gap-1.5 rounded-[12px] border border-[var(--mi-border)] bg-[var(--mi-card)] px-3 py-2 text-[13px] text-[var(--mi-secondary)]">
              <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden />
              Suppressed for marketing ({suppression.reason}). A direct reply still sends.
            </p>
          )}
          {aiDraft && (
            <div className="mb-2 flex items-center gap-2 rounded-[12px] border border-[var(--mi-border)] bg-[var(--mi-card)] px-3 py-2">
              <Sparkles className="h-4 w-4 shrink-0 text-[var(--mi-muted)]" aria-hidden />
              <p className="flex-1 text-[13px] text-[var(--mi-secondary)]">
                AI draft — review before sending. Nothing sends until you press Send.
              </p>
              <Button className="mi-btn mi-btn-ghost" onClick={() => { updateDraft(''); setAiDraft(false); }}>
                Discard
              </Button>
            </div>
          )}
          {sendError && (
            <p role="alert" className="mb-2 rounded-[12px] border border-[var(--mi-border)] bg-[var(--mi-card)] px-3 py-2 text-[13px] text-[var(--mi-text)]">
              {sendError}
            </p>
          )}
          {!replyExpanded && !dndBlocked ? (
            <div className="mi-reply-box flex items-center gap-2 py-2 pl-4 pr-2">
              <Button className="mi-btn mi-btn-ghost flex-1 justify-start text-[var(--mi-muted)]"
                onClick={() => {
                  setReplyExpanded(true);
                  requestAnimationFrame(() => composerRef.current?.focus());
                }}>
                Reply to {thread.contactLabel}…
              </Button>
              <Button className="mi-btn" loading={copilotLoading === 'draft'}
                disabled={!!copilotLoading}
                icon={<Sparkles className="h-4 w-4" aria-hidden />}
                onClick={() => runCopilot('draft')}>
                Draft reply
              </Button>
            </div>
          ) : (
          <div className="mi-reply-box px-4 pb-2.5 pt-3">
            <TextAreaField
              ref={composerRef}
              className="mi-borderless"
              value={draft}
              onChange={(e) => updateDraft(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  if (draft.trim() && !sendMutation.isPending && !dndBlocked) {
                    sendMutation.mutate({ body: draft, private: privateNote });
                  }
                }
              }}
              rows={Math.min(8, Math.max(2, draft.split('\n').length + 1))}
              placeholder={
                dndBlocked
                  ? 'Do Not Contact is on — replies are blocked'
                  : privateNote
                    ? 'Private note for your team…'
                    : `Reply via ${thread.channelLabel}…`
              }
              aria-label={privateNote ? 'Private note' : `Reply via ${thread.channelLabel}`}
              disabled={dndBlocked}
            />
            <div className="mt-1 flex flex-wrap items-center gap-1">
              <Button className="mi-btn mi-btn-ghost" loading={copilotLoading === 'draft'}
                disabled={!!copilotLoading}
                icon={<Sparkles className="h-4 w-4" aria-hidden />}
                onClick={() => runCopilot('draft')}>
                Draft reply
              </Button>
              <Menu groups={templateGroups} label="Templates" />
              {selected.source === 'live' ? (
                <Button className="mi-btn mi-btn-ghost" aria-pressed={privateNote}
                  onClick={() => setPrivateNote((v) => !v)}>
                  {privateNote ? 'Private note on' : 'Private note'}
                </Button>
              ) : (
                <Button className="mi-btn mi-btn-ghost" disabled
                  title="Private notes are not available on email threads yet — use an internal note on the customer.">
                  Private note
                </Button>
              )}
              <span className="flex-1" />
              <span className="mr-2 hidden text-[12px] text-[var(--mi-muted)] sm:inline">
                {draft.trim() ? 'Draft saved · ' : ''}⌘↵ to send
              </span>
              <Button className="mi-send" iconOnly
                aria-label={privateNote ? 'Save note' : 'Send reply'}
                title={privateNote ? 'Save note' : 'Send'}
                disabled={!draft.trim() || dndBlocked}
                loading={sendMutation.isPending}
                onClick={() => sendMutation.mutate({ body: draft, private: privateNote })}
                icon={<Send className="h-4 w-4" aria-hidden />} />
            </div>
          </div>
          )}
        </div>
      </div>
    </main>
  ) : null;

  const textsPanel = (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-[680px]">
        <span className="inline-flex items-center gap-2 rounded-full border border-[var(--mi-border)] bg-[var(--mi-card)] px-3 py-1 text-[12px] font-medium text-[var(--mi-secondary)]">
          <MessageSquare className="h-3.5 w-3.5" aria-hidden /> Texts — coming soon
        </span>
        <h2 className="mt-4 text-[24px] font-semibold leading-8 text-[var(--mi-text)]">
          Text conversations will live here, next to email.
        </h2>
        <p className="mt-2 text-[14px] leading-6 text-[var(--mi-secondary)]">
          No texting number is connected yet, so nothing here can send and no
          charge can happen. This is the design and data model, ready for a
          Twilio connection when you approve it.
        </p>
        <div className="mi-card mt-6 space-y-0 p-2">
          {[
            ['One inbox', 'Text threads use the same rows, triage, star, snooze and done as email — the type icon tells them apart.'],
            ['Opt-in first', 'A customer must opt in before the first text. Opt-outs stop sends immediately and show on the thread.'],
            ['Segment counter', 'The composer counts characters and segments live (160 GSM-7 / 70 unicode), so cost is never a surprise.'],
            ['AI, same rules', 'Draft, summarize and action items work on text threads. A draft still waits for your exact Send.'],
            ['Quiet hours', 'Sends outside business hours wait for the morning unless you override on the exact message.'],
          ].map(([title, body]) => (
            <div key={title} className="flex gap-3 border-b border-[var(--mi-border)] px-4 py-3.5 last:border-b-0">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--mi-muted)]" aria-hidden />
              <p className="text-[13.5px] leading-5 text-[var(--mi-secondary)]">
                <span className="font-semibold text-[var(--mi-text)]">{title}. </span>{body}
              </p>
            </div>
          ))}
        </div>
        <div className="mt-6 flex flex-wrap gap-2">
          <Button className="mi-btn mi-btn-primary" icon={<MessageSquare className="h-4 w-4" aria-hidden />}
            onClick={() => setCompose({ channel: 'texts' })}>
            Preview the text composer
          </Button>
          <Button className="mi-btn" onClick={() => goFolder('inbox')}>Back to Inbox</Button>
        </div>
        <p className="mt-4 text-[12.5px] text-[var(--mi-muted)]">
          Connecting texting later needs your exact approval first: a Twilio
          account, a number, and the per-message cost stated up front.
        </p>
      </div>
    </div>
  );

  const unconnectedCopy: Record<string, [string, string]> = {
    scheduled: [
      'No scheduled emails',
      'Scheduled send is not connected yet. The schedule menu in Compose shows the design and saves a draft instead — nothing is queued, so nothing can send late or twice.',
    ],
    spam: [
      'No spam here',
      'Spam filtering is not connected yet. Your mailbox provider still filters spam before mail reaches Stone — nothing is being silently dropped by Stone.',
    ],
    trash: [
      'Trash is empty',
      'Trash is not connected yet. Done archives a thread instead of deleting it, so customer history is never destroyed from the inbox.',
    ],
  };
  const unconnectedPanel = UNCONNECTED_FOLDERS.includes(folder)
    ? emptyPanel(unconnectedCopy[folder][0], unconnectedCopy[folder][1],
        <Button className="mi-btn" onClick={() => goFolder('inbox')}>Back to Inbox</Button>)
    : null;

  const libraryPanel = library ? (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-[680px]">
        <h2 className="text-[18px] font-semibold capitalize text-[var(--mi-text)]">{library}</h2>
        <p className="mt-1 text-[13px] text-[var(--mi-muted)]">
          {selected && thread
            ? `From the open conversation with ${thread.contactLabel}.`
            : 'Open a conversation first — its attachments, links and images collect here.'}
        </p>
        <div className="mt-5 space-y-2">
          {(library === 'attachments' ? libraryItems.attachments
            : library === 'links' ? libraryItems.links
            : libraryItems.images).map((url) => (
            <a key={url} href={url} target="_blank" rel="noreferrer"
              className="mi-thread-card flex items-center gap-3 px-4 py-3 text-[13.5px] text-[var(--mi-secondary)] transition-colors duration-100 hover:bg-[var(--mi-raised)] hover:text-[var(--mi-text)]">
              {library === 'attachments' ? <Paperclip className="h-4 w-4 shrink-0" aria-hidden />
                : library === 'links' ? <Link2 className="h-4 w-4 shrink-0" aria-hidden />
                : <ImageIcon className="h-4 w-4 shrink-0" aria-hidden />}
              <span className="min-w-0 flex-1 truncate">{url}</span>
            </a>
          ))}
          {selected && (library === 'attachments' ? libraryItems.attachments
            : library === 'links' ? libraryItems.links
            : libraryItems.images).length === 0 && (
            <p className="py-10 text-center text-[13.5px] text-[var(--mi-muted)]">
              No {library} in this conversation yet.
            </p>
          )}
        </div>
        <Button className="mi-btn mt-6" onClick={() => setLibrary(null)}>Back to Inbox</Button>
      </div>
    </div>
  ) : null;

  // The opened email replaces the list (and its header) in the content
  // area; folders stay. Library/Texts/unconnected panels keep their own
  // screens, so they never count as a replaced list.
  const threadReplacesList = showThreadPane && !library
    && folder !== 'texts' && chip !== 'texts' && !unconnectedPanel;

  return (
    <div className="macro-inbox relative flex h-full min-h-0 w-full overflow-hidden">
      {/* Folder sidebar — inline on md+, drawer on mobile */}
      {!foldersHidden && (
        <aside aria-label="Inbox folders" className="mi-folders hidden shrink-0 md:block">
          {sidebar}
        </aside>
      )}
      {foldersOpen && (
        <div className="fixed inset-0 z-[80] md:hidden" role="dialog" aria-modal="true" aria-label="Inbox folders">
          <div className="absolute inset-0 bg-[var(--ds-overlay)]" onClick={() => setFoldersOpen(false)} />
          <aside className="mi-folders absolute bottom-0 left-0 top-0">
            {sidebar}
          </aside>
        </div>
      )}

      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        {expired.length > 0 && !compose && (
          <div role="alert" className="flex shrink-0 items-center gap-3 border-b border-[var(--mi-border)] bg-[var(--mi-card)] px-4 py-2">
            <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--mi-text)]" aria-hidden />
            <p className="flex-1 text-[13px] text-[var(--mi-secondary)]">
              <span className="font-semibold text-[var(--mi-text)]">{expired[0].email ?? 'Gmail'}</span>{' '}
              connection expired. New mail will not arrive until you reconnect.
            </p>
            <Button className="mi-btn" onClick={() => navigate('/conversations/settings/channels')}>
              Reconnect
            </Button>
          </div>
        )}

        {compose ? (
          <MacroCompose
            init={compose}
            onClose={() => setCompose(null)}
            onSent={(id) => {
              setCompose(null);
              setSelected({ source: 'legacy', id });
              setThreadOpen(true);
              setThreadOpen(true);
            }}
            onAiDraft={selected ? () => runCopilot('draft', selected) : null}
            fromAccount={mailAccount?.email || mailAccount?.label || null}
          />
        ) : (
          <>
            {/* List header (Jack's screenshots): title + Focus/Signal/
                Noise segmented left; filter / dark +New / search circles
                right. Hidden while an email replaces the list. */}
            {!threadReplacesList && (
            <div className="relative flex min-h-[56px] shrink-0 flex-wrap items-center gap-2 px-3 py-2 sm:h-[56px] sm:flex-nowrap sm:pb-0 sm:pl-5 sm:pr-6 sm:pt-2">
              <Button className="mi-circle-btn md:hidden" iconOnly aria-label="Open folders"
                onClick={() => setFoldersOpen(true)}
                icon={<PanelLeft className="h-4 w-4" aria-hidden />} />
              {foldersHidden && (
                <Button className="mi-circle-btn hidden md:inline-flex" iconOnly
                  aria-label="Show folders" title="Show folders"
                  onClick={() => setFoldersHidden(false)}
                  icon={<PanelLeft className="h-4 w-4" aria-hidden />} />
              )}
              <h1 className="shrink-0 truncate text-[14px] font-semibold text-[var(--mi-text)]">
                {library
                  ? library[0].toUpperCase() + library.slice(1)
                  : activeView
                    ? activeView.name
                    : createViewOpen
                      ? 'New view'
                      : FOLDER_LABELS[folder]}
              </h1>
              {folder === 'inbox' && !library && !activeView && (
                <div className="mi-segmented order-last ml-0 w-full justify-center sm:order-none sm:ml-3 sm:w-auto" role="group" aria-label="Inbox triage">
                  {SEGMENTS.map((t) => (
                    <Button key={t.id} className="mi-segment" aria-pressed={segment === t.id}
                      onClick={() => setSegment(t.id)}>
                      {t.label}
                    </Button>
                  ))}
                </div>
              )}
              <span className="flex-1" />
              {createViewOpen && (
                <>
                  <Button className="mi-btn mi-btn-primary !h-[32px]" onClick={saveView}>Save view</Button>
                  <Button className="mi-btn mi-btn-ghost" onClick={() => setCreateViewOpen(false)}>Cancel</Button>
                </>
              )}
              {searchOpen ? (
                <span className="relative w-full max-w-[420px]">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--mi-muted)]" aria-hidden />
                  <TextField
                    ref={searchRef}
                    className="mi-search w-full"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setSearchInput('');
                        setSearch('');
                        setSearchOpen(false);
                      }
                    }}
                    placeholder="Search conversations"
                    aria-label="Search conversations"
                  />
                  <Button className="mi-row-action absolute right-1.5 top-1/2 -translate-y-1/2" iconOnly
                    aria-label="Close search (Esc)"
                    onClick={() => { setSearchInput(''); setSearch(''); setSearchOpen(false); }}
                    icon={<X className="h-4 w-4" aria-hidden />} />
                </span>
              ) : (
                <>
                  <span className="relative">
                    <Button className="mi-circle-btn" iconOnly
                      aria-label="Filter conversations" title="Filter"
                      aria-haspopup="menu" aria-expanded={menu === 'filter'}
                      aria-pressed={view !== 'all' || undefined}
                      onClick={() => setMenu(menu === 'filter' ? null : 'filter')}
                      icon={<PhFunnel size={16} aria-hidden />} />
                    {menu === 'filter' && popMenu('Filter', [
                      ...([
                        ['all', 'All conversations'],
                        ['unread', 'Unread'],
                        ['unassigned', 'Unassigned'],
                        ['mine', 'Assigned to me'],
                        ['snoozed', 'Snoozed (Reminders)'],
                        ['archived', 'Done (Archived)'],
                      ] as [View, string][]).map(([v, label]) => ({
                        id: `filter-${v}`, label, checked: view === v,
                        onSelect: () => { setCtxView(v as any); setLibrary(null); },
                      })),
                      {
                        id: 'filter-note', label: 'Focus / Signal / Noise',
                        hint: 'Focus: waiting on you or unread from a linked customer. Noise: read, nobody waiting, no CRM link.',
                        disabled: true, onSelect: () => {},
                      },
                      {
                        id: 'lib-attachments', label: 'Attachments in open thread',
                        onSelect: () => setLibrary('attachments'),
                      },
                      {
                        id: 'lib-links', label: 'Links in open thread',
                        onSelect: () => setLibrary('links'),
                      },
                      {
                        id: 'lib-images', label: 'Images in open thread',
                        onSelect: () => setLibrary('images'),
                      },
                    ], 'right')}
                  </span>
                  <span className="relative">
                    <Button className="mi-new-pill" aria-haspopup="menu"
                      aria-expanded={menu === 'new-header'}
                      onClick={() => setMenu(menu === 'new-header' ? null : 'new-header')}>
                      <PhPlus size={15} aria-hidden /> New
                    </Button>
                    {menu === 'new-header' && popMenu('New', newMenuItems, 'right')}
                  </span>
                  <Button className="mi-circle-btn" iconOnly
                    aria-label="Search conversations" title="Search (/)"
                    onClick={() => setSearchOpen(true)}
                    icon={<PhSearch size={16} aria-hidden />} />
                </>
              )}
            </div>
            )}

            {/* Body */}
            {library ? libraryPanel
              : folder === 'texts' || chip === 'texts' ? textsPanel
              : unconnectedPanel ? unconnectedPanel
              : (
                <div className="flex min-h-0 flex-1">
                  {/* List — stays mounted (hidden) while an email is open
                      so folder/search/scroll are exactly as left. */}
                  <nav
                    aria-label="Conversations"
                    className={`${threadReplacesList ? 'hidden' : 'flex'} min-w-0 flex-1 flex-col`}
                  >
                    {listBody}
                  </nav>
                  {/* Opened email, in place of the list — not a new panel */}
                  {threadReplacesList && (
                    <div className="flex min-w-0 flex-1">
                      {threadPane ?? (
                        <main aria-label="Conversation" className="flex min-h-0 min-w-0 flex-1 flex-col">
                          <div className="flex shrink-0 items-center px-3 py-3 sm:px-4">
                            <Button className="mi-btn mi-btn-ghost shrink-0" aria-label="Back to list"
                              onClick={backToList}
                              icon={<ArrowLeft className="h-4 w-4" aria-hidden />}>
                              Back
                            </Button>
                          </div>
                          <p className="px-6 py-16 text-center text-[13.5px] text-[var(--mi-muted)]">
                            Loading conversation…
                          </p>
                        </main>
                      )}
                    </div>
                  )}
                </div>
              )}
          </>
        )}

        {/* Bulk action pill (X select) */}
        {checkedThreads.length > 0 && !compose && !threadReplacesList && (
          <div className="mi-bulk-pill" role="toolbar" aria-label="Bulk actions">
            <span className="pr-2 text-[13px] font-semibold text-[var(--mi-text)]">
              {checkedThreads.length} selected
            </span>
            <Button className="mi-btn mi-btn-ghost" icon={<Check className="h-4 w-4" aria-hidden />}
              onClick={() => bulk('Done', (t) => unifiedInboxApi.patchThread(t.source, t.id, { status: 'archived' }))}>
              Done
            </Button>
            <Button className="mi-btn mi-btn-ghost" icon={<Clock className="h-4 w-4" aria-hidden />}
              onClick={() => bulk('Snoozed', (t) => unifiedInboxApi.patchThread(t.source, t.id, { snoozedUntil: snoozeUntil(24) }))}>
              Snooze
            </Button>
            <Button className="mi-btn mi-btn-ghost" icon={<Mail className="h-4 w-4" aria-hidden />}
              onClick={() => bulk('Marked read', (t) => unifiedInboxApi.markRead(t.source, t.id))}>
              Mark read
            </Button>
            <Button className="mi-btn mi-btn-ghost" icon={<Star className="h-4 w-4" aria-hidden />}
              onClick={() => {
                const next = new Set(starred);
                checkedThreads.forEach((t) => next.add(threadKey(t.source, t.id)));
                setStarred(next);
                toast('success', `Added ${checkedThreads.length} to Favorites on this device`);
                setChecked(new Set());
              }}>
              Favorite
            </Button>
            <Button className="mi-icon-btn" iconOnly aria-label="Clear selection"
              onClick={() => setChecked(new Set())}
              icon={<X className="h-4 w-4" aria-hidden />} />
          </div>
        )}
      </div>

      {/* Right AI | Contact Profile — inline on wide, sheet below */}
      {selected && thread && showRight && !compose && (
        <aside aria-label="AI and contact" className="hidden w-[330px] shrink-0 border-l border-[var(--mi-border)] bg-[var(--mi-panel)] min-[1500px]:block">
          {rightPanel}
        </aside>
      )}
      {selected && thread && (
        <SidePanel open={rightSheet} title="AI | Contact Profile" onClose={closeRight} width={400}>
          <div className="macro-inbox -mx-4 -my-4 h-full">{rightPanel}</div>
        </SidePanel>
      )}

      {/* Connect email (Jack's screenshot) — Gmail is the real path;
          Outlook/Other are honest-disabled, never faked. */}
      {connectOpen && (
        <div className="mi-modal-overlay" role="dialog" aria-modal="true" aria-label="Connect email"
          onClick={() => setConnectOpen(false)}>
          <div className="mi-modal w-[440px]" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-1 border-b border-[var(--mi-border)] px-4 py-1.5">
              <Button className="mi-row-action !h-7 !w-7" iconOnly aria-label="Close connect email"
                onClick={() => setConnectOpen(false)}
                icon={<X className="h-4 w-4" aria-hidden />} />
              <h2 className="text-[14px] font-semibold text-[var(--mi-text)]">Connect email</h2>
            </div>
            <div className="space-y-3 px-5 pb-6 pt-6">
              <Button className="mi-connect-row" disabled={connectingGmail}
                onClick={() => { void connectGmail(); }}>
                <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" className="shrink-0">
                  <path fill="#4285f4" d="M2 20h4V10L2 7v13z" />
                  <path fill="#34a853" d="M18 20h4V7l-4 3v10z" />
                  <path fill="#fbbc04" d="M18 4v6l-6-4.5L6 10V4l6 4.5L18 4z" />
                  <path fill="#ea4335" d="M6 10V4L2 7l4 3zM18 10l4-3-4-3v6z" />
                </svg>
                <span className="flex-1 text-left">{connectingGmail ? 'Connecting to Google…' : 'Gmail'}</span>
                <ChevronRight className="h-4 w-4 text-[var(--mi-muted)]" aria-hidden />
              </Button>
              <Button className="mi-connect-row" disabled
                aria-label="Outlook / Microsoft 365 — not available at launch. Connect Gmail instead."
                title="Outlook is not available at launch. Connect Gmail instead.">
                <span aria-hidden className="mi-outlook-mark">O</span>
                <span className="flex-1 text-left">
                  Outlook / Microsoft 365
                  <span className="mi-beta-pill">Beta</span>
                </span>
                <ChevronRight className="h-4 w-4 text-[var(--mi-muted)]" aria-hidden />
              </Button>
              <Button className="mi-connect-row" disabled
                aria-label="Other — not connected yet. Connect Gmail instead."
                title="Other providers are not connected yet. Connect Gmail instead.">
                <Mail className="h-4 w-4 text-[var(--mi-secondary)]" aria-hidden />
                <span className="flex-1 text-left">
                  Other
                  <span className="mi-beta-pill">Beta</span>
                </span>
                <ChevronRight className="h-4 w-4 text-[var(--mi-muted)]" aria-hidden />
              </Button>
              <p className="pt-3 text-[12.5px] text-[var(--mi-muted)]">
                Keep all permissions checked on the next screen.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Save view (Jack's screenshot) — device-local until a server
          model exists; matching runs over real thread fields. */}
      {createViewOpen && (
        <div className="mi-modal-overlay" role="dialog" aria-modal="true" aria-label="Save view"
          onClick={() => setCreateViewOpen(false)}>
          <div className="mi-modal max-h-[calc(100vh-48px)] w-[600px] overflow-y-auto px-6 py-5"
            onClick={(e) => e.stopPropagation()}>
            <h2 className="text-[17px] font-semibold text-[var(--mi-text)]">Save view</h2>
            <label className="mi-view-label" htmlFor="mi-view-name">Name</label>
            <TextField id="mi-view-name" className="mi-view-field" value={viewDraft.name}
              autoFocus
              onChange={(e) => setViewDraft({ ...viewDraft, name: e.target.value })}
              aria-label="View name" />
            <div className="mi-agents-note mt-3.5 flex gap-2.5 rounded-[10px] px-3.5 py-3">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[var(--mi-secondary)]" aria-hidden />
              <p className="text-[13px] leading-5 text-[var(--mi-secondary)]">
                Agents can also create Saved Views. Just tell the agent what you want, and
                they will set it up for you.
              </p>
            </div>
            <label className="mi-view-label" htmlFor="mi-view-people">People</label>
            <TextField id="mi-view-people" className="mi-view-field" value={viewDraft.people}
              placeholder="Add people, companies, or domains"
              onChange={(e) => setViewDraft({ ...viewDraft, people: e.target.value })}
              aria-label="People" />
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[12.5px] text-[var(--mi-muted)]">Match from</span>
              {['From', 'To', 'Cc', 'Bcc'].map((m) => (
                <Button key={m} className="mi-match-chip"
                  aria-pressed={viewDraft.matchFrom.includes(m)}
                  onClick={() => setViewDraft({
                    ...viewDraft,
                    matchFrom: viewDraft.matchFrom.includes(m)
                      ? viewDraft.matchFrom.filter((x) => x !== m)
                      : [...viewDraft.matchFrom, m],
                  })}>
                  {m}
                </Button>
              ))}
            </div>
            <label className="mi-view-label" htmlFor="mi-view-subject">Subject contains</label>
            <TextField id="mi-view-subject" className="mi-view-field" value={viewDraft.subject}
              placeholder="Words or phrases, separated by commas"
              onChange={(e) => setViewDraft({ ...viewDraft, subject: e.target.value })}
              aria-label="Subject contains" />
            <label className="mi-view-label" htmlFor="mi-view-tags">Tags</label>
            <TextField id="mi-view-tags" className="mi-view-field" value={viewDraft.tags}
              placeholder="Add tags"
              onChange={(e) => setViewDraft({ ...viewDraft, tags: e.target.value })}
              aria-label="Tags" />
            <Button className="mi-btn mi-btn-ghost mt-4 !px-0" aria-expanded={viewDraft.advanced}
              onClick={() => setViewDraft({ ...viewDraft, advanced: !viewDraft.advanced })}>
              Advanced settings
              <ChevronRight className={`h-4 w-4 transition-transform ${viewDraft.advanced ? 'rotate-90' : ''}`} aria-hidden />
            </Button>
            {viewDraft.advanced && (
              <div className="mt-1 space-y-1">
                <Button className="mi-pop-item" aria-pressed={viewDraft.unreadOnly}
                  onClick={() => setViewDraft({ ...viewDraft, unreadOnly: !viewDraft.unreadOnly })}>
                  <span className="flex w-4 items-center justify-center">
                    {viewDraft.unreadOnly && <Check className="h-4 w-4" aria-hidden />}
                  </span>
                  Only unread
                </Button>
                <Button className="mi-pop-item" aria-pressed={viewDraft.linkedOnly}
                  onClick={() => setViewDraft({ ...viewDraft, linkedOnly: !viewDraft.linkedOnly })}>
                  <span className="flex w-4 items-center justify-center">
                    {viewDraft.linkedOnly && <Check className="h-4 w-4" aria-hidden />}
                  </span>
                  Only linked CRM customers
                </Button>
                <p className="px-2.5 pt-1 text-[12px] text-[var(--mi-muted)]">
                  Saved on this device until saved views sync to your workspace.
                </p>
              </div>
            )}
            <div className="mt-6 flex items-center justify-end gap-2">
              <Button className="mi-btn mi-btn-ghost" onClick={() => setCreateViewOpen(false)}>Cancel</Button>
              <Button className="mi-btn mi-btn-primary" onClick={saveView}>Save view</Button>
            </div>
          </div>
        </div>
      )}

      {paletteFor && (
        <MacroCommandPalette
          title={paletteFor === 'general' ? 'Search actions…' : `Actions for ${paletteFor.contactLabel}…`}
          groups={paletteGroups(paletteFor)}
          onClose={() => setPaletteFor(null)}
        />
      )}
    </div>
  );
}

function MessageStream({
  messages,
  customerLabel,
  channelLabel,
  onRetry,
}: {
  messages: UnifiedMessage[];
  customerLabel: string;
  channelLabel: string;
  onRetry: (body: string) => void;
}) {
  let lastDay = '';
  return (
    <div className="mx-auto max-w-[76ch]">
      {messages.map((m) => {
        const day = dayLabel(m.createdAt);
        const showDay = day !== lastDay;
        lastDay = day;
        const outbound = m.direction === 'outbound';
        const senderName = m.private
          ? 'Private note'
          : outbound
            ? `You · via ${channelLabel}`
            : customerLabel;
        return (
          <div key={m.id}>
            {showDay && (
              <div className="my-4 flex items-center gap-3" aria-hidden>
                <span className="h-px flex-1 bg-[var(--mi-border)]" />
                <span className="text-[12px] text-[var(--mi-muted)]">{day}</span>
                <span className="h-px flex-1 bg-[var(--mi-border)]" />
              </div>
            )}
            <article className={`mi-thread-card mt-3 px-4 py-3.5 ${m.private ? 'border-dashed' : ''}`}>
              <header className="flex items-center gap-2.5">
                <InitialsDisc label={outbound ? 'You' : customerLabel} size={26} />
                <span className="text-[13.5px] font-semibold text-[var(--mi-text)]">{senderName}</span>
                <span className="text-[12px] text-[var(--mi-muted)]">{clockLabel(m.createdAt)}</span>
                {m.status === 'sending' && (
                  <span className="text-[12px] text-[var(--mi-muted)]">Sending…</span>
                )}
              </header>
              <div className="mt-2">
                <MessageBody body={m.body} />
              </div>
              {m.status === 'failed' && (
                <p className="mt-2 flex items-center gap-2 text-[13px] text-[var(--mi-text)]">
                  Failed to send.
                  <Button className="mi-btn" onClick={() => onRetry(m.body)}>Retry</Button>
                </p>
              )}
            </article>
          </div>
        );
      })}
      {messages.length === 0 && (
        <p className="py-6 text-[13px] text-[var(--mi-muted)]">No messages in this thread yet.</p>
      )}
    </div>
  );
}

function MessageBody({ body }: { body: string }) {
  const [showQuoted, setShowQuoted] = useState(false);
  const lines = body.split('\n');
  const quoteAt = lines.findIndex(
    (l) => l.trim().startsWith('>') || /^On .+ wrote:$/.test(l.trim()),
  );
  const main = quoteAt > 0 ? lines.slice(0, quoteAt).join('\n').trimEnd() : body;
  const quoted = quoteAt > 0 ? lines.slice(quoteAt).join('\n') : null;
  return (
    <>
      <p className="whitespace-pre-wrap break-words text-[14px] leading-[22px] text-[var(--mi-secondary)]">{main}</p>
      {quoted && (
        <>
          <Button className="mi-btn mi-btn-ghost mt-1" aria-expanded={showQuoted}
            onClick={() => setShowQuoted((v) => !v)}>
            {showQuoted ? 'Hide quoted text' : 'Show quoted text'}
          </Button>
          {showQuoted && (
            <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-5 text-[var(--mi-muted)]">{quoted}</p>
          )}
        </>
      )}
    </>
  );
}
