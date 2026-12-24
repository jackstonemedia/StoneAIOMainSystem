import { describe, it, expect, vi, beforeEach } from 'vitest';

// Phase 2 Slice 2 — Recipes + automations honesty.
// Fake-db pattern mirrors automation-runner.test.ts.

const fakeDb = vi.hoisted(() => {
  const workspaces: any[] = [{ id: 'ws1', plan: 'complete', subscriptionStatus: 'active' }];
  const automations: any[] = [];
  const enrollments: any[] = [];
  const contacts: any[] = [];
  const appointments: any[] = [];
  const stages: any[] = [];
  const emailEvents: any[] = [];
  const businessProfiles: any[] = [{ id: 'bp1', workspaceId: 'ws1', businessName: 'Bright Plumbing', physicalAddress: '1 Main St, Austin, TX 78701' }];
  const contactEvents: any[] = [];
  let seq = 0;
  const nextId = () => `id-${++seq}`;
  const match = (row: any, where: any): boolean => {
    if (!where) return true;
    return Object.entries(where).every(([k, v]) => {
      if (v !== null && typeof v === 'object' && !(v instanceof Date) && !Array.isArray(v)) {
        const o = v as any;
        if ('in' in o) return o.in.includes(row[k]);
        if ('notIn' in o) return !o.notIn.includes(row[k]);
        if ('lte' in o && !(row[k] != null && +new Date(row[k]) <= +new Date(o.lte))) return false;
        if ('gt' in o && !(row[k] != null && +new Date(row[k]) > +new Date(o.gt))) return false;
        if ('gte' in o && !(row[k] != null && +new Date(row[k]) >= +new Date(o.gte))) return false;
        if ('lt' in o && !(row[k] != null && +new Date(row[k]) < +new Date(o.lt))) return false;
        return true;
      }
      return row[k] === v;
    });
  };
  const table = (rows: any[], defaults: () => any = () => ({})) => ({
    findMany: async ({ where, orderBy, take }: any = {}) => {
      let out = rows.filter((r) => match(r, where));
      if (orderBy?.enrolledAt === 'desc') out = [...out].sort((a, b) => +new Date(b.enrolledAt) - +new Date(a.enrolledAt));
      return take ? out.slice(0, take) : out;
    },
    findFirst: async ({ where }: any = {}) => rows.find((r) => match(r, where)) ?? null,
    findUnique: async ({ where }: any) => rows.find((r) => r.id === where.id) ?? null,
    create: async ({ data }: any) => {
      const row = { id: nextId(), ...defaults(), ...data };
      rows.push(row);
      return row;
    },
    update: async ({ where, data }: any) => {
      const row = rows.find((r) => r.id === where.id);
      Object.assign(row, data);
      return row;
    },
    updateMany: async ({ where, data }: any) => {
      let count = 0;
      for (const row of rows) if (match(row, where)) { Object.assign(row, data); count += 1; }
      return { count };
    },
  });
  const db = {
    workspace: { findUnique: async ({ where }: any) => workspaces.find((w) => w.id === where.id) ?? null },
    automation: table(automations),
    automationEnrollment: table(enrollments, () => ({
      currentStepId: null, resumeAt: null, lastError: null, attempts: 0,
      enrolledAt: new Date(), exitedAt: null, exitReason: null, contextJson: null,
    })),
    contact: table(contacts),
    appointment: table(appointments),
    pipelineStage: { findUnique: async ({ where }: any) => stages.find((s) => s.id === where.id) ?? null },
    company: { findUnique: async () => null },
    emailEvent: table(emailEvents),
    contactEvent: table(contactEvents),
    campaignRecipient: { findMany: async () => [], update: async () => ({}) },
    suppressionEntry: { findFirst: async () => null },
    businessProfile: { findUnique: async ({ where }: any) => businessProfiles.find((b) => b.workspaceId === where.workspaceId) ?? null },
  };
  return { db, workspaces, automations, enrollments, contacts, appointments, stages, emailEvents, contactEvents, businessProfiles };
});

vi.mock('../../infrastructure/database/client.js', () => ({ db: fakeDb.db }));

const mailCtl = vi.hoisted(() => ({
  mailbox: { id: 'mb1', provider: 'gmail', email: 'owner@example.com' } as any,
  capacity: { activeMailboxes: 1, remainingToday: 100, connectedMailboxes: 1, totalDailyLimit: 100, sentToday: 0, mailboxes: [] } as any,
}));
vi.mock('../services/email-marketing/mailbox-pool.service.js', () => ({
  selectNextMailbox: vi.fn(async () => mailCtl.mailbox),
  getWorkspaceOutreachCapacity: vi.fn(async () => mailCtl.capacity),
  recordSendSuccess: vi.fn(async () => undefined),
  recordSendAuthError: vi.fn(async () => undefined),
}));

