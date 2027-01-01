'use strict';

// Unified inbox (complete-platform item 2) — ONE list + thread over BOTH
// conversation stores, read-both (see workspace/launch/unified-inbox-design.md).
//
// Why read-both, not migrate: the stores have no shared identity key
// (cross-system identity is item 1.23, a follow-up), and each has its
// own reply path with its own side effects. No writer writes to both
// stores for the same message, so a merged read cannot duplicate one.
//
// Reply and mark-read route to the owning store's REAL path — the
// legacy route's send + dispatch, the inbox service's createMessage —
// so nothing about delivery changes; only the surface is unified.

import { db } from '../../../infrastructure/database/client.js';
import { countConversations as countLegacyConversations, listConversations as listLegacyConversations, sendConversationMessage, sumConversationUnread } from '../business.service.js';
import { listConversations as listInboxConversations } from './inbox-conversation.service.js';
import { createMessage as createInboxMessage } from './inbox-message.service.js';
import { dispatchOutboundMessage } from '../../routes/business.routes.js';

export type UnifiedSource = 'legacy' | 'live';

export interface UnifiedThread {
  id: string;
  source: UnifiedSource;
  // Linked CRM customer (Unified slice C): legacy contactId, live
  // crmContactId / inboxContact.crmContactId. Null = unlinked thread —
  // the panel offers create/link. contactEmail is the best known
  // address for prefill + suppression display, linked or not.
  contactId: string | null;
  contactEmail: string | null;
  contactLabel: string;
  channel: string;
  channelLabel: string;
  subject: string | null;
  preview: string | null;
  lastActivityAt: Date | string | null;
  unreadCount: number;
  status: string;
  assignedUserId: string | null;
  snoozedUntil: Date | string | null;
  // Row enrichment (Inbox rebuild): real data only — contact tags
  // (legacy) / conversation labels (live), waiting-since when the
  // customer spoke last, real avatar URL when one exists, live
  // priority when set. Null/empty when the store has nothing.
  tags: string[];
  starred: boolean;
  hasOutbound: boolean;
  waitingSince: Date | string | null;
  contactAvatarUrl: string | null;
  priority: string | null;
}

export interface UnifiedMessage {
  id: string;
  sender: string;
  body: string;
  direction: 'inbound' | 'outbound';
  createdAt: Date | string;
  status: string | null;
  private?: boolean;
}

function legacyContactLabel(c: any, row?: any): string {
  if (c) {
    const name = [c.firstName, c.lastName].filter(Boolean).join(' ').trim();
    return name || c.email || c.phone || 'Unknown';
  }
  // Unlinked thread (no auto-contacts from email, 2027-01-01): show
  // the sender identity stored on the conversation itself.
  return row?.participantName || row?.participantEmail || 'Unknown';
}

function liveContactLabel(c: any, displayId: number): string {
  return c?.name || c?.email || `Visitor #${displayId}`;
}

function channelLabel(channel: string): string {
  const labels: Record<string, string> = {
    sms: 'SMS',
    email: 'Email',
    gmail: 'Gmail',
    outlook: 'Outlook',
    live_chat: 'Live chat',
    meta: 'Meta',
    facebook: 'Facebook',
    instagram: 'Instagram',
    whatsapp: 'WhatsApp',
  };
  return labels[channel] ?? channel;
}

// List previews are snippets, never full bodies: imported Gmail text
// can be tens of KB per thread and the list refetches every 10s.
function previewSnippet(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw) return null;
  return raw.length > 240 ? raw.slice(0, 240) : raw;
}

function parseTags(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.filter((t): t is string => typeof t === 'string');
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((t): t is string => typeof t === 'string') : [];
    } catch {
      return [];
    }
  }
  return [];
}

