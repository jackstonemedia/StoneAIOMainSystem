/**
 * Lead Database service — isolated index reads + workspace state.
 *
 * Storage split (Jack, 2026-12-29): business/contact/provenance data is
 * read ONLY from the isolated file store (lead-index-store.ts); credits,
 * unlocks, suppression and provider-run audit are workspace state in the
 * Stone DB. Feature flag LEAD_DATABASE_ENABLED is OFF by default and every
 * entry point fails closed while off. Paid providers are mocked and
 * blocked by default (provider-gate.ts) — $0, no accounts/keys.
 *
 * All functions take the Prisma-like client + index store explicitly
 * (access.ts pattern) so tests drive them with fakes.
 */
import crypto from 'node:crypto';
import {
  LeadDatabaseError,
  MockLeadProvider,
  paidBlockReason,
  providerGateConfig,
  type ProviderGateConfig,
} from './provider-gate.js';
import {
  normalizeBusinessName,
  type LeadBusinessRecord,
  type LeadIndexStore,
  type LeadSearchQuery,
} from './lead-index-store.js';

export const UNLOCK_CREDIT_COST: Record<'email' | 'mobile', number> = {
  email: 1,
  mobile: 8, // total, includes email if found in the same unlock (Blueprint option a)
};
/** Planning estimate only, counted against the global cap before any call. */
export const PAID_LOOKUP_EST_CENTS = 10;

export function leadDatabaseEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.LEAD_DATABASE_ENABLED === 'true';
}

export function assertLeadDatabaseEnabled(env: NodeJS.ProcessEnv = process.env): void {
  if (!leadDatabaseEnabled(env)) {
    throw new LeadDatabaseError(
      410,
      'LEAD_DATABASE_DISABLED',
      'Lead Database is not enabled. No charge was made.',
    );
  }
}

// ── Normalization / hashing (suppression + dedupe) ──────────────────────────

export function normalizeEmail(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const n = v.trim().toLowerCase();
  return n.includes('@') ? n : null;
}
export function normalizePhone(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  let d = v.replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1);
  return d.length >= 7 ? d : null;
}
export function normalizeDomain(v: unknown): string | null {
  if (typeof v !== 'string' || !v.trim()) return null;
  const d = v.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  return d.includes('.') ? d : null;
}
export function suppressionHash(kind: string, normalizedValue: string): string {
  return crypto.createHash('sha256').update(`${kind}:${normalizedValue}`).digest('hex');
}
function maskPhone(v?: string | null): string | null {
  const d = normalizePhone(v);
  return d ? `***-***-${d.slice(-4)}` : null;
}

// ── Search / preview (masked; owner contact points never leave pre-unlock) ──

export function previewBusiness(r: LeadBusinessRecord) {
  const owner = r.contacts.find((c) => c.role === 'owner') ?? r.contacts[0];
  return {
    id: r.id,
    name: r.name,
    normalizedName: r.normalizedName ?? null,
    trade: r.trade ?? null,
    categories: r.categories ?? [],
    addressLine1: r.addressLine1 ?? null,
    city: r.city ?? null,
    state: r.state ?? null,
    postalCode: r.postalCode ?? null,
    distanceMi: r.distanceMi ?? null,
    qualityTier: r.qualityTier ?? null,
    release: r.release ?? null,
    website: r.website ?? null,
    domain: r.domainNormalized ?? normalizeDomain(r.website),
    mainPhoneMasked: maskPhone(r.mainPhone),
    status: r.status,
    confidence: r.confidence ?? null,
    hasGenericEmail: Boolean(r.genericEmail),
    hasContactRoute: Boolean(r.genericEmail) || r.contacts.some((c) => c.email),
    hasOwnerEmail: r.contacts.some((c) => c.email && c.emailKind === 'owner'),
    hasMobile: r.contacts.some((c) => c.phone && c.phoneKind === 'mobile'),
    ownerIdentified: Boolean(owner?.fullName),
    ownerRole: owner?.fullName ? owner.role : null,
    provenance: r.sources.map((s) => ({
      source: s.source,
      licenseBasis: s.licenseBasis ?? null,
      retrievedAt: s.retrievedAt ?? null,
      confidence: s.confidence ?? null,
    })),
    // Route honesty pre-unlock: whether a route exists and its kind —
    // never the value. "unknown" kind = published business email whose
    // owner was not established; it is never presented as owner email.
    contactRouteKind: r.contacts.some((c) => c.email && c.emailKind === 'owner')
      ? 'owner'
      : r.genericEmail
        ? 'generic'
        : r.contacts.some((c) => c.email)
          ? 'unknown'
          : null,
    lastSeenAt: r.lastSeenAt ?? null,
  };
}