const gmailCtl = vi.hoisted(() => ({ calls: [] as any[][] }));
vi.mock('../services/channels/gmail.service.js', () => ({
  sendGmailMessage: vi.fn(async (...args: any[]) => {
    gmailCtl.calls.push(args);
    return { messageId: 'msg-1', threadId: null };
  }),
}));
vi.mock('../services/channels/outlook.service.js', () => ({
  sendOutlookEmail: vi.fn(async () => undefined),
}));
vi.mock('../services/email-marketing/audience.service.js', () => ({
  isEmailSuppressed: vi.fn(async () => false),
}));
vi.mock('../services/crm.service.js', () => ({
  recomputeLeadScore: vi.fn(async () => undefined),
}));

import {
  activateRecipe, listRecipes, previewRecipe, previewAutomation,
  sendAutomationTestToMe, bulkEnroll, listEnrollments, RecipePreflightError,
} from '../services/email-marketing/recipes';
import {
  evaluateAutomationTrigger, resumeDueEnrollments, scanAppointmentReminders,
} from '../services/email-marketing/automation-runner.service';
import { handleInboundLeadReply } from '../services/email-marketing/stop-on-reply.service';
import { requirePlan } from '../middleware/plan-guard';
import { EMAIL_AND_AUTOMATION_PLAN } from '../services/billing/plans';

function seedContact(overrides: Record<string, unknown> = {}) {
  const c = {
    id: `ct-${fakeDb.contacts.length + 1}`, workspaceId: 'ws1', firstName: 'Alice', lastName: 'Freeman',
    email: `alice${fakeDb.contacts.length + 1}@example.com`, phone: null, tagsJson: '[]',
    customFieldsJson: '{}', status: 'lead', source: 'web', deals: [], companyId: null,
    dateOfBirth: null, createdAt: new Date(), totalReplies: 0, ...overrides,
  };
  fakeDb.contacts.push(c);
  return c;
}
const subjects = () => gmailCtl.calls.map((c) => c[2]);
const makeDue = () => {
  for (const e of fakeDb.enrollments) if (!e.exitedAt && e.resumeAt) e.resumeAt = new Date(Date.now() - 1000);
};

beforeEach(() => {
  for (const k of ['automations', 'enrollments', 'contacts', 'appointments', 'stages', 'emailEvents', 'contactEvents'] as const) {
    fakeDb[k].splice(0);
  }
  fakeDb.workspaces[0].plan = 'complete';
  fakeDb.workspaces[0].subscriptionStatus = 'active';
  mailCtl.mailbox = { id: 'mb1', provider: 'gmail', email: 'owner@example.com' };
  mailCtl.capacity = { activeMailboxes: 1, remainingToday: 100, connectedMailboxes: 1, totalDailyLimit: 100, sentToday: 0, mailboxes: [] };
  gmailCtl.calls.splice(0);
  fakeDb.businessProfiles.splice(0, fakeDb.businessProfiles.length,
    { id: 'bp1', workspaceId: 'ws1', businessName: 'Bright Plumbing', physicalAddress: '1 Main St, Austin, TX 78701' });
  vi.clearAllMocks();
});