function toUnifiedLegacy(row: any, hasOutbound = false): UnifiedThread {
  const latest = row.messages?.[0];
  return {
    id: row.id,
    source: 'legacy',
    contactId: row.contactId ?? row.contact?.id ?? null,
    contactEmail: row.contact?.email ?? row.participantEmail ?? null,
    contactLabel: legacyContactLabel(row.contact, row),
    channel: row.channel ?? 'sms',
    channelLabel: channelLabel(row.channel ?? 'sms'),
    subject: row.subject ?? null,
    preview: previewSnippet(latest?.body),
    lastActivityAt: row.lastMessageAt ?? row.updatedAt ?? row.createdAt ?? null,
    unreadCount: row.unreadCount ?? 0,
    status: row.status ?? 'open',
    assignedUserId: row.assignedUserId ?? null,
    snoozedUntil: row.snoozedUntil ?? null,
    tags: parseTags(row.contact?.tags ?? row.contact?.tagsJson),
    starred: row.starred === true,
    hasOutbound,
    waitingSince: latest?.direction === 'inbound' ? latest.createdAt ?? null : null,
    contactAvatarUrl: row.contact?.avatarUrl ?? null,
    priority: null,
  };
}

function toUnifiedLive(row: any, latestByConversation: Map<string, any>, hasOutbound = false): UnifiedThread {
  const latest = latestByConversation.get(row.id);
  return {
    id: row.id,
    source: 'live',
    contactId: row.crmContactId ?? row.inboxContact?.crmContactId ?? null,
    contactEmail: row.inboxContact?.email ?? null,
    contactLabel: liveContactLabel(row.inboxContact, row.displayId),
    channel: row.inboxChannel?.channelType ?? 'live_chat',
    channelLabel: channelLabel(row.inboxChannel?.channelType ?? 'live_chat'),
    subject: row.subject ?? null,
    preview: previewSnippet(latest?.content),
    lastActivityAt: row.lastActivityAt ?? row.updatedAt ?? row.createdAt ?? null,
    unreadCount: row.unreadCount ?? 0,
    status: row.status ?? 'open',
    assignedUserId: row.assignedUserId ?? null,
    snoozedUntil: row.snoozedUntil ?? null,
    tags: Array.isArray(row.labels)
      ? row.labels.map((l: any) => l?.label?.name ?? l?.name).filter((t: any): t is string => typeof t === 'string')
      : [],
    starred: false,
    hasOutbound,
    waitingSince:
      row.waitingSince ?? (latest?.senderType === 'contact' ? latest.createdAt ?? null : null),
    contactAvatarUrl: row.inboxContact?.avatarUrl ?? null,
    priority: row.priority ?? null,
  };
}

export interface UnifiedListFilters {
  q?: string;
  status?: string;
  unreadOnly?: boolean;
  assignedUserId?: string; // 'me' | 'unassigned' | a user id
  callerUserId?: string;
  channel?: string; // 'email' | 'live_chat' (Inbox rebuild filter)
  folder?: string; // inbox|favorites|drafts|sent|reminders|all|archived|shared|spam|trash
  // 'inbox' (default): ALL mail. 'conversations': real conversations
  // only — random imported email stays Inbox-only (Jack, 2027-01-01).
  surface?: string;
  page?: number;
  pageSize?: number;
}

const EMAIL_CHANNELS = new Set(['email', 'gmail', 'outlook']);

