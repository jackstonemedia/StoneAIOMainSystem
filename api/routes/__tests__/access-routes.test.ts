// Phase 3 Slice 2 — access routes: public preview, redeem, admin gate.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';

const state = vi.hoisted(() => ({
  tables: {} as Record<string, any[]>,
  seq: 0,
}));

function matchWhere(row: any, where: any): boolean {
  if (!where) return true;
  for (const [k, v] of Object.entries<any>(where)) {
    if (v && typeof v === 'object' && !(v instanceof Date)) {
      if ('lt' in v && !(row[k] < v.lt)) return false;
      if ('lte' in v && !(row[k] <= v.lte)) return false;
      if ('gt' in v && !(row[k] > v.gt)) return false;
      if ('gte' in v && !(row[k] >= v.gte)) return false;
      if ('in' in v && !v.in.includes(row[k])) return false;
    } else if (row[k] !== v) return false;
  }
  return true;
}

function makeDelegate(table: string) {
  const rows = () => (state.tables[table] ??= []);
  const sortRows = (list: any[], orderBy: any) => {
    if (!orderBy) return list;
    const [field, dir] = Object.entries(orderBy)[0] as [string, string];
    return [...list].sort((a, b) => (dir === 'desc' ? b[field] - a[field] : a[field] - b[field]));
  };
  return {
    findUnique: vi.fn(async ({ where }: any) => rows().find((r) => matchWhere(r, where)) ?? null),
    findFirst: vi.fn(async ({ where, orderBy }: any = {}) =>
      sortRows(rows().filter((r) => matchWhere(r, where)), orderBy)[0] ?? null),
    findMany: vi.fn(async ({ where, orderBy, take }: any = {}) => {
      const list = sortRows(rows().filter((r) => matchWhere(r, where)), orderBy);
      return take ? list.slice(0, take) : list;
    }),
    create: vi.fn(async ({ data }: any) => {
      const row = {
        id: `${table}_${++state.seq}`,
        createdAt: new Date(Date.now() + state.seq),
        updatedAt: new Date(Date.now() + state.seq),
        redemptionCount: 0, extendedDays: 0,
        ...data,
      };
      rows().push(row);
      return row;
    }),
    update: vi.fn(async ({ where, data }: any) => {
      const row = rows().find((r) => matchWhere(r, where));
      if (!row) throw new Error('Record not found');
      Object.assign(row, data);
      return row;
    }),
    updateMany: vi.fn(async ({ where, data }: any) => {
      const matched = rows().filter((r) => matchWhere(r, where));
      for (const row of matched) {
        for (const [k, v] of Object.entries<any>(data)) {
          row[k] = v && typeof v === 'object' && 'increment' in v ? row[k] + v.increment : v;
        }
      }
      return { count: matched.length };
    }),
    count: vi.fn(async ({ where }: any = {}) => rows().filter((r) => matchWhere(r, where)).length),
    groupBy: vi.fn(async ({ where, _count, _max, _sum }: any = {}) => {
      const groups = new Map<string, any[]>();
      for (const r of rows().filter((x) => matchWhere(x, where))) {
        const k = r.workspaceId; groups.set(k, [...(groups.get(k) ?? []), r]);
      }
      return [...groups.entries()].map(([workspaceId, list]) => ({
        workspaceId,
        ...(_count ? { _count: { _all: list.length } } : {}),
        ...(_max ? { _max: Object.fromEntries(Object.keys(_max).map((f) => [f, list.reduce((m: any, r: any) => (r[f] && (!m || r[f] > m) ? r[f] : m), null)])) } : {}),
        ...(_sum ? { _sum: Object.fromEntries(Object.keys(_sum).map((f) => [f, list.reduce((s2: number, r: any) => s2 + (r[f] ?? 0), 0)])) } : {}),
      }));
    }),
    upsert: vi.fn(async ({ where, create }: any) => {
      const existing = rows().find((r) => matchWhere(r, where));
      if (existing) return existing;
      const row = { id: `${table}_${++state.seq}`, ...create };
      rows().push(row);
      return row;
    }),
  };
}