describe('recipe activation preflight', () => {
  it('plan failure creates nothing and says why', async () => {
    fakeDb.workspaces[0].plan = 'free';
    await expect(activateRecipe('ws1', 'new-lead-follow-up', {})).rejects.toBeInstanceOf(RecipePreflightError);
    expect(fakeDb.automations).toHaveLength(0);
  });

  it('no mailbox creates nothing', async () => {
    mailCtl.capacity = { ...mailCtl.capacity, activeMailboxes: 0, connectedMailboxes: 0 };
    const err = await activateRecipe('ws1', 'new-lead-follow-up', {}).catch((e) => e);
    expect(err).toBeInstanceOf(RecipePreflightError);
    expect(err.reasons.join(' ')).toMatch(/mailbox/i);
    expect(fakeDb.automations).toHaveLength(0);
  });

  it('missing/invalid required config creates nothing (review URL)', async () => {
    await expect(activateRecipe('ws1', 'review-request', {})).rejects.toBeInstanceOf(RecipePreflightError);
    await expect(activateRecipe('ws1', 'review-request', { reviewUrl: 'not a url' })).rejects.toBeInstanceOf(RecipePreflightError);
    expect(fakeDb.automations).toHaveLength(0);
    const ok = await activateRecipe('ws1', 'review-request', { reviewUrl: 'https://reviews.example.com/x' });
    expect(ok.automations).toHaveLength(1);
    expect(JSON.stringify(ok.automations[0].canvasJson)).toContain('https://reviews.example.com/x');
  });

  it('quote stage must belong to the workspace', async () => {
    fakeDb.stages.push({ id: 'stage-other', pipeline: { workspaceId: 'ws-other' } });
    await expect(activateRecipe('ws1', 'quote-follow-up', { stageId: 'stage-other' }))
      .rejects.toBeInstanceOf(RecipePreflightError);
    fakeDb.stages.push({ id: 'stage-quote', pipeline: { workspaceId: 'ws1' } });
    const ok = await activateRecipe('ws1', 'quote-follow-up', { stageId: 'stage-quote' });
    expect(ok.automations[0].triggerType).toBe('DEAL_STAGE_CHANGED');
    expect(ok.automations[0].triggerConfig.stageId).toBe('stage-quote');
  });

  it('duplicate activation is idempotent', async () => {
    const first = await activateRecipe('ws1', 'reactivation', {});
    const second = await activateRecipe('ws1', 'reactivation', {});
    expect(second.alreadyInstalled).toBe(true);
    expect(second.automations[0].id).toBe(first.automations[0].id);
    expect(fakeDb.automations).toHaveLength(1);
    const listed = await listRecipes('ws1');
    expect(listed.recipes.find((r) => r.key === 'reactivation')?.installed?.status).toBe('ACTIVE');
    expect(listed.preflight.planOk).toBe(true);
    expect(listed.preflight.mailboxOk).toBe(true);
  });
});

describe('new lead recipe executes on the canvas', () => {
  it('welcome email immediately, follow-ups after waits, tag at the end', async () => {
    await activateRecipe('ws1', 'new-lead-follow-up', { businessName: 'Bright Plumbing' });
    const contact = seedContact();
    await evaluateAutomationTrigger('ws1', { type: 'contact.created', contactId: contact.id });
    expect(subjects()).toEqual(['Thanks for reaching out, Alice']);
    expect(fakeDb.enrollments[0].exitedAt).toBeNull(); // parked in WAIT

    makeDue();
    await resumeDueEnrollments();
    expect(subjects()[1]).toBe('Still need a hand, Alice?');

    makeDue();
    await resumeDueEnrollments();
    expect(subjects()[2]).toBe('Last check-in from us');
    expect(fakeDb.enrollments[0].exitReason).toBe('COMPLETED_ALL_STEPS');
    expect(JSON.parse(contact.tagsJson)).toContain('lead-followed-up');
  });

  it('priority tag takes the priority branch', async () => {
    await activateRecipe('ws1', 'new-lead-follow-up', { priorityTag: 'hot-lead' });
    const contact = seedContact({ tagsJson: JSON.stringify(['hot-lead']) });
    await evaluateAutomationTrigger('ws1', { type: 'contact.created', contactId: contact.id });
    expect(subjects()[0]).toContain('front of the queue');
  });
});

describe('pause parks in-flight enrollments', () => {
  it('paused automation does not advance; re-activating resumes', async () => {
    const { automations } = await activateRecipe('ws1', 'new-lead-follow-up', {});
    const contact = seedContact();
    await evaluateAutomationTrigger('ws1', { type: 'contact.created', contactId: contact.id });
    expect(gmailCtl.calls).toHaveLength(1);

    automations[0].status = 'PAUSED';
    makeDue();
    const resumedWhilePaused = await resumeDueEnrollments();
    expect(resumedWhilePaused).toBe(0);
    expect(gmailCtl.calls).toHaveLength(1); // held, not sent, not exited
    expect(fakeDb.enrollments[0].exitedAt).toBeNull();

    automations[0].status = 'ACTIVE';
    await resumeDueEnrollments();
    expect(gmailCtl.calls).toHaveLength(2);
  });
});

