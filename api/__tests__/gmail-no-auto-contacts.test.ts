/** No auto-contacts from email (Jack, 2027-01-01: "my contacts are
 *  randomly being populated by like random emails I receive").
 *  Unknown senders import into Conversations exactly as before but
 *  create ZERO contacts; existing contacts still match/link; the
 *  sender identity lives on the thread for manual Add-to-contacts. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const h = vi.hoisted(() => {
  const state: any = {
    conn: null as any,
    messages: new Map<string, any>(),
    storedExternalIds: new Set<string>(),
    createdMessages: [] as any[],
    createdConversations: [] as any[],
    contacts: [] as any[],
    historyIds: [] as string[],
  };
  const gmailClient = {
    users: {
      getProfile: vi.fn(async () => ({ data: { historyId: '9999', emailAddress: 'jack@example.com' } })),
      messages: {
        list: vi.fn(async () => ({ data: { messages: [...state.messages.keys()].map(id => ({ id })), nextPageToken: undefined } })),
        get: vi.fn(async ({ id }: any) => ({ data: state.messages.get(id) })),
      },
      history: {
        list: vi.fn(async () => ({
          data: { history: state.historyIds.map(id => ({ messagesAdded: [{ message: { id } }] })), historyId: '10000' },
        })),
      },
    },
  };
  const db = {
    channelConnection: {
      findUnique: vi.fn(async () => state.conn),
      update: vi.fn(async ({ data }: any) => { Object.assign(state.conn, data); return state.conn; }),
      updateMany: vi.fn(async ({ data }: any) => { Object.assign(state.conn, data); return { count: 1 }; }),
    },
    conversationMessage: {
      findFirst: vi.fn(async ({ where }: any) =>
        where.externalId && state.storedExternalIds.has(where.externalId) ? { id: 'existing' } : null),
      create: vi.fn(async ({ data }: any) => {
        state.storedExternalIds.add(data.externalId);
        state.createdMessages.push(data);
        return { id: `m_${data.externalId}`, ...data };
      }),
    },
    conversation: {
      findFirst: vi.fn(async ({ where }: any) =>
        state.createdConversations.find((c: any) => c.externalId === where.externalId) ?? null),
      create: vi.fn(async ({ data }: any) => {
        const c = { id: `conv_${state.createdConversations.length + 1}`, ...data };
        state.createdConversations.push(c);
        return c;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const c = state.createdConversations.find((x: any) => x.id === where.id);
        if (c) Object.assign(c, data);
        return c ?? {};
      }),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    contact: {
      findFirst: vi.fn(async ({ where }: any) =>
        state.contacts.find((c: any) => c.workspaceId === where.workspaceId && c.email === where.email) ?? null),
      create: vi.fn(async ({ data }: any) => {
        const c = { id: `contact_${state.contacts.length + 1}`, ...data };
        state.contacts.push(c);
        return c;
      }),
    },
    contactEvent: { findFirst: vi.fn(async () => null) },
    campaignRecipient: { findFirst: vi.fn(async () => null) },
  };
  return { state, gmailClient, db };
});

vi.mock('../../infrastructure/database/client.js', () => ({ db: h.db }));
vi.mock('../services/channels/encryption.js', () => ({
  encryptJson: (v: any) => JSON.stringify(v),
  decryptJson: (v: string) => JSON.parse(v),
}));
vi.mock('../services/channels/realtime.service.js', () => ({ publishConversationEvent: vi.fn(async () => {}) }));
vi.mock('../services/notifications/producers.service.js', () => ({ notifyInboxReply: vi.fn(async () => {}) }));
vi.mock('../services/email-marketing/stop-on-reply.service.js', () => ({ handleInboundLeadReply: vi.fn(async () => {}) }));
vi.mock('../services/channels/auto-reply.service.js', () => ({ maybeSendAutoReply: vi.fn(async () => {}) }));
vi.mock('googleapis', () => ({
  google: {
    auth: { OAuth2: class { setCredentials() {} on() {} generateAuthUrl() { return 'https://accounts.google.com/x'; } } },
    gmail: () => h.gmailClient,
  },
}));

import { fetchGmailHistory } from '../services/channels/gmail.service.js';

function msg(id: string, from: string, labels = ['INBOX', 'UNREAD']) {
  return {
    id, threadId: `thread_${id}`, labelIds: labels,
    payload: {
      mimeType: 'text/plain',
      headers: [
        { name: 'From', value: from },
        { name: 'Subject', value: `Subject ${id}` },
        { name: 'Date', value: new Date().toUTCString() },
      ],
      body: { data: Buffer.from(`Body ${id}`).toString('base64url') },
    },
  };
}

beforeEach(() => {
  h.state.conn = {
    id: 'conn_1', workspaceId: 'ws_1', userId: 'user_1', provider: 'gmail',
    email: 'jack@example.com', credentialsJson: JSON.stringify({ access_token: 'a', refresh_token: 'r' }),
    gmailHistoryId: '1234', gmailBackfillCompletedAt: new Date(), gmailBackfillImported: 0,
    gmailSyncStatus: null, gmailSyncError: null, allowColdInbound: true, filteredColdCount: 0,
  };
  h.state.messages = new Map();
  h.state.storedExternalIds = new Set();
  h.state.createdMessages = [];
  h.state.createdConversations = [];
  h.state.contacts = [];
  h.state.historyIds = [];
  vi.clearAllMocks();
});

describe('no auto-contacts from email', () => {
  it('unknown sender imports conversation + message, creates zero contacts', async () => {
    h.state.messages.set('m1', msg('m1', 'Random Person <random@nowhere.example>'));
    h.state.historyIds = ['m1'];
    const summary = await fetchGmailHistory('conn_1');
    expect(summary).toMatchObject({ imported: 1 });
    expect(h.state.createdMessages).toHaveLength(1);
    expect(h.db.contact.create).not.toHaveBeenCalled();
    expect(h.state.contacts).toHaveLength(0);
    const convo = h.state.createdConversations[0];
    expect(convo.contactId).toBeNull();
    expect(convo.participantName).toBe('Random Person');
    expect(convo.participantEmail).toBe('random@nowhere.example');
  });

  it('existing contact still matches and links, no new contact', async () => {
    h.state.contacts.push({ id: 'c_known', workspaceId: 'ws_1', email: 'known@shop.com', firstName: 'Known', lastName: 'Customer' });
    h.state.messages.set('m2', msg('m2', 'Known Customer <known@shop.com>'));
    h.state.historyIds = ['m2'];
    await fetchGmailHistory('conn_1');
    expect(h.db.contact.create).not.toHaveBeenCalled();
    expect(h.state.createdConversations[0].contactId).toBe('c_known');
  });

  it('reply/compose paths link existing only (no contact.create in business routes)', () => {
    const routes = readFileSync(join(process.cwd(), 'api/routes/business.routes.ts'), 'utf8');
    expect(routes).not.toContain('db.contact.create');
    const gmail = readFileSync(join(process.cwd(), 'api/services/channels/gmail.service.ts'), 'utf8');
    expect(gmail).not.toContain('db.contact.create');
  });

  it('manual Add to contacts is offered on unlinked threads', () => {
    const ui = readFileSync(join(process.cwd(), 'src/pages/conversations/components/UnifiedInbox.tsx'), 'utf8');
    expect(ui).toContain('Add to contacts');
    expect(ui).toContain('!thread.contactId && thread.contactEmail');
    // The profile panel create+link form it opens (prefilled from
    // participant identity via contactLabel/contactEmail).
    const panel = readFileSync(join(process.cwd(), 'src/pages/conversations/components/InboxContextPanel.tsx'), 'utf8');
    expect(panel).toContain('Create and link');
  });
});
