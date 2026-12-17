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
