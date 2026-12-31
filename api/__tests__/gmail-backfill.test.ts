/** Gmail backfill: a freshly connected (or previously connected but
 *  never backfilled) mailbox must populate with recent existing mail —
 *  cold human mail included, promo/list/automated excluded, deduped,
 *  idempotent. Regression for "none of my emails are populating". */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => {
  const state: any = {
    conn: null as any,
    messages: new Map<string, any>(),
    storedExternalIds: new Set<string>(),
    createdMessages: [] as any[],
    createdConversations: [] as any[],
    listCalls: [] as any[],
  };
  const gmailClient = {
    users: {
      getProfile: vi.fn(async () => ({ data: { historyId: '9999', emailAddress: 'jack@example.com' } })),
      messages: {
        list: vi.fn(async (args: any) => {
          state.listCalls.push(args);
          return { data: { messages: [...state.messages.keys()].map(id => ({ id })), nextPageToken: undefined } };
        }),
        get: vi.fn(async ({ id }: any) => ({ data: state.messages.get(id) })),
      },
      history: { list: vi.fn(async () => ({ data: { history: [], historyId: '9999' } })) },
    },
  };
  const db = {
    channelConnection: {
      findUnique: vi.fn(async () => state.conn),
      update: vi.fn(async ({ data }: any) => { Object.assign(state.conn, data); return state.conn; }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        if (where.gmailBackfillCompletedAt === null && state.conn.gmailBackfillCompletedAt) return { count: 0 };
        if (state.conn.gmailSyncStatus === 'syncing') return { count: 0 };
        Object.assign(state.conn, data);
        return { count: 1 };
      }),
    },
    conversationMessage: {
      findFirst: vi.fn(async ({ where }: any) =>
        state.storedExternalIds.has(where.externalId) ? { id: 'existing' } : null),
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
      update: vi.fn(async () => ({})),
    },
    contact: {
      findFirst: vi.fn(async () => null),
      create: vi.fn(async ({ data }: any) => ({ id: `contact_${data.email}`, ...data })),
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
vi.mock('googleapis', () => ({
  google: {
    auth: { OAuth2: class { setCredentials() {} on() {} generateAuthUrl() { return 'https://accounts.google.com/x'; } } },
    gmail: () => h.gmailClient,
  },
}));

import { backfillGmailInbox, fetchGmailHistory } from '../services/channels/gmail.service.js';

function msg(id: string, from: string, labels: string[], extraHeaders: any[] = []) {
  return {
    id, threadId: `thread_${id}`, labelIds: labels,
    payload: {
      mimeType: 'text/plain',
      headers: [
        { name: 'From', value: from },
        { name: 'Subject', value: `Subject ${id}` },
        { name: 'Date', value: new Date().toUTCString() },
        ...extraHeaders,
      ],
      body: { data: Buffer.from(`Body ${id}`).toString('base64url') },
    },
  };
}

beforeEach(() => {
  h.state.conn = {
    id: 'conn_1', workspaceId: 'ws_1', userId: 'user_1', provider: 'gmail',
    email: 'jack@example.com', credentialsJson: JSON.stringify({ access_token: 'a', refresh_token: 'r' }),
    gmailHistoryId: '1234', gmailBackfillCompletedAt: null, gmailBackfillImported: 0,
    gmailSyncStatus: null, gmailSyncError: null, allowColdInbound: false,
    filteredColdCount: 0,
  };
  h.state.messages = new Map([
    ['cold1', msg('cold1', 'Customer <customer@shop.com>', ['INBOX', 'UNREAD'])],
    ['promo1', msg('promo1', 'Deals <deals@shop.com>', ['INBOX', 'CATEGORY_PROMOTIONS'])],
    ['list1', msg('list1', 'News <news@shop.com>', ['INBOX'], [{ name: 'List-Unsubscribe', value: '<https://x>' }])],
    ['auto1', msg('auto1', 'noreply@service.com', ['INBOX'])],
    ['dup1', msg('dup1', 'Friend <friend@shop.com>', ['INBOX'])],
  ]);
  h.state.storedExternalIds = new Set(['dup1']);
  h.state.createdMessages = [];
  h.state.createdConversations = [];
  h.state.listCalls = [];
});

describe('Gmail backfill', () => {
  it('imports cold human mail, filters promo/list/automated, dedupes, sets baseline+marker', async () => {
    const summary = await backfillGmailInbox('conn_1');
    expect(summary).toMatchObject({ imported: 1, duplicates: 1, filtered: 3, backfilled: true });
    expect(h.state.createdMessages.map((m: any) => m.externalId)).toEqual(['cold1']);
    expect(h.state.conn.gmailBackfillCompletedAt).toBeInstanceOf(Date);
    expect(h.state.conn.gmailHistoryId).toBe('9999');
    expect(h.state.conn.gmailSyncStatus).toBe('idle');
    expect(h.state.listCalls[0].q).toContain('newer_than:90d');
    expect(h.state.listCalls[0].maxResults).toBeLessThanOrEqual(100);
  });

  it('is idempotent: second run is a no-op once completed', async () => {
    await backfillGmailInbox('conn_1');
    const again = await backfillGmailInbox('conn_1');
    expect(again).toMatchObject({ imported: 0, backfilled: false });
    expect(h.state.createdMessages).toHaveLength(1);
  });

  it('already-connected mailbox (baseline set, never backfilled) backfills via poller path', async () => {
    const summary = await fetchGmailHistory('conn_1');
    expect(summary.backfilled).toBe(true);
    expect(summary.imported).toBe(1);
  });

  it('failure records sync error and leaves marker unset for retry', async () => {
    h.gmailClient.users.messages.list.mockRejectedValueOnce(new Error('quota exceeded'));
    await expect(backfillGmailInbox('conn_1')).rejects.toThrow('quota exceeded');
    expect(h.state.conn.gmailSyncStatus).toBe('error');
    expect(h.state.conn.gmailSyncError).toContain('quota exceeded');
    expect(h.state.conn.gmailBackfillCompletedAt).toBeNull();
  });
});
