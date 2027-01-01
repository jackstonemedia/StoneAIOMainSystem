import { describe, it, expect, vi, beforeEach } from 'vitest';

// Jack, 2027-01-01: "all mail should come through in the inbox, not
// the conversations though." Inbox (default surface) keeps every
// imported email; Conversations (surface=conversations) shows only
// real conversations: contact-linked, emailed-first/replied,
// participant matching an existing contact, or human-promoted
// (starred/assigned). Promotion via Add to contacts (contactId link)
// or a reply (outbound message) moves a thread into Conversations.

const state = vi.hoisted(() => ({
  legacy: [] as any[],
  legacyMessages: [] as any[],
  contacts: [] as any[],
}));

const EMAIL = ['email', 'gmail', 'outlook'];
function isReal(r: any, filters: any) {
  if (!EMAIL.includes(r.channel)) return true;
  if (r.contactId) return true;
  if (state.legacyMessages.some((m) => m.conversationId === r.id && m.direction === 'outbound')) return true;
  if (r.starred || r.assignedUserId) return true;
  if (r.participantEmail && (filters.knownParticipantEmails ?? []).includes(r.participantEmail)) return true;
  return false;
}

const legacyCtl = vi.hoisted(() => ({
  list: vi.fn(async (_ws: string, filters: any = {}) => {
    let rows = state.legacy.filter((r) => r.workspaceId === _ws);
    if (filters.search) {
      const q = filters.search.toLowerCase();
      rows = rows.filter((r) =>
        (r.subject ?? '').toLowerCase().includes(q) ||
        (r.participantEmail ?? '').toLowerCase().includes(q) ||
        (r.contact?.email ?? '').toLowerCase().includes(q));
    }
    if (Array.isArray(filters.statusNotIn)) rows = rows.filter((r) => !filters.statusNotIn.includes(r.status));
    if (filters.realOnly) rows = rows.filter((r) => isReal(r, filters));
    return filters.limit ? rows.slice(0, filters.limit) : rows;
  }),
  count: vi.fn(async (_ws: string, filters: any = {}) =>
    (await legacyCtl.list(_ws, { ...filters, limit: undefined })).length),
  unread: vi.fn(async (_ws: string, filters: any = {}) =>
    (await legacyCtl.list(_ws, { ...filters, limit: undefined }))
      .reduce((s: number, r: any) => s + (r.unreadCount ?? 0), 0)),
}));

const fakeDb = vi.hoisted(() => ({
  contact: {
    findMany: async ({ where }: any) =>
      state.contacts.filter((c) => c.workspaceId === where.workspaceId && c.email),
  },
  conversation: {
    aggregate: async ({ where }: any) => ({
      _sum: { unreadCount: state.legacy.filter((r) => r.workspaceId === where.workspaceId)
        .reduce((s, r) => s + r.unreadCount, 0) },
    }),
  },
  conversationMessage: {
    findMany: async ({ where }: any) =>
      state.legacyMessages.filter((m) =>
        where.conversationId.in.includes(m.conversationId) && m.direction === where.direction),
  },
  inboxConversation: {
    aggregate: async () => ({ _sum: { unreadCount: 0 } }),
  },
  inboxMessage: { findMany: async () => [] },
}));

vi.mock('../../infrastructure/database/client.js', () => ({ db: fakeDb }));
vi.mock('../services/business.service.js', () => ({
  listConversations: legacyCtl.list,
  countConversations: legacyCtl.count,
  sumConversationUnread: legacyCtl.unread,
  sendConversationMessage: vi.fn(),
}));
vi.mock('../services/inbox/inbox-conversation.service.js', () => ({
  listConversations: vi.fn(async () => ({ conversations: [], total: 0 })),
}));
vi.mock('../services/inbox/inbox-message.service.js', () => ({
  createMessage: vi.fn(),
}));
vi.mock('../routes/business.routes.js', () => ({
  dispatchOutboundMessage: vi.fn(),
}));

