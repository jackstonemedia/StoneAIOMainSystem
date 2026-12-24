/**
 * Phase 2 Slice 3 — Today queue, onboarding first win, feedback.
 *
 * Pins: true awaiting-reply count across both conversation stores (not
 * capped at 5), timezone day boundary, cancelled appointments excluded,
 * deals with an open task excluded, per-section error isolation (one
 * failure never zeros the rest), approvals true total with legacy
 * AIAction excluded while the legacy flag is off, onboarding type/progress
 * persistence, honest skip ≠ complete, save failure ≠ complete, settings
 * workspace error honesty + validated type + seeded stage flags, and
 * feedback create/list workspace scope.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

process.env.CHANNEL_ENCRYPTION_KEY = 'ab'.repeat(32);
delete process.env.FEATURE_LEGACY_AI;

const WS = 'ws_today';
const NOW = new Date('2026-12-17T06:30:00Z'); // Dec 16, 22:30 in Los Angeles
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000);

const state = vi.hoisted(() => ({
  workspace: null as any,
  workspaceUpdateFails: false,
  convos: [] as any[],
  inboxConvos: [] as any[],
  tasks: [] as any[],
  taskCountFails: false,
  appointments: [] as any[],
  deals: [] as any[],
  toolCalls: [] as any[],
  legacyActions: 0,
  captureEvents: [] as any[],
  captureSources: [] as any[],
  automations: [] as any[],
  enrollments: [] as any[],
  invoices: [] as any[],
  estimates: [] as any[],
  jobs: [] as any[],
  feedback: [] as any[],
  contacts: [] as any[],
  companies: [] as any[],
  seededStages: [] as any[],
  pipeline: null as any,
}));

vi.mock('../../infrastructure/database/client.js', () => ({
  db: {
    workspace: {
      findUnique: vi.fn(async () => state.workspace),
      update: vi.fn(async ({ data }: any) => {
        if (state.workspaceUpdateFails) throw new Error('db down');
        state.workspace = { ...state.workspace, ...data };
        return state.workspace;
      }),
      create: vi.fn(async ({ data }: any) => {
        state.workspace = { id: WS, plan: 'free', ...data };
        return state.workspace;
      }),
    },
    workspaceMember: { findFirst: vi.fn(async () => null) },
    pipeline: {
      findFirst: vi.fn(async () => state.pipeline),
      create: vi.fn(async ({ data }: any) => {
        state.pipeline = { id: 'pipe_1', ...data };
        return state.pipeline;
      }),
    },
    pipelineStage: {
      create: vi.fn(async ({ data }: any) => {
        state.seededStages.push(data);
        return { id: `stage_${state.seededStages.length}`, ...data };
      }),
    },
    conversation: {
      findMany: vi.fn(async ({ where }: any) =>
        state.convos.filter((c) => c.workspaceId === where.workspaceId && c.status === where.status)),
    },
    inboxConversation: {
      findMany: vi.fn(async ({ where }: any) =>
        state.inboxConvos.filter((c) => c.workspaceId === where.workspaceId && c.status === where.status)),
    },
    task: {
      count: vi.fn(async ({ where }: any) => {
        if (state.taskCountFails) throw new Error('task table down');
        return state.tasks.filter((t) => {
          if (t.workspaceId !== where.workspaceId || t.status === 'completed' || !t.dueDate) return false;
          if (where.dueDate.lte && t.dueDate > where.dueDate.lte) return false;
          if (where.dueDate.lt && t.dueDate >= where.dueDate.lt) return false;
          return true;
        }).length;
      }),
      findMany: vi.fn(async ({ where, take }: any) =>
        state.tasks
          .filter((t) => t.workspaceId === where.workspaceId && t.status !== 'completed'
            && t.dueDate && t.dueDate <= where.dueDate.lte)
          .sort((a, b) => a.dueDate - b.dueDate)
          .slice(0, take ?? 100)),
    },
    appointment: {
      findMany: vi.fn(async ({ where }: any) =>
        state.appointments.filter((a) =>
          a.workspaceId === where.workspaceId
          && a.startTime >= where.startTime.gte && a.startTime <= where.startTime.lte
          && !where.status.notIn.includes(a.status))),
    },
    deal: {
      findMany: vi.fn(async ({ where }: any) =>
        state.deals.filter((d) => {
          if (d.workspaceId !== where.workspaceId) return false;
          if (where.status.notIn.includes(d.status)) return false;
          if (d.pipelineStage?.isWon || d.pipelineStage?.isLost) return false;
          // tasks: { none: { status: { not: 'completed' } } }
          if ((d.tasks ?? []).some((t: any) => t.status !== 'completed')) return false;
          return true;
        })),
    },
    assistantToolCall: {
      count: vi.fn(async ({ where }: any) =>
        state.toolCalls.filter((t) => t.workspaceId === where.workspaceId && t.status === where.status).length),
      findMany: vi.fn(async ({ where, take }: any) =>
        state.toolCalls
          .filter((t) => t.workspaceId === where.workspaceId && t.status === where.status)
          .slice(0, take ?? 100)),
    },
    aIAction: { count: vi.fn(async () => state.legacyActions) },
    customerInvoice: {
      findMany: vi.fn(async ({ where }: any) =>
        state.invoices.filter((r) => {
          if (r.workspaceId !== where.workspaceId) return false;
          if (where.status === 'paid') {
            return r.status === 'paid' && r.paidAt >= where.paidAt.gte && r.paidAt <= where.paidAt.lte;
          }
          return where.status.in.includes(r.status);
        })),
    },
    estimate: {
      findMany: vi.fn(async ({ where }: any) =>
        state.estimates.filter((r) =>
          r.workspaceId === where.workspaceId && r.status === 'sent'
          && (!r.expiresAt || r.expiresAt > new Date('2026-12-17T06:30:00Z')))),
    },
    serviceJob: {
      findMany: vi.fn(async ({ where }: any) =>
        state.jobs.filter((r) =>
          r.workspaceId === where.workspaceId && where.status.in.includes(r.status)
          && r.scheduledStart >= where.scheduledStart.gte
          && r.scheduledStart <= where.scheduledStart.lte)),
    },
    captureEvent: {
      findMany: vi.fn(async ({ where }: any) =>
        state.captureEvents.filter((e) => e.workspaceId === where.workspaceId && e.createdAt >= where.createdAt.gte)),
      findFirst: vi.fn(async ({ where }: any) =>
        state.captureEvents
          .filter((e) => e.workspaceId === where.workspaceId && e.status === where.status)
          .sort((a, b) => b.createdAt - a.createdAt)[0] ?? null),
    },
    captureSource: {
      findMany: vi.fn(async ({ where }: any) =>
        state.captureSources.filter((s) => s.workspaceId === where.workspaceId)),
    },
    automation: {
      count: vi.fn(async ({ where }: any) =>
        state.automations.filter((a) => a.workspaceId === where.workspaceId && a.status === where.status).length),
    },
    automationEnrollment: {
      count: vi.fn(async ({ where }: any) =>
        state.enrollments.filter((e) => e.workspaceId === where.workspaceId && e.exitedAt === null).length),
      findMany: vi.fn(async ({ where, take }: any) =>
        state.enrollments
          .filter((e) => e.workspaceId === where.workspaceId && e.exitedAt === null && e.lastError)
          .slice(0, take ?? 100)),
    },
    contact: {
      findFirst: vi.fn(async ({ where }: any) =>
        state.contacts.find((c) => c.id === where.id && c.workspaceId === where.workspaceId) ?? null),
    },
    company: {
      findFirst: vi.fn(async ({ where }: any) =>
        state.companies.find((c) => c.id === where.id && c.workspaceId === where.workspaceId) ?? null),
    },
    feedbackItem: {
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `fb_${state.feedback.length + 1}`, createdAt: new Date(), ...data };
        state.feedback.push(row);
        return row;
      }),
      findMany: vi.fn(async ({ where, take }: any) =>
        state.feedback
          .filter((f) => f.workspaceId === where.workspaceId
            && (!where.status || f.status === where.status)
            && (!where.contactId || f.contactId === where.contactId))
          .slice(0, take ?? 100)),
      findFirst: vi.fn(async ({ where }: any) =>
        state.feedback.find((f) => f.id === where.id && f.workspaceId === where.workspaceId) ?? null),
      update: vi.fn(async ({ where, data }: any) => {
        const row = state.feedback.find((f) => f.id === where.id);
        Object.assign(row, data);
        return row;
      }),
      delete: vi.fn(async ({ where }: any) => {
        const idx = state.feedback.findIndex((f) => f.id === where.id);
        const [row] = state.feedback.splice(idx, 1);
        return row;
      }),
    },
  },
}));

import { getTodayQueue } from '../services/business.service.js';
import onboardingRouter from '../routes/onboarding.routes.js';
import feedbackRouter from '../routes/feedback.routes.js';
import settingsRouter from '../routes/settings.routes.js';

function seedToday() {
  state.convos = Array.from({ length: 7 }, (_, i) => ({
    id: `cv_${i}`, workspaceId: WS, status: 'open', subject: `Q${i}`, contactId: `ct_${i}`,
    contact: { id: `ct_${i}`, firstName: `Cust${i}`, lastName: 'A', email: null },
    messages: [{ direction: 'inbound', body: `help ${i}`, createdAt: hoursAgo(i + 1) }],
  }));
  // Answered thread + closed thread must not count.
  state.convos.push({
    id: 'cv_answered', workspaceId: WS, status: 'open', subject: null, contactId: null,
    contact: null, messages: [{ direction: 'outbound', body: 'done', createdAt: hoursAgo(1) }],
  });
  state.inboxConvos = [
    {
      id: 'ib_1', workspaceId: WS, status: 'open', subject: null, crmContactId: null,
      inboxContact: { name: 'Visitor', email: null },
      messages: [{ senderType: 'contact', content: 'hi there', createdAt: hoursAgo(30) }],
    },
    {
      id: 'ib_2', workspaceId: WS, status: 'open', subject: null, crmContactId: null,
      inboxContact: { name: 'Visitor2', email: null },
      messages: [{ senderType: 'agent', content: 'answered', createdAt: hoursAgo(2) }],
    },
  ];
  state.tasks = [
    { id: 'tk_1', workspaceId: WS, title: 'Call back', status: 'pending', dueDate: hoursAgo(5), contactId: 'ct_1', contact: { firstName: 'Cust1', lastName: 'A' }, deal: null },
    { id: 'tk_2', workspaceId: WS, title: 'Done thing', status: 'completed', dueDate: hoursAgo(5), contact: null, deal: null },
    { id: 'tk_3', workspaceId: WS, title: 'Future', status: 'pending', dueDate: daysAgo(-3), contact: null, deal: null },
  ];
  state.appointments = [
    // Dec 16 17:00 PST — today in Los Angeles, Dec 17 in UTC.
    { id: 'ap_today', workspaceId: WS, title: 'Job visit', status: 'confirmed', startTime: new Date('2026-12-17T01:00:00Z'), endTime: new Date('2026-12-17T02:00:00Z'), contactId: null, contact: null },
    // Same local day but cancelled — excluded.
    { id: 'ap_cancelled', workspaceId: WS, title: 'Cancelled job', status: 'cancelled', startTime: new Date('2026-12-17T03:00:00Z'), endTime: new Date('2026-12-17T04:00:00Z'), contactId: null, contact: null },
    // Dec 17 01:00 PST — tomorrow in Los Angeles.
    { id: 'ap_tomorrow', workspaceId: WS, title: 'Tomorrow job', status: 'confirmed', startTime: new Date('2026-12-17T09:00:00Z'), endTime: new Date('2026-12-17T10:00:00Z'), contactId: null, contact: null },
  ];
  state.deals = [
    { id: 'dl_open', workspaceId: WS, title: 'No next step', amount: 500, status: 'open', closeDate: daysAgo(-5), updatedAt: daysAgo(20), pipelineStage: { name: 'Proposal', isWon: false, isLost: false }, contact: null, tasks: [] },
    { id: 'dl_task', workspaceId: WS, title: 'Has follow-up', amount: 900, status: 'open', closeDate: daysAgo(-2), updatedAt: daysAgo(1), pipelineStage: { name: 'Proposal', isWon: false, isLost: false }, contact: null, tasks: [{ status: 'pending' }] },
    { id: 'dl_done_task', workspaceId: WS, title: 'Only done task', amount: 100, status: 'open', closeDate: null, updatedAt: daysAgo(30), pipelineStage: null, contact: null, tasks: [{ status: 'completed' }] },
    { id: 'dl_won', workspaceId: WS, title: 'Won deal', amount: 100, status: 'open', closeDate: null, updatedAt: daysAgo(1), pipelineStage: { name: 'Closed', isWon: true, isLost: false }, contact: null, tasks: [] },
  ];
  state.toolCalls = Array.from({ length: 8 }, (_, i) => ({
    id: `tc_${i}`, workspaceId: WS, status: 'pending', toolName: 'send_email', risk: 'send', createdAt: hoursAgo(i),
  }));
  state.legacyActions = 3;
  state.captureEvents = [
    { id: 'ce_1', workspaceId: WS, kind: 'form', status: 'accepted', createdAt: hoursAgo(2), contactId: 'ct_1' },
    { id: 'ce_2', workspaceId: WS, kind: 'form', status: 'duplicate', createdAt: hoursAgo(3), contactId: null },
    { id: 'ce_3', workspaceId: WS, kind: 'booking', status: 'spam', createdAt: hoursAgo(4), contactId: null },
  ];
  state.captureSources = [
    { id: 'cs_1', workspaceId: WS, kind: 'form', label: 'Website', enabled: true },
    { id: 'cs_2', workspaceId: WS, kind: 'qr', label: 'Truck', enabled: false },
  ];
  state.automations = [{ id: 'au_1', workspaceId: WS, status: 'ACTIVE' }];
  state.invoices = [
    // Paid Dec 16 17:00 PST — today in Los Angeles (Dec 17 in UTC).
    { id: 'inv_paid_today', workspaceId: WS, title: 'Heater install', status: 'paid', currency: 'USD', totalCents: 189000, amountPaidCents: 189000, paidAt: new Date('2026-12-17T01:00:00Z'), dueDate: null, dealId: 'dl_open', contactId: 'ct_1', contact: { firstName: 'Cust1', lastName: 'A' } },
    // Paid Dec 15 PST — not today.
    { id: 'inv_paid_old', workspaceId: WS, title: 'Old job', status: 'paid', currency: 'USD', totalCents: 50000, amountPaidCents: 50000, paidAt: daysAgo(2), dueDate: null, dealId: null, contactId: null, contact: null },
    // Sent, partly paid, overdue: balance 150000.
    { id: 'inv_overdue', workspaceId: WS, title: 'Panel upgrade', status: 'sent', currency: 'USD', totalCents: 200000, amountPaidCents: 50000, paidAt: null, dueDate: daysAgo(3), dealId: null, contactId: 'ct_2', contact: { firstName: 'Cust2', lastName: 'B' } },
    // Sent, not due yet: balance 42500.
    { id: 'inv_open', workspaceId: WS, title: 'Drain repair', status: 'sent', currency: 'USD', totalCents: 42500, amountPaidCents: 0, paidAt: null, dueDate: daysAgo(-5), dealId: null, contactId: null, contact: null },
    // Draft + void + other workspace never count as owed.
    { id: 'inv_draft', workspaceId: WS, title: 'Draft', status: 'draft', currency: 'USD', totalCents: 99900, amountPaidCents: 0, paidAt: null, dueDate: daysAgo(1), dealId: null, contactId: null, contact: null },
    { id: 'inv_other', workspaceId: 'ws_other', title: 'Other', status: 'sent', currency: 'USD', totalCents: 99900, amountPaidCents: 0, paidAt: null, dueDate: daysAgo(1), dealId: null, contactId: null, contact: null },
  ];
  state.estimates = [
    { id: 'est_open', workspaceId: WS, title: 'Bathroom remodel', status: 'sent', currency: 'USD', totalCents: 540000, sentAt: daysAgo(2), expiresAt: daysAgo(-10), dealId: 'dl_open', contactId: 'ct_1', contact: { firstName: 'Cust1', lastName: 'A' } },
    { id: 'est_expired', workspaceId: WS, title: 'Expired quote', status: 'sent', currency: 'USD', totalCents: 100000, sentAt: daysAgo(20), expiresAt: daysAgo(1), dealId: null, contactId: null, contact: null },
    { id: 'est_approved', workspaceId: WS, title: 'Approved quote', status: 'approved', currency: 'USD', totalCents: 100000, sentAt: daysAgo(2), expiresAt: null, dealId: null, contactId: null, contact: null },
  ];
  state.jobs = [
    { id: 'job_today', workspaceId: WS, title: 'Heater install', status: 'in_progress', scheduledStart: new Date('2026-12-17T01:00:00Z'), dealId: null, contactId: 'ct_1', contact: { firstName: 'Cust1', lastName: 'A' } },
    { id: 'job_done', workspaceId: WS, title: 'Finished', status: 'completed', scheduledStart: new Date('2026-12-17T02:00:00Z'), dealId: null, contactId: null, contact: null },
    { id: 'job_tomorrow', workspaceId: WS, title: 'Tomorrow', status: 'scheduled', scheduledStart: new Date('2026-12-17T17:00:00Z'), dealId: null, contactId: null, contact: null },
  ];
  state.enrollments = [
    { id: 'en_1', workspaceId: WS, automationId: 'au_1', exitedAt: null, lastError: 'mailbox disconnected', enrolledAt: daysAgo(1), automation: { id: 'au_1', name: 'New lead follow-up' } },
    { id: 'en_2', workspaceId: WS, automationId: 'au_1', exitedAt: null, lastError: null, enrolledAt: daysAgo(1), automation: { id: 'au_1', name: 'New lead follow-up' } },
  ];
}

describe('getTodayQueue', () => {
  beforeEach(() => {
    seedToday();
    state.taskCountFails = false;
  });

  it('awaiting reply: true count across both stores, oldest first, top 5 shown', async () => {
    const today = await getTodayQueue(WS, 'America/Los_Angeles', NOW);
    const s = today.sections.awaitingReply;
    expect(s.status).toBe('ok');
    expect(s.count).toBe(8); // 7 conversation + 1 inbox, not capped at 5
    expect(s.items).toHaveLength(5);
    expect(s.items[0].id).toBe('ib_1'); // waiting 30h, oldest
    expect(s.items[0].waitMinutes).toBe(30 * 60);
  });

  it('appointments: viewer-timezone day boundary, cancelled excluded', async () => {
    const today = await getTodayQueue(WS, 'America/Los_Angeles', NOW);
    const s = today.sections.appointmentsToday;
    expect(s.count).toBe(1);
    expect(s.items[0].id).toBe('ap_today');
  });

  it('tasks due: overdue+today only, completed and future excluded', async () => {
    const today = await getTodayQueue(WS, 'America/Los_Angeles', NOW);
    expect(today.sections.tasksDue.count).toBe(1);
    expect(today.sections.tasksDue.overdueCount).toBe(1);
  });

  it('deals needing next step: open task excludes, won stage excludes, close-soon first', async () => {
    const today = await getTodayQueue(WS, 'America/Los_Angeles', NOW);
    const s = today.sections.dealsNeedingNextStep;
    expect(s.count).toBe(2);
    expect(s.items.map((d: any) => d.id)).toEqual(['dl_open', 'dl_done_task']);
  });

  it('approvals: true total, legacy AIAction excluded while legacy flag is off', async () => {
    const today = await getTodayQueue(WS, 'America/Los_Angeles', NOW);
    expect(today.sections.approvals.count).toBe(8);
    expect(today.sections.approvals.legacyCount).toBe(0);
    expect(today.sections.approvals.items).toHaveLength(5);
  });

  it('capture + recipe health report real numbers', async () => {
    const today = await getTodayQueue(WS, 'America/Los_Angeles', NOW);
    expect(today.sections.captureHealth.count).toBe(1);
    expect(today.sections.captureHealth.duplicates7d).toBe(1);
    expect(today.sections.captureHealth.spam7d).toBe(1);
    expect(today.sections.captureHealth.sourcesEnabled).toBe(1);
    expect(today.sections.recipeHealth.activeAutomations).toBe(1);
    expect(today.sections.recipeHealth.errorCount).toBe(1);
  });

  it('captureHealth items: newest accepted captures as new leads, top 5, count is the 7d total', async () => {
    state.captureEvents = [
      ...Array.from({ length: 7 }, (_, i) => ({
        id: `ce_lead_${i}`, workspaceId: WS, kind: 'form', status: 'accepted',
        createdAt: hoursAgo(i + 1), contactId: `ct_lead_${i}`, captureSourceId: 'cs_1',
        contact: { id: `ct_lead_${i}`, firstName: `Lead${i}`, lastName: 'New', email: `lead${i}@example.com` },
        captureSource: { id: 'cs_1', label: 'Website contact form', kind: 'form' },
      })),
      // Duplicate/spam/old/other-workspace captures are never new leads.
      { id: 'ce_dup', workspaceId: WS, kind: 'form', status: 'duplicate', createdAt: hoursAgo(1), contactId: 'ct_lead_0', contact: null, captureSource: null },
      { id: 'ce_spam', workspaceId: WS, kind: 'widget', status: 'spam', createdAt: hoursAgo(1), contactId: null, contact: null, captureSource: null },
      { id: 'ce_old', workspaceId: WS, kind: 'form', status: 'accepted', createdAt: daysAgo(9), contactId: 'ct_old', contact: null, captureSource: null },
      { id: 'ce_other', workspaceId: 'ws_other', kind: 'form', status: 'accepted', createdAt: hoursAgo(1), contactId: 'ct_x', contact: null, captureSource: null },
      // Accepted with no linked contact still surfaces, linking to the inbox.
      { id: 'ce_nocontact', workspaceId: WS, kind: 'booking', status: 'accepted', createdAt: hoursAgo(0.5), contactId: null, contact: null, captureSource: null },
    ];
    const today = await getTodayQueue(WS, 'America/Los_Angeles', NOW);
    const s = today.sections.captureHealth;
    expect(s.count).toBe(8); // 7 leads + 1 no-contact, true 7d accepted total
    expect(s.items).toHaveLength(5);
    expect(s.items.map((i: any) => i.id)).toEqual(['ce_nocontact', 'ce_lead_0', 'ce_lead_1', 'ce_lead_2', 'ce_lead_3']);
    expect(s.items[0]).toMatchObject({ contactId: null, contactName: 'New lead', sourceLabel: 'Booking', href: '/conversations' });
    expect(s.items[1]).toMatchObject({
      contactId: 'ct_lead_0', contactName: 'Lead0 New', contactEmail: 'lead0@example.com',
      sourceLabel: 'Website contact form', href: '/crm/contacts/ct_lead_0',
    });
    expect(new Date(s.items[1].capturedAt).getTime()).toBe(hoursAgo(1).getTime());
  });

  it('money today: collected in workspace tz, owed balance + overdue, estimates awaiting, jobs today', async () => {
    const today = await getTodayQueue(WS, 'America/Los_Angeles', NOW);
    const s: any = today.sections.moneyToday;
    expect(s.status).toBe('ok');
    expect(s.collectedTodayCents).toBe(189000);
    expect(s.collectedTodayCount).toBe(1);
    expect(s.owedCents).toBe(192500);
    expect(s.owedCount).toBe(2);
    expect(s.overdueCents).toBe(150000);
    expect(s.overdueCount).toBe(1);
    expect(s.estimatesAwaitingCents).toBe(540000);
    expect(s.estimatesAwaitingCount).toBe(1);
    expect(s.jobsTodayCount).toBe(1);
    expect(s.currency).toBe('USD');
    expect(s.collectedItems[0].link).toBe('/crm/opportunities/dl_open');
    expect(s.owedItems[0]).toMatchObject({ id: 'inv_overdue', amountCents: 150000, overdue: true });
  });

  it('section error isolation: one failure never zeros the rest', async () => {
    state.taskCountFails = true;
    const today = await getTodayQueue(WS, 'America/Los_Angeles', NOW);
    expect(today.sections.tasksDue.status).toBe('error');
    expect(today.sections.tasksDue.count).toBeNull();
    expect(today.sections.awaitingReply.status).toBe('ok');
    expect(today.sections.awaitingReply.count).toBe(8);
    expect(today.sections.appointmentsToday.count).toBe(1);
  });
});

function app(userId = 'user_owner', userRole = 'owner') {
  const a = express();
  a.use(express.json());
  a.use((req: any, _res: any, next: any) => {
    req.userId = userId;
    req.workspaceId = WS;
    req.userRole = userRole;
    next();
  });
  a.use('/onboarding', onboardingRouter);
  a.use('/feedback', feedbackRouter);
  a.use('/settings', settingsRouter);
  return a;
}

describe('Onboarding first win', () => {
  beforeEach(() => {
    state.workspace = {
      id: WS, name: 'New Co', ownerId: 'user_owner', plan: 'free',
      onboardingCompletedAt: null, onboardingSkippedAt: null,
      onboardingProgressJson: null, businessType: null,
    };
    state.workspaceUpdateFails = false;
    state.pipeline = null;
    state.seededStages = [];
  });

  it('progress saves business type + step and status returns it with a recipe suggestion', async () => {
    const res = await request(app()).put('/onboarding/progress').send({
      progress: { step: 2, answers: { businessName: 'Acme HVAC', businessType: 'home-services', goal: 'fewer-no-shows' } },
    });
    expect(res.status).toBe(200);
    expect(state.workspace.businessType).toBe('home-services');
    expect(state.workspace.name).toBe('Acme HVAC');

    const status = await request(app()).get('/onboarding/status');
    expect(status.body.progress.step).toBe(2);
    expect(status.body.progress.answers.goal).toBe('fewer-no-shows');
    expect(status.body.recommendedRecipeKey).toBe('appointment-reminder-noshow');
    expect(status.body.shouldRedirect).toBe(true);
  });

  it('invalid business type is rejected, nothing saved', async () => {
    const res = await request(app()).put('/onboarding/progress').send({
      progress: { step: 2, answers: { businessType: 'not-a-type' } },
    });
    // sanitize drops the invalid answer type; explicit field is validated.
    const res2 = await request(app()).put('/onboarding/progress').send({ businessType: 'not-a-type' });
    expect(res2.status).toBe(400);
    expect(state.workspace.businessType).toBeNull();
    expect(res.status).toBe(200);
  });

  it('skip is honest: not complete, no forced redirect, progress kept for resume', async () => {
    await request(app()).put('/onboarding/progress').send({
      progress: { step: 2, answers: { businessName: 'Acme', businessType: 'local' } },
    });
    const res = await request(app()).post('/onboarding/skip').send({
      progress: { step: 2, answers: { businessName: 'Acme', businessType: 'local' } },
    });
    expect(res.status).toBe(200);
    expect(state.workspace.onboardingCompletedAt).toBeNull();
    expect(state.workspace.onboardingSkippedAt).toBeInstanceOf(Date);

    const status = await request(app()).get('/onboarding/status');
    expect(status.body.completed).toBe(false);
    expect(status.body.skipped).toBe(true);
    expect(status.body.shouldRedirect).toBe(false);
    expect(status.body.progress.step).toBe(2);
  });

  it('complete after skip finishes setup and clears the skip', async () => {
    await request(app()).post('/onboarding/skip').send({});
    const res = await request(app()).post('/onboarding/complete').send({
      progress: { step: 6, answers: { businessName: 'Acme', businessType: 'local' } },
    });
    expect(res.status).toBe(200);
    expect(res.body.completed).toBe(true);
    expect(state.workspace.onboardingSkippedAt).toBeNull();
  });

  it('save failure returns 500 and does not mark complete', async () => {
    state.workspaceUpdateFails = true;
    const res = await request(app()).post('/onboarding/complete').send({});
    expect(res.status).toBe(500);
    expect(state.workspace.onboardingCompletedAt).toBeNull();
  });

  it('non-owner cannot save progress or complete (invitees never forced)', async () => {
    const progress = await request(app('user_invitee')).put('/onboarding/progress').send({
      progress: { step: 2, answers: {} },
    });
    expect(progress.status).toBe(403);
    const status = await request(app('user_invitee')).get('/onboarding/status');
    expect(status.body.shouldRedirect).toBe(false);
    expect(status.body.isOwner).toBe(false);
  });
});

describe('Settings workspace honesty', () => {
  beforeEach(() => {
    state.workspace = {
      id: WS, name: 'Real Co', ownerId: 'user_owner', plan: 'free',
      onboardingCompletedAt: null, businessType: null,
    };
    state.pipeline = null;
    state.seededStages = [];
  });

  it('GET missing workspace is a 404, never a fabricated Pro workspace', async () => {
    state.workspace = null;
    const res = await request(app()).get('/settings/workspace');
    expect(res.status).toBe(404);
    expect(JSON.stringify(res.body)).not.toContain('pro');
  });

  it('PUT saves validated business type (type alias) and seeds flagged stages', async () => {
    const res = await request(app()).put('/settings/workspace').send({ name: 'Acme', type: 'agency' });
    expect(res.status).toBe(200);
    expect(state.workspace.businessType).toBe('agency');
    const won = state.seededStages.find((s) => s.name === 'Won');
    const lost = state.seededStages.find((s) => s.name === 'Lost');
    expect(won.isWon).toBe(true);
    expect(lost.isLost).toBe(true);
  });

  it('PUT invalid business type is a 400', async () => {
    const res = await request(app()).put('/settings/workspace').send({ type: 'bogus' });
    expect(res.status).toBe(400);
  });
});

describe('Feedback', () => {
  beforeEach(() => {
    state.feedback = [];
    state.contacts = [{ id: 'ct_1', workspaceId: WS }];
    state.companies = [{ id: 'co_1', workspaceId: WS }];
  });

  it('create + list are workspace-scoped', async () => {
    const created = await request(app()).post('/feedback').send({
      kind: 'bug', body: 'Calendar button does nothing', pageUrl: '/dashboard', contactId: 'ct_1',
    });
    expect(created.status).toBe(201);
    expect(created.body.workspaceId).toBe(WS);
    expect(created.body.status).toBe('open');
    expect(created.body.source).toBe('in_app');

    state.feedback.push({ id: 'fb_other', workspaceId: 'ws_other', kind: 'feedback', body: 'other', status: 'open' });
    const list = await request(app()).get('/feedback');
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0].body).toContain('Calendar');
  });

  it('rejects empty body, bad kind, and another workspace contact', async () => {
    expect((await request(app()).post('/feedback').send({ body: '  ' })).status).toBe(400);
    expect((await request(app()).post('/feedback').send({ kind: 'spam', body: 'x' })).status).toBe(400);
    const cross = await request(app()).post('/feedback').send({ body: 'x', contactId: 'ct_elsewhere' });
    expect(cross.status).toBe(400);
    expect(state.feedback).toHaveLength(0);
  });

  it('PATCH triages status/kind, validated and workspace-scoped', async () => {
    state.feedback = [
      { id: 'fb_1', workspaceId: WS, userId: 'user_member', kind: 'feedback', body: 'x', status: 'open' },
      { id: 'fb_other', workspaceId: 'ws_other', userId: 'user_x', kind: 'bug', body: 'y', status: 'open' },
    ];
    const patched = await request(app('user_member', 'member')).patch('/feedback/fb_1').send({ status: 'triaged', kind: 'bug' });
    expect(patched.status).toBe(200);
    expect(patched.body).toMatchObject({ id: 'fb_1', status: 'triaged', kind: 'bug' });
    expect(state.feedback[0].status).toBe('triaged');

    expect((await request(app()).patch('/feedback/fb_1').send({ status: 'closed' })).status).toBe(400);
    expect((await request(app()).patch('/feedback/fb_1').send({ kind: 'spam' })).status).toBe(400);
    expect((await request(app()).patch('/feedback/fb_1').send({})).status).toBe(400);
    expect((await request(app()).patch('/feedback/fb_1').send({ body: 'rewrite' })).status).toBe(400);
    expect(state.feedback[0].body).toBe('x'); // body is not patchable
    // Another workspace's item and a missing item are both 404.
    expect((await request(app()).patch('/feedback/fb_other').send({ status: 'done' })).status).toBe(404);
    expect((await request(app()).patch('/feedback/fb_missing').send({ status: 'done' })).status).toBe(404);
    expect(state.feedback[1].status).toBe('open');
  });

  it('DELETE: creator or owner/admin only, workspace-scoped', async () => {
    state.feedback = [
      { id: 'fb_mine', workspaceId: WS, userId: 'user_member', kind: 'feedback', body: 'x', status: 'open' },
      { id: 'fb_theirs', workspaceId: WS, userId: 'user_other', kind: 'bug', body: 'y', status: 'open' },
      { id: 'fb_other_ws', workspaceId: 'ws_other', userId: 'user_member', kind: 'bug', body: 'z', status: 'open' },
    ];
    // A plain member cannot delete someone else's item.
    expect((await request(app('user_member', 'member')).delete('/feedback/fb_theirs')).status).toBe(403);
    expect(state.feedback).toHaveLength(3);
    // Creator can delete their own; admin can delete anyone's in-workspace.
    expect((await request(app('user_member', 'member')).delete('/feedback/fb_mine')).status).toBe(200);
    expect((await request(app('user_admin', 'admin')).delete('/feedback/fb_theirs')).status).toBe(200);
    // Cross-workspace is 404 even for the creator; missing is 404.
    expect((await request(app('user_member', 'member')).delete('/feedback/fb_other_ws')).status).toBe(404);
    expect((await request(app()).delete('/feedback/fb_missing')).status).toBe(404);
    expect(state.feedback.map((f) => f.id)).toEqual(['fb_other_ws']);
  });
});