describe('stop-on-reply opt-out', () => {
  it('reply exits default automations but not opted-out ones', async () => {
    const contact = seedContact({ email: 'lead@example.com' });
    const mk = (stopOnReply: boolean) => {
      const a = {
        id: `au-${stopOnReply}`, workspaceId: 'ws1', name: 'A', status: 'ACTIVE',
        triggerType: 'MANUAL_ENROLLMENT', triggerConfig: { stopOnReply },
        canvasJson: { nodes: [], edges: [] }, reentryAllowed: false, reentryCooldownDays: 0,
      };
      fakeDb.automations.push(a);
      fakeDb.enrollments.push({
        id: `en-${stopOnReply}`, workspaceId: 'ws1', automationId: a.id, contactId: contact.id,
        currentStepId: null, resumeAt: null, lastError: null, attempts: 0,
        enrolledAt: new Date(), exitedAt: null, exitReason: null,
      });
    };
    mk(true); mk(false);
    const result = await handleInboundLeadReply({ workspaceId: 'ws1', senderEmail: 'lead@example.com' });
    expect(result.cancelledEnrollmentsCount).toBe(1);
    expect(fakeDb.enrollments.find((e) => e.id === 'en-true')?.exitReason).toBe('REPLIED');
    expect(fakeDb.enrollments.find((e) => e.id === 'en-false')?.exitedAt).toBeNull();
  });
});

describe('plan gate', () => {
  it('requirePlan middleware 403s a free workspace', async () => {
    fakeDb.workspaces[0].plan = 'free';
    const res: any = { statusCode: 0, body: null, status(c: number) { this.statusCode = c; return this; }, json(b: any) { this.body = b; return this; } };
    let nextCalled = false;
    await requirePlan(EMAIL_AND_AUTOMATION_PLAN)({ workspaceId: 'ws1' } as any, res, () => { nextCalled = true; });
    expect(res.statusCode).toBe(403);
    expect(res.body.code).toBe('PLAN_REQUIRED');
    expect(nextCalled).toBe(false);
  });

  it('bulk enroll and send-test refuse below-plan workspaces', async () => {
    const { automations } = await activateRecipe('ws1', 'reactivation', {});
    fakeDb.workspaces[0].plan = 'basic';
    await expect(bulkEnroll('ws1', automations[0].id, { tag: 'x' })).rejects.toThrow(/PLAN_REQUIRED/);
    await expect(sendAutomationTestToMe('ws1', automations[0].id)).rejects.toThrow(/PLAN_REQUIRED/);
  });
});

describe('bulk enroll', () => {
  it('enrolls by tag with per-contact results and a cap', async () => {
    const { automations } = await activateRecipe('ws1', 'reactivation', {});
    for (let i = 0; i < 205; i += 1) seedContact({ tagsJson: JSON.stringify(['past-customer']) });
    seedContact({ tagsJson: JSON.stringify(['other']) });
    const result = await bulkEnroll('ws1', automations[0].id, { tag: 'past-customer' });
    expect(result.totalMatched).toBe(205);
    expect(result.attempted).toBe(200);
    expect(result.capped).toBe(true);
    expect(result.enrolled).toBe(200);
    expect(result.results).toHaveLength(200);
    // Second run: already-enrolled contacts report a reason, rest enroll.
    const again = await bulkEnroll('ws1', automations[0].id, { tag: 'past-customer' });
    expect(again.enrolled).toBe(5);
    expect(again.skippedActive).toBe(200);
  });
});

describe('preview + send-test', () => {
  it('preview renders sample data and sends nothing', async () => {
    const previews = previewRecipe('new-lead-follow-up', {});
    expect(previews[0].emails.length).toBeGreaterThanOrEqual(3);
    expect(previews[0].emails.map((e) => e.subject).join(' ')).toContain('Alex');
    const { automations } = await activateRecipe('ws1', 'review-request', { reviewUrl: 'https://reviews.example.com' });
    const p = await previewAutomation('ws1', automations[0].id);
    expect(p.emails[0].body).toContain('https://reviews.example.com');
    expect(gmailCtl.calls).toHaveLength(0);
  });

  it('send-test goes to the mailbox owner only, labeled [TEST]', async () => {
    const { automations } = await activateRecipe('ws1', 'reactivation', {});
    const result = await sendAutomationTestToMe('ws1', automations[0].id);
    expect(result.sentTo).toBe('owner@example.com');
    expect(gmailCtl.calls).toHaveLength(1);
    expect(gmailCtl.calls[0][1]).toBe('owner@example.com');
    expect(gmailCtl.calls[0][2]).toMatch(/^\[TEST\] /);
    expect(gmailCtl.calls[0][3]).toContain('Bright Plumbing · 1 Main St, Austin, TX 78701');
  });

  it('send-test without a postal address is blocked with the settings path (1.7)', async () => {
    const { automations } = await activateRecipe('ws1', 'reactivation', {});
    fakeDb.businessProfiles.splice(0);
    await expect(sendAutomationTestToMe('ws1', automations[0].id))
      .rejects.toThrow(/\/email-marketing\/profile/);
    expect(gmailCtl.calls).toHaveLength(0);
  });

  it('send-test without a mailbox is an honest error', async () => {
    const { automations } = await activateRecipe('ws1', 'reactivation', {});
    mailCtl.mailbox = null;
    await expect(sendAutomationTestToMe('ws1', automations[0].id)).rejects.toThrow(/mailbox/i);
    expect(gmailCtl.calls).toHaveLength(0);
  });
});

