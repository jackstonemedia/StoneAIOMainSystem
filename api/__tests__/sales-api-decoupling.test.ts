/**
 * Sales schema/API decoupling (Step 5A + 5B list half).
 *
 * Create-from-anywhere (contact/company/standalone, no deal required)
 * and list search/filter/sort/totals/pagination for estimates, jobs,
 * invoices. Same in-memory fake-db harness as the Phase 5 suite: it
 * honours workspaceId in where clauses, so a dropped scope filter
 * leaks and fails. Legacy deal-panel list shape (plain array) is
 * asserted alongside the new envelope shape.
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
    delete: vi.fn(async ({ where }: any) => {
      const i = rows().findIndex((r) => matchWhere(r, where));
      if (i < 0) throw new Error('not found');
      return rows().splice(i, 1)[0];
    }),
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

const DAY = 86_400_000;

function seed() {
  state.rows = {
    workspace: [
      { id: 'ws1', name: 'Acme Plumbing', ownerId: 'owner1' },
      { id: 'ws2', name: 'Other Co', ownerId: 'owner2' },
    ],
    workspaceMember: [{ workspaceId: 'ws1', userId: 'tech1', role: 'member' }],
    contact: [
      { id: 'c1', workspaceId: 'ws1', companyId: 'co1', firstName: 'Dana', lastName: 'Lee', email: 'dana@example.com', dndEnabled: false },
      { id: 'c3', workspaceId: 'ws1', companyId: null, firstName: 'Maria', lastName: 'Ruiz', email: 'maria@example.com', dndEnabled: false },
      { id: 'c2', workspaceId: 'ws2', companyId: 'co2', firstName: 'Eve', lastName: 'Other', email: 'eve@example.com', dndEnabled: false },
    ],
    company: [
      { id: 'co1', workspaceId: 'ws1', name: 'Lee Homes' },
      { id: 'co3', workspaceId: 'ws1', name: 'Ruiz Rentals' },
      { id: 'co2', workspaceId: 'ws2', name: 'Other Homes' },
    ],
    deal: [
      { id: 'd1', workspaceId: 'ws1', title: 'Water heater install', amount: 0, currency: 'USD', contactId: 'c1', companyId: 'co1', status: 'open' },
      { id: 'd2', workspaceId: 'ws2', title: 'Other deal', amount: 500, currency: 'USD', contactId: 'c2', companyId: 'co2', status: 'open' },
    ],
    opportunityLineItem: [
      { id: 'li1', dealId: 'd1', name: 'Water heater', description: null, quantity: 1, unitPrice: 1200, subtotal: 1200, createdAt: new Date() },
    ],
    channelConnection: [{ id: 'gmail1', workspaceId: 'ws1', provider: 'gmail', isActive: true, email: 'acme@gmail.com' }],
    appointment: [],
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

describe('create estimate from anywhere (no deal required)', () => {
  it('contact-only: company filled from contact, dealId null, customer named', async () => {
    const res = await request(appFor('ws1')).post('/api/customer-workflows/estimates').send({
      contactId: 'c1',
      lineItems: [{ name: 'Drain clean', quantity: 2, unitPriceCents: 15000 }],
      taxRateBps: 1000,
    });
    expect(res.status).toBe(201);
    expect(res.body.dealId).toBeNull();
    expect(res.body.contactId).toBe('c1');
    expect(res.body.companyId).toBe('co1');
    expect(res.body.totalCents).toBe(33000);
    expect(res.body.customerName).toBe('Dana Lee');
    expect(res.body.companyName).toBe('Lee Homes');
    expect(res.body.title).toContain('Dana Lee');
    expect(state.rows.crmDocument[0].dealId).toBeNull();
    expect(state.rows.crmDocument[0].contactId).toBe('c1');
  });

  it('company-only via amountCents; send honestly refuses without a contact email', async () => {
    const app = appFor('ws1');
    const res = await request(app).post('/api/customer-workflows/estimates').send({
      companyId: 'co3', title: 'Quarterly maintenance', amountCents: 90000,
    });
    expect(res.status).toBe(201);
    expect(res.body.contactId).toBeNull();
    expect(res.body.customerName).toBe('Ruiz Rentals');
    expect(res.body.totalCents).toBe(90000);
    const sent = await request(app).post(`/api/customer-workflows/estimates/${res.body.id}/send`).send({});
    expect(sent.status).toBe(400);
    expect(sent.body.code).toBe('NO_CONTACT_EMAIL');
    expect(state.rows.estimate[0].status).toBe('draft');
  });

  it('standalone with line items works; no items anywhere is an honest 400', async () => {
    const app = appFor('ws1');
    const ok = await request(app).post('/api/customer-workflows/estimates').send({
      title: 'Walk-in quote', lineItems: [{ name: 'Inspection', unitPriceCents: 9900 }],
    });
    expect(ok.status).toBe(201);
    expect(ok.body.customerName).toBeNull();
    const bad = await request(app).post('/api/customer-workflows/estimates').send({ contactId: 'c3' });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('NO_LINE_ITEMS');
  });

  it('cross-workspace contact/company/deal all 404; explicit contact overrides deal contact', async () => {
    const app = appFor('ws1');
    for (const body of [
      { contactId: 'c2', amountCents: 100 },
      { companyId: 'co2', amountCents: 100 },
      { dealId: 'd2' },
      { dealId: 'd1', contactId: 'c2' },
    ]) {
      const res = await request(app).post('/api/customer-workflows/estimates').send(body);
      expect(res.status).toBe(404);
    }
    const override = await request(app).post('/api/customer-workflows/estimates')
      .send({ dealId: 'd1', contactId: 'c3' });
    expect(override.status).toBe(201);
    expect(override.body.contactId).toBe('c3');
    expect(override.body.companyId).toBe('co1'); // deal company kept
    expect(override.body.totalCents).toBe(120000); // deal line items copied
  });

  it('explicit currency honoured + uppercased', async () => {
    const res = await request(appFor('ws1')).post('/api/customer-workflows/estimates').send({
      contactId: 'c3', amountCents: 5000, currency: 'eur',
    });
    expect(res.status).toBe(201);
    expect(res.body.currency).toBe('EUR');
  });

  it('deal-less estimate: send + public approve creates a deal-less job, notify link sane', async () => {
    const app = appFor('ws1');
    const created = await request(app).post('/api/customer-workflows/estimates').send({
      contactId: 'c3', lineItems: [{ name: 'Friday clean', unitPriceCents: 40000 }],
    });
    const sent = await request(app).post(`/api/customer-workflows/estimates/${created.body.id}/send`).send({});
    expect(sent.status).toBe(200);
    expect(state.sentMail[0].to).toBe('maria@example.com');
    const token = sent.body.approvalLink.split('/estimate/')[1];
    const approve = await request(app).post(`/api/public/customer-workflows/estimate/${token}/approve`).send({ name: 'Maria Ruiz' });
    expect(approve.status).toBe(200);
    expect(state.rows.serviceJob).toHaveLength(1);
    expect(state.rows.serviceJob[0].dealId).toBeNull();
    expect(state.rows.serviceJob[0].contactId).toBe('c3');
    const note = state.notifications.find((n) => n.type === 'estimate_decision');
    expect(note.link).not.toContain('null');
    expect(note.link).not.toContain('undefined');
  });
});

describe('create invoice from anywhere (no deal required)', () => {
  it('contact-only and company-only and standalone invoices', async () => {
    const app = appFor('ws1');
    const byContact = await request(app).post('/api/customer-workflows/invoices').send({
      contactId: 'c3', lineItems: [{ name: 'Friday clean', unitPriceCents: 40000 }],
    });
    expect(byContact.status).toBe(201);
    expect(byContact.body.dealId).toBeNull();
    expect(byContact.body.contactId).toBe('c3');
    expect(byContact.body.customerName).toBe('Maria Ruiz');

    const byCompany = await request(app).post('/api/customer-workflows/invoices').send({
      companyId: 'co3', amountCents: 25000, title: 'Rentals — May',
    });
    expect(byCompany.status).toBe(201);
    expect(byCompany.body.companyId).toBe('co3');
    expect(byCompany.body.customerName).toBe('Ruiz Rentals');

    const standalone = await request(app).post('/api/customer-workflows/invoices').send({
      amountCents: 12345,
    });
    expect(standalone.status).toBe(201);
    expect(standalone.body.totalCents).toBe(12345);
  });

  it('no source + no items 400s; cross-workspace associations 404', async () => {
    const app = appFor('ws1');
    const bad = await request(app).post('/api/customer-workflows/invoices').send({ contactId: 'c3' });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('NO_LINE_ITEMS');
    for (const body of [
      { contactId: 'c2', amountCents: 100 },
      { companyId: 'co2', amountCents: 100 },
      { estimateId: 'missing', amountCents: 100 },
      { jobId: 'missing', amountCents: 100 },
    ]) {
      const res = await request(app).post('/api/customer-workflows/invoices').send(body);
      expect(res.status).toBe(404);
    }
  });

  it('invoice from a deal-less estimate copies snapshot, stays deal-less', async () => {
    const app = appFor('ws1');
    const est = await request(app).post('/api/customer-workflows/estimates').send({
      contactId: 'c1', lineItems: [{ name: 'Drain clean', unitPriceCents: 30000 }], taxRateBps: 500,
    });
    const inv = await request(app).post('/api/customer-workflows/invoices').send({ estimateId: est.body.id });
    expect(inv.status).toBe(201);
    expect(inv.body.dealId).toBeNull();
    expect(inv.body.estimateId).toBe(est.body.id);
    expect(inv.body.contactId).toBe('c1');
    expect(inv.body.companyId).toBe('co1');
    expect(inv.body.totalCents).toBe(est.body.totalCents);
  });

  it('job create fills company from contact (parity)', async () => {
    const res = await request(appFor('ws1')).post('/api/customer-workflows/jobs')
      .send({ title: 'Drain clean', contactId: 'c1' });
    expect(res.status).toBe(201);
    expect(res.body.companyId).toBe('co1');
    expect(res.body.customerName).toBe('Dana Lee');
  });
});

function seedSalesRows() {
  const now = Date.now();
  state.rows.estimate = [
    { id: 'e1', workspaceId: 'ws1', dealId: 'd1', contactId: 'c1', companyId: 'co1', title: 'Heater estimate', status: 'sent', currency: 'USD', lineItemsJson: '[]', totalCents: 120000, expiresAt: new Date(now + 5 * DAY), createdAt: new Date(now - 3 * DAY), updatedAt: new Date(now - 3 * DAY) },
    { id: 'e2', workspaceId: 'ws1', dealId: null, contactId: 'c3', companyId: null, title: 'Clean estimate', status: 'sent', currency: 'USD', lineItemsJson: '[]', totalCents: 40000, expiresAt: new Date(now - DAY), createdAt: new Date(now - 2 * DAY), updatedAt: new Date(now - 2 * DAY) },
    { id: 'e3', workspaceId: 'ws1', dealId: null, contactId: null, companyId: 'co3', title: 'Rentals estimate', status: 'approved', currency: 'USD', lineItemsJson: '[]', totalCents: 90000, expiresAt: null, createdAt: new Date(now - DAY), updatedAt: new Date(now - DAY) },
    { id: 'eX', workspaceId: 'ws2', dealId: 'd2', contactId: 'c2', companyId: 'co2', title: 'Other estimate', status: 'sent', currency: 'USD', lineItemsJson: '[]', totalCents: 99900, expiresAt: null, createdAt: new Date(now), updatedAt: new Date(now) },
  ];
  state.rows.customerInvoice = [
    { id: 'i1', workspaceId: 'ws1', dealId: 'd1', contactId: 'c1', companyId: 'co1', title: 'Heater invoice', status: 'sent', currency: 'USD', lineItemsJson: '[]', totalCents: 120000, amountPaidCents: 0, dueDate: new Date(now - 2 * DAY), paidAt: null, createdAt: new Date(now - 9 * DAY), updatedAt: new Date(now - 9 * DAY) },
    { id: 'i2', workspaceId: 'ws1', dealId: null, contactId: 'c3', companyId: null, title: 'Clean invoice', status: 'sent', currency: 'USD', lineItemsJson: '[]', totalCents: 40000, amountPaidCents: 10000, dueDate: new Date(now + 5 * DAY), paidAt: null, createdAt: new Date(now - 4 * DAY), updatedAt: new Date(now - 4 * DAY) },
    { id: 'i3', workspaceId: 'ws1', dealId: null, contactId: null, companyId: 'co3', title: 'Rentals invoice', status: 'paid', currency: 'USD', lineItemsJson: '[]', totalCents: 90000, amountPaidCents: 90000, dueDate: null, paidAt: new Date(now), createdAt: new Date(now - DAY), updatedAt: new Date(now) },
    { id: 'iX', workspaceId: 'ws2', dealId: 'd2', contactId: 'c2', companyId: 'co2', title: 'Other invoice', status: 'sent', currency: 'USD', lineItemsJson: '[]', totalCents: 99900, amountPaidCents: 0, dueDate: new Date(now - DAY), paidAt: null, createdAt: new Date(now), updatedAt: new Date(now) },
  ];
  state.rows.serviceJob = [
    { id: 'j1', workspaceId: 'ws1', dealId: 'd1', contactId: 'c1', companyId: 'co1', title: 'Install heater', status: 'scheduled', scheduledStart: new Date(now + 2 * DAY), assigneeIdsJson: '[]', createdAt: new Date(now - 3 * DAY), updatedAt: new Date(now - 3 * DAY) },
    { id: 'j2', workspaceId: 'ws1', dealId: null, contactId: 'c3', companyId: null, title: 'Friday clean', status: 'completed', scheduledStart: new Date(now - DAY), assigneeIdsJson: '[]', createdAt: new Date(now - 2 * DAY), updatedAt: new Date(now - DAY) },
    { id: 'j3', workspaceId: 'ws1', dealId: null, contactId: null, companyId: 'co3', title: 'Rentals turnover', status: 'scheduled', scheduledStart: null, assigneeIdsJson: '[]', createdAt: new Date(now - DAY), updatedAt: new Date(now - DAY) },
    { id: 'jX', workspaceId: 'ws2', dealId: 'd2', contactId: 'c2', companyId: 'co2', title: 'Other job', status: 'scheduled', scheduledStart: null, assigneeIdsJson: '[]', createdAt: new Date(now), updatedAt: new Date(now) },
  ];
  state.rows.task = [
    { id: 't1', workspaceId: 'ws1', jobId: 'j1', title: 'Bring fittings', status: 'pending', createdAt: new Date(now) },
  ];
}

describe('sales lists: search/filter/sort/totals/pagination', () => {
  beforeEach(seedSalesRows);

  it('legacy deal-panel call still returns a plain array with customer names', async () => {
    const app = appFor('ws1');
    const est = await request(app).get('/api/customer-workflows/estimates?dealId=d1');
    expect(Array.isArray(est.body)).toBe(true);
    expect(est.body).toHaveLength(1);
    expect(est.body[0].customerName).toBe('Dana Lee');
    expect(est.body[0].contactEmail).toBeUndefined();
    const jobs = await request(app).get('/api/customer-workflows/jobs?status=scheduled');
    expect(Array.isArray(jobs.body)).toBe(true);
    expect(jobs.body.map((j: any) => j.id).sort()).toEqual(['j1', 'j3']);
  });

  it('estimates envelope: totals, derived expired filter, search by customer/email/company', async () => {
    const app = appFor('ws1');
    const all = await request(app).get('/api/customer-workflows/estimates?envelope=1');
    expect(all.body.total).toBe(3);
    expect(all.body.totals).toMatchObject({
      count: 3, totalCents: 250000, awaitingCents: 120000, awaitingCount: 1, approvedCents: 90000,
    });
    const expired = await request(app).get('/api/customer-workflows/estimates?status=expired');
    expect(expired.body.items.map((e: any) => e.id)).toEqual(['e2']);
    const sent = await request(app).get('/api/customer-workflows/estimates?status=sent');
    expect(sent.body.items.map((e: any) => e.id)).toEqual(['e1']); // e2 is expired, not sent
    for (const [term, id] of [['maria', 'e2'], ['maria@example', 'e2'], ['ruiz rentals', 'e3'], ['heater', 'e1'], ['lee homes', 'e1']]) {
      const res = await request(app).get(`/api/customer-workflows/estimates?search=${encodeURIComponent(term)}`);
      expect(res.body.items.map((e: any) => e.id)).toEqual([id]);
    }
    const byCompany = await request(app).get('/api/customer-workflows/estimates?companyId=co3');
    expect(byCompany.body.items.map((e: any) => e.id)).toEqual(['e3']);
  });

  it('invoices envelope: outstanding/overdue/paid totals, overdue filter, sort + pagination', async () => {
    const app = appFor('ws1');
    const all = await request(app).get('/api/customer-workflows/invoices?envelope=1');
    expect(all.body.total).toBe(3);
    expect(all.body.totals).toMatchObject({
      count: 3,
      totalCents: 250000,
      outstandingCents: 150000, // 120000 + (40000-10000)
      outstandingCount: 2,
      overdueCents: 120000,
      overdueCount: 1,
      paidCents: 90000,
      paidThisMonthCents: 90000,
    });
    const overdue = await request(app).get('/api/customer-workflows/invoices?status=overdue');
    expect(overdue.body.items.map((i: any) => i.id)).toEqual(['i1']);
    expect(overdue.body.items[0].displayStatus).toBe('overdue');

    const byAmount = await request(app).get('/api/customer-workflows/invoices?sort=totalCents&direction=asc');
    expect(byAmount.body.items.map((i: any) => i.id)).toEqual(['i2', 'i3', 'i1']);
    const byDue = await request(app).get('/api/customer-workflows/invoices?sort=dueDate&direction=asc');
    expect(byDue.body.items.map((i: any) => i.id)).toEqual(['i1', 'i2', 'i3']); // null due last
    const page2 = await request(app).get('/api/customer-workflows/invoices?sort=totalCents&direction=desc&page=2&limit=2');
    expect(page2.body.items.map((i: any) => i.id)).toEqual(['i2']);
    expect(page2.body).toMatchObject({ total: 3, page: 2, limit: 2, totalPages: 2 });
    // Totals describe the full filtered set, not the page.
    expect(page2.body.totals.count).toBe(3);
    const search = await request(app).get('/api/customer-workflows/invoices?search=ruiz');
    expect(search.body.items.map((i: any) => i.id)).toEqual(['i3', 'i2']); // Ruiz Rentals + Maria Ruiz
    expect(search.body.items[0].customerName).toBe('Ruiz Rentals');
  });

  it('jobs envelope: byStatus totals, search, schedule sort with nulls last, tasks joined', async () => {
    const app = appFor('ws1');
    const all = await request(app).get('/api/customer-workflows/jobs?envelope=1');
    expect(all.body.total).toBe(3);
    expect(all.body.totals.byStatus).toEqual({
      scheduled: 2, in_progress: 0, completed: 1, cancelled: 0,
    });
    const sorted = await request(app).get('/api/customer-workflows/jobs?sort=scheduledStart&direction=asc');
    expect(sorted.body.items.map((j: any) => j.id)).toEqual(['j2', 'j1', 'j3']);
    expect(sorted.body.items.find((j: any) => j.id === 'j1').tasks).toHaveLength(1);
    const search = await request(app).get('/api/customer-workflows/jobs?search=dana');
    expect(search.body.items.map((j: any) => j.id)).toEqual(['j1']);
    const paged = await request(app).get('/api/customer-workflows/jobs?page=1&limit=1');
    expect(paged.body.items).toHaveLength(1);
    expect(paged.body.total).toBe(3);
  });

  it('workspace isolation + invalid query values are honest 400s', async () => {
    const app = appFor('ws1');
    const other = await request(appFor('ws2')).get('/api/customer-workflows/invoices?envelope=1');
    expect(other.body.items.map((i: any) => i.id)).toEqual(['iX']);
    for (const url of [
      '/api/customer-workflows/estimates?status=bogus',
      '/api/customer-workflows/invoices?status=scheduled',
      '/api/customer-workflows/jobs?status=paid',
      '/api/customer-workflows/invoices?sort=banana',
      '/api/customer-workflows/invoices?direction=sideways',
      '/api/customer-workflows/invoices?page=0',
      '/api/customer-workflows/invoices?limit=201',
      '/api/customer-workflows/invoices?limit=abc',
    ]) {
      const res = await request(app).get(url);
      expect(res.status, url).toBe(400);
      expect(res.body.code).toBe('INVALID_QUERY');
    }
  });
});

describe('draft edit/delete + job edit (Sales screens)', () => {
  it('edits a draft estimate line items/tax and recomputes totals; sent is locked', async () => {
    const app = appFor('ws1');
    const created = await request(app).post('/api/customer-workflows/estimates').send({
      contactId: 'c1', lineItems: [{ name: 'Visit', quantity: 1, unitPriceCents: 10000 }],
    });
    expect(created.status).toBe(201);
    const edited = await request(app).patch(`/api/customer-workflows/estimates/${created.body.id}`).send({
      title: 'Estimate — Lee Homes (revised)', taxRateBps: 1000,
      lineItems: [
        { name: 'Visit', quantity: 2, unitPriceCents: 10000 },
        { name: 'Parts', quantity: 1, unitPriceCents: 5000 },
      ],
    });
    expect(edited.status).toBe(200);
    expect(edited.body).toMatchObject({ subtotalCents: 25000, taxCents: 2500, totalCents: 27500 });
    expect(edited.body.customerName).toBe('Dana Lee');

    const sent = await request(app).post(`/api/customer-workflows/estimates/${created.body.id}/send`);
    expect(sent.status).toBe(200);
    const locked = await request(app).patch(`/api/customer-workflows/estimates/${created.body.id}`).send({ title: 'Nope' });
    expect(locked.status).toBe(409);
    expect(locked.body.code).toBe('NOT_DRAFT');
    const delLocked = await request(app).delete(`/api/customer-workflows/estimates/${created.body.id}`);
    expect(delLocked.status).toBe(409);
  });

  it('deletes a draft invoice, locks sent invoices, and isolates workspaces', async () => {
    const app = appFor('ws1');
    const draft = await request(app).post('/api/customer-workflows/invoices').send({
      contactId: 'c1', lineItems: [{ name: 'Work', quantity: 1, unitPriceCents: 42000 }],
    });
    expect(draft.status).toBe(201);
    const edited = await request(app).patch(`/api/customer-workflows/invoices/${draft.body.id}`).send({
      lineItems: [{ name: 'Work', quantity: 1, unitPriceCents: 45000 }],
    });
    expect(edited.body.totalCents).toBe(45000);
    // Cross-workspace edit/delete 404s, never leaks.
    expect((await request(appFor('ws2')).patch(`/api/customer-workflows/invoices/${draft.body.id}`).send({ title: 'X' })).status).toBe(404);
    const del = await request(app).delete(`/api/customer-workflows/invoices/${draft.body.id}`);
    expect(del.status).toBe(200);
    expect(del.body.deleted).toBe(true);
    const list = await request(app).get('/api/customer-workflows/invoices?envelope=1');
    expect(list.body.total).toBe(0);
  });

  it('edits job title/schedule/customer without touching status', async () => {
    const app = appFor('ws1');
    const job = await request(app).post('/api/customer-workflows/jobs').send({ title: 'Install', contactId: 'c1' });
    expect(job.status).toBe(201);
    const edited = await request(app).patch(`/api/customer-workflows/jobs/${job.body.id}`).send({
      title: 'Install — Lee Homes', scheduledStart: '2027-01-05T15:00:00.000Z', notes: 'Gate code on file',
    });
    expect(edited.status).toBe(200);
    expect(edited.body).toMatchObject({ title: 'Install — Lee Homes', status: 'scheduled', notes: 'Gate code on file' });
    expect(edited.body.customerName).toBe('Dana Lee');
  });
});
