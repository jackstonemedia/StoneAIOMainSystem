/**
 * Conversations — Macro-standard shell, Stone identity (2026-12-30).
 *
 * One 220px tree: Favorites / Direct messages / Team / Channels /
 * External. External is the unified customer inbox (legacy email +
 * live chat, one list, replies routed to the owning store — unchanged
 * delivery). Team = real InboxTeams, Channels = real customer
 * live-chat InboxChannels; rename / topic / members / leave run on
 * their live APIs, and their routed customer conversations list under
 * Messages.
 *
 * Honest gaps (verified against live routes, see macroTree.NOT_BUILT):
 * there is NO internal team-chat, DM, group-DM, call, reaction,
 * thread-reply, pin, attachment, or per-conversation notification
 * backend today. Those surfaces are designed and labeled "not built
 * yet" in place — never fake data, never a dead button pretending.
 * Tree order / collapse / favorites persist on this device only
 * (localStorage); no sync API exists yet.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive, ArchiveRestore, ArrowLeft, AtSign, Bell, CheckSquare, ChevronDown, Clock,
  FileText, Globe, Hash, LogOut, Mail, MessageCircle, MessageSquare, MoreHorizontal,
  PanelRight, Paperclip, Pencil, Phone, Pin, Plus, Search, Send, Settings, ShieldAlert,
  Smile, Sparkles, Star, Trash2, UserPlus, Users, X,
} from 'lucide-react';
import { useUser } from '@clerk/react';
import { SidePanel, useToast } from '../../../components/shared';
import { apiFetch } from '../../../lib/apiClient';
import { getSelectedWorkspaceId } from '../../../lib/workspaceSelection';
import { loadDraft, saveDraft, clearDraft, type DraftScope } from '../../../lib/inboxDrafts';
import {
  conversationsTreeApi, unifiedInboxApi,
  type InboxChannelRow, type InboxTeam, type UnifiedMessage, type UnifiedSource, type UnifiedThread,
} from '../../../lib/api/unified-inbox';
import { conversationsApi } from '../../../lib/api/conversations';
import { crmApi } from '../../../lib/api/crm';
import { useChannelConnections } from '../../../hooks/useConversations';
import { useConversationsCtx } from '../context/ConversationsContext';
import NewEmailConversationModal from './NewEmailConversationModal';
import InboxContextPanel, { type ContextAction } from './InboxContextPanel';
import { clockLabel, dayLabel, timeAgo, waitingLabel } from './inboxShared';
import {
  DEFAULT_TREE_STATE, MC_VARS, NOT_BUILT, SECTION_LABELS, filterBySearch, loadTreeState,
  reorderSections, saveTreeState, toggleFavorite,
  type SectionId, type TreeItemKey, type TreeState,
} from './macroTree';
import {
  CircleAction, DialogActions, DialogField, McAvatar, McBtn, McContextMenu, McDialog,
  McInput, McMenu, McMotionStyle, McTextarea, NotBuiltNote, ReactionPicker, TabPill, TreeEmpty,
  TreeRow, TreeSection,
  type McMenuItem,
} from '../../../components/shared/macroUi';

type View = 'all' | 'unassigned' | 'mine' | 'unread' | 'snoozed' | 'archived';
const VIEW_LABELS: Record<View, string> = {
  all: 'All', unassigned: 'Unassigned', mine: 'Assigned to me',
  unread: 'Unread', snoozed: 'Snoozed', archived: 'Archived',
};

type Sel =
  | { kind: 'external'; source: UnifiedSource; id: string }
  | { kind: 'team'; id: string }
  | { kind: 'channel'; id: string }
  | { kind: 'dm'; userId: string };

type Tab = 'messages' | 'attachments' | 'calls' | 'participants';

const selKey = (sel: Sel): TreeItemKey =>
  sel.kind === 'external' ? `external:${sel.source}:${sel.id}` : `${sel.kind}:${sel.kind === 'dm' ? sel.userId : sel.id}`;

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
    <div
      role="alert"
      className="flex shrink-0 items-center gap-3 border-b border-[var(--mc-border)] bg-[var(--mc-raised)] px-4 py-2"
    >
      <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--mc-text)]" aria-hidden />
      <p className="flex-1 text-[13px] text-[var(--mc-secondary)]">
        <span className="font-semibold text-[var(--mc-text)]">{label}</span> connection expired.
        New mail will not arrive until you reconnect.
      </p>
      <McBtn
        onClick={() => navigate('/conversations/settings/channels')}
        className="rounded-full bg-[var(--mc-primary)] px-3 py-1 text-[12.5px] font-semibold text-[var(--mc-on-primary)]"
      >
        Reconnect
      </McBtn>
      <CircleAction label="Dismiss" onClick={() => setDismissed(true)}>
        <X className="h-4 w-4" aria-hidden />
      </CircleAction>
    </div>
  );
}

const EMOJI = ['👍', '🙏', '✅', '🎉', '👀', '💪', '🔥', '❤️', '😀', '🙂', '🤝', '📅'];

export default function TeamConversations({ initialId }: { initialId?: string | null }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { view: ctxView, setView: setCtxView, search, setSearch } = useConversationsCtx();
  const view = (ctxView as View) || 'all';
  const [channel, setChannel] = useState<'all' | 'email' | 'live_chat'>('all');
  const [searchInput, setSearchInput] = useState(search);
  const [sel, setSel] = useState<Sel | null>(null);
  const [mobileMain, setMobileMain] = useState(false);
  const [tab, setTab] = useState<Tab>('messages');
  const [tree, setTree] = useState<TreeState>(() =>
    typeof window === 'undefined' ? DEFAULT_TREE_STATE : loadTreeState(window.localStorage),
  );
  const dragSection = useRef<SectionId | null>(null);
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
  const [actionRequest, setActionRequest] = useState<{ action: Exclude<ContextAction, null>; nonce: number } | null>(null);
  const [newBelow, setNewBelow] = useState(0);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [dialog, setDialog] = useState<
    | { kind: 'rename' | 'topic' | 'create-team' | 'create-channel' | 'invite' | 'pick-dm' | 'not-built'; title: string; body?: string }
    | null
  >(null);
  const [dialogValue, setDialogValue] = useState('');
  const [participantSearch, setParticipantSearch] = useState('');
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; items: McMenuItem[] } | null>(null);
  const streamRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const nearBottomRef = useRef(true);
  const prevMsgCountRef = useRef(0);

  const selected = sel?.kind === 'external' ? sel : null;

  useEffect(() => saveTreeState(window.localStorage, tree), [tree]);
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput), 300);
    return () => clearTimeout(t);
  }, [searchInput, setSearch]);
  useEffect(() => {
    setTab('messages');
    setParticipantSearch('');
    setOpenMenu(null);
  }, [sel]);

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
    setSendError(null);
    prevMsgCountRef.current = 0;
    setNewBelow(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.source, selected?.id]);

  const updateDraft = (text: string) => {
    setDraft(text);
    if (draftScope) saveDraft(draftScope, text);
  };

  /* ── Live data ─────────────────────────────────────────────────── */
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

  const teamsQ = useQuery({
    queryKey: ['conversations-tree', 'teams'],
    queryFn: () => conversationsTreeApi.listTeams(),
    staleTime: 30_000,
  });
  const channelsQ = useQuery({
    queryKey: ['conversations-tree', 'channels'],
    queryFn: () => conversationsTreeApi.listChannels(),
    staleTime: 30_000,
  });
  const teams: InboxTeam[] = teamsQ.data ?? [];
  const channels: InboxChannelRow[] = channelsQ.data ?? [];

  // Deep link: id alone does not say which store; try list, then both.
  useEffect(() => {
    if (!initialId || sel) return;
    const inList = threads.find((t) => t.id === initialId);
    if (inList) {
      setSel({ kind: 'external', source: inList.source, id: inList.id });
      setMobileMain(true);
      return;
    }
    if (!listQ.isLoading) {
      (async () => {
        for (const source of ['legacy', 'live'] as const) {
          try {
            await unifiedInboxApi.getThread(source, initialId);
            setSel({ kind: 'external', source, id: initialId });
            setMobileMain(true);
            return;
          } catch { /* not in this store */ }
        }
      })();
    }
  }, [initialId, threads, listQ.isLoading, sel]);

  const selectedThread = selected ? threads.find((t) => t.id === selected.id) ?? null : null;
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
  const invalidateTree = () => {
    qc.invalidateQueries({ queryKey: ['conversations-tree'] });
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
        setCopilotOutput({
          title: action === 'summarize' ? 'Summary' : 'Action items',
          content: body.summary ?? body.actionItems ?? '',
        });
      }
    } catch (err: any) {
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
  const templateItems: McMenuItem[] = [
    ...(templatesQ.data ?? [])
      .filter((t: any) => t.channel !== 'sms')
      .map((t: any) => ({ id: `tpl-${t.id}`, label: t.name, hint: 'Template', onSelect: () => insertTemplate(t.body ?? '') })),
    ...(Array.isArray(cannedQ.data) ? cannedQ.data : []).map((c: any) => ({
      id: `can-${c.id}`, label: c.name || c.title || 'Response', hint: 'Canned response',
      onSelect: () => insertTemplate(c.body ?? c.content ?? ''),
    })),
    { id: 'manage-templates', label: 'Manage templates', onSelect: () => navigate('/conversations/settings/templates') },
  ];

  /* ── Selection helpers ─────────────────────────────────────────── */
  const pick = (next: Sel) => {
    setSel(next);
    setMobileMain(true);
  };
  const activeTeam = sel?.kind === 'team' ? teams.find((t) => t.id === sel.id) ?? null : null;
  const activeChannel = sel?.kind === 'channel' ? channels.find((c) => c.id === sel.id) ?? null : null;
  const activeDm = sel?.kind === 'dm' ? members.find((m) => m.userId === sel.userId) ?? null : null;

  const routedQ = useQuery({
    queryKey: ['conversations-tree', 'routed', sel?.kind, sel?.kind === 'team' || sel?.kind === 'channel' ? sel.id : null],
    queryFn: () =>
      conversationsTreeApi.routedConversations(
        sel?.kind === 'team' ? { teamId: sel.id } : { inboxChannelId: (sel as any).id },
      ),
    enabled: sel?.kind === 'team' || sel?.kind === 'channel',
    staleTime: 15_000,
  });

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

  const notBuilt = (title: string, body: string) => setDialog({ kind: 'not-built', title, body });

  /* ── Tree rows ─────────────────────────────────────────────────── */
  const isFav = (key: TreeItemKey) => tree.favorites.includes(key);
  const star = (key: TreeItemKey) =>
    setTree((t) => ({ ...t, favorites: toggleFavorite(t.favorites, key) }));

  const externalRow = (t: UnifiedThread) => {
    const key = `external:${t.source}:${t.id}`;
    const waiting = waitingLabel(t.waitingSince);
    return (
      <TreeRow
        key={key}
        icon={<McAvatar label={t.contactLabel} avatarUrl={t.contactAvatarUrl} size={24} />}
        label={t.contactLabel}
        sub={[t.subject || t.preview || t.channelLabel, waiting && t.status === 'open' ? waiting : null]
          .filter(Boolean)
          .join(' · ')}
        badge={t.unreadCount}
        selected={selected?.id === t.id && selected?.source === t.source}
        favorite={isFav(key)}
        onToggleFavorite={() => star(key)}
        onSelect={() => pick({ kind: 'external', source: t.source, id: t.id })}
        onContextMenu={(e) => {
          e.preventDefault();
          setCtxMenu({
            x: e.clientX, y: e.clientY,
            items: [
              { id: 'open', label: 'Open conversation', onSelect: () => pick({ kind: 'external', source: t.source, id: t.id }) },
              {
                id: 'fav', label: isFav(key) ? 'Remove from favorites' : 'Add to favorites',
                icon: <Star className="h-4 w-4" aria-hidden />, onSelect: () => star(key),
              },
              {
                id: 'unread', label: 'Mark unread', icon: <Mail className="h-4 w-4" aria-hidden />,
                onSelect: () => {
                  pick({ kind: 'external', source: t.source, id: t.id });
                  unifiedInboxApi.markUnread(t.source, t.id)
                    .then(() => qc.invalidateQueries({ queryKey: ['unified-inbox', 'list'] }))
                    .catch(() => toast('error', 'Mark unread failed'));
                },
              },
              {
                id: 'archive', label: t.status === 'archived' ? 'Unarchive' : 'Archive',
                icon: <Archive className="h-4 w-4" aria-hidden />,
                onSelect: () => {
                  unifiedInboxApi.patchThread(t.source, t.id, { status: t.status === 'archived' ? 'open' : 'archived' })
                    .then(() => { qc.invalidateQueries({ queryKey: ['unified-inbox', 'list'] }); toast('success', t.status === 'archived' ? 'Unarchived' : 'Archived'); })
                    .catch((err: any) => toast('error', 'Update failed', err?.response?.data?.error || err?.message));
                },
              },
            ],
          });
        }}
      />
    );
  };

  const favoriteRows = tree.favorites
    .map((key) => {
      const [kind, a, b] = key.split(':');
      if (kind === 'external') {
        const t = threads.find((x) => x.source === a && x.id === b);
        return t ? externalRow(t) : null;
      }
      if (kind === 'team') {
        const team = teams.find((x) => x.id === a);
        return team ? teamRow(team) : null;
      }
      if (kind === 'channel') {
        const ch = channels.find((x) => x.id === a);
        return ch ? channelRow(ch) : null;
      }
      if (kind === 'dm') {
        const m = members.find((x) => x.userId === a);
        return m ? dmRow(m) : null;
      }
      return null;
    })
    .filter(Boolean);

  function dmRow(m: { userId: string; role: string; displayName: string }) {
    const key = `dm:${m.userId}`;
    return (
      <TreeRow
        key={key}
        icon={<McAvatar label={m.displayName} size={24} />}
        label={m.displayName}
        selected={sel?.kind === 'dm' && sel.userId === m.userId}
        favorite={isFav(key)}
        onToggleFavorite={() => star(key)}
        onSelect={() => pick({ kind: 'dm', userId: m.userId })}
        onContextMenu={(e) => {
          e.preventDefault();
          setCtxMenu({ x: e.clientX, y: e.clientY, items: [
            { id: 'open', label: 'Open', hint: 'Direct messages not built yet', onSelect: () => pick({ kind: 'dm', userId: m.userId }) },
            { id: 'fav', label: isFav(key) ? 'Remove from favorites' : 'Add to favorites', icon: <Star className="h-4 w-4" aria-hidden />, onSelect: () => star(key) },
            { id: 'call', label: 'Call', hint: 'Not built yet', icon: <Phone className="h-4 w-4" aria-hidden />, onSelect: () => notBuilt('Calls are not built yet', NOT_BUILT.call) },
          ] });
        }}
      />
    );
  }
  function teamRow(team: InboxTeam) {
    const key = `team:${team.id}`;
    return (
      <TreeRow
        key={key}
        icon={<Users className="h-4 w-4" aria-hidden />}
        label={team.name}
        selected={sel?.kind === 'team' && sel.id === team.id}
        favorite={isFav(key)}
        onToggleFavorite={() => star(key)}
        onSelect={() => pick({ kind: 'team', id: team.id })}
        onContextMenu={(e) => {
          e.preventDefault();
          setCtxMenu({ x: e.clientX, y: e.clientY, items: [
            { id: 'open', label: 'Open team', onSelect: () => pick({ kind: 'team', id: team.id }) },
            { id: 'fav', label: isFav(key) ? 'Remove from favorites' : 'Add to favorites', icon: <Star className="h-4 w-4" aria-hidden />, onSelect: () => star(key) },
            { id: 'members', label: 'Members', icon: <Users className="h-4 w-4" aria-hidden />, onSelect: () => { pick({ kind: 'team', id: team.id }); setTab('participants'); } },
          ] });
        }}
      />
    );
  }
  function channelRow(ch: InboxChannelRow) {
    const key = `channel:${ch.id}`;
    return (
      <TreeRow
        key={key}
        icon={<Hash className="h-4 w-4" aria-hidden />}
        label={ch.name}
        sub={ch.isEnabled ? undefined : 'Off'}
        selected={sel?.kind === 'channel' && sel.id === ch.id}
        favorite={isFav(key)}
        onToggleFavorite={() => star(key)}
        onSelect={() => pick({ kind: 'channel', id: ch.id })}
        onContextMenu={(e) => {
          e.preventDefault();
          setCtxMenu({ x: e.clientX, y: e.clientY, items: [
            { id: 'open', label: 'Open channel', onSelect: () => pick({ kind: 'channel', id: ch.id }) },
            { id: 'fav', label: isFav(key) ? 'Remove from favorites' : 'Add to favorites', icon: <Star className="h-4 w-4" aria-hidden />, onSelect: () => star(key) },
            { id: 'members', label: 'Members', icon: <Users className="h-4 w-4" aria-hidden />, onSelect: () => { pick({ kind: 'channel', id: ch.id }); setTab('participants'); } },
          ] });
        }}
      />
    );
  }

  const sectionAdd: Record<SectionId, { label: string; run: () => void }> = {
    favorites: {
      label: 'About favorites',
      run: () =>
        notBuilt(
          'Favorites live on this device',
          'Star any conversation, team, channel, or person and it pins here. Favorites and section order are saved on this device only — there is no sync API yet.',
        ),
    },
    direct: { label: 'New direct message', run: () => setDialog({ kind: 'pick-dm', title: 'Direct message' }) },
    team: {
      label: 'New team',
      run: () => { setDialogValue(''); setDialog({ kind: 'create-team', title: 'New team' }); },
    },
    channels: {
      label: 'New channel',
      run: () => { setDialogValue(''); setDialog({ kind: 'create-channel', title: 'New channel' }); },
    },
    external: { label: 'New email', run: () => setShowNew(true) },
  };

  const sectionBody = (id: SectionId) => {
    switch (id) {
      case 'favorites':
        return favoriteRows.length ? (
          <>{favoriteRows}</>
        ) : (
          <TreeEmpty>Star a conversation to pin it here. Saved on this device only.</TreeEmpty>
        );
      case 'direct':
        return members.length ? (
          <>{filterBySearch(members, searchInput, (m) => m.displayName).map(dmRow)}</>
        ) : (
          <TreeEmpty>No workspace members yet. Invite teammates from Settings.</TreeEmpty>
        );
      case 'team':
        if (teamsQ.isLoading) return <TreeEmpty>Loading teams…</TreeEmpty>;
        if (teamsQ.isError)
          return (
            <TreeEmpty>
              Teams could not load.{' '}
              <McBtn onClick={() => teamsQ.refetch()} className="font-semibold text-[var(--mc-secondary)] underline">
                Retry
              </McBtn>
            </TreeEmpty>
          );
        return teams.length ? (
          <>{filterBySearch(teams, searchInput, (t) => t.name).map(teamRow)}</>
        ) : (
          <TreeEmpty>No teams yet. Teams route customer conversations to the right people.</TreeEmpty>
        );
      case 'channels':
        if (channelsQ.isLoading) return <TreeEmpty>Loading channels…</TreeEmpty>;
        if (channelsQ.isError)
          return (
            <TreeEmpty>
              Channels could not load.{' '}
              <McBtn onClick={() => channelsQ.refetch()} className="font-semibold text-[var(--mc-secondary)] underline">
                Retry
              </McBtn>
            </TreeEmpty>
          );
        return channels.length ? (
          <>{filterBySearch(channels, searchInput, (c) => c.name).map(channelRow)}</>
        ) : (
          <TreeEmpty>No live-chat channels yet. Create one to chat with website visitors.</TreeEmpty>
        );
      case 'external':
        return (
          <>
            <div className="flex gap-1 overflow-x-auto px-2 pb-1.5 pt-0.5 [scrollbar-width:none]" aria-label="External filters">
              {(Object.keys(VIEW_LABELS) as View[]).map((v) => (
                <McBtn
                  key={v}
                  aria-pressed={view === v}
                  onClick={() => setCtxView(v as any)}
                  className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-px text-[11px] font-medium ${
                    view === v
                      ? 'border-transparent bg-[var(--mc-primary)] text-[var(--mc-on-primary)]'
                      : 'border-[var(--mc-border)] text-[var(--mc-muted)] hover:text-[var(--mc-secondary)]'
                  }`}
                >
                  {VIEW_LABELS[v]}
                </McBtn>
              ))}
              {(['all', 'email', 'live_chat'] as const).map((c) => (
                <McBtn
                  key={c}
                  aria-pressed={channel === c}
                  onClick={() => setChannel(c)}
                  className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-px text-[11px] font-medium ${
                    channel === c
                      ? 'border-transparent bg-[var(--mc-hover)] text-[var(--mc-text)]'
                      : 'border-[var(--mc-border)] text-[var(--mc-muted)] hover:text-[var(--mc-secondary)]'
                  }`}
                >
                  {c === 'all' ? 'All channels' : c === 'email' ? 'Email' : 'Live chat'}
                </McBtn>
              ))}
            </div>
            {listQ.isLoading && threads.length === 0 && <TreeEmpty>Loading conversations…</TreeEmpty>}
            {listQ.isError && threads.length === 0 && (
              <TreeEmpty>
                Conversations could not load — this is a load failure, not an empty inbox.{' '}
                <McBtn onClick={() => listQ.refetch()} className="font-semibold text-[var(--mc-secondary)] underline">
                  Retry
                </McBtn>
              </TreeEmpty>
            )}
            {!listQ.isLoading && !listQ.isError && threads.length === 0 && (
              <TreeEmpty>
                {search.trim()
                  ? `No matches for “${search.trim()}”.`
                  : view === 'unread'
                    ? 'You are caught up.'
                    : 'No customer conversations here yet. Email and live chat land in External.'}
              </TreeEmpty>
            )}
            {threads.map(externalRow)}
            <div ref={sentinelRef} aria-hidden className="h-1" />
            {listQ.isFetchingNextPage && <TreeEmpty>Loading more…</TreeEmpty>}
            {total > threads.length && !listQ.isFetchingNextPage && (
              <TreeEmpty>
                Showing {threads.length} of {total}
              </TreeEmpty>
            )}
          </>
        );
    }
  };

  const newMenuItems: McMenuItem[] = [
    {
      id: 'new-email', label: 'Message', hint: 'New email to a customer',
      icon: <Mail className="h-4 w-4" aria-hidden />, onSelect: () => setShowNew(true),
    },
    {
      id: 'new-dm', label: 'Direct message', hint: 'Not built yet — pick a teammate to see why',
      icon: <MessageSquare className="h-4 w-4" aria-hidden />,
      onSelect: () => setDialog({ kind: 'pick-dm', title: 'Direct message' }),
    },
    {
      id: 'new-channel', label: 'Channel', hint: 'Customer live-chat channel',
      icon: <Hash className="h-4 w-4" aria-hidden />,
      onSelect: () => { setDialogValue(''); setDialog({ kind: 'create-channel', title: 'New channel' }); },
    },
    {
      id: 'new-team', label: 'Team', hint: 'Route conversations to a team',
      icon: <Users className="h-4 w-4" aria-hidden />,
      onSelect: () => { setDialogValue(''); setDialog({ kind: 'create-team', title: 'New team' }); },
    },
    {
      id: 'new-group', label: 'Group DM', hint: 'Not built yet',
      icon: <Users className="h-4 w-4" aria-hidden />,
      onSelect: () => notBuilt('Group DMs are not built yet', NOT_BUILT.groupDm),
    },
    {
      id: 'new-call', label: 'Call', hint: 'Not built yet',
      icon: <Phone className="h-4 w-4" aria-hidden />,
      onSelect: () => notBuilt('Calls are not built yet', NOT_BUILT.call),
    },
  ];

  /* ── Header model ──────────────────────────────────────────────── */
  const header = (() => {
    if (sel?.kind === 'external' && thread)
      return {
        icon: <McAvatar label={thread.contactLabel} avatarUrl={thread.contactAvatarUrl} size={30} />,
        title: thread.contactLabel,
        sub: [thread.subject, thread.channelLabel, thread.status !== 'open' ? thread.status : null,
          thread.assignedUserId ? memberName(thread.assignedUserId) : 'Unassigned']
          .filter(Boolean).join(' · '),
      };
    if (activeTeam)
      return {
        icon: (
          <span className="inline-flex h-[30px] w-[30px] items-center justify-center rounded-[9px] bg-[var(--mc-hover)] text-[var(--mc-secondary)]">
            <Users className="h-4 w-4" aria-hidden />
          </span>
        ),
        title: activeTeam.name,
        sub: activeTeam.description || `${activeTeam.members?.length ?? 0} members · routes customer conversations`,
      };
    if (activeChannel)
      return {
        icon: (
          <span className="inline-flex h-[30px] w-[30px] items-center justify-center rounded-[9px] bg-[var(--mc-hover)] text-[var(--mc-secondary)]">
            <Hash className="h-4 w-4" aria-hidden />
          </span>
        ),
        title: activeChannel.name,
        sub: activeChannel.welcomeMessage || `Customer live-chat channel${activeChannel.isEnabled ? '' : ' · off'}`,
      };
    if (activeDm)
      return {
        icon: <McAvatar label={activeDm.displayName} size={30} />,
        title: activeDm.displayName,
        sub: `${activeDm.role} · direct messages not built yet`,
      };
    return null;
  })();

  const participantCount =
    sel?.kind === 'external' ? members.length + 1
    : activeTeam ? (activeTeam.members?.length ?? 0)
    : activeChannel ? (activeChannel.agents?.length ?? 0)
    : activeDm ? 1
    : 0;

  const snoozeUntil = (hours: number) => new Date(Date.now() + hours * 3600_000).toISOString();
  const canRename = !!(activeTeam || activeChannel);
  const headerMenuItems: McMenuItem[] = [
    {
      id: 'rename', label: 'Rename', icon: <Pencil className="h-4 w-4" aria-hidden />,
      hint: canRename ? undefined : 'Not available on this conversation',
      disabled: !canRename,
      onSelect: () => {
        setDialogValue(activeTeam?.name ?? activeChannel?.name ?? '');
        setDialog({ kind: 'rename', title: activeTeam ? 'Rename team' : 'Rename channel' });
      },
    },
    {
      id: 'topic', label: activeChannel ? 'Welcome message' : 'Topic',
      icon: <FileText className="h-4 w-4" aria-hidden />,
      hint: canRename ? undefined : 'Not available on this conversation',
      disabled: !canRename,
      onSelect: () => {
        setDialogValue(activeTeam?.description ?? activeChannel?.welcomeMessage ?? '');
        setDialog({ kind: 'topic', title: activeChannel ? 'Welcome message' : 'Team topic' });
      },
    },
    {
      id: 'notifications', label: 'Notifications', hint: 'Not built yet',
      icon: <Bell className="h-4 w-4" aria-hidden />,
      onSelect: () => notBuilt('Notifications are not built yet', NOT_BUILT.notifications),
    },
    {
      id: 'members', label: 'Members', icon: <Users className="h-4 w-4" aria-hidden />,
      onSelect: () => setTab('participants'),
    },
    ...(sel?.kind === 'external' && thread
      ? ([
          {
            id: 'assign', label: 'Assign…', icon: <UserPlus className="h-4 w-4" aria-hidden />,
            onSelect: () => setDialog({ kind: 'invite', title: 'Assign conversation' }),
          },
          {
            id: 'snooze', label: thread.status === 'snoozed' ? 'Unsnooze' : 'Snooze until tomorrow',
            icon: <Clock className="h-4 w-4" aria-hidden />,
            onSelect: () =>
              patchMutation.mutate(
                thread.status === 'snoozed' ? { status: 'open' } : { snoozedUntil: snoozeUntil(24) },
              ),
          },
          {
            id: 'mark-unread', label: 'Mark unread', icon: <Mail className="h-4 w-4" aria-hidden />,
            onSelect: () => markUnread.mutate(),
          },
          {
            id: 'archive', label: thread.status === 'archived' ? 'Unarchive' : 'Archive',
            icon: thread.status === 'archived'
              ? <ArchiveRestore className="h-4 w-4" aria-hidden />
              : <Archive className="h-4 w-4" aria-hidden />,
            onSelect: () =>
              patchMutation.mutate({ status: thread.status === 'archived' ? 'open' : 'archived' }),
          },
          { id: 'create-task', label: 'Create task', onSelect: () => openContextAction('task') },
          { id: 'create-estimate', label: 'Create estimate', onSelect: () => openContextAction('estimate') },
          { id: 'create-invoice', label: 'Create invoice', onSelect: () => openContextAction('invoice') },
          { id: 'book', label: 'Book appointment', onSelect: () => openContextAction('book') },
          ...(thread.contactId
            ? [{ id: 'view-contact', label: 'View contact', onSelect: () => navigate(`/crm/contacts/${thread.contactId}`) }]
            : []),
        ] as McMenuItem[])
      : []),
    {
      id: 'leave', label: 'Leave', danger: true, icon: <LogOut className="h-4 w-4" aria-hidden />,
      hint: activeTeam || activeChannel ? undefined : 'Not available on this conversation',
      disabled: !(activeTeam || activeChannel),
      onSelect: () => void leaveCurrent(),
    },
  ];

  async function leaveCurrent() {
    try {
      if (activeTeam) {
        if (!activeTeam.members?.some((m) => m.userId === clerkUserId)) {
          toast('error', 'You are not a member of this team', 'Nothing to leave.');
          return;
        }
        await conversationsTreeApi.removeTeamMember(activeTeam.id, clerkUserId);
        toast('success', `Left ${activeTeam.name}`);
      } else if (activeChannel) {
        if (!activeChannel.agents?.some((a) => a.userId === clerkUserId)) {
          toast('error', 'You are not an agent on this channel', 'Nothing to leave.');
          return;
        }
        await conversationsTreeApi.removeChannelAgent(activeChannel.id, clerkUserId);
        toast('success', `Left ${activeChannel.name}`);
      }
      invalidateTree();
    } catch (e: any) {
      toast('error', 'Leave failed', e?.response?.data?.error || e?.message);
    }
  }

  async function submitDialog() {
    if (!dialog) return;
    const value = dialogValue.trim();
    try {
      if (dialog.kind === 'create-team') {
        if (!value) return;
        const team = await conversationsTreeApi.createTeam(value);
        invalidateTree();
        pick({ kind: 'team', id: team.id });
        toast('success', `Team “${team.name}” created`);
      } else if (dialog.kind === 'create-channel') {
        if (!value) return;
        const ch = await conversationsTreeApi.createChannel(value);
        invalidateTree();
        pick({ kind: 'channel', id: ch.id });
        toast('success', `Channel “${ch.name}” created`, 'It is a customer live-chat channel.');
      } else if (dialog.kind === 'rename') {
        if (!value) return;
        if (activeTeam) await conversationsTreeApi.updateTeam(activeTeam.id, { name: value });
        if (activeChannel) await conversationsTreeApi.updateChannel(activeChannel.id, { name: value });
        invalidateTree();
        toast('success', 'Renamed');
      } else if (dialog.kind === 'topic') {
        if (activeTeam) await conversationsTreeApi.updateTeam(activeTeam.id, { description: value });
        if (activeChannel) await conversationsTreeApi.updateChannel(activeChannel.id, { welcomeMessage: value });
        invalidateTree();
        toast('success', 'Saved');
      }
      setDialog(null);
    } catch (e: any) {
      toast('error', 'Save failed', e?.response?.data?.error || e?.message);
    }
  }

  /* ── Participants ──────────────────────────────────────────────── */
  type Participant = {
    userId: string; name: string; role: string; note?: string;
    removable?: boolean; onRemove?: () => void;
  };
  const participants: Participant[] = (() => {
    if (sel?.kind === 'external' && thread) {
      return [
        {
          userId: 'customer', name: thread.contactLabel, role: 'Customer',
          note: [thread.contactEmail, thread.channelLabel].filter(Boolean).join(' · '),
        },
        ...members.map((m) => ({
          userId: m.userId, name: m.displayName, role: m.role,
          note: thread.assignedUserId === m.userId ? 'Assigned to this conversation' : undefined,
        })),
      ];
    }
    if (activeTeam) {
      return (activeTeam.members ?? []).map((tm) => {
        const m = members.find((x) => x.userId === tm.userId);
        return {
          userId: tm.userId, name: m?.displayName ?? tm.userId, role: m?.role ?? 'member',
          removable: true,
          onRemove: () =>
            conversationsTreeApi.removeTeamMember(activeTeam.id, tm.userId)
              .then(() => { invalidateTree(); toast('success', 'Removed from team'); })
              .catch((e: any) => toast('error', 'Remove failed', e?.response?.data?.error || e?.message)),
        };
      });
    }
    if (activeChannel) {
      return (activeChannel.agents ?? []).map((a) => {
        const m = members.find((x) => x.userId === a.userId);
        return {
          userId: a.userId, name: m?.displayName ?? a.userId, role: m?.role ?? 'agent',
          note: a.availabilityStatus,
          removable: true,
          onRemove: () =>
            conversationsTreeApi.removeChannelAgent(activeChannel.id, a.userId)
              .then(() => { invalidateTree(); toast('success', 'Removed from channel'); })
              .catch((e: any) => toast('error', 'Remove failed', e?.response?.data?.error || e?.message)),
        };
      });
    }
    if (activeDm) return [{ userId: activeDm.userId, name: activeDm.displayName, role: activeDm.role }];
    return [];
  })();
  const visibleParticipants = filterBySearch(participants, participantSearch, (p) => `${p.name} ${p.role}`);

  const inviteCandidates = members.filter((m) => {
    if (activeTeam) return !activeTeam.members?.some((tm) => tm.userId === m.userId);
    if (activeChannel) return !activeChannel.agents?.some((a) => a.userId === m.userId);
    return true;
  });

  async function inviteMember(userId: string) {
    try {
      if (activeTeam) {
        await conversationsTreeApi.addTeamMember(activeTeam.id, userId);
        toast('success', `${memberName(userId)} added to ${activeTeam.name}`);
      } else if (activeChannel) {
        await conversationsTreeApi.addChannelAgent(activeChannel.id, userId);
        toast('success', `${memberName(userId)} added to ${activeChannel.name}`);
      } else if (sel?.kind === 'external') {
        patchMutation.mutate({ assignedUserId: userId });
      }
      invalidateTree();
      setDialog(null);
    } catch (e: any) {
      toast('error', 'Invite failed', e?.response?.data?.error || e?.message);
    }
  }

  const composerEnabled = sel?.kind === 'external' && !!thread && !dndBlocked;
  const composerPlaceholder =
    sel?.kind === 'dm' ? 'Direct messages are not built yet'
    : sel?.kind === 'team' ? 'Team chat is not built yet'
    : sel?.kind === 'channel' ? 'Channel chat is not built yet'
    : dndBlocked ? 'Do Not Contact is on — replies are blocked'
    : privateNote ? 'Private note for your team…'
    : thread ? `Message ${thread.contactLabel}…`
    : 'Select a conversation';

  const insertAtCursor = (text: string) => {
    updateDraft(draft ? `${draft}${draft.endsWith(' ') || draft.endsWith('\n') ? '' : ' '}${text}` : text);
    composerRef.current?.focus();
  };
  const doSend = () => {
    if (!draft.trim() || sendMutation.isPending || !composerEnabled) return;
    sendMutation.mutate({ body: draft, private: privateNote });
  };

  const routed = routedQ.data?.conversations ?? [];

  return (
    <div
      style={MC_VARS}
      className="flex h-full min-h-0 w-full overflow-hidden bg-[var(--mc-bg)] text-[var(--mc-text)]"
    >
      <McMotionStyle />
      {ctxMenu && (
        <McContextMenu x={ctxMenu.x} y={ctxMenu.y} items={ctxMenu.items} onClose={() => setCtxMenu(null)} />
      )}
      {/* ── 220px tree sidebar ─────────────────────────────────── */}
      <aside
        aria-label="Conversations"
        className={`${mobileMain ? 'hidden md:flex' : 'flex'} w-full shrink-0 flex-col border-r border-[var(--mc-border)] bg-[var(--mc-panel)] md:w-[220px]`}
      >
        <div className="shrink-0 px-3 pb-2 pt-3">
          <div className="flex items-center gap-2 px-1">
            <p className="flex-1 text-[15px] font-semibold tracking-tight">Conversations</p>
            {unreadTotal > 0 && (
              <span className="rounded-full bg-[var(--mc-primary)] px-1.5 py-px text-[10.5px] font-semibold tabular-nums text-[var(--mc-on-primary)]">
                {unreadTotal}
              </span>
            )}
            <span className="relative">
              <CircleAction
                label="Conversation settings"
                onClick={() => setOpenMenu(openMenu === 'settings' ? null : 'settings')}
              >
                <Settings className="h-4 w-4" aria-hidden />
              </CircleAction>
              <McMenu
                open={openMenu === 'settings'}
                onClose={() => setOpenMenu(null)}
                align="right"
                header="Setup"
                items={[
                  { id: 's-channels', label: 'Channels', onSelect: () => navigate('/conversations/settings/channels') },
                  { id: 's-live', label: 'Live chat', onSelect: () => navigate('/conversations/settings/live-chat') },
                  { id: 's-templates', label: 'Templates', onSelect: () => navigate('/conversations/settings/templates') },
                  { id: 's-tags', label: 'Tags', onSelect: () => navigate('/conversations/settings/tags') },
                ]}
              />
            </span>
          </div>

          {/* New split-pill */}
          <div className="relative mt-3 flex">
            <McBtn
              onClick={() => setShowNew(true)}
              className="flex-1 rounded-l-full bg-[var(--mc-primary)] py-[7px] text-[13px] font-semibold text-[var(--mc-on-primary)] hover:opacity-90"
            >
              <Plus className="h-4 w-4" aria-hidden /> New
            </McBtn>
            <McBtn
              aria-label="More ways to start"
              aria-haspopup="menu"
              aria-expanded={openMenu === 'new'}
              onClick={() => setOpenMenu(openMenu === 'new' ? null : 'new')}
              className="w-9 rounded-r-full border-l border-[var(--mc-border)] bg-[var(--mc-primary)] text-[var(--mc-on-primary)] hover:opacity-90"
            >
              <ChevronDown className="h-4 w-4" aria-hidden />
            </McBtn>
            <McMenu
              open={openMenu === 'new'}
              onClose={() => setOpenMenu(null)}
              header="Start"
              items={newMenuItems}
              width={264}
            />
          </div>

          <div className="mt-2.5 flex items-center gap-2 rounded-full border border-[var(--mc-border)] bg-[var(--mc-raised)] px-3 py-[6px] focus-within:border-[var(--mc-muted)]">
            <Search className="h-3.5 w-3.5 shrink-0 text-[var(--mc-muted)]" aria-hidden />
            <McInput
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search"
              aria-label="Search conversations, people, teams, channels"
            />
            {searchInput && (
              <McBtn
                aria-label="Clear search"
                onClick={() => { setSearchInput(''); setSearch(''); }}
                className="shrink-0 text-[var(--mc-muted)] hover:text-[var(--mc-text)]"
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </McBtn>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto pb-3">
          <DisconnectedBanner />
          {tree.order.map((id) => (
            <TreeSection
              key={id}
              label={SECTION_LABELS[id]}
              count={
                id === 'external' ? total
                : id === 'direct' ? members.length
                : id === 'team' ? teams.length
                : id === 'channels' ? channels.length
                : favoriteRows.length
              }
              collapsed={!!tree.collapsed[id]}
              onToggle={() =>
                setTree((t) => ({ ...t, collapsed: { ...t.collapsed, [id]: !t.collapsed[id] } }))
              }
              onAdd={sectionAdd[id].run}
              addLabel={sectionAdd[id].label}
              onDragStartSection={() => { dragSection.current = id; }}
              onDropSection={() => {
                if (dragSection.current) {
                  setTree((t) => ({ ...t, order: reorderSections(t.order, dragSection.current!, id) }));
                  dragSection.current = null;
                }
              }}
            >
              {sectionBody(id)}
            </TreeSection>
          ))}
          <p className="px-4 pt-2 text-[11px] leading-4 text-[var(--mc-muted)]">
            Section order and favorites are saved on this device only.
          </p>
        </div>
      </aside>

      {/* ── Main pane ──────────────────────────────────────────── */}
      <main
        aria-label="Conversation"
        className={`${mobileMain ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col bg-[var(--mc-bg)]`}
      >
        {!sel || !header ? (
          <div className="flex flex-1 items-center justify-center px-6">
            <div className="max-w-[420px] text-center">
              <p className="text-[17px] font-semibold">Pick a conversation</p>
              <p className="mt-1.5 text-[13.5px] leading-5 text-[var(--mc-secondary)]">
                Customer email and live chat live under External. Teams and channels route that
                work to the right people. Direct messages and calls are not built yet — the tree
                says so where they will land.
              </p>
              <McBtn
                onClick={() => setShowNew(true)}
                className="mt-4 rounded-full bg-[var(--mc-primary)] px-4 py-2 text-[13px] font-semibold text-[var(--mc-on-primary)] hover:opacity-90"
              >
                <Plus className="h-4 w-4" aria-hidden /> New email
              </McBtn>
            </div>
          </div>
        ) : (
          <>
            {/* Channel header */}
            <header className="shrink-0 border-b border-[var(--border)] bg-[var(--sidebar-bg)] px-3 pb-2.5 pt-2.5 sm:px-4">
              <div className="flex items-center gap-2.5">
                <span className="md:hidden">
                  <CircleAction label="Back to conversations" onClick={() => setMobileMain(false)}>
                    <ArrowLeft className="h-4 w-4" aria-hidden />
                  </CircleAction>
                </span>
                {header.icon}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-semibold leading-5" title={header.title}>
                    {header.title}
                  </p>
                  <p className="truncate text-[12px] leading-4 text-[var(--mc-muted)]" title={header.sub}>
                    {header.sub}
                  </p>
                </div>
                <McBtn
                  aria-pressed={isFav(selKey(sel))}
                  onClick={() => star(selKey(sel))}
                  title={isFav(selKey(sel)) ? 'Remove from favorites' : 'Add to favorites'}
                  className={`!hidden h-8 items-center sm:!inline-flex gap-1.5 whitespace-nowrap rounded-full border border-[var(--mc-border)] px-3 text-[12.5px] font-medium sm:inline-flex ${
                    isFav(selKey(sel))
                      ? 'bg-[var(--mc-hover)] text-[var(--mc-text)]'
                      : 'bg-[var(--mc-raised)] text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]'
                  }`}
                >
                  <Star className="h-3.5 w-3.5" aria-hidden fill={isFav(selKey(sel)) ? 'currentColor' : 'none'} />
                  Favorite
                </McBtn>
                <span className="relative">
                  <McBtn
                    aria-haspopup="menu"
                    aria-expanded={openMenu === 'ask-ai'}
                    disabled={sel.kind !== 'external'}
                    title={sel.kind === 'external' ? 'Ask AI about this conversation' : 'Ask AI works on customer conversations'}
                    onClick={() => setOpenMenu(openMenu === 'ask-ai' ? null : 'ask-ai')}
                    className="h-8 whitespace-nowrap rounded-full border border-[var(--mc-border)] bg-[var(--mc-raised)] px-3 text-[12.5px] font-medium text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden />
                    {copilotLoading ? 'Asking…' : 'Ask AI'}
                  </McBtn>
                  <McMenu
                    open={openMenu === 'ask-ai'}
                    onClose={() => setOpenMenu(null)}
                    align="right"
                    header="Ask AI"
                    items={[
                      { id: 'ai-draft', label: 'Draft reply', hint: 'Lands in the composer — you press Send', onSelect: () => void runCopilot('draft') },
                      { id: 'ai-sum', label: 'Summarize', onSelect: () => void runCopilot('summarize') },
                      { id: 'ai-actions', label: 'Action items', onSelect: () => void runCopilot('action-items') },
                    ]}
                  />
                </span>
                <McBtn
                  onClick={() =>
                    setDialog({
                      kind: 'invite',
                      title: sel.kind === 'external' ? 'Assign conversation' : 'Invite members',
                    })
                  }
                  disabled={sel.kind === 'dm'}
                  title={sel.kind === 'dm' ? 'Nothing to invite someone to yet' : undefined}
                  className="!hidden h-8 whitespace-nowrap sm:!inline-flex rounded-full bg-[var(--mc-primary)] px-3 text-[12.5px] font-semibold text-[var(--mc-on-primary)] hover:opacity-90 sm:inline-flex"
                >
                  <UserPlus className="h-3.5 w-3.5" aria-hidden />
                  {sel.kind === 'external' ? 'Assign' : 'Invite'}
                </McBtn>
                <CircleAction
                  label="Call"
                  title={`Call — ${NOT_BUILT.call}`}
                  onClick={() => notBuilt('Calls are not built yet', NOT_BUILT.call)}
                >
                  <Phone className="h-4 w-4" aria-hidden />
                </CircleAction>
                {sel.kind === 'external' && (
                  <CircleAction label="Customer panel" title="Customer panel" onClick={toggleContext}>
                    <PanelRight className="h-4 w-4" aria-hidden />
                  </CircleAction>
                )}
                <span className="relative">
                  <CircleAction
                    label="Conversation menu"
                    onClick={() => setOpenMenu(openMenu === 'header' ? null : 'header')}
                  >
                    <MoreHorizontal className="h-4 w-4" aria-hidden />
                  </CircleAction>
                  <McMenu
                    open={openMenu === 'header'}
                    onClose={() => setOpenMenu(null)}
                    align="right"
                    items={headerMenuItems}
                    width={264}
                  />
                </span>
              </div>
              <div className="mt-2.5 overflow-x-auto">
                <TabPill
                  ariaLabel="Conversation tabs"
                  value={tab}
                  onChange={setTab}
                  tabs={[
                    { id: 'messages', label: 'Messages' },
                    { id: 'attachments', label: 'Attachments' },
                    { id: 'calls', label: 'Calls' },
                    { id: 'participants', label: 'Participants', count: participantCount },
                  ]}
                />
              </div>
            </header>

            {/* Tab bodies */}
            {tab === 'attachments' && (
              <div className="flex flex-1 items-start justify-center overflow-y-auto px-4 py-10">
                <NotBuiltNote title="No attachments here yet" body={NOT_BUILT.attachments} />
              </div>
            )}
            {tab === 'calls' && (
              <div className="flex flex-1 items-start justify-center overflow-y-auto px-4 py-10">
                <NotBuiltNote title="Calls are not built yet" body={NOT_BUILT.call} />
              </div>
            )}
            {tab === 'participants' && (
              <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-6">
                <div className="mx-auto max-w-[640px]">
                  <div className="flex items-center gap-2 rounded-full border border-[var(--mc-border)] bg-[var(--mc-panel)] px-3.5 py-2 focus-within:border-[var(--mc-muted)]">
                    <Search className="h-4 w-4 shrink-0 text-[var(--mc-muted)]" aria-hidden />
                    <McInput
                      value={participantSearch}
                      onChange={(e) => setParticipantSearch(e.target.value)}
                      placeholder="Search participants"
                      aria-label="Search participants"
                    />
                  </div>
                  <div className="mt-3 overflow-hidden rounded-[14px] border border-[var(--mc-border)] bg-[var(--mc-panel)]">
                    {visibleParticipants.length === 0 && (
                      <p className="px-4 py-5 text-[13px] text-[var(--mc-muted)]">
                        {participants.length === 0
                          ? 'No participants yet. Use Invite to add a teammate.'
                          : `No participants match “${participantSearch}”.`}
                      </p>
                    )}
                    {visibleParticipants.map((p) => (
                      <div
                        key={p.userId}
                        className="flex items-center gap-3 border-b border-[var(--mc-border)] px-4 py-3 last:border-b-0"
                      >
                        <McAvatar label={p.name} size={34} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13.5px] font-medium text-[var(--mc-text)]">{p.name}</p>
                          {p.note && <p className="truncate text-[12px] text-[var(--mc-muted)]">{p.note}</p>}
                        </div>
                        <span className="shrink-0 rounded-full border border-[var(--mc-border)] bg-[var(--mc-raised)] px-2 py-px text-[11px] font-medium capitalize text-[var(--mc-secondary)]">
                          {p.role}
                        </span>
                        {p.removable && (
                          <McBtn
                            aria-label={`Remove ${p.name}`}
                            title={`Remove ${p.name}`}
                            onClick={p.onRemove}
                            className="h-7 w-7 shrink-0 rounded-full text-[var(--mc-muted)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden />
                          </McBtn>
                        )}
                      </div>
                    ))}
                  </div>
                  {sel.kind === 'external' && (
                    <p className="mt-3 text-[12px] leading-4 text-[var(--mc-muted)]">
                      Everyone in the workspace can see this customer conversation. Assign sets who
                      owns the reply.
                    </p>
                  )}
                </div>
              </div>
            )}

            {tab === 'messages' && (
              <>
                {copilotOutput && sel.kind === 'external' && (
                  <div className="mx-4 mt-3 shrink-0 rounded-[14px] border border-[var(--mc-border)] bg-[var(--mc-panel)] p-4 md:mx-6">
                    <div className="flex items-center justify-between gap-2">
                      <p className="flex items-center gap-1.5 text-[13.5px] font-semibold">
                        <Sparkles className="h-4 w-4 text-[var(--mc-muted)]" aria-hidden />
                        {copilotOutput.title}
                      </p>
                      <CircleAction label="Dismiss" onClick={() => setCopilotOutput(null)}>
                        <X className="h-4 w-4" aria-hidden />
                      </CircleAction>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-[13.5px] leading-5 text-[var(--mc-secondary)]">
                      {copilotOutput.content}
                    </p>
                    {copilotOutput.title === 'Action items' && (
                      <McBtn
                        onClick={() => openContextAction('task')}
                        className="mt-2 rounded-full border border-[var(--mc-border)] bg-[var(--mc-raised)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]"
                      >
                        <CheckSquare className="h-3.5 w-3.5" aria-hidden /> Create task
                      </McBtn>
                    )}
                  </div>
                )}

                <div
                  ref={streamRef}
                  className="relative min-h-0 flex-1 overflow-y-auto px-4 py-5 md:px-6"
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
                    if (nearBottomRef.current) setNewBelow(0);
                  }}
                >
                  {sel.kind === 'dm' && activeDm && (
                    <div className="flex h-full items-start justify-center pt-10">
                      <NotBuiltNote
                        title={`No direct messages with ${activeDm.displayName} yet`}
                        body={NOT_BUILT.directMessage}
                      />
                    </div>
                  )}
                  {(sel.kind === 'team' || sel.kind === 'channel') && (
                    <div className="mx-auto max-w-[680px]">
                      <NotBuiltNote
                        title={sel.kind === 'team' ? 'Team chat is not built yet' : 'Channel chat is not built yet'}
                        body={sel.kind === 'team' ? NOT_BUILT.teamChat : NOT_BUILT.channelChat}
                      />
                      <p className="mb-2 mt-6 text-[12px] font-semibold uppercase tracking-[0.08em] text-[var(--mc-muted)]">
                        {sel.kind === 'team' ? 'Routed customer conversations' : 'Conversations through this channel'}
                        {routedQ.data ? ` · ${routedQ.data.total}` : ''}
                      </p>
                      {routedQ.isLoading && <p className="text-[13px] text-[var(--mc-muted)]">Loading…</p>}
                      {routedQ.isError && (
                        <p className="text-[13px] text-[var(--mc-secondary)]">
                          Routed conversations could not load.{' '}
                          <McBtn onClick={() => routedQ.refetch()} className="font-semibold underline">
                            Retry
                          </McBtn>
                        </p>
                      )}
                      {!routedQ.isLoading && !routedQ.isError && routed.length === 0 && (
                        <p className="rounded-[12px] border border-[var(--mc-border)] bg-[var(--mc-panel)] px-4 py-4 text-[13px] text-[var(--mc-muted)]">
                          None yet. Customer conversations{' '}
                          {sel.kind === 'team' ? 'assigned to this team' : 'that arrive through this channel'}{' '}
                          will list here and open in External.
                        </p>
                      )}
                      <div className="overflow-hidden rounded-[14px] border border-[var(--mc-border)] bg-[var(--mc-panel)] empty:hidden">
                        {routed.map((r) => (
                          <McBtn
                            key={r.id}
                            onClick={() => pick({ kind: 'external', source: 'live', id: r.id })}
                            className="w-full !justify-start gap-3 border-b border-[var(--mc-border)] px-4 py-3 text-left last:border-b-0 hover:bg-[var(--mc-raised)]"
                          >
                            <McAvatar label={r.inboxContact?.name || r.inboxContact?.email || 'Customer'} size={30} />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[13.5px] font-medium text-[var(--mc-text)]">
                                {r.inboxContact?.name || r.inboxContact?.email || 'Customer'}
                              </span>
                              <span className="block truncate text-[12px] text-[var(--mc-muted)]">
                                {[r.subject, r.inboxChannel?.name, r.status !== 'open' ? r.status : null]
                                  .filter(Boolean)
                                  .join(' · ') || 'Live chat'}
                              </span>
                            </span>
                            {r.unreadCount > 0 && (
                              <span className="rounded-full bg-[var(--mc-primary)] px-1.5 py-px text-[10.5px] font-semibold tabular-nums text-[var(--mc-on-primary)]">
                                {r.unreadCount}
                              </span>
                            )}
                            <span className="shrink-0 text-[11.5px] text-[var(--mc-muted)]">
                              {timeAgo(r.lastActivityAt)}
                            </span>
                          </McBtn>
                        ))}
                      </div>
                    </div>
                  )}
                  {sel.kind === 'external' && thread && (
                    <>
                      {thread.subject && (
                        <h2 className="mx-auto mb-2 max-w-[76ch] text-[17px] font-semibold tracking-tight">
                          {thread.subject}
                        </h2>
                      )}
                      {threadQ.isLoading && messages.length === 0 && (
                        <p className="text-[13px] text-[var(--mc-muted)]">Loading messages…</p>
                      )}
                      {threadQ.isError && (
                        <div className="flex justify-center pt-8">
                          <NotBuiltNote
                            title="This conversation could not load"
                            body="That is a load failure, not an empty thread. Retry, or pick another conversation."
                          />
                        </div>
                      )}
                      <MessageStream
                        messages={messages}
                        customerLabel={thread.contactLabel}
                        channelLabel={thread.channelLabel}
                        onRetry={(body) => sendMutation.mutate({ body })}
                        onNotBuilt={notBuilt}
                        onContextMenu={(x, y, items) => setCtxMenu({ x, y, items })}
                      />
                    </>
                  )}
                </div>
                {newBelow > 0 && (
                  <div className="flex shrink-0 justify-center pb-2">
                    <McBtn
                      onClick={() => scrollToBottom(true)}
                      className="rounded-full border border-[var(--mc-border)] bg-[var(--mc-raised)] px-3 py-1 text-[12.5px] font-medium text-[var(--mc-secondary)]"
                    >
                      <ChevronDown className="h-4 w-4" aria-hidden /> {newBelow} new
                    </McBtn>
                  </div>
                )}

                {/* Composer */}
                <div className="shrink-0 px-3 pb-3 pt-1 md:px-5 md:pb-4">
                  <div className="mx-auto max-w-[860px]">
                    {dndBlocked && sel.kind === 'external' && (
                      <p role="alert" className="mb-2 flex items-center gap-1.5 rounded-[12px] border border-[var(--mc-border)] bg-[var(--mc-raised)] px-3.5 py-2.5 text-[13px] text-[var(--mc-secondary)]">
                        <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden />
                        Do Not Contact is on for this customer — email replies are blocked.
                      </p>
                    )}
                    {!dndBlocked && suppression && thread?.channel !== 'live_chat' && sel.kind === 'external' && (
                      <p role="alert" className="mb-2 flex items-center gap-1.5 rounded-[12px] border border-[var(--mc-border)] bg-[var(--mc-raised)] px-3.5 py-2.5 text-[13px] text-[var(--mc-secondary)]">
                        <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden />
                        Suppressed for marketing ({suppression.reason}). A direct reply still sends.
                      </p>
                    )}
                    {aiDraft && (
                      <div className="mb-2 flex items-center gap-2 rounded-[12px] border border-[var(--mc-border)] bg-[var(--mc-panel)] px-3.5 py-2.5">
                        <Sparkles className="h-4 w-4 shrink-0 text-[var(--mc-muted)]" aria-hidden />
                        <p className="flex-1 text-[13px] text-[var(--mc-secondary)]">
                          AI draft — review before sending. Nothing sends until you press Send.
                        </p>
                        <McBtn
                          onClick={() => { updateDraft(''); setAiDraft(false); }}
                          className="rounded-full border border-[var(--mc-border)] px-3 py-1 text-[12.5px] font-medium text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]"
                        >
                          Discard
                        </McBtn>
                      </div>
                    )}
                    {sendError && (
                      <p role="alert" className="mb-2 rounded-[12px] border border-[var(--mc-border)] bg-[var(--mc-raised)] px-3.5 py-2.5 text-[13px] text-[var(--mc-secondary)]">
                        {sendError}
                      </p>
                    )}

                    {sel.kind === 'external' && (
                      <div className="mb-2 flex flex-wrap items-center gap-1.5">
                        <span className="relative">
                          <McBtn
                            onClick={() => setOpenMenu(openMenu === 'templates' ? null : 'templates')}
                            className="rounded-full border border-[var(--mc-border)] bg-[var(--mc-panel)] px-3 py-1 text-[12px] font-medium text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]"
                          >
                            <FileText className="h-3.5 w-3.5" aria-hidden /> Templates
                          </McBtn>
                          <McMenu
                              placement="up"
                              open={openMenu === 'templates'}
                              onClose={() => setOpenMenu(null)}
                              header="Insert"
                              items={templateItems}
                            />
                        </span>
                        {selected?.source === 'live' ? (
                          <McBtn
                            aria-pressed={privateNote}
                            onClick={() => setPrivateNote((v) => !v)}
                            className={`rounded-full border px-3 py-1 text-[12px] font-medium ${
                              privateNote
                                ? 'border-transparent bg-[var(--mc-primary)] text-[var(--mc-on-primary)]'
                                : 'border-[var(--mc-border)] bg-[var(--mc-panel)] text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]'
                            }`}
                          >
                            {privateNote ? 'Private note on' : 'Private note'}
                          </McBtn>
                        ) : (
                          <McBtn
                            disabled
                            title="Private notes are not available on email threads yet — use an internal note on the customer."
                            className="rounded-full border border-[var(--mc-border)] bg-[var(--mc-panel)] px-3 py-1 text-[12px] font-medium text-[var(--mc-muted)]"
                          >
                            Private note
                          </McBtn>
                        )}
                        <span className="flex-1" />
                        <span className="hidden text-[11.5px] text-[var(--mc-muted)] sm:block">
                          {draft.trim() ? 'Draft saved · ' : ''}Enter to send · Shift+Enter for a new line
                          {thread?.subject && thread.channel !== 'live_chat' ? ` · Re: ${thread.subject}` : ''}
                        </span>
                      </div>
                    )}

                    <div
                      className={`flex min-h-[56px] items-end gap-1 rounded-[28px] border border-[var(--mc-border)] bg-[var(--mc-panel)] py-2 pl-2 pr-2 ${
                        composerEnabled ? 'focus-within:border-[var(--mc-muted)]' : 'opacity-75'
                      }`}
                    >
                      <CircleAction
                        label="Attach a file"
                        title={NOT_BUILT.attachments}
                        disabled={!composerEnabled}
                        onClick={() => notBuilt('Attachments are not available yet', NOT_BUILT.attachments)}
                      >
                        <Paperclip className="h-4 w-4" aria-hidden />
                      </CircleAction>
                      <McTextarea
                        ref={composerRef}
                        value={composerEnabled || sel.kind === 'external' ? draft : ''}
                        disabled={!composerEnabled}
                        onChange={(e) => updateDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            doSend();
                          }
                        }}
                        rows={Math.min(6, Math.max(1, draft.split('\n').length))}
                        placeholder={composerPlaceholder}
                        aria-label={privateNote ? 'Private note' : composerPlaceholder}
                        className="max-h-[140px] flex-1 px-1.5 py-[7px]"
                      />
                      <span className="relative">
                        <CircleAction
                          label="Insert emoji"
                          disabled={!composerEnabled}
                          onClick={() => setOpenMenu(openMenu === 'emoji' ? null : 'emoji')}
                        >
                          <Smile className="h-4 w-4" aria-hidden />
                        </CircleAction>
                        {openMenu === 'emoji' && (
                          <span className="absolute bottom-[calc(100%+8px)] right-0 z-50 grid w-[196px] grid-cols-6 gap-0.5 rounded-[14px] border border-[var(--mc-border)] bg-[var(--mc-raised)] p-2 shadow-[var(--mc-shadow)]">
                            {EMOJI.map((e) => (
                              <McBtn
                                key={e}
                                aria-label={`Insert ${e}`}
                                onClick={() => { insertAtCursor(e); setOpenMenu(null); }}
                                className="h-7 w-7 rounded-[8px] text-[15px] hover:bg-[var(--mc-hover)]"
                              >
                                {e}
                              </McBtn>
                            ))}
                          </span>
                        )}
                      </span>
                      <span className="relative">
                        <CircleAction
                          label="Mention a teammate"
                          title={NOT_BUILT.mention}
                          disabled={!composerEnabled}
                          onClick={() => setOpenMenu(openMenu === 'mention' ? null : 'mention')}
                        >
                          <AtSign className="h-4 w-4" aria-hidden />
                        </CircleAction>
                        <McMenu
                            placement="up"
                            open={openMenu === 'mention'}
                            onClose={() => setOpenMenu(null)}
                            align="right"
                            header="Mention (plain text — no notification yet)"
                            items={members.map((m) => ({
                              id: `mention-${m.userId}`,
                              label: `@${m.displayName}`,
                              hint: m.role,
                              onSelect: () => insertAtCursor(`@${m.displayName}`),
                            }))}
                          />
                      </span>
                      <McBtn
                        aria-label={privateNote ? 'Save note' : 'Send'}
                        title={privateNote ? 'Save note' : 'Send'}
                        disabled={!composerEnabled || !draft.trim() || sendMutation.isPending}
                        onClick={doSend}
                        className="h-9 w-9 shrink-0 rounded-full bg-[var(--mc-primary)] text-[var(--mc-on-primary)] hover:opacity-90"
                      >
                        <Send className="h-4 w-4" aria-hidden />
                      </McBtn>
                    </div>
                    {sel.kind !== 'external' && (
                      <p className="mt-2 text-center text-[11.5px] text-[var(--mc-muted)]">
                        Composer is designed and ready — it turns on when{' '}
                        {sel.kind === 'dm' ? 'direct messages' : sel.kind === 'team' ? 'team chat' : 'channel chat'}{' '}
                        ships. Nothing typed here is sent or saved.
                      </p>
                    )}
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </main>

      {/* Customer context — inline on wide, sheet below */}
      {selected && thread && showContext && sel?.kind === 'external' && (
        <aside
          aria-label="Customer"
          className="hidden w-[340px] shrink-0 border-l border-[var(--mc-border)] bg-[var(--mc-panel)] xl:block"
        >
          <InboxContextPanel
            key={`${selected.source}:${selected.id}`}
            thread={thread}
            actionRequest={actionRequest}
            onLinkContact={async (contactId) => { await patchMutation.mutateAsync({ contactId }); }}
            onClose={toggleContext}
          />
        </aside>
      )}

      {selected && thread && (
        <SidePanel open={contextSheet} title="Customer" onClose={() => setContextSheet(false)} width={400}>
          <InboxContextPanel
            key={`sheet-${selected.source}:${selected.id}`}
            thread={thread}
            actionRequest={actionRequest}
            onLinkContact={async (contactId) => { await patchMutation.mutateAsync({ contactId }); }}
          />
        </SidePanel>
      )}

      {showNew && (
        <NewEmailConversationModal
          onClose={() => setShowNew(false)}
          onCreated={(id) => {
            pick({ kind: 'external', source: 'legacy', id });
          }}
        />
      )}

      {dialog && dialog.kind === 'not-built' && (
        <McDialog title={dialog.title} onClose={() => setDialog(null)}>
          <p className="text-[13.5px] leading-5 text-[var(--mc-secondary)]">{dialog.body}</p>
          <DialogActions
            onCancel={() => setDialog(null)}
            submitLabel="Got it"
            onSubmit={() => setDialog(null)}
          />
        </McDialog>
      )}

      {dialog && (dialog.kind === 'create-team' || dialog.kind === 'create-channel' || dialog.kind === 'rename' || dialog.kind === 'topic') && (
        <McDialog title={dialog.title} onClose={() => setDialog(null)}>
          {dialog.kind === 'create-channel' && (
            <p className="mb-3 text-[13px] leading-5 text-[var(--mc-secondary)]">
              This creates a real customer live-chat channel for your website. Internal channel
              chat is not built yet.
            </p>
          )}
          {dialog.kind === 'create-team' && (
            <p className="mb-3 text-[13px] leading-5 text-[var(--mc-secondary)]">
              Teams route customer conversations to the right people. Internal team chat is not
              built yet.
            </p>
          )}
          <DialogField
            label={
              dialog.kind === 'topic'
                ? activeChannel ? 'Welcome message' : 'Topic'
                : 'Name'
            }
            value={dialogValue}
            onChange={setDialogValue}
            autoFocus
            placeholder={
              dialog.kind === 'create-team' ? 'e.g. Operations'
              : dialog.kind === 'create-channel' ? 'e.g. Website chat'
              : dialog.kind === 'topic' ? 'What is this for?'
              : 'Name'
            }
          />
          <DialogActions
            onCancel={() => setDialog(null)}
            submitLabel={dialog.kind.startsWith('create') ? 'Create' : 'Save'}
            disabled={!dialogValue.trim() && dialog.kind !== 'topic'}
            onSubmit={() => void submitDialog()}
          />
        </McDialog>
      )}

      {dialog && dialog.kind === 'pick-dm' && (
        <McDialog title="Direct message" onClose={() => setDialog(null)}>
          <p className="mb-3 text-[13px] leading-5 text-[var(--mc-secondary)]">
            {NOT_BUILT.directMessage}
          </p>
          <div className="overflow-hidden rounded-[12px] border border-[var(--mc-border)]">
            {members.map((m) => (
              <McBtn
                key={m.userId}
                onClick={() => { setDialog(null); pick({ kind: 'dm', userId: m.userId }); }}
                className="w-full !justify-start gap-3 border-b border-[var(--mc-border)] px-3.5 py-2.5 text-left last:border-b-0 hover:bg-[var(--mc-raised)]"
              >
                <McAvatar label={m.displayName} size={28} />
                <span className="min-w-0 flex-1 truncate text-[13.5px] text-[var(--mc-text)]">{m.displayName}</span>
                <span className="rounded-full border border-[var(--mc-border)] px-2 py-px text-[11px] capitalize text-[var(--mc-secondary)]">
                  {m.role}
                </span>
              </McBtn>
            ))}
            {members.length === 0 && (
              <p className="px-3.5 py-3 text-[13px] text-[var(--mc-muted)]">No workspace members yet.</p>
            )}
          </div>
        </McDialog>
      )}

      {dialog && dialog.kind === 'invite' && (
        <McDialog title={dialog.title} onClose={() => setDialog(null)}>
          <p className="mb-3 text-[13px] leading-5 text-[var(--mc-secondary)]">
            {sel?.kind === 'external'
              ? 'Assign who owns the reply. Everyone in the workspace can still see this conversation.'
              : 'Add a workspace teammate. To invite someone new to Stone AIO, use Settings → Team.'}
          </p>
          <div className="overflow-hidden rounded-[12px] border border-[var(--mc-border)]">
            {sel?.kind === 'external' && (
              <McBtn
                onClick={() => { patchMutation.mutate({ assignedUserId: null }); setDialog(null); }}
                className="w-full !justify-start gap-3 border-b border-[var(--mc-border)] px-3.5 py-2.5 text-left hover:bg-[var(--mc-raised)]"
              >
                <McAvatar label="Unassigned" size={28} />
                <span className="flex-1 text-[13.5px] text-[var(--mc-text)]">Unassigned</span>
                {!thread?.assignedUserId && <span className="text-[12px] text-[var(--mc-muted)]">Current</span>}
              </McBtn>
            )}
            {inviteCandidates.map((m) => (
              <McBtn
                key={m.userId}
                onClick={() => void inviteMember(m.userId)}
                className="w-full !justify-start gap-3 border-b border-[var(--mc-border)] px-3.5 py-2.5 text-left last:border-b-0 hover:bg-[var(--mc-raised)]"
              >
                <McAvatar label={m.displayName} size={28} />
                <span className="min-w-0 flex-1 truncate text-[13.5px] text-[var(--mc-text)]">{m.displayName}</span>
                {sel?.kind === 'external' && thread?.assignedUserId === m.userId && (
                  <span className="text-[12px] text-[var(--mc-muted)]">Current</span>
                )}
                <span className="rounded-full border border-[var(--mc-border)] px-2 py-px text-[11px] capitalize text-[var(--mc-secondary)]">
                  {m.role}
                </span>
              </McBtn>
            ))}
            {inviteCandidates.length === 0 && (
              <p className="px-3.5 py-3 text-[13px] text-[var(--mc-muted)]">
                Every workspace member is already here.
              </p>
            )}
          </div>
        </McDialog>
      )}
    </div>
  );
}

