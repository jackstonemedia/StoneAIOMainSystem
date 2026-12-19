/**
 * Unified Slice D — canonical relations.
 * Task.appointmentId, Appointment.dealId/companyId,
 * CrmDocument.contactId/companyId/dealId: all nullable, all
 * workspace-validated on write (cross-workspace FK = rejection, never
 * attachment), documents filterable by linked record, and the contact /
 * company / opportunity timelines surface documents + deal/company-linked
 * appointments.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

const state = vi.hoisted(() => ({ tables: {} as Record<string, any[]> }));

function matchWhere(where: any, row: any): boolean {
  if (!where) return true;
  return Object.entries(where).every(([k, v]: [string, any]) => {
    if (k === 'OR') return (v as any[]).some((w) => matchWhere(w, row));
    if (k === 'AND') return (v as any[]).every((w) => matchWhere(w, row));
    if (v && typeof v === 'object' && !(v instanceof Date)) {
      if ('in' in v) return v.in.includes(row[k]);
      if ('gte' in v || 'lte' in v) return true;
      return true; // relation filters not exercised here
    }
    return row[k] === v;
  });
}

function makeModel(name: string) {
  const rows = () => (state.tables[name] ??= []);
  const decorate = (row: any, args: any) => {
    let out = { ...row };
    if (args?.include) {
      for (const rel of Object.keys(args.include)) {
        const fk = `${rel}Id`;
        const target = (state.tables[rel] ?? []).find((r) => r.id === row[fk]);
        out[rel] = target ? { ...target } : null;
      }
    }
    if (args?.select) {
      const picked: any = {};
      for (const k of Object.keys(args.select)) if (args.select[k]) picked[k] = out[k];
      out = picked;
    }
    return out;
  };
  return {
    findMany: vi.fn(async (args: any = {}) =>
      rows().filter((r) => matchWhere(args.where, r)).map((r) => decorate(r, args))),
    findFirst: vi.fn(async (args: any = {}) => {
      const row = rows().find((r) => matchWhere(args.where, r));
      return row ? decorate(row, args) : null;
    }),
    findUnique: vi.fn(async (args: any = {}) => {
      const row = rows().find((r) => matchWhere(args.where, r));
      return row ? decorate(row, args) : null;
    }),
    create: vi.fn(async (args: any) => {
      const row = { id: `${name}_${rows().length + 1}`, createdAt: new Date(), updatedAt: new Date(), ...args.data };
      rows().push(row);
      return decorate(row, args);
    }),
    update: vi.fn(async (args: any) => {
      const row = rows().find((r) => matchWhere(args.where, r));
      if (!row) throw new Error('Record not found');
      Object.assign(row, args.data, { updatedAt: new Date() });
      return decorate(row, args);
    }),
    delete: vi.fn(async (args: any) => {
      const i = rows().findIndex((r) => matchWhere(args.where, r));
      if (i === -1) throw new Error('Record not found');
      return rows().splice(i, 1)[0];
    }),
    deleteMany: vi.fn(async (args: any = {}) => {
      const before = rows().length;
      state.tables[name] = rows().filter((r) => !matchWhere(args.where, r));
      return { count: before - state.tables[name].length };
    }),
    count: vi.fn(async (args: any = {}) => rows().filter((r) => matchWhere(args.where, r)).length),
  };
}

vi.mock('../../infrastructure/database/client.js', () => ({
  db: new Proxy({}, { get: (_t, prop: string) => makeModel(prop) }),
}));
vi.mock('../services/trigger-emitter.service.js', () => ({ emitTrigger: vi.fn(async () => {}) }));

import crmRouter from '../routes/crm.routes.js';
import businessRouter from '../routes/business.routes.js';
import { getContactTimeline, getCompanyTimeline, getOpportunityTimeline } from '../services/crm-timeline.service.js';

const app = express();
app.use(express.json());
app.use((req: any, _res, next) => { req.workspaceId = 'ws1'; req.userId = 'user1'; next(); });
app.use('/api/crm', crmRouter);
app.use('/api/business', businessRouter);

const T = (s: string) => new Date(s);
beforeEach(() => {
  state.tables = {
    contact: [
      { id: 'c1', workspaceId: 'ws1', firstName: 'Ada', lastName: 'L', companyId: 'co1' },
      { id: 'cX', workspaceId: 'ws2', firstName: 'Eve', lastName: 'X', companyId: null },
    ],
    company: [
      { id: 'co1', workspaceId: 'ws1', name: 'Acme' },
      { id: 'coX', workspaceId: 'ws2', name: 'Foreign Co' },
    ],
    deal: [
      { id: 'd1', workspaceId: 'ws1', title: 'Big Deal', contactId: 'c1', companyId: 'co1', amount: 5000, status: 'open', createdAt: T('2026-12-01T10:00:00Z') },
      { id: 'dX', workspaceId: 'ws2', title: 'Foreign Deal', contactId: 'cX', companyId: null, amount: 1, status: 'open', createdAt: T('2026-12-01T10:00:00Z') },
    ],
    appointment: [
      { id: 'a1', workspaceId: 'ws1', title: 'Kickoff', contactId: 'c1', dealId: 'd1', companyId: 'co1', status: 'scheduled', startTime: T('2026-12-20T10:00:00Z'), endTime: T('2026-12-20T11:00:00Z'), createdAt: T('2026-12-02T10:00:00Z') },
      { id: 'aX', workspaceId: 'ws2', title: 'Foreign Meet', contactId: 'cX', dealId: 'dX', companyId: null, status: 'scheduled', startTime: T('2026-12-20T10:00:00Z'), endTime: T('2026-12-20T11:00:00Z'), createdAt: T('2026-12-02T10:00:00Z') },
    ],
    task: [],
    crmDocument: [
      { id: 'doc1', workspaceId: 'ws1', title: 'Proposal', content: 'hi', contactId: 'c1', companyId: null, dealId: 'd1', createdAt: T('2026-12-03T10:00:00Z'), updatedAt: T('2026-12-03T10:00:00Z') },
      { id: 'docX', workspaceId: 'ws2', title: 'Secret', content: 'x', contactId: 'cX', companyId: null, dealId: null, createdAt: T('2026-12-03T10:00:00Z'), updatedAt: T('2026-12-03T10:00:00Z') },
    ],
  };
});

describe('Slice D: task → appointment', () => {
  it('creates a task linked to an own appointment and returns the link', async () => {
    const res = await request(app).post('/api/crm/tasks').send({ title: 'Prep', contactId: 'c1', appointmentId: 'a1' });
    expect(res.status).toBe(200);
    expect(res.body.appointmentId).toBe('a1');
    expect(res.body.appointment.title).toBe('Kickoff');
  });
  it('rejects a cross-workspace appointmentId', async () => {
    const res = await request(app).post('/api/crm/tasks').send({ title: 'Prep', appointmentId: 'aX' });
    expect(res.status).toBe(400);
    expect(state.tables.task).toHaveLength(0);
  });
  it('rejects cross-workspace appointmentId on update; null clears', async () => {
    const created = await request(app).post('/api/crm/tasks').send({ title: 'Prep', appointmentId: 'a1' });
    const bad = await request(app).put(`/api/crm/tasks/${created.body.id}`).send({ appointmentId: 'aX' });
    expect(bad.status).toBe(400);
    const cleared = await request(app).put(`/api/crm/tasks/${created.body.id}`).send({ appointmentId: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.appointmentId).toBeNull();
  });
});

describe('Slice D: appointment → deal/company', () => {
  const base = { title: 'Demo', contactId: 'c1', startTime: '2026-12-21T10:00:00Z', endTime: '2026-12-21T11:00:00Z' };
  it('creates with own deal + company and returns them', async () => {
    const res = await request(app).post('/api/business/appointments').send({ ...base, dealId: 'd1', companyId: 'co1' });
    expect(res.status).toBe(200);
    expect(res.body.deal.title).toBe('Big Deal');
    expect(res.body.company.name).toBe('Acme');
  });
  it('rejects cross-workspace dealId and companyId', async () => {
    expect((await request(app).post('/api/business/appointments').send({ ...base, dealId: 'dX' })).status).toBe(400);
    expect((await request(app).post('/api/business/appointments').send({ ...base, companyId: 'coX' })).status).toBe(400);
    expect(state.tables.appointment).toHaveLength(2);
  });
  it('rejects cross-workspace dealId on update; filters by deal/company', async () => {
    const bad = await request(app).put('/api/business/appointments/a1').send({ dealId: 'dX' });
    expect(bad.status).toBe(400);
    const byDeal = await request(app).get('/api/business/appointments?dealId=d1');
    expect(byDeal.body.map((a: any) => a.id)).toEqual(['a1']);
    const byCompany = await request(app).get('/api/business/appointments?companyId=co1');
    expect(byCompany.body.map((a: any) => a.id)).toEqual(['a1']);
  });
});

describe('Slice D: document links', () => {
  it('creates linked to contact/company/deal; lists filtered by contact', async () => {
    const res = await request(app).post('/api/crm/documents').send({ title: 'SOW', content: 'x', contactId: 'c1', companyId: 'co1', dealId: 'd1' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ contactId: 'c1', companyId: 'co1', dealId: 'd1' });
    const list = await request(app).get('/api/crm/documents?contactId=c1');
    expect(list.body.map((d: any) => d.title).sort()).toEqual(['Proposal', 'SOW']);
    const foreign = await request(app).get('/api/crm/documents?contactId=cX');
    expect(foreign.body).toHaveLength(0);
  });
  it('rejects cross-workspace contact/company/deal links on create and update', async () => {
    for (const body of [{ contactId: 'cX' }, { companyId: 'coX' }, { dealId: 'dX' }]) {
      const res = await request(app).post('/api/crm/documents').send({ title: 'Nope', ...body });
      expect(res.status).toBe(400);
    }
    const bad = await request(app).put('/api/crm/documents/doc1').send({ dealId: 'dX' });
    expect(bad.status).toBe(400);
    const cleared = await request(app).put('/api/crm/documents/doc1').send({ dealId: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.dealId).toBeNull();
  });
});

describe('Slice D: timelines include documents + linked appointments', () => {
  it('contact timeline has document and deal-linked appointment', async () => {
    const page = await getContactTimeline('c1', 'ws1');
    const kinds = page!.items.map((i) => `${i.kind}:${i.title}`);
    expect(kinds.some((k) => k.startsWith('document:') && k.includes('Proposal'))).toBe(true);
    expect(kinds.some((k) => k.startsWith('appointment:') && k.includes('Kickoff'))).toBe(true);
    expect(page!.items.some((i) => i.title.includes('Secret'))).toBe(false);
  });
  it('company timeline reaches appointment via companyId and document via deal', async () => {
    const page = await getCompanyTimeline('co1', 'ws1');
    expect(page!.items.some((i) => i.kind === 'appointment' && i.title.includes('Kickoff'))).toBe(true);
    expect(page!.items.some((i) => i.kind === 'document' && i.title.includes('Proposal'))).toBe(true);
  });
  it('opportunity timeline has its document and appointment', async () => {
    const page = await getOpportunityTimeline('d1', 'ws1');
    expect(page!.items.some((i) => i.kind === 'document')).toBe(true);
    expect(page!.items.some((i) => i.kind === 'appointment' && i.title.includes('Kickoff'))).toBe(true);
  });
});