describe('beta recipe is platform-admin only (1.2)', () => {
  it('non-admin: absent from list, preview/activate not found, nothing created', async () => {
    const listed = await listRecipes('ws1');
    expect(listed.recipes.map((r: any) => r.key)).not.toContain('beta-onboarding');
    expect(() => previewRecipe('beta-onboarding', {})).toThrow('Recipe not found.');
    await expect(activateRecipe('ws1', 'beta-onboarding', {})).rejects.toThrow('Recipe not found.');
    expect(fakeDb.automations).toHaveLength(0);
  });

  it('platform admin: listed, previewable, activatable', async () => {
    const listed = await listRecipes('ws1', { isPlatformAdmin: true });
    expect(listed.recipes.map((r: any) => r.key)).toContain('beta-onboarding');
    expect(previewRecipe('beta-onboarding', {}, { isPlatformAdmin: true })[0].emails.length).toBe(4);
    const { automations } = await activateRecipe('ws1', 'beta-onboarding', {}, { isPlatformAdmin: true });
    expect(automations).toHaveLength(1);
    // Non-admin still cannot ride the already-installed shortcut.
    await expect(activateRecipe('ws1', 'beta-onboarding', {})).rejects.toThrow('Recipe not found.');
  });
});

describe('beta onboarding chain (dogfood)', () => {
  it('welcome, then day-21/25/30 waits; converted tag exits via goal', async () => {
    await activateRecipe('ws1', 'beta-onboarding', { discordInvite: 'https://discord.gg/example' }, { isPlatformAdmin: true });
    const staying = seedContact({ email: 'beta1@example.com' });
    const converting = seedContact({ email: 'beta2@example.com' });
    await evaluateAutomationTrigger('ws1', { type: 'contact.tag_added', contactId: staying.id, tag: 'beta-trial' });
    await evaluateAutomationTrigger('ws1', { type: 'contact.tag_added', contactId: converting.id, tag: 'beta-trial' });
    expect(subjects().filter((s) => s.includes('Welcome to the Stone AIO beta'))).toHaveLength(2);
    expect(gmailCtl.calls[0][3]).toContain('discord.gg/example');

    // Day 21: converting contact gets the converted tag first → goal exit, no email.
    converting.tagsJson = JSON.stringify(['beta-trial', 'converted']);
    makeDue();
    await resumeDueEnrollments();
    expect(subjects().filter((s) => s.includes('How’s Stone AIO'))).toHaveLength(1);
    const convertingEnrollment = fakeDb.enrollments.find((e) => e.contactId === converting.id);
    expect(convertingEnrollment.exitReason).toBe('GOAL_MET');

    makeDue();
    await resumeDueEnrollments();
    expect(subjects()).toContain('Your trial ends in 5 days');
    makeDue();
    await resumeDueEnrollments();
    expect(subjects()).toContain('Your Stone AIO trial ends today');
    const stayingEnrollment = fakeDb.enrollments.find((e) => e.contactId === staying.id);
    expect(stayingEnrollment.exitReason).toBe('COMPLETED_ALL_STEPS');
  });
});

