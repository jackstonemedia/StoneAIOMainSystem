/**
 * Website widget — Tier 1 Fix 2.
 * The shipped widget (public/widget/v1/app.html) and the widget routes
 * disagreed on everything: the widget posted { contact: { name, email } }
 * while the route wanted { contactId }; it sent `Authorization: Bearer
 * <contactId>` while the middleware only reads `x-inbox-token` (header) or
 * `inboxToken` (query); it opened an SSE stream at /api/widget/sse, a route
 * that does not exist; and it reversed the message list the server already
 * returns oldest-first. These tests pin the corrected contract.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import http from 'node:http';

const stores = vi.hoisted(() => ({
  channels: new Map<string, any>(),
  contacts: new Map<string, any>(),
  conversations: new Map<string, any>(),
  messages: [] as any[],
  seqs: new Map<string, any>(),
  crmContacts: new Map<string, any>(),
  captureEvents: [] as any[],
  tasks: [] as any[],
  notifications: [] as any[],
}));

vi.mock('../../infrastructure/database/client.js', () => {
  const tx = {
    inboxDisplayIdSequence: {
      upsert: vi.fn(async ({ where }: any) => {
        const cur = stores.seqs.get(where.workspaceId) ?? { workspaceId: where.workspaceId, lastId: 0 };
        cur.lastId += 1;
        stores.seqs.set(where.workspaceId, cur);
        return cur;
      }),
    },
    inboxChannelAgent: { findMany: vi.fn(async () => []) },
    inboxConversation: {
      create: vi.fn(async ({ data }: any) => {
        const row = {
          id: `conv_${stores.conversations.size + 1}`,
          status: 'open',
          unreadCount: 0,
          lastActivityAt: new Date(),
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        stores.conversations.set(row.id, row);
        return row;
      }),
    },
  };
  return {
    db: {
      $transaction: vi.fn(async (fn: any) => fn(tx)),
      inboxChannel: {
        findUnique: vi.fn(async ({ where }: any) => stores.channels.get(where.embedToken) ?? null),
        findFirst: vi.fn(async ({ where }: any) =>
          [...stores.channels.values()].find((c) => c.id === where.id && c.workspaceId === where.workspaceId) ?? null,
        ),
        findMany: vi.fn(async ({ where }: any) =>
          [...stores.channels.values()].filter((c) => c.workspaceId === where.workspaceId),
        ),
        update: vi.fn(async ({ where, data }: any) => {
          const row = [...stores.channels.values()].find((c) => c.id === where.id);
          Object.assign(row, data);
          return row;
        }),
      },
      inboxContact: {
        findFirst: vi.fn(async ({ where }: any) =>
          [...stores.contacts.values()].find(
            (c) =>
              c.workspaceId === where.workspaceId &&
              (where.id ? c.id === where.id : c.externalId === where.externalId),
          ) ?? null,
        ),
        create: vi.fn(async ({ data }: any) => {
          const row = { id: `ct_${stores.contacts.size + 1}`, createdAt: new Date(), updatedAt: new Date(), ...data };
          stores.contacts.set(data.externalId, row);
          return row;
        }),
        update: vi.fn(async ({ where, data }: any) => {
          const row = [...stores.contacts.values()].find((c) => c.id === where.id);
          Object.assign(row, data);
          return row;
        }),
      },
      inboxConversation: {
        findUnique: vi.fn(async ({ where }: any) => {
          const row = stores.conversations.get(where.id);
          if (!row) return null;
          const channel = [...stores.channels.values()].find((c) => c.id === row.inboxChannelId);
          return { ...row, inboxChannel: channel ?? null };
        }),
        findFirst: vi.fn(async ({ where }: any) => {
          const row = stores.conversations.get(where.id);
          return row && row.workspaceId === where.workspaceId ? row : null;
        }),
        update: vi.fn(async ({ where, data }: any) => {
          const row = stores.conversations.get(where.id);
          for (const [k, v] of Object.entries<any>(data)) {
            row[k] = v && typeof v === 'object' && 'increment' in v ? (row[k] ?? 0) + v.increment : v;
          }
          return row;
        }),
      },
      inboxMessage: {
        create: vi.fn(async ({ data }: any) => {
          const row = { id: `msg_${stores.messages.length + 1}`, createdAt: new Date(), updatedAt: new Date(), ...data };
          stores.messages.push(row);
          return row;
        }),
        findMany: vi.fn(async ({ where, orderBy, skip, take }: any) => {
          let rows = stores.messages.filter(
            (m) =>
              (where.workspaceId === undefined || m.workspaceId === where.workspaceId) &&
              m.conversationId === where.conversationId &&
              (where.private === undefined || !!m.private === where.private),
          );
          if (orderBy?.createdAt) {
            rows = [...rows].sort((a, b) =>
              orderBy.createdAt === 'desc'
                ? +new Date(b.createdAt) - +new Date(a.createdAt) || stores.messages.indexOf(b) - stores.messages.indexOf(a)
                : +new Date(a.createdAt) - +new Date(b.createdAt) || stores.messages.indexOf(a) - stores.messages.indexOf(b));
          }
          if (skip) rows = rows.slice(skip);
          if (take) rows = rows.slice(0, take);
          return rows;
        }),
        count: vi.fn(async ({ where }: any) =>
          stores.messages.filter(
            (m) =>
              (where.workspaceId === undefined || m.workspaceId === where.workspaceId) &&
              m.conversationId === where.conversationId &&
              (where.private === undefined || !!m.private === where.private) &&
              (where.senderType === undefined || m.senderType === where.senderType),
          ).length,
        ),
      },
      inboxMention: { create: vi.fn(async () => ({})) },
      channelConnection: { findFirst: vi.fn(async () => null) },
      // Capture spine delegates (Phase 2 Slice 1 widget -> CRM link)
      captureSource: { findFirst: vi.fn(async () => null) },
      captureEvent: {
        findFirst: vi.fn(async ({ where }: any) =>
          [...stores.captureEvents].reverse().find(
            (e) => e.workspaceId === where.workspaceId && e.identityKey === where.identityKey && e.status === where.status,
          ) ?? null,
        ),
        create: vi.fn(async ({ data }: any) => {
          const row = { id: `evt_${stores.captureEvents.length + 1}`, createdAt: new Date(), ...data };
          stores.captureEvents.push(row);
          return row;
        }),
        update: vi.fn(async ({ where, data }: any) => {
          const row = stores.captureEvents.find((e) => e.id === where.id);
          Object.assign(row, data);
          return row;
        }),
      },
      contact: {
        findFirst: vi.fn(async ({ where }: any) =>
          [...stores.crmContacts.values()].find(
            (c) => c.workspaceId === where.workspaceId &&
              String(c.email || '').toLowerCase() === String(where.email?.equals || '').toLowerCase(),
          ) ?? null,
        ),
        findUnique: vi.fn(async ({ where }: any) => stores.crmContacts.get(where.id) ?? null),
        create: vi.fn(async ({ data }: any) => {
          const row = { id: `crm_${stores.crmContacts.size + 1}`, createdAt: new Date(), ...data };
          stores.crmContacts.set(row.id, row);
          return row;
        }),
        update: vi.fn(async ({ where, data }: any) => {
          const row = stores.crmContacts.get(where.id);
          Object.assign(row, data);
          return row;
        }),
      },
      task: {
        findFirst: vi.fn(async ({ where }: any) =>
          stores.tasks.find((t) => t.workspaceId === where.workspaceId && t.contactId === where.contactId && t.title === where.title && t.status === where.status) ?? null,
        ),
        create: vi.fn(async ({ data }: any) => {
          const row = { id: `task_${stores.tasks.length + 1}`, createdAt: new Date(), ...data };
          stores.tasks.push(row);
          return row;
        }),
      },
      workspace: { findUnique: vi.fn(async () => ({ id: 'ws_test', ownerId: 'owner_1', name: 'Test Co' })) },
      notification: {
        create: vi.fn(async ({ data }: any) => {
          const row = { id: `notif_${stores.notifications.length + 1}`, ...data };
          stores.notifications.push(row);
          return row;
        }),
      },
      notificationPreference: { findUnique: vi.fn(async () => null) },
    },
  };
});

vi.mock('../services/trigger-emitter.service.js', () => ({
  emitTrigger: vi.fn().mockResolvedValue(undefined),
}));

import widgetRouter from '../routes/inbox-widget.routes.js';
import { listChannels, updateChannel } from '../services/inbox/inbox-channel.service.js';
import { createMessage } from '../services/inbox/inbox-message.service.js';
import { subscribeToWidget } from '../services/channels/realtime.service.js';
import { readFileSync } from 'node:fs';

const TOKEN = 'tok_test_123';

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/widget', widgetRouter);
  return app;
}

describe('Website widget (Tier 1 Fix 2)', () => {
  beforeEach(() => {
    stores.channels.clear();
    stores.contacts.clear();
    stores.conversations.clear();
    stores.messages.length = 0;
    stores.seqs.clear();
    stores.crmContacts.clear();
    stores.captureEvents.length = 0;
    stores.tasks.length = 0;
    stores.notifications.length = 0;
    stores.channels.set(TOKEN, {
      id: 'ch_1',
      workspaceId: 'ws_test',
      embedToken: TOKEN,
      isEnabled: true,
      channelType: 'live_chat',
      name: 'Website',
    });
  });

  it('creates a conversation from { contact: { name, email } } and returns { conversation, contact }', async () => {
    const app = buildApp();
    const res = await request(app)
      .post('/api/widget/conversations')
      .set('x-inbox-token', TOKEN)
      .send({ contact: { name: 'Visitor One', email: 'visitor@example.com' } });
    expect(res.status).toBe(200);
    expect(res.body.conversation).toBeDefined();
    expect(res.body.conversation.inboxChannelId).toBe('ch_1');
    expect(res.body.contact).toBeDefined();
    expect(res.body.contact.email).toBe('visitor@example.com');
    // The contact is keyed by email as its externalId, so a repeat visit
    // resolves the same contact instead of creating a duplicate.
    expect(res.body.conversation.inboxContactId).toBe(res.body.contact.id);
    const again = await request(app)
      .post('/api/widget/conversations')
      .set('x-inbox-token', TOKEN)
      .send({ contact: { name: 'Visitor One', email: 'visitor@example.com' } });
    expect(again.body.contact.id).toBe(res.body.contact.id);
  });

  it('still accepts { contactId } (back-compat)', async () => {
    const app = buildApp();
    stores.contacts.set('ext_1', { id: 'ct_existing', workspaceId: 'ws_test', externalId: 'ext_1', name: 'Existing', email: 'e@x.com' });
    const res = await request(app)
      .post('/api/widget/conversations')
      .set('x-inbox-token', TOKEN)
      .send({ contactId: 'ct_existing' });
    expect(res.status).toBe(200);
    expect(res.body.inboxContactId).toBe('ct_existing');
  });

  it('rejects a missing token and an unknown token', async () => {
    const app = buildApp();
    const noToken = await request(app)
      .post('/api/widget/conversations')
      .send({ contact: { name: 'V', email: 'v@x.com' } });
    expect(noToken.status).toBe(401);
    const badToken = await request(app)
      .post('/api/widget/conversations')
      .set('x-inbox-token', 'tok_nope')
      .send({ contact: { name: 'V', email: 'v@x.com' } });
    expect(badToken.status).toBe(401);
  });

  it('rejects a start with neither contactId nor contact.email', async () => {
    const app = buildApp();
    const res = await request(app)
      .post('/api/widget/conversations')
      .set('x-inbox-token', TOKEN)
      .send({ contact: { name: 'No Email' } });
    expect(res.status).toBe(400);
  });

  it('visitor messages send and list in server order (oldest first — the widget must not reverse)', async () => {
    const app = buildApp();
    const started = await request(app)
      .post('/api/widget/conversations')
      .set('x-inbox-token', TOKEN)
      .send({ contact: { name: 'Visitor', email: 'v@x.com' } });
    const convId = started.body.conversation.id;

    for (const text of ['first', 'second']) {
      const sent = await request(app)
        .post(`/api/widget/conversations/${convId}/messages`)
        .set('x-inbox-token', TOKEN)
        .send({ content: text });
      expect(sent.status).toBe(200);
      expect(sent.body.senderType).toBe('contact');
    }

    const listed = await request(app)
      .get(`/api/widget/conversations/${convId}/messages`)
      .set('x-inbox-token', TOKEN);
    expect(listed.status).toBe(200);
    expect(listed.body.messages.map((m: any) => m.content)).toEqual(['first', 'second']);
  });

  it('refuses messages for a conversation on another channel', async () => {
    const app = buildApp();
    stores.conversations.set('conv_other', { id: 'conv_other', workspaceId: 'ws_test', inboxChannelId: 'ch_other' });
    const res = await request(app)
      .get('/api/widget/conversations/conv_other/messages')
      .set('x-inbox-token', TOKEN);
    expect(res.status).toBe(403);
  });

  it('the corrected SSE route exists and streams (query token, as EventSource requires)', async () => {
    const app = buildApp();
    const started = await request(app)
      .post('/api/widget/conversations')
      .set('x-inbox-token', TOKEN)
      .send({ contact: { name: 'Visitor', email: 'v@x.com' } });
    const convId = started.body.conversation.id;

    const server = app.listen(0);
    await new Promise<void>((resolve) => server.on('listening', resolve));
    const port = (server.address() as any).port;
    const headers: Record<string, string> = await new Promise((resolve, reject) => {
      const req = http.get(
        `http://127.0.0.1:${port}/api/widget/conversations/${convId}/sse?inboxToken=${TOKEN}`,
        (res) => {
          const h: Record<string, string> = {};
          for (const [k, v] of Object.entries(res.headers)) h[k] = String(v);
          req.destroy();
          resolve(h);
        },
      );
      req.on('error', reject);
      setTimeout(() => reject(new Error('SSE request timed out')), 5000);
    });
    expect(headers['content-type']).toContain('text/event-stream');
    server.close();
  });
  it('history never includes private agent notes', async () => {
    const app = buildApp();
    const started = await request(app)
      .post('/api/widget/conversations')
      .set('x-inbox-token', TOKEN)
      .send({ contact: { name: 'Visitor', email: 'v@x.com' } });
    const convId = started.body.conversation.id;
    stores.messages.push(
      { id: 'm_pub', workspaceId: 'ws_test', conversationId: convId, senderType: 'agent', content: 'Hello!', private: false, createdAt: new Date() },
      { id: 'm_priv', workspaceId: 'ws_test', conversationId: convId, senderType: 'agent', content: 'Internal: discount approved', private: true, createdAt: new Date() },
    );
    const listed = await request(app)
      .get(`/api/widget/conversations/${convId}/messages`)
      .set('x-inbox-token', TOKEN);
    expect(listed.status).toBe(200);
    expect(listed.body.messages.map((m: any) => m.content)).toEqual(['Hello!']);
  });

  it('first conversation creates/links a CRM contact with capture event + task', async () => {
    const app = buildApp();
    const started = await request(app)
      .post('/api/widget/conversations')
      .set('x-inbox-token', TOKEN)
      .send({ contact: { name: 'Visitor One', email: 'Visitor@Example.com' } });
    expect(started.status).toBe(200);
    expect(stores.crmContacts.size).toBe(1);
    const crm = [...stores.crmContacts.values()][0];
    expect(crm.email).toBe('visitor@example.com');
    expect(JSON.parse(crm.tagsJson)).toContain('website-chat');
    expect(stores.captureEvents).toHaveLength(1);
    expect(stores.captureEvents[0].kind).toBe('widget');
    expect(stores.tasks).toHaveLength(1);
    // Link stamped on inbox contact + conversation.
    const inboxContact = [...stores.contacts.values()][0];
    expect(inboxContact.crmContactId).toBe(crm.id);
    expect(stores.conversations.get(started.body.conversation.id).crmContactId).toBe(crm.id);
  });

  it('rejects a contactId from another workspace', async () => {
    stores.contacts.set('ext_other', {
      id: 'ct_other_ws', workspaceId: 'ws_other', externalId: 'ext_other',
      name: 'Other', email: 'o@x.com',
    });
    const res = await request(buildApp())
      .post('/api/widget/conversations')
      .set('x-inbox-token', TOKEN)
      .send({ contactId: 'ct_other_ws' });
    expect(res.status).toBe(403);
    expect(stores.conversations.size).toBe(0);
  });

  it('validates email and message length', async () => {
    const app = buildApp();
    const badEmail = await request(app)
      .post('/api/widget/conversations')
      .set('x-inbox-token', TOKEN)
      .send({ contact: { name: 'V', email: 'not-an-email' } });
    expect(badEmail.status).toBe(400);

    const started = await request(app)
      .post('/api/widget/conversations')
      .set('x-inbox-token', TOKEN)
      .send({ contact: { name: 'V', email: 'v@x.com' } });
    const convId = started.body.conversation.id;
    const tooLong = await request(app)
      .post(`/api/widget/conversations/${convId}/messages`)
      .set('x-inbox-token', TOKEN)
      .send({ content: 'x'.repeat(4001) });
    expect(tooLong.status).toBe(400);
    const empty = await request(app)
      .post(`/api/widget/conversations/${convId}/messages`)
      .set('x-inbox-token', TOKEN)
      .send({ content: '   ' });
    expect(empty.status).toBe(400);
  });

  it('widget page renders message content as text, never innerHTML', () => {
    const html = readFileSync('public/widget/v1/app.html', 'utf8');
    expect(html).not.toMatch(/innerHTML\s*=.*msg\.content/);
    expect(html).toContain('createTextNode');
    // Channel config is fetched and applied (name/color/welcome).
    expect(html).toContain('/api/widget/channels/current');
    expect(html).toContain('widgetColor');
    // postMessage origin checks on both sides.
    expect(html).toContain('PARENT_ORIGIN');
    const loader = readFileSync('public/widget/v1/loader.js', 'utf8');
    expect(loader).toContain('e.origin !== APP_URL');
  });

  it('channel list never returns embedToken; PATCH cannot set protected fields', async () => {
    const listed = await listChannels('ws_test');
    expect(listed).toHaveLength(1);
    expect(listed[0].embedToken).toBeUndefined();

    const updated: any = await updateChannel('ws_test', 'ch_1', {
      name: 'Renamed',
      workspaceId: 'ws_hijack',
      embedToken: 'tok_hijack',
      settingsJson: '{"evil":true}',
    } as any);
    expect(updated.name).toBe('Renamed');
    expect(updated.workspaceId).toBe('ws_test');
    expect(updated.embedToken).toBe(TOKEN);
    expect(updated.settingsJson).toBeUndefined();
  });

  // Step 6.6 E2E (local, seeded fake db): visitor capture → CRM contact +
  // task → visitor message badges unread → agent reply reaches the
  // visitor over widget realtime + history → private note never does.
  it('E2E: chat capture → inbox conversation → agent reply → visitor realtime + history', async () => {
    const app = buildApp();
    const started = await request(app)
      .post('/api/widget/conversations')
      .set('x-inbox-token', TOKEN)
      .send({ contact: { name: 'Visitor One', email: 'visitor@example.com' } });
    expect(started.status).toBe(200);
    const convId = started.body.conversation.id;
    expect(stores.crmContacts.size).toBe(1);
    expect(stores.tasks).toHaveLength(1);

    const sent = await request(app)
      .post(`/api/widget/conversations/${convId}/messages`)
      .set('x-inbox-token', TOKEN)
      .send({ content: 'Do you service my area?' });
    expect(sent.status).toBe(200);
    // New chat badges unread for the agent inbox.
    expect(stores.conversations.get(convId).unreadCount).toBe(1);

    // Visitor realtime stream receives the agent reply, not the note.
    const received: any[] = [];
    const unsub = subscribeToWidget(convId, (payload) => received.push(payload));
    try {
      await createMessage('ws_test', convId, {
        senderType: 'agent', senderId: 'agent_1', content: 'Yes — we cover your area.', private: true,
      });
      await createMessage('ws_test', convId, {
        senderType: 'agent', senderId: 'agent_1', content: 'Yes! We can come Thursday.',
      });
    } finally {
      unsub();
    }
    const widgetPayloads = received.filter((p) => p.type === 'message.created');
    expect(widgetPayloads.map((p) => p.payload.content)).toEqual(['Yes! We can come Thursday.']);
    // Agent reply stamps firstReplyAt.
    expect(stores.conversations.get(convId).firstReplyAt).toBeTruthy();

    // Reload persistence: history has visitor + agent, never the note.
    const listed = await request(app)
      .get(`/api/widget/conversations/${convId}/messages`)
      .set('x-inbox-token', TOKEN);
    expect(listed.body.messages.map((m: any) => m.content)).toEqual([
      'Do you service my area?',
      'Yes! We can come Thursday.',
    ]);
  });

  it('disabled channel rejects every widget call with 401', async () => {
    stores.channels.get(TOKEN).isEnabled = false;
    const app = buildApp();
    for (const call of [
      request(app).get('/api/widget/channels/current').set('x-inbox-token', TOKEN),
      request(app).post('/api/widget/conversations').set('x-inbox-token', TOKEN)
        .send({ contact: { name: 'V', email: 'v@x.com' } }),
    ]) {
      expect((await call).status).toBe(401);
    }
    expect(stores.conversations.size).toBe(0);
  });

  it('history reload returns the newest 100 messages, oldest-first within the page', async () => {
    const app = buildApp();
    const started = await request(app)
      .post('/api/widget/conversations')
      .set('x-inbox-token', TOKEN)
      .send({ contact: { name: 'Visitor', email: 'v@x.com' } });
    const convId = started.body.conversation.id;
    for (let i = 1; i <= 105; i++) {
      stores.messages.push({
        id: `m_${i}`, workspaceId: 'ws_test', conversationId: convId,
        senderType: i % 2 ? 'contact' : 'agent', content: `msg ${i}`,
        private: false, createdAt: new Date(Date.UTC(2026, 11, 23, 0, 0, i)),
      });
    }
    const listed = await request(app)
      .get(`/api/widget/conversations/${convId}/messages`)
      .set('x-inbox-token', TOKEN);
    const contents = listed.body.messages.map((m: any) => m.content);
    expect(contents).toHaveLength(100);
    expect(contents[0]).toBe('msg 6');
    expect(contents[99]).toBe('msg 105');
  });

  it('widget page marks failed sends honestly instead of faking delivery', () => {
    const html = readFileSync('public/widget/v1/app.html', 'utf8');
    expect(html).toContain('Not sent');
    expect(html).toContain('if (!res.ok) throw');
    // Dead stored conversation (401/403) is forgotten, not retried forever.
    expect(html).toContain('removeItem(`inbox_conv_${TOKEN}`)');
  });
});