function requireStore(store: LeadIndexStore | null): LeadIndexStore {
  if (!store) {
    throw new LeadDatabaseError(
      503,
      'LEAD_INDEX_UNAVAILABLE',
      'Lead index is not configured (set LEAD_INDEX_SQLITE_PATH or LEAD_INDEX_JSONL_PATH).',
    );
  }
  return store;
}

export async function searchLeadBusinesses(
  db: any,
  store: LeadIndexStore | null,
  workspaceId: string,
  q: LeadSearchQuery,
  env: NodeJS.ProcessEnv = process.env,
) {
  assertLeadDatabaseEnabled(env);
  const index = requireStore(store);
  let query = q;
  if (q.radiusMi != null && (q.lat == null || q.lng == null)) {
    // No geocoding service ($0): the center is the mean lat/lng of the
    // index's own businesses in that city/ZIP. Radius then searches
    // around the place, so the exact city/ZIP/state filters drop.
    const center =
      q.city || q.zip
        ? await index.resolveCenter?.({ city: q.city, state: q.state, zip: q.zip })
        : null;
    if (!center) {
      throw new LeadDatabaseError(
        400,
        'RADIUS_NEEDS_CENTER',
        q.city || q.zip
          ? 'That place is not in the lead index yet, so a radius search cannot be centered on it. Try a nearby city or ZIP.'
          : 'radiusMi requires a city, ZIP, or lat/lng center.',
      );
    }
    query = { ...q, lat: center.lat, lng: center.lng, city: undefined, state: undefined, zip: undefined };
  }
  const { rows, total } = await index.search(query);
  const unlocks = rows.length
    ? await db.leadUnlock.findMany({
        where: { workspaceId, businessId: { in: rows.map((r) => r.id) }, status: 'active' },
        select: { businessId: true, unlockKind: true },
      })
    : [];
  const unlocked = new Set(unlocks.map((u: any) => `${u.businessId}:${u.unlockKind}`));
  const results = [];
  for (const r of rows) {
    results.push({
      ...previewBusiness(r),
      unlockedEmail: unlocked.has(`${r.id}:email`),
      unlockedMobile: unlocked.has(`${r.id}:mobile`),
      suppressed: await isSuppressed(db, workspaceId, r),
    });
  }
  return { results, total, limit: q.limit, offset: q.offset };
}

/**
 * Detail preview for one business: same masked shape as search, plus
 * suppression/unlock state. Owner email/mobile values never leave here.
 */
export async function previewLeadBusiness(
  db: any,
  store: LeadIndexStore | null,
  workspaceId: string,
  businessId: string,
  env: NodeJS.ProcessEnv = process.env,
  hint?: { normalizedName?: string | null },
) {
  assertLeadDatabaseEnabled(env);
  const record = await requireStore(store).getById(businessId, hint);
  if (!record || record.status === 'closed') {
    throw new LeadDatabaseError(404, 'LEAD_NOT_FOUND', 'Lead business not found.');
  }
  const unlocks = await db.leadUnlock.findMany({
    where: { workspaceId, businessId, status: 'active' },
    select: { unlockKind: true },
  });
  const kinds = new Set(unlocks.map((u: any) => u.unlockKind));
  return {
    ...previewBusiness(record),
    unlockedEmail: kinds.has('email'),
    unlockedMobile: kinds.has('mobile'),
    suppressed: await isSuppressed(db, workspaceId, record),
  };
}

