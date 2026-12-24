/**
 * Email Phase 0 safety (Step 5B §4/Phase 0):
 * - empty/none audience NEVER falls back to all contacts; send + schedule
 *   block with a plain reason, nobody emailed, status unchanged.
 * - analytics never invent delivered; pending never counts as sent;
 *   replied included; complaints not reported by Gmail (null).
 * - a due scheduled campaign that blocks persists its reason.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

process.env.CHANNEL_ENCRYPTION_KEY = 'ab'.repeat(32);

const state = vi.hoisted(() => ({
  workspace: { id: 'ws_test', name: 'Test Co', plan: 'complete', subscriptionStatus: 'active', trialEndsAt: null } as any,
  contacts: [
    { id: 'ct_alice', workspaceId: 'ws_test', email: 'alice@example.com' },
    { id: 'ct_bob', workspaceId: 'ws_test', email: 'bob@example.com' },
  ] as any[],
  campaigns: [] as any[],
  recipients: [] as any[],
  memberships: [] as any[],
  events: [] as any[],
  smartListContacts: [] as any[],
  segmentContactIds: [] as string[],
  sentJobs: [] as any[],
  sendJob: vi.fn(async (job: any) => { state.sentJobs.push(job); return { ok: true }; }),
}));

vi.mock('../../infrastructure/database/client.js', () => ({
  db: {
    workspace: {
      findUnique: vi.fn(async () => state.workspace),
      findFirst: vi.fn(async () => state.workspace),
    },
    contact: {
      findMany: vi.fn(async ({ where }: any) => {
        if (where?.id?.in) return state.contacts.filter((c: any) => where.id.in.includes(c.id));
        return state.contacts.filter((c: any) => c.workspaceId === where.workspaceId && c.email);
      }),
    },
    campaign: {
      findFirst: vi.fn(async ({ where, select }: any) => {
        const c = state.campaigns.find((x: any) => x.id === where.id && x.workspaceId === where.workspaceId) ?? null;
        if (!c) return null;
        if (select) { const out: any = {}; for (const k of Object.keys(select)) out[k] = c[k]; return out; }
        return c;
      }),
      findMany: vi.fn(async ({ where }: any) =>
        state.campaigns.filter((c: any) =>
          (!where.status || c.status === where.status) &&
          (!where.workspaceId || c.workspaceId === where.workspaceId))),
      updateMany: vi.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const c of state.campaigns) {
          if (c.id === where.id && c.workspaceId === where.workspaceId &&
              (!where.status || c.status === where.status)) { Object.assign(c, data); count++; }
        }
        return { count };
      }),
    },
    campaignRecipient: {
      findMany: vi.fn(async ({ where }: any) => state.recipients.filter((r: any) => r.campaignId === where.campaignId)),
      count: vi.fn(async ({ where }: any) => state.recipients.filter((r: any) =>
        r.campaignId === where.campaignId &&
        (!where.status || (where.status.in ? where.status.in.includes(r.status) : r.status === where.status))).length),
      deleteMany: vi.fn(async ({ where }: any) => {
        const before = state.recipients.length;
        state.recipients = state.recipients.filter((r: any) => r.campaignId !== where.campaignId);
        return { count: before - state.recipients.length };
      }),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `cr_${state.recipients.length + 1}`, sentAt: null, ...data };
        state.recipients.push(row);
        return row;
      }),
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    campaignEmail: { updateMany: vi.fn(async () => ({ count: 0 })) },
    businessProfile: {
      findUnique: vi.fn(async () => ({ businessName: 'Test Co', physicalAddress: '1 Main St, Austin, TX 78701' })),
    },
    contactListMembership: {
      findMany: vi.fn(async ({ where }: any) =>
        state.memberships.filter((m: any) => m.listId === where.listId && m.workspaceId === where.workspaceId)),
    },
    emailList: { findFirst: vi.fn(async ({ where }: any) => (where.id === 'list_empty' ? { id: 'list_empty' } : null)) },
    segment: { findFirst: vi.fn(async ({ where }: any) => (where.id === 'seg_empty' ? { id: 'seg_empty', workspaceId: 'ws_test', filterDefinition: {} } : null)) },
    smartList: { findFirst: vi.fn(async ({ where }: any) => (where.id === 'sl_empty' ? { id: 'sl_empty' } : null)) },
    emailEvent: {
      count: vi.fn(async ({ where }: any) => state.events.filter((e: any) =>
        e.campaignId === where.campaignId && e.eventType === where.eventType &&
        (!where.linkUrl || e.linkUrl === where.linkUrl)).length),
      groupBy: vi.fn(async ({ where }: any) => {
        const ids = new Set(state.events
          .filter((e: any) => e.campaignId === where.campaignId && e.eventType === where.eventType)
          .map((e: any) => e.contactId));
        return [...ids].map((contactId) => ({ contactId }));
      }),
      findMany: vi.fn(async ({ where }: any) => state.events.filter((e: any) => e.campaignId === where.campaignId)),
    },
  },
}));

vi.mock('../services/email-marketing/mailbox-pool.service.js', () => ({
  getWorkspaceOutreachCapacity: vi.fn(async () => ({
    activeMailboxes: 1, totalDailyLimit: 40, rotation: 'least-used-first', defaultDailySendLimit: 40,
    mailboxes: [{ id: 'mb1', email: 'owner@example.com', dailySendLimit: 40, sentTodayCount: 0, remainingToday: 40 }],
  })),
}));
vi.mock('../services/email-marketing/cold-outreach.service.js', () => ({
  coldSendContext: vi.fn(async () => ({ allowed: async () => true, jitter: async () => {}, isCold: false })),
}));
vi.mock('../services/email-marketing/email-send-worker.service.js', () => ({
  emailMarketingSendQueue: {},
  processEmailSendJobDirectly: (...args: any[]) => (state.sendJob as any)(...args),
}));
vi.mock('../services/email-marketing/outreach-scheduler.service.js', () => ({
  planCampaignMultiDaySchedule: vi.fn(() => ({ totalDays: 1 })),
  applyCampaignMultiDaySchedule: vi.fn(async () => {}),
}));
vi.mock('../services/email-marketing/sequence-runner.service.js', () => ({
  enrollSequenceIfNeeded: vi.fn(async () => {}),
}));
vi.mock('../services/email-marketing/audience.service.js', () => ({
  evaluateSegment: vi.fn(async () => state.segmentContactIds),
}));
vi.mock('../services/crm.service.js', () => ({
  getSmartListContacts: vi.fn(async () => ({ contacts: state.smartListContacts })),
}));

import {
  resolveCampaignRecipientContactIds,
  sendCampaign,
  scheduleCampaign,
  getCampaignAnalytics,
  processScheduledCampaigns,
  EmptyAudienceError,
} from '../services/email-marketing/campaigns.service.js';

function campaign(overrides: any = {}) {
  return {
    id: 'camp_1', workspaceId: 'ws_test', name: 'Test', subject: 'Hi', status: 'DRAFT',
    listId: null, segmentId: null, smartListId: null, abTestConfig: null,
    multiDayProgress: null, scheduledAtUtc: null, sentAtUtc: null, ...overrides,
  };
}

beforeEach(() => {
  state.campaigns = [];
  state.recipients = [];
  state.memberships = [];
  state.events = [];
  state.smartListContacts = [];
  state.segmentContactIds = [];
  state.sentJobs = [];
  vi.clearAllMocks();
});

describe('empty audience never becomes everyone', () => {
  it.each([
    ['empty list', { listId: 'list_empty' }],
    ['empty segment', { segmentId: 'seg_empty' }],
    ['empty smart list', { smartListId: 'sl_empty' }],
    ['no audience chosen', {}],
  ])('%s resolves to nobody despite contacts existing', async (_label, refs) => {
    state.campaigns = [campaign(refs)];
    const ids = await resolveCampaignRecipientContactIds('ws_test', state.campaigns[0]);
    expect(ids).toEqual([]);
  });

  it('send blocks with EmptyAudienceError, status unchanged, nobody emailed', async () => {
    state.campaigns = [campaign({ listId: 'list_empty' })];
    await expect(sendCampaign('ws_test', 'camp_1')).rejects.toBeInstanceOf(EmptyAudienceError);
    await expect(sendCampaign('ws_test', 'camp_1')).rejects.toThrow(/list chosen.*no subscribed contacts/i);
    expect(state.campaigns[0].status).toBe('DRAFT');
    expect(state.recipients).toEqual([]);
    expect(state.sentJobs).toEqual([]);
  });

  it('schedule blocks on empty audience and stays DRAFT', async () => {
    state.campaigns = [campaign({ smartListId: 'sl_empty' })];
    await expect(scheduleCampaign('ws_test', 'camp_1', new Date(Date.now() + 3600e3)))
      .rejects.toBeInstanceOf(EmptyAudienceError);
    expect(state.campaigns[0].status).toBe('DRAFT');
  });

  it('schedule of a non-draft is an honest error, not a silent no-op', async () => {
    state.campaigns = [campaign({ status: 'SENT', listId: 'list_empty' })];
    state.memberships = [{ listId: 'list_empty', workspaceId: 'ws_test', contactId: 'ct_alice' }];
    await expect(scheduleCampaign('ws_test', 'camp_1', new Date())).rejects.toThrow(/only a draft/i);
  });

  it('a non-empty list still sends to exactly its members', async () => {
    state.campaigns = [campaign({ listId: 'list_empty' })];
    state.memberships = [{ listId: 'list_empty', workspaceId: 'ws_test', contactId: 'ct_alice' }];
    const result = await sendCampaign('ws_test', 'camp_1');
    expect(result.queued).toBe(1);
    expect(state.sentJobs.map((j: any) => j.contactId)).toEqual(['ct_alice']);
  });
});

describe('honest analytics', () => {
  it('pending never counts as sent; delivered = sent − bounced; replied in; complaints null', async () => {
    state.campaigns = [campaign({ status: 'SENDING' })];
    state.recipients = [
      { id: 'r1', campaignId: 'camp_1', contactId: 'ct_alice', variant: 'A', status: 'SENT', sentAt: new Date() },
      { id: 'r2', campaignId: 'camp_1', contactId: 'ct_bob', variant: 'A', status: 'PENDING', sentAt: null },
      { id: 'r3', campaignId: 'camp_1', contactId: 'ct_carol', variant: 'A', status: 'HOLD', sentAt: null },
    ];
    state.events = [
      { campaignId: 'camp_1', contactId: 'ct_alice', eventType: 'SENT', occurredAt: new Date() },
      { campaignId: 'camp_1', contactId: 'ct_alice', eventType: 'OPENED', occurredAt: new Date() },
      { campaignId: 'camp_1', contactId: 'ct_alice', eventType: 'REPLIED', occurredAt: new Date() },
    ];
    const { metrics } = await getCampaignAnalytics('ws_test', 'camp_1');
    expect(metrics.sent).toBe(1);
    expect(metrics.recipients).toBe(3);
    expect(metrics.delivered).toBe(1);
    expect(metrics.deliveredNote).toMatch(/Gmail does not confirm delivery/);
    expect(metrics.replied).toBe(1);
    expect(metrics.complaints).toBeNull();
    expect(metrics.complaintsNote).toMatch(/Not reported by Gmail/);
  });

  it('bounces subtract from delivered; opens cannot inflate it', async () => {
    state.campaigns = [campaign({ status: 'SENT' })];
    state.recipients = [
      { id: 'r1', campaignId: 'camp_1', contactId: 'ct_alice', variant: 'A', status: 'SENT', sentAt: new Date() },
      { id: 'r2', campaignId: 'camp_1', contactId: 'ct_bob', variant: 'A', status: 'SENT', sentAt: new Date() },
    ];
    state.events = [
      { campaignId: 'camp_1', contactId: 'ct_alice', eventType: 'SENT', occurredAt: new Date() },
      { campaignId: 'camp_1', contactId: 'ct_bob', eventType: 'SENT', occurredAt: new Date() },
      { campaignId: 'camp_1', contactId: 'ct_bob', eventType: 'BOUNCED', linkUrl: 'hard', occurredAt: new Date() },
      { campaignId: 'camp_1', contactId: 'ct_alice', eventType: 'OPENED', occurredAt: new Date() },
      { campaignId: 'camp_1', contactId: 'ct_bob', eventType: 'OPENED', occurredAt: new Date() },
    ];
    const { metrics } = await getCampaignAnalytics('ws_test', 'camp_1');
    expect(metrics.sent).toBe(2);
    expect(metrics.bounced).toBe(1);
    expect(metrics.delivered).toBe(1);
  });
});

describe('scheduled blocked reason', () => {
  it('due campaign with empty audience stays SCHEDULED with persisted reason', async () => {
    state.campaigns = [campaign({
      status: 'SCHEDULED', listId: 'list_empty',
      scheduledAtUtc: new Date(Date.now() - 60e3),
    })];
    await processScheduledCampaigns();
    expect(state.campaigns[0].status).toBe('SCHEDULED');
    expect(state.campaigns[0].multiDayProgress.blockedReason).toMatch(/no subscribed contacts/i);
    expect(state.sentJobs).toEqual([]);
  });
});