export async function listUnifiedThreads(
  workspaceId: string,
  filters: UnifiedListFilters = {},
): Promise<{ threads: UnifiedThread[]; total: number; unreadTotal: number }> {
  const pageSize = Number(filters.pageSize || 25);
  const page = Number(filters.page || 1);
  // Pagination is approximate across two stores: over-fetch, merge by
  // recency, slice to the page. Fetch depth grows with the requested
  // page so infinite scroll can actually reach deeper threads in
  // both stores. Exact cross-store paging would
  // need a single merged table — stated, not hidden.
  const fetchN = Math.max(pageSize * 2, page * pageSize);

  const legacyFilters: Record<string, any> = {};
  if (filters.q) legacyFilters.search = filters.q;
  if (filters.status) legacyFilters.status = filters.status;
  if (filters.unreadOnly) legacyFilters.view = 'unread';
  if (filters.assignedUserId) legacyFilters.assignedUserId = filters.assignedUserId;

  if (filters.channel === 'email') legacyFilters.channels = [...EMAIL_CHANNELS];
  // Folder filtering server-side (2027-01-01): folders used to filter
  // client-side over inbox pages, so Favorites/Drafts/Sent/Spam/Trash
  // showed nothing. Legacy store carries Gmail folder state in
  // status/starred; live store only joins folders it really has.
  const folder = filters.folder;
  const legacyOnlyFolder = folder === 'favorites' || folder === 'drafts' || folder === 'spam' || folder === 'trash';
  if (folder === 'inbox') { legacyFilters.statusNotIn = ['archived', 'resolved', 'snoozed', 'spam', 'trash', 'draft']; legacyFilters.hasInbound = true; }
  else if (folder === 'all') legacyFilters.statusNotIn = ['spam', 'trash', 'draft'];
  else if (folder === 'favorites') legacyFilters.starred = true;
  else if (folder === 'drafts') legacyFilters.status = 'draft';
  else if (folder === 'spam') legacyFilters.status = 'spam';
  else if (folder === 'trash') legacyFilters.status = 'trash';
  else if (folder === 'sent') { legacyFilters.hasOutbound = true; legacyFilters.statusNotIn = ['spam', 'trash', 'draft']; }
  else if (folder === 'archived') legacyFilters.statusIn = ['archived', 'resolved'];
  else if (folder === 'reminders') legacyFilters.status = 'snoozed';
  else if (folder === 'shared') { legacyFilters.statusNotIn = ['archived', 'resolved', 'spam', 'trash', 'draft']; legacyFilters.assignedNotNull = true; }
  const wantLegacy = filters.channel !== 'live_chat';
  const wantLive = filters.channel !== 'email' && !legacyOnlyFolder;
  // Conversations surface: hide random mail server-side so list,
  // search, total, and unread all agree. Promotion is automatic —
  // Add to contacts links contactId, a reply adds an outbound
  // message, starring/assigning marks human intent; any of those
  // makes the thread appear here on the next refetch. Nothing is
  // deleted; the thread remains fully visible in the Inbox.
  const conversationsSurface = filters.surface === 'conversations';
  if (conversationsSurface) {
    legacyFilters.realOnly = true;
    // Spam/trash/drafts are mail folders, never conversations.
    const excluded = ['spam', 'trash', 'draft'];
    legacyFilters.statusNotIn = [...new Set([...(legacyFilters.statusNotIn ?? []), ...excluded])];
    // A participant who matches an existing contact (contact created
    // after import, thread not yet linked) is a real conversation.
    const contacts = await db.contact.findMany({
      where: { workspaceId, email: { not: null } },
      select: { email: true },
      distinct: ['email'],
    }).catch(() => [] as any[]);
    legacyFilters.knownParticipantEmails = contacts
      .map((c: any) => c.email)
      .filter((e: any) => typeof e === 'string' && e);
  }
  // Bounded legacy fetch (2027-01-01 Conversations load failure): this
  // used to load EVERY legacy thread with its full latest message —
  // after the 90-day/2,000-email Gmail import that query carried the
  // whole mailbox's HTML on every 10s refetch and the list failed.
  // Fetch the same window as the live store; total comes from a count.
  const [legacyRows, legacyTotal, inboxPage] = await Promise.all([
    wantLegacy
      ? listLegacyConversations(workspaceId, { ...legacyFilters, limit: fetchN }, filters.callerUserId)
      : Promise.resolve([] as any[]),
    wantLegacy
      ? countLegacyConversations(workspaceId, legacyFilters, filters.callerUserId)
      : Promise.resolve(0),
    wantLive
      ? listInboxConversations(workspaceId, {
          q: filters.q,
          status: folder === 'archived' ? 'resolved' : folder === 'reminders' ? 'snoozed' : filters.status,
          statusNotIn: folder === 'inbox' ? ['resolved', 'snoozed'] : undefined,
          unreadOnly: filters.unreadOnly,
          assignedUserId: folder === 'shared' ? 'assigned' : filters.assignedUserId,
          callerUserId: filters.callerUserId,
          page: 1,
          pageSize: fetchN,
        })
      : Promise.resolve({ conversations: [] as any[], total: 0 }),
  ]);

  // Latest message per inbox thread, one query for the whole page.
  const inboxIds = inboxPage.conversations.map((c: any) => c.id);
  const latestByConversation = new Map<string, any>();
  if (inboxIds.length > 0) {
    const latest = await db.inboxMessage.findMany({
      where: { conversationId: { in: inboxIds } },
      orderBy: [{ conversationId: 'asc' }, { createdAt: 'desc' }],
      distinct: ['conversationId'],
      select: { id: true, conversationId: true, content: true, senderType: true, createdAt: true },
    });
    for (const m of latest) {
      if (!latestByConversation.has(m.conversationId)) latestByConversation.set(m.conversationId, m);
    }
  }

  const [legacyOutbound, liveOutbound] = await Promise.all([
    legacyRows.length
      ? db.conversationMessage.findMany({
          where: { conversationId: { in: legacyRows.map((r: any) => r.id) }, direction: 'outbound' },
          distinct: ['conversationId'],
          select: { conversationId: true },
        })
      : Promise.resolve([] as any[]),
    inboxPage.conversations.length
      ? db.inboxMessage.findMany({
          where: { conversationId: { in: inboxPage.conversations.map((c: any) => c.id) }, senderType: 'agent', private: false },
          distinct: ['conversationId'],
          select: { conversationId: true },
        })
      : Promise.resolve([] as any[]),
  ]);
  const legacyOutboundIds = new Set(legacyOutbound.map((m: any) => m.conversationId));
  const liveOutboundIds = new Set(liveOutbound.map((m: any) => m.conversationId));

  const threads: UnifiedThread[] = [
    ...legacyRows.map((r: any) => toUnifiedLegacy(r, legacyOutboundIds.has(r.id))),
    ...inboxPage.conversations.map((c: any) => toUnifiedLive(c, latestByConversation, liveOutboundIds.has(c.id))),
  ];

  // Channel + unread filters enforced once on the merged list so a
  // store-level disagreement can never surface a wrong thread.
  let visible = threads;
  if (filters.channel === 'email') visible = visible.filter((t) => EMAIL_CHANNELS.has(t.channel));
  if (filters.channel === 'live_chat') visible = visible.filter((t) => t.channel === 'live_chat');
  if (filters.unreadOnly) visible = visible.filter((t) => t.unreadCount > 0);
  if (folder === 'sent') visible = visible.filter((t) => t.hasOutbound);
  // Defense in depth on the merged list (the legacy query already
  // filters): a random email thread can never surface here even if a
  // store-level filter regresses. Live-chat threads are real by
  // definition; known-participant matching is query-side only.
  if (conversationsSurface) {
    visible = visible.filter((t) =>
      t.source === 'live' ||
      !EMAIL_CHANNELS.has(t.channel) ||
      t.contactId != null ||
      t.hasOutbound ||
      t.starred ||
      t.assignedUserId != null ||
      (t.contactEmail != null && (legacyFilters.knownParticipantEmails ?? []).includes(t.contactEmail)));
  }

  visible.sort((a, b) => {
    const ta = a.lastActivityAt ? new Date(a.lastActivityAt).getTime() : 0;
    const tb = b.lastActivityAt ? new Date(b.lastActivityAt).getTime() : 0;
    return tb - ta;
  });

  // Honest total: legacy count query (same filters, incl. email
  // channels / unread) + the live store's own filtered count.
  const total = folder === 'sent'
    ? legacyTotal + visible.filter((t) => t.source === 'live').length
    : legacyTotal + (inboxPage.total ?? inboxPage.conversations.length);
  const sliced = visible.slice((page - 1) * pageSize, page * pageSize);
  // Unread total is workspace-true (both stores aggregated), not the
  // loaded window — the header count must never understate. On the
  // Conversations surface it counts real conversations only, so
  // random mail never inflates that badge; Inbox keeps the full count.
  const unreadTotal = conversationsSurface
    ? (await sumConversationUnread(workspaceId, {
        realOnly: true,
        knownParticipantEmails: legacyFilters.knownParticipantEmails,
        statusNotIn: ['spam', 'trash', 'draft'],
      })) +
      ((await db.inboxConversation.aggregate({ where: { workspaceId }, _sum: { unreadCount: true } }))._sum.unreadCount ?? 0)
    : await getUnifiedUnread(workspaceId);

  return { threads: sliced, total, unreadTotal };
}