function MessageStream({
  messages,
  customerLabel,
  channelLabel,
  onRetry,
  onNotBuilt,
  onContextMenu,
}: {
  messages: UnifiedMessage[];
  customerLabel: string;
  channelLabel: string;
  onRetry: (body: string) => void;
  onNotBuilt: (title: string, body: string) => void;
  onContextMenu: (x: number, y: number, items: McMenuItem[]) => void;
}) {
  // Inline thread expansion + reaction picker are designed surfaces;
  // their backends do not exist yet, so both say so in place.
  const [openThreadId, setOpenThreadId] = useState<string | null>(null);
  const [pickerFor, setPickerFor] = useState<string | null>(null);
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
              <div className="my-5 flex items-center gap-3" aria-hidden>
                <span className="h-px flex-1 bg-[var(--mc-border)]" />
                <span className="rounded-full border border-[var(--mc-border)] bg-[var(--mc-panel)] px-2.5 py-px text-[11px] font-medium text-[var(--mc-muted)]">
                  {day}
                </span>
                <span className="h-px flex-1 bg-[var(--mc-border)]" />
              </div>
            )}
            <div
              onContextMenu={(e) => {
                e.preventDefault();
                onContextMenu(e.clientX, e.clientY, [
                  {
                    id: 'react', label: 'Add reaction', hint: 'Not built yet',
                    icon: <Smile className="h-4 w-4" aria-hidden />,
                    onSelect: () => setPickerFor(m.id),
                  },
                  {
                    id: 'thread', label: openThreadId === m.id ? 'Close thread' : 'Reply in thread',
                    hint: 'Inline thread — replies not built yet',
                    icon: <MessageSquare className="h-4 w-4" aria-hidden />,
                    onSelect: () => setOpenThreadId(openThreadId === m.id ? null : m.id),
                  },
                  {
                    id: 'pin', label: 'Pin message', hint: 'Not built yet',
                    icon: <Pin className="h-4 w-4" aria-hidden />,
                    onSelect: () => onNotBuilt('Pinning is not built yet', NOT_BUILT.pins),
                  },
                  {
                    id: 'copy', label: 'Copy text',
                    icon: <FileText className="h-4 w-4" aria-hidden />,
                    onSelect: () => { void navigator.clipboard?.writeText(m.body).catch(() => {}); },
                  },
                ]);
              }}
              className={`group relative flex gap-2.5 rounded-[12px] px-2 py-1 transition-colors duration-100 ease-out hover:bg-[var(--mc-panel)] ${grouped ? 'mt-0.5' : 'mt-3'}`}
            >
              <span className="w-7 shrink-0 pt-0.5">
                {!grouped && <McAvatar label={outbound ? 'You' : customerLabel} size={28} />}
              </span>
              <div className={`min-w-0 flex-1 ${m.private ? 'rounded-[12px] border border-[var(--mc-border)] bg-[var(--mc-raised)] px-3 py-2' : ''}`}>
                {!grouped && (
                  <p className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-[13.5px] font-semibold text-[var(--mc-text)]">{senderName}</span>
                    <span className="text-[11.5px] text-[var(--mc-muted)]">{clockLabel(m.createdAt)}</span>
                    {m.status === 'sending' && <span className="text-[11.5px] text-[var(--mc-muted)]">Sending…</span>}
                  </p>
                )}
                <MessageBody body={m.body} />
                {m.status === 'failed' && (
                  <p className="mt-1 flex items-center gap-2 text-[13px] text-[var(--mc-secondary)]">
                    Failed to send.
                    <McBtn
                      onClick={() => onRetry(m.body)}
                      className="rounded-full bg-[var(--mc-primary)] px-3 py-1 text-[12px] font-semibold text-[var(--mc-on-primary)]"
                    >
                      Retry
                    </McBtn>
                  </p>
                )}
              </div>
              {/* Hover actions: designed, honest — no backend yet. */}
              <span className="absolute -top-3 right-2 hidden items-center gap-0.5 rounded-full border border-[var(--mc-border)] bg-[var(--mc-raised)] p-0.5 shadow-[var(--mc-shadow-sm)] group-hover:flex">
                <McBtn
                  aria-label="React to message"
                  title="React — not built yet"
                  onClick={() => setPickerFor(pickerFor === m.id ? null : m.id)}
                  className="h-6 w-6 rounded-full text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]"
                >
                  <Smile className="h-3.5 w-3.5" aria-hidden />
                </McBtn>
                <McBtn
                  aria-label="Reply in thread"
                  title="Reply in thread — inline, replies not built yet"
                  onClick={() => setOpenThreadId(openThreadId === m.id ? null : m.id)}
                  className="h-6 w-6 rounded-full text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]"
                >
                  <MessageSquare className="h-3.5 w-3.5" aria-hidden />
                </McBtn>
                <McBtn
                  aria-label="Pin message"
                  title="Pin — not built yet"
                  onClick={() => onNotBuilt('Pinning is not built yet', NOT_BUILT.pins)}
                  className="h-6 w-6 rounded-full text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]"
                >
                  <Pin className="h-3.5 w-3.5" aria-hidden />
                </McBtn>
              </span>
              {pickerFor === m.id && (
                <span className="absolute right-2 top-6 z-50">
                  <ReactionPicker
                    onClose={() => setPickerFor(null)}
                    onPick={() => {
                      setPickerFor(null);
                      onNotBuilt('Reactions are not built yet', NOT_BUILT.reactions);
                    }}
                  />
                </span>
              )}
            </div>
            {openThreadId === m.id && (
              <div className="mc-thread ml-11 mr-2 mt-1 rounded-[14px] border border-[var(--mc-border)] bg-[var(--mc-panel)] px-4 py-3">
                <p className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.08em] text-[var(--mc-muted)]">
                  <MessageSquare className="h-3.5 w-3.5" aria-hidden /> Thread
                  <span className="flex-1" />
                  <McBtn
                    aria-label="Close thread"
                    onClick={() => setOpenThreadId(null)}
                    className="h-6 w-6 rounded-full text-[var(--mc-muted)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden />
                  </McBtn>
                </p>
                <p className="mt-2 line-clamp-2 text-[13px] leading-5 text-[var(--mc-secondary)]">{m.body}</p>
                <p className="mt-2 text-[12.5px] leading-5 text-[var(--mc-muted)]">
                  No replies. {NOT_BUILT.threadReplies}
                </p>
                <div className="mt-3 flex min-h-[44px] items-center gap-1 rounded-full border border-[var(--mc-border)] bg-[var(--mc-raised)] py-1 pl-4 pr-1 opacity-75">
                  <span className="flex-1 text-[13px] text-[var(--mc-muted)]">
                    Reply in thread — not built yet
                  </span>
                  <McBtn
                    aria-label="Send thread reply"
                    disabled
                    title={NOT_BUILT.threadReplies}
                    className="h-8 w-8 shrink-0 rounded-full bg-[var(--mc-primary)] text-[var(--mc-on-primary)]"
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden />
                  </McBtn>
                </div>
              </div>
            )}
          </div>
        );
      })}
      {messages.length === 0 && (
        <p className="text-[13px] text-[var(--mc-muted)]">No messages in this thread yet.</p>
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
      <p className="whitespace-pre-wrap break-words text-[14px] leading-[21px] text-[var(--mc-secondary)]">{main}</p>
      {quoted && (
        <>
          <McBtn
            aria-expanded={showQuoted}
            onClick={() => setShowQuoted((v) => !v)}
            className="mt-1 rounded-full border border-[var(--mc-border)] px-2.5 py-0.5 text-[11.5px] font-medium text-[var(--mc-muted)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]"
          >
            {showQuoted ? 'Hide quoted text' : 'Show quoted text'}
          </McBtn>
          {showQuoted && (
            <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-5 text-[var(--mc-muted)]">{quoted}</p>
          )}
        </>
      )}
    </>
  );
}
