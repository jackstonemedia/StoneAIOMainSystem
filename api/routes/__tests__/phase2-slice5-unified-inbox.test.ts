import { describe, it, expect, vi, beforeEach } from 'vitest';

// Phase 2 Slice 5 — unified PATCH assign/snooze/archive over BOTH
// stores, with validation. DB is mocked; the service logic is real.
const memberFindFirst = vi.fn();
const memberFindMany = vi.fn();
const legacyFindFirst = vi.fn();
const legacyUpdate = vi.fn();
const liveFindFirst = vi.fn();
const liveUpdate = vi.fn();

vi.mock('../../../infrastructure/database/client.js', () => ({
  db: {
    workspaceMember: {
      findFirst: (...a: any[]) => memberFindFirst(...a),
      findMany: (...a: any[]) => memberFindMany(...a),
    },
    conversation: {
      findFirst: (...a: any[]) => legacyFindFirst(...a),
      update: (...a: any[]) => legacyUpdate(...a),
    },
    inboxConversation: {
      findFirst: (...a: any[]) => liveFindFirst(...a),
      update: (...a: any[]) => liveUpdate(...a),
    },
  },
}));
vi.mock('../../services/business.service.js', () => ({
  listConversations: vi.fn(async () => []),
  countConversations: vi.fn(async () => 0),
  sendConversationMessage: vi.fn(),
}));
vi.mock('../../services/inbox/inbox-conversation.service.js', () => ({
  listConversations: vi.fn(async () => ({ conversations: [] })),
}));
vi.mock('../../services/inbox/inbox-message.service.js', () => ({
  createMessage: vi.fn(),
}));
vi.mock('../business.routes.js', () => ({
  dispatchOutboundMessage: vi.fn(),
}));

import {
  patchUnifiedThread,
  listUnifiedMembers,
  UnifiedPatchError,
} from '../../services/inbox/unified-inbox.service.js';

const future = () => new Date(Date.now() + 3600_000).toISOString();

beforeEach(() => {
  vi.clearAllMocks();
  memberFindFirst.mockResolvedValue({ userId: 'user-2' });
  legacyFindFirst.mockResolvedValue({ id: 'c1' });
  liveFindFirst.mockResolvedValue({ id: 'c2' });
  legacyUpdate.mockImplementation(async ({ data }: any) => ({
    id: 'c1', channel: 'email', status: data.status ?? 'open',
    assignedUserId: data.assignedUserId ?? null, snoozedUntil: data.snoozedUntil ?? null,
    contact: { firstName: 'Ada', lastName: 'L', email: 'ada@example.com' }, messages: [],
  }));
  liveUpdate.mockImplementation(async ({ data }: any) => ({
    id: 'c2', displayId: 7, status: data.status ?? 'open',
    assignedUserId: data.assignedUserId ?? null, snoozedUntil: data.snoozedUntil ?? null,
    inboxChannel: { channelType: 'live_chat' }, inboxContact: { name: 'Visitor' },
  }));
});

describe('patchUnifiedThread (both stores)', () => {
  it('assigns a workspace member on the legacy store', async () => {
    const t = await patchUnifiedThread('ws1', 'legacy', 'c1', { assignedUserId: 'user-2' });
    expect(t.assignedUserId).toBe('user-2');
    expect(legacyUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'c1' }, data: { assignedUserId: 'user-2' },
    }));
  });

  it('assigns + archives on the live store', async () => {
    const t = await patchUnifiedThread('ws1', 'live', 'c2', { assignedUserId: 'user-2', status: 'archived' });
    expect(t.status).toBe('archived');
    expect(liveUpdate.mock.calls[0][0].data).toMatchObject({ assignedUserId: 'user-2', status: 'archived', snoozedUntil: null });
  });

  it('unassigns with null without a member lookup', async () => {
    await patchUnifiedThread('ws1', 'legacy', 'c1', { assignedUserId: null });
    expect(memberFindFirst).not.toHaveBeenCalled();
    expect(legacyUpdate.mock.calls[0][0].data).toEqual({ assignedUserId: null });
  });

  it('rejects assigning a non-member', async () => {
    memberFindFirst.mockResolvedValue(null);
    await expect(patchUnifiedThread('ws1', 'legacy', 'c1', { assignedUserId: 'outsider' }))
      .rejects.toMatchObject({ status: 400 });
    expect(legacyUpdate).not.toHaveBeenCalled();
  });

  it('rejects statuses outside the allowlist', async () => {
    await expect(patchUnifiedThread('ws1', 'live', 'c2', { status: 'whatever' }))
      .rejects.toBeInstanceOf(UnifiedPatchError);
    expect(liveUpdate).not.toHaveBeenCalled();
  });

  it('snooze requires a future wake time and sets status snoozed', async () => {
    await expect(patchUnifiedThread('ws1', 'legacy', 'c1', { status: 'snoozed' }))
      .rejects.toMatchObject({ status: 400 });
    await expect(patchUnifiedThread('ws1', 'legacy', 'c1', { snoozedUntil: new Date(Date.now() - 1000).toISOString() }))
      .rejects.toMatchObject({ status: 400 });
    const t = await patchUnifiedThread('ws1', 'legacy', 'c1', { snoozedUntil: future() });
    expect(t.status).toBe('snoozed');
    expect(t.snoozedUntil).toBeTruthy();
  });

  it('re-opening clears the wake time (unarchive/unsnooze)', async () => {
    await patchUnifiedThread('ws1', 'live', 'c2', { status: 'open' });
    expect(liveUpdate.mock.calls[0][0].data).toMatchObject({ status: 'open', snoozedUntil: null, resolvedAt: null });
  });

  it('404s a thread outside the workspace, 400s an empty patch', async () => {
    legacyFindFirst.mockResolvedValue(null);
    await expect(patchUnifiedThread('ws1', 'legacy', 'nope', { status: 'archived' }))
      .rejects.toMatchObject({ status: 404 });
    await expect(patchUnifiedThread('ws1', 'legacy', 'c1', {}))
      .rejects.toMatchObject({ status: 400 });
  });
});

describe('listUnifiedMembers', () => {
  it('returns members with a display name (userId fallback, never invented)', async () => {
    memberFindMany.mockResolvedValue([
      { userId: 'user-1', role: 'owner' },
      { userId: 'pending_fake', role: 'member' },
    ]);
    const members = await listUnifiedMembers('ws1');
    expect(members).toHaveLength(1);
    expect(members[0]).toMatchObject({ userId: 'user-1', role: 'owner' });
    expect(members[0].displayName).toBeTruthy();
  });
});
