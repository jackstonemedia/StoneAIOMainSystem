/** Gmail all-mail (Jack, 2026-12-31: "all mail comes through for
 *  now"): allowColdInbound defaults ON for new + existing connections;
 *  while on, poll and backfill import everything in INBOX; since
 *  2027-01-01 folder sync also imports SENT/STARRED/DRAFT/SPAM/TRASH
 *  into their folders. Toggle off restores inbox filtering. The
 *  migration clears the backfill marker so previously filtered mail
 *  re-scans in, deduped. */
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
    listCalls: [] as any[],
    historyIds: [] as string[],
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
      history: {
        list: vi.fn(async () => ({
          data: {
            history: state.historyIds.map(id => ({ messagesAdded: [{ message: { id } }] })),
            historyId: '10000',
          },
        })),
      },
    },
  };
  const db = {
    channelConnection: {
      findUnique: vi.fn(async () => state.conn),
      update: vi.fn(async ({ data }: any) => {
        for (const [k, v] of Object.entries(data)) {
          state.conn[k] = v && typeof v === 'object' && 'increment' in (v as any)
            ? (state.conn[k] ?? 0) + (v as any).increment
            : v;
        }
        return state.conn;
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        if (where.gmailBackfillCompletedAt === null && state.conn.gmailBackfillCompletedAt) return { count: 0 };
        if (state.conn.gmailSyncStatus === 'syncing') return { count: 0 };
        Object.assign(state.conn, data);
        return { count: 1 };
      }),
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
      update: vi.fn(async () => ({})),
      updateMany: vi.fn(async () => ({ count: 1 })),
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
vi.mock('../services/channels/realtime.service.js', () => ({
  publishConversationEvent: vi.fn(async () => {}),
}));
vi.mock('../services/notifications/producers.service.js', () => ({
  notifyInboxReply: vi.fn(async () => {}),
}));
vi.mock('../services/email-marketing/stop-on-reply.service.js', () => ({
  handleInboundLeadReply: vi.fn(async () => {}),
}));
vi.mock('../services/channels/auto-reply.service.js', () => ({
  maybeSendAutoReply: vi.fn(async () => {}),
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

function allMailMessages() {
  return new Map([
    ['cold1', msg('cold1', 'Customer <customer@shop.com>', ['INBOX', 'UNREAD'])],
    ['promo1', msg('promo1', 'Deals <deals@shop.com>', ['INBOX', 'CATEGORY_PROMOTIONS'])],
    ['social1', msg('social1', 'Net <notify@social.example>', ['INBOX', 'CATEGORY_SOCIAL'])],
    ['updates1', msg('updates1', 'Alerts <alerts@bank.example>', ['INBOX', 'CATEGORY_UPDATES'])],
    ['forums1', msg('forums1', 'Group <group@forum.example>', ['INBOX', 'CATEGORY_FORUMS'])],
    ['list1', msg('list1', 'News <news@shop.com>', ['INBOX'], [{ name: 'List-Unsubscribe', value: '<https://x>' }])],
    ['auto1', msg('auto1', 'noreply@service.com', ['INBOX'])],
    ['bot1', msg('bot1', 'notifications@github.com', ['INBOX'])],
    ['spam1', msg('spam1', 'Spam <spam@bad.example>', ['SPAM'])],
    ['trash1', msg('trash1', 'Trash <trash@bad.example>', ['TRASH'])],
    ['sent1', msg('sent1', 'Jack <jack@example.com>', ['SENT'], [{ name: 'To', value: 'Customer <customer@shop.com>' }])],
    ['star1', msg('star1', 'Customer <customer@shop.com>', ['INBOX', 'STARRED'])],
    ['draft1', msg('draft1', 'Jack <jack@example.com>', ['DRAFT'], [{ name: 'To', value: 'Customer <customer@shop.com>' }])],
  ]);
}

beforeEach(() => {
  h.state.conn = {
    id: 'conn_1', workspaceId: 'ws_1', userId: 'user_1', provider: 'gmail',
    email: 'jack@example.com', credentialsJson: JSON.stringify({ access_token: 'a', refresh_token: 'r' }),
    gmailHistoryId: '1234', gmailBackfillCompletedAt: null, gmailBackfillImported: 0,
    gmailSyncStatus: null, gmailSyncError: null, allowColdInbound: true,
    filteredColdCount: 0,
  };
  h.state.messages = allMailMessages();
  h.state.storedExternalIds = new Set();
  h.state.createdMessages = [];
  h.state.createdConversations = [];
  h.state.listCalls = [];
  h.state.historyIds = [];
});

describe('Gmail all-mail default', () => {
  it('schema default is on and migration flips existing + resets backfill marker', () => {
    const schema = readFileSync(join(process.cwd(), 'prisma/schema.prisma'), 'utf8');
    expect(schema).toMatch(/allowColdInbound\s+Boolean\s+@default\(true\)/);
    const sql = readFileSync(
      join(process.cwd(), 'prisma/migrations/20261231130000_gmail_all_mail/migration.sql'), 'utf8');
    expect(sql).toContain('ALTER COLUMN "allow_cold_inbound" SET DEFAULT true');
    expect(sql).toMatch(/UPDATE "channel_connections"[\s\S]*SET "allow_cold_inbound" = true/);
    expect(sql).toMatch(/SET "gmail_backfill_completed_at" = NULL/);
  });

  it('backfill imports inbox mail plus sent/starred/draft/spam/trash folders', async () => {
    const summary = await backfillGmailInbox('conn_1');
    expect(summary).toMatchObject({ imported: 13, duplicates: 0, filtered: 0, backfilled: true });
    const ids = h.state.createdMessages.map((m: any) => m.externalId).sort();
    expect(ids).toEqual(['auto1', 'bot1', 'cold1', 'draft1', 'forums1', 'list1', 'promo1', 'sent1', 'social1', 'spam1', 'star1', 'trash1', 'updates1']);
    const byExternal = Object.fromEntries(h.state.createdConversations.map((c: any) => [c.externalId, c]));
    expect(byExternal['thread_spam1'].status).toBe('spam');
    expect(byExternal['thread_trash1'].status).toBe('trash');
    expect(byExternal['thread_draft1'].status).toBe('draft');
    expect(byExternal['thread_star1'].starred).toBe(true);
    const sentMsg = h.state.createdMessages.find((m: any) => m.externalId === 'sent1');
    expect(sentMsg.direction).toBe('outbound');
    // Whole-INBOX listing: no category exclusions in all-mail mode.
    expect(h.state.listCalls[0].q).toContain('in:anywhere newer_than:90d');
    expect(h.state.listCalls[0].q).not.toContain('category:');
  });

  it('live poll imports inbox mail plus spam/sent into their folders', async () => {
    h.state.conn.gmailBackfillCompletedAt = new Date();
    h.state.historyIds = ['cold1', 'promo1', 'auto1', 'spam1', 'sent1'];
    const summary = await fetchGmailHistory('conn_1');
    expect(summary).toMatchObject({ imported: 5, filtered: 0 });
    expect(h.state.createdMessages.map((m: any) => m.externalId).sort())
      .toEqual(['auto1', 'cold1', 'promo1', 'sent1', 'spam1']);
    expect(h.state.conn.filteredColdCount).toBe(0);
  });

  it('toggle off restores filtering: cold + promo filtered and counted', async () => {
    h.state.conn.allowColdInbound = false;
    h.state.conn.gmailBackfillCompletedAt = new Date();
    h.state.historyIds = ['cold1', 'promo1', 'auto1'];
    const summary = await fetchGmailHistory('conn_1');
    expect(summary).toMatchObject({ imported: 0, filtered: 3 });
    expect(h.state.createdMessages).toHaveLength(0);
    expect(h.state.conn.filteredColdCount).toBeGreaterThan(0);
  });

  it('re-scan after marker reset imports previously filtered mail, dedupes the rest', async () => {
    // First backfill under old filtering imported only cold1.
    h.state.storedExternalIds = new Set(['cold1']);
    h.state.conn.gmailBackfillCompletedAt = new Date();
    // Migration clears the marker; next poll re-scans.
    h.state.conn.gmailBackfillCompletedAt = null;
    const summary = await fetchGmailHistory('conn_1');
    expect(summary.backfilled).toBe(true);
    expect(summary.duplicates).toBe(1);
    expect(summary.imported).toBe(12);
    const ids = h.state.createdMessages.map((m: any) => m.externalId);
    expect(ids).not.toContain('cold1');
    expect(new Set(ids).size).toBe(ids.length);
    expect(h.state.conn.gmailBackfillCompletedAt).toBeInstanceOf(Date);
  });
});
