/**
 * Unified Phase 5 — customer workflows (estimate → job → invoice).
 *
 * In-memory fake db that honours workspaceId in where clauses, so a
 * dropped scope filter leaks and fails. Gmail / notify / emitTrigger /
 * workspace-config are mocked; Stripe is exercised via a mocked
 * 'stripe' module only in the configured test (env key set there).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';

const state = vi.hoisted(() => ({
  rows: {} as Record<string, any[]>,
  sentMail: [] as any[],
  events: [] as any[],
  notifications: [] as any[],
  stripeCustomers: [] as any[],
  stripeInvoices: [] as any[],
  seq: 0,
}));

function matchWhere(row: any, where: any): boolean {
  if (!where) return true;
  for (const [k, v] of Object.entries<any>(where)) {
    if (k === 'OR') {
      if (!v.some((w: any) => matchWhere(row, w))) return false;
    } else if (v && typeof v === 'object' && !(v instanceof Date)) {
      if ('in' in v) { if (!v.in.includes(row[k])) return false; }
      else if ('equals' in v) {
        const a = String(row[k] ?? ''); const b = String(v.equals);
        if (v.mode === 'insensitive' ? a.toLowerCase() !== b.toLowerCase() : a !== b) return false;
      } else if ('gte' in v) { if (!(new Date(row[k]) >= new Date(v.gte))) return false; }
    } else if (row[k] !== v) return false;
  }
  return true;
}

function model(name: string) {
  const rows = () => (state.rows[name] ??= []);
  const withIncludes = (row: any, include: any) => {
    if (!row || !include) return row;
    const out = { ...row };
    for (const rel of Object.keys(include)) {
      const fk = `${rel}Id`;
      const table = { contact: 'contact', company: 'company', deal: 'deal', pipelineStage: 'pipelineStage' }[rel];
      if (table && row[fk]) out[rel] = (state.rows[table] || []).find((r) => r.id === row[fk]) ?? null;
      if (rel === 'lineItems') out.lineItems = (state.rows.opportunityLineItem || []).filter((r) => r.dealId === row.id);
    }
    return out;
  };
  return {
    findMany: vi.fn(async ({ where, include }: any = {}) =>
      rows().filter((r) => matchWhere(r, where)).map((r) => withIncludes(r, include))),
    findFirst: vi.fn(async ({ where, include }: any = {}) =>
      withIncludes(rows().find((r) => matchWhere(r, where)) ?? null, include)),
    findUnique: vi.fn(async ({ where, include }: any = {}) =>
      withIncludes(rows().find((r) => matchWhere(r, where)) ?? null, include)),
    create: vi.fn(async ({ data }: any) => {
      const row = { id: `${name}_${++state.seq}`, createdAt: new Date(), updatedAt: new Date(), ...data };
      rows().push(row);
      return row;
    }),
    update: vi.fn(async ({ where, data }: any) => {
      const row = rows().find((r) => matchWhere(r, where));
      if (!row) throw new Error('not found');
      Object.assign(row, data, { updatedAt: new Date() });
      return row;
    }),
    updateMany: vi.fn(async ({ where, data }: any) => {
      const hits = rows().filter((r) => matchWhere(r, where));
      hits.forEach((r) => Object.assign(r, data));
      return { count: hits.length };
    }),
    count: vi.fn(async ({ where }: any = {}) => rows().filter((r) => matchWhere(r, where)).length),
  };
}

vi.mock('../../infrastructure/database/client.js', () => {
  const cache: Record<string, any> = {};
  const db = new Proxy({}, {
    get: (_t, prop: string) => (cache[prop] ??= model(prop)),
  });
  return { db };
});
vi.mock('../services/trigger-emitter.service.js', () => ({
  emitTrigger: vi.fn(async (workspaceId: string, event: string, payload: any) => {
    state.events.push({ workspaceId, event, payload });
  }),
}));
vi.mock('../services/notifications/producers.service.js', () => ({
  notify: vi.fn(async (workspaceId: string, input: any) => {
    state.notifications.push({ workspaceId, ...input });
    return { id: 'n1' };
  }),
  notifyBillingProblem: vi.fn(async () => null),
}));
vi.mock('../services/channels/gmail.service.js', () => ({
  sendGmailMessage: vi.fn(async (connectionId: string, to: string, subject: string, body: string) => {
    state.sentMail.push({ connectionId, to, subject, body });
    return { messageId: 'm1', threadId: 't1' };
  }),
}));
vi.mock('../services/workspace-config.service.js', () => ({
  getWorkspaceConfig: vi.fn(async () => ({ businessName: 'Acme Plumbing', senderName: 'Acme Plumbing', currency: 'USD' })),
}));
vi.mock('stripe', () => ({
  default: class FakeStripe {
    customers = {
      list: vi.fn(async ({ email }: any) => ({
        data: state.stripeCustomers.filter((c) => c.email === email),
      })),
      create: vi.fn(async (data: any) => {
        const c = { id: `cus_${++state.seq}`, ...data };
        state.stripeCustomers.push(c);
        return c;
      }),
    };
    invoiceItems = { create: vi.fn(async (data: any) => ({ id: `ii_${++state.seq}`, ...data })) };
    invoices = {
      create: vi.fn(async (data: any) => {
        const inv = { id: `in_${++state.seq}`, ...data, hosted_invoice_url: null, invoice_pdf: null };
        state.stripeInvoices.push(inv);
        return inv;
      }),
      sendInvoice: vi.fn(async (id: string) => {
        const inv = state.stripeInvoices.find((i) => i.id === id);
        inv.hosted_invoice_url = `https://invoice.stripe.test/${id}`;
        inv.invoice_pdf = `https://invoice.stripe.test/${id}.pdf`;
        return inv;
      }),
      list: vi.fn(async () => ({ data: [] })),
    };
  },
}));

import customerWorkflowsRouter, { publicCustomerWorkflowsRouter } from '../routes/customer-workflows.routes.js';
import * as svc from '../services/customer-workflows.service.js';

function appFor(workspaceId: string, userId = 'owner1') {
  const app = express();
  app.use(express.json());
  app.use('/api/public/customer-workflows', publicCustomerWorkflowsRouter);
  app.use('/api/customer-workflows', (req: any, _res, next) => {
    req.workspaceId = workspaceId;
    req.userId = userId;
    next();
  }, customerWorkflowsRouter);
  return app;
}

function seed() {
  state.rows = {
    workspace: [
      { id: 'ws1', name: 'Acme Plumbing', ownerId: 'owner1', stripeCustomerId: 'cus_stone_sub', stripeConnectAccountId: 'acct_ws1', stripeConnectChargesEnabled: true, stripeConnectPayoutsEnabled: true, stripeConnectDetailsSubmitted: true },
      { id: 'ws2', name: 'Other Co', ownerId: 'owner2' },
    ],
    workspaceMember: [{ workspaceId: 'ws1', userId: 'tech1', role: 'member' }],
    contact: [
      { id: 'c1', workspaceId: 'ws1', firstName: 'Dana', lastName: 'Lee', email: 'dana@example.com', dndEnabled: false },
      { id: 'c2', workspaceId: 'ws2', firstName: 'Eve', lastName: 'Other', email: 'eve@example.com', dndEnabled: false },
      { id: 'cDnd', workspaceId: 'ws1', firstName: 'No', lastName: 'Contact', email: 'dnd@example.com', dndEnabled: true },
    ],
    company: [{ id: 'co1', workspaceId: 'ws1', name: 'Lee Homes' }],
    deal: [
      { id: 'd1', workspaceId: 'ws1', title: 'Water heater install', amount: 0, currency: 'USD', contactId: 'c1', companyId: 'co1', status: 'open' },
      { id: 'd2', workspaceId: 'ws2', title: 'Other deal', amount: 500, currency: 'USD', contactId: 'c2', companyId: null, status: 'open' },
      { id: 'dDnd', workspaceId: 'ws1', title: 'DND deal', amount: 100, currency: 'USD', contactId: 'cDnd', companyId: null, status: 'open' },
    ],
    opportunityLineItem: [
      { id: 'li1', dealId: 'd1', name: 'Water heater', description: '50 gal', quantity: 1, unitPrice: 1200, subtotal: 1200, createdAt: new Date() },
      { id: 'li2', dealId: 'd1', name: 'Labor', description: null, quantity: 3, unitPrice: 150, subtotal: 450, createdAt: new Date() },
    ],
    channelConnection: [{ id: 'gmail1', workspaceId: 'ws1', provider: 'gmail', isActive: true, email: 'acme@gmail.com' }],
    appointment: [{ id: 'a1', workspaceId: 'ws1', title: 'Install visit', contactId: 'c1', dealId: 'd1', startTime: new Date(), status: 'scheduled' }],
  };
  state.sentMail = [];
  state.events = [];
  state.notifications = [];
  state.stripeCustomers = [];
  state.stripeInvoices = [];
}

beforeEach(() => {
  seed();
  delete process.env.STRIPE_SECRET_KEY;
});
afterEach(() => { delete process.env.STRIPE_SECRET_KEY; });

describe('estimate lifecycle', () => {
  it('creates from deal line items with snapshot totals + canonical document', async () => {
    const res = await request(appFor('ws1')).post('/api/customer-workflows/estimates').send({ dealId: 'd1', taxRateBps: 1000 });
    expect(res.status).toBe(201);
    expect(res.body.subtotalCents).toBe(165000);
    expect(res.body.taxCents).toBe(16500);
    expect(res.body.totalCents).toBe(181500);
    expect(res.body.lineItems).toHaveLength(2);
    expect(res.body.documentId).toBeTruthy();
    expect(state.rows.crmDocument).toHaveLength(1);
    expect(state.rows.crmDocument[0].dealId).toBe('d1');
    expect(res.body.publicTokenHash).toBeUndefined();
  });

  it('cross-workspace deal 404s', async () => {
    const res = await request(appFor('ws1')).post('/api/customer-workflows/estimates').send({ dealId: 'd2' });
    expect(res.status).toBe(404);
  });

  it('send via Gmail, public approve is idempotent, creates job, emits + notifies', async () => {
    const app = appFor('ws1');
    const created = await request(app).post('/api/customer-workflows/estimates').send({ dealId: 'd1' });
    const sent = await request(app).post(`/api/customer-workflows/estimates/${created.body.id}/send`).send({});
    expect(sent.status).toBe(200);
    expect(sent.body.approvalLink).toContain('/estimate/cw_');
    expect(state.sentMail).toHaveLength(1);
    expect(state.sentMail[0].to).toBe('dana@example.com');
    expect(state.sentMail[0].body).toContain(sent.body.approvalLink);
    expect(state.events.map((e) => e.event)).toContain('estimate.sent');
    // Raw token never stored.
    expect(JSON.stringify(state.rows.estimate)).not.toContain(sent.body.approvalLink.split('/estimate/')[1]);

    const token = sent.body.approvalLink.split('/estimate/')[1];
    const pub = await request(app).get(`/api/public/customer-workflows/estimate/${token}`);
    expect(pub.status).toBe(200);
    expect(pub.body.totalCents).toBe(165000);
    expect(pub.body.businessName).toBe('Acme Plumbing');

    const approve = await request(app).post(`/api/public/customer-workflows/estimate/${token}/approve`).send({ name: 'Dana Lee' });
    expect(approve.status).toBe(200);
    expect(approve.body.estimate.status).toBe('approved');
    const again = await request(app).post(`/api/public/customer-workflows/estimate/${token}/approve`).send({ name: 'Dana Lee' });
    expect(again.status).toBe(200);
    expect(again.body.alreadyDecided).toBe(true);
    const decline = await request(app).post(`/api/public/customer-workflows/estimate/${token}/decline`).send({});
    expect(decline.status).toBe(409);

    expect(state.rows.serviceJob).toHaveLength(1);
    expect(state.rows.serviceJob[0].estimateId).toBe(created.body.id);
    expect(state.rows.serviceJob[0].status).toBe('scheduled');
    expect(state.events.map((e) => e.event)).toEqual(expect.arrayContaining(['estimate.approved', 'job.created']));
    expect(state.notifications.some((n) => n.type === 'estimate_decision')).toBe(true);
    // Timeline history rows exist with estimate kind source type.
    expect(state.rows.opportunityActivityLog.some((r) => r.type === 'estimate')).toBe(true);
    expect(state.rows.contactEvent.some((r) => r.type === 'estimate')).toBe(true);
  });

  it('decline path + expired estimate 410', async () => {
    const app = appFor('ws1');
    const created = await request(app).post('/api/customer-workflows/estimates')
      .send({ dealId: 'd1', expiresAt: new Date(Date.now() - 1000).toISOString() });
    const sent = await request(app).post(`/api/customer-workflows/estimates/${created.body.id}/send`).send({});
    const token = sent.body.approvalLink.split('/estimate/')[1];
    const res = await request(app).post(`/api/public/customer-workflows/estimate/${token}/approve`).send({});
    expect(res.status).toBe(410);
    const pub = await request(app).get(`/api/public/customer-workflows/estimate/${token}`);
    expect(pub.body.status).toBe('expired');
  });

  it('DND contact: send refused, nothing sent, stays draft', async () => {
    const app = appFor('ws1');
    const created = await request(app).post('/api/customer-workflows/estimates').send({ dealId: 'dDnd' });
    const sent = await request(app).post(`/api/customer-workflows/estimates/${created.body.id}/send`).send({});
    expect(sent.status).toBe(422);
    expect(sent.body.code).toBe('CONTACT_DND');
    expect(state.sentMail).toHaveLength(0);
    expect(state.rows.estimate[0].status).toBe('draft');
  });

  it('no Gmail: honest 422, stays draft', async () => {
    state.rows.channelConnection = [];
    const app = appFor('ws1');
    const created = await request(app).post('/api/customer-workflows/estimates').send({ dealId: 'd1' });
    const sent = await request(app).post(`/api/customer-workflows/estimates/${created.body.id}/send`).send({});
    expect(sent.status).toBe(422);
    expect(sent.body.code).toBe('GMAIL_NOT_CONNECTED');
    expect(state.rows.estimate[0].status).toBe('draft');
  });

  it('bad public token 404s and reveals nothing', async () => {
    const res = await request(appFor('ws1')).get('/api/public/customer-workflows/estimate/cw_notarealtoken123456');
    expect(res.status).toBe(404);
  });
});

describe('job lifecycle', () => {
  it('create with validated links/assignees, transitions, tasks, completion event', async () => {
    const app = appFor('ws1');
    const bad = await request(app).post('/api/customer-workflows/jobs')
      .send({ title: 'Install', dealId: 'd1', assigneeIds: ['stranger'] });
    expect(bad.status).toBe(400);
    const crossDeal = await request(app).post('/api/customer-workflows/jobs')
      .send({ title: 'Install', dealId: 'd2' });
    expect(crossDeal.status).toBe(404);

    const created = await request(app).post('/api/customer-workflows/jobs')
      .send({ title: 'Install', dealId: 'd1', appointmentId: 'a1', assigneeIds: ['tech1'] });
    expect(created.status).toBe(201);
    expect(created.body.contactId).toBe('c1');
    expect(created.body.assigneeIds).toEqual(['tech1']);

    const task = await request(app).post(`/api/customer-workflows/jobs/${created.body.id}/tasks`)
      .send({ title: 'Bring fittings', assigneeId: 'tech1' });
    expect(task.status).toBe(201);
    expect(task.body.jobId).toBe(created.body.id);
    expect(task.body.dealId).toBe('d1');

    const start = await request(app).patch(`/api/customer-workflows/jobs/${created.body.id}/status`).send({ status: 'in_progress' });
    expect(start.body.status).toBe('in_progress');
    const done = await request(app).patch(`/api/customer-workflows/jobs/${created.body.id}/status`)
      .send({ status: 'completed', completionNotes: 'Installed and tested.' });
    expect(done.body.status).toBe('completed');
    expect(done.body.completedAt).toBeTruthy();
    const invalid = await request(app).patch(`/api/customer-workflows/jobs/${created.body.id}/status`).send({ status: 'in_progress' });
    expect(invalid.status).toBe(409);
    expect(state.events.map((e) => e.event)).toEqual(expect.arrayContaining(['job.created', 'job.completed', 'task.created']));

    const list = await request(app).get('/api/customer-workflows/jobs?dealId=d1');
    expect(list.body).toHaveLength(1);
    expect(list.body[0].tasks).toHaveLength(1);
    expect(list.body[0].appointment.title).toBe('Install visit');
    const otherWs = await request(appFor('ws2')).get('/api/customer-workflows/jobs?dealId=d1');
    expect(otherWs.body).toHaveLength(0);
  });
});

describe('customer invoices', () => {
  it('no Stripe key: sends via Gmail, honest paymentConfigured:false, overdue derived, mark-paid + receipt', async () => {
    const app = appFor('ws1');
    const created = await request(app).post('/api/customer-workflows/invoices')
      .send({ dealId: 'd1', dueDate: new Date(Date.now() - 86_400_000).toISOString() });
    expect(created.status).toBe(201);
    expect(created.body.totalCents).toBe(165000);
    const sent = await request(app).post(`/api/customer-workflows/invoices/${created.body.id}/send`).send({});
    expect(sent.status).toBe(200);
    expect(sent.body.paymentConfigured).toBe(false);
    expect(sent.body.warning).toContain('Stripe is not configured');
    expect(sent.body.invoice.hostedInvoiceUrl).toBeFalsy();
    expect(state.sentMail[0].body).toContain('Online payment is not set up yet');
    expect(state.events.map((e) => e.event)).toContain('invoice.sent');

    const list = await request(app).get('/api/customer-workflows/invoices?dealId=d1');
    expect(list.body[0].displayStatus).toBe('overdue');

    const token = sent.body.invoiceLink.split('/invoice/')[1];
    const pub = await request(app).get(`/api/public/customer-workflows/invoice/${token}`);
    expect(pub.body.status).toBe('overdue');
    expect(pub.body.hostedInvoiceUrl).toBeNull();

    const paid = await request(app).post(`/api/customer-workflows/invoices/${created.body.id}/mark-paid`).send({});
    expect(paid.body.invoice.status).toBe('paid');
    expect(paid.body.receiptSent).toBe(true);
    expect(state.sentMail.some((m) => m.subject.includes('Receipt'))).toBe(true);
    expect(state.events.map((e) => e.event)).toContain('payment.received');
    const again = await request(app).post(`/api/customer-workflows/invoices/${created.body.id}/mark-paid`).send({});
    expect(again.body.alreadyPaid).toBe(true);
  });

  it('with Stripe key: workspace-matched customer, hosted invoice, webhook paid → receipt + payment.received; failed never touches subscription', async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_fake';
    // Another workspace's Stripe customer with the same email must not be reused.
    state.stripeCustomers = [{ id: 'cus_other_ws', email: 'dana@example.com', metadata: { workspaceId: 'ws2' } }];
    const app = appFor('ws1');
    const created = await request(app).post('/api/customer-workflows/invoices').send({ dealId: 'd1' });
    const sent = await request(app).post(`/api/customer-workflows/invoices/${created.body.id}/send`).send({});
    expect(sent.status).toBe(200);
    expect(sent.body.paymentConfigured).toBe(true);
    expect(sent.body.invoice.stripeCustomerId).not.toBe('cus_other_ws');
    expect(sent.body.invoice.hostedInvoiceUrl).toContain('invoice.stripe.test');
    expect(sent.body.invoice.stripeAccountId).toBe('acct_ws1');
    expect(sent.body.paymentRouting).toBe('ready');
    expect(state.sentMail[0].body).toContain('Pay online:');
    const stripeInvoice = state.stripeInvoices[0];
    expect(stripeInvoice.metadata.customerInvoiceId).toBe(created.body.id);
    expect(stripeInvoice.metadata.workspaceId).toBe('ws1');

    const handled = await svc.handleCustomerInvoiceStripeEvent('invoice.paid', {
      id: stripeInvoice.id, amount_paid: 165000, currency: 'usd',
      metadata: stripeInvoice.metadata,
    }, 'acct_ws1');
    expect(handled).toBe(true);
    expect(state.rows.customerInvoice[0].status).toBe('paid');
    expect(state.rows.customerInvoice[0].amountPaidCents).toBe(165000);
    expect(state.events.filter((e) => e.event === 'payment.received')).toHaveLength(1);
    expect(state.events.find((e) => e.event === 'payment.received').workspaceId).toBe('ws1');
    expect(state.sentMail.some((m) => m.subject.includes('Receipt'))).toBe(true);
    // Idempotent repeat.
    await svc.handleCustomerInvoiceStripeEvent('invoice.paid', {
      id: stripeInvoice.id, amount_paid: 165000, currency: 'usd', metadata: stripeInvoice.metadata,
    }, 'acct_ws1');
    expect(state.events.filter((e) => e.event === 'payment.received')).toHaveLength(1);
    // Stone subscription customer untouched.
    expect(state.rows.workspace[0].stripeCustomerId).toBe('cus_stone_sub');
    expect(state.rows.workspace[0].subscriptionStatus).toBeUndefined();
  });

  it('webhook payment_failed marks only the customer invoice; unknown invoice returns false', async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_fake';
    const app = appFor('ws1');
    const created = await request(app).post('/api/customer-workflows/invoices').send({ dealId: 'd1' });
    await request(app).post(`/api/customer-workflows/invoices/${created.body.id}/send`).send({});
    const stripeInvoice = state.stripeInvoices[0];
    const handled = await svc.handleCustomerInvoiceStripeEvent('invoice.payment_failed', {
      id: stripeInvoice.id, amount_due: 165000, currency: 'usd', metadata: stripeInvoice.metadata,
    }, 'acct_ws1');
    expect(handled).toBe(true);
    expect(state.rows.customerInvoice[0].status).toBe('failed');
    expect(state.rows.workspace[0].subscriptionStatus).toBeUndefined();
    expect(state.events.map((e) => e.event)).toContain('payment.failed');

    const unknown = await svc.handleCustomerInvoiceStripeEvent('invoice.paid', {
      id: 'in_stone_subscription', amount_paid: 4900, currency: 'usd', metadata: {},
    });
    expect(unknown).toBe(false);
  });

  it('invoice from approved estimate copies snapshot; cross-workspace invoice send 404s', async () => {
    const app = appFor('ws1');
    const est = await request(app).post('/api/customer-workflows/estimates').send({ dealId: 'd1', taxRateBps: 500 });
    const inv = await request(app).post('/api/customer-workflows/invoices').send({ estimateId: est.body.id });
    expect(inv.status).toBe(201);
    expect(inv.body.totalCents).toBe(est.body.totalCents);
    expect(inv.body.estimateId).toBe(est.body.id);
    const cross = await request(appFor('ws2')).post(`/api/customer-workflows/invoices/${inv.body.id}/send`).send({});
    expect(cross.status).toBe(404);
  });
});
