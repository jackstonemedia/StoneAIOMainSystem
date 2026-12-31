/** Gmail sync reliability (Jack, 2026-12-31: "still not showing all
 *  my emails"): a backfill killed mid-run by a deploy must not block
 *  sync forever, live polling must proceed behind a held claim, and
 *  the per-run cap must continue instead of silently truncating. */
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
    createdContacts: [] as any[],
    listCalls: [] as any[],
    historyIds: [] as string[],
    listGate: null as null | Promise<void>,
  };

  function matchWhere(row: any, where: any): boolean {
    for (const [k, v] of Object.entries(where ?? {})) {
      if (k === 'OR') {
        if (!(v as any[]).some((w) => matchWhere(row, w))) return false;
      } else if (v === null) {
        if (row[k] != null) return false;
      } else if (v && typeof v === 'object' && !(v instanceof Date)) {
        if ('not' in (v as any) && row[k] === (v as any).not) return false;
        if ('lt' in (v as any) && !(row[k] && new Date(row[k]) < (v as any).lt)) return false;
      } else if (row[k] !== v) return false;
    }
    return true;
  }
  function applyData(row: any, data: any) {
    for (const [k, v] of Object.entries(data)) {
      row[k] = v && typeof v === 'object' && 'increment' in (v as any)
        ? (row[k] ?? 0) + (v as any).increment
        : v;
    }
  }

  const gmailClient = {
    users: {
      getProfile: vi.fn(async () => ({ data: { historyId: '9999', emailAddress: 'jack@example.com' } })),
      messages: {
        list: vi.fn(async (args: any) => {
          state.listCalls.push(args);
          if (state.listGate) await state.listGate;
          const before = /before:(\d+)/.exec(args.q ?? '');
          let all = [...state.messages.values()]
            .sort((a, b) => Number(b.internalDate) - Number(a.internalDate));
          if (before) all = all.filter((m) => Number(m.internalDate) < Number(before[1]) * 1000);
          const offset = args.pageToken ? Number(args.pageToken) : 0;
          const page = all.slice(offset, offset + (args.maxResults ?? 100));
          const next = offset + page.length;
          return {
            data: {
              messages: page.map((m) => ({ id: m.id, threadId: m.threadId })),
              nextPageToken: next < all.length ? String(next) : undefined,
            },
          };
        }),
        get: vi.fn(async ({ id }: any) => ({ data: state.messages.get(id) })),
      },
      history: {
        list: vi.fn(async () => ({
          data: {
            history: state.historyIds.map((id) => ({ messagesAdded: [{ message: { id } }] })),
            historyId: '10000',
          },
        })),
      },
    },
  };
  const db = {
    channelConnection: {
      findUnique: vi.fn(async () => state.conn),
      findMany: vi.fn(async () => [state.conn]),
      update: vi.fn(async ({ data }: any) => { applyData(state.conn, data); return state.conn; }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        if (!matchWhere(state.conn, where)) return { count: 0 };
        applyData(state.conn, data);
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
    },
    contact: {
      findFirst: vi.fn(async ({ where }: any) =>
        state.createdContacts.find((c: any) => c.email === where.email) ?? null),
      create: vi.fn(async ({ data }: any) => {
        const c = { id: `contact_${data.email}`, ...data };
        state.createdContacts.push(c);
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
vi.mock('../services/email-marketing/gmail-bounce.service.js', () => ({
  scanBounceNotifications: vi.fn(async () => {}),
}));
vi.mock('googleapis', () => ({
  google: {
    auth: { OAuth2: class { setCredentials() {} on() {} generateAuthUrl() { return 'https://accounts.google.com/x'; } } },
    gmail: () => h.gmailClient,
  },
}));

import {
  backfillGmailInbox, fetchGmailHistory, resetStaleGmailSyncClaims,
  GMAIL_BACKFILL_CAP, GMAIL_BACKFILL_DAYS, GMAIL_SYNC_CLAIM_STALE_MS,
} from '../services/channels/gmail.service.js';
import { pollAllGmailAccounts } from '../services/channels/gmail-poller.js';

const DAY = 86_400_000;
function msg(id: string, daysAgo: number, from = 'Customer <customer@shop.com>') {
  const when = Date.now() - daysAgo * DAY;
  return {
    id, threadId: `thread_${id}`, labelIds: ['INBOX'],
    internalDate: String(when),
    payload: {
      mimeType: 'text/plain',
      headers: [
        { name: 'From', value: from },
        { name: 'Subject', value: `Subject ${id}` },
        { name: 'Date', value: new Date(when).toUTCString() },
      ],
      body: { data: Buffer.from(`Body ${id}`).toString('base64url') },
    },
  };
}

beforeEach(() => {
  h.state.conn = {
    id: 'conn_1', workspaceId: 'ws_1', userId: 'user_1', provider: 'gmail', isActive: true,
    email: 'jack@example.com', credentialsJson: JSON.stringify({ access_token: 'a', refresh_token: 'r' }),
    gmailHistoryId: '1234', gmailBackfillCompletedAt: null, gmailBackfillImported: 0,
    gmailBackfillMoreAvailable: false, gmailBackfillCursorAt: null,
    gmailSyncStatus: null, gmailSyncError: null, gmailSyncStartedAt: null,
    allowColdInbound: true, filteredColdCount: 0,
  };
  h.state.messages = new Map([['m1', msg('m1', 1)]]);
  h.state.storedExternalIds = new Set();
  h.state.createdMessages = [];
  h.state.createdConversations = [];
  h.state.createdContacts = [];
  h.state.listCalls = [];
  h.state.historyIds = [];
  h.state.listGate = null;
});

describe('Gmail sync reliability', () => {
  it('bound is stated in constants: 90 days, 2,000 per run, 10-min claim', () => {
    expect(GMAIL_BACKFILL_DAYS).toBe(90);
    expect(GMAIL_BACKFILL_CAP).toBe(2000);
    expect(GMAIL_SYNC_CLAIM_STALE_MS).toBe(10 * 60 * 1000);
  });

  it('stale claim (killed mid-backfill) is reclaimable', async () => {
    h.state.conn.gmailSyncStatus = 'syncing';
    h.state.conn.gmailSyncStartedAt = new Date(Date.now() - 11 * 60 * 1000);
    const summary = await backfillGmailInbox('conn_1');
    expect(summary).toMatchObject({ imported: 1, backfilled: true });
    expect(h.state.conn.gmailSyncStatus).toBe('idle');
    expect(h.state.conn.gmailSyncStartedAt).toBeNull();
    expect(h.state.conn.gmailBackfillCompletedAt).toBeInstanceOf(Date);
  });

  it('legacy stuck claim (syncing, no timestamp) is reclaimable', async () => {
    h.state.conn.gmailSyncStatus = 'syncing';
    h.state.conn.gmailSyncStartedAt = null;
    const summary = await backfillGmailInbox('conn_1');
    expect(summary.backfilled).toBe(true);
    expect(summary.imported).toBe(1);
  });

  it('resetStaleGmailSyncClaims resets dead claims, leaves fresh ones', async () => {
    h.state.conn.gmailSyncStatus = 'syncing';
    h.state.conn.gmailSyncStartedAt = new Date(Date.now() - 60 * 1000);
    expect(await resetStaleGmailSyncClaims()).toBe(0);
    expect(h.state.conn.gmailSyncStatus).toBe('syncing');
    h.state.conn.gmailSyncStartedAt = new Date(Date.now() - 11 * 60 * 1000);
    expect(await resetStaleGmailSyncClaims()).toBe(1);
    expect(h.state.conn.gmailSyncStatus).toBe('idle');
  });

  it('fresh claim held: backfill reports syncing, live poll still imports new mail', async () => {
    h.state.conn.gmailSyncStatus = 'syncing';
    h.state.conn.gmailSyncStartedAt = new Date();
    h.state.messages.set('new1', msg('new1', 0));
    h.state.historyIds = ['new1'];

    const direct = await backfillGmailInbox('conn_1');
    expect(direct).toMatchObject({ backfilled: false, syncing: true, imported: 0 });
    expect(h.state.listCalls).toHaveLength(0);

    const summary = await fetchGmailHistory('conn_1');
    expect(summary.syncing).toBe(true);
    expect(summary.imported).toBe(1);
    expect(h.state.createdMessages.map((m: any) => m.externalId)).toEqual(['new1']);
    // Poll must not clobber the live backfill claim.
    expect(h.state.conn.gmailSyncStatus).toBe('syncing');
    expect(h.state.conn.gmailHistoryId).toBe('10000');
  });

  it('cap continuation imports the next older chunk, no silent truncation, no dupes', async () => {
    h.state.messages = new Map([
      ['a', msg('a', 1)], ['b', msg('b', 2)], ['c', msg('c', 3)],
      ['d', msg('d', 4)], ['e', msg('e', 5)],
    ]);

    const run1 = await backfillGmailInbox('conn_1', { cap: 2 });
    expect(run1).toMatchObject({ imported: 2, backfilled: true, moreAvailable: true });
    expect(h.state.conn.gmailBackfillCompletedAt).toBeNull();
    expect(h.state.conn.gmailBackfillMoreAvailable).toBe(true);
    expect(h.state.conn.gmailBackfillCursorAt).toBeInstanceOf(Date);

    // Keep syncing (poller does this every 2 min; Sync now on demand)
    // until the window is exhausted. The boundary second re-lists one
    // duplicate per chunk, so chunks make progress but may import
    // cap-1 new messages — never zero, never a silent stop.
    let totalImported = run1.imported;
    let runs = 1;
    let last = run1;
    while (last.moreAvailable && runs < 8) {
      last = await backfillGmailInbox('conn_1', { cap: 2 });
      expect(h.state.listCalls.at(-1).q).toContain('before:');
      totalImported += last.imported;
      runs++;
    }
    expect(last.moreAvailable).toBe(false);
    expect(totalImported).toBe(5);
    expect(h.state.conn.gmailBackfillCompletedAt).toBeInstanceOf(Date);
    expect(h.state.conn.gmailBackfillMoreAvailable).toBe(false);
    expect(h.state.conn.gmailBackfillCursorAt).toBeNull();

    const ids = h.state.createdMessages.map((m: any) => m.externalId).sort();
    expect(ids).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(h.state.conn.gmailBackfillImported).toBe(5);
  });

  it('poller overlap guard: second call skips while first is in flight', async () => {
    let release!: () => void;
    h.state.listGate = new Promise<void>((r) => { release = r; });
    const first = pollAllGmailAccounts();
    // Let the first poll reach the gated list call.
    await vi.waitFor(() => expect(h.state.listCalls.length).toBeGreaterThan(0));
    await expect(pollAllGmailAccounts()).resolves.toBe(false);
    release();
    await expect(first).resolves.toBe(true);
    expect(h.state.createdMessages.map((m: any) => m.externalId)).toEqual(['m1']);
  });

  it('server wires a boot run + disabled log; migration unsticks + adds columns', () => {
    const server = readFileSync(join(process.cwd(), 'server.ts'), 'utf8');
    expect(server).toContain('[Gmail Poller] Boot run starting');
    expect(server).toContain('Gmail poller: disabled (GMAIL_CLIENT_ID not set)');
    expect(server).toContain("cron.schedule('*/2 * * * *'");
    const sql = readFileSync(
      join(process.cwd(), 'prisma/migrations/20261231140000_gmail_sync_reliability/migration.sql'), 'utf8');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "gmail_sync_started_at"');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "gmail_backfill_more_available"');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "gmail_backfill_cursor_at"');
    expect(sql).toMatch(/SET "gmail_sync_status" = 'idle'[\s\S]*"gmail_backfill_completed_at" = NULL/);
    const schema = readFileSync(join(process.cwd(), 'prisma/schema.prisma'), 'utf8');
    expect(schema).toMatch(/gmailSyncStartedAt\s+DateTime\?/);
    expect(schema).toMatch(/gmailBackfillMoreAvailable\s+Boolean/);
  });
});
