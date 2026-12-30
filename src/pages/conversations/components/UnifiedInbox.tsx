/**
 * Inbox — Teams-familiar three panes on the Contacts standard
 * (Inbox rebuild). One list + thread over BOTH conversation stores;
 * a thread's `source` decides where reply/mark-read/assign goes, so
 * delivery never changes. PageFrame (no AI header button), one
 * sidebar-colored header strip with a subtle divider, dense rich
 * thread rows, Teams-like bubble stream, AI draft into
 * the composer (draft only — Send is the exact approval), assign /
 * snooze / archive / mark-unread, templates + canned responses,
 * private notes on live threads, customer context pane with
 * task/estimate/invoice/book created in place. Mobile: one pane.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive, ArchiveRestore, ArrowLeft, CheckSquare, ChevronDown, Clock, FileText,
  Globe, Mail, MailOpen, MessageCircle, PanelRight, Plus, Send, ShieldAlert, Sparkles, UserRound, X,
} from 'lucide-react';
import { useUser } from '@clerk/react';
import {
  Button, ContextMenu, EmptyState, Menu, Modal, PageFrame, SearchInput, SidePanel, Tag,
  TextAreaField, Tooltip, useToast, type MenuGroup,
} from '../../../components/shared';
import { apiFetch } from '../../../lib/apiClient';
import { getSelectedWorkspaceId } from '../../../lib/workspaceSelection';
import { loadDraft, saveDraft, clearDraft, type DraftScope } from '../../../lib/inboxDrafts';
import { unifiedInboxApi, type UnifiedMessage, type UnifiedSource, type UnifiedThread } from '../../../lib/api/unified-inbox';
import { conversationsApi } from '../../../lib/api/conversations';
import { crmApi } from '../../../lib/api/crm';
import { useChannelConnections } from '../../../hooks/useConversations';
import { useConversationsCtx } from '../context/ConversationsContext';
import NewEmailConversationModal from './NewEmailConversationModal';
import InboxContextPanel, { type ContextAction } from './InboxContextPanel';
import { InitialsDisc, clockLabel, dayLabel, timeAgo, waitingLabel } from './inboxShared';

type View = 'all' | 'unassigned' | 'mine' | 'unread' | 'snoozed' | 'archived';
const VIEW_LABELS: Record<View, string> = {
  all: 'All', unassigned: 'Unassigned', mine: 'Assigned to me',
  unread: 'Unread', snoozed: 'Snoozed', archived: 'Archived',
};

function ChannelIcon({ channel }: { channel: string }) {
  if (channel === 'live_chat') return <Globe className="h-3.5 w-3.5" aria-hidden />;
  if (channel === 'email' || channel === 'gmail' || channel === 'outlook') return <Mail className="h-3.5 w-3.5" aria-hidden />;
  return <MessageCircle className="h-3.5 w-3.5" aria-hidden />;
}

function DisconnectedBanner() {
  const { data: connections = [] } = useChannelConnections();
  const navigate = useNavigate();
  const [dismissed, setDismissed] = useState(false);
  const expired = (connections as any[]).filter(
    (c) => c.status === 'expired' || (!c.isActive && c.provider !== 'twilio'),
  );
  if (expired.length === 0 || dismissed) return null;
  const label = expired[0].email ?? 'Gmail';
  return (
    <div role="alert" className="flex shrink-0 items-center gap-3 bg-[var(--ds-warning-bg)] px-4 py-2">
      <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--text-main)]" aria-hidden />
      <p className="flex-1 text-body text-[var(--text-main)]">
        <span className="font-semibold">{label}</span> connection expired. New mail will not arrive until you reconnect.
      </p>
      <Button onClick={() => navigate('/conversations/settings/channels')}>Reconnect</Button>
      <Button iconOnly aria-label="Dismiss" onClick={() => setDismissed(true)} icon={<X className="h-4 w-4" aria-hidden />} />
    </div>
  );
}

export default function UnifiedInbox({ initialId }: { initialId?: string | null }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { view: ctxView, setView: setCtxView, search, setSearch } = useConversationsCtx();
  const view = (ctxView as View) || 'all';
  const [channel, setChannel] = useState<'all' | 'email' | 'live_chat'>('all');
  const [searchInput, setSearchInput] = useState(search);
  const [selected, setSelected] = useState<{ source: UnifiedSource; id: string } | null>(null);
  const [mobileThread, setMobileThread] = useState(false);
  const [draft, setDraft] = useState('');
  const [aiDraft, setAiDraft] = useState(false);
  const [privateNote, setPrivateNote] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [copilotOutput, setCopilotOutput] = useState<{ title: string; content: string } | null>(null);
  const [copilotLoading, setCopilotLoading] = useState<string | null>(null);
  const [showContext, setShowContext] = useState(() => {
    try { return localStorage.getItem('inbox-context-open') !== '0'; } catch { return true; }
  });
  const [contextSheet, setContextSheet] = useState(false);
  const [rightTab, setRightTab] = useState<'ai'|'profile'>('ai');
  const [actionRequest, setActionRequest] = useState<{ action: Exclude<ContextAction, null>; nonce: number } | null>(null);
  const [newBelow, setNewBelow] = useState(0);
  const [rowMenu, setRowMenu] = useState<{ x: number; y: number; thread: UnifiedThread } | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [copilotError, setCopilotError] = useState<string | null>(null);
  const autoSelectedRef = useRef<string | null>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  const streamRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  const prevMsgCountRef = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput), 300);
    return () => clearTimeout(t);
  }, [searchInput, setSearch]);

  let clerkUserId = 'dev';
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    clerkUserId = useUser().user?.id ?? 'dev';
  } catch { /* dev auth bypass mounts no ClerkProvider */ }
  const draftScope: DraftScope | null = selected
    ? { workspaceId: getSelectedWorkspaceId() ?? 'default', userId: clerkUserId, source: selected.source, threadId: selected.id }
    : null;

  useEffect(() => {
    setDraft(draftScope ? loadDraft(draftScope) : '');
    setAiDraft(false);
    setPrivateNote(false);
    setCopilotOutput(null);
    setCopilotError(null);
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
    if (channel !== 'all') p.channel = channel;
    return p;
  }, [search, view, channel]);

  const listQ = useInfiniteQuery({
    queryKey: ['unified-inbox', 'list', listParams],
    queryFn: ({ pageParam }) => unifiedInboxApi.list({ ...listParams, page: pageParam, pageSize: 25 }),
    initialPageParam: 1,
    getNextPageParam: (last, pages) =>
      pages.reduce((n, p) => n + p.threads.length, 0) < last.total ? pages.length + 1 : undefined,
    staleTime: 5_000,
    retry: 1,
    refetchInterval: 10_000,
  });
  const threads: UnifiedThread[] = useMemo(() => {
    const seen = new Set<string>();
    const out: UnifiedThread[] = [];
    for (const page of listQ.data?.pages ?? []) {
      for (const t of page.threads) {
        const k = `${t.source}:${t.id}`;
        if (!seen.has(k)) { seen.add(k); out.push(t); }
      }
    }
    return out;
  }, [listQ.data]);
  const groupedThreads = useMemo(()=>[...threads].sort((a,b)=>Number(b.unreadCount>0||!!b.waitingSince)-Number(a.unreadCount>0||!!a.waitingSince)),[threads]);
  const total = listQ.data?.pages[0]?.total ?? 0;
  const unreadTotal = listQ.data?.pages[0]?.unreadTotal ?? 0;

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

  useEffect(() => {
    if (selected || initialId || threads.length === 0) return;
    if (!window.matchMedia('(min-width: 768px)').matches) return;
    const first = groupedThreads[0] ?? threads[0];
    if (!first) return;
    autoSelectedRef.current = `${first.source}:${first.id}`;
    setSelected({ source: first.source, id: first.id });
  }, [selected, initialId, threads, groupedThreads]);

  const selectedThread = selected ? threads.find((t) => t.id === selected.id) ?? null : null;
  const threadQ = useQuery({
    queryKey: ['unified-inbox', 'thread', selected?.source, selected?.id],
    queryFn: () => unifiedInboxApi.getThread(selected!.source, selected!.id),
    enabled: !!selected,
    retry: 1,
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
    if (autoSelectedRef.current === `${selected.source}:${selected.id}`) return;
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

  const patchMutation = useMutation({
    mutationFn: (patch: { assignedUserId?: string | null; status?: string; snoozedUntil?: string | null; contactId?: string | null }) =>
      unifiedInboxApi.patchThread(selected!.source, selected!.id, patch),
    onSuccess: (_d, patch) => {
      invalidateThread();
      if (patch.assignedUserId !== undefined) {
        toast('success', patch.assignedUserId ? `Assigned to ${memberName(patch.assignedUserId) ?? 'teammate'}` : 'Unassigned');
      } else if (patch.status === 'archived') toast('success', 'Archived');
      else if (patch.snoozedUntil) toast('success', 'Snoozed');
      else if (patch.status === 'open') toast('success', 'Reopened');
    },
    onError: (e: any) => toast('error', 'Update failed', e?.response?.data?.error || e?.message),
  });

  const rowPatch = useMutation({
    mutationFn: (input: { t: UnifiedThread; patch: { status?: string; snoozedUntil?: string | null; assignedUserId?: string | null } }) =>
      unifiedInboxApi.patchThread(input.t.source, input.t.id, input.patch),
    onSuccess: (_d, input) => {
      qc.invalidateQueries({ queryKey: ['unified-inbox', 'list'] });
      qc.invalidateQueries({ queryKey: ['unified-inbox', 'thread'] });
      toast('success', input.patch.status === 'archived' ? 'Archived' : input.patch.snoozedUntil ? 'Snoozed' : 'Updated');
    },
    onError: (e: any) => toast('error', 'Update failed', e?.response?.data?.error || e?.message),
  });
  const rowMarkUnread = useMutation({
    mutationFn: (t: UnifiedThread) => unifiedInboxApi.markUnread(t.source, t.id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['unified-inbox', 'list'] }); toast('success', 'Marked unread'); },
    onError: (e: any) => toast('error', 'Mark unread failed', e?.response?.data?.error || e?.message),
  });

  const markUnread = useMutation({
    mutationFn: () => unifiedInboxApi.markUnread(selected!.source, selected!.id),
    onSuccess: () => { invalidateThread(); toast('success', 'Marked unread'); },
    onError: (e: any) => toast('error', 'Mark unread failed', e?.response?.data?.error || e?.message),
  });

  // AI in context: draft lands in the composer for exact review;
  // nothing sends without the user pressing Send on visible text.
  const runCopilot = async (action: 'draft' | 'summarize' | 'action-items') => {
    if (!selected) return;
    setCopilotLoading(action);
    setCopilotError(null);
    try {
      const res = await apiFetch(`/api/conversations/copilot/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversationId: selected.id, source: selected.source }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'AI request failed');
      if (action === 'draft') {
        updateDraft(body.draft ?? '');
        setAiDraft(true);
        setPrivateNote(false);
      } else {
        setRightTab('ai');
        if (window.matchMedia('(max-width: 1279px)').matches) setContextSheet(true);
        else setShowContext(true);
        setCopilotOutput({
          title: action === 'summarize' ? 'Summary' : 'Action items',
          content: body.summary ?? body.actionItems ?? '',
        });
      }
    } catch (err: any) {
      setCopilotError(err?.message || 'AI request failed');
      toast('error', 'AI unavailable', err?.message || 'AI request failed');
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
  const insertTemplate = (body: string) => {
    const first = (thread?.contactLabel ?? '').split(' ')[0] ?? '';
    const last = (thread?.contactLabel ?? '').split(' ').slice(1).join(' ');
    const resolved = body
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

  const selectThread = (t: UnifiedThread) => {
    autoSelectedRef.current = null;
    if (selected?.id === t.id && selected?.source === t.source) {
      unifiedInboxApi.markRead(t.source, t.id)
        .then(() => qc.invalidateQueries({ queryKey: ['unified-inbox', 'list'] }))
        .catch(() => {});
    }
    setSelected({ source: t.source, id: t.id });
    setMobileThread(true);
  };

  // Inbox keyboard shortcuts. Single keys only outside text entry and
  // without modifiers, so typing a reply can never trigger them.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      if (rowMenu || showShortcuts || showNew) return;
      const idx = groupedThreads.findIndex((t) => t.id === selected?.id && t.source === selected?.source);
      switch (e.key) {
        case 'j': case 'k': {
          const next = e.key === 'j'
            ? groupedThreads[Math.min(groupedThreads.length - 1, idx + 1)]
            : groupedThreads[Math.max(0, idx - 1)];
          if (next) { e.preventDefault(); selectThread(next); }
          break;
        }
        case 'e':
          if (thread) { e.preventDefault(); patchMutation.mutate({ status: thread.status === 'archived' ? 'open' : 'archived' }); }
          break;
        case 'u':
          if (selected) { e.preventDefault(); markUnread.mutate(); }
          break;
        case 'r':
          e.preventDefault();
          composerRef.current?.querySelector('textarea')?.focus();
          break;
        case 'c':
          e.preventDefault(); setShowNew(true);
          break;
        case '/': {
          e.preventDefault();
          document.querySelector<HTMLInputElement>('input[aria-label="Search conversations"]')?.focus();
          break;
        }
        case '?':
          e.preventDefault(); setShowShortcuts(true);
          break;
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupedThreads, selected, thread, rowMenu, showShortcuts, showNew]);
  const openContextAction = (action: Exclude<ContextAction, null>) => {
    setActionRequest({ action, nonce: Date.now() });
    if (window.matchMedia('(max-width: 1279px)').matches) setContextSheet(true);
    else setShowContext(true);
  };
  const toggleContext = () => {
    if (window.matchMedia('(max-width: 1279px)').matches) {
      setContextSheet(true);
    } else {
      setShowContext((v) => {
        try { localStorage.setItem('inbox-context-open', v ? '0' : '1'); } catch { /* pref only */ }
        return !v;
      });
    }
  };

  const menuGroups: MenuGroup[] = [
    {
      label: 'Filter and sort',
      items: (Object.keys(VIEW_LABELS) as View[]).map((v) => ({
        id: `view-${v}`, label: VIEW_LABELS[v], checked: view === v,
        onSelect: () => setCtxView(v as any),
      })),
    },
    {
      label: 'Channel',
      items: [
        { id: 'ch-all', label: 'All channels', checked: channel === 'all', onSelect: () => setChannel('all') },
        { id: 'ch-email', label: 'Email', checked: channel === 'email', onSelect: () => setChannel('email') },
        { id: 'ch-live', label: 'Live chat', checked: channel === 'live_chat', onSelect: () => setChannel('live_chat') },
      ],
    },
    {
      label: 'Setup',
      items: [
        { id: 'setup-channels', label: 'Channels', onSelect: () => navigate('/conversations/settings/channels') },
        { id: 'setup-live', label: 'Live chat', onSelect: () => navigate('/conversations/settings/live-chat') },
        { id: 'setup-templates', label: 'Templates', onSelect: () => navigate('/conversations/settings/templates') },
        { id: 'setup-tags', label: 'Tags', onSelect: () => navigate('/conversations/settings/tags') },
      ],
    },
  ];

  const snoozeUntil = (hours: number) => new Date(Date.now() + hours * 3600_000).toISOString();
  const assignGroups: MenuGroup[] = [{
    label: 'Assign to',
    items: [
      { id: 'assign-none', label: 'Unassigned', checked: !thread?.assignedUserId, onSelect: () => patchMutation.mutate({ assignedUserId: null }) },
      ...members.map((m) => ({
        id: `assign-${m.userId}`, label: m.displayName, checked: thread?.assignedUserId === m.userId,
        onSelect: () => patchMutation.mutate({ assignedUserId: m.userId }),
      })),
    ],
  }];
  const snoozeGroups: MenuGroup[] = [{
    label: 'Snooze',
    items: thread?.status === 'snoozed'
      ? [{ id: 'unsnooze', label: 'Unsnooze', onSelect: () => patchMutation.mutate({ status: 'open' }) }]
      : [
          { id: 'sn-4h', label: 'For 4 hours', onSelect: () => patchMutation.mutate({ snoozedUntil: snoozeUntil(4) }) },
          { id: 'sn-1d', label: 'Until tomorrow', onSelect: () => patchMutation.mutate({ snoozedUntil: snoozeUntil(24) }) },
          { id: 'sn-1w', label: 'Until next week', onSelect: () => patchMutation.mutate({ snoozedUntil: snoozeUntil(24 * 7) }) },
        ],
  }];
  const moreGroups: MenuGroup[] = [{
    label: 'Thread',
    items: [
      { id: 'mark-unread', label: 'Mark unread', hint: 'U', onSelect: () => markUnread.mutate() },
      { id: 'create-task', label: 'Create task', onSelect: () => openContextAction('task') },
      { id: 'create-estimate', label: 'Create estimate', onSelect: () => openContextAction('estimate') },
      { id: 'create-invoice', label: 'Create invoice', onSelect: () => openContextAction('invoice') },
      { id: 'book', label: 'Book appointment', onSelect: () => openContextAction('book') },
      ...(thread?.contactId
        ? [{ id: 'view-contact', label: 'View contact', onSelect: () => navigate(`/crm/contacts/${thread.contactId}`) }]
        : []),
      { id: 'toggle-context', label: showContext ? 'Hide customer panel' : 'Show customer panel', onSelect: toggleContext },
      { id: 'shortcuts', label: 'Keyboard shortcuts', hint: '?', onSelect: () => setShowShortcuts(true) },
    ],
  }];

  const rowMenuGroups = (t: UnifiedThread): MenuGroup[] => [
    {
      label: t.contactLabel,
      items: [
        { id: 'open', label: 'Open conversation', onSelect: () => selectThread(t) },
        { id: 'unread', label: 'Mark unread', hint: 'U', onSelect: () => rowMarkUnread.mutate(t) },
        {
          id: 'archive', label: t.status === 'archived' ? 'Unarchive' : 'Archive', hint: 'E',
          onSelect: () => rowPatch.mutate({ t, patch: { status: t.status === 'archived' ? 'open' : 'archived' } }),
        },
        {
          id: 'snooze', label: 'Snooze until tomorrow',
          onSelect: () => rowPatch.mutate({ t, patch: { snoozedUntil: snoozeUntil(24) } }),
        },
        ...(t.contactId
          ? [{ id: 'contact', label: 'View contact', onSelect: () => navigate(`/crm/contacts/${t.contactId}`) }]
          : []),
      ],
    },
    {
      label: 'Assign to',
      items: [
        { id: 'assign-none', label: 'Unassigned', checked: !t.assignedUserId, onSelect: () => rowPatch.mutate({ t, patch: { assignedUserId: null } }) },
        ...members.map((m) => ({
          id: `assign-${m.userId}`, label: m.displayName, checked: t.assignedUserId === m.userId,
          onSelect: () => rowPatch.mutate({ t, patch: { assignedUserId: m.userId } }),
        })),
      ],
    },
  ];

  return (
    <PageFrame
      title="Inbox"
      count={unreadTotal > 0 ? `${unreadTotal} unread` : undefined}
      search={
        <SearchInput
          value={searchInput}
          onChange={setSearchInput}
          placeholder="Search conversations"
          ariaLabel="Search conversations"
          className="w-28 sm:w-56 lg:w-64"
        />
      }
      mainAction={
        <Button variant="primary" aria-label="New email" icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setShowNew(true)}>
          <span className="hidden sm:inline">New email</span>
        </Button>
      }
      menuGroups={menuGroups}
      banner={<DisconnectedBanner />}
    >
      {/* Header strip: sidebar color, one subtle divider above (frame),
          no divider under pane headers. */}
      <div className="flex h-[var(--ds-topbar-h)] shrink-0 items-center bg-[var(--sidebar-bg)] text-[var(--sidebar-text-main)]">
        <div className={`${mobileThread ? 'hidden md:flex' : 'flex'} w-full shrink-0 items-center gap-2 px-4 md:w-[320px]`}>
          <span className="text-body-lg font-semibold">{VIEW_LABELS[view]}</span>
          <span className="text-caption text-[var(--sidebar-text-muted)] tabular-nums">
            {channel !== 'all' ? `${channel === 'email' ? 'Email' : 'Live chat'} · ` : ''}{total}
          </span>
        </div>
        <div className={`${mobileThread ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 items-center gap-2 px-3 md:px-4`}>
          {thread ? (
            <>
              <Tooltip label="Back to conversations">
                <Button
                  iconOnly
                  aria-label="Back to conversations"
                  className="md:hidden"
                  onClick={() => setMobileThread(false)}
                  icon={<ArrowLeft className="h-4 w-4" aria-hidden />}
                />
              </Tooltip>
              <Button
                variant="link"
                onClick={() => { setRightTab('profile'); if (window.matchMedia('(max-width: 1279px)').matches) setContextSheet(true); else setShowContext(true); }}
                className="h-auto min-w-[120px] flex-1 flex-col items-start justify-center gap-0 whitespace-normal px-1 py-0.5 text-left no-underline hover:no-underline"
                aria-label={`View ${thread.contactLabel} profile`}
              >
                <span className="block w-full truncate text-body font-semibold" title={thread.subject ?? thread.contactLabel}>
                  {thread.contactLabel}
                  {thread.subject ? <span className="font-normal text-[var(--sidebar-text-muted)]"> · {thread.subject}</span> : null}
                </span>
                <span className="block w-full truncate text-caption font-normal text-[var(--sidebar-text-muted)]">
                  {thread.channelLabel}
                  {thread.status !== 'open' ? ` · ${thread.status}` : ''}
                  {thread.assignedUserId ? ` · ${memberName(thread.assignedUserId)}` : ' · Unassigned'}
                </span>
              </Button>
              <span className="hidden sm:contents">
                <Menu groups={assignGroups} label="Assign" compact icon={<UserRound className="h-4 w-4" aria-hidden />} />
                <Menu groups={snoozeGroups} label="Snooze" compact icon={<Clock className="h-4 w-4" aria-hidden />} />
              </span>
              <Tooltip label={thread.status === 'archived' ? 'Unarchive (E)' : 'Archive (E)'}>
                <Button
                  aria-label={thread.status === 'archived' ? 'Unarchive' : 'Archive'}
                  disabled={patchMutation.isPending}
                  onClick={() => patchMutation.mutate({ status: thread.status === 'archived' ? 'open' : 'archived' })}
                  icon={thread.status === 'archived'
                    ? <ArchiveRestore className="h-4 w-4" aria-hidden />
                    : <Archive className="h-4 w-4" aria-hidden />}
                >
                  <span className="hidden 2xl:inline">{thread.status === 'archived' ? 'Unarchive' : 'Archive'}</span>
                </Button>
              </Tooltip>
              <Tooltip label="Customer panel">
                <Button
                  aria-label="Customer panel"
                  aria-pressed={showContext}
                  onClick={toggleContext}
                  icon={<PanelRight className="h-4 w-4" aria-hidden />}
                >
                  <span className="hidden 2xl:inline">Customer</span>
                </Button>
              </Tooltip>
              <Menu groups={moreGroups} label="More" />
            </>
          ) : (
            <span className="text-body text-[var(--sidebar-text-muted)]">No conversation selected</span>
          )}
        </div>
        {showContext && selected && thread && (
          <div className="hidden w-[340px] shrink-0 items-center gap-2 px-4 xl:flex">
            <div role="tablist" aria-label="Right panel" className="flex items-center gap-1">
              {([['ai','AI Assistant'],['profile','Contact Profile']] as const).map(([id,label])=>(
                <Button key={id} variant="link" role="tab" aria-selected={rightTab===id} tabIndex={rightTab===id?0:-1}
                  onClick={()=>setRightTab(id)}
                  onKeyDown={(e)=>{ if(e.key==='ArrowRight'||e.key==='ArrowLeft'){ e.preventDefault(); const next=id==='ai'?'profile':'ai'; setRightTab(next); (e.currentTarget.parentElement?.querySelectorAll('[role="tab"]')[next==='ai'?0:1] as HTMLElement|undefined)?.focus(); } }}
                  className={`h-auto rounded-none border-b-2 px-1 pb-1 pt-1 text-body no-underline transition-colors duration-100 hover:no-underline ${rightTab===id?'border-[var(--text-main)] font-semibold':'border-transparent font-normal text-[var(--sidebar-text-muted)] hover:text-[var(--text-main)]'}`}>{label}</Button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Panes */}
      <div className="flex min-h-0 flex-1">
        {/* Thread list */}
        <nav
          aria-label="Conversations"
          className={`${mobileThread ? 'hidden md:flex' : 'flex'} w-full shrink-0 flex-col border-r border-[var(--border)] md:w-[320px] bg-[var(--surface)]`}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
            const idx = threads.findIndex((t) => t.id === selected?.id);
            const next = e.key === 'ArrowDown' ? Math.min(threads.length - 1, idx + 1) : Math.max(0, idx - 1);
            if (threads[next]) { e.preventDefault(); selectThread(threads[next]); }
          }}
        >
          <div className="ds-scroll min-h-0 flex-1 overflow-y-auto">
            {listQ.isLoading && threads.length === 0 && (
              <div aria-hidden className="space-y-1 p-3">
                {Array.from({ length: 10 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-2.5 px-1 py-2">
                    <div className="skeleton h-8 w-8 shrink-0 rounded-full" />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="skeleton h-3.5 w-32 max-w-full rounded" />
                      <div className="skeleton h-3 w-48 max-w-full rounded" />
                      <div className="skeleton h-3 w-24 max-w-full rounded" />
                    </div>
                  </div>
                ))}
              </div>
            )}
            {listQ.isError && threads.length === 0 && (
              <EmptyState
                title="Conversations could not load"
                description="This is a load failure, not an empty inbox. Check your connection, then retry."
                action={<Button onClick={() => listQ.refetch()} loading={listQ.isRefetching}>Retry</Button>}
              />
            )}
            {!listQ.isLoading && !listQ.isError && threads.length === 0 && (
              <EmptyState
                title={
                  search.trim() ? `No matches for “${search.trim()}”`
                    : view === 'unread' ? 'You are caught up'
                    : view === 'archived' ? 'Nothing archived'
                    : view === 'snoozed' ? 'Nothing snoozed'
                    : 'No conversations yet'
                }
                description={
                  search.trim() ? undefined
                    : view === 'all' ? 'Customer email and live chat land here in one inbox.'
                    : undefined
                }
                action={
                  search.trim()
                    ? <Button onClick={() => { setSearchInput(''); setSearch(''); }}>Clear search</Button>
                    : view === 'all'
                      ? (
                        <>
                          <Button variant="primary" onClick={() => setShowNew(true)}>New email</Button>
                          <Button onClick={() => navigate('/conversations/settings/channels')}>Connect Gmail</Button>
                        </>
                      )
                      : undefined
                }
              />
            )}
            {groupedThreads.map((t, ti) => { const needsReply = t.unreadCount>0 || !!t.waitingSince; const prevT = groupedThreads[ti-1]; const prevNeeds = prevT ? (prevT.unreadCount>0 || !!prevT.waitingSince) : null; const showSection = ti===0 || needsReply!==prevNeeds;
              const isSelected = selected?.id === t.id && selected?.source === t.source;
              const unread = t.unreadCount > 0;
              const waiting = waitingLabel(t.waitingSince);
              return (
                <div key={`${t.source}:${t.id}`} className="px-2">
                {showSection && <p className="sticky top-0 z-10 -mx-2 bg-[var(--surface)] px-4 pb-1 pt-3 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">{needsReply ? 'Needs reply' : 'Recent'}</p>}
                <div
                  role="button"
                  tabIndex={0}
                  aria-current={isSelected || undefined}
                  aria-label={`${unread ? `Unread, ${t.unreadCount} messages, ` : ''}from ${t.contactLabel}${t.subject ? `, ${t.subject}` : ''}`}
                  onClick={() => selectThread(t)}
                  onContextMenu={(e) => { e.preventDefault(); setRowMenu({ x: e.clientX, y: e.clientY, thread: t }); }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectThread(t); }
                  }}
                  className={`group relative cursor-pointer rounded-[var(--radius-control)] px-2.5 py-[7px] transition-colors duration-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--ds-focus-ring)] ${
                    isSelected
                      ? 'bg-[var(--ds-selected)] shadow-[inset_2px_0_0_var(--accent-blue)]'
                      : 'hover:bg-[var(--surface-hover)]'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <span className="relative shrink-0">
                      <InitialsDisc label={t.contactLabel} avatarUrl={t.contactAvatarUrl} size={32} />
                      {unread && (
                        <span aria-hidden className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-[var(--accent-blue)] ring-2 ring-[var(--surface)]" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline gap-2">
                        <span className={`min-w-0 flex-1 truncate text-body text-[var(--text-main)] ${unread ? 'font-semibold' : 'font-medium'}`}>
                          {t.contactLabel}
                        </span>
                        {unread && t.unreadCount > 1 && (
                          <span className="shrink-0 text-caption font-semibold text-[var(--text-main)] tabular-nums">{t.unreadCount}</span>
                        )}
                        <span className="shrink-0 text-caption text-[var(--text-muted)]" title={t.lastActivityAt ? new Date(t.lastActivityAt).toLocaleString() : undefined}>
                          {timeAgo(t.lastActivityAt)}
                        </span>
                      </span>
                      <span className={`block truncate text-body ${unread ? 'text-[var(--text-main)]' : 'text-[var(--text-muted)]'}`}>
                        {t.subject || t.preview || ''}
                      </span>
                      {t.subject && t.preview && (
                        <span className="block truncate text-caption text-[var(--text-muted)]">{t.preview}</span>
                      )}
                      <span className="mt-0.5 flex items-center gap-x-2 overflow-hidden whitespace-nowrap text-caption text-[var(--text-muted)]">
                        <span className="inline-flex shrink-0 items-center" title={t.channelLabel}>
                          <ChannelIcon channel={t.channel} />
                          <span className="sr-only">{t.channelLabel}</span>
                        </span>
                        {t.assignedUserId
                          ? <span className="inline-flex shrink-0 items-center" title={`Assigned to ${memberName(t.assignedUserId)}`}><InitialsDisc label={memberName(t.assignedUserId) ?? 'A'} size={16} /><span className="sr-only">Assigned to {memberName(t.assignedUserId)}</span></span>
                          : <span className="shrink-0">Unassigned</span>}
                        {waiting && t.status === 'open' && (
                          <span className="inline-flex shrink-0 items-center gap-0.5" title={waiting}>
                            <Clock className="h-3 w-3" aria-hidden />{waiting.replace('waiting ', '')}
                            <span className="sr-only">{waiting}</span>
                          </span>
                        )}
                        {t.status === 'snoozed' && t.snoozedUntil && (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3.5 w-3.5" aria-hidden />
                            until {new Date(t.snoozedUntil).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                          </span>
                        )}
                        {t.priority && <span>{t.priority} priority</span>}
                        {(t.tags ?? []).slice(0, 1).map((tag) => <span key={tag} className="ml-auto shrink-0"><Tag>{tag}</Tag></span>)}
                        {(t.tags?.length ?? 0) > 1 && <span>+{(t.tags!.length) - 1}</span>}
                      </span>
                    </span>
                  </div>
                  <span className="absolute right-1.5 top-1.5 hidden gap-1 group-hover:flex group-focus-within:flex">
                    <Tooltip label="Mark unread">
                      <Button iconOnly aria-label={`Mark ${t.contactLabel} unread`}
                        onClick={(e) => { e.stopPropagation(); rowMarkUnread.mutate(t); }}
                        icon={<MailOpen className="h-3.5 w-3.5" aria-hidden />} />
                    </Tooltip>
                    <Tooltip label={t.status === 'archived' ? 'Unarchive' : 'Archive'}>
                      <Button iconOnly aria-label={`${t.status === 'archived' ? 'Unarchive' : 'Archive'} ${t.contactLabel}`}
                        onClick={(e) => { e.stopPropagation(); rowPatch.mutate({ t, patch: { status: t.status === 'archived' ? 'open' : 'archived' } }); }}
                        icon={t.status === 'archived'
                          ? <ArchiveRestore className="h-3.5 w-3.5" aria-hidden />
                          : <Archive className="h-3.5 w-3.5" aria-hidden />} />
                    </Tooltip>
                  </span>
                </div>
                </div>
              );
            })}
            <div ref={sentinelRef} aria-hidden className="h-1" />
            {listQ.isFetchingNextPage && (
              <p className="px-4 py-3 text-center text-caption text-[var(--text-muted)]">Loading more…</p>
            )}
            {!listQ.hasNextPage && threads.length > 0 && (
              <p className="px-4 py-3 text-center text-caption text-[var(--text-muted)]">
                {total} conversation{total === 1 ? '' : 's'}{unreadTotal > 0 ? ` · ${unreadTotal} unread` : ''} · right-click a row for actions
              </p>
            )}
          </div>
        </nav>

        {/* Conversation */}
        <main
          aria-label="Conversation"
          className={`${mobileThread ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col`}
        >
          {!selected || !thread ? (
            <div className="flex flex-1 items-center justify-center">
              <EmptyState
                title="Select a conversation"
                description="Read, reply, assign, and take the next action without leaving the thread."
                action={<Button variant="primary" onClick={() => setShowNew(true)}>New email</Button>}
              />
            </div>
          ) : (
            <>
              <div
                ref={streamRef}
                className="ds-scroll relative min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-6"
                onScroll={(e) => {
                  const el = e.currentTarget;
                  nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
                  if (nearBottomRef.current) setNewBelow(0);
                }}
              >
                {thread.subject && (
                  <h2 className="mb-4 text-title font-semibold text-[var(--text-main)]">{thread.subject}</h2>
                )}
                {threadQ.isLoading && messages.length === 0 && (
                  <div aria-hidden className="mx-auto max-w-[76ch] space-y-4">
                    {[0, 1, 2].map((i) => (
                      <div key={i} className={`flex gap-2.5 ${i === 1 ? 'flex-row-reverse' : ''}`}>
                        {i !== 1 && <div className="skeleton h-8 w-8 shrink-0 rounded-full" />}
                        <div className="w-1/2 space-y-1.5 rounded-md bg-[var(--surface)] px-3 py-2.5">
                          <div className="skeleton h-3.5 w-24 rounded" />
                          <div className="skeleton h-3.5 w-full rounded" />
                          <div className="skeleton h-3.5 w-2/3 rounded" />
                        </div>
                      </div>
                    ))}
                    <p className="sr-only">Loading messages</p>
                  </div>
                )}
                {threadQ.isError && messages.length === 0 && (
                  <EmptyState
                    title="This conversation could not load"
                    description="The thread list is fine — this conversation failed to load."
                    action={<Button onClick={() => threadQ.refetch()} loading={threadQ.isRefetching}>Retry</Button>}
                  />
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
                  <Button onClick={() => scrollToBottom(true)}>
                    <ChevronDown className="h-4 w-4" aria-hidden /> {newBelow} new
                  </Button>
                </div>
              )}

              {/* Composer */}
              <div ref={composerRef} className="shrink-0 px-4 pb-4 pt-2 md:px-6"><div className="rounded-lg border border-[var(--ds-card-border)] bg-[var(--surface)] px-3 py-2 focus-within:border-[var(--text-muted)] transition-colors duration-100">
                {dndBlocked && (
                  <p role="alert" className="mb-2 flex items-center gap-1.5 rounded-[var(--radius-control)] bg-[var(--ds-danger-bg)] px-3 py-2 text-body text-[var(--text-main)]">
                    <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden />
                    Do Not Contact is on for this customer — email replies are blocked.
                  </p>
                )}
                {!dndBlocked && suppression && thread.channel !== 'live_chat' && (
                  <p role="alert" className="mb-2 flex items-center gap-1.5 rounded-[var(--radius-control)] bg-[var(--ds-warning-bg)] px-3 py-2 text-body text-[var(--text-main)]">
                    <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden />
                    Suppressed for marketing ({suppression.reason}). A direct reply still sends.
                  </p>
                )}
                {aiDraft && (
                  <div className="mb-2 flex items-center gap-2 rounded-[var(--radius-control)] bg-[var(--surface)] px-3 py-2">
                    <Sparkles className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden />
                    <p className="flex-1 text-body text-[var(--text-main)]">
                      AI draft — review before sending. Nothing sends until you press Send.
                    </p>
                    <Button onClick={() => { updateDraft(''); setAiDraft(false); }}>Discard</Button>
                  </div>
                )}
                {sendError && (
                  <p role="alert" className="mb-2 rounded-[var(--radius-control)] bg-[var(--ds-danger-bg)] px-3 py-2 text-body text-[var(--text-main)]">
                    {sendError}
                  </p>
                )}
                <div className="mb-2 flex items-center gap-2 overflow-x-auto whitespace-nowrap pb-0.5">
                  <Tooltip label="AI drafts into the composer — you review and send">
                    <Button
                      icon={<Sparkles className="h-4 w-4" aria-hidden />}
                      loading={copilotLoading === 'draft'}
                      disabled={!!copilotLoading}
                      onClick={() => runCopilot('draft')}
                    >
                      Draft reply
                    </Button>
                  </Tooltip>
                  <Menu groups={templateGroups} label="Templates" />
                  {selected.source === 'live' ? (
                    <Button
                      aria-pressed={privateNote}
                      onClick={() => setPrivateNote((v) => !v)}
                      className={privateNote ? 'bg-[var(--ds-warning-bg)] font-semibold' : undefined}
                    >
                      {privateNote ? 'Private note on' : 'Private note'}
                    </Button>
                  ) : (
                    <Button disabled title="Private notes are not available on email threads yet — use an internal note on the customer.">
                      Private note
                    </Button>
                  )}
                </div>
                <TextAreaField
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
                <div className="mt-2 flex items-center gap-2">
                  <span className="flex-1 text-caption text-[var(--text-muted)]">
                    {draft.trim() ? 'Draft saved · ' : ''}<kbd className="ds-kbd">⌘↵</kbd> to send · <kbd className="ds-kbd">?</kbd> shortcuts
                    {thread.subject && thread.channel !== 'live_chat' ? <span className="hidden lg:inline"> · Re: {thread.subject}</span> : null}
                  </span>
                  <Button
                    variant="primary"
                    icon={<Send className="h-4 w-4" aria-hidden />}
                    disabled={!draft.trim() || dndBlocked}
                    loading={sendMutation.isPending}
                    onClick={() => sendMutation.mutate({ body: draft, private: privateNote })}
                  >
                    {privateNote ? 'Save note' : 'Send'}
                  </Button>
                </div>
              </div></div>
            </>
          )}
        </main>

        {/* Customer context — inline on wide, sheet below */}
        {selected && thread && showContext && (
          <aside aria-label="Right panel" className="hidden w-[340px] shrink-0 border-l border-[var(--border)] bg-[var(--surface)] xl:block">
            {rightTab==='ai' ? (
              <AiAssistantPanel thread={thread} output={copilotOutput} error={copilotError} loading={copilotLoading} onRun={runCopilot} onCreateTask={()=>openContextAction('task')} onShortcuts={()=>setShowShortcuts(true)} />
            ) : (
            <InboxContextPanel
              key={`${selected.source}:${selected.id}`}
              thread={thread}
              actionRequest={actionRequest}
              onLinkContact={async (contactId) => { await patchMutation.mutateAsync({ contactId }); }}
              onClose={toggleContext}
            />
            )}
          </aside>
        )}
      </div>

      {selected && thread && (
        <SidePanel open={contextSheet} title={rightTab==='ai'?'AI Assistant':'Contact Profile'} onClose={() => setContextSheet(false)} width={400}>
          <div role="tablist" aria-label="Right panel" className="flex gap-1 p-3 pb-0">
            {([['ai','AI Assistant'],['profile','Contact Profile']] as const).map(([id,label])=>(
              <Button key={id} variant="link" role="tab" aria-selected={rightTab===id} onClick={()=>setRightTab(id)} className={`h-auto rounded-none border-b-2 px-1 pb-1 pt-1 text-body no-underline hover:no-underline ${rightTab===id?'border-[var(--text-main)] font-semibold text-[var(--text-main)]':'border-transparent font-normal text-[var(--text-muted)]'}`}>{label}</Button>
            ))}
          </div>
          {rightTab==='ai' ? (
            <AiAssistantPanel thread={thread} output={copilotOutput} error={copilotError} loading={copilotLoading} onRun={runCopilot} onCreateTask={()=>openContextAction('task')} onShortcuts={()=>setShowShortcuts(true)} />
          ) : (
          <InboxContextPanel
            key={`sheet-${selected.source}:${selected.id}`}
            thread={thread}
            actionRequest={actionRequest}
            onLinkContact={async (contactId) => { await patchMutation.mutateAsync({ contactId }); }}
          />
          )}
        </SidePanel>
      )}

      {rowMenu && (
        <ContextMenu
          x={rowMenu.x}
          y={rowMenu.y}
          label={`Actions for ${rowMenu.thread.contactLabel}`}
          groups={rowMenuGroups(rowMenu.thread)}
          onClose={() => setRowMenu(null)}
        />
      )}

      <Modal open={showShortcuts} title="Keyboard shortcuts" subtitle="Inbox" onClose={() => setShowShortcuts(false)} maxWidth={440}>
        <dl className="divide-y divide-[var(--border)]">
          {([
            ['J / K', 'Next / previous conversation'],
            ['↑ / ↓', 'Move in the conversation list'],
            ['R', 'Reply — focus the composer'],
            ['E', 'Archive / unarchive'],
            ['U', 'Mark unread'],
            ['C', 'New email'],
            ['/', 'Search conversations'],
            ['⌘K', 'Command palette'],
            ['⌘↵', 'Send reply'],
            ['Esc', 'Close menu, panel, or dialog'],
            ['?', 'This list'],
          ] as const).map(([keys, what]) => (
            <div key={keys} className="flex items-center gap-3 py-2">
              <dt className="w-16 shrink-0"><kbd className="ds-kbd">{keys}</kbd></dt>
              <dd className="text-body text-[var(--text-main)]">{what}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-caption text-[var(--text-muted)]">Single-key shortcuts pause while you type.</p>
      </Modal>

      {showNew && (
        <NewEmailConversationModal
          onClose={() => setShowNew(false)}
          onCreated={(id) => {
            setSelected({ source: 'legacy', id });
            setMobileThread(true);
          }}
        />
      )}
    </PageFrame>
  );
}

function AiAssistantPanel({ thread, output, error, loading, onRun, onCreateTask, onShortcuts }: {
  thread: UnifiedThread; output: {title:string;content:string}|null; error: string|null; loading: string|null;
  onRun: (a:'draft'|'summarize'|'action-items')=>void; onCreateTask: ()=>void; onShortcuts: ()=>void;
}) {
  const actions = [
    { id: 'draft' as const, icon: Sparkles, label: 'Draft reply', desc: 'Lands in the composer for your exact review' },
    { id: 'summarize' as const, icon: FileText, label: 'Summarize conversation', desc: 'What they need and where it stands' },
    { id: 'action-items' as const, icon: CheckSquare, label: 'Find action items', desc: 'Commitments and next steps in the thread' },
  ];
  return (
    <div className="ds-scroll flex h-full flex-col overflow-y-auto p-4">
      <p className="text-body text-[var(--text-muted)]">
        Working on <span className="font-medium text-[var(--text-main)]">{thread.contactLabel}</span> via {thread.channelLabel}.
        Nothing sends on its own — drafts wait in the composer for your Send.
      </p>
      <div className="mt-3 divide-y divide-[var(--border)] border-y border-[var(--border)]">
        {actions.map(({ id, icon: Icon, label, desc }) => (
          <Button
            key={id}
            variant="link"
            disabled={!!loading}
            onClick={() => onRun(id)}
            className="h-auto w-full items-start justify-start gap-2.5 whitespace-normal rounded-none px-2 py-2.5 text-left no-underline transition-colors duration-100 hover:bg-[var(--surface-hover)] hover:no-underline"
          >
            <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block text-body font-medium text-[var(--text-main)]">
                {label}{loading === id ? '…' : ''}
              </span>
              <span className="block text-caption font-normal text-[var(--text-muted)]">{desc}</span>
            </span>
          </Button>
        ))}
      </div>
      {error && (
        <p role="alert" className="mt-3 rounded-[var(--radius-control)] bg-[var(--ds-danger-bg)] px-3 py-2 text-body text-[var(--text-main)]">
          AI unavailable: {error}
        </p>
      )}
      {output ? (
        <div className="mt-4">
          <p className="text-body font-semibold text-[var(--text-main)]">{output.title}</p>
          <p className="mt-1 whitespace-pre-wrap text-body leading-5 text-[var(--text-main)]">{output.content}</p>
          {output.title === 'Action items' && (
            <Button className="mt-2" icon={<CheckSquare className="h-4 w-4" aria-hidden />} onClick={onCreateTask}>
              Create task
            </Button>
          )}
        </div>
      ) : !error && (
        <p className="mt-4 text-body text-[var(--text-muted)]">
          Summaries and action items appear here, beside the conversation.
        </p>
      )}
      <div className="mt-auto pt-4">
        <Button
          variant="link"
          onClick={onShortcuts}
          className="h-auto w-full justify-start whitespace-normal px-2 py-1.5 text-left text-caption font-normal text-[var(--text-muted)] no-underline transition-colors duration-100 hover:bg-[var(--surface-hover)] hover:text-[var(--text-main)] hover:no-underline"
        >
          <span>Keyboard shortcuts <kbd className="ds-kbd">?</kbd> · Command palette <kbd className="ds-kbd">⌘K</kbd></span>
        </Button>
        <p className="mt-1 px-2 text-caption text-[var(--text-muted)]">AI-generated content may be incorrect.</p>
      </div>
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
      {messages.map((m, i) => {
        const day = dayLabel(m.createdAt);
        const showDay = day !== lastDay;
        lastDay = day;
        const prev = messages[i - 1];
        const grouped =
          !showDay && prev && prev.direction === m.direction && !!prev.private === !!m.private &&
          new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < 10 * 60_000;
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
                <span className="h-px flex-1 bg-[var(--border)]" />
                <span className="text-caption text-[var(--text-muted)]">{day}</span>
                <span className="h-px flex-1 bg-[var(--border)]" />
              </div>
            )}
            <div className={`flex gap-2.5 ${outbound && !m.private ? 'flex-row-reverse' : ''} ${grouped ? 'mt-1' : 'mt-4'}`}>
              <span className="w-8 shrink-0">
                {!grouped && !outbound && <InitialsDisc label={customerLabel} size={32} />}
              </span>
              <div className={`min-w-0 max-w-[64%] rounded-md px-3 py-2 ${m.private ? 'bg-[var(--ds-warning-bg)]' : outbound ? 'bg-[var(--ds-selected)]' : 'bg-[var(--surface)]'}`}>
                {!grouped && (
                  <p className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-body font-semibold text-[var(--text-main)]">{senderName}</span>
                    <span className="text-caption text-[var(--text-muted)]">{clockLabel(m.createdAt)}</span>
                    {m.status === 'sending' && <span className="text-caption text-[var(--text-muted)]">Sending…</span>}
                  </p>
                )}
                <MessageBody body={m.body} />
                {m.status === 'failed' && (
                  <p className="mt-1 flex items-center gap-2 text-body text-[var(--text-main)]">
                    Failed to send.
                    <Button onClick={() => onRetry(m.body)}>Retry</Button>
                  </p>
                )}
              </div>
            </div>
          </div>
        );
      })}
      {messages.length === 0 && (
        <EmptyState title="No messages yet" description="Reply below to start this conversation." />
      )}
    </div>
  );
}

function MessageBody({ body }: { body: string }) {
  const [showQuoted, setShowQuoted] = useState(false);
  // Quoted history collapse: split at the first quote marker line.
  const lines = body.split('\n');
  const quoteAt = lines.findIndex(
    (l) => l.trim().startsWith('>') || /^On .+ wrote:$/.test(l.trim()),
  );
  const main = quoteAt > 0 ? lines.slice(0, quoteAt).join('\n').trimEnd() : body;
  const quoted = quoteAt > 0 ? lines.slice(quoteAt).join('\n') : null;
  return (
    <>
      <p className="whitespace-pre-wrap break-words text-body leading-5 text-[var(--text-main)]">{main}</p>
      {quoted && (
        <>
          <Button className="mt-1" aria-expanded={showQuoted} onClick={() => setShowQuoted((v) => !v)}>
            {showQuoted ? 'Hide quoted text' : 'Show quoted text'}
          </Button>
          {showQuoted && (
            <p className="mt-1 whitespace-pre-wrap break-words text-body text-[var(--text-muted)]">{quoted}</p>
          )}
        </>
      )}
    </>
  );
}