describe('appointment reminder + no-show', () => {
  it('scanner enrolls inside the window once; cancelled-before-window never enrolls', async () => {
    await activateRecipe('ws1', 'appointment-reminder-noshow', { hoursBefore: '24' });
    expect(fakeDb.automations).toHaveLength(2);
    const contact = seedContact();
    const soon = {
      id: 'appt-1', workspaceId: 'ws1', contactId: contact.id, status: 'scheduled',
      startTime: new Date(Date.now() + 12 * 3_600_000), endTime: new Date(Date.now() + 13 * 3_600_000),
    };
    const cancelled = { ...soon, id: 'appt-2', status: 'cancelled' };
    const far = { ...soon, id: 'appt-3', startTime: new Date(Date.now() + 72 * 3_600_000) };
    fakeDb.appointments.push(soon, cancelled, far);

    const first = await scanAppointmentReminders();
    expect(first.enrolled).toBe(1);
    expect(subjects()).toEqual(['Reminder: your appointment is coming up']);
    const second = await scanAppointmentReminders();
    expect(second.enrolled).toBe(0); // dedupe per appointment
    expect(gmailCtl.calls).toHaveLength(1);
  });

  it('in-flight reminder exits when the appointment cancels or moves out, and can re-enroll', async () => {
    const { automations } = await activateRecipe('ws1', 'appointment-reminder-noshow', { hoursBefore: '24' });
    const reminder = automations.find((a: any) => a.triggerType === 'APPOINTMENT_REMINDER');
    const contact = seedContact();
    const appt = {
      id: 'appt-9', workspaceId: 'ws1', contactId: contact.id, status: 'scheduled',
      startTime: new Date(Date.now() + 12 * 3_600_000), endTime: new Date(Date.now() + 13 * 3_600_000),
    };
    fakeDb.appointments.push(appt);
    // Simulate an in-flight enrollment (user-edited canvas with a WAIT).
    fakeDb.enrollments.push({
      id: 'en-appt', workspaceId: 'ws1', automationId: reminder.id, contactId: contact.id,
      currentStepId: 'wait-node', resumeAt: new Date(Date.now() + 3_600_000), lastError: null,
      attempts: 0, enrolledAt: new Date(), exitedAt: null, exitReason: null,
      contextJson: { appointmentId: 'appt-9' },
    });
    appt.status = 'cancelled';
    const scan = await scanAppointmentReminders();
    expect(scan.exited).toBe(1);
    expect(fakeDb.enrollments[0].exitReason).toBe('APPOINTMENT_CHANGED');

    // Rescheduled back into the window → re-enrolls (changed-exit is not a dupe).
    appt.status = 'scheduled';
    const rescan = await scanAppointmentReminders();
    expect(rescan.enrolled).toBe(1);
    expect(subjects()).toContain('Reminder: your appointment is coming up');
  });

  it('no-show event enrolls into recovery', async () => {
    await activateRecipe('ws1', 'appointment-reminder-noshow', {});
    const contact = seedContact();
    await evaluateAutomationTrigger('ws1', { type: 'appointment.no_show', contactId: contact.id });
    expect(subjects()[0]).toContain('Sorry we missed you');
  });
});

describe('quote follow-up goal checks', () => {
  it('deal leaving the quote stage exits before the chase email', async () => {
    fakeDb.stages.push({ id: 'stage-quote', pipeline: { workspaceId: 'ws1' } });
    await activateRecipe('ws1', 'quote-follow-up', { stageId: 'stage-quote' });
    const contact = seedContact({
      deals: [{ pipelineStageId: 'stage-won', pipelineStage: { id: 'stage-won', name: 'Won' } }],
    });
    await evaluateAutomationTrigger('ws1', { type: 'deal.stage_changed', contactId: contact.id, stageId: 'stage-quote' });
    expect(fakeDb.enrollments).toHaveLength(1);
    makeDue();
    await resumeDueEnrollments();
    expect(gmailCtl.calls).toHaveLength(0);
    expect(fakeDb.enrollments[0].exitReason).toBe('GOAL_MET');
  });
});

describe('enrollments list honesty', () => {
  it('counts active/completed/errored and surfaces lastError', async () => {
    const { automations } = await activateRecipe('ws1', 'reactivation', {});
    const c1 = seedContact(); const c2 = seedContact(); const c3 = seedContact();
    const base = {
      workspaceId: 'ws1', automationId: automations[0].id, currentStepId: null, resumeAt: null,
      attempts: 0, enrolledAt: new Date(), exitedAt: null, exitReason: null, lastError: null,
    };
    fakeDb.enrollments.push(
      { ...base, id: 'e1', contactId: c1.id },
      { ...base, id: 'e2', contactId: c2.id, exitedAt: new Date(), exitReason: 'COMPLETED_ALL_STEPS' },
      { ...base, id: 'e3', contactId: c3.id, lastError: 'No available outreach mailboxes', attempts: 1 },
    );
    const list = await listEnrollments('ws1', automations[0].id);
    expect(list.counts).toMatchObject({ total: 3, active: 1, completed: 1, errored: 1, exited: 1 });
    const errored = list.enrollments.find((e) => e.id === 'e3');
    expect(errored?.status).toBe('error');
    expect(errored?.lastError).toContain('mailboxes');
  });
});
