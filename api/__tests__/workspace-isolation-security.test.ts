/**
 * Workspace-isolation security regression suite (spec §7.1).
 *
 * Every test here is a cross-workspace attack: tenant A names tenant B's
 * ids (in the path, the body, bulk arrays, child-resource ids, workflow
 * node config, AI tool args, or public tracking params) and the attack
 * must neither read, mutate, delete, move, nor send through B's data.
 *
 * The db mock is a small in-memory Prisma stand-in that honours `where`
 * clauses the way Prisma does, so a missing workspaceId in a query is a
 * real failure here, not a mock artifact.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

const { store, seed, table, dbMock } = vi.hoisted(() => {
  // ── In-memory Prisma stand-in ────────────────────────────────────────────────
  type Row = Record<string, any>;
  const store: Record<string, Map<string, Row>> = {};
  let seq = 0;

  function table(name: string): Map<string, Row> {
    if (!store[name]) store[name] = new Map();
    return store[name];
  }
  function seed(name: string, row: Row): Row {
    const r: Row = { createdAt: new Date(), updatedAt: new Date(), ...row };
    table(name).set(r.id, r);
    return r;
  }
  const RELATIONS: Record<string, { table: string; fk: string }> = {
    contact: { table: 'contact', fk: 'contactId' },
    company: { table: 'company', fk: 'companyId' },
    pipeline: { table: 'pipeline', fk: 'pipelineId' },
    pipelineStage: { table: 'pipelineStage', fk: 'pipelineStageId' },
    conversation: { table: 'conversation', fk: 'conversationId' },
    deal: { table: 'deal', fk: 'dealId' },
    team: { table: 'inboxTeam', fk: 'teamId' },
  };
  function matches(row: Row, where: any): boolean {
    if (!where) return true;
    for (const [key, cond] of Object.entries(where)) {
      if (key === 'OR') {
        if (!(cond as any[]).some((w) => matches(row, w))) return false;
        continue;
      }
      if (key === 'AND') {
        if (!(cond as any[]).every((w) => matches(row, w))) return false;
        continue;
      }
      if (RELATIONS[key] && cond && typeof cond === 'object' && !('in' in (cond as any))) {
        const rel = RELATIONS[key];
        const parent = table(rel.table).get(row[rel.fk]);
        if (!parent || !matches(parent, cond)) return false;
        continue;
      }
      if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
        const c = cond as any;
        if ('in' in c) { if (!c.in.includes(row[key])) return false; continue; }
        if ('not' in c) { if (row[key] === c.not) return false; continue; }
        if ('contains' in c) { if (!String(row[key] ?? '').includes(c.contains)) return false; continue; }
        continue;
      }
      if (row[key] !== cond) return false;
    }
    return true;
  }
  function withInclude(name: string, row: Row, include: any): Row {
    if (!include) return row;
    const out = { ...row };
    for (const key of Object.keys(include)) {
      if (key === '_count') { out._count = { records: 0 }; continue; }
      const rel = RELATIONS[key];
      if (rel) out[key] = table(rel.table).get(row[rel.fk]) ?? null;
      else if (key === 'fields') out.fields = [...table('automationTableField').values()].filter((f) => f.tableId === row.id);
      else if (key === 'messages') out.messages = [...table('conversationMessage').values()].filter((m) => m.conversationId === row.id);
      else if (key === 'stages') out.stages = [...table('pipelineStage').values()].filter((s) => s.pipelineId === row.id);
      else if (key === 'members') out.members = [...table('inboxTeamMember').values()].filter((m) => m.teamId === row.id);
      else if (key === 'lineItems') out.lineItems = [...table('opportunityLineItem').values()].filter((i) => i.dealId === row.id);
      else out[key] = null;
    }
    return out;
  }
  function delegate(name: string) {
    const rows = () => [...table(name).values()];
    const find = (where: any) => rows().filter((r) => matches(r, where));
    return {
      findMany: vi.fn(async ({ where, include }: any = {}) => find(where).map((r) => withInclude(name, r, include))),
      findFirst: vi.fn(async ({ where, include }: any = {}) => {
        const r = find(where)[0];
        return r ? withInclude(name, r, include) : null;
      }),
      findUnique: vi.fn(async ({ where, include }: any = {}) => {
        const r = find(where)[0];
        return r ? withInclude(name, r, include) : null;
      }),
      findFirstOrThrow: vi.fn(async ({ where, include }: any = {}) => {
        const r = find(where)[0];
        if (!r) throw new Error('Record not found');
        return withInclude(name, r, include);
      }),
      findUniqueOrThrow: vi.fn(async ({ where, include }: any = {}) => {
        const r = find(where)[0];
        if (!r) throw new Error('Record not found');
        return withInclude(name, r, include);
      }),
      create: vi.fn(async ({ data, include }: any) => {
        const row = seed(name, { id: data.id ?? `${name}-${++seq}`, ...data });
        return withInclude(name, row, include);
      }),
      update: vi.fn(async ({ where, data, include }: any) => {
        const r = find(where)[0];
        if (!r) throw new Error('Record to update not found');
        Object.assign(r, data, { updatedAt: new Date() });
        return withInclude(name, r, include);
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        const hit = find(where);
        for (const r of hit) Object.assign(r, data, { updatedAt: new Date() });
        return { count: hit.length };
      }),
      delete: vi.fn(async ({ where }: any) => {
        const r = find(where)[0];
        if (!r) throw new Error('Record to delete does not exist');
        table(name).delete(r.id);
        return r;
      }),
      deleteMany: vi.fn(async ({ where }: any = {}) => {
        const hit = find(where);
        for (const r of hit) table(name).delete(r.id);
        return { count: hit.length };
      }),
      count: vi.fn(async ({ where }: any = {}) => find(where).length),
      upsert: vi.fn(async ({ where, create, update }: any) => {
        const key = Object.values(where)[0] as any;
        const existing = find(key)[0];
        if (existing) { Object.assign(existing, update); return existing; }
        return seed(name, { id: `${name}-${++seq}`, ...create });
      }),
    };
  }
  const dbMock: any = new Proxy({}, {
    get: (_t, prop: string) => {
      if (prop === '$transaction') return async (fn: any) => fn(dbMock);
      return delegate(prop);
    },
  });

  return { store, seed, table, dbMock };
});

vi.mock('../../infrastructure/database/client.js', () => ({ db: dbMock }));
vi.mock('../services/trigger-emitter.service.js', () => ({
  emitTrigger: vi.fn(async () => {}),
}));
// The Prisma client is not generated in this environment
// (npm install --ignore-scripts); enum imports resolve to identity maps.
vi.mock('@prisma/client', () => {
  const enumProxy = new Proxy({}, { get: (_t, prop: string) => prop });
  return new Proxy(
    {
      Prisma: { JsonNull: null },
      EmailEventType: enumProxy,
      CampaignStatus: enumProxy,
      SubscriptionStatus: enumProxy,
      ConsentSource: enumProxy,
    },
    { get: (t: any, prop: string) => (prop in t ? t[prop] : enumProxy) },
  );
});
vi.mock('../middleware/plan-guard.js', () => ({
  assertPlan: vi.fn(async () => {}),
  EMAIL_AND_AUTOMATION_PLAN: 'plus',
  requirePlan: () => (_req: any, _res: any, next: any) => next(),
}));

import businessRouter, { dispatchOutboundMessage } from '../routes/business.routes.js';
import tablesRouter from '../routes/tables.routes.js';
import notificationsRouter from '../routes/notifications.routes.js';
import inboxRouter from '../routes/inbox.routes.js';
import { executeTool } from '../routes/ai-executor.js';
import * as crm from '../services/crm.service.js';
import * as opp from '../services/opportunities.service.js';
import { addContactToList } from '../services/email-marketing/audience.service.js';
import { createCampaign } from '../services/email-marketing/campaigns.service.js';
import { handleTrackClick, handleTrackOpen } from '../routes/email-marketing.routes.js';
import { crmCreateDeal } from '../services/workflow-engine/nodes/crm-create-deal.js';
import { crmCreateNote } from '../services/workflow-engine/nodes/crm-create-note.js';
import { calendarTools } from '../services/assistant/tools/calendar.tools.js';
import { errorHandler } from '../middleware/error.js';

const A = 'ws-tenant-a';
const B = 'ws-tenant-b';

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => {
    req.workspaceId = (req.headers['x-workspace-id'] as string) || A;
    req.userId = 'user-a';
    req.userRole = 'admin';
    next();
  });
  app.use('/api/business', businessRouter);
  app.use('/api/tables', tablesRouter);
  app.use('/api/notifications', notificationsRouter);
  app.use('/api/inbox', inboxRouter);
  app.use(errorHandler);
  return app;
}
const app = makeApp();
const asA = (r: request.Test) => r.set('x-workspace-id', A);

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k];
  // Tenant B fixtures (the victim) + tenant A fixtures (the attacker).
  seed('contact', { id: 'ct-a', workspaceId: A, firstName: 'Alice', email: 'alice@a.example' });
  seed('contact', { id: 'ct-b', workspaceId: B, firstName: 'Bob', email: 'bob@b.example' });
  seed('company', { id: 'co-a', workspaceId: A, name: 'A Co' });
  seed('company', { id: 'co-b', workspaceId: B, name: 'B Co' });
  seed('pipeline', { id: 'pipe-a', workspaceId: A, name: 'Pipe A', isDefault: true });
  seed('pipeline', { id: 'pipe-b', workspaceId: B, name: 'Pipe B', isDefault: true });
  seed('pipelineStage', { id: 'stage-a', pipelineId: 'pipe-a', name: 'Lead A', order: 0 });
  seed('pipelineStage', { id: 'stage-b', pipelineId: 'pipe-b', name: 'Lead B', order: 7 });
  seed('deal', { id: 'deal-a', workspaceId: A, title: 'Deal A', amount: 100, pipelineStageId: 'stage-a', contactId: 'ct-a', tagsJson: '[]' });
  seed('deal', { id: 'deal-b', workspaceId: B, title: 'Deal B', amount: 999, pipelineStageId: 'stage-b', contactId: 'ct-b', tagsJson: '[]' });
  seed('task', { id: 'task-a', workspaceId: A, title: 'Task A' });
  seed('appointment', { id: 'appt-b', workspaceId: B, title: 'B meeting', contactId: 'ct-b', status: 'scheduled', startTime: new Date(), endTime: new Date() });
  seed('conversation', { id: 'conv-a', workspaceId: A, contactId: 'ct-a', channel: 'email', status: 'open', unreadCount: 0 });
  seed('conversation', { id: 'conv-b', workspaceId: B, contactId: 'ct-b', channel: 'email', status: 'open', unreadCount: 3 });
  seed('conversationMessage', { id: 'msg-b', conversationId: 'conv-b', sender: 'bob', direction: 'inbound', body: 'B secret' });
  seed('automationTable', { id: 'tbl-a', workspaceId: A, name: 'Table A' });
  seed('automationTable', { id: 'tbl-b', workspaceId: B, name: 'Table B' });
  seed('automationTableField', { id: 'fld-b', tableId: 'tbl-b', name: 'SecretField', type: 'TEXT', order: 0, options: '[]' });
  seed('automationTableRecord', { id: 'rec-b', tableId: 'tbl-b', cells: JSON.stringify({ fld: 'B secret cell' }) });
  seed('notification', { id: 'ntf-b', workspaceId: B, title: 'B notice', read: false });
  seed('opportunityLineItem', { id: 'li-b', dealId: 'deal-b', name: 'B item', quantity: 1, unitPrice: 999, subtotal: 999 });
  seed('opportunityActivityLog', { id: 'log-b', workspaceId: B, dealId: 'deal-b', type: 'created', title: 'B log' });
  seed('inboxChannel', { id: 'chan-b', workspaceId: B, name: 'B channel' });
  seed('inboxChannelAgent', { id: 'agent-b', inboxChannelId: 'chan-b', userId: 'user-b' });
  seed('inboxTeam', { id: 'team-a', workspaceId: A, name: 'Team A' });
  seed('inboxTeam', { id: 'team-b', workspaceId: B, name: 'Team B' });
  seed('inboxTeamMember', { id: 'tm-b', teamId: 'team-b', userId: 'user-b' });
  seed('emailList', { id: 'list-a', workspaceId: A, name: 'List A', doubleOptIn: false });
  seed('emailList', { id: 'list-b', workspaceId: B, name: 'List B', doubleOptIn: false });
  seed('campaign', { id: 'camp-b', workspaceId: B, name: 'B campaign' });
  seed('channelConnection', { id: 'gmail-b', workspaceId: B, provider: 'gmail', isActive: true, email: 'b@gmail.example' });
});

describe('appointments (named finding)', () => {
  it('tenant A cannot update tenant B appointment, nor move it via workspaceId', async () => {
    const res = await asA(request(app).put('/api/business/appointments/appt-b'))
      .send({ title: 'Hijacked', workspaceId: A, contactId: 'ct-a' });
    expect(res.status).not.toBe(200);
    const appt = table('appointment').get('appt-b')!;
    expect(appt.title).toBe('B meeting');
    expect(appt.workspaceId).toBe(B);
  });

  it('tenant A cannot delete tenant B appointment', async () => {
    await asA(request(app).delete('/api/business/appointments/appt-b'));
    expect(table('appointment').has('appt-b')).toBe(true);
  });

  it('creating an appointment with a foreign contact is rejected', async () => {
    const res = await asA(request(app).post('/api/business/appointments'))
      .send({ title: 'X', contactId: 'ct-b', startTime: new Date().toISOString(), endTime: new Date().toISOString() });
    expect(res.status).not.toBe(200);
    expect([...table('appointment').values()].filter((a) => a.workspaceId === A)).toHaveLength(0);
  });
});

describe('automation tables child resources (named finding)', () => {
  it('foreign field patch/delete are blocked', async () => {
    const patch = await asA(request(app).patch('/api/tables/tbl-a/fields/fld-b')).send({ name: 'Hijacked' });
    expect(patch.status).not.toBe(200);
    expect(table('automationTableField').get('fld-b')!.name).toBe('SecretField');
    await asA(request(app).delete('/api/tables/tbl-a/fields/fld-b'));
    expect(table('automationTableField').has('fld-b')).toBe(true);
    // Even naming B's table directly fails: the parent is not A's.
    const direct = await asA(request(app).patch('/api/tables/tbl-b/fields/fld-b')).send({ name: 'Hijacked' });
    expect(direct.status).not.toBe(200);
    expect(table('automationTableField').get('fld-b')!.name).toBe('SecretField');
  });

  it('foreign record patch does not leak cells and does not mutate', async () => {
    const res = await asA(request(app).patch('/api/tables/tbl-a/records/rec-b')).send({ cells: { x: 1 } });
    expect(res.status).not.toBe(200);
    expect(JSON.stringify(res.body)).not.toContain('B secret cell');
    expect(table('automationTableRecord').get('rec-b')!.cells).toContain('B secret cell');
  });

  it('foreign record delete and bulk delete are blocked', async () => {
    await asA(request(app).delete('/api/tables/tbl-a/records/rec-b'));
    expect(table('automationTableRecord').has('rec-b')).toBe(true);
    const bulk = await asA(request(app).delete('/api/tables/tbl-a/records')).send({ recordIds: ['rec-b'] });
    expect(bulk.body.deleted).toBe(0);
    expect(table('automationTableRecord').has('rec-b')).toBe(true);
  });
});

describe('notifications (named finding)', () => {
  it('foreign notification cannot be marked read or deleted', async () => {
    await asA(request(app).post('/api/notifications/ntf-b/read'));
    expect(table('notification').get('ntf-b')!.read).toBe(false);
    await asA(request(app).delete('/api/notifications/ntf-b'));
    expect(table('notification').has('ntf-b')).toBe(true);
  });
});

describe('business conversations', () => {
  it('foreign conversation messages cannot be read', async () => {
    const res = await asA(request(app).get('/api/business/conversations/conv-b/messages'));
    expect(JSON.stringify(res.body)).not.toContain('B secret');
  });

  it('foreign conversation cannot be posted to', async () => {
    const res = await asA(request(app).post('/api/business/conversations/conv-b/messages'))
      .send({ body: 'injected', direction: 'inbound' });
    expect(res.status).not.toBe(200);
    expect([...table('conversationMessage').values()].filter((m) => m.body === 'injected')).toHaveLength(0);
  });

  it('dispatch refuses a foreign conversation', async () => {
    await expect(dispatchOutboundMessage({
      workspaceId: A, conversationId: 'conv-b', messageId: 'msg-b', channel: 'email', body: 'x',
    })).rejects.toThrow();
  });

  it('single and bulk delete do not delete foreign messages', async () => {
    await asA(request(app).delete('/api/business/conversations/conv-b'));
    expect(table('conversationMessage').has('msg-b')).toBe(true);
    expect(table('conversation').has('conv-b')).toBe(true);
    await asA(request(app).patch('/api/business/conversations/bulk'))
      .send({ conversationIds: ['conv-b'], action: 'delete' });
    expect(table('conversationMessage').has('msg-b')).toBe(true);
    expect(table('conversation').has('conv-b')).toBe(true);
  });

  it('merge with a foreign source or target moves nothing', async () => {
    const res = await asA(request(app).post('/api/business/conversations/conv-b/merge'))
      .send({ targetConversationId: 'conv-a' });
    expect(res.status).toBe(404);
    expect(table('conversationMessage').get('msg-b')!.conversationId).toBe('conv-b');
    const res2 = await asA(request(app).post('/api/business/conversations/conv-a/merge'))
      .send({ targetConversationId: 'conv-b' });
    expect(res2.status).toBe(404);
    expect(table('conversation').has('conv-a')).toBe(true);
  });
});

describe('AI executor', () => {
  it('send_email never falls back to another workspace Gmail', async () => {
    const out = await executeTool(A, 'send_email', { contactId: 'ct-a', subject: 'Hi', body: 'Hello' });
    expect(out.error).toContain('No active Gmail connection');
  });
});

describe('CRM mass assignment + foreign FKs', () => {
  it('deal update cannot move workspace or attach foreign contact/company/stage', async () => {
    const moved = await crm.updateDeal('deal-a', A, { workspaceId: B, title: 'Renamed' });
    expect(moved.workspaceId).toBe(A);
    expect(table('deal').get('deal-a')!.workspaceId).toBe(A);
    await expect(crm.updateDeal('deal-a', A, { contactId: 'ct-b' })).rejects.toThrow();
    await expect(crm.updateDeal('deal-a', A, { companyId: 'co-b' })).rejects.toThrow();
    await expect(crm.updateDeal('deal-a', A, { pipelineStageId: 'stage-b' })).rejects.toThrow();
    expect(table('deal').get('deal-a')!.contactId).toBe('ct-a');
  });

  it('deal/task creation rejects foreign FKs', async () => {
    await expect(crm.createDeal(A, 'user-a', { title: 'X', contactId: 'ct-b', pipelineStageId: 'stage-a' } as any)).rejects.toThrow();
    await expect(crm.createDeal(A, 'user-a', { title: 'X', pipelineStageId: 'stage-b' } as any)).rejects.toThrow();
    await expect(crm.createTask(A, { title: 'X', contactId: 'ct-b' } as any)).rejects.toThrow();
    await expect(crm.createTask(A, { title: 'X', dealId: 'deal-b' } as any)).rejects.toThrow();
  });

  it('task update cannot move workspace or attach foreign contact', async () => {
    await crm.updateTask('task-a', A, { workspaceId: B, title: 'Renamed' });
    expect(table('task').get('task-a')!.workspaceId).toBe(A);
    await expect(crm.updateTask('task-a', A, { contactId: 'ct-b' })).rejects.toThrow();
  });

  it('contact create/update rejects foreign company; import drops it', async () => {
    await expect(crm.createContact(A, { firstName: 'X', companyId: 'co-b' })).rejects.toThrow();
    await expect(crm.updateContact('ct-a', A, { companyId: 'co-b' })).rejects.toThrow();
    await crm.importContacts(A, [{ firstName: 'Imp', email: 'imp@a.example', companyId: 'co-b' }]);
    const imported = [...table('contact').values()].find((c) => c.email === 'imp@a.example')!;
    expect(imported.companyId ?? null).toBeNull();
  });
});

describe('opportunities line items + child deletes', () => {
  it('foreign deal line items cannot be listed/created/updated/deleted; amount untouched', async () => {
    await expect(opp.listLineItems('deal-b', A)).rejects.toThrow();
    await expect(opp.createLineItem('deal-b', A, 'user-a', { name: 'X', quantity: 1, unitPrice: 1 })).rejects.toThrow();
    await expect(opp.updateLineItem('li-b', 'deal-b', A, 'user-a', { unitPrice: 1 })).rejects.toThrow();
    await expect(opp.deleteLineItem('li-b', 'deal-b', A, 'user-a')).rejects.toThrow();
    expect(table('opportunityLineItem').has('li-b')).toBe(true);
    expect(table('deal').get('deal-b')!.amount).toBe(999);
  });

  it('opportunity delete/bulk delete do not remove foreign children', async () => {
    await expect(opp.deleteOpportunity('deal-b', A)).rejects.toThrow();
    expect(table('opportunityLineItem').has('li-b')).toBe(true);
    expect(table('opportunityActivityLog').has('log-b')).toBe(true);
    await opp.bulkOpportunities(A, 'user-a', 'delete', ['deal-b']);
    expect(table('opportunityLineItem').has('li-b')).toBe(true);
    expect(table('opportunityActivityLog').has('log-b')).toBe(true);
    expect(table('deal').has('deal-b')).toBe(true);
  });

  it('stage reorder cannot reorder foreign stages; reassignment to foreign stage blocked', async () => {
    await opp.reorderStages('pipe-a', ['stage-b', 'stage-a']);
    expect(table('pipelineStage').get('stage-b')!.order).toBe(7);
    seed('pipeline', { id: 'pipe-a2', workspaceId: A, name: 'Pipe A2' });
    seed('pipelineStage', { id: 'stage-a2', pipelineId: 'pipe-a2', name: 'Lead A2', order: 0 });
    await expect(opp.deletePipeline('pipe-a2', A, 'stage-b')).rejects.toThrow();
    expect(table('pipeline').has('pipe-a2')).toBe(true);
  });

  it('opportunity create/update rejects foreign contact/company', async () => {
    await expect(opp.createOpportunity(A, 'user-a', {
      title: 'X', pipelineStageId: 'stage-a', contactId: 'ct-b',
    })).rejects.toThrow();
    await expect(opp.updateOpportunity('deal-a', A, 'user-a', { companyId: 'co-b' })).rejects.toThrow();
  });
});

describe('inbox agents/members + mass assignment', () => {
  it('foreign channel agents and team members are unreachable', async () => {
    const list = await asA(request(app).get('/api/inbox/channels/chan-b/agents'));
    expect(JSON.stringify(list.body)).not.toContain('user-b');
    await asA(request(app).post('/api/inbox/channels/chan-b/agents')).send({ userId: 'user-a' });
    expect([...table('inboxChannelAgent').values()].filter((a) => a.userId === 'user-a')).toHaveLength(0);
    await asA(request(app).delete('/api/inbox/channels/chan-b/agents/user-b'));
    expect(table('inboxChannelAgent').has('agent-b')).toBe(true);

    const members = await asA(request(app).get('/api/inbox/teams/team-b/members'));
    expect(JSON.stringify(members.body)).not.toContain('user-b');
    await asA(request(app).post('/api/inbox/teams/team-b/members')).send({ userId: 'user-a' });
    expect([...table('inboxTeamMember').values()].filter((m) => m.userId === 'user-a')).toHaveLength(0);
    await asA(request(app).delete('/api/inbox/teams/team-b/members/user-b'));
    expect(table('inboxTeamMember').has('tm-b')).toBe(true);
  });

  it('team create/update cannot override or move workspace', async () => {
    const { createTeam, updateTeam } = await import('../services/inbox/inbox-team.service.js');
    const created = await createTeam(A, { name: 'Sneaky', workspaceId: B });
    expect(created.workspaceId).toBe(A);
    await updateTeam(A, 'team-a', { workspaceId: B, name: 'Renamed' });
    expect(table('inboxTeam').get('team-a')!.workspaceId).toBe(A);
  });
});

describe('email marketing', () => {
  it('foreign contact cannot be added to a list', async () => {
    await expect(addContactToList(A, 'ct-b', 'list-a', 'manual' as any)).rejects.toThrow();
    expect([...table('contactListMembership').values()]).toHaveLength(0);
  });

  it('campaign cannot reference a foreign audience', async () => {
    await expect(createCampaign(A, { name: 'X', subject: 'S', blockJson: {}, listId: 'list-b' })).rejects.toThrow();
  });

  it('tracking with mismatched workspace/contact/campaign records nothing', async () => {
    const mkRes = () => {
      const res: any = { statusCode: 0, headers: {}, body: null };
      res.writeHead = (code: number, headers: any) => { res.statusCode = code; res.headers = headers; };
      res.status = (code: number) => { res.statusCode = code; return res; };
      res.json = (b: any) => { res.body = b; return res; };
      res.end = (b?: any) => { res.body = b; };
      return res;
    };
    // Claimed workspace A, but contact + campaign belong to B.
    const clickRes = mkRes();
    await handleTrackClick(
      { query: { url: '/landing', w: A, c: 'ct-b', cmp: 'camp-b' }, headers: {} } as any,
      clickRes,
    );
    expect(clickRes.statusCode).toBe(302); // recipient still redirected
    expect([...table('emailEvent').values()]).toHaveLength(0);
    expect([...table('contactEvent').values()]).toHaveLength(0);

    const openRes = mkRes();
    await handleTrackOpen({ query: { w: A, c: 'ct-b', cmp: 'camp-b' }, headers: {} } as any, openRes);
    expect(openRes.statusCode).toBe(200); // pixel still served
    expect([...table('emailEvent').values()]).toHaveLength(0);
  });
});

describe('workflow nodes + assistant tools', () => {
  it('create-deal node config cannot override the executing workspace', async () => {
    const out = await crmCreateDeal.execute(
      { contactId: 'ct-a', title: 'Node deal', stageId: 'stage-a', workspaceId: B },
      [],
      { workspaceId: A, workflowId: 'wf-a', runId: 'run-1', userId: 'user-a' } as any,
    );
    const deal = [...table('deal').values()].find((d) => d.title === 'Node deal')!;
    expect(deal.workspaceId).toBe(A);
    expect(out.output[0].json.dealId).toBe(deal.id);
  });

  it('create-note node cannot write on a foreign contact', async () => {
    await expect(crmCreateNote.execute(
      { contactId: 'ct-b', content: 'injected note' },
      [],
      { workspaceId: A, workflowId: 'wf-a', runId: 'run-1' } as any,
    )).rejects.toThrow();
    expect([...table('contactEvent').values()]).toHaveLength(0);
  });

  it('book_appointment tool rejects a foreign contact', async () => {
    const tool = (calendarTools as any[]).find((t) => t.name === 'book_appointment');
    await expect(tool.execute(
      { title: 'X', startTime: new Date().toISOString(), endTime: new Date().toISOString(), contactId: 'ct-b' },
      { workspaceId: A, userId: 'user-a' },
    )).rejects.toThrow();
    expect([...table('appointment').values()].filter((a) => a.workspaceId === A)).toHaveLength(0);
  });
});