import { listUnifiedThreads } from '../services/inbox/unified-inbox.service';

const T = (iso: string) => new Date(iso);
function row(partial: any) {
  return {
    workspaceId: 'ws1', channel: 'email', status: 'open', unreadCount: 1,
    subject: 'Hello', lastMessageAt: T('2027-01-01T10:00:00Z'),
    updatedAt: T('2027-01-01T10:00:00Z'), createdAt: T('2027-01-01T09:00:00Z'),
    assignedUserId: null, contactId: null, contact: null, messages: [],
    ...partial,
  };
}

beforeEach(() => {
  state.legacy.length = 0;
  state.legacyMessages.length = 0;
  state.contacts.length = 0;
  state.contacts.push({ id: 'ct_known', workspaceId: 'ws1', email: 'known@example.com' });
  state.legacy.push(
    // Random imported email: unknown sender, inbound only.
    row({ id: 'random', participantName: 'Promo Co', participantEmail: 'promo@random.example', subject: '50% off everything' }),
    // Contact-linked thread.
    row({ id: 'linked', contactId: 'ct_alice', participantEmail: 'alice@example.com',
      contact: { id: 'ct_alice', firstName: 'Alice', lastName: '', email: 'alice@example.com' } }),
    // Emailed first / replied: unlinked but has outbound.
    row({ id: 'sent-first', participantEmail: 'lead@example.com' }),
    // Participant matches an existing contact, not yet linked.
    row({ id: 'known-participant', participantEmail: 'known@example.com' }),
    // Spam-folder mail is never a conversation.
    row({ id: 'spammy', status: 'spam', contactId: 'ct_alice', participantEmail: 'alice@example.com' }),
  );
  state.legacyMessages.push(
    { id: 'm1', conversationId: 'random', direction: 'inbound', body: 'buy now', createdAt: T('2027-01-01T10:00:00Z') },
    { id: 'm2', conversationId: 'sent-first', direction: 'outbound', body: 'hi there', createdAt: T('2027-01-01T10:00:00Z') },
  );
});

describe('Inbox vs Conversations mail split', () => {
  it('Inbox (default) shows all mail including random', async () => {
    const { threads, total } = await listUnifiedThreads('ws1', { folder: 'inbox' });
    const ids = threads.map((t) => t.id);
    expect(ids).toContain('random');
    expect(ids).toContain('linked');
    expect(total).toBeGreaterThanOrEqual(4);
  });

  it('Conversations hides random mail, keeps real threads', async () => {
    const { threads, total, unreadTotal } = await listUnifiedThreads('ws1', { surface: 'conversations' });
    const ids = threads.map((t) => t.id).sort();
    expect(ids).toEqual(['known-participant', 'linked', 'sent-first']);
    expect(total).toBe(3);
    expect(unreadTotal).toBe(3); // random + spam unread excluded
  });

  it('Conversations search respects the same rule', async () => {
    const { threads } = await listUnifiedThreads('ws1', { surface: 'conversations', q: '50% off' });
    expect(threads).toEqual([]);
    const inbox = await listUnifiedThreads('ws1', { q: '50% off' });
    expect(inbox.threads.map((t) => t.id)).toContain('random');
  });

  it('promotion moves a thread into Conversations (Add to contacts link, then reply)', async () => {
    const random = state.legacy.find((r) => r.id === 'random');
    random.contactId = 'ct_promo'; // Add to contacts
    let ids = (await listUnifiedThreads('ws1', { surface: 'conversations' })).threads.map((t) => t.id);
    expect(ids).toContain('random');

    random.contactId = null;
    state.legacyMessages.push({ id: 'm3', conversationId: 'random', direction: 'outbound', body: 're:', createdAt: T('2027-01-01T11:00:00Z') });
    ids = (await listUnifiedThreads('ws1', { surface: 'conversations' })).threads.map((t) => t.id);
    expect(ids).toContain('random');
  });
});
