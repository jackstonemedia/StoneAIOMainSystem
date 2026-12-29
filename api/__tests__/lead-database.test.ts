/**
 * Lead Database MVP — isolated index + workspace credits/unlock/suppression.
 * Paid providers mocked and BLOCKED BY DEFAULT; flag OFF fail-closed.
 * $0: no provider, account, key, or network is touched by these tests.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import {
  paidBlockReason,
  providerGateConfig,
  assertPaidProviderAllowed,
} from '../services/lead-database/provider-gate.js';
import {
  InMemoryLeadIndexStore,
  JsonlLeadIndexStore,
  SqliteLeadIndexStore,
  type LeadBusinessRecord,
} from '../services/lead-database/lead-index-store.js';
import {
  addSuppression,
  grantCredits,
  saveUnlockToCrm,
  searchLeadBusinesses,
  unlockLead,
} from '../services/lead-database/lead-database.service.js';

// ── Fake Prisma-like client ─────────────────────────────────────────────────
function matchWhere(row: any, where: any): boolean {
  if (!where) return true;
  for (const [key, cond] of Object.entries<any>(where)) {
    if (key === 'OR') {
      if (!cond.some((w: any) => matchWhere(row, w))) return false;
    } else if (cond && typeof cond === 'object' && 'in' in cond) {
      if (!cond.in.includes(row[key])) return false;
    } else if (cond && typeof cond === 'object' && 'gte' in cond) {
      if (!(new Date(row[key]) >= new Date(cond.gte))) return false;
    } else if (cond && typeof cond === 'object' && 'not' in cond) {
      if (row[key] === cond.not || row[key] == null) return false;
    } else if (row[key] !== cond) return false;
  }
  return true;
}
let seq = 0;
function table(rows: any[]) {
  return {
    rows,
    findMany: async ({ where, take }: any = {}) => {
      const out = rows.filter((r) => matchWhere(r, where));
      return take ? out.slice(0, take) : out;
    },
    findFirst: async ({ where }: any = {}) => rows.find((r) => matchWhere(r, where)) ?? null,
    create: async ({ data }: any) => {
      const row = { id: `id_${++seq}`, createdAt: new Date(), ...data };
      rows.push(row);
      return row;
    },
    update: async ({ where, data }: any) => {
      const row = rows.find((r) => matchWhere(r, where));
      if (row) Object.assign(row, data);
      return row;
    },
  };
}
function fakeDb() {
  const db: any = {
    leadUnlock: table([]),
    leadCreditWallet: table([]),
    leadCreditLedger: table([]),
    leadSuppression: table([]),
    leadProviderRun: table([]),
    suppressionEntry: table([]),
    contact: table([]),
    company: table([]),
  };
  db.$transaction = async (fn: any) => fn(db);
  return db;
}

const ON = { LEAD_DATABASE_ENABLED: 'true', NODE_ENV: 'test' } as NodeJS.ProcessEnv;
const MOCK_ON = { ...ON, LEAD_DATABASE_MOCK_PROVIDER: 'true' } as NodeJS.ProcessEnv;

function biz(partial: Partial<LeadBusinessRecord>): LeadBusinessRecord {
  return {
    id: 'biz1',
    name: 'Acme Painting',
    trade: 'painting',
    city: 'Newark',
    state: 'NJ',
    postalCode: '07102',
    latitude: 40.7357,
    longitude: -74.1724,
    website: 'https://acmepainting.example',
    domainNormalized: 'acmepainting.example',
    mainPhone: '+19735550111',
    genericEmail: 'info@acmepainting.example',
    status: 'active',
    confidence: 0.9,
    contacts: [
      {
        fullName: 'Ada Owner',
        role: 'owner',
        email: 'ada@acmepainting.example',
        emailKind: 'owner',
        phone: '+19735550111',
        phoneKind: 'mainline',
        method: 'published',
        verificationStatus: 'verified',
        source: 'website',
        evidenceUrl: 'https://acmepainting.example/about',
      },
    ],
    sources: [{ source: 'overture', licenseBasis: 'CDLA-Permissive-2.0', confidence: 0.9 }],
    ...partial,
  };
}

describe('paid provider gate — blocked by default, kill switch, global cap', () => {
  it('blocks with no env at all (default)', () => {
    const cfg = providerGateConfig({} as NodeJS.ProcessEnv);
    expect(cfg.paidEnabled).toBe(false);
    expect(cfg.globalBudgetCapCents).toBe(0);
    expect(paidBlockReason(cfg, 0, 10)).toBe('PAID_PROVIDERS_DISABLED');
    expect(() => assertPaidProviderAllowed(cfg, 0, 10)).toThrow(/PROVIDER_BLOCKED|blocked/);
  });
  it('kill switch beats explicit enable + cap', () => {
    const cfg = providerGateConfig({
      LEAD_DATABASE_PAID_PROVIDERS_ENABLED: 'true',
      LEAD_DATABASE_GLOBAL_BUDGET_CAP_CENTS: '10000',
      LEAD_DATABASE_KILL_SWITCH: 'true',
    } as NodeJS.ProcessEnv);
    expect(paidBlockReason(cfg, 0, 10)).toBe('KILL_SWITCH_ON');
  });
  it('enabled without a global cap is still blocked', () => {
    const cfg = providerGateConfig({
      LEAD_DATABASE_PAID_PROVIDERS_ENABLED: 'true',
    } as NodeJS.ProcessEnv);
    expect(paidBlockReason(cfg, 0, 10)).toBe('NO_GLOBAL_BUDGET_CAP');
  });
  it('global cap blocks once month spend + estimate exceeds it', () => {
    const cfg = providerGateConfig({
      LEAD_DATABASE_PAID_PROVIDERS_ENABLED: 'true',
      LEAD_DATABASE_GLOBAL_BUDGET_CAP_CENTS: '100',
    } as NodeJS.ProcessEnv);
    expect(paidBlockReason(cfg, 95, 10)).toBe('GLOBAL_CAP_REACHED');
    expect(paidBlockReason(cfg, 90, 10)).toBeNull();
  });
  it('mock provider is never enabled in production', () => {
    const cfg = providerGateConfig({
      LEAD_DATABASE_MOCK_PROVIDER: 'true',
      NODE_ENV: 'production',
    } as NodeJS.ProcessEnv);
    expect(cfg.mockEnabled).toBe(false);
  });
});

describe('feature flag fail-closed', () => {
  it('search/unlock/grant all refuse while flag is off', async () => {
    const db = fakeDb();
    const store = new InMemoryLeadIndexStore([biz({})]);
    const OFF = {} as NodeJS.ProcessEnv;
    await expect(
      searchLeadBusinesses(db, store, 'ws1', { limit: 10, offset: 0 }, OFF),
    ).rejects.toMatchObject({ code: 'LEAD_DATABASE_DISABLED', statusCode: 410 });
    await expect(
      unlockLead(db, store, { workspaceId: 'ws1', businessId: 'biz1', kind: 'email', idempotencyKey: 'k1' }, OFF),
    ).rejects.toMatchObject({ code: 'LEAD_DATABASE_DISABLED' });
    await expect(grantCredits(db, 'ws1', 10, 'beta_grant', 'g1', OFF)).rejects.toMatchObject({
      code: 'LEAD_DATABASE_DISABLED',
    });
    expect(db.leadCreditLedger.rows).toHaveLength(0);
  });
});

describe('isolated index search (trade/city/ZIP/radius, masked)', () => {
  it('filters and never exposes owner email/phone in preview', async () => {
    const db = fakeDb();
    const store = new InMemoryLeadIndexStore([
      biz({}),
      biz({ id: 'biz2', name: 'Far HVAC', trade: 'hvac', city: 'Austin', state: 'TX', postalCode: '78701', latitude: 30.27, longitude: -97.74 }),
      biz({ id: 'biz3', name: 'Closed Painting', status: 'closed' }),
    ]);
    const byTradeCity = await searchLeadBusinesses(
      db, store, 'ws1', { trade: 'painting', city: 'newark', limit: 10, offset: 0 }, ON,
    );
    expect(byTradeCity.total).toBe(1);
    expect(byTradeCity.results[0].hasOwnerEmail).toBe(true);
    expect(JSON.stringify(byTradeCity)).not.toContain('ada@acmepainting.example');
    expect(byTradeCity.results[0].mainPhoneMasked).toBe('***-***-0111');
    expect(byTradeCity.results[0].provenance[0].source).toBe('overture');

    const byZip = await searchLeadBusinesses(db, store, 'ws1', { zip: '78701', limit: 10, offset: 0 }, ON);
    expect(byZip.results.map((r: any) => r.id)).toEqual(['biz2']);

    const byRadius = await searchLeadBusinesses(
      db, store, 'ws1',
      { lat: 40.7357, lng: -74.1724, radiusMi: 5, limit: 10, offset: 0 }, ON,
    );
    expect(byRadius.results.map((r: any) => r.id)).toEqual(['biz1']);

    await expect(
      searchLeadBusinesses(db, store, 'ws1', { zip: '07102', radiusMi: 5, limit: 10, offset: 0 }, ON),
    ).rejects.toMatchObject({ code: 'RADIUS_NEEDS_CENTER' });
  });

  it('JSONL and SQLite file stores read the same record (separate storage)', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lead-index-'));
    const jsonl = path.join(dir, 'index.jsonl');
    fs.writeFileSync(jsonl, JSON.stringify(biz({})) + '\n');
    const fromJsonl = await new JsonlLeadIndexStore(jsonl).getById('biz1');
    expect(fromJsonl?.name).toBe('Acme Painting');

    const { DatabaseSync } = await import('node:sqlite' as any).catch(() => ({} as any));
    if (!DatabaseSync) return; // node:sqlite unavailable — JSONL path still proven
    const sqlitePath = path.join(dir, 'index.db');
    const w = new DatabaseSync(sqlitePath);
    w.exec(`CREATE TABLE lead_businesses (id TEXT, name TEXT, normalized_name TEXT, trade TEXT,
      categories_json TEXT, address_line1 TEXT, city TEXT, state TEXT, postal_code TEXT,
      country TEXT, latitude REAL, longitude REAL, website TEXT, domain_normalized TEXT,
      main_phone TEXT, generic_email TEXT, status TEXT, confidence REAL, last_seen_at TEXT);
      CREATE TABLE lead_contacts (business_id TEXT, full_name TEXT, role TEXT, email TEXT,
      email_kind TEXT, phone TEXT, phone_kind TEXT, method TEXT, verification_status TEXT,
      confidence REAL, source TEXT, evidence_url TEXT, observed_at TEXT);
      CREATE TABLE lead_business_sources (business_id TEXT, source TEXT, source_record_id TEXT,
      license_basis TEXT, source_url TEXT, retrieved_at TEXT, confidence REAL);`);
    w.prepare(
      `INSERT INTO lead_businesses VALUES ('biz1','Acme Painting','acme painting','painting','[]',NULL,'Newark','NJ','07102','US',40.7357,-74.1724,'https://acmepainting.example','acmepainting.example','+19735550111','info@acmepainting.example','active',0.9,NULL)`,
    ).run();
    w.prepare(
      `INSERT INTO lead_contacts VALUES ('biz1','Ada Owner','owner','ada@acmepainting.example','owner','+19735550111','mainline','published','verified',0.9,'website',NULL,NULL)`,
    ).run();
    w.close();
    const store = new SqliteLeadIndexStore(sqlitePath);
    const found = await store.search({ trade: 'painting', city: 'Newark', limit: 10, offset: 0 });
    expect(found.total).toBe(1);
    expect(found.rows[0].contacts[0].email).toBe('ada@acmepainting.example');
  });
});

describe('credits + unlock', () => {
  let db: any;
  beforeEach(() => {
    db = fakeDb();
  });

  it('grant is idempotent; unlock charges once; replay is free', async () => {
    const store = new InMemoryLeadIndexStore([biz({})]);
    await grantCredits(db, 'ws1', 10, 'beta_grant', 'g1', ON);
    const replay = await grantCredits(db, 'ws1', 10, 'beta_grant', 'g1', ON);
    expect(replay.balance).toBe(10);

    const out = await unlockLead(
      db, store,
      { workspaceId: 'ws1', businessId: 'biz1', kind: 'email', idempotencyKey: 'u1' }, ON,
    );
    expect(out.charged).toBe(1);
    expect(out.snapshot.email).toBe('ada@acmepainting.example');
    expect(out.snapshot.method).toBe('published');
    expect(db.leadCreditWallet.rows[0].balance).toBe(9);

    const again = await unlockLead(
      db, store,
      { workspaceId: 'ws1', businessId: 'biz1', kind: 'email', idempotencyKey: 'u2' }, ON,
    );
    expect(again.charged).toBe(0);
    expect(db.leadCreditWallet.rows[0].balance).toBe(9);
    // Ledger sums to wallet balance.
    const sum = db.leadCreditLedger.rows.reduce((s: number, r: any) => s + r.delta, 0);
    expect(sum).toBe(9);
  });

  it('insufficient credits refuses with no charge', async () => {
    const store = new InMemoryLeadIndexStore([biz({})]);
    await expect(
      unlockLead(db, store, { workspaceId: 'ws1', businessId: 'biz1', kind: 'email', idempotencyKey: 'u1' }, ON),
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_CREDITS', statusCode: 402 });
    expect(db.leadUnlock.rows).toHaveLength(0);
  });

  it('mobile unlock never relabels mainline; paid path blocked by default, no charge', async () => {
    const store = new InMemoryLeadIndexStore([biz({})]); // only mainline phone
    await grantCredits(db, 'ws1', 20, 'beta_grant', 'g1', ON);
    await expect(
      unlockLead(db, store, { workspaceId: 'ws1', businessId: 'biz1', kind: 'mobile', idempotencyKey: 'u1' }, ON),
    ).rejects.toMatchObject({ code: 'PROVIDER_BLOCKED' });
    expect(db.leadCreditWallet.rows[0].balance).toBe(20);
    expect(db.leadProviderRun.rows[0]).toMatchObject({ paid: true, blocked: true, costCentsEst: 0 });
  });

  it('kill switch blocks paid path even when enabled with cap; cap exhaustion blocks too', async () => {
    const noContact = biz({ contacts: [], genericEmail: null });
    const store = new InMemoryLeadIndexStore([noContact]);
    await grantCredits(db, 'ws1', 20, 'beta_grant', 'g1', ON);
    const killEnv = {
      ...ON,
      LEAD_DATABASE_PAID_PROVIDERS_ENABLED: 'true',
      LEAD_DATABASE_GLOBAL_BUDGET_CAP_CENTS: '10000',
      LEAD_DATABASE_KILL_SWITCH: 'true',
    } as NodeJS.ProcessEnv;
    await expect(
      unlockLead(db, store, { workspaceId: 'ws1', businessId: 'biz1', kind: 'email', idempotencyKey: 'u1' }, killEnv),
    ).rejects.toMatchObject({ code: 'PROVIDER_BLOCKED' });
    expect(db.leadProviderRun.rows.at(-1).blockReason).toBe('KILL_SWITCH_ON');

    // Cap already spent this month (recorded runs) => blocked.
    db.leadProviderRun.rows.push({
      id: 'prior', paid: true, blocked: false, costCentsEst: 100, createdAt: new Date(),
    });
    const capEnv = {
      ...ON,
      LEAD_DATABASE_PAID_PROVIDERS_ENABLED: 'true',
      LEAD_DATABASE_GLOBAL_BUDGET_CAP_CENTS: '100',
    } as NodeJS.ProcessEnv;
    await expect(
      unlockLead(db, store, { workspaceId: 'ws1', businessId: 'biz1', kind: 'email', idempotencyKey: 'u2' }, capEnv),
    ).rejects.toMatchObject({ code: 'PROVIDER_BLOCKED' });
    expect(db.leadProviderRun.rows.at(-1).blockReason).toBe('GLOBAL_CAP_REACHED');
    expect(db.leadCreditWallet.rows[0].balance).toBe(20);
  });

  it('mock provider miss refunds automatically; mock hit is labeled mock', async () => {
    const miss = biz({ id: 'biz-miss', contacts: [], genericEmail: null });
    const hit = biz({
      id: 'biz-hit',
      contacts: [],
      genericEmail: null,
      domainNormalized: 'mock-owner.example',
      website: 'https://mock-owner.example',
    });
    const store = new InMemoryLeadIndexStore([miss, hit]);
    await grantCredits(db, 'ws1', 10, 'beta_grant', 'g1', MOCK_ON);

    const missOut: any = await unlockLead(
      db, store,
      { workspaceId: 'ws1', businessId: 'biz-miss', kind: 'email', idempotencyKey: 'u1' }, MOCK_ON,
    );
    expect(missOut.refunded).toBe(true);
    expect(missOut.charged).toBe(0);
    expect(db.leadCreditWallet.rows[0].balance).toBe(10);
    expect(db.leadCreditLedger.rows.map((r: any) => r.reason)).toContain('refund');

    const hitOut: any = await unlockLead(
      db, store,
      { workspaceId: 'ws1', businessId: 'biz-hit', kind: 'email', idempotencyKey: 'u2' }, MOCK_ON,
    );
    expect(hitOut.snapshot.method).toBe('mock');
    expect(hitOut.snapshot.email).toBe('owner@mock-owner.example');
    expect(db.leadCreditWallet.rows[0].balance).toBe(9);
    // Mock runs cost $0 and are not paid runs.
    expect(db.leadProviderRun.rows.every((r: any) => r.costCentsEst === 0 && !r.paid)).toBe(true);
  });
});

describe('suppression + workspace isolation + save-to-CRM', () => {
  it('global suppression blocks unlock in every workspace; workspace suppression only its own', async () => {
    const db = fakeDb();
    const store = new InMemoryLeadIndexStore([biz({})]);
    await grantCredits(db, 'ws1', 10, 'beta_grant', 'g1', ON);
    await grantCredits(db, 'ws2', 10, 'beta_grant', 'g2', ON);
    await addSuppression(db, { workspaceId: 'ws1', kind: 'domain', value: 'acmepainting.example' }, ON);
    await expect(
      unlockLead(db, store, { workspaceId: 'ws1', businessId: 'biz1', kind: 'email', idempotencyKey: 'u1' }, ON),
    ).rejects.toMatchObject({ code: 'SUPPRESSED' });
    const ok = await unlockLead(
      db, store, { workspaceId: 'ws2', businessId: 'biz1', kind: 'email', idempotencyKey: 'u2' }, ON,
    );
    expect(ok.charged).toBe(1);

    await addSuppression(db, { workspaceId: null, kind: 'email', value: 'ADA@acmepainting.example', reason: 'opt_out' }, ON);
    await grantCredits(db, 'ws3', 10, 'beta_grant', 'g3', ON);
    await expect(
      unlockLead(db, store, { workspaceId: 'ws3', businessId: 'biz1', kind: 'email', idempotencyKey: 'u3' }, ON),
    ).rejects.toMatchObject({ code: 'SUPPRESSED' });
  });

  it('save-to-CRM creates contact+company once, dedupes, and is workspace-isolated', async () => {
    const db = fakeDb();
    const store = new InMemoryLeadIndexStore([biz({})]);
    await grantCredits(db, 'ws1', 10, 'beta_grant', 'g1', ON);
    const { unlock } = await unlockLead(
      db, store, { workspaceId: 'ws1', businessId: 'biz1', kind: 'email', idempotencyKey: 'u1' }, ON,
    );
    // Another workspace cannot save (or see) ws1's unlock.
    await expect(
      saveUnlockToCrm(db, store, { workspaceId: 'ws2', unlockId: unlock.id }, ON),
    ).rejects.toMatchObject({ code: 'UNLOCK_NOT_FOUND' });

    const saved = await saveUnlockToCrm(db, store, { workspaceId: 'ws1', unlockId: unlock.id }, ON);
    expect(saved.created).toBe(true);
    expect(saved.contact.email).toBe('ada@acmepainting.example');
    expect(saved.contact.source).toBe('lead-database');
    expect(saved.company.name).toBe('Acme Painting');
    expect(saved.contact.companyId).toBe(saved.company.id);

    const again = await saveUnlockToCrm(db, store, { workspaceId: 'ws1', unlockId: unlock.id }, ON);
    expect(again.created).toBe(false);
    expect(db.contact.rows).toHaveLength(1);
    expect(db.company.rows).toHaveLength(1);
  });
});

describe('route fail-closed (flag off = 410, nothing touched)', () => {
  it('answers 410 LEAD_DATABASE_DISABLED when env flag is unset', async () => {
    delete process.env.LEAD_DATABASE_ENABLED;
    const { default: router } = await import('../routes/lead-database.routes.js');
    const app = express();
    app.use(express.json());
    app.use((req: any, _res, next) => {
      req.workspaceId = 'ws1';
      req.userId = 'user1';
      next();
    });
    app.use('/api/lead-database', router);
    const res = await request(app).get('/api/lead-database/search?trade=painting');
    expect(res.status).toBe(410);
    expect(res.body.code).toBe('LEAD_DATABASE_DISABLED');
    const unlock = await request(app)
      .post('/api/lead-database/unlocks')
      .send({ businessId: 'biz1', kind: 'email', idempotencyKey: 'u1' });
    expect(unlock.status).toBe(410);
  }, 30000);
});
