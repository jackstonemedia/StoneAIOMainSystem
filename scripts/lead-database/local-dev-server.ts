/**
 * LOCAL-ONLY Lead Finder dev harness (step 3 wiring proof, 2026-12-29).
 *
 * Why this exists: the full server.ts needs a Prisma client generated
 * from this branch's schema, and `prisma generate` downloads engines
 * (network) — not available / not allowed under the $0 local-only rule.
 * This harness mounts the REAL lead-database service + REAL isolated
 * SQLite index (LEAD_INDEX_SQLITE_PATH) behind the same route shapes
 * as api/routes/lead-database.routes.ts, with workspace state
 * (credits/unlocks/suppression) in memory only. Nothing here is
 * production code: it refuses to start in production, binds localhost,
 * and paid providers stay mocked/blocked via the normal gate.
 *
 * Run:
 *   LEAD_DATABASE_ENABLED=true \
 *   LEAD_INDEX_SQLITE_PATH=~/workspace/launch/lead-database-full/current/lead.db \
 *   npx tsx scripts/lead-database/local-dev-server.ts
 * Then Vite with VITE_FEATURE_LEAD_FINDER=true VITE_DEV_AUTH_BYPASS=true
 * (proxy /api -> :4000 as usual).
 */
import express from 'express';
import { LeadDatabaseError } from '../../api/services/lead-database/provider-gate.js';
import { leadIndexStoreFromEnv } from '../../api/services/lead-database/lead-index-store.js';
import {
  addSuppression,
  getCredits,
  grantCredits,
  leadDatabaseEnabled,
  previewLeadBusiness,
  quoteUnlock,
  saveUnlockToCrm,
  searchLeadBusinesses,
  unlockLead,
} from '../../api/services/lead-database/lead-database.service.js';

if (process.env.NODE_ENV === 'production') {
  console.error('local-dev-server refuses to run in production.');
  process.exit(1);
}
if (!leadDatabaseEnabled()) {
  console.error('Set LEAD_DATABASE_ENABLED=true (flag stays OFF by default).');
  process.exit(1);
}
const store = leadIndexStoreFromEnv();
if (!store) {
  console.error('Set LEAD_INDEX_SQLITE_PATH to the isolated lead index file.');
  process.exit(1);
}

const WORKSPACE_ID = 'ws_local_dev';

// In-memory workspace state with the Prisma-like surface the service
// uses. Local proof only — credits seeded below are fictional.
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
function table(rows: any[] = []) {
  return {
    rows,
    findMany: async ({ where, take }: any = {}) => {
      const out = rows.filter((r) => matchWhere(r, where));
      return take ? out.slice(0, take) : out;
    },
    findFirst: async ({ where }: any = {}) => rows.find((r) => matchWhere(r, where)) ?? null,
    create: async ({ data }: any) => {
      const row = { id: `local_${++seq}`, createdAt: new Date(), ...data };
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
const db: any = {
  leadUnlock: table(),
  leadCreditWallet: table(),
  leadCreditLedger: table(),
  leadSuppression: table(),
  leadProviderRun: table(),
  suppressionEntry: table(),
  contact: table(),
  company: table(),
};
db.$transaction = async (fn: any) => fn(db);

await grantCredits(db, WORKSPACE_ID, 25, 'local-dev-seed', 'local-dev-seed');

const app = express();
app.use(express.json());

function handle(res: any, e: unknown) {
  if (e instanceof LeadDatabaseError) {
    return res.status(e.statusCode).json({ error: e.message, code: e.code });
  }
  console.error('[lead-local]', e);
  return res.status(500).json({ error: 'Lead Database error' });
}
const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

app.get('/api/lead-database/search', async (req, res) => {
  try {
    const q = req.query as Record<string, string>;
    res.json(
      await searchLeadBusinesses(db, store, WORKSPACE_ID, {
        trade: q.trade,
        city: q.city,
        state: q.state,
        zip: q.zip,
        lat: num(q.lat),
        lng: num(q.lng),
        radiusMi: num(q.radiusMi),
        hasWebsite: q.hasWebsite === 'true' || undefined,
        hasEmail: q.hasEmail === 'true' || undefined,
        ownerIdentified: q.ownerIdentified === 'true' || undefined,
        limit: Math.min(50, Math.max(1, parseInt(q.limit) || 25)),
        offset: Math.max(0, parseInt(q.offset) || 0),
      }),
    );
  } catch (e) {
    handle(res, e);
  }
});
app.get('/api/lead-database/businesses/:id/preview', async (req, res) => {
  try {
    res.json(
      await previewLeadBusiness(db, store, WORKSPACE_ID, req.params.id, process.env, {
        normalizedName: typeof req.query.name === 'string' ? req.query.name : null,
      }),
    );
  } catch (e) {
    handle(res, e);
  }
});
app.post('/api/lead-database/unlocks/quote', async (req, res) => {
  try {
    const { businessId, kind, normalizedName } = req.body ?? {};
    res.json(
      await quoteUnlock(db, store, {
        workspaceId: WORKSPACE_ID,
        businessId: String(businessId),
        kind,
        normalizedName: normalizedName ?? null,
      }),
    );
  } catch (e) {
    handle(res, e);
  }
});
app.post('/api/lead-database/unlocks', async (req, res) => {
  try {
    const { businessId, kind, idempotencyKey, normalizedName } = req.body ?? {};
    res.json(
      await unlockLead(db, store, {
        workspaceId: WORKSPACE_ID,
        userId: 'local-dev',
        businessId: String(businessId),
        kind,
        idempotencyKey: String(idempotencyKey ?? ''),
        normalizedName: normalizedName ?? null,
      }),
    );
  } catch (e) {
    handle(res, e);
  }
});
app.post('/api/lead-database/unlocks/:id/save', async (req, res) => {
  try {
    res.json(await saveUnlockToCrm(db, store, { workspaceId: WORKSPACE_ID, unlockId: req.params.id }));
  } catch (e) {
    handle(res, e);
  }
});
app.get('/api/lead-database/credits', async (_req, res) => {
  try {
    res.json(await getCredits(db, WORKSPACE_ID));
  } catch (e) {
    handle(res, e);
  }
});
app.post('/api/lead-database/suppression', async (req, res) => {
  try {
    const { kind, value, reason } = req.body ?? {};
    const row = await addSuppression(db, {
      workspaceId: WORKSPACE_ID,
      kind: String(kind ?? ''),
      value: String(value ?? ''),
      reason: reason ? String(reason) : undefined,
      source: 'workspace',
    });
    res.json({ id: row.id, kind: row.kind, global: false });
  } catch (e) {
    handle(res, e);
  }
});
// App-shell calls in dev-bypass mode: answer empty, never fake data.
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not in local harness' }));

const port = Number(process.env.PORT || 4000);
app.listen(port, '127.0.0.1', () => {
  console.log(`Lead Finder local harness on http://127.0.0.1:${port} (real index, in-memory workspace state)`);
});
