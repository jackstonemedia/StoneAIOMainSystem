// Phase 3 Slice 2 — access link service outcomes (fake db, no sends/charges).
import { describe, it, expect, beforeEach } from 'vitest';
import {
  AccessError,
  createAccessLink,
  extendGrant,
  getGrantReminderState,
  hashAccessToken,
  isPlatformAdmin,
  listAccessLinks,
  markGrantConverted,
  previewAccessLink,
  redeemAccessLink,
  revokeAccessLink,
  revokeGrant,
  sweepExpiredGrants,
} from '../access.js';

const NOW = new Date('2026-12-17T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

// ── Minimal in-memory Prisma stand-in ────────────────────────────────────────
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

function makeDb() {
  const tables: Record<string, any[]> = {
    accessLink: [], workspaceAccessGrant: [], accessAuditEvent: [],
    workspace: [], workspaceMember: [], user: [],
  };
  let seq = 0;
  const delegate = (table: string) => ({
    findUnique: async ({ where }: any) => tables[table].find((r) => matchWhere(r, where)) ?? null,
    findFirst: async ({ where, orderBy }: any = {}) => {
      let rows = tables[table].filter((r) => matchWhere(r, where));
      if (orderBy) {
        const [field, dir] = Object.entries(orderBy)[0] as [string, string];
        rows = [...rows].sort((a, b) => (dir === 'desc' ? b[field] - a[field] : a[field] - b[field]));
      }
      return rows[0] ?? null;
    },
    findMany: async ({ where, orderBy, take }: any = {}) => {
      let rows = tables[table].filter((r) => matchWhere(r, where));
      if (orderBy) {
        const [field, dir] = Object.entries(orderBy)[0] as [string, string];
        rows = [...rows].sort((a, b) => (dir === 'desc' ? b[field] - a[field] : a[field] - b[field]));
      }
      return take ? rows.slice(0, take) : rows;
    },
    create: async ({ data }: any) => {
      const row = {
        id: `${table}_${++seq}`,
        createdAt: new Date(NOW.getTime() + seq),
        updatedAt: new Date(NOW.getTime() + seq),
        redemptionCount: 0, extendedDays: 0,
        ...data,
      };
      tables[table].push(row);
      return row;
    },
    update: async ({ where, data }: any) => {
      const row = tables[table].find((r) => matchWhere(r, where));
      if (!row) throw new Error('Record not found');
      Object.assign(row, data);
      return row;
    },
    updateMany: async ({ where, data }: any) => {
      const rows = tables[table].filter((r) => matchWhere(r, where));
      for (const row of rows) {
        for (const [k, v] of Object.entries<any>(data)) {
          row[k] = v && typeof v === 'object' && 'increment' in v ? row[k] + v.increment : v;
        }
      }
      return { count: rows.length };
    },
    upsert: async ({ where, create }: any) => {
      const existing = tables[table].find((r) => matchWhere(r, where));
      if (existing) return existing;
      const row = { id: `${table}_${++seq}`, ...create };
      tables[table].push(row);
      return row;
    },
  });
  const db: any = { tables };
  for (const t of Object.keys(tables)) db[t] = delegate(t);
  db.$transaction = async (fn: any) => fn(db);
  return db;
}

function seedWorkspace(db: any, wsId = 'ws_1', userId = 'user_1') {
  db.tables.workspace.push({ id: wsId, name: 'Test Co', ownerId: userId, plan: 'free' });
  db.tables.workspaceMember.push({ workspaceId: wsId, userId, role: 'admin' });
}

async function expectAccessError(promise: Promise<any>, status: number, code: string) {
  await expect(promise).rejects.toMatchObject({ status, code });
  await expect(promise).rejects.toBeInstanceOf(AccessError);
}

describe('isPlatformAdmin', () => {
  it('allowlist of Clerk ids; dev bypass only outside production', () => {
    const prod = { NODE_ENV: 'production', PLATFORM_ADMIN_USER_IDS: 'user_a, user_b' } as any;
    expect(isPlatformAdmin('user_a', prod)).toBe(true);
    expect(isPlatformAdmin('user_b', prod)).toBe(true);
    expect(isPlatformAdmin('user_c', prod)).toBe(false);
    expect(isPlatformAdmin('test_user_new', prod)).toBe(false);
    expect(isPlatformAdmin('test_user_new', { NODE_ENV: 'development' } as any)).toBe(true);
    expect(isPlatformAdmin(null, prod)).toBe(false);
    expect(isPlatformAdmin('user_a', { NODE_ENV: 'production' } as any)).toBe(false);
  });
});

describe('createAccessLink', () => {
  let db: any;
  beforeEach(() => { db = makeDb(); });

  it('defaults: 30 days Complete, 2.5M cap, 1 redemption; raw token shown once, hash stored', async () => {
    const created = await createAccessLink(db, 'admin_1', { label: 'Beta wave 1' }, NOW);
    expect(created.token).toMatch(/^sa_/);
    expect(created.accessPath).toBe(`/access/${created.token}`);
    expect(created.link).toMatchObject({
      label: 'Beta wave 1', featurePlan: 'complete', durationDays: 30,
      aiTokenCap: 2_500_000, maxRedemptions: 1, status: 'active', createdBy: 'admin_1',
    });
    expect(created.link).not.toHaveProperty('tokenHash');
    const stored = db.tables.accessLink[0];
    expect(stored.tokenHash).toBe(hashAccessToken(created.token));
    expect(JSON.stringify(stored)).not.toContain(created.token);
    expect(db.tables.accessAuditEvent.map((e: any) => e.eventType)).toEqual(['link_created']);
    expect(JSON.stringify(db.tables.accessAuditEvent)).not.toContain(created.token);
  });

  it('rejects out-of-bounds input honestly', async () => {
    await expectAccessError(createAccessLink(db, 'a', { durationDays: 0 }, NOW), 400, 'INVALID_DURATION');
    await expectAccessError(createAccessLink(db, 'a', { durationDays: 91 }, NOW), 400, 'INVALID_DURATION');
    await expectAccessError(createAccessLink(db, 'a', { aiTokenCap: 10_000_000 }, NOW), 400, 'INVALID_AI_CAP');
    await expectAccessError(createAccessLink(db, 'a', { maxRedemptions: 0 }, NOW), 400, 'INVALID_MAX_REDEMPTIONS');
    await expectAccessError(createAccessLink(db, 'a', { featurePlan: 'free' }, NOW), 400, 'INVALID_FEATURE_PLAN');
    await expectAccessError(createAccessLink(db, 'a', { expiresAt: new Date(NOW.getTime() - DAY) }, NOW), 400, 'INVALID_LINK_EXPIRY');
    await expectAccessError(createAccessLink(db, 'a', { allowedEmail: 'nope' }, NOW), 400, 'INVALID_ALLOWED_EMAIL');
    await expectAccessError(createAccessLink(db, 'a', { allowedDomain: 'nope' }, NOW), 400, 'INVALID_ALLOWED_DOMAIN');
    expect(db.tables.accessLink).toHaveLength(0);
  });

  it('list never exposes tokenHash', async () => {
    await createAccessLink(db, 'admin_1', {}, NOW);
    const links = await listAccessLinks(db);
    expect(links).toHaveLength(1);
    expect(JSON.stringify(links)).not.toContain('tokenHash');
  });
});

describe('preview + redeem outcomes', () => {
  let db: any;
  beforeEach(() => { db = makeDb(); seedWorkspace(db); });

  it('valid link previews without leaking token/hash/restricted email', async () => {
    const { token } = await createAccessLink(db, 'admin_1', { allowedEmail: 'owner@biz.com' }, NOW);
    const preview = await previewAccessLink(db, token, NOW);
    expect(preview).toMatchObject({ valid: true, featurePlan: 'complete', durationDays: 30, aiTokenCap: 2_500_000, restricted: true });
    const json = JSON.stringify(preview);
    expect(json).not.toContain(token);
    expect(json).not.toContain('tokenHash');
    expect(json).not.toContain('owner@biz.com');
  });

  it('unknown / malformed token → 404 LINK_NOT_FOUND', async () => {
    await expectAccessError(previewAccessLink(db, 'sa_doesnotexistdoesnotexist', NOW), 404, 'LINK_NOT_FOUND');
    await expectAccessError(previewAccessLink(db, 'x', NOW), 404, 'LINK_NOT_FOUND');
  });

  it('redeem grants 30 days, counts the redemption, audits', async () => {
    const { token } = await createAccessLink(db, 'admin_1', {}, NOW);
    const result = await redeemAccessLink(db, { rawToken: token, userId: 'user_1', workspaceId: 'ws_1' }, NOW);
    expect(result.workspaceId).toBe('ws_1');
    expect(result.grant).toMatchObject({ status: 'active', featurePlan: 'complete', aiTokenCap: 2_500_000, ownerId: 'user_1' });
    expect(new Date(result.grant.endsAt).getTime() - NOW.getTime()).toBe(30 * DAY);
    expect(db.tables.accessLink[0].redemptionCount).toBe(1);
    expect(db.tables.accessAuditEvent.map((e: any) => e.eventType)).toEqual(['link_created', 'grant_redeemed']);
  });

  it('max redemptions: second redeem of a single-use link is exhausted', async () => {
    const { token } = await createAccessLink(db, 'admin_1', {}, NOW);
    await redeemAccessLink(db, { rawToken: token, userId: 'user_1', workspaceId: 'ws_1' }, NOW);
    seedWorkspace(db, 'ws_2', 'user_2');
    await expectAccessError(
      redeemAccessLink(db, { rawToken: token, userId: 'user_2', workspaceId: 'ws_2' }, NOW),
      409, 'LINK_EXHAUSTED',
    );
    await expectAccessError(previewAccessLink(db, token, NOW), 409, 'LINK_EXHAUSTED');
  });

  it('revoked and expired links refuse preview and redeem', async () => {
    const a = await createAccessLink(db, 'admin_1', {}, NOW);
    await revokeAccessLink(db, 'admin_1', a.link.id, 'sent to wrong person');
    await expectAccessError(previewAccessLink(db, a.token, NOW), 410, 'LINK_REVOKED');
    await expectAccessError(
      redeemAccessLink(db, { rawToken: a.token, userId: 'user_1', workspaceId: 'ws_1' }, NOW),
      410, 'LINK_REVOKED',
    );
    await expectAccessError(revokeAccessLink(db, 'admin_1', a.link.id), 409, 'LINK_ALREADY_REVOKED');

    const b = await createAccessLink(db, 'admin_1', { expiresAt: new Date(NOW.getTime() + DAY) }, NOW);
    const later = new Date(NOW.getTime() + 2 * DAY);
    await expectAccessError(previewAccessLink(db, b.token, later), 410, 'LINK_EXPIRED');
  });

  it('one active grant per workspace; one per owner unless link allows multiple', async () => {
    const a = await createAccessLink(db, 'admin_1', { maxRedemptions: 5 }, NOW);
    await redeemAccessLink(db, { rawToken: a.token, userId: 'user_1', workspaceId: 'ws_1' }, NOW);
    // Same workspace again (different member) → workspace already granted.
    db.tables.workspaceMember.push({ workspaceId: 'ws_1', userId: 'user_2', role: 'member' });
    await expectAccessError(
      redeemAccessLink(db, { rawToken: a.token, userId: 'user_2', workspaceId: 'ws_1' }, NOW),
      409, 'WORKSPACE_ALREADY_GRANTED',
    );
    // Same owner, second workspace → owner already granted.
    seedWorkspace(db, 'ws_2', 'user_1');
    await expectAccessError(
      redeemAccessLink(db, { rawToken: a.token, userId: 'user_1', workspaceId: 'ws_2' }, NOW),
      409, 'OWNER_ALREADY_GRANTED',
    );
    // A link with allowOwnerMultiple permits the second workspace.
    const b = await createAccessLink(db, 'admin_1', { allowOwnerMultiple: true }, NOW);
    const ok = await redeemAccessLink(db, { rawToken: b.token, userId: 'user_1', workspaceId: 'ws_2' }, NOW);
    expect(ok.grant.workspaceId).toBe('ws_2');
  });

  it('redeem can create a fresh workspace; non-member target is refused', async () => {
    const { token } = await createAccessLink(db, 'admin_1', { maxRedemptions: 2 }, NOW);
    const created = await redeemAccessLink(
      db, { rawToken: token, userId: 'user_new', createWorkspace: true, workspaceName: 'New Biz' }, NOW,
    );
    expect(created.createdWorkspace).toBe(true);
    expect(db.tables.workspace.find((w: any) => w.id === created.workspaceId)?.name).toBe('New Biz');
    expect(db.tables.workspaceMember.some((m: any) => m.workspaceId === created.workspaceId && m.role === 'admin')).toBe(true);

    await expectAccessError(
      redeemAccessLink(db, { rawToken: token, userId: 'user_stranger', workspaceId: 'ws_1' }, NOW),
      403, 'NOT_A_MEMBER',
    );
  });

  it('email/domain restrictions enforced; unverifiable email is an honest 422', async () => {
    const a = await createAccessLink(db, 'admin_1', { allowedEmail: 'Owner@Biz.com' }, NOW);
    await expectAccessError(
      redeemAccessLink(db, { rawToken: a.token, userId: 'user_1', workspaceId: 'ws_1', ownerEmail: null }, NOW),
      422, 'EMAIL_VERIFICATION_UNAVAILABLE',
    );
    await expectAccessError(
      redeemAccessLink(db, { rawToken: a.token, userId: 'user_1', workspaceId: 'ws_1', ownerEmail: 'other@biz.com' }, NOW),
      403, 'EMAIL_NOT_ALLOWED',
    );
    const ok = await redeemAccessLink(
      db, { rawToken: a.token, userId: 'user_1', workspaceId: 'ws_1', ownerEmail: 'owner@biz.com' }, NOW,
    );
    expect(ok.grant.status).toBe('active');

    seedWorkspace(db, 'ws_2', 'user_2');
    const b = await createAccessLink(db, 'admin_1', { allowedDomain: '@biz.com' }, NOW);
    await expectAccessError(
      redeemAccessLink(db, { rawToken: b.token, userId: 'user_2', workspaceId: 'ws_2', ownerEmail: 'x@evilbiz.com' }, NOW),
      403, 'DOMAIN_NOT_ALLOWED',
    );
    const ok2 = await redeemAccessLink(
      db, { rawToken: b.token, userId: 'user_2', workspaceId: 'ws_2', ownerEmail: 'x@biz.com' }, NOW,
    );
    expect(ok2.grant.status).toBe('active');
  });
});

describe('extend / revoke / convert / sweep / reminders', () => {
  let db: any;
  let grant: any;
  beforeEach(async () => {
    db = makeDb(); seedWorkspace(db);
    const { token } = await createAccessLink(db, 'admin_1', {}, NOW);
    grant = (await redeemAccessLink(db, { rawToken: token, userId: 'user_1', workspaceId: 'ws_1' }, NOW)).grant;
  });

  it('extend before expiry stacks; reason required; days bounded to 7/14/30', async () => {
    await expectAccessError(extendGrant(db, 'admin_1', grant.id, 10, 'why', NOW), 400, 'INVALID_EXTENSION');
    await expectAccessError(extendGrant(db, 'admin_1', grant.id, 14, '  ', NOW), 400, 'REASON_REQUIRED');
    const updated = await extendGrant(db, 'admin_1', grant.id, 14, 'active tester, needs more time', NOW);
    expect(new Date(updated.endsAt).getTime() - NOW.getTime()).toBe(44 * DAY);
    expect(updated.extendedDays).toBe(14);
    const audit = db.tables.accessAuditEvent.at(-1);
    expect(audit.eventType).toBe('grant_extended');
    expect(audit.reason).toContain('active tester');
  });

  it('extend after expiry restarts from today and reactivates', async () => {
    const later = new Date(NOW.getTime() + 40 * DAY);
    expect(await sweepExpiredGrants(db, later)).toBe(1);
    expect(db.tables.workspaceAccessGrant[0].status).toBe('expired');
    expect(db.tables.accessAuditEvent.at(-1).eventType).toBe('grant_expired');
    // Sweep is idempotent.
    expect(await sweepExpiredGrants(db, later)).toBe(0);

    const updated = await extendGrant(db, 'admin_1', grant.id, 7, 'came back', later);
    expect(updated.status).toBe('active');
    expect(new Date(updated.endsAt).getTime() - later.getTime()).toBe(7 * DAY);
  });

  it('revoke grant; revoked/converted cannot extend; convert is idempotent', async () => {
    const revoked = await revokeGrant(db, 'admin_1', grant.id, 'abuse', NOW);
    expect(revoked.status).toBe('revoked');
    await expectAccessError(revokeGrant(db, 'admin_1', grant.id, null, NOW), 409, 'GRANT_ALREADY_REVOKED');
    await expectAccessError(extendGrant(db, 'admin_1', grant.id, 7, 'x', NOW), 409, 'GRANT_NOT_EXTENDABLE');
    expect(db.tables.accessAuditEvent.at(-1).eventType).toBe('grant_revoked');
  });

  it('markGrantConverted audits once', async () => {
    const converted = await markGrantConverted(db, grant.id, 'system', { plan: 'plus' }, NOW);
    expect(converted.status).toBe('converted');
    const again = await markGrantConverted(db, grant.id, 'system', { plan: 'plus' }, NOW);
    expect(again.status).toBe('converted');
    expect(db.tables.accessAuditEvent.filter((e: any) => e.eventType === 'grant_converted')).toHaveLength(1);
  });

  it('reminder milestones: day21 at 9 left, day25 at 5 left, day30 expired', async () => {
    const at = (days: number) => new Date(NOW.getTime() + days * DAY);
    expect((await getGrantReminderState(db, 'ws_1', at(10))).milestone).toBeNull();
    const d21 = await getGrantReminderState(db, 'ws_1', at(21));
    expect(d21).toMatchObject({ state: 'active', milestone: 'day21', daysRemaining: 9 });
    const d25 = await getGrantReminderState(db, 'ws_1', at(25));
    expect(d25).toMatchObject({ state: 'active', milestone: 'day25', daysRemaining: 5 });
    const d30 = await getGrantReminderState(db, 'ws_1', at(31));
    expect(d30).toMatchObject({ state: 'expired', milestone: 'day30', daysRemaining: 0 });
    expect(d30.message).toContain('data is intact');
    expect((await getGrantReminderState(db, 'ws_none', NOW)).state).toBe('none');
  });
});
