/**
 * Lead Database routes — FAIL-CLOSED, flag OFF by default.
 *
 * Mounting note (integration stream owns server.ts): mount AFTER
 * resolveWorkspace + requireWriteAccess, e.g.
 *   app.use('/api/lead-database', leadDatabaseRouter);
 * Until LEAD_DATABASE_ENABLED=true every route answers 410 and touches
 * nothing. Lead index reads come from the isolated file store
 * (LEAD_INDEX_SQLITE_PATH / LEAD_INDEX_JSONL_PATH), never Postgres.
 * Paid providers are mocked/blocked by default — see provider-gate.ts.
 */
import { Router } from 'express';
import { db } from '../../infrastructure/database/client.js';
import { requireRole } from '../middleware/tenant-guard.js';
import { isPlatformAdmin } from '../services/billing/access.js';
import { LeadDatabaseError } from '../services/lead-database/provider-gate.js';
import { leadIndexStoreFromEnv } from '../services/lead-database/lead-index-store.js';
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
} from '../services/lead-database/lead-database.service.js';

const router = Router();

// Fail closed before auth/role work: flag off = feature does not exist.
router.use((_req, res, next) => {
  if (!leadDatabaseEnabled()) {
    return res.status(410).json({
      error: 'Lead Database is not enabled.',
      code: 'LEAD_DATABASE_DISABLED',
    });
  }
  next();
});

function handle(res: any, e: unknown) {
  if (e instanceof LeadDatabaseError) {
    return res.status(e.statusCode).json({ error: e.message, code: e.code });
  }
  console.error('[lead-database]', e);
  return res.status(500).json({ error: 'Lead Database error' });
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

router.get('/search', requireRole('viewer'), async (req, res) => {
  try {
    const q = req.query as Record<string, string>;
    const limit = Math.min(50, Math.max(1, parseInt(q.limit) || 25));
    const offset = Math.max(0, parseInt(q.offset) || 0);
    res.json(
      await searchLeadBusinesses(db, leadIndexStoreFromEnv(), req.workspaceId, {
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
        limit,
        offset,
      }),
    );
  } catch (e) {
    handle(res, e);
  }
});

router.get('/businesses/:id/preview', requireRole('viewer'), async (req, res) => {
  try {
    res.json(
      await previewLeadBusiness(
        db,
        leadIndexStoreFromEnv(),
        req.workspaceId,
        req.params.id,
        process.env,
        { normalizedName: typeof req.query.name === 'string' ? req.query.name : null },
      ),
    );
  } catch (e) {
    handle(res, e);
  }
});

// Quote charges nothing; paid route-less unlocks stay blocked ($0 rule).
router.post('/unlocks/quote', requireRole('viewer'), async (req, res) => {
  try {
    const { businessId, kind, normalizedName } = req.body ?? {};
    if (!businessId || !['email', 'mobile'].includes(kind)) {
      return res.status(400).json({ error: 'businessId and kind (email|mobile) are required' });
    }
    res.json(
      await quoteUnlock(db, leadIndexStoreFromEnv(), {
        workspaceId: req.workspaceId,
        businessId: String(businessId),
        kind,
        normalizedName: normalizedName ? String(normalizedName) : null,
      }),
    );
  } catch (e) {
    handle(res, e);
  }
});

router.get('/credits', requireRole('viewer'), async (req, res) => {
  try {
    res.json(await getCredits(db, req.workspaceId));
  } catch (e) {
    handle(res, e);
  }
});

// Credit grants mint money-like value: platform admin only, never ws admin.
router.post('/credits/grant', requireRole('admin'), async (req, res) => {
  try {
    if (!isPlatformAdmin(req.userId)) {
      return res.status(403).json({ error: 'Platform admin only', code: 'PLATFORM_ADMIN_REQUIRED' });
    }
    const { workspaceId, amount, reason, idempotencyKey } = req.body ?? {};
    if (!workspaceId || !idempotencyKey) {
      return res.status(400).json({ error: 'workspaceId and idempotencyKey are required' });
    }
    res.json(
      await grantCredits(db, String(workspaceId), Number(amount), String(reason ?? 'admin'), String(idempotencyKey)),
    );
  } catch (e) {
    handle(res, e);
  }
});

router.post('/unlocks', requireRole('member'), async (req, res) => {
  try {
    const { businessId, kind, idempotencyKey, normalizedName } = req.body ?? {};
    if (!businessId || !['email', 'mobile'].includes(kind)) {
      return res.status(400).json({ error: 'businessId and kind (email|mobile) are required' });
    }
    res.json(
      await unlockLead(db, leadIndexStoreFromEnv(), {
        workspaceId: req.workspaceId,
        userId: req.userId,
        businessId: String(businessId),
        kind,
        idempotencyKey: String(idempotencyKey ?? ''),
        normalizedName: normalizedName ? String(normalizedName) : null,
      }),
    );
  } catch (e) {
    handle(res, e);
  }
});

router.post('/unlocks/:id/save', requireRole('member'), async (req, res) => {
  try {
    res.json(
      await saveUnlockToCrm(db, leadIndexStoreFromEnv(), {
        workspaceId: req.workspaceId,
        unlockId: req.params.id,
      }),
    );
  } catch (e) {
    handle(res, e);
  }
});

// Workspace suppression: any member. Global suppression: platform admin only.
router.post('/suppression', requireRole('member'), async (req, res) => {
  try {
    const { kind, value, reason, global } = req.body ?? {};
    if (global && !isPlatformAdmin(req.userId)) {
      return res.status(403).json({ error: 'Platform admin only', code: 'PLATFORM_ADMIN_REQUIRED' });
    }
    const row = await addSuppression(db, {
      workspaceId: global ? null : req.workspaceId,
      kind: String(kind ?? ''),
      value: String(value ?? ''),
      reason: reason ? String(reason) : undefined,
      source: global ? 'platform-admin' : 'workspace',
    });
    res.json({ id: row.id, kind: row.kind, global: row.workspaceId == null });
  } catch (e) {
    handle(res, e);
  }
});

export default router;