/**
 * Server-authoritative unlock quote. Charges nothing. When no free
 * published route exists, the paid path stays mocked/blocked ($0 hard
 * rule) and the quote says so instead of promising a lookup.
 */
export async function quoteUnlock(
  db: any,
  store: LeadIndexStore | null,
  opts: { workspaceId: string; businessId: string; kind: 'email' | 'mobile'; normalizedName?: string | null },
  env: NodeJS.ProcessEnv = process.env,
  gate: ProviderGateConfig = providerGateConfig(env),
) {
  assertLeadDatabaseEnabled(env);
  const record = await requireStore(store).getById(opts.businessId, {
    normalizedName: opts.normalizedName,
  });
  if (!record || record.status === 'closed') {
    throw new LeadDatabaseError(404, 'LEAD_NOT_FOUND', 'Lead business not found.');
  }
  if (await isSuppressed(db, opts.workspaceId, record)) {
    throw new LeadDatabaseError(403, 'SUPPRESSED', 'This lead is suppressed. No charge was made.');
  }
  const credits = UNLOCK_CREDIT_COST[opts.kind];
  const { balance } = await getCredits(db, opts.workspaceId, env);
  const free = freeContactFor(record, opts.kind);
  const routeKind = free
    ? free.contact?.emailKind === 'owner'
      ? 'owner'
      : free.contact
        ? 'unknown'
        : 'generic'
    : null;
  return {
    businessId: opts.businessId,
    kind: opts.kind,
    credits,
    balance,
    balanceAfter: balance - credits,
    affordable: balance >= credits,
    routeAvailable: Boolean(free),
    routeKind,
    // Paid enrichment is mocked/blocked by default; a route-less unlock
    // cannot be bought until Jack approves a provider + budget cap.
    paidBlockedReason: free ? null : gate.mockEnabled ? null : paidBlockReason(gate, 0, PAID_LOOKUP_EST_CENTS) ?? 'NO_PROVIDER_IMPLEMENTED',
    refundTerms:
      'If the unlocked contact hard-bounces or turns out to be mislabeled, the credit is refunded automatically.',
  };
}

// ── Suppression (global + workspace + existing email suppression) ───────────

export async function isSuppressed(
  db: any,
  workspaceId: string,
  r: LeadBusinessRecord,
): Promise<boolean> {
  const checks: Array<{ kind: string; value: string }> = [
    { kind: 'business', value: r.id },
  ];
  const domain = r.domainNormalized ?? normalizeDomain(r.website);
  if (domain) checks.push({ kind: 'domain', value: domain });
  const emails = [r.genericEmail, ...r.contacts.map((c) => c.email)]
    .map(normalizeEmail)
    .filter(Boolean) as string[];
  for (const e of emails) checks.push({ kind: 'email', value: e });
  const phones = [r.mainPhone, ...r.contacts.map((c) => c.phone)]
    .map(normalizePhone)
    .filter(Boolean) as string[];
  for (const p of phones) checks.push({ kind: 'phone', value: p });

  const hashes = checks.map((c) => suppressionHash(c.kind, c.value));
  const hit = await db.leadSuppression.findFirst({
    where: {
      valueHash: { in: hashes },
      OR: [{ workspaceId: null }, { workspaceId }],
    },
  });
  if (hit) return true;
  // Existing workspace email suppression (email-marketing) also binds leads.
  if (emails.length && db.suppressionEntry?.findFirst) {
    const emailHit = await db.suppressionEntry.findFirst({
      where: { workspaceId, email: { in: emails } },
    });
    if (emailHit) return true;
  }
  return false;
}

