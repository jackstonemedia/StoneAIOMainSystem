/**
 * Inbox — Macro-standard 1:1 surface, Stone identity (no Macro assets).
 * Page-local dark neutrals (macro-inbox.css): #0E0E0E/#121212/#171717/
 * #1F1F1F, border #262626, text #FFF, secondary #C7C7C7, muted #818181,
 * white primary, radius 8/12/24/full. Motion: menu 120ms, modal 160ms,
 * hover 100ms, ease-out, no bounce.
 *
 * Live path preserved exactly: /conversations → this component over BOTH
 * conversation stores; a thread's `source` decides where reply/mark-read/
 * assign/snooze/archive goes. AI draft lands in the composer — Send on
 * visible text is the exact approval; nothing auto-sends.
 *
 * Texts is Twilio-ready design/data-model only: folder + All/Email/Texts
 * chips + compose preview with a real segment counter. No Twilio
 * account, no spend, no live SMS — the send control is disabled with
 * the reason on screen. Starred/saved views/drafts counts are device-
 * local until a server model exists; Scheduled/Sent/Spam/Trash and
 * Library say plainly what is and is not connected.
 *
 * Keys: J/K move, X select (bulk pill), Cmd/Ctrl+K command palette
 * (context-first), R reply, F forward, E done, H snooze, L label,
 * A AI draft, / search, Esc closes search/palette.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive, ArchiveRestore, ArrowLeft, CalendarClock, Check, CheckSquare, ChevronDown,
  Clock, Command, FileText, FolderOpen, Globe, Image as ImageIcon, Inbox, Link2,
  Mail, MessageCircle, MessageSquare, PanelRight, Paperclip, PenLine, Plus, Reply,
  Search, Send, ShieldAlert, Sparkles, Star, Tag as TagIcon, Trash2, X,
} from 'lucide-react';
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
import { useConversationsCtx } from '../context/ConversationsContext';
import InboxContextPanel, { type ContextAction } from './InboxContextPanel';
import MacroCompose, { type ComposeInit } from './MacroCompose';
import MacroCommandPalette, { type PaletteGroup } from './MacroCommandPalette';
import {
  dateGroupLabel, extractLibrary, parseSavedViews, parseStringSet, rowDateLabel,
  threadKey, toggleStarred, UNCONNECTED_FOLDERS,
  type ChannelChip, type MacroFolder, type SavedView,
} from './macroInboxModel';
import { InitialsDisc, clockLabel, dayLabel, waitingLabel } from './inboxShared';
import './macro-inbox.css';

type View = 'all' | 'unassigned' | 'mine' | 'unread' | 'snoozed' | 'archived';
const TRIAGE: { id: View; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'unread', label: 'Unread' },
  { id: 'snoozed', label: 'Snoozed' },
  { id: 'archived', label: 'Done' },
];
const FOLDER_LABELS: Record<MacroFolder, string> = {
  inbox: 'Inbox', texts: 'Texts', starred: 'Starred', drafts: 'Drafts',
  scheduled: 'Scheduled', sent: 'Sent', spam: 'Spam', trash: 'Trash',
};

function ChannelIcon({ channel }: { channel: string }) {
  const cls = 'h-3.5 w-3.5 shrink-0';
  if (channel === 'live_chat') return <Globe className={cls} aria-hidden />;
  if (channel === 'sms') return <MessageSquare className={cls} aria-hidden />;
  if (channel === 'email' || channel === 'gmail' || channel === 'outlook') {
    return <Mail className={cls} aria-hidden />;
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
  const { view: ctxView, setView: setCtxView, search, setSearch } = useConversationsCtx();
  const view = (ctxView as View) || 'all';

  const [folder, setFolder] = useState<MacroFolder>('inbox');
  const [chip, setChip] = useState<ChannelChip>('all');
  const [library, setLibrary] = useState<'attachments' | 'links' | 'images' | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchInput, setSearchInput] = useState(search);
  const [selected, setSelected] = useState<{ source: UnifiedSource; id: string } | null>(null);
  const [mobileThread, setMobileThread] = useState(false);
  const [threadOpen, setThreadOpen] = useState(false); // reading pane off → full thread
  const [readingPane, setReadingPane] = useState(() => {
    try { return localStorage.getItem('inbox-reading-pane') !== '0'; } catch { return true; }
  });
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
  const [showRight, setShowRight] = useState(() => {
    try { return localStorage.getItem('inbox-context-open') !== '0'; } catch { return true; }
  });
  const [rightSheet, setRightSheet] = useState(false);
  const [actionRequest, setActionRequest] = useState<{ action: Exclude<ContextAction, null>; nonce: number } | null>(null);
  const [newBelow, setNewBelow] = useState(0);
  const [addingView, setAddingView] = useState(false);
  const [newViewName, setNewViewName] = useState('');
  const [foldersOpen, setFoldersOpen] = useState(false); // mobile drawer
  const streamRef = useRef<HTMLDivElement>(null);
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
    if (view === 'unread') p.unreadOnly = true;
    else if (view === 'unassigned') p.assignedUserId = 'unassigned';
    else if (view === 'mine') p.assignedUserId = 'me';
    else if (view === 'snoozed') p.status = 'snoozed';
    else if (view === 'archived') p.status = 'archived';
    if (chip === 'email') p.channel = 'email';
    return p;
  }, [search, view, chip]);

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
  const total = listQ.data?.pages[0]?.total ?? 0;
  const unreadTotal = listQ.data?.pages[0]?.unreadTotal ?? 0;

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

  const visibleThreads = useMemo(() => {
    if (folder === 'starred') return threads.filter((t) => starred.has(threadKey(t.source, t.id)));
    if (folder === 'drafts') return threads.filter((t) => draftThreadKeys.has(threadKey(t.source, t.id)));
    return threads;
  }, [threads, folder, starred, draftThreadKeys]);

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

  // Deep link: id alone does not say which store; try list, then both.
  useEffect(() => {
    if (!initialId || selected) return;
    const inList = threads.find((t) => t.id === initialId);
    if (inList) {
      setSelected({ source: inList.source, id: inList.id });
      setMobileThread(true);
      return;
    }
    if (!listQ.isLoading) {
      (async () => {
        for (const source of ['legacy', 'live'] as const) {
          try {
            await unifiedInboxApi.getThread(source, initialId);
            setSelected({ source, id: initialId });
            setMobileThread(true);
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

  type Patch = { assignedUserId?: string | null; status?: string; snoozedUntil?: string | null; contactId?: string | null };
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
      setRightTab('ai');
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
    if (!viaKeyboard) setMobileThread(true);
    if (open || (!readingPane && !viaKeyboard)) setThreadOpen(true);
  };
  const openRight = (tab: 'ai' | 'profile') => {
    setRightTab(tab);
    if (window.matchMedia('(max-width: 1499px)').matches) setRightSheet(true);
    else setShowRight(true);
  };
  const openContextAction = (action: Exclude<ContextAction, null>) => {
    setActionRequest({ action, nonce: Date.now() });
    openRight('profile');
  };
  const toggleRight = () => {
    if (window.matchMedia('(max-width: 1499px)').matches) {
      setRightSheet(true);
    } else {
      setShowRight((v) => {
        try { localStorage.setItem('inbox-context-open', v ? '0' : '1'); } catch { /* pref only */ }
        return !v;
      });
    }
  };
  const toggleReadingPane = () => {
    setReadingPane((v) => {
      try { localStorage.setItem('inbox-reading-pane', v ? '0' : '1'); } catch { /* pref only */ }
      return !v;
    });
    setThreadOpen(false);
  };
  const toggleStar = (t: UnifiedThread) =>
    setStarred(toggleStarred(starred, threadKey(t.source, t.id)));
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
        setMobileThread(true); setThreadOpen(true); setReplyExpanded(true);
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
  }, [visibleThreads, selected, selectedThread, paletteFor, compose, starred, readingPane]);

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

  const folderCount = (f: MacroFolder): string => {
    if (f === 'inbox') return unreadTotal > 0 ? String(unreadTotal) : '';
    if (f === 'texts') return 'Soon';
    if (f === 'starred') return starred.size > 0 ? String(starred.size) : '';
    if (f === 'drafts') return draftThreadKeys.size > 0 ? String(draftThreadKeys.size) : '';
    return '—';
  };

  const goFolder = (f: MacroFolder) => {
    setFolder(f);
    setLibrary(null);
    setFoldersOpen(false);
    setMobileThread(false);
    setThreadOpen(false);
    if (f !== 'texts') setChip((c) => (c === 'texts' ? 'all' : c));
  };
  const goChip = (c: ChannelChip) => {
    setChip(c);
    setLibrary(null);
    if (c === 'texts') setFolder('texts');
    else if (folder === 'texts') setFolder('inbox');
    setFoldersOpen(false);
  };
  const applySavedView = (v: SavedView) => {
    setFolder(v.folder);
    setCtxView(v.view as any);
    setChip(v.channel);
    setSearchInput(v.search);
    setLibrary(null);
    setFoldersOpen(false);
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
    const isStarred = starred.has(threadKey(t.source, t.id));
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
            id: 'star', label: isStarred ? 'Remove star' : 'Star conversation', shortcut: 'S',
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
            onSelect: () => { selectThread(t); openRight('profile'); },
          })),
          {
            id: 'add-label', label: 'Add label…', shortcut: 'L',
            hint: t.contactId ? 'In Contact Profile' : 'Link a customer first',
            icon: <TagIcon className="h-4 w-4" aria-hidden />,
            onSelect: () => { selectThread(t); openRight('profile'); },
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

  const splitThread = readingPane && !!selected && !threadOpen;
  const showThreadPane = !!selected && !!thread && (splitThread || threadOpen || mobileThread);

  const sidebar = (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto px-3 py-3">
      {/* Account card */}
      <div className="mi-account flex items-center gap-2.5 px-3 py-2.5">
        <InitialsDisc label={mailAccount?.label || mailAccount?.email || 'Stone AIO'} size={32} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-semibold text-[var(--mi-text)]">
            {mailAccount?.label || mailAccount?.email || 'No mailbox connected'}
          </p>
          <p className="truncate text-[12px] text-[var(--mi-muted)]">
            {mailAccount
              ? `${mailAccount.provider === 'gmail' ? 'Gmail' : 'Outlook'}${mailAccount.isActive ? '' : ' · reconnect needed'}`
              : 'Connect Gmail to receive mail'}
          </p>
        </div>
        <Menu
          label=""
          align="left"
          groups={[{
            label: 'Setup',
            items: [
              { id: 'channels', label: 'Channels', onSelect: () => navigate('/conversations/settings/channels') },
              { id: 'live-chat', label: 'Live chat', onSelect: () => navigate('/conversations/settings/live-chat') },
              { id: 'templates', label: 'Templates', onSelect: () => navigate('/conversations/settings/templates') },
              { id: 'tags', label: 'Tags', onSelect: () => navigate('/conversations/settings/tags') },
            ],
          }]}
        />
      </div>

      {/* All / Email / Texts chips */}
      <div className="mt-3 flex gap-1.5" role="group" aria-label="Channel">
        {(['all', 'email', 'texts'] as ChannelChip[]).map((c) => (
          <Button key={c} className="mi-chip flex-1" aria-pressed={chip === c}
            onClick={() => goChip(c)}>
            {c === 'all' ? 'All' : c === 'email' ? 'Email' : 'Texts'}
          </Button>
        ))}
      </div>

      <Button className="mi-btn mi-btn-primary mt-3 w-full" icon={<PenLine className="h-4 w-4" aria-hidden />}
        onClick={() => setCompose({})}>
        Compose
      </Button>

      {/* Folders */}
      <nav aria-label="Folders" className="mt-4 space-y-0.5">
        {(Object.keys(FOLDER_LABELS) as MacroFolder[]).map((f) => {
          const Icon = f === 'inbox' ? Inbox
            : f === 'texts' ? MessageSquare
            : f === 'starred' ? Star
            : f === 'drafts' ? FileText
            : f === 'scheduled' ? CalendarClock
            : f === 'sent' ? Send
            : f === 'spam' ? ShieldAlert
            : Trash2;
          return (
            <Button key={f} className="mi-folder"
              aria-current={folder === f && !library ? 'page' : undefined}
              title={UNCONNECTED_FOLDERS.includes(f) ? 'Not connected yet — open to see what happens today' : undefined}
              onClick={() => goFolder(f)}>
              <Icon className="h-4 w-4 shrink-0 text-[var(--mi-muted)]" aria-hidden />
              <span className="flex-1 text-left">{FOLDER_LABELS[f]}</span>
              {folderCount(f) && <span className="mi-count">{folderCount(f)}</span>}
            </Button>
          );
        })}
      </nav>

      {/* Library */}
      <p className="mi-section-label mt-5">Library</p>
      <nav aria-label="Library" className="mt-1.5 space-y-0.5">
        {([
          ['attachments', 'Attachments', Paperclip, libraryItems.attachments.length],
          ['links', 'Links', Link2, libraryItems.links.length],
          ['images', 'Images', ImageIcon, libraryItems.images.length],
        ] as const).map(([id, label, Icon, count]) => (
          <Button key={id} className="mi-folder"
            aria-current={library === id ? 'page' : undefined}
            title="From the open conversation"
            onClick={() => { setLibrary(id); setFoldersOpen(false); setMobileThread(false); }}>
            <Icon className="h-4 w-4 shrink-0 text-[var(--mi-muted)]" aria-hidden />
            <span className="flex-1 text-left">{label}</span>
            {selected && count > 0 && <span className="mi-count">{count}</span>}
          </Button>
        ))}
      </nav>

      {/* Saved views */}
      <div className="mt-5 flex items-center">
        <p className="mi-section-label flex-1">Saved views</p>
        <Button className="mi-row-action" iconOnly aria-label="Add saved view"
          onClick={() => setAddingView((v) => !v)}
          icon={<Plus className="h-4 w-4" aria-hidden />} />
      </div>
      <nav aria-label="Saved views" className="mt-1.5 space-y-0.5">
        {([
          ['unassigned', 'Unassigned'],
          ['mine', 'Assigned to me'],
          ['unread', 'Unread'],
          ['snoozed', 'Snoozed'],
          ['archived', 'Done'],
        ] as [View, string][]).map(([v, label]) => (
          <Button key={v} className="mi-folder"
            aria-current={folder === 'inbox' && view === v && !library ? 'page' : undefined}
            onClick={() => { setFolder('inbox'); setLibrary(null); setCtxView(v as any); setFoldersOpen(false); }}>
            <FolderOpen className="h-4 w-4 shrink-0 text-[var(--mi-muted)]" aria-hidden />
            <span className="flex-1 text-left">{label}</span>
          </Button>
        ))}
        {savedViews.map((v) => (
          <div key={v.id} className="group flex items-center">
            <Button className="mi-folder flex-1" onClick={() => applySavedView(v)}>
              <FolderOpen className="h-4 w-4 shrink-0 text-[var(--mi-muted)]" aria-hidden />
              <span className="flex-1 truncate text-left">{v.name}</span>
            </Button>
            <Button className="mi-row-action opacity-0 group-hover:opacity-100" iconOnly
              aria-label={`Delete saved view ${v.name}`}
              onClick={() => persistViews(savedViews.filter((x) => x.id !== v.id))}
              icon={<X className="h-3.5 w-3.5" aria-hidden />} />
          </div>
        ))}
        {addingView && (
          <div className="px-1 pt-1">
            <TextField
              value={newViewName}
              onChange={(e) => setNewViewName(e.target.value)}
              placeholder="View name, press Enter"
              aria-label="Saved view name"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newViewName.trim()) {
                  persistViews([...savedViews, {
                    id: `view-${Date.now()}`, name: newViewName.trim(),
                    folder, view, channel: chip, search: searchInput,
                  }]);
                  setNewViewName('');
                  setAddingView(false);
                  toast('success', 'Saved view added on this device');
                }
                if (e.key === 'Escape') setAddingView(false);
              }}
            />
            <p className="px-1 pt-1.5 text-[11.5px] text-[var(--mi-muted)]">
              Saves the current folder, triage, channel and search on this device.
            </p>
          </div>
        )}
      </nav>

      <div className="mt-auto pt-5">
        <p className="px-2.5 text-[11.5px] leading-5 text-[var(--mi-muted)]">
          <span className="mi-kbd">J/K</span> · <span className="mi-kbd">X</span> select ·{' '}
          <span className="mi-kbd">⌘K</span>
        </p>
      </div>
    </div>
  );

  // ── List rows with date groups ──
  let lastGroup = '';
  const listBody = (
    <div className="min-h-0 flex-1 overflow-y-auto pb-24 pt-1">
      {listQ.isLoading && threads.length === 0 && (
        <div aria-hidden className="space-y-1 px-3 py-2">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="mi-skeleton h-[42px]" />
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
        <div className="px-6 py-16 text-center">
          <p className="text-[15px] font-semibold text-[var(--mi-text)]">
            {search.trim() ? `No matches for “${search.trim()}”`
              : folder === 'starred' ? 'Nothing starred yet'
              : folder === 'drafts' ? 'No drafts on this device'
              : view === 'unread' ? 'You are caught up'
              : view === 'archived' ? 'Nothing done yet'
              : view === 'snoozed' ? 'Nothing snoozed'
              : 'No conversations yet'}
          </p>
          <p className="mx-auto mt-1 max-w-[420px] text-[13px] text-[var(--mi-muted)]">
            {folder === 'starred'
              ? 'Hover a row and press the star, or select a row and press S. Stars are saved on this device.'
              : folder === 'drafts'
                ? 'Reply drafts you start are saved here on this device until you send them.'
                : view === 'all' && folder === 'inbox'
                  ? 'Customer email and live chat land here in one inbox.'
                  : undefined}
          </p>
          <div className="mt-4 flex justify-center gap-2">
            {search.trim() ? (
              <Button className="mi-btn" onClick={() => { setSearchInput(''); setSearch(''); }}>Clear search</Button>
            ) : view === 'all' && folder === 'inbox' ? (
              <>
                <Button className="mi-btn mi-btn-primary" onClick={() => setCompose({})}>Compose</Button>
                <Button className="mi-btn" onClick={() => navigate('/conversations/settings/channels')}>Connect Gmail</Button>
              </>
            ) : null}
          </div>
        </div>
      )}
      {visibleThreads.map((t) => {
        const key = threadKey(t.source, t.id);
        const isSelected = selected?.id === t.id && selected?.source === t.source;
        const unread = t.unreadCount > 0;
        const isChecked = checked.has(key);
        const isStarred = starred.has(key);
        const group = dateGroupLabel(t.lastActivityAt);
        const showGroup = group !== lastGroup;
        lastGroup = group;
        const waiting = waitingLabel(t.waitingSince);
        return (
          <div key={key}>
            {showGroup && <p className="mi-date-group">{group}</p>}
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
              className="mi-row flex cursor-pointer items-center gap-2.5 focus-visible:outline-2 focus-visible:outline-[var(--mi-secondary)]"
            >
              <span className="flex w-4 shrink-0 items-center justify-center">
                {isChecked ? (
                  <Button className="mi-check" iconOnly role="checkbox" aria-checked
                    aria-label={`Deselect ${t.contactLabel}`}
                    onClick={(e) => { e.stopPropagation(); toggleChecked(t); }}
                    icon={<Check className="h-3 w-3" aria-hidden />} />
                ) : unread ? (
                  <span aria-hidden className="h-2 w-2 rounded-full bg-[var(--mi-text)]" />
                ) : null}
              </span>
              <span className="text-[var(--mi-muted)]"><ChannelIcon channel={t.channel} /></span>
              <span
                className={`mi-sender w-[180px] shrink-0 truncate text-[13.5px] ${unread ? 'font-semibold text-[var(--mi-text)]' : 'font-medium text-[var(--mi-secondary)]'}`}
                title={t.contactLabel}
              >
                {t.contactLabel}
                {t.assignedUserId && (
                  <span className="font-normal text-[var(--mi-muted)]"> · {memberName(t.assignedUserId)}</span>
                )}
              </span>
              <span className="min-w-0 flex-1 truncate text-[13.5px]">
                <span className={unread ? 'font-semibold text-[var(--mi-text)]' : 'font-medium text-[var(--mi-secondary)]'}>
                  {t.subject || t.preview || '(no subject)'}
                </span>
                {t.subject && t.preview && (
                  <span className="text-[var(--mi-muted)]"> — {t.preview}</span>
                )}
                {(t.tags ?? []).slice(0, 2).map((tag) => (
                  <span key={tag} className="ml-2 rounded-full border border-[var(--mi-border)] bg-[var(--mi-card)] px-2 py-0.5 text-[11px] font-medium text-[var(--mi-secondary)]">
                    {tag}
                  </span>
                ))}
                {waiting && t.status === 'open' && (
                  <span className="ml-2 text-[12px] text-[var(--mi-muted)]">{waiting}</span>
                )}
                {t.status === 'snoozed' && t.snoozedUntil && (
                  <span className="ml-2 text-[12px] text-[var(--mi-muted)]">
                    snoozed until {new Date(t.snoozedUntil).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                  </span>
                )}
              </span>
              <span className="mi-date-cell relative flex w-[92px] shrink-0 items-center justify-end">
                <span className="mi-row-date whitespace-nowrap text-[12.5px] tabular-nums text-[var(--mi-muted)]"
                  title={t.lastActivityAt ? new Date(t.lastActivityAt).toLocaleString() : undefined}>
                  {unread && t.unreadCount > 1 && (
                    <span className="mi-unread-count">{t.unreadCount} · </span>
                  )}{rowDateLabel(t.lastActivityAt)}
                </span>
                <span className="mi-hover-actions absolute right-0 flex items-center gap-0.5">
                  <Button className="mi-row-action" iconOnly aria-pressed={isStarred}
                    aria-label={isStarred ? `Unstar ${t.contactLabel}` : `Star ${t.contactLabel}`}
                    title="Star (S)"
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
      {listQ.isFetchingNextPage && (
        <p className="px-4 py-3 text-center text-[12.5px] text-[var(--mi-muted)]">Loading more…</p>
      )}
    </div>
  );

  const rightPanel = selected && thread ? (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-1 px-3 py-2.5" role="tablist" aria-label="AI and contact">
        <Button className="mi-right-tab flex-1" role="tab" aria-selected={rightTab === 'ai'}
          icon={<Sparkles className="h-3.5 w-3.5" aria-hidden />}
          onClick={() => setRightTab('ai')}>AI</Button>
        <Button className="mi-right-tab flex-1" role="tab" aria-selected={rightTab === 'profile'}
          onClick={() => setRightTab('profile')}>Contact Profile</Button>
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
      <div className="flex shrink-0 items-center gap-1.5 px-3 py-2.5 sm:px-4">
        <Button className="mi-icon-btn md:hidden" iconOnly aria-label="Back to conversations"
          onClick={() => { setMobileThread(false); setThreadOpen(false); }}
          icon={<ArrowLeft className="h-4 w-4" aria-hidden />} />
        {threadOpen && !mobileThread && (
          <Button className="mi-icon-btn hidden md:inline-flex" iconOnly aria-label="Back to list"
            onClick={() => setThreadOpen(false)}
            icon={<ArrowLeft className="h-4 w-4" aria-hidden />} />
        )}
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
        <Button className="mi-icon-btn" iconOnly aria-label="AI and contact panel" title="AI | Contact Profile"
          aria-pressed={showRight}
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
      'Scheduled send is not connected yet',
      'The schedule menu in Compose shows the design and saves a draft instead. Nothing is queued, so nothing can send late or twice.',
    ],
    sent: [
      'Sent is not a separate folder yet',
      'Threads you have replied to stay in Inbox with your reply inside the thread, in order. Nothing is hidden.',
    ],
    spam: [
      'Spam filtering is not connected yet',
      'Your mailbox provider still filters spam before mail reaches Stone. Nothing here is being silently dropped by Stone.',
    ],
    trash: [
      'Trash is not connected yet',
      'Done archives a thread instead of deleting it, so customer history is never destroyed from the inbox.',
    ],
  };
  const unconnectedPanel = UNCONNECTED_FOLDERS.includes(folder) ? (
    <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-6 py-16">
      <div className="max-w-[480px] text-center">
        <p className="text-[17px] font-semibold text-[var(--mi-text)]">{unconnectedCopy[folder][0]}</p>
        <p className="mt-2 text-[13.5px] leading-6 text-[var(--mi-muted)]">{unconnectedCopy[folder][1]}</p>
        <Button className="mi-btn mt-5" onClick={() => goFolder('inbox')}>Back to Inbox</Button>
      </div>
    </div>
  ) : null;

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

  return (
    <div className="macro-inbox relative flex h-full min-h-0 w-full overflow-hidden">
      {/* Folder sidebar — inline on md+, drawer on mobile */}
      <aside aria-label="Inbox folders" className="mi-folders hidden shrink-0 md:block">
        {sidebar}
      </aside>
      {foldersOpen && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Inbox folders">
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
              setMobileThread(true);
              setThreadOpen(true);
            }}
            onAiDraft={selected ? () => runCopilot('draft', selected) : null}
          />
        ) : (
          <>
            {/* Main header: title, segmented triage / inline search, actions */}
            <div className="flex h-[var(--ds-topbar-h)] shrink-0 items-center gap-2 border-b border-[var(--border)] bg-[var(--sidebar-bg)] px-3 sm:px-4">
              <Button className="mi-icon-btn md:hidden" iconOnly aria-label="Open folders"
                onClick={() => setFoldersOpen(true)}
                icon={<Inbox className="h-4 w-4" aria-hidden />} />
              <h1 className="shrink-0 text-[15px] font-semibold text-[var(--mi-text)]">
                {library ? library[0].toUpperCase() + library.slice(1) : FOLDER_LABELS[folder]}
              </h1>
              <span className="shrink-0 text-[12.5px] tabular-nums text-[var(--mi-muted)]">
                {folder === 'inbox' && !library
                  ? `${total}${unreadTotal > 0 ? ` · ${unreadTotal} unread` : ''}`
                  : folder === 'starred' || folder === 'drafts'
                    ? String(visibleThreads.length)
                    : ''}
              </span>
              <span className="flex-1" />
              {searchOpen ? (
                <span className="relative w-full max-w-[460px]">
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
                  <div className="mi-segmented mi-triage" role="group" aria-label="Triage">
                    {TRIAGE.map((t) => (
                      <Button key={t.id} className="mi-segment" aria-pressed={view === t.id}
                        onClick={() => { setFolder('inbox'); setLibrary(null); setCtxView(t.id as any); }}>
                        {t.label}
                      </Button>
                    ))}
                  </div>
                  <Button className="mi-icon-btn" iconOnly aria-label="Search conversations" title="Search (/)"
                    onClick={() => setSearchOpen(true)}
                    icon={<Search className="h-4 w-4" aria-hidden />} />
                </>
              )}
              <Button className="mi-icon-btn hidden md:inline-flex" iconOnly
                aria-label="Toggle reading pane" title="Reading pane"
                aria-pressed={readingPane}
                onClick={toggleReadingPane}
                icon={<PanelRight className="h-4 w-4" aria-hidden />} />
              <Button className="mi-btn mi-btn-primary" aria-label="Compose" icon={<PenLine className="h-4 w-4" aria-hidden />}
                onClick={() => setCompose({})}>
                <span className="hidden sm:inline">Compose</span>
              </Button>
            </div>

            {/* Body */}
            {library ? libraryPanel
              : folder === 'texts' || chip === 'texts' ? textsPanel
              : unconnectedPanel ? unconnectedPanel
              : (
                <div className="flex min-h-0 flex-1">
                  {/* List */}
                  <nav
                    aria-label="Conversations"
                    className={`${
                      showThreadPane && selected ? 'hidden min-[1101px]:flex' : 'flex'
                    } ${
                      splitThread
                        ? 'mi-split min-[1101px]:w-[380px] min-[1101px]:shrink-0 min-[1101px]:border-r min-[1101px]:border-[var(--mi-border)]'
                        : 'flex-1'
                    } ${threadOpen ? 'min-[1101px]:hidden' : ''} min-w-0 flex-col`}
                  >
                    {listBody}
                  </nav>
                  {/* Reading pane */}
                  {showThreadPane && (
                    <div className="flex min-w-0 flex-1">
                      {threadPane}
                    </div>
                  )}
                </div>
              )}
          </>
        )}

        {/* Bulk action pill (X select) */}
        {checkedThreads.length > 0 && !compose && (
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
                toast('success', `Starred ${checkedThreads.length} on this device`);
                setChecked(new Set());
              }}>
              Star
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
        <SidePanel open={rightSheet} title="AI | Contact Profile" onClose={() => setRightSheet(false)} width={400}>
          <div className="macro-inbox -mx-4 -my-4 h-full">{rightPanel}</div>
        </SidePanel>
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
