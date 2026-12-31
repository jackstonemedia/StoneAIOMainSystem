/**
 * Conversations — Macro-standard shell, Stone identity (2026-12-30).
 *
 * One 256px Chat tree: Favorites / Direct messages / Team /
 * <workspace> channels / External. Single-row channel header
 * (# name, three-dot menu, Messages/Attachments/Calls/Participants
 * tabs, Ask Stone / Invite / Call), bottom-anchored stream, pill
 * composer, 3-step create-channel wizard, Ask Stone right panel —
 * matched 1:1 to Jack's reference screenshots. External is the unified customer inbox (legacy email +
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
  Archive, ArchiveRestore, ArrowLeft, ArrowUp, AtSign, Bell, Bot, CheckSquare, ChevronDown,
  Clock, Copy, FileText, Globe, Image as ImageIcon, Link2, Lock, LogOut, Mail,
  MessageSquare, Mic, MoreHorizontal, PanelLeft, PanelRight, Paperclip,
  Pencil, Phone, Pin, Plus, Search, Send, Settings, ShieldAlert, Smile, Sparkles, Star,
  Tag, Upload, UserPlus, Users, X,
} from 'lucide-react';
import { Hash as HashIcon, PlayCircle } from '@phosphor-icons/react';
import { useUser } from '@clerk/react';
import { SUPPORT_URL } from '../../../lib/community';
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
import { clockLabel, dayLabel, timeAgo } from './inboxShared';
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
  const [searchOpen, setSearchOpen] = useState(false);
  const [treeOpen, setTreeOpen] = useState(true);
  const [askOpen, setAskOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [addParticipant, setAddParticipant] = useState('');
  // Create-channel wizard (reference 3 steps; real live-chat channel).
  const [wizard, setWizard] = useState<null | { step: 1 | 2 | 3; name: string; channelId?: string; autoAdd: boolean; query: string }>(null);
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
  const { data: workspaces } = useQuery({
    queryKey: ['workspaces'],
    queryFn: async () => {
      const r = await apiFetch('/api/workspaces');
      return r.ok ? r.json() : [];
    },
    staleTime: 60_000,
  });
  const workspaceName: string =
    (Array.isArray(workspaces) ? workspaces.find((w: any) => w.isCurrent)?.name ?? workspaces[0]?.name : null) ??
    'Stone AIO';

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
    return (
      <TreeRow
        key={key}
        icon={<McAvatar label={t.contactLabel} avatarUrl={t.contactAvatarUrl} size={20} />}
        label={t.contactLabel}
        sub={t.subject || t.preview || t.channelLabel}
        trailing={timeAgo(t.lastActivityAt)}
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
        icon={<McAvatar label={m.displayName} size={20} />}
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
        icon={<HashIcon size={16} className="text-[#8ec9e8]" aria-hidden />}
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
      run: () => setWizard({ step: 1, name: '', autoAdd: false, query: '' }),
    },
    external: { label: 'New email', run: () => setShowNew(true) },
  };

  const sectionBody = (id: SectionId) => {
    switch (id) {
      case 'favorites':
        // Reference: an empty section is just its header — no helper text.
        return favoriteRows.length ? <>{favoriteRows}</> : null;
      case 'direct':
        return members.length ? (
          <>{filterBySearch(members, searchInput, (m) => m.displayName).map(dmRow)}</>
        ) : null;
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
          // Reference: the teammate card sits under the Team subgroup.
          <div className="mx-2 my-1 rounded-[10px] border border-[var(--mc-sidebar-border)] px-4 py-3.5">
            <p className="text-[13px] leading-[19px] text-[var(--mc-secondary)]">
              Message a teammate to start a conversation.
            </p>
          </div>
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
        ) : null;
      case 'external':
        return (
          <>
            <p className="px-3 pb-1 pt-0.5 text-[12px] leading-4 text-[var(--mc-muted)]">
              Customer email &amp; live chat
            </p>
            {listQ.isLoading && threads.length === 0 && <TreeEmpty>Loading conversations…</TreeEmpty>}
            {listQ.isError && threads.length === 0 && (
              <TreeEmpty>
                Conversations could not load.{' '}
                <McBtn onClick={() => listQ.refetch()} className="font-semibold text-[var(--mc-secondary)] underline">
                  Retry
                </McBtn>
              </TreeEmpty>
            )}
            {!listQ.isLoading && !listQ.isError && threads.length === 0 && search.trim() && (
              <TreeEmpty>{`No matches for “${search.trim()}”.`}</TreeEmpty>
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
      id: 'new-email', label: 'Message', hint: 'New email',
      icon: <Mail className="h-4 w-4" aria-hidden />, onSelect: () => setShowNew(true),
    },
    {
      id: 'new-dm', label: 'Direct message', hint: 'Not built yet',
      icon: <MessageSquare className="h-4 w-4" aria-hidden />,
      onSelect: () => setDialog({ kind: 'pick-dm', title: 'Direct message' }),
    },
    {
      id: 'new-channel', label: 'Channel', hint: 'Live-chat channel',
      icon: <HashIcon size={16} className="text-[#8ec9e8]" aria-hidden />,
      onSelect: () => setWizard({ step: 1, name: '', autoAdd: false, query: '' }),
    },
    {
      id: 'new-team', label: 'Team', hint: 'Routing',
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
        icon: <McAvatar label={thread.contactLabel} avatarUrl={thread.contactAvatarUrl} size={24} />,
        title: thread.contactLabel,
        sub: [thread.subject, thread.channelLabel, thread.status !== 'open' ? thread.status : null,
          thread.assignedUserId ? memberName(thread.assignedUserId) : 'Unassigned']
          .filter(Boolean).join(' · '),
      };
    if (activeTeam)
      return {
        icon: <Users className="h-4 w-4 shrink-0 text-[var(--mc-secondary)]" aria-hidden />,
        title: activeTeam.name,
        sub: activeTeam.description || `${activeTeam.members?.length ?? 0} members · routes customer conversations`,
      };
    if (activeChannel)
      return {
        icon: <HashIcon size={16} className="shrink-0 text-[#8ec9e8]" aria-hidden />,
        title: activeChannel.name,
        sub: activeChannel.welcomeMessage || `Customer live-chat channel${activeChannel.isEnabled ? '' : ' · off'}`,
      };
    if (activeDm)
      return {
        icon: <McAvatar label={activeDm.displayName} size={24} />,
        title: activeDm.displayName,
        sub: `${activeDm.role} · direct messages not built yet`,
      };
    return null;
  })();

  const snoozeUntil = (hours: number) => new Date(Date.now() + hours * 3600_000).toISOString();
  const canRename = !!(activeTeam || activeChannel);
  const headerMenuItems: McMenuItem[] = [
    {
      id: 'mark-unread', label: 'Mark Unread', icon: <Mail className="h-4 w-4" aria-hidden />,
      hint: sel?.kind === 'external' ? undefined : 'Customer only',
      disabled: sel?.kind !== 'external',
      onSelect: () => markUnread.mutate(),
    },
    {
      id: 'rename', label: 'Rename', icon: <Pencil className="h-4 w-4" aria-hidden />, shortcut: 'R',
      hint: canRename ? undefined : 'Not available',
      disabled: !canRename,
      onSelect: () => {
        setDialogValue(activeTeam?.name ?? activeChannel?.name ?? '');
        setDialog({ kind: 'rename', title: activeTeam ? 'Rename team' : 'Rename channel' });
      },
    },
    {
      id: 'picture', label: activeChannel ? 'Set channel picture' : 'Set picture',
      icon: <ImageIcon className="h-4 w-4" aria-hidden />, hint: 'Not built yet',
      onSelect: () => notBuilt('Channel pictures are not built yet', 'There is no picture upload for teams or channels in Stone AIO today.'),
    },
    {
      id: 'favorite', label: sel && isFav(selKey(sel)) ? 'Unfavorite' : 'Favorite',
      icon: <Star className="h-4 w-4" aria-hidden />, shortcut: 'Alt + F',
      onSelect: () => { if (sel) star(selKey(sel)); },
    },
    {
      id: 'mute', label: 'Mute notifications', icon: <Bell className="h-4 w-4" aria-hidden />,
      hint: 'Not built yet',
      onSelect: () => notBuilt('Notifications are not built yet', NOT_BUILT.notifications),
    },
    {
      id: 'tag', label: 'Add tag', icon: <Tag className="h-4 w-4" aria-hidden />, hint: 'Not built yet',
      onSelect: () => notBuilt('Tags are not built yet', 'Per-conversation tags do not exist on this surface yet. Contact tags live on the customer record.'),
    },
    {
      id: 'copy-link', label: 'Copy Link', icon: <Link2 className="h-4 w-4" aria-hidden />,
      shortcut: 'Shift + Ctrl + C',
      onSelect: () => {
        void navigator.clipboard?.writeText(window.location.href).catch(() => {});
        toast('success', 'Link copied');
      },
    },
    {
      id: 'copy-id', label: 'Copy ID', icon: <Copy className="h-4 w-4" aria-hidden />,
      onSelect: () => {
        const id = sel?.kind === 'dm' ? sel.userId : sel?.id ?? '';
        void navigator.clipboard?.writeText(id).catch(() => {});
        toast('success', 'ID copied');
      },
    },
    {
      id: 'find', label: 'Find in channel', icon: <Search className="h-4 w-4" aria-hidden />,
      shortcut: 'Ctrl + F',
      hint: sel?.kind === 'external' ? undefined : 'Loaded messages',
      onSelect: () => { setTab('messages'); setFindOpen(true); },
    },
    {
      id: 'ask', label: 'Ask Stone', icon: <Sparkles className="h-4 w-4" aria-hidden />,
      onSelect: () => { setTab('messages'); setAskOpen(true); },
    },
    ...(sel?.kind === 'external' && thread
      ? ([
          {
            id: 'assign', label: 'Assign…', separatorBefore: true,
            icon: <UserPlus className="h-4 w-4" aria-hidden />,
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
      id: 'topic', label: activeChannel ? 'Welcome message' : 'Topic', separatorBefore: true,
      icon: <FileText className="h-4 w-4" aria-hidden />,
      hint: canRename ? undefined : 'Not available',
      disabled: !canRename,
      onSelect: () => {
        setDialogValue(activeTeam?.description ?? activeChannel?.welcomeMessage ?? '');
        setDialog({ kind: 'topic', title: activeChannel ? 'Welcome message' : 'Team topic' });
      },
    },
    {
      id: 'members', label: 'Participants', icon: <Users className="h-4 w-4" aria-hidden />,
      onSelect: () => { setAskOpen(false); setTab('participants'); },
    },
    {
      id: 'leave', label: 'Leave', danger: true, icon: <LogOut className="h-4 w-4" aria-hidden />,
      hint: activeTeam || activeChannel ? undefined : 'Not available',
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
    sel?.kind === 'dm'
      ? `Message ${activeDm?.displayName ?? 'teammate'}`
    : sel?.kind === 'team'
      ? `Type @ to share with ${activeTeam?.name ?? 'the team'}`
    : sel?.kind === 'channel'
      ? `Type @ to share with #${activeChannel?.name ?? 'channel'}`
    : dndBlocked ? 'Do Not Contact is on — replies are blocked'
    : privateNote ? 'Private note for your team…'
    : thread ? `Message ${thread.contactLabel}…`
    : 'Select a conversation';

  const insertAtCursor = (text: string) => {
    updateDraft(draft ? `${draft}${draft.endsWith(' ') || draft.endsWith('\n') ? '' : ' '}${text}` : text);
    composerRef.current?.focus();
  };
  const dictate = () => {
    const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!Ctor) {
      notBuilt('Dictation is not available in this browser', 'Voice dictation needs a browser with speech recognition. Typing works everywhere.');
      return;
    }
    const rec = new Ctor();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.onresult = (e: any) => {
      const text = e.results?.[0]?.[0]?.transcript ?? '';
      if (text) insertAtCursor(text);
    };
    rec.onerror = () => toast('error', 'Dictation failed', 'Check microphone permission and try again.');
    rec.start();
  };
  const doSend = () => {
    if (!draft.trim() || sendMutation.isPending || !composerEnabled) return;
    sendMutation.mutate({ body: draft, private: privateNote });
  };

  const routed = routedQ.data?.conversations ?? [];

  async function wizardCreate() {
    if (!wizard || !wizard.name.trim()) return;
    try {
      const ch = await conversationsTreeApi.createChannel(wizard.name.trim());
      invalidateTree();
      pick({ kind: 'channel', id: ch.id });
      setWizard({ ...wizard, step: 3, channelId: ch.id });
      toast('success', `Channel “${ch.name}” created`, 'It is a customer live-chat channel.');
    } catch (e: any) {
      toast('error', 'Create failed', e?.response?.data?.error || e?.message);
    }
  }
  async function wizardAddMember(userId: string) {
    if (!wizard?.channelId) return;
    try {
      await conversationsTreeApi.addChannelAgent(wizard.channelId, userId);
      invalidateTree();
      toast('success', `${memberName(userId)} added to ${wizard.name}`);
    } catch (e: any) {
      toast('error', 'Add failed', e?.response?.data?.error || e?.message);
    }
  }
  async function wizardAutoAdd(on: boolean) {
    if (!wizard) return;
    setWizard({ ...wizard, autoAdd: on });
    if (on && wizard.channelId) {
      for (const m of members) {
        try { await conversationsTreeApi.addChannelAgent(wizard.channelId, m.userId); } catch { /* already agent */ }
      }
      invalidateTree();
      toast('success', 'Current teammates added', 'Future teammates are not added automatically yet.');
    }
  }

  return (
    <div
      style={MC_VARS}
      className="flex h-full min-h-0 w-full overflow-hidden bg-[var(--mc-bg)] text-[var(--mc-text)]"
    >
      <McMotionStyle />
      {ctxMenu && (
        <McContextMenu x={ctxMenu.x} y={ctxMenu.y} items={ctxMenu.items} onClose={() => setCtxMenu(null)} />
      )}
      {/* ── Chat tree sidebar (reference: Chat / search / panel,
          dark New pill, Favorites / Direct messages / Team /
          <workspace> channels / External) ─────────────────────── */}
      <aside
        aria-label="Conversations"
        className={`${mobileMain ? 'hidden md:flex' : 'flex'} ${treeOpen ? '' : 'md:hidden'} w-full shrink-0 flex-col border-r border-[var(--mc-sidebar-border)] bg-[var(--mc-sidebar)] md:w-[256px]`}
      >
        <div className="shrink-0 px-2 pb-0 pt-4">
          <div className="flex h-7 items-center gap-1 px-2">
            <span className="relative">
              <McBtn
                aria-haspopup="menu"
                aria-expanded={openMenu === 'chat'}
                onClick={() => setOpenMenu(openMenu === 'chat' ? null : 'chat')}
                className="gap-1 rounded-[7px] px-1 py-0.5 text-[14px] font-semibold tracking-tight text-[var(--mc-text)] hover:bg-[var(--mc-hover)]"
              >
                Chat
                <ChevronDown className="h-3.5 w-3.5 text-[var(--mc-muted)]" aria-hidden />
                {unreadTotal > 0 && (
                  <span className="rounded-full bg-[var(--mc-primary)] px-1.5 py-px text-[10.5px] font-semibold tabular-nums text-[var(--mc-on-primary)]">
                    {unreadTotal}
                  </span>
                )}
              </McBtn>
              <McMenu
                open={openMenu === 'chat'}
                onClose={() => setOpenMenu(null)}
                header="Chat"
                width={248}
                items={[
                  { id: 'c-external', label: 'External inbox', hint: 'Customer email and live chat', icon: <Mail className="h-4 w-4" aria-hidden />, onSelect: () => navigate('/conversations') },
                  { id: 'c-channels', label: 'Channel settings', icon: <Settings className="h-4 w-4" aria-hidden />, onSelect: () => navigate('/conversations/settings/channels') },
                  { id: 'c-live', label: 'Live chat settings', onSelect: () => navigate('/conversations/settings/live-chat') },
                  { id: 'c-templates', label: 'Templates', onSelect: () => navigate('/conversations/settings/templates') },
                  { id: 'c-tags', label: 'Tags', onSelect: () => navigate('/conversations/settings/tags') },
                ]}
              />
            </span>
            <span className="flex-1" />
            <McBtn
              aria-label="Search conversations"
              aria-pressed={searchOpen}
              title="Search"
              onClick={() => setSearchOpen((v) => !v)}
              className="h-7 w-7 rounded-full text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]"
            >
              <Search className="h-4 w-4" aria-hidden />
            </McBtn>
            <McBtn
              aria-label="Hide chat sidebar"
              title="Hide sidebar"
              onClick={() => setTreeOpen(false)}
              className="h-7 w-7 rounded-full max-md:!hidden text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)] md:inline-flex"
            >
              <PanelLeft className="h-4 w-4" aria-hidden />
            </McBtn>
          </div>

          {/* New pill */}
          <div className="relative mt-[18px]">
            <McBtn
              aria-haspopup="menu"
              aria-expanded={openMenu === 'new'}
              onClick={() => setOpenMenu(openMenu === 'new' ? null : 'new')}
              className="h-8 w-full !justify-start rounded-full bg-[var(--mc-hover)] pl-3.5 pr-3 text-[13.5px] font-medium text-[var(--mc-text)] hover:bg-[var(--mc-border)]"
            >
              <Plus className="h-4 w-4" aria-hidden /> New
              <span className="flex-1" />
              <ChevronDown className="h-4 w-4 text-[var(--mc-muted)]" aria-hidden />
            </McBtn>
            <McMenu
              open={openMenu === 'new'}
              onClose={() => setOpenMenu(null)}
              items={newMenuItems}
              width={264}
            />
          </div>

          {searchOpen && (
            <div className="mt-2.5 flex h-8 items-center gap-2 rounded-full border border-[var(--mc-border)] bg-[var(--mc-raised)] px-3 focus-within:border-[var(--mc-muted)]">
              <Search className="h-3.5 w-3.5 shrink-0 text-[var(--mc-muted)]" aria-hidden />
              <McInput
                autoFocus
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
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto pb-4">
          <DisconnectedBanner />
          {tree.order.map((id) => (
            <TreeSection
              key={id}
              indent={id === 'team'}
              muted={id === 'external'}
              label={id === 'channels' ? `${workspaceName} channels` : SECTION_LABELS[id]}
              collapsed={!!tree.collapsed[id]}
              onToggle={() =>
                setTree((t) => ({ ...t, collapsed: { ...t.collapsed, [id]: !t.collapsed[id] } }))
              }
              options={[
                { id: 'add', label: sectionAdd[id].label, icon: <Plus className="h-4 w-4" aria-hidden />, onSelect: sectionAdd[id].run },
                ...(id === 'external'
                  ? [
                      ...(Object.keys(VIEW_LABELS) as View[]).map((v) => ({
                        id: `view-${v}`, label: VIEW_LABELS[v], checked: view === v,
                        onSelect: () => setCtxView(v as any),
                      })),
                      ...(['all', 'email', 'live_chat'] as const).map((c) => ({
                        id: `chan-${c}`,
                        label: c === 'all' ? 'All channels' : c === 'email' ? 'Email only' : 'Live chat only',
                        checked: channel === c, separatorBefore: c === 'all',
                        onSelect: () => setChannel(c),
                      })),
                    ]
                  : []),
                {
                  id: 'collapse',
                  label: tree.collapsed[id] ? 'Expand section' : 'Collapse section',
                  onSelect: () =>
                    setTree((t) => ({ ...t, collapsed: { ...t.collapsed, [id]: !t.collapsed[id] } })),
                },
                {
                  id: 'reorder', label: 'Reorder sections', hint: 'Drag a section label',
                  onSelect: () =>
                    notBuilt(
                      'Section order lives on this device',
                      'Drag any section label to reorder it. Section order and favorites are saved on this device only — there is no sync API yet.',
                    ),
                },
              ]}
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
        </div>
      </aside>

      {/* ── Main pane ──────────────────────────────────────────── */}
      <main
        aria-label="Conversation"
        className={`${mobileMain ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col bg-[var(--mc-bg)]`}
      >
        {!sel || !header ? (
          <>
            <header className="flex h-[46px] shrink-0 items-center gap-2 px-4 pt-[18px]">
              {!treeOpen && (
                <McBtn
                  aria-label="Show chat sidebar"
                  title="Show sidebar"
                  onClick={() => setTreeOpen(true)}
                  className="h-7 w-7 rounded-full max-md:!hidden text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)] md:inline-flex"
                >
                  <PanelLeft className="h-4 w-4" aria-hidden />
                </McBtn>
              )}
              <p className="text-[14px] font-semibold tracking-tight">Chat</p>
            </header>
            <div className="flex flex-1 items-center justify-center px-6 pb-10">
              <div className="mt-[19px] max-w-[400px] text-center">
                <p className="text-[15px] font-semibold leading-5">Select a conversation</p>
                <p className="mt-2 text-[14px] leading-5 text-[var(--mc-secondary)]">
                  Choose a channel or person from the sidebar to open the conversation here.
                </p>
                {/* Stone has no tutorial video yet; help equivalent is the
                    Discord community (same destination as Support). */}
                <a
                  href={SUPPORT_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-5 inline-flex h-8 items-center gap-2 rounded-full bg-[var(--mc-hover)] px-3.5 text-[13.5px] font-medium text-[var(--mc-text)] hover:bg-[var(--mc-border)]"
                >
                  <PlayCircle size={16} aria-hidden /> Stone help &amp; tutorials
                </a>
                <span className="relative mt-3 block">
                  <McBtn
                    aria-haspopup="menu"
                    aria-expanded={openMenu === 'empty-new'}
                    onClick={() => setOpenMenu(openMenu === 'empty-new' ? null : 'empty-new')}
                    className="rounded-full px-2 py-1 text-[13px] text-[var(--mc-muted)] hover:text-[var(--mc-text)]"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden /> New conversation
                  </McBtn>
                  <McMenu
                    open={openMenu === 'empty-new'}
                    onClose={() => setOpenMenu(null)}
                    placement="up"
                    items={newMenuItems}
                    width={264}
                  />
                </span>
              </div>
            </div>
          </>
        ) : (
          <>

            {/* Channel header (reference single row) */}
            <header className="shrink-0 px-3 pt-[18px] sm:px-4">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2 md:flex-nowrap">
                <span className="md:hidden">
                  <McBtn
                    aria-label="Back to conversations"
                    onClick={() => setMobileMain(false)}
                    className="h-7 w-7 rounded-full text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]"
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden />
                  </McBtn>
                </span>
                {!treeOpen && (
                  <McBtn
                    aria-label="Show chat sidebar"
                    title="Show sidebar"
                    onClick={() => setTreeOpen(true)}
                    className="h-7 w-7 rounded-full max-md:!hidden text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)] md:inline-flex"
                  >
                    <PanelLeft className="h-4 w-4" aria-hidden />
                  </McBtn>
                )}
                {header.icon}
                <p
                  className={`min-w-0 max-w-[38vw] truncate text-[14px] font-semibold leading-5 tracking-tight ${askOpen || tab !== 'messages' ? 'sm:max-w-[180px] xl:max-w-[260px]' : 'sm:max-w-[340px]'}`}
                  title={`${header.title} — ${header.sub}`}
                >
                  {header.title}
                </p>
                <span className="relative">
                  <McBtn
                    aria-label="Conversation menu"
                    aria-haspopup="menu"
                    aria-expanded={openMenu === 'header'}
                    onClick={() => setOpenMenu(openMenu === 'header' ? null : 'header')}
                    className={`h-7 w-7 rounded-full text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)] ${openMenu === 'header' ? 'bg-[var(--mc-border)] text-[var(--mc-text)]' : ''}`}
                  >
                    <MoreHorizontal className="h-4 w-4" aria-hidden />
                  </McBtn>
                  <McMenu
                    open={openMenu === 'header'}
                    onClose={() => setOpenMenu(null)}
                    items={headerMenuItems}
                    width={272}
                  />
                </span>
                <TabPill
                  ariaLabel="Conversation tabs"
                  value={tab}
                  onChange={(t) => { setTab(t); if (t !== 'messages') setAskOpen(false); }}
                  tabs={[
                    { id: 'messages', label: 'Messages' },
                    { id: 'attachments', label: 'Attachments' },
                    { id: 'calls', label: 'Calls' },
                    { id: 'participants', label: 'Participants' },
                  ]}
                />
                <span className="flex-1" />
                <McBtn
                  aria-pressed={askOpen}
                  onClick={() => { if (!askOpen) setTab('messages'); setAskOpen((v) => !v); }}
                  title="Ask Stone about this conversation"
                  className="h-7 shrink-0 whitespace-nowrap rounded-full bg-[var(--mc-raised)] px-3 text-[13px] font-medium text-[var(--mc-text)] shadow-[inset_0_0_0_1px_var(--mc-border)] hover:bg-[var(--mc-hover)]"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden />
                  <span className="hidden sm:inline">{copilotLoading ? 'Asking…' : 'Ask Stone'}</span>
                </McBtn>
                <McBtn
                  onClick={() =>
                    setDialog({
                      kind: 'invite',
                      title: sel.kind === 'external' ? 'Assign conversation' : 'Invite members',
                    })
                  }
                  disabled={sel.kind === 'dm'}
                  title={sel.kind === 'dm' ? 'Nothing to invite someone to yet' : undefined}
                  className="h-7 shrink-0 whitespace-nowrap rounded-full bg-[var(--mc-raised)] px-3 text-[13px] font-medium text-[var(--mc-text)] shadow-[inset_0_0_0_1px_var(--mc-border)] hover:bg-[var(--mc-hover)]"
                >
                  <UserPlus className="h-3.5 w-3.5" aria-hidden />
                  <span className={askOpen || tab !== 'messages' ? 'hidden' : 'hidden sm:inline'}>{sel.kind === 'external' ? 'Assign' : 'Invite'}</span>
                </McBtn>
                <McBtn
                  onClick={() => notBuilt('Calls are not built yet', NOT_BUILT.call)}
                  title={`Call — ${NOT_BUILT.call}`}
                  className="h-7 shrink-0 whitespace-nowrap rounded-full bg-[var(--mc-raised)] px-3 text-[13px] font-medium text-[var(--mc-text)] shadow-[inset_0_0_0_1px_var(--mc-border)] hover:bg-[var(--mc-hover)]"
                >
                  <Phone className="h-3.5 w-3.5" aria-hidden />
                  <span className={askOpen || tab !== 'messages' ? 'hidden' : 'hidden sm:inline'}>Call</span>
                </McBtn>
                {sel.kind === 'external' && (
                  <McBtn
                    aria-label="Customer panel"
                    title="Customer panel"
                    onClick={toggleContext}
                    className="h-7 w-7 rounded-full text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]"
                  >
                    <PanelRight className="h-4 w-4" aria-hidden />
                  </McBtn>
                )}
              </div>
              {findOpen && (
                <div className="mt-2.5 flex items-center gap-2 rounded-full border border-[var(--mc-border)] bg-[var(--mc-raised)] px-3.5 py-[7px] focus-within:border-[var(--mc-muted)]">
                  <Search className="h-4 w-4 shrink-0 text-[var(--mc-muted)]" aria-hidden />
                  <McInput
                    autoFocus
                    value={findQuery}
                    onChange={(e) => setFindQuery(e.target.value)}
                    placeholder="Find in channel"
                    aria-label="Find in channel"
                  />
                  <span className="shrink-0 text-[12px] tabular-nums text-[var(--mc-muted)]">
                    {findQuery.trim()
                      ? `${messages.filter((m) => m.body.toLowerCase().includes(findQuery.trim().toLowerCase())).length} matches`
                      : ''}
                  </span>
                  <McBtn
                    aria-label="Close find"
                    onClick={() => { setFindOpen(false); setFindQuery(''); }}
                    className="shrink-0 text-[var(--mc-muted)] hover:text-[var(--mc-text)]"
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </McBtn>
                </div>
              )}
            </header>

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
                  className="relative flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-4 pt-2 md:px-6"
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
                    if (nearBottomRef.current) setNewBelow(0);
                  }}
                >
                  <div className="mt-auto" aria-hidden />
                  {sel.kind === 'dm' && activeDm && (
                    <div className="mx-auto flex w-full max-w-[920px] items-start gap-3 px-2">
                      <McAvatar label={activeDm.displayName} size={32} />
                      <div className="min-w-0">
                        <p className="text-[14px] font-semibold leading-5">
                          No direct messages with {activeDm.displayName} yet
                        </p>
                        <p className="mt-0.5 max-w-[560px] text-[13px] leading-[19px] text-[var(--mc-secondary)]">
                          {NOT_BUILT.directMessage}
                        </p>
                      </div>
                    </div>
                  )}
                  {(sel.kind === 'team' || sel.kind === 'channel') && (
                    <div className="mx-auto w-full max-w-[920px]">
                      <div className="flex items-start gap-3 px-2">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--mc-raised)] text-[var(--mc-secondary)]">
                          {sel.kind === 'team'
                            ? <Users className="h-4 w-4" aria-hidden />
                            : <HashIcon size={16} aria-hidden />}
                        </span>
                        <div className="min-w-0">
                          <p className="text-[14px] font-semibold leading-5">
                            {sel.kind === 'team' ? 'Team chat is not built yet' : 'Channel chat is not built yet'}
                          </p>
                          <p className="mt-0.5 max-w-[560px] text-[13px] leading-[19px] text-[var(--mc-secondary)]">
                            {sel.kind === 'team' ? NOT_BUILT.teamChat : NOT_BUILT.channelChat}
                          </p>
                        </div>
                      </div>
                      <div className="my-5 flex items-center gap-4" aria-hidden>
                        <span className="h-px flex-1 bg-[var(--mc-border)]" />
                        <span className="text-[12px] font-medium text-[var(--mc-secondary)]">
                          {sel.kind === 'team' ? 'Routed customer conversations' : 'Through this channel'}
                          {routedQ.data ? ` · ${routedQ.data.total}` : ''}
                        </span>
                        <span className="h-px flex-[0.35] bg-[var(--mc-border)]" />
                      </div>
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
                        <p className="px-2 text-[13px] leading-[19px] text-[var(--mc-muted)]">
                          None yet. Customer conversations{' '}
                          {sel.kind === 'team' ? 'assigned to this team' : 'that arrive through this channel'}{' '}
                          will list here and open in External.
                        </p>
                      )}
                      <div className="empty:hidden">
                        {routed.map((r) => (
                          <McBtn
                            key={r.id}
                            onClick={() => pick({ kind: 'external', source: 'live', id: r.id })}
                            className="w-full !justify-start gap-3 rounded-[12px] px-2 py-2 text-left hover:bg-[var(--mc-raised)]"
                          >
                            <McAvatar label={r.inboxContact?.name || r.inboxContact?.email || 'Customer'} size={32} />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[14px] font-semibold leading-5 text-[var(--mc-text)]">
                                {r.inboxContact?.name || r.inboxContact?.email || 'Customer'}
                              </span>
                              <span className="block truncate text-[13.5px] leading-5 text-[var(--mc-secondary)]">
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
                        findQuery={findOpen ? findQuery : ''}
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
                <div className="shrink-0 px-3 pb-3 pt-1 md:px-6 md:pb-4">
                  <div className="mx-auto max-w-[920px]">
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

                    <div
                      className={`relative flex min-h-[44px] items-end gap-1 rounded-[22px] border border-[var(--mc-border)] bg-[var(--mc-raised)] py-1 pl-2.5 pr-1.5 ${
                        composerEnabled ? 'focus-within:border-[var(--mc-muted)]' : ''
                      }`}
                    >
                      <span className="relative shrink-0">
                        <McBtn
                          aria-label="Add to message"
                          aria-haspopup="menu"
                          aria-expanded={openMenu === 'composer-plus'}
                          disabled={!composerEnabled}
                          onClick={() => setOpenMenu(openMenu === 'composer-plus' ? null : 'composer-plus')}
                          className="h-8 w-8 rounded-full text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]"
                        >
                          <Plus className="h-4.5 w-4.5" aria-hidden />
                        </McBtn>
                        <McMenu
                          placement="up"
                          open={openMenu === 'composer-plus'}
                          onClose={() => setOpenMenu(null)}
                          width={272}
                          items={[
                            {
                              id: 'attach', label: 'Attach a file', hint: 'Not built yet',
                              icon: <Paperclip className="h-4 w-4" aria-hidden />,
                              onSelect: () => notBuilt('Attachments are not available yet', NOT_BUILT.attachments),
                            },
                            ...(sel.kind === 'external'
                              ? [
                                  {
                                    id: 'templates', label: 'Templates',
                                    icon: <FileText className="h-4 w-4" aria-hidden />,
                                    onSelect: () => setOpenMenu('templates'),
                                  },
                                  selected?.source === 'live'
                                    ? {
                                        id: 'private',
                                        label: privateNote ? 'Private note on' : 'Private note',
                                        hint: 'Only your team sees it',
                                        onSelect: () => setPrivateNote((v) => !v),
                                      }
                                    : {
                                        id: 'private', label: 'Private note', disabled: true,
                                        hint: 'Not available on email threads yet',
                                      },
                                ]
                              : []),
                            {
                              id: 'emoji', label: 'Emoji',
                              icon: <Smile className="h-4 w-4" aria-hidden />,
                              onSelect: () => setOpenMenu('emoji'),
                            },
                            {
                              id: 'mention', label: 'Mention a teammate',
                              hint: 'Plain text — no notification yet',
                              icon: <AtSign className="h-4 w-4" aria-hidden />,
                              onSelect: () => setOpenMenu('mention'),
                            },
                          ]}
                        />
                        <McMenu
                          placement="up"
                          open={openMenu === 'templates'}
                          onClose={() => setOpenMenu(null)}
                          header="Insert"
                          items={templateItems}
                        />
                        <McMenu
                          placement="up"
                          open={openMenu === 'mention'}
                          onClose={() => setOpenMenu(null)}
                          header="Mention (plain text — no notification yet)"
                          items={members.map((m) => ({
                            id: `mention-${m.userId}`,
                            label: `@${m.displayName}`,
                            hint: m.role,
                            onSelect: () => insertAtCursor(`@${m.displayName}`),
                          }))}
                        />
                        {openMenu === 'emoji' && (
                          <span className="absolute bottom-[calc(100%+8px)] left-0 z-50 grid w-[196px] grid-cols-6 gap-0.5 rounded-[14px] border border-[var(--mc-border)] bg-[var(--mc-raised)] p-2 shadow-[var(--mc-shadow)]">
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
                        title="Enter to send · Shift+Enter for a new line"
                        className="max-h-[140px] flex-1 px-1.5 py-[7px] !text-[14px] placeholder:text-[var(--mc-muted)]"
                      />
                      {privateNote && sel.kind === 'external' && (
                        <span className="mb-2 shrink-0 rounded-full bg-[var(--mc-hover)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--mc-secondary)]">
                          Private note
                        </span>
                      )}
                      <McBtn
                        aria-label="Dictate"
                        title="Dictate"
                        disabled={!composerEnabled}
                        onClick={dictate}
                        className="h-8 w-8 shrink-0 rounded-full text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]"
                      >
                        <Mic className="h-4.5 w-4.5" aria-hidden />
                      </McBtn>
                      <McBtn
                        aria-label={privateNote ? 'Save note' : 'Send'}
                        title={privateNote ? 'Save note' : 'Send'}
                        disabled={!composerEnabled || !draft.trim() || sendMutation.isPending}
                        onClick={doSend}
                        className={`h-8 w-8 shrink-0 rounded-full ${
                          draft.trim() && composerEnabled
                            ? 'bg-[var(--mc-primary)] text-[var(--mc-on-primary)] hover:opacity-90'
                            : 'bg-[var(--mc-hover)] text-[var(--mc-muted)]'
                        }`}
                      >
                        <ArrowUp className="h-4.5 w-4.5" aria-hidden />
                      </McBtn>
                    </div>
                  </div>
                </div>
          </>
        )}
      </main>

      {/* Attachments / Calls / Participants — right panel over the
          stream (same rail as Ask Stone), never a centered card. */}
      {sel && header && tab !== 'messages' && (
        <aside
          aria-label={tab === 'attachments' ? 'Attachments' : tab === 'calls' ? 'Calls' : 'Participants'}
          className="fixed inset-y-0 right-0 z-[60] flex w-full max-w-[460px] flex-col border-l border-[var(--mc-border)] bg-[var(--mc-panel)] shadow-[var(--mc-shadow-lg)] lg:static lg:z-auto lg:w-[440px] lg:max-w-none lg:shrink-0 lg:shadow-none xl:w-[500px]"
        >
          <div className="flex shrink-0 items-center gap-1 px-3 pt-[60px] lg:pt-3">
            <McBtn
              aria-label="Close panel"
              onClick={() => setTab('messages')}
              className="h-7 w-7 rounded-full text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]"
            >
              <X className="h-4 w-4" aria-hidden />
            </McBtn>
            <PanelRight className="h-4 w-4 text-[var(--mc-muted)]" aria-hidden />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-5 pt-3">
            <div className="space-y-3">
            {tab === 'attachments' && (
              <>
                  {[
                    { title: 'Photos and Videos', empty: 'No photos or videos in this channel yet.' },
                    { title: 'Documents', empty: 'No documents in this channel yet.' },
                  ].map((card) => (
                    <section
                      key={card.title}
                      aria-label={card.title}
                      className="overflow-hidden rounded-[12px] border border-[var(--mc-border)] bg-[var(--mc-panel)]"
                    >
                      <p className="border-b border-[var(--mc-border)] px-4 py-3 text-[14px] font-semibold">
                        {card.title}
                      </p>
                      <p className="px-4 py-8 text-center text-[13px] text-[var(--mc-secondary)]">
                        {card.empty}
                      </p>
                    </section>
                  ))}
                  <p className="px-1 text-[12px] leading-[18px] text-[var(--mc-muted)]">
                    {NOT_BUILT.attachments}
                  </p>
              </>
            )}
            {tab === 'calls' && (
              <>
                  <section
                    aria-label="Calls"
                    className="overflow-hidden rounded-[12px] border border-[var(--mc-border)] bg-[var(--mc-panel)]"
                  >
                    <p className="border-b border-[var(--mc-border)] px-4 py-3 text-[14px] font-semibold">
                      Calls
                    </p>
                    <p className="px-4 py-8 text-center text-[13px] text-[var(--mc-secondary)]">
                      No calls in this channel yet.
                    </p>
                  </section>
                  <p className="px-1 text-[12px] leading-[18px] text-[var(--mc-muted)]">{NOT_BUILT.call}</p>
              </>
            )}
            {tab === 'participants' && (
              <>
                  <section
                    aria-label="Participants"
                    className="overflow-hidden rounded-[12px] border border-[var(--mc-border)] bg-[var(--mc-panel)]"
                  >
                    <p className="border-b border-[var(--mc-border)] px-4 py-3 text-[14px] font-semibold">
                      Participants
                    </p>
                    <div className="border-b border-[var(--mc-border)] px-4 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <div className="flex h-10 min-w-0 flex-1 items-center rounded-full border border-[var(--mc-border)] bg-[var(--mc-raised)] px-4 focus-within:border-[var(--mc-muted)]">
                          <McInput
                            value={addParticipant}
                            onChange={(e) => setAddParticipant(e.target.value)}
                            placeholder="Add participants by name or email"
                            aria-label="Add participants by name or email"
                          />
                        </div>
                        <McBtn
                          disabled={!addParticipant.trim() || sel.kind === 'dm'}
                          onClick={() => {
                            const q = addParticipant.trim().toLowerCase();
                            const match = inviteCandidates.find(
                              (m) => m.displayName.toLowerCase() === q,
                            );
                            if (match) {
                              void inviteMember(match.userId);
                              setAddParticipant('');
                            } else if (q.includes('@')) {
                              notBuilt(
                                'Email invites are not built here yet',
                                'Add a workspace teammate by name, or invite someone new to Stone AIO from Settings → Team.',
                              );
                            } else {
                              setDialog({
                                kind: 'invite',
                                title: sel.kind === 'external' ? 'Assign conversation' : 'Invite members',
                              });
                            }
                          }}
                          className="h-10 shrink-0 whitespace-nowrap rounded-full bg-[var(--mc-hover)] px-3.5 text-[12.5px] font-medium text-[var(--mc-secondary)] hover:text-[var(--mc-text)]"
                        >
                          Add Participant
                        </McBtn>
                      </div>
                      {addParticipant.trim() &&
                        inviteCandidates.filter((m) =>
                          m.displayName.toLowerCase().includes(addParticipant.trim().toLowerCase()),
                        ).length > 0 && (
                          <div className="mt-2 overflow-hidden rounded-[12px] border border-[var(--mc-border)]">
                            {inviteCandidates
                              .filter((m) =>
                                m.displayName.toLowerCase().includes(addParticipant.trim().toLowerCase()),
                              )
                              .map((m) => (
                                <McBtn
                                  key={m.userId}
                                  onClick={() => { void inviteMember(m.userId); setAddParticipant(''); }}
                                  className="w-full !justify-start gap-3 border-b border-[var(--mc-border)] px-3.5 py-2.5 text-left last:border-b-0 hover:bg-[var(--mc-raised)]"
                                >
                                  <McAvatar label={m.displayName} size={28} />
                                  <span className="min-w-0 flex-1 truncate text-[13.5px]">{m.displayName}</span>
                                  <span className="text-[12px] capitalize text-[var(--mc-muted)]">{m.role}</span>
                                </McBtn>
                              ))}
                          </div>
                        )}
                      <div className="mt-3.5 flex items-center gap-2.5 px-1">
                        <Search className="h-4 w-4 shrink-0 text-[var(--mc-muted)]" aria-hidden />
                        <McInput
                          value={participantSearch}
                          onChange={(e) => setParticipantSearch(e.target.value)}
                          placeholder="Search participants"
                          aria-label="Search participants"
                        />
                      </div>
                    </div>
                    <div className="border-b border-[var(--mc-border)] px-4 py-3.5">
                      <p className="text-[13px] font-medium">Tags</p>
                      <McBtn
                        onClick={() =>
                          notBuilt(
                            'Tags are not built yet',
                            'Participant tags do not exist on this surface yet.',
                          )
                        }
                        className="mt-1.5 rounded-full px-2 py-1 text-[13px] text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden /> Add
                      </McBtn>
                      <p className="mt-1 text-[12.5px] text-[var(--mc-muted)]">
                        Only visible to your team — external members won't see tags.
                      </p>
                    </div>
                    {visibleParticipants.length === 0 && (
                      <p className="px-4 py-5 text-[13px] text-[var(--mc-muted)]">
                        {participants.length === 0
                          ? 'No participants yet. Use Invite to add a teammate.'
                          : `No participants match “${participantSearch}”.`}
                      </p>
                    )}
                    {visibleParticipants.map((pt) => (
                      <div
                        key={pt.userId}
                        className="flex items-center gap-3 border-b border-[var(--mc-border)] px-4 py-3 last:border-b-0"
                      >
                        <McAvatar label={pt.name} size={40} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[14px] font-semibold text-[var(--mc-text)]">{pt.name}</p>
                          <p className="truncate text-[13px] text-[var(--mc-muted)]">
                            {pt.note ?? (pt.role === 'owner' || pt.role === 'admin' ? 'Workspace ' + pt.role : 'Workspace member')}
                          </p>
                        </div>
                        <span className="shrink-0 rounded-full bg-[var(--mc-hover)] px-3 py-1 text-[12px] font-medium capitalize text-[var(--mc-secondary)]">
                          {pt.role === 'owner' || pt.role === 'admin' ? pt.role : 'Member'}
                        </span>
                        {pt.removable && (
                          <McBtn
                            aria-label={`Remove ${pt.name}`}
                            title={`Remove ${pt.name}`}
                            onClick={pt.onRemove}
                            className="h-7 w-7 shrink-0 rounded-full bg-[var(--mc-danger-bg)] text-[var(--mc-danger)] hover:bg-[var(--mc-danger-bg-hover)]"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden />
                          </McBtn>
                        )}
                      </div>
                    ))}
                    {sel.kind === 'external' && (
                      <p className="px-4 py-3 text-[12.5px] leading-[18px] text-[var(--mc-muted)]">
                        Everyone in the workspace can see this customer conversation. Assign sets
                        who owns the reply.
                      </p>
                    )}
                  </section>

                  <section
                    aria-label="Bots"
                    className="overflow-hidden rounded-[12px] border border-[var(--mc-border)] bg-[var(--mc-panel)]"
                  >
                    <div className="flex items-start gap-3 border-b border-[var(--mc-border)] px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-[14px] font-semibold">Bots</p>
                        <p className="text-[12.5px] text-[var(--mc-muted)]">
                          Webhook-powered channel participants
                        </p>
                      </div>
                      <McBtn
                        onClick={() =>
                          notBuilt('Bots are not built yet', 'Webhook bots do not exist in Stone AIO today.')
                        }
                        className="shrink-0 rounded-full px-2.5 py-1 text-[13px] font-medium text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden /> New bot
                      </McBtn>
                    </div>
                    <div className="flex items-center gap-2.5 px-4 py-3.5">
                      <div className="flex h-10 min-w-0 flex-1 items-center rounded-full border border-[var(--mc-border)] bg-[var(--mc-raised)] px-4">
                        <McInput
                          disabled
                          placeholder="Search bots by name or handle"
                          aria-label="Search bots by name or handle"
                        />
                      </div>
                      <McBtn
                        disabled
                        title="Bots are not built yet"
                        className="h-10 shrink-0 whitespace-nowrap rounded-full bg-[var(--mc-hover)] px-3.5 text-[12.5px] font-medium text-[var(--mc-secondary)]"
                      >
                        Invite bot
                      </McBtn>
                    </div>
                    <div className="px-4 pb-9 pt-10 text-center">
                      <span className="mx-auto flex h-9 w-9 items-center justify-center rounded-[10px] bg-[var(--mc-hover)] text-[var(--mc-secondary)]">
                        <Bot className="h-4.5 w-4.5" aria-hidden />
                      </span>
                      <p className="mt-3 text-[14px] font-semibold">No bots in this channel</p>
                      <p className="mt-1 text-[13px] text-[var(--mc-muted)]">
                        Bots are not built yet — invite or create one when they ship.
                      </p>
                    </div>
                  </section>
              </>
            )}

            </div>
          </div>
        </aside>
      )}

      {/* Ask Stone panel (reference right rail; real copilot actions
          on customer conversations, honest elsewhere) */}
      {askOpen && sel && header && (
        <aside
          aria-label="Ask Stone"
          className="fixed inset-y-0 right-0 z-[60] flex w-full max-w-[460px] flex-col border-l border-[var(--mc-border)] bg-[var(--mc-panel)] shadow-[var(--mc-shadow-lg)] lg:static lg:z-auto lg:w-[440px] lg:max-w-none lg:shrink-0 lg:shadow-none xl:w-[500px]"
        >
          <div className="flex shrink-0 items-center gap-1 px-3 pt-[60px] lg:pt-3">
            <McBtn
              aria-label="Close Ask Stone"
              onClick={() => setAskOpen(false)}
              className="h-7 w-7 rounded-full text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]"
            >
              <X className="h-4 w-4" aria-hidden />
            </McBtn>
            <PanelRight className="h-4 w-4 text-[var(--mc-muted)]" aria-hidden />
          </div>
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pb-6">
            <div className="mt-auto" aria-hidden />
            <p className="flex items-center justify-center gap-2.5 text-center text-[24px] font-medium tracking-tight">
              <Sparkles className="h-6 w-6 shrink-0" aria-hidden />
              What should we work on?
            </p>
            <div className="mt-6 rounded-[20px] border border-[var(--mc-border)] bg-[var(--mc-raised)] px-4 pb-3 pt-4">
              <p className="flex items-center gap-1.5 text-[14px] font-medium">
                {sel.kind === 'channel' ? <HashIcon size={14} className="text-[#8ec9e8]" aria-hidden /> : null}
                <span className="truncate underline decoration-[var(--mc-muted)] underline-offset-4">
                  {header.title}
                </span>
              </p>
              {sel.kind === 'external' ? (
                <>
                  <div className="mt-4 flex flex-wrap gap-1.5">
                    {(
                      [
                        ['draft', 'Draft reply'],
                        ['summarize', 'Summarize'],
                        ['action-items', 'Action items'],
                      ] as const
                    ).map(([action, label]) => (
                      <McBtn
                        key={action}
                        disabled={!!copilotLoading}
                        onClick={() => void runCopilot(action)}
                        className="rounded-full bg-[var(--mc-hover)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--mc-text)] shadow-[inset_0_0_0_1px_var(--mc-border)] hover:bg-[var(--mc-border)]"
                      >
                        {copilotLoading === action ? 'Asking…' : label}
                      </McBtn>
                    ))}
                  </div>
                  <p className="mt-3 text-[12.5px] leading-5 text-[var(--mc-muted)]">
                    Drafts land in the composer for your review — nothing sends until you press
                    Send. Free-form questions here are not built yet.
                  </p>
                </>
              ) : (
                <p className="mt-3 text-[13px] leading-5 text-[var(--mc-secondary)]">
                  Ask Stone works on customer conversations under External today. Internal
                  channel and team chat are not built yet, so there is nothing here for it to
                  read.
                </p>
              )}
              <div className="mt-4 flex items-center gap-1">
                <McBtn
                  aria-label="Add context"
                  onClick={() =>
                    notBuilt('Adding context is not built yet', 'Ask Stone reads the open customer conversation only.')
                  }
                  className="h-8 w-8 rounded-full text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]"
                >
                  <Plus className="h-4.5 w-4.5" aria-hidden />
                </McBtn>
                <span className="flex-1" />
                <McBtn
                  aria-label="Dictate"
                  onClick={dictate}
                  className="h-8 w-8 rounded-full text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]"
                >
                  <Mic className="h-4.5 w-4.5" aria-hidden />
                </McBtn>
                <McBtn
                  aria-label="Open AI Agent"
                  title="Open AI Agent"
                  onClick={() => navigate('/assistant')}
                  className="h-8 w-8 rounded-full bg-[var(--mc-primary)] text-[var(--mc-on-primary)] hover:opacity-90"
                >
                  <ArrowUp className="h-4.5 w-4.5" aria-hidden />
                </McBtn>
              </div>
            </div>
            <div className="mt-3 flex items-center px-1 text-[13px] text-[var(--mc-secondary)]">
              <span className="flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5" aria-hidden /> Stone AI
              </span>
              <span className="flex-1" />
              <span className="flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5" aria-hidden /> Auto
                <span className="h-3.5 w-3.5 rounded-full border border-[var(--mc-muted)]" aria-hidden />
              </span>
            </div>
            {copilotOutput && sel.kind === 'external' && (
              <div className="mt-5 rounded-[16px] border border-[var(--mc-border)] bg-[var(--mc-raised)] p-4">
                <p className="text-[13.5px] font-semibold">{copilotOutput.title}</p>
                <p className="mt-1 whitespace-pre-wrap text-[13.5px] leading-5 text-[var(--mc-secondary)]">
                  {copilotOutput.content}
                </p>
              </div>
            )}
            <div className="mb-auto" aria-hidden />
          </div>
        </aside>
      )}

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

      {wizard && (
        <McDialog
          wide
          title={wizard.step === 3 ? `Add people or agents to # ${wizard.name}` : 'Create a channel'}
          onClose={() => setWizard(null)}
        >
          {wizard.step === 1 && (
            <>
              <p className="mb-2 mt-5 text-[14px] font-medium">Name</p>
              <div className="flex h-11 items-center gap-2 rounded-full border border-[var(--mc-border)] bg-[var(--mc-hover)] px-4 focus-within:border-[var(--mc-muted)]">
                <HashIcon size={16} className="shrink-0 text-[#8ec9e8]" aria-hidden />
                <McInput
                  autoFocus
                  value={wizard.name}
                  maxLength={80}
                  onChange={(e) => setWizard({ ...wizard, name: e.target.value })}
                  placeholder="e.g. Feature Requests"
                  aria-label="Channel name"
                  className="!text-[14.5px]"
                />
                <span className="shrink-0 text-[12px] tabular-nums text-[var(--mc-muted)]">
                  {80 - wizard.name.length}
                </span>
              </div>
              <p className="mt-3 text-[14px] leading-5 text-[var(--mc-secondary)]">
                Channels are where conversations happen around a topic. Use a name that is easy
                to find and understand.
              </p>
              <p className="mt-1.5 text-[12.5px] leading-[18px] text-[var(--mc-muted)]">
                This creates a real customer live-chat channel for your website. Internal
                channel chat is not built yet.
              </p>
              <div className="mt-6 flex items-center gap-3.5">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] border border-[var(--mc-border)] text-[var(--mc-secondary)]">
                  <ImageIcon className="h-5 w-5" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-semibold">Channel picture</p>
                  <p className="text-[13px] leading-5 text-[var(--mc-muted)]">
                    Helps people spot the channel at a glance. Square images work best.
                  </p>
                </div>
                <McBtn
                  onClick={() =>
                    notBuilt('Channel pictures are not built yet', 'There is no picture upload for channels in Stone AIO today.')
                  }
                  className="shrink-0 rounded-full bg-[var(--mc-hover)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--mc-text)] shadow-[inset_0_0_0_1px_var(--mc-border)] hover:bg-[var(--mc-border)]"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden /> Upload
                </McBtn>
              </div>
              <p className="mb-2 mt-6 text-[14px] font-medium">Tags</p>
              <McBtn
                onClick={() => notBuilt('Tags are not built yet', 'Channel tags do not exist on this surface yet.')}
                className="rounded-full px-2.5 py-1 text-[13px] text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden /> Add tags
              </McBtn>
              <div className="mt-8 flex items-center">
                <p className="flex-1 text-[13.5px] text-[var(--mc-secondary)]">Step 1 of 3</p>
                <McBtn
                  disabled={!wizard.name.trim()}
                  onClick={() => setWizard({ ...wizard, step: 2 })}
                  className={`h-9 rounded-full px-4 text-[13.5px] font-semibold ${wizard.name.trim() ? 'bg-[var(--mc-primary)] text-[var(--mc-on-primary)] hover:opacity-90' : 'bg-[var(--mc-border)] text-[var(--mc-muted)]'}`}
                >
                  Next
                </McBtn>
              </div>
            </>
          )}
          {wizard.step === 2 && (
            <>
              <p className="mt-1 flex items-center gap-1.5 text-[14px] text-[var(--mc-secondary)]">
                <HashIcon size={14} aria-hidden /> {wizard.name}
              </p>
              <p className="mb-2.5 mt-6 text-[14px] font-medium">Visibility</p>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <div
                  aria-pressed="true"
                  className="rounded-[14px] bg-[var(--mc-hover)] p-4 shadow-[inset_0_0_0_1px_var(--mc-border)]"
                >
                  <p className="flex items-center gap-2 text-[14px] font-semibold">
                    <HashIcon size={16} aria-hidden /> Team
                    <span className="flex-1" />
                    <span className="flex h-5 w-5 items-center justify-center rounded-full border-2 border-[var(--mc-text)]">
                      <span className="h-2 w-2 rounded-full bg-[var(--mc-text)]" />
                    </span>
                  </p>
                  <p className="mt-1.5 pl-6 text-[13px] leading-5 text-[var(--mc-secondary)]">
                    Anyone on your team can find and join it
                  </p>
                </div>
                <div
                  aria-disabled="true"
                  title="Private live-chat channels are not available yet"
                  className="rounded-[14px] p-4 opacity-55 shadow-[inset_0_0_0_1px_var(--mc-border)]"
                >
                  <p className="flex items-center gap-2 text-[14px] font-semibold">
                    <Lock className="h-4 w-4" aria-hidden /> Private
                    <span className="flex-1" />
                    <span className="h-5 w-5 rounded-full border border-[var(--mc-muted)]" />
                  </p>
                  <p className="mt-1.5 pl-6 text-[13px] leading-5 text-[var(--mc-secondary)]">
                    Only people you invite can view or join it — not available for live-chat
                    channels yet
                  </p>
                </div>
              </div>
              <div className="mt-8 flex items-center gap-2">
                <p className="flex-1 text-[13.5px] text-[var(--mc-secondary)]">Step 2 of 3</p>
                <McBtn
                  onClick={() => setWizard({ ...wizard, step: 1 })}
                  className="rounded-full px-4 py-2 text-[14px] font-medium text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]"
                >
                  Back
                </McBtn>
                <McBtn
                  onClick={() => void wizardCreate()}
                  className="h-9 rounded-full bg-[var(--mc-primary)] px-4 text-[13.5px] font-semibold text-[var(--mc-on-primary)] hover:opacity-90"
                >
                  Create
                </McBtn>
              </div>
            </>
          )}
          {wizard.step === 3 && (
            <>
              <div className="mt-4 flex h-11 items-center gap-2 rounded-full border border-[var(--mc-border)] bg-[var(--mc-hover)] px-4 focus-within:border-[var(--mc-muted)]">
                <McInput
                  autoFocus
                  value={wizard.query}
                  onChange={(e) => setWizard({ ...wizard, query: e.target.value })}
                  placeholder="Search people, agents, or email addresses"
                  aria-label="Search people, agents, or email addresses"
                  className="!text-[14.5px]"
                />
              </div>
              {wizard.query.trim() && (
                <div className="mt-2 overflow-hidden rounded-[12px] border border-[var(--mc-border)]">
                  {members
                    .filter((m) => m.displayName.toLowerCase().includes(wizard.query.trim().toLowerCase()))
                    .map((m) => (
                      <McBtn
                        key={m.userId}
                        onClick={() => void wizardAddMember(m.userId)}
                        className="w-full !justify-start gap-3 border-b border-[var(--mc-border)] px-3.5 py-2.5 text-left last:border-b-0 hover:bg-[var(--mc-hover)]"
                      >
                        <McAvatar label={m.displayName} size={28} />
                        <span className="min-w-0 flex-1 truncate text-[13.5px]">{m.displayName}</span>
                        <span className="text-[12px] capitalize text-[var(--mc-muted)]">{m.role}</span>
                        <Plus className="h-4 w-4 text-[var(--mc-muted)]" aria-hidden />
                      </McBtn>
                    ))}
                  {members.filter((m) =>
                    m.displayName.toLowerCase().includes(wizard.query.trim().toLowerCase()),
                  ).length === 0 && (
                    <p className="px-3.5 py-3 text-[13px] text-[var(--mc-muted)]">
                      No workspace teammates match. Email invites live in Settings → Team.
                    </p>
                  )}
                </div>
              )}
              <div className="mt-6 flex items-center gap-3.5">
                <McBtn
                  role="switch"
                  aria-checked={wizard.autoAdd}
                  aria-label="Automatically add teammates"
                  onClick={() => void wizardAutoAdd(!wizard.autoAdd)}
                  className={`h-6 w-11 shrink-0 !justify-start rounded-full p-0.5 transition-colors ${
                    wizard.autoAdd ? 'bg-[var(--mc-primary)]' : 'bg-[var(--mc-hover)] shadow-[inset_0_0_0_1px_var(--mc-border)]'
                  }`}
                >
                  <span
                    className={`h-5 w-5 rounded-full transition-transform ${
                      wizard.autoAdd
                        ? 'translate-x-5 bg-[var(--mc-on-primary)]'
                        : 'bg-[var(--mc-secondary)]'
                    }`}
                  />
                </McBtn>
                <div>
                  <p className="text-[14px] font-semibold">Automatically add teammates</p>
                  <p className="text-[13px] text-[var(--mc-muted)]">
                    Add current teammates to this channel. Future teammates are not added yet.
                  </p>
                </div>
              </div>
              <div className="mt-8 flex items-center">
                <p className="flex-1 text-[13.5px] text-[var(--mc-secondary)]">Step 3 of 3</p>
                <McBtn
                  onClick={() => setWizard(null)}
                  className="h-9 rounded-full bg-[var(--mc-primary)] px-4 text-[13.5px] font-semibold text-[var(--mc-on-primary)] hover:opacity-90"
                >
                  Skip for now
                </McBtn>
              </div>
              <div className="mx-[-28px] mb-[-24px] mt-6 rounded-b-[20px] border-t border-[var(--mc-border)] bg-[var(--mc-panel)] px-7 py-4">
                <p className="flex gap-2.5 text-[13.5px] leading-5 text-[var(--mc-secondary)]">
                  <Globe className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                  <span>
                    <span className="font-semibold text-[var(--mc-text)]">
                      Team channels are always discoverable.
                    </span>{' '}
                    Anyone on your team can find and join this channel, even when automatic
                    adding is off.
                  </span>
                </p>
              </div>
            </>
          )}
        </McDialog>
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
  findQuery = '',
  customerLabel,
  channelLabel,
  onRetry,
  onNotBuilt,
  onContextMenu,
}: {
  messages: UnifiedMessage[];
  findQuery?: string;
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
    <div className="mx-auto w-full max-w-[920px]">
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
              <div className="my-5 flex items-center gap-4" aria-hidden>
                <span className="h-px flex-1 bg-[var(--mc-border)]" />
                <span className="text-[12px] font-medium text-[var(--mc-secondary)]">{day}</span>
                <span className="h-px flex-[0.35] bg-[var(--mc-border)]" />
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
              className={`group relative flex gap-3 rounded-[12px] px-2 py-1 transition-colors duration-100 ease-out hover:bg-[var(--mc-panel)] ${grouped ? 'mt-0.5' : 'mt-4'} ${findQuery.trim() && !m.body.toLowerCase().includes(findQuery.trim().toLowerCase()) ? 'opacity-35' : ''}`}
            >
              <span className="w-8 shrink-0 pt-0.5">
                {!grouped && <McAvatar label={outbound ? 'You' : customerLabel} size={32} />}
              </span>
              <div className={`min-w-0 flex-1 ${m.private ? 'rounded-[12px] border border-[var(--mc-border)] bg-[var(--mc-raised)] px-3 py-2' : ''}`}>
                {!grouped && (
                  <p className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-[14px] font-semibold text-[var(--mc-text)]">{senderName}</span>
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

function renderMentions(text: string) {
  return text.split(/(@[\w][\w .-]*?)(?=[,;:!?)]|\s|$)/g).map((part, i) =>
    part.startsWith('@') && part.length > 1 ? (
      <span key={i} className="rounded-[6px] bg-[var(--mc-hover)] px-1 py-px font-medium">
        {part.trimEnd()}
      </span>
    ) : (
      <span key={i}>{part}</span>
    ),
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
      <p className="whitespace-pre-wrap break-words text-[14.5px] leading-[22px] text-[var(--mc-text)]">{renderMentions(main)}</p>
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