export async function addSuppression(
  db: any,
  opts: {
    workspaceId: string | null; // null = global (platform-admin route only)
    kind: string;
    value: string;
    reason?: string;
    source?: string;
  },
  env: NodeJS.ProcessEnv = process.env,
) {
  assertLeadDatabaseEnabled(env);
  const kind = opts.kind;
  if (!['email', 'domain', 'phone', 'business'].includes(kind)) {
    throw new LeadDatabaseError(400, 'INVALID_SUPPRESSION_KIND', `Unknown kind: ${kind}`);
  }
  const normalized =
    kind === 'email'
      ? normalizeEmail(opts.value)
      : kind === 'phone'
        ? normalizePhone(opts.value)
        : kind === 'domain'
          ? normalizeDomain(opts.value)
          : String(opts.value ?? '').trim() || null;
  if (!normalized) throw new LeadDatabaseError(400, 'INVALID_SUPPRESSION_VALUE', 'Invalid value.');
  const valueHash = suppressionHash(kind, normalized);
  const existing = await db.leadSuppression.findFirst({
    where: { workspaceId: opts.workspaceId, kind, valueHash },
  });
  if (existing) return existing;
  return db.leadSuppression.create({
    data: {
      workspaceId: opts.workspaceId,
      kind,
      valueHash,
      reason: opts.reason ?? 'opt_out',
      source: opts.source ?? null,
    },
  });
}

// ── Credits wallet + ledger ─────────────────────────────────────────────────

