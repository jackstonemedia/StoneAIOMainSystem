/**
 * Unified Slice H — AI insight tools workspace isolation, send_sms gating,
 * jobs status/retry scoping, validation schemas.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── In-memory DB fake ────────────────────────────────────────────────────────
type Row = Record<string, any>;
const { tables, dbFake } = vi.hoisted(() => {
const tables: Record<string, Row[]> = {
  contact: [], crmDocument: [], suppressionEntry: [], appointment: [],
  automation: [], automationEnrollment: [], workflow: [], workflowRun: [],
  campaignRecipient: [], assistantTaskRun: [],
};

function matches(row: Row, where: Row = {}): boolean {
  for (const [k, v] of Object.entries(where)) {
    if (v === undefined) continue;
    if (k === 'campaign') {
      if (row.campaign?.workspaceId !== v.workspaceId) return false;
      continue;
    }
    const rv = row[k];
    if (v !== null && typeof v === 'object' && !(v instanceof Date)) {
      if ('in' in v && !v.in.includes(rv)) return false;
      if ('notIn' in v && v.notIn.includes(rv)) return false;
      if ('startsWith' in v && !(typeof rv === 'string' && rv.startsWith(v.startsWith))) return false;
      if ('not' in v && rv === v.not) return false;
      if ('lt' in v && !(rv < v.lt)) return false;
      if ('gt' in v && !(rv > v.gt)) return false;
      if ('gte' in v && !(rv >= v.gte)) return false;
      continue;
    }
    if (rv !== v) return false;
  }
  return true;
}

function model(name: string) {
  return {
    findMany: vi.fn(async ({ where = {}, take }: any = {}) =>
      tables[name].filter((r) => matches(r, where)).slice(0, take ?? undefined)),
    findFirst: vi.fn(async ({ where = {} }: any = {}) =>
      tables[name].find((r) => matches(r, where)) ?? null),
    count: vi.fn(async ({ where = {} }: any = {}) =>
      tables[name].filter((r) => matches(r, where)).length),
    groupBy: vi.fn(async ({ where = {} }: any = {}) => {
      const rows = tables[name].filter((r) => matches(r, where));
      const byId = new Map<string, number>();
      for (const r of rows) byId.set(r.automationId, (byId.get(r.automationId) ?? 0) + 1);
      return [...byId.entries()].map(([automationId, n]) => ({ automationId, _count: { _all: n } }));
    }),
    update: vi.fn(async ({ where, data }: any) => {
      const row = tables[name].find((r) => r.id === where.id);
      if (row) Object.assign(row, data);
      return row;
    }),
  };
}

const dbFake: Record<string, ReturnType<typeof model>> = {};
for (const name of Object.keys(tables)) dbFake[name] = model(name);
return { tables, dbFake };
});

vi.mock('../../infrastructure/database/client.js', () => ({ db: dbFake }));
vi.mock('../../infrastructure/config/env.js', () => ({ env: { REDIS_URL: undefined } }));
vi.mock('../services/crm-timeline.service.js', () => ({
  getContactTimeline: vi.fn(async (contactId: string, workspaceId: string) => {
    const contact = tables.contact.find((c) => c.id === contactId && c.workspaceId === workspaceId);
    if (!contact) return null;
    return { items: [{ id: 't1', kind: 'note', title: 'Hello', body: null, occurredAt: '2026-12-19T00:00:00Z', source: 'activity', actor: null, href: null }], nextCursor: null };
  }),
}));

import { insightsTools } from '../services/assistant/tools/insights.tools.js';
import { ToolRegistry } from '../services/assistant/tools/registry.js';
import { getJobsStatus, retryWorkflowRun, retryCampaignRecipient } from '../services/jobs-status.service.js';
import {
  GdprAccountDeleteSchema, CampaignCreateSchema, ListImportSchema,
  AutomationEnrollBulkSchema, FeedbackCreateSchema, TeamInviteSchema,
} from '../schemas/write-endpoints.schema.js';

const ctxA = { workspaceId: 'ws-a', userId: 'u1', userRole: 'member' };
const tool = (name: string) => insightsTools.find((t) => t.name === name)!;

beforeEach(() => {
  for (const k of Object.keys(tables)) tables[k] = [];
  tables.contact.push(
    { id: 'c-a', workspaceId: 'ws-a', email: 'a@example.com', dndEnabled: false },
    { id: 'c-b', workspaceId: 'ws-b', email: 'b@example.com', dndEnabled: true },
  );
  tables.crmDocument.push(
    { id: 'd-a', workspaceId: 'ws-a', title: 'A doc', content: 'alpha', contactId: 'c-a', companyId: null, dealId: null, updatedAt: new Date() },
    { id: 'd-b', workspaceId: 'ws-b', title: 'B doc', content: 'secret', contactId: 'c-b', companyId: null, dealId: null, updatedAt: new Date() },
  );
  tables.suppressionEntry.push({ id: 's-b', workspaceId: 'ws-b', email: 'a@example.com', reason: 'bounce', createdAt: new Date() });
  tables.appointment.push(
    { id: 'ap-a', workspaceId: 'ws-a', title: 'A meet', status: 'scheduled', startTime: new Date('2026-12-20T10:00:00Z'), endTime: new Date('2026-12-20T11:00:00Z') },
    { id: 'ap-b', workspaceId: 'ws-b', title: 'B meet', status: 'scheduled', startTime: new Date('2026-12-20T10:00:00Z'), endTime: new Date('2026-12-20T11:00:00Z') },
  );
  tables.automation.push(
    { id: 'au-a', workspaceId: 'ws-a', name: 'A auto', status: 'ACTIVE', triggerType: 'TAG_ADDED', updatedAt: new Date(), _count: { enrollments: 1 } },
    { id: 'au-b', workspaceId: 'ws-b', name: 'B auto', status: 'ACTIVE', triggerType: 'TAG_ADDED', updatedAt: new Date(), _count: { enrollments: 1 } },
  );
  tables.automationEnrollment.push(
    { id: 'e-a', workspaceId: 'ws-a', automationId: 'au-a', contactId: 'c-a', lastError: 'boom', attempts: 2, resumeAt: null, enrolledAt: new Date(), exitedAt: null, automation: { name: 'A auto' } },
    { id: 'e-b', workspaceId: 'ws-b', automationId: 'au-b', contactId: 'c-b', lastError: 'b boom', attempts: 1, resumeAt: null, enrolledAt: new Date(), exitedAt: null, automation: { name: 'B auto' } },
  );
  tables.workflow.push({ id: 'w-a', workspaceId: 'ws-a' }, { id: 'w-b', workspaceId: 'ws-b' });
  tables.workflowRun.push(
    { id: 'r-a', workspaceId: 'ws-a', workflowId: 'w-a', status: 'FAILED', errorMessage: 'a failed', triggerData: '{"contactId":"c-a"}', startedAt: new Date(), finishedAt: new Date(), workflow: { name: 'A wf' } },
    { id: 'r-b', workspaceId: 'ws-b', workflowId: 'w-b', status: 'FAILED', errorMessage: 'b failed', triggerData: null, startedAt: new Date(), finishedAt: new Date(), workflow: { name: 'B wf' } },
  );
  tables.campaignRecipient.push(
    { id: 'cr-a', campaignId: 'camp-a', contactId: 'c-a', status: 'FAILED:no mailbox', campaign: { workspaceId: 'ws-a', name: 'A camp' } },
    { id: 'cr-b', campaignId: 'camp-b', contactId: 'c-b', status: 'FAILED:b', campaign: { workspaceId: 'ws-b', name: 'B camp' } },
    { id: 'cr-sent', campaignId: 'camp-a', contactId: 'c-a', status: 'SENT', campaign: { workspaceId: 'ws-a', name: 'A camp' } },
  );
  tables.assistantTaskRun.push(
    { id: 'tr-a', workspaceId: 'ws-a', taskId: 'task-a', status: 'failed', error: 'x', startedAt: new Date(), completedAt: new Date(), task: { title: 'A task' } },
    { id: 'tr-b', workspaceId: 'ws-b', taskId: 'task-b', status: 'failed', error: 'y', startedAt: new Date(), completedAt: new Date(), task: { title: 'B task' } },
  );
});

describe('AI insight tools — workspace isolation', () => {
  it('all insight tools are read-risk', () => {
    for (const t of insightsTools) expect(t.risk).toBe('read');
    expect(insightsTools.map((t) => t.name).sort()).toEqual([
      'check_slot_availability', 'check_suppression', 'get_automation_run_status',
      'get_contact_timeline', 'list_automations', 'list_documents',
    ]);
  });

  it('timeline: own contact works, other workspace contact is not-found', async () => {
    const ok = await tool('get_contact_timeline').execute({ contactId: 'c-a' }, ctxA);
    expect(ok.items).toHaveLength(1);
    await expect(tool('get_contact_timeline').execute({ contactId: 'c-b' }, ctxA)).rejects.toThrow(/not found/);
  });

  it('documents: only own workspace documents', async () => {
    const res = await tool('list_documents').execute({}, ctxA);
    expect(res.documents.map((d: any) => d.id)).toEqual(['d-a']);
    const byContact = await tool('list_documents').execute({ contactId: 'c-b' }, ctxA);
    expect(byContact.documents).toHaveLength(0);
  });

  it('suppression: other workspace entry does not suppress; DND contact unsafe', async () => {
    const res = await tool('check_suppression').execute({ email: 'a@example.com' }, ctxA);
    expect(res.suppressed).toBe(false);
    expect(res.safeToEmail).toBe(true);
    await expect(tool('check_suppression').execute({ contactId: 'c-b' }, ctxA)).rejects.toThrow(/not found/);
    tables.suppressionEntry.push({ id: 's-a', workspaceId: 'ws-a', email: 'a@example.com', reason: 'manual', createdAt: new Date() });
    const res2 = await tool('check_suppression').execute({ contactId: 'c-a' }, ctxA);
    expect(res2.suppressed).toBe(true);
    expect(res2.safeToEmail).toBe(false);
  });

  it('slot availability: conflicts only from own workspace', async () => {
    const res = await tool('check_slot_availability').execute(
      { startTime: '2026-12-20T10:30:00Z', endTime: '2026-12-20T11:30:00Z' }, ctxA);
    expect(res.available).toBe(false);
    expect(res.conflicts.map((c: any) => c.id)).toEqual(['ap-a']);
    const free = await tool('check_slot_availability').execute(
      { startTime: '2026-12-20T12:00:00Z', endTime: '2026-12-20T13:00:00Z' }, ctxA);
    expect(free.available).toBe(true);
    await expect(tool('check_slot_availability').execute(
      { startTime: '2026-12-20T13:00:00Z', endTime: '2026-12-20T12:00:00Z' }, ctxA)).rejects.toThrow(/end after start/);
  });

  it('list_automations + run status: scoped, cross-workspace id not-found', async () => {
    const list = await tool('list_automations').execute({}, ctxA);
    expect(list.automations.map((a: any) => a.id)).toEqual(['au-a']);
    expect(list.automations[0].erroredEnrollments).toBe(1);

    const status = await tool('get_automation_run_status').execute({}, ctxA);
    expect(status.erroredEnrollments.map((e: any) => e.id)).toEqual(['e-a']);
    expect(status.failedWorkflowRuns.map((r: any) => r.id)).toEqual(['r-a']);
    expect(status.healthy).toBe(false);

    await expect(tool('get_automation_run_status').execute({ automationId: 'au-b' }, ctxA)).rejects.toThrow(/not found/);
    await expect(tool('get_automation_run_status').execute({ workflowId: 'w-b' }, ctxA)).rejects.toThrow(/not found/);
  });
});

describe('send_sms gating', () => {
  it('not offered while ENABLE_SMS is not true; insight tools registered', () => {
    const prev = process.env.ENABLE_SMS;
    delete process.env.ENABLE_SMS;
    try {
      const registry = new ToolRegistry();
      const names = registry.getOpenAIToolDeclarations().map((d) => d.function.name);
      expect(names).not.toContain('send_sms');
      expect(names).toContain('get_contact_timeline');
      expect(names).toContain('check_suppression');
      expect(registry.getTool('send_sms')).toBeUndefined();
    } finally {
      if (prev !== undefined) process.env.ENABLE_SMS = prev;
    }
  });
});

describe('jobs status + retry scoping', () => {
  it('status only includes own workspace failures; queue mode honest', async () => {
    const status = await getJobsStatus('ws-a');
    expect(status.queueMode).toBe('in-process-fallback');
    expect(status.counts).toMatchObject({
      failedWorkflowRuns: 1, erroredEnrollments: 1,
      failedCampaignRecipients: 1, failedScheduledTaskRuns: 1,
    });
    expect(status.failedWorkflowRuns[0].id).toBe('r-a');
    expect(status.failedCampaignRecipients[0].id).toBe('cr-a');
    expect(status.failedScheduledTaskRuns[0].retryable).toBe(false);
    expect(status.healthy).toBe(false);
  });

  it('retry of other workspace run/recipient is null (404), sent recipient refuses', async () => {
    expect(await retryWorkflowRun('ws-a', 'r-b')).toBeNull();
    expect(await retryCampaignRecipient('ws-a', 'cr-b')).toBeNull();
    await expect(retryCampaignRecipient('ws-a', 'cr-sent')).rejects.toMatchObject({ status: 409 });
  });
});

describe('validation schemas', () => {
  it('rejects bad payloads, accepts good ones, passthrough preserves extras', () => {
    expect(GdprAccountDeleteSchema.safeParse({ confirm: 'delete' }).success).toBe(false);
    expect(GdprAccountDeleteSchema.safeParse({ confirm: 'DELETE' }).success).toBe(true);
    expect(TeamInviteSchema.safeParse({ email: 'nope' }).success).toBe(false);
    expect(TeamInviteSchema.safeParse({ email: 'a@b.co', role: 'owner' }).success).toBe(false);
    expect(TeamInviteSchema.safeParse({ email: 'a@b.co', role: 'admin' }).success).toBe(true);
    expect(CampaignCreateSchema.safeParse({ name: 'x', subject: 'y' }).success).toBe(false);
    const ok = CampaignCreateSchema.safeParse({ name: 'x', subject: 'y', blockJson: {}, extra: 1 });
    expect(ok.success).toBe(true);
    if (ok.success) expect((ok.data as any).extra).toBe(1);
    expect(ListImportSchema.safeParse({ rows: Array(5001).fill({}) }).success).toBe(false);
    expect(ListImportSchema.safeParse({ rows: [{ email: 'a@b.co' }] }).success).toBe(true);
    expect(AutomationEnrollBulkSchema.safeParse({}).success).toBe(false);
    expect(AutomationEnrollBulkSchema.safeParse({ tag: 'vip' }).success).toBe(true);
    expect(FeedbackCreateSchema.safeParse({ body: '  ' }).success).toBe(false);
    expect(FeedbackCreateSchema.safeParse({ body: 'hi', kind: 'spam' }).success).toBe(false);
  });
});