vi.mock('../../../infrastructure/database/client.js', () => {
  const db: any = new Proxy({}, {
    get: (_t: any, prop: string) => {
      if (prop === 'then') return undefined;
      if (prop === '$transaction') return async (fn: any) => fn(db);
      return makeDelegate(prop);
    },
  });
  return { db };
});

import { accessRouter, publicAccessRouter } from '../access.routes.js';

function app(userId = 'user_1', workspaceId = 'ws_1') {
  const a = express();
  a.use(express.json());
  a.use('/api/access', publicAccessRouter);
  a.use((req: any, _res: any, next: any) => {
    req.userId = userId;
    req.workspaceId = workspaceId;
    next();
  });
  a.use('/api/access', accessRouter);
  return a;
}

const savedEnv = { ...process.env };

beforeEach(() => {
  state.tables = {
    workspace: [{ id: 'ws_1', name: 'Test Co', ownerId: 'user_1', plan: 'free', subscriptionStatus: 'inactive' }],
    workspaceMember: [{ workspaceId: 'ws_1', userId: 'user_1', role: 'admin' }],
    accessLink: [], workspaceAccessGrant: [], accessAuditEvent: [], user: [],
  };
  state.seq = 0;
  process.env.NODE_ENV = 'test';
  process.env.PLATFORM_ADMIN_USER_IDS = 'admin_1';
  delete process.env.CLERK_SECRET_KEY;
});

afterEach(() => {
  process.env = { ...savedEnv };
});

describe('access routes', () => {
  it('admin creates a link (token once), public preview + redeem + status flow', async () => {
    const created = await request(app('admin_1'))
      .post('/api/access/admin/links')
      .send({ label: 'Wave 1' });
    expect(created.status).toBe(201);
    expect(created.body.token).toMatch(/^sa_/);
    expect(created.body.link).not.toHaveProperty('tokenHash');

    const preview = await request(app()).get(`/api/access/${created.body.token}/preview`);
    expect(preview.status).toBe(200);
    expect(preview.body).toMatchObject({ valid: true, durationDays: 30, featurePlan: 'complete' });
    expect(JSON.stringify(preview.body)).not.toContain(created.body.token);

    const redeemed = await request(app('user_1'))
      .post('/api/access/redeem')
      .send({ token: created.body.token });
    expect(redeemed.status).toBe(201);
    expect(redeemed.body.grant.status).toBe('active');
    expect(redeemed.body.workspaceId).toBe('ws_1');

    const status = await request(app('user_1')).get('/api/access/status');
    expect(status.status).toBe(200);
    expect(status.body).toMatchObject({
      source: 'grant', effectivePlan: 'complete', paidPlan: 'free',
      reminder: { state: 'active' },
    });
    expect(status.body.grant.aiTokenCap).toBe(2_500_000);
  });

  it('non-admin gets honest 403 on every admin route', async () => {
    for (const [method, path] of [
      ['post', '/api/access/admin/links'],
      ['get', '/api/access/admin/links'],
      ['get', '/api/access/admin/grants'],
      ['get', '/api/access/admin/audit'],
      ['get', '/api/access/admin/monitor'],
      ['get', '/api/access/admin/activation'],
      ['post', '/api/access/admin/links/x/revoke'],
      ['post', '/api/access/admin/grants/x/extend'],
      ['post', '/api/access/admin/grants/x/revoke'],
    ] as const) {
      const res = await (request(app('user_1')) as any)[method](path).send({});
      expect(res.status, `${method} ${path}`).toBe(403);
      expect(res.body.code).toBe('PLATFORM_ADMIN_REQUIRED');
    }
  });

  it('dev-bypass user is admin outside production, never in production', async () => {
    const dev = await request(app('test_user_new')).post('/api/access/admin/links').send({});
    expect(dev.status).toBe(201);
    process.env.NODE_ENV = 'production';
    const prod = await request(app('test_user_new')).post('/api/access/admin/links').send({});
    expect(prod.status).toBe(403);
    const prodAdmin = await request(app('admin_1')).post('/api/access/admin/links').send({});
    expect(prodAdmin.status).toBe(201);
  });

  it('admin extend/revoke/audit round-trip; token absent from list + audit', async () => {
    const created = await request(app('admin_1')).post('/api/access/admin/links').send({});
    const token = created.body.token;
    const redeemed = await request(app('user_1')).post('/api/access/redeem').send({ token });
    const grantId = redeemed.body.grant.id;

    const extended = await request(app('admin_1'))
      .post(`/api/access/admin/grants/${grantId}/extend`)
      .send({ days: 14, reason: 'active tester' });
    expect(extended.status).toBe(200);
    expect(extended.body.grant.extendedDays).toBe(14);

    const badExtend = await request(app('admin_1'))
      .post(`/api/access/admin/grants/${grantId}/extend`)
      .send({ days: 3, reason: 'x' });
    expect(badExtend.status).toBe(400);
    expect(badExtend.body.code).toBe('INVALID_EXTENSION');

    const links = await request(app('admin_1')).get('/api/access/admin/links');
    expect(JSON.stringify(links.body)).not.toContain(token);
    expect(JSON.stringify(links.body)).not.toContain('tokenHash');

    const audit = await request(app('admin_1')).get('/api/access/admin/audit');
    expect(audit.body.events.map((e: any) => e.eventType)).toEqual(
      expect.arrayContaining(['link_created', 'grant_redeemed', 'grant_extended']),
    );
    expect(JSON.stringify(audit.body)).not.toContain(token);

    const revoked = await request(app('admin_1'))
      .post(`/api/access/admin/grants/${grantId}/revoke`)
      .send({ reason: 'done testing' });
    expect(revoked.body.grant.status).toBe('revoked');

    const status = await request(app('user_1')).get('/api/access/status');
    expect(status.body).toMatchObject({ source: 'free', effectivePlan: 'free', grant: null });
  });

  it('preview of unknown token is 404; exhausted link redeem is 409', async () => {
    const missing = await request(app()).get('/api/access/sa_nope_nope_nope_nope/preview');
    expect(missing.status).toBe(404);
    expect(missing.body.code).toBe('LINK_NOT_FOUND');

    const created = await request(app('admin_1')).post('/api/access/admin/links').send({});
    await request(app('user_1')).post('/api/access/redeem').send({ token: created.body.token });
    const again = await request(app('user_1')).post('/api/access/redeem').send({ token: created.body.token });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('LINK_EXHAUSTED');
  });
});