export async function getCredits(db: any, workspaceId: string, env = process.env) {
  assertLeadDatabaseEnabled(env);
  const wallet = await db.leadCreditWallet.findFirst({ where: { workspaceId } });
  const ledger = await db.leadCreditLedger.findMany({
    where: { workspaceId },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  return { balance: wallet?.balance ?? 0, ledger };
}

/** Grant credits (plan/beta/admin). Idempotent on idempotencyKey. */
export async function grantCredits(
  db: any,
  workspaceId: string,
  amount: number,
  reason: string,
  idempotencyKey: string,
  env: NodeJS.ProcessEnv = process.env,
) {
  assertLeadDatabaseEnabled(env);
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new LeadDatabaseError(400, 'INVALID_AMOUNT', 'Amount must be a positive integer.');
  }
  return db.$transaction(async (tx: any) => {
    const prior = await tx.leadCreditLedger.findFirst({ where: { idempotencyKey } });
    if (prior) return { balance: prior.balanceAfter, ledger: prior, replayed: true };
    const wallet =
      (await tx.leadCreditWallet.findFirst({ where: { workspaceId } })) ??
      (await tx.leadCreditWallet.create({ data: { workspaceId, balance: 0 } }));
    const balanceAfter = wallet.balance + amount;
    await tx.leadCreditWallet.update({ where: { id: wallet.id }, data: { balance: balanceAfter } });
    const ledger = await tx.leadCreditLedger.create({
      data: { workspaceId, delta: amount, reason, idempotencyKey, balanceAfter },
    });
    return { balance: balanceAfter, ledger, replayed: false };
  });
}

async function spentCentsThisMonth(db: any, now = new Date()): Promise<number> {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const runs = await db.leadProviderRun.findMany({
    where: { paid: true, blocked: false, createdAt: { gte: start } },
    select: { costCentsEst: true },
  });
  return runs.reduce((sum: number, r: any) => sum + (r.costCentsEst ?? 0), 0);
}

// ── Unlock ──────────────────────────────────────────────────────────────────

function freeContactFor(r: LeadBusinessRecord, kind: 'email' | 'mobile') {
  if (kind === 'mobile') {
    // Mainline is never relabeled mobile.
    const c = r.contacts.find((x) => x.phone && x.phoneKind === 'mobile');
    return c ? { contact: c, email: c.email ?? null, phone: c.phone } : null;
  }
  const owner = r.contacts.find((x) => x.email && x.emailKind === 'owner');
  if (owner) return { contact: owner, email: owner.email, phone: owner.phone ?? null };
  const any = r.contacts.find((x) => x.email);
  if (any) return { contact: any, email: any.email, phone: any.phone ?? null };
  if (r.genericEmail) return { contact: null, email: r.genericEmail, phone: r.mainPhone ?? null };
  return null;
}

function snapshotFor(r: LeadBusinessRecord, found: any, methodOverride?: string) {
  const c = found.contact;
  return {
    businessId: r.id,
    businessName: r.name,
    domain: r.domainNormalized ?? normalizeDomain(r.website),
    email: found.email ?? null,
    phone: found.phone ?? null,
    fullName: c?.fullName ?? found.fullName ?? null,
    role: c?.role ?? found.role ?? null,
    emailKind: c?.emailKind ?? (found.email ? 'generic' : null),
    phoneKind: c?.phoneKind ?? null,
    method: methodOverride ?? c?.method ?? 'published',
    verificationStatus: c?.verificationStatus ?? found.verificationStatus ?? 'unverified',
    confidence: c?.confidence ?? null,
    source: c?.source ?? (methodOverride === 'mock' ? 'mock' : 'lead-index'),
    evidenceUrl: c?.evidenceUrl ?? null,
    observedAt: c?.observedAt ?? null,
    provenance: r.sources,
  };
}

export async function unlockLead(
  db: any,
  store: LeadIndexStore | null,
  opts: {
    workspaceId: string;
    userId?: string;
    businessId: string;
    kind: 'email' | 'mobile';
    idempotencyKey: string;
    normalizedName?: string | null;
  },
  env: NodeJS.ProcessEnv = process.env,
  gate: ProviderGateConfig = providerGateConfig(env),
) {
  assertLeadDatabaseEnabled(env);
  if (!opts.idempotencyKey) {
    throw new LeadDatabaseError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'idempotencyKey is required.');
  }
  const record = await requireStore(store).getById(opts.businessId, {
    normalizedName: opts.normalizedName,
  });
  if (!record || record.status === 'closed') {
    throw new LeadDatabaseError(404, 'LEAD_NOT_FOUND', 'Lead business not found.');
  }
  if (await isSuppressed(db, opts.workspaceId, record)) {
    throw new LeadDatabaseError(403, 'SUPPRESSED', 'This lead is suppressed. No charge was made.');
  }
  const existing = await db.leadUnlock.findFirst({
    where: { workspaceId: opts.workspaceId, businessId: opts.businessId, unlockKind: opts.kind },
  });
  if (existing?.status === 'active') {
    return { unlock: existing, snapshot: safeParse(existing.snapshotJson), charged: 0, replayed: true };
  }

  const cost = UNLOCK_CREDIT_COST[opts.kind];
  const free = freeContactFor(record, opts.kind);

  // Paid/mock path decision BEFORE any charge.
  let useMock = false;
  if (!free) {
    if (gate.mockEnabled) {
      useMock = true;
    } else {
      const spent = await spentCentsThisMonth(db);
      const reason = paidBlockReason(gate, spent, PAID_LOOKUP_EST_CENTS);
      await db.leadProviderRun.create({
        data: {
          workspaceId: opts.workspaceId,
          provider: 'paid-waterfall',
          paid: true,
          fieldRequested: opts.kind,
          found: false,
          blocked: true,
          blockReason: reason ?? 'NO_PROVIDER_IMPLEMENTED',
          costCentsEst: 0,
        },
      });
      if (reason) {
        throw new LeadDatabaseError(
          403,
          'PROVIDER_BLOCKED',
          `Paid lead enrichment is blocked (${reason}). No charge was made.`,
        );
      }
      // Gate passed but the MVP wires up NO real paid provider.
      throw new LeadDatabaseError(
        503,
        'PROVIDER_UNAVAILABLE',
        'No paid enrichment provider is configured. No charge was made.',
      );
    }
  }

  // Debit + unlock row in one transaction; balance can never go negative.
  const unlock = await db.$transaction(async (tx: any) => {
    const raced = await tx.leadUnlock.findFirst({
      where: { workspaceId: opts.workspaceId, businessId: opts.businessId, unlockKind: opts.kind },
    });
    if (raced?.status === 'active') return raced;
    const wallet =
      (await tx.leadCreditWallet.findFirst({ where: { workspaceId: opts.workspaceId } })) ??
      (await tx.leadCreditWallet.create({ data: { workspaceId: opts.workspaceId, balance: 0 } }));
    if (wallet.balance < cost) {
      throw new LeadDatabaseError(
        402,
        'INSUFFICIENT_CREDITS',
        `Unlock needs ${cost} credits; balance is ${wallet.balance}. No charge was made.`,
      );
    }
    const balanceAfter = wallet.balance - cost;
    await tx.leadCreditWallet.update({ where: { id: wallet.id }, data: { balance: balanceAfter } });
    const created = raced
      ? await tx.leadUnlock.update({
          where: { id: raced.id },
          data: {
            status: free ? 'active' : 'pending',
            creditsCharged: cost,
            idempotencyKey: opts.idempotencyKey,
            snapshotJson: free ? JSON.stringify(snapshotFor(record, free)) : null,
            unlockedBy: opts.userId ?? null,
          },
        })
      : await tx.leadUnlock.create({
          data: {
            workspaceId: opts.workspaceId,
            businessId: opts.businessId,
            unlockKind: opts.kind,
            status: free ? 'active' : 'pending',
            creditsCharged: cost,
            idempotencyKey: opts.idempotencyKey,
            snapshotJson: free ? JSON.stringify(snapshotFor(record, free)) : null,
            unlockedBy: opts.userId ?? null,
          },
        });
    await tx.leadCreditLedger.create({
      data: {
        workspaceId: opts.workspaceId,
        delta: -cost,
        reason: 'unlock',
        unlockId: created.id,
        idempotencyKey: `unlock:${opts.idempotencyKey}`,
        balanceAfter,
      },
    });
    return created;
  });

  if (free) {
    return { unlock, snapshot: safeParse(unlock.snapshotJson), charged: cost, replayed: false };
  }

  // Mock provider ($0): miss => automatic refund; hit => labeled mock snapshot.
  const result = await new MockLeadProvider().lookup(record, opts.kind);
  await db.leadProviderRun.create({
    data: {
      workspaceId: opts.workspaceId,
      unlockId: unlock.id,
      provider: 'mock',
      paid: false,
      fieldRequested: opts.kind,
      found: result.found,
      blocked: false,
      costCentsEst: 0,
    },
  });
  if (!result.found) {
    const refunded = await db.$transaction(async (tx: any) => {
      const wallet = await tx.leadCreditWallet.findFirst({
        where: { workspaceId: opts.workspaceId },
      });
      const balanceAfter = (wallet?.balance ?? 0) + cost;
      if (wallet) {
        await tx.leadCreditWallet.update({ where: { id: wallet.id }, data: { balance: balanceAfter } });
      }
      await tx.leadCreditLedger.create({
        data: {
          workspaceId: opts.workspaceId,
          delta: cost,
          reason: 'refund',
          unlockId: unlock.id,
          idempotencyKey: `refund:${opts.idempotencyKey}`,
          balanceAfter,
        },
      });
      return tx.leadUnlock.update({
        where: { id: unlock.id },
        data: { status: 'refunded', creditsCharged: 0 },
      });
    });
    return { unlock: refunded, snapshot: null, charged: 0, refunded: true, replayed: false };
  }
  const snapshot = snapshotFor(
    record,
    { contact: null, email: result.email ?? null, phone: result.phone ?? null, ...result },
    'mock',
  );
  const active = await db.leadUnlock.update({
    where: { id: unlock.id },
    data: { status: 'active', snapshotJson: JSON.stringify(snapshot) },
  });
  return { unlock: active, snapshot, charged: cost, replayed: false };
}

