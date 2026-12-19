/**
 * Unified Slice B — automation coverage/reliability + trigger honesty.
 *
 * - Booked/cancelled/won/lost/task/reply events enroll email automations.
 * - CREATE_TASK / ASSIGN_OWNER / INTERNAL_NOTIFICATION / ADD_TO_LIST /
 *   REMOVE_FROM_LIST steps execute (list steps used to throw
 *   "Unknown automation step type").
 * - A duplicate emit of the same logical event cannot double-enroll.
 * - Retry re-runs the failing step only (never a succeeded SEND_EMAIL).
 * - Every declared StoneAIOEvent has a real emit site; seed templates
 *   contain no SMS node and no review.received trigger.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const fakeDb = vi.hoisted(() => {
  const workspaces: any[] = [
    { id: 'ws1', plan: 'complete', subscriptionStatus: 'active', ownerId: 'owner-1' },
    { id: 'ws-other', plan: 'complete', subscriptionStatus: 'active', ownerId: 'owner-2' },
  ];
  const automations: any[] = [];
  const enrollments: any[] = [];
  const contacts: any[] = [];
  const tasks: any[] = [];
  const notifications: any[] = [];
  const members: any[] = [{ workspaceId: 'ws1', userId: 'member-1', role: 'member' }];
  const emailLists: any[] = [{ id: 'list-1', workspaceId: 'ws1', name: 'VIPs' }];
  let seq = 0;
  const nextId = () => `id-${++seq}`;
  const match = (row: any, where: any): boolean => {
    if (!where) return true;
    return Object.entries(where).every(([k, v]) => {
      if (v !== null && typeof v === 'object' && !(v instanceof Date)) return false;
      return row[k] === v;
    });
  };
  const table = (rows: any[]) => ({
    findMany: async ({ where, orderBy, take }: any = {}) => {
      let out = rows.filter((r) => match(r, where));
      if (orderBy?.enrolledAt === 'desc') out = [...out].sort((a, b) => +new Date(b.enrolledAt) - +new Date(a.enrolledAt));
      return take ? out.slice(0, take) : out;
    },
    findFirst: async ({ where }: any = {}) => rows.find((r) => match(r, where)) ?? null,
    findUnique: async ({ where }: any) => rows.find((r) => r.id === where.id) ?? null,
    create: async ({ data }: any) => {
      const row = { id: nextId(), ...data };
      rows.push(row);
      return row;
    },
    update: async ({ where, data }: any) => {
      const row = rows.find((r) => r.id === where.id);
      Object.assign(row, data);
      return row;
    },
  });
  const db = {
    workspace: {
      findUnique: async ({ where }: any) => workspaces.find((w) => w.id === where.id) ?? null,
    },
    automation: table(automations),
    automationEnrollment: {
      ...table(enrollments),
      create: async ({ data }: any) => {
        const row = {
          id: nextId(), currentStepId: null, resumeAt: null, lastError: null,
          attempts: 0, enrolledAt: new Date(), exitedAt: null, exitReason: null, ...data,
        };
        enrollments.push(row);
        return row;
      },
    },
    contact: table(contacts),
    company: { findUnique: async () => null },
    emailEvent: { findFirst: async () => null, create: async ({ data }: any) => ({ id: nextId(), ...data }) },
    contactEvent: { create: async ({ data }: any) => ({ id: nextId(), ...data }) },
    task: table(tasks),
    notification: table(notifications),
    emailList: table(emailLists),
    workspaceMember: {
      findFirst: async ({ where }: any) =>
        members.find((m) => m.workspaceId === where.workspaceId && m.userId === where.userId) ?? null,
    },
    suppressionEntry: { findFirst: async () => null },
  };
  return { db, workspaces, automations, enrollments, contacts, tasks, notifications, members, emailLists };
});

vi.mock('../../infrastructure/database/client.js', () => ({ db: fakeDb.db }));

const audCtl = vi.hoisted(() => ({ added: [] as any[][], removed: [] as any[][] }));
vi.mock('../services/email-marketing/audience.service.js', () => ({
  isEmailSuppressed: vi.fn(async () => false),
  addContactToList: vi.fn(async (...args: any[]) => { audCtl.added.push(args); return { id: 'mem-1' }; }),
  removeContactFromList: vi.fn(async (...args: any[]) => { audCtl.removed.push(args); return { count: 1 }; }),
}));

vi.mock('../services/email-marketing/mailbox-pool.service.js', () => ({
  selectNextMailbox: vi.fn(async () => ({ id: 'mb1', provider: 'gmail', email: 'outreach@example.com' })),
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

import {
  evaluateAutomationTrigger,
  retryEnrollment,
} from '../services/email-marketing/automation-runner.service.js';
import { STONE_AIO_EVENTS } from '../services/trigger-emitter.service.js';

function canvas(steps: { id: string; stepType: string; config?: any }[]) {
  const nodes = [
    { id: 'trigger', data: { stepType: 'TRIGGER', config: {} } },
    ...steps.map((s) => ({ id: s.id, data: { stepType: s.stepType, config: s.config ?? {} } })),
  ];
  const edges = nodes.slice(0, -1).map((n, i) => ({ source: n.id, target: nodes[i + 1].id }));
  return { nodes, edges };
}

let autoSeq = 0;
function addAutomation(triggerType: string, steps: any[], extra: any = {}) {
  const automation = {
    id: `auto-${++autoSeq}`, workspaceId: 'ws1', status: 'ACTIVE', triggerType,
    triggerConfig: {}, canvasJson: canvas(steps),
    reentryAllowed: false, reentryCooldownDays: 0, ...extra,
  };
  fakeDb.automations.push(automation);
  return automation;
}

function addContact(id: string) {
  const contact = {
    id, workspaceId: 'ws1', firstName: 'Ada', lastName: 'Lead', email: `${id}@example.com`,
    phone: null, companyId: null, tagsJson: '[]', customFieldsJson: '{}', deals: [],
    ownerId: null, assignedUserId: null,
  };
  fakeDb.contacts.push(contact);
  return contact;
}

beforeEach(() => {
  fakeDb.automations.length = 0;
  fakeDb.enrollments.length = 0;
  fakeDb.contacts.length = 0;
  fakeDb.tasks.length = 0;
  fakeDb.notifications.length = 0;
  fakeDb.members.length = 0;
  fakeDb.members.push({ workspaceId: 'ws1', userId: 'member-1', role: 'member' });
  audCtl.added.length = 0;
  audCtl.removed.length = 0;
  gmailCtl.calls.length = 0;
});

describe('Slice B triggers enroll', () => {
  it('appointment.booked / deal.won / task.completed / conversation reply each enroll', async () => {
    const notify = [{ id: 'n1', stepType: 'INTERNAL_NOTIFICATION', config: { title: 'Hi {{firstName}}' } }];
    addAutomation('APPOINTMENT_BOOKED', notify);
    addAutomation('DEAL_WON', notify);
    addAutomation('TASK_COMPLETED', notify);
    addAutomation('CONVERSATION_REPLY', notify);
    addContact('ct1');

    await evaluateAutomationTrigger('ws1', {
      type: 'appointment.booked', contactId: 'ct1',
      payload: { contactId: 'ct1', appointmentId: 'ap1' },
    });
    await evaluateAutomationTrigger('ws1', {
      type: 'deal.won', contactId: 'ct1', payload: { contactId: 'ct1', dealId: 'dl1' },
    });
    await evaluateAutomationTrigger('ws1', {
      type: 'task.completed', contactId: 'ct1', payload: { contactId: 'ct1', taskId: 'tk1' },
    });
    await evaluateAutomationTrigger('ws1', {
      type: 'conversation.message_received', contactId: 'ct1',
      payload: { contactId: 'ct1', conversationId: 'cv1', messageId: 'ms1' },
    });

    expect(fakeDb.enrollments).toHaveLength(4);
    expect(fakeDb.notifications).toHaveLength(4);
    expect(fakeDb.notifications[0].title).toBe('Hi Ada');
    expect(fakeDb.enrollments.every((e) => e.exitReason === 'COMPLETED_ALL_STEPS')).toBe(true);
    // Trigger record is kept as enrollment context (audit + dedupe).
    expect(fakeDb.enrollments[0].contextJson).toMatchObject({
      triggerEvent: 'appointment.booked', appointmentId: 'ap1',
      dedupeKey: 'appointment.booked:ap1',
    });
  });

  it('a duplicate emit of the same event cannot double-enroll, even with re-entry on', async () => {
    addAutomation('APPOINTMENT_BOOKED',
      [{ id: 'n1', stepType: 'INTERNAL_NOTIFICATION', config: { title: 'Booked' } }],
      { reentryAllowed: true });
    addContact('ct1');
    const event = {
      type: 'appointment.booked', contactId: 'ct1',
      payload: { contactId: 'ct1', appointmentId: 'ap-dup' },
    };
    await evaluateAutomationTrigger('ws1', event);
    await evaluateAutomationTrigger('ws1', event); // duplicate emit site
    expect(fakeDb.enrollments).toHaveLength(1);
    expect(fakeDb.notifications).toHaveLength(1);

    // A different appointment is a different occurrence and enrolls again.
    await evaluateAutomationTrigger('ws1', {
      type: 'appointment.booked', contactId: 'ct1',
      payload: { contactId: 'ct1', appointmentId: 'ap-other' },
    });
    expect(fakeDb.enrollments).toHaveLength(2);
  });
});

describe('Slice B steps execute', () => {
  it('CREATE_TASK + ASSIGN_OWNER + INTERNAL_NOTIFICATION + list add/remove', async () => {
    addAutomation('CONTACT_CREATED', [
      { id: 's1', stepType: 'CREATE_TASK', config: { title: 'Call {{firstName}}', dueInDays: 2, priority: 'high', assigneeId: 'member-1' } },
      { id: 's2', stepType: 'ASSIGN_OWNER', config: { ownerId: 'member-1' } },
      { id: 's3', stepType: 'INTERNAL_NOTIFICATION', config: { title: 'New lead {{fullName}}', body: '{{email}}' } },
      { id: 's4', stepType: 'ADD_TO_LIST', config: { listId: 'list-1' } },
      { id: 's5', stepType: 'REMOVE_FROM_LIST', config: { listId: 'list-1' } },
    ]);
    const contact = addContact('ct1');

    await evaluateAutomationTrigger('ws1', { type: 'contact.created', contactId: 'ct1', payload: { contactId: 'ct1' } });

    expect(fakeDb.enrollments[0].exitReason).toBe('COMPLETED_ALL_STEPS');
    expect(fakeDb.enrollments[0].lastError).toBeNull();
    expect(fakeDb.tasks).toHaveLength(1);
    expect(fakeDb.tasks[0]).toMatchObject({
      workspaceId: 'ws1', contactId: 'ct1', title: 'Call Ada',
      priority: 'high', status: 'pending', assigneeId: 'member-1',
    });
    expect(fakeDb.tasks[0].dueDate.getTime()).toBeGreaterThan(Date.now() + 86_400_000);
    expect(contact.ownerId).toBe('member-1');
    expect(contact.assignedUserId).toBe('member-1');
    expect(fakeDb.notifications[0]).toMatchObject({
      workspaceId: 'ws1', title: 'New lead Ada Lead', body: 'ct1@example.com',
      link: '/crm/contacts/ct1',
    });
    expect(audCtl.added).toEqual([['ws1', 'ct1', 'list-1', 'AUTOMATION']]);
    expect(audCtl.removed).toEqual([['ws1', 'ct1', 'list-1']]);
  });

  it('ASSIGN_OWNER to a non-member fails honestly and parks on that step', async () => {
    addAutomation('CONTACT_CREATED', [
      { id: 's1', stepType: 'ASSIGN_OWNER', config: { ownerId: 'outsider-9' } },
    ]);
    addContact('ct1');
    await evaluateAutomationTrigger('ws1', { type: 'contact.created', contactId: 'ct1', payload: { contactId: 'ct1' } });
    const enrollment = fakeDb.enrollments[0];
    expect(enrollment.exitedAt).toBeNull();
    expect(enrollment.lastError).toMatch(/not a member/);
    expect(enrollment.currentStepId).toBe('s1');
  });
});

describe('Slice B retry', () => {
  it('retry re-runs the failing step only — a succeeded email is not re-sent', async () => {
    const automation = addAutomation('CONTACT_CREATED', [
      { id: 's1', stepType: 'SEND_EMAIL', config: { subject: 'Welcome', body: 'Hi {{firstName}}' } },
      { id: 's2', stepType: 'ASSIGN_OWNER', config: { ownerId: 'late-member' } },
    ]);
    const contact = addContact('ct1');
    await evaluateAutomationTrigger('ws1', { type: 'contact.created', contactId: 'ct1', payload: { contactId: 'ct1' } });

    const enrollment = fakeDb.enrollments[0];
    expect(gmailCtl.calls).toHaveLength(1);
    expect(enrollment.lastError).toMatch(/not a member/);
    expect(enrollment.currentStepId).toBe('s2'); // failing node, not s1

    // Owner fixes the cause (the user joins the workspace), then retries.
    fakeDb.members.push({ workspaceId: 'ws1', userId: 'late-member', role: 'member' });
    const result = await retryEnrollment('ws1', automation.id, enrollment.id);

    expect(result.status).toBe('exited');
    expect(result.exitReason).toBe('COMPLETED_ALL_STEPS');
    expect(result.lastError).toBeNull();
    expect(gmailCtl.calls).toHaveLength(1); // NOT re-sent
    expect(contact.ownerId).toBe('late-member');
  });

  it('retry guards: exited, waiting, and cross-workspace enrollments refuse plainly', async () => {
    const automation = addAutomation('CONTACT_CREATED', [
      { id: 's1', stepType: 'WAIT', config: { amount: 1, unit: 'days' } },
    ]);
    addContact('ct1');
    await evaluateAutomationTrigger('ws1', { type: 'contact.created', contactId: 'ct1', payload: { contactId: 'ct1' } });
    const waiting = fakeDb.enrollments[0];
    await expect(retryEnrollment('ws1', automation.id, waiting.id)).rejects.toThrow(/waiting/);
    await expect(retryEnrollment('ws-other', automation.id, waiting.id)).rejects.toThrow(/not found/i);

    waiting.exitedAt = new Date();
    waiting.lastError = 'boom';
    await expect(retryEnrollment('ws1', automation.id, waiting.id)).rejects.toThrow(/already exited/);
  });
});

describe('Slice B trigger honesty', () => {
  it('every declared StoneAIOEvent has a real emit site', () => {
    const root = join(process.cwd(), 'api');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        if (name === '__tests__' || name === 'node_modules') continue;
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (name.endsWith('.ts')) files.push(path);
      }
    };
    walk(root);
    const source = files.map((f) => readFileSync(f, 'utf8')).join('\n');
    for (const event of STONE_AIO_EVENTS) {
      const emitted = new RegExp(`emitTrigger\\([^)]*['"]${event.replace('.', '\\.')}['"]`).test(source);
      expect(emitted, `${event} is declared but never emitted`).toBe(true);
    }
    // Deleted declarations stay deleted.
    for (const gone of ['contact.health_score_changed', 'review.received', 'campaign.sent',
      'agent.call_started', 'agent.call_ended', 'sequence.enrolled', 'sequence.completed']) {
      expect(STONE_AIO_EVENTS).not.toContain(gone);
    }
  });

  it('seed templates surface no SMS node and no never-firing trigger', () => {
    const seed = readFileSync(join(process.cwd(), 'prisma/seed-templates.ts'), 'utf8');
    expect(seed).not.toContain('communication.send_sms');
    expect(seed).not.toContain('review.received');
  });
});