export async function getUnifiedThread(
  workspaceId: string,
  source: UnifiedSource,
  id: string,
): Promise<{ thread: UnifiedThread; messages: UnifiedMessage[] } | null> {
  if (source === 'legacy') {
    const row = await db.conversation.findUnique({
      where: { id },
      include: {
        contact: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, color: true, avatarUrl: true, tagsJson: true } },
        messages: { take: 1, orderBy: { createdAt: 'desc' as const } },
      },
    });
    if (!row || (row as any).workspaceId !== workspaceId) return null;
    const messages = await db.conversationMessage.findMany({
      where: { conversationId: id },
      orderBy: { createdAt: 'asc' },
    });
    return {
      thread: toUnifiedLegacy(row),
      messages: messages.map((m: any) => ({
        id: m.id,
        sender: m.sender,
        body: m.body,
        direction: (m.direction === 'inbound' ? 'inbound' : 'outbound') as 'inbound' | 'outbound',
        createdAt: m.createdAt,
        status: m.status ?? null,
      })),
    };
  }

  const row = await db.inboxConversation.findUnique({
    where: { id },
    include: {
      inboxChannel: { select: { id: true, name: true, channelType: true, avatarUrl: true, widgetColor: true } },
      inboxContact: true,
      labels: { include: { label: true } },
    },
  });
  if (!row || (row as any).workspaceId !== workspaceId) return null;
  const messages = await db.inboxMessage.findMany({
    where: { conversationId: id },
    orderBy: { createdAt: 'asc' },
  });
  return {
    thread: toUnifiedLive(row, new Map(messages.length ? [[id, messages[messages.length - 1]]] : [])),
    messages: messages.map((m: any) => ({
      id: m.id,
      sender: m.senderType === 'agent' ? 'agent' : m.senderType,
      body: m.content,
      direction: (m.senderType === 'contact' ? 'inbound' : 'outbound') as 'inbound' | 'outbound',
      createdAt: m.createdAt,
      status: m.status ?? null,
      private: !!m.private,
    })),
  };
}