describe('platform monitor', () => {
  it('admin sees aggregates only; no private content fields', async () => {
    state.tables.workspace.push({ id: 'ws_2', name: 'Beta Plumbing', ownerId: 'user_2', plan: 'free', subscriptionStatus: 'inactive', createdAt: new Date(Date.now() - 10 * 86400_000), onboardingCompletedAt: null });
    state.tables.contact = [{ id: 'c1', workspaceId: 'ws_2', firstName: 'Secret', email: 'secret@example.com', createdAt: new Date() }];
    state.tables.feedbackItem = [{ id: 'f1', workspaceId: 'ws_2', status: 'open', body: 'private bug body', createdAt: new Date() }];
    state.tables.channelConnection = [{ id: 'ch1', workspaceId: 'ws_2', provider: 'gmail', isActive: true, credentialsJson: 'SECRET', email: 'owner@example.com' }];
    const res = await request(app('admin_1')).get('/api/access/admin/monitor');
    expect(res.status).toBe(200);
    expect(res.body.summary.workspaces).toBe(2);
    const beta = res.body.workspaces.find((w: any) => w.id === 'ws_2');
    expect(beta.counts.contacts).toBe(1);
    expect(beta.counts.feedbackOpen).toBe(1);
    expect(beta.gmailConnected).toBe(true);
    expect(beta.flags).toContain('never_activated');
    const raw = JSON.stringify(res.body);
    for (const leak of ['Secret', 'secret@example.com', 'private bug body', 'credentialsJson', 'owner@example.com']) {
      expect(raw).not.toContain(leak);
    }
  });
  it('non-admin and prod dev-bypass cannot read monitor (attack)', async () => {
    expect((await request(app('user_1')).get('/api/access/admin/monitor')).status).toBe(403);
    process.env.NODE_ENV = 'production';
    expect((await request(app('test_user_new')).get('/api/access/admin/monitor')).status).toBe(403);
    expect((await request(app('admin_1')).get('/api/access/admin/monitor')).status).toBe(200);
  });
});