// ── Save to CRM (dedupe by email/phone + company name/domain, ws-scoped) ───

export async function saveUnlockToCrm(
  db: any,
  store: LeadIndexStore | null,
  opts: { workspaceId: string; unlockId: string },
  env: NodeJS.ProcessEnv = process.env,
) {
  assertLeadDatabaseEnabled(env);
  const unlock = await db.leadUnlock.findFirst({
    where: { id: opts.unlockId, workspaceId: opts.workspaceId },
  });
  if (!unlock) throw new LeadDatabaseError(404, 'UNLOCK_NOT_FOUND', 'Unlock not found.');
  if (unlock.status !== 'active') {
    throw new LeadDatabaseError(409, 'UNLOCK_NOT_ACTIVE', `Unlock is ${unlock.status}.`);
  }
  const snapForHint = safeParse(unlock.snapshotJson) ?? {};
  let record: LeadBusinessRecord | null = null;
  try {
    record = await requireStore(store).getById(unlock.businessId, {
      normalizedName: normalizeBusinessName(snapForHint.businessName),
    });
  } catch {
    record = null; // snapshot still carries everything save needs
  }
  if (record && (await isSuppressed(db, opts.workspaceId, record))) {
    throw new LeadDatabaseError(403, 'SUPPRESSED', 'This lead is suppressed.');
  }
  const snap = safeParse(unlock.snapshotJson) ?? {};
  const email = normalizeEmail(snap.email);
  const phone = normalizePhone(snap.phone);

  // Company: match by name in this workspace, else create.
  const businessName = snap.businessName ?? record?.name ?? 'Lead business';
  let company =
    unlock.companyId
      ? await db.company.findFirst({ where: { id: unlock.companyId, workspaceId: opts.workspaceId } })
      : null;
  if (!company) {
    company = await db.company.findFirst({
      where: { workspaceId: opts.workspaceId, name: businessName },
    });
  }
  if (!company) {
    company = await db.company.create({
      data: {
        workspaceId: opts.workspaceId,
        name: businessName,
        website: record?.website ?? (snap.domain ? `https://${snap.domain}` : null),
        industry: record?.trade ?? null,
        location: [record?.city, record?.state].filter(Boolean).join(', ') || null,
      },
    });
  }

  // Contact: match by normalized email, then phone, in this workspace only.
  let contact = null;
  if (unlock.contactId) {
    contact = await db.contact.findFirst({
      where: { id: unlock.contactId, workspaceId: opts.workspaceId },
    });
  }
  if (!contact && email) {
    const candidates = await db.contact.findMany({
      where: { workspaceId: opts.workspaceId, email: { not: null } },
    });
    contact = candidates.find((c: any) => normalizeEmail(c.email) === email) ?? null;
  }
  if (!contact && phone) {
    const candidates = await db.contact.findMany({
      where: { workspaceId: opts.workspaceId, phone: { not: null } },
    });
    contact = candidates.find((c: any) => normalizePhone(c.phone) === phone) ?? null;
  }
  let created = false;
  if (!contact) {
    const [firstName, ...rest] = String(snap.fullName ?? businessName).split(/\s+/);
    contact = await db.contact.create({
      data: {
        workspaceId: opts.workspaceId,
        companyId: company.id,
        firstName: firstName || businessName,
        lastName: rest.join(' ') || '',
        email: snap.email ?? null,
        phone: snap.phone ?? null,
        title: snap.role && snap.role !== 'unknown' ? snap.role : null,
        source: 'lead-database',
        tagsJson: JSON.stringify(['lead-database']),
      },
    });
    created = true;
  } else if (!contact.companyId) {
    contact = await db.contact.update({
      where: { id: contact.id },
      data: { companyId: company.id },
    });
  }
  const updated = await db.leadUnlock.update({
    where: { id: unlock.id },
    data: { contactId: contact.id, companyId: company.id },
  });
  return { unlock: updated, contact, company, created };
}

function safeParse(v: unknown): any {
  if (!v) return null;
  if (typeof v === 'object') return v;
  try {
    return JSON.parse(String(v));
  } catch {
    return null;
  }
}