export async function sendUnifiedReply(
  workspaceId: string,
  source: UnifiedSource,
  id: string,
  body: string,
  userId: string | undefined,
  opts: { toEmail?: string; subject?: string; htmlBody?: string; includeSignature?: boolean; private?: boolean } = {},
) {
  if (!body?.trim()) throw new Error('body is required');
  if (opts.private && source === 'legacy') {
    // ConversationMessage has no private flag — never record a note
    // that would dispatch to the customer. Honest refusal; internal
    // notes on the contact record remain available.
    throw new Error('Private notes are not available on email threads yet. Add an internal note on the customer instead.');
  }
  if (source === 'legacy') {
    // The exact legacy route path: record the message, then dispatch
    // through the channel. A dispatch failure throws (the route turns
    // it into a 400) — the message row stays, marked failed by the
    // dispatcher, exactly as the legacy composer behaves.
    const msg = await sendConversationMessage(id, body.trim(), userId ?? 'agent', 'outbound', workspaceId);
    await dispatchOutboundMessage({
      workspaceId,
      conversationId: id,
      messageId: msg.id,
      toEmail: opts.toEmail,
      subject: opts.subject,
      body: body.trim(),
      htmlBody: opts.htmlBody,
      includeSignature: opts.includeSignature === true,
    });
    return msg;
  }

  // The exact inbox path: createMessage validates the channel has a
  // sender first and throws honestly when it does not (SMS without
  // Twilio, unknown channels) — before recording a message that was
  // never sent. Live-chat replies reach the visitor via realtime.
  return createInboxMessage(workspaceId, id, {
    senderType: 'agent',
    senderId: userId ?? null,
    content: body.trim(),
    private: opts.private === true,
  });
}

export async function markUnifiedRead(
  workspaceId: string,
  source: UnifiedSource,
  id: string,
): Promise<void> {
  if (source === 'legacy') {
    await db.conversation.updateMany({
      where: { id, workspaceId },
      data: { unreadCount: 0 },
    });
    return;
  }
  await db.inboxConversation.updateMany({
    where: { id, workspaceId },
    data: { unreadCount: 0 },
  });
}

