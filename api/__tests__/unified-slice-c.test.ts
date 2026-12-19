/**
 * Unified slice C — conversations context + tasks everywhere.
 * Pins: DND guard blocks 1:1 Gmail dispatch honestly (failed row +
 * throw, no send), unified thread contact link/unlink on both stores
 * with workspace validation, contact suppression on getContact, and
 * task list assignee filter + deal/company includes.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

process.env.CHANNEL_ENCRYPTION_KEY = 'ab'.repeat(32);

const state = vi.hoisted(() => ({
  conversation: null as any,
  contactById: null as any,
  contactByEmail: null as any,
  suppression: null as any,
  messageUpdates: [] as any[],
  legacyUpdates: [] as any[],
  liveUpdates: [] as any[],
  inboxContactUpdates: [] as any[],
  taskFindManyArgs: null as any,
  gmailConn: null as any,
}));

vi.mock('../../infrastructure/database/client.js', () => ({
  db: {
    conversation: {
      findUnique: vi.fn(async () => state.conversation),
      findFirst: vi.fn(async () => ({ id: 'c1' })),
      update: vi.fn(async ({ data }: any) => {
        state.legacyUpdates.push(data);
        return {
          id: 'c1', channel: 'email', status: 'open', contactId: data.contactId ?? null,
          assignedUserId: null, snoozedUntil: null,
          contact: data.contactId ? { id: data.contactId, firstName: 'Ada', lastName: 'L', email: 'ada@example.com' } : null,
          messages: [],
        };
      }),
    },
    inboxConversation: {
      findFirst: vi.fn(async () => ({ id: 'c2' })),
      update: vi.fn(async ({ data }: any) => {
        state.liveUpdates.push(data);
        return {
          id: 'c2', displayId: 7, status: 'open', crmContactId: data.crmContactId ?? null,
          inboxContactId: 'ic1', assignedUserId: null, snoozedUntil: null,
          inboxChannel: { channelType: 'live_chat' },
          inboxContact: { name: 'Visitor', email: 'v@example.com', crmContactId: null },
        };
      }),
    },
    inboxContact: {
      update: vi.fn(async (args: any) => { state.inboxContactUpdates.push(args); return {}; }),
    },
    conversationMessage: {
      findFirst: vi.fn(async () => null),
      update: vi.fn(async ({ data }: any) => { state.messageUpdates.push(data); return {}; }),
    },
    channelConnection: {
      findFirst: vi.fn(async () => state.gmailConn),
      findUnique: vi.fn(async () => state.gmailConn),
      update: vi.fn(async () => ({})),
    },
    contact: {
      findFirst: vi.fn(async ({ where }: any) => {
        if (where.id) return state.contactById;
        if (where.email) return state.contactByEmail;
        return null;
      }),
      findUnique: vi.fn(async () => state.contactById),
      create: vi.fn(async () => null),
    },
    workspaceMember: { findFirst: vi.fn(async () => ({ userId: 'user-2' })) },
    suppressionEntry: { findFirst: vi.fn(async () => state.suppression) },
    task: {
      findMany: vi.fn(async (args: any) => { state.taskFindManyArgs = args; return []; }),
    },
  },
}));
vi.mock('../services/inbox/inbox-conversation.service.js', () => ({
  listConversations: vi.fn(async () => ({ conversations: [] })),
}));
vi.mock('../services/inbox/inbox-message.service.js', () => ({
  createMessage: vi.fn(),
}));

import { dispatchOutboundMessage } from '../routes/business.routes.js';
import { assertEmailRecipientNotDnd, ContactDndError } from '../services/contact-guard.service.js';
import { patchUnifiedThread } from '../services/inbox/unified-inbox.service.js';
import { getContact, listTasks } from '../services/crm.service.js';

beforeEach(() => {
  state.conversation = null;
  state.contactById = null;
  state.contactByEmail = null;
  state.suppression = null;
  state.messageUpdates = [];
  state.legacyUpdates = [];
  state.liveUpdates = [];
  state.inboxContactUpdates = [];
  state.taskFindManyArgs = null;
  state.gmailConn = { id: 'cc1', provider: 'gmail', isActive: true, email: 'me@example.com' };
});

describe('DND guard (1:1 Gmail)', () => {
  it('blocks dispatch to a linked DND contact: failed row + throw, no send', async () => {
    state.conversation = {
      id: 'conv1', workspaceId: 'ws1', channel: 'email', contactId: 'ct1',
      contact: { id: 'ct1', firstName: 'Ada', lastName: 'L', email: 'ada@example.com', dndEnabled: true },
      subject: 'Hi', externalId: null, channelConnectionId: null,
    };
    await expect(dispatchOutboundMessage({
      workspaceId: 'ws1', conversationId: 'conv1', messageId: 'm1', channel: 'email', body: 'Hello',
    })).rejects.toThrow(/Do Not Contact/);
    expect(state.messageUpdates).toContainEqual(
      expect.objectContaining({ status: 'failed', errorMsg: expect.stringContaining('Do Not Contact') }),
    );
  });

  it('blocks dispatch when the recipient address matches a DND contact (unlinked thread)', async () => {
    state.conversation = {
      id: 'conv1', workspaceId: 'ws1', channel: 'email', contactId: null, contact: null,
      subject: 'Hi', externalId: null, channelConnectionId: null,
    };
    state.contactByEmail = { id: 'ct9', firstName: 'Bob', lastName: 'B', email: 'bob@example.com', dndEnabled: true };
    await expect(dispatchOutboundMessage({
      workspaceId: 'ws1', conversationId: 'conv1', messageId: 'm1', channel: 'email',
      body: 'Hello', toEmail: 'bob@example.com',
    })).rejects.toThrow(/Bob B has Do Not Contact/);
  });

  it('allows a non-DND contact and an unknown address', async () => {
    state.contactById = { id: 'ct1', dndEnabled: false, email: 'ada@example.com' };
    await expect(assertEmailRecipientNotDnd('ws1', { contactId: 'ct1', email: 'ada@example.com' })).resolves.toBeUndefined();
    state.contactById = null;
    state.contactByEmail = null;
    await expect(assertEmailRecipientNotDnd('ws1', { email: 'nobody@example.com' })).resolves.toBeUndefined();
  });

  it('throws a typed error naming the contact', async () => {
    await expect(assertEmailRecipientNotDnd('ws1', {
      contact: { firstName: 'Ada', lastName: 'L', email: 'ada@example.com', dndEnabled: true },
    })).rejects.toBeInstanceOf(ContactDndError);
  });
});

describe('unified thread contact link', () => {
  it('links a workspace contact on the legacy store and returns contactId/email', async () => {
    state.contactById = { id: 'ct1' };
    const t = await patchUnifiedThread('ws1', 'legacy', 'c1', { contactId: 'ct1' });
    expect(state.legacyUpdates[0]).toMatchObject({ contactId: 'ct1' });
    expect(t.contactId).toBe('ct1');
    expect(t.contactEmail).toBe('ada@example.com');
  });

  it('links on the live store and mirrors onto the inbox contact', async () => {
    state.contactById = { id: 'ct1' };
    const t = await patchUnifiedThread('ws1', 'live', 'c2', { contactId: 'ct1' });
    expect(state.liveUpdates[0]).toMatchObject({ crmContactId: 'ct1' });
    expect(state.inboxContactUpdates).toContainEqual(
      expect.objectContaining({ where: { id: 'ic1' }, data: { crmContactId: 'ct1' } }),
    );
    expect(t.contactId).toBe('ct1');
  });

  it('rejects a contact outside the workspace; unlinks with null', async () => {
    state.contactById = null;
    await expect(patchUnifiedThread('ws1', 'legacy', 'c1', { contactId: 'foreign' }))
      .rejects.toMatchObject({ status: 400 });
    expect(state.legacyUpdates).toHaveLength(0);
    const t = await patchUnifiedThread('ws1', 'legacy', 'c1', { contactId: null });
    expect(t.contactId).toBeNull();
  });
});

describe('contact suppression + task list', () => {
  it('getContact attaches suppression state for the contact email', async () => {
    state.contactById = {
      id: 'ct1', workspaceId: 'ws1', firstName: 'Ada', lastName: 'L',
      email: 'Ada@Example.com', tagsJson: '[]', company: null, dndEnabled: false,
    };
    state.suppression = { email: 'ada@example.com', reason: 'unsubscribed', createdAt: new Date() };
    const c: any = await getContact('ct1', 'ws1');
    expect(c.isSuppressed).toBe(true);
    expect(c.suppression.reason).toBe('unsubscribed');
    state.suppression = null;
    const c2: any = await getContact('ct1', 'ws1');
    expect(c2.isSuppressed).toBe(false);
    expect(c2.suppression).toBeNull();
  });

  it('listTasks filters by assignee (incl. unassigned) and includes deal/company', async () => {
    await listTasks('ws1', { assigneeId: 'user-2' });
    expect(state.taskFindManyArgs.where).toMatchObject({ workspaceId: 'ws1', assigneeId: 'user-2' });
    expect(state.taskFindManyArgs.include.deal).toBeTruthy();
    expect(state.taskFindManyArgs.include.company).toBeTruthy();
    await listTasks('ws1', { assigneeId: 'unassigned' });
    expect(state.taskFindManyArgs.where.assigneeId).toBeNull();
  });
});