// Mark unread (Inbox rebuild): flag the thread for follow-up. Sets
// unreadCount to at least 1 without inventing a message count.
export async function markUnifiedUnread(
  workspaceId: string,
  source: UnifiedSource,
  id: string,
): Promise<void> {
  const table = source === 'legacy' ? db.conversation : db.inboxConversation;
  const row = await (table as any).findFirst({
    where: { id, workspaceId },
    select: { unreadCount: true },
  });
  if (!row) throw new UnifiedPatchError(404, 'Conversation not found');
  if ((row.unreadCount ?? 0) < 1) {
    await (table as any).updateMany({ where: { id, workspaceId }, data: { unreadCount: 1 } });
  }
}

export async function getUnifiedUnread(workspaceId: string): Promise<number> {
  const [legacy, live] = await Promise.all([
    db.conversation.aggregate({ where: { workspaceId }, _sum: { unreadCount: true } }),
    db.inboxConversation.aggregate({ where: { workspaceId }, _sum: { unreadCount: true } }),
  ]);
  return (legacy._sum.unreadCount ?? 0) + (live._sum.unreadCount ?? 0);
}

// ── Phase 2 Slice 5: assign / snooze / archive ───────────────────────────
// One PATCH over both stores. Status is an allowlist (the union both
// stores actually use); assignment must name a real workspace member
// (or null to unassign); snoozing requires a future wake time the
// 1-minute resumer will honour. Anything else is a 400 with a reason —
// never a silent no-op or a fake success.
export const UNIFIED_THREAD_STATUSES = ['open', 'snoozed', 'archived', 'resolved'] as const;

export class UnifiedPatchError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface UnifiedThreadPatch {
  assignedUserId?: string | null;
  status?: string;
  snoozedUntil?: string | null;
  // Link/unlink the CRM customer (Unified slice C). The contact must
  // belong to this workspace; null unlinks.
  contactId?: string | null;
  starred?: boolean;
}

export async function patchUnifiedThread(
  workspaceId: string,
  source: UnifiedSource,
  id: string,
  patch: UnifiedThreadPatch,
): Promise<UnifiedThread> {
  const data: Record<string, unknown> = {};

  if (patch.assignedUserId !== undefined) {
    if (patch.assignedUserId !== null) {
      if (typeof patch.assignedUserId !== 'string' || !patch.assignedUserId.trim()) {
        throw new UnifiedPatchError(400, 'assignedUserId must be a member user id or null');
      }
      const member = await db.workspaceMember.findFirst({
        where: { workspaceId, userId: patch.assignedUserId },
        select: { userId: true },
      });
      if (!member) {
        throw new UnifiedPatchError(400, 'assignedUserId is not a member of this workspace');
      }
    }
    data.assignedUserId = patch.assignedUserId;
  }

  if (patch.status !== undefined) {
    if (!(UNIFIED_THREAD_STATUSES as readonly string[]).includes(patch.status)) {
      throw new UnifiedPatchError(
        400,
        `status must be one of: ${UNIFIED_THREAD_STATUSES.join(', ')}`,
      );
    }
    data.status = patch.status;
  }

  if (patch.snoozedUntil !== undefined) {
    if (patch.snoozedUntil === null) {
      data.snoozedUntil = null;
    } else {
      const when = new Date(patch.snoozedUntil);
      if (Number.isNaN(when.getTime())) {
        throw new UnifiedPatchError(400, 'snoozedUntil must be a valid date');
      }
      if (when.getTime() <= Date.now()) {
        throw new UnifiedPatchError(400, 'snoozedUntil must be in the future');
      }
      data.snoozedUntil = when;
      // A wake time without an explicit status means "snooze".
      if (patch.status === undefined) data.status = 'snoozed';
    }
  }

  if (data.status === 'snoozed' && data.snoozedUntil === undefined) {
    throw new UnifiedPatchError(400, 'Snoozing requires snoozedUntil (the wake time)');
  }
  // Leaving snoozed (re-open, archive, resolve) clears the wake time
  // unless a new one was given in the same call.
  if (data.status !== undefined && data.status !== 'snoozed' && patch.snoozedUntil === undefined) {
    data.snoozedUntil = null;
  }

  let contactLink: { contactId: string | null } | null = null;
  if (patch.contactId !== undefined) {
    if (patch.contactId !== null) {
      if (typeof patch.contactId !== 'string' || !patch.contactId.trim()) {
        throw new UnifiedPatchError(400, 'contactId must be a contact id or null');
      }
      const contact = await db.contact.findFirst({
        where: { id: patch.contactId, workspaceId },
        select: { id: true },
      });
      if (!contact) {
        throw new UnifiedPatchError(400, 'contactId is not a contact in this workspace');
      }
    }
    contactLink = { contactId: patch.contactId };
  }

  if (patch.starred !== undefined) {
    if (typeof patch.starred !== 'boolean') throw new UnifiedPatchError(400, 'starred must be a boolean');
    if (source !== 'legacy') throw new UnifiedPatchError(400, 'Starring is only available on email threads');
    data.starred = patch.starred;
  }

  if (Object.keys(data).length === 0 && !contactLink) {
    throw new UnifiedPatchError(400, 'Nothing to update: send assignedUserId, status, snoozedUntil, contactId, and/or starred');
  }

  if (source === 'legacy') {
    const existing = await db.conversation.findFirst({
      where: { id, workspaceId },
      select: { id: true },
    });
    if (!existing) throw new UnifiedPatchError(404, 'Conversation not found');
    const row = await db.conversation.update({
      where: { id },
      data: { ...data, ...(contactLink ? { contactId: contactLink.contactId } : {}) } as any,
      include: {
        contact: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, avatarUrl: true, tagsJson: true } },
        messages: { take: 1, orderBy: { createdAt: 'desc' as const } },
      },
    });
    return toUnifiedLegacy(row);
  }

  const existing = await db.inboxConversation.findFirst({
    where: { id, workspaceId },
    select: { id: true },
  });
  if (!existing) throw new UnifiedPatchError(404, 'Conversation not found');
  const liveData: Record<string, unknown> = { ...data };
  if (contactLink) liveData.crmContactId = contactLink.contactId;
  if (liveData.status === 'resolved') liveData.resolvedAt = new Date();
  if (liveData.status === 'open') liveData.resolvedAt = null;
  const row = await db.inboxConversation.update({
    where: { id },
    data: liveData as any,
    include: {
      inboxChannel: { select: { id: true, name: true, channelType: true } },
      inboxContact: true,
      labels: { include: { label: true } },
    },
  });
  // Mirror the link onto the inbox contact so identity resolution
  // elsewhere (timeline, today queue) sees the same customer.
  if (contactLink && (row as any).inboxContactId) {
    await db.inboxContact.update({
      where: { id: (row as any).inboxContactId },
      data: { crmContactId: contactLink.contactId },
    }).catch(() => null);
    if ((row as any).inboxContact) (row as any).inboxContact.crmContactId = contactLink.contactId;
  }
  return toUnifiedLive(row, new Map());
}

// Workspace members with display names for the assign picker. Names
// come from Clerk (WorkspaceMember rows carry only a userId); when
// Clerk is unavailable (dev bypass) the userId itself is shown —
// never an invented name. Same pattern as Settings → Team.
export async function listUnifiedMembers(
  workspaceId: string,
): Promise<{ userId: string; role: string; displayName: string }[]> {
  const members = await db.workspaceMember.findMany({ where: { workspaceId } });
  const visible = members.filter((m: any) => !m.userId.startsWith('pending_'));
  try {
    const { clerkClient } = await import('@clerk/express');
    const users = await clerkClient.users.getUserList({ userId: visible.map((m: any) => m.userId) });
    const byId = new Map((users.data as any[]).map((u: any) => [u.id, u]));
    return visible.map((m: any) => {
      const u = byId.get(m.userId) as any;
      const name = u
        ? [u.firstName, u.lastName].filter(Boolean).join(' ') || u.emailAddresses?.[0]?.emailAddress
        : null;
      return { userId: m.userId, role: m.role, displayName: name || m.userId };
    });
  } catch {
    return visible.map((m: any) => ({ userId: m.userId, role: m.role, displayName: m.userId }));
  }
}
