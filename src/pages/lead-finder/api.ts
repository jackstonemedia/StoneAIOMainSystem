/**
 * Lead Finder API client — the only file that talks to Stream 2's API.
 *
 * Aligned 2026-12-29 to the routes Stream 2 actually landed in this
 * worktree (api/routes/lead-database.routes.ts, mount note:
 * /api/lead-database; fail-closed 410 LEAD_DATABASE_DISABLED until
 * LEAD_DATABASE_ENABLED=true). Gaps vs the blueprint, handled here so
 * the UI stays honest — see CONTRACT.md:
 * - No preview endpoint: preview is synthesized from the search row
 *   (owner name / route method / verification are withheld pre-unlock
 *   by the API, and the UI says so instead of inventing them).
 * - No quote endpoint: quote mirrors UNLOCK_CREDIT_COST (email 1,
 *   mobile 8 total) + live balance; the server charge is authoritative.
 * - No report endpoint: report() throws an honest unavailable error.
 * - Search is limit/offset (cursor here = offset) and radiusMi needs
 *   lat/lng, so radius is not sent (no geocoding yet); hasWebsite /
 *   hasEmail / ownerIdentified filters apply to the returned page.
 * Error body: { error: message, code }.
 *
 * Uses fetch + getStoredToken instead of apiFetch/apiClient because
 * those normalize errors down to a message string and drop the code.
 */
import { getStoredToken } from '../../lib/apiClient';
import { getSelectedWorkspaceId, WORKSPACE_HEADER } from '../../lib/workspaceSelection';
import {
  LeadFinderError,
  LEAD_ERROR_COPY,
  type LeadBusinessPreview,
  type LeadBusinessSummary,
  type LeadContactRoute,
  type LeadCredits,
  type LeadFinderErrorCode,
  type LeadSaveResult,
  type LeadSearchParams,
  type LeadSearchResult,
  type LeadUnlockQuote,
  type LeadUnlockResult,
  type UnlockField,
} from './types';

export interface LeadFinderClient {
  search(params: LeadSearchParams): Promise<LeadSearchResult>;
  preview(business: LeadBusinessSummary): Promise<LeadBusinessPreview>;
  quote(businessId: string, fields: UnlockField[]): Promise<LeadUnlockQuote>;
  unlock(businessId: string, fields: UnlockField[], quoteId: string): Promise<LeadUnlockResult>;
  save(unlockId: string, createDeal: boolean): Promise<LeadSaveResult>;
  credits(): Promise<LeadCredits>;
  suppress(business: LeadBusinessSummary): Promise<void>;
  report(businessId: string, reason: 'wrong' | 'closed' | 'opt_out'): Promise<void>;
}

const BASE = '/api/lead-database';
/** Mirrors UNLOCK_CREDIT_COST in lead-database.service.ts (server wins). */
const UNLOCK_COST: Record<UnlockField, number> = { email: 1, mobile: 8 };
const REFUND_TERMS =
  'If the unlocked contact hard-bounces or turns out to be mislabeled, the credit is refunded automatically.';
const PAGE_SIZE = 25;

const CODE_MAP: Record<string, LeadFinderErrorCode> = {
  INSUFFICIENT_CREDITS: 'INSUFFICIENT_CREDITS',
  SUPPRESSED: 'SUPPRESSED',
  PROVIDER_UNAVAILABLE: 'PROVIDER_UNAVAILABLE',
  PROVIDER_BLOCKED: 'PROVIDER_UNAVAILABLE',
  LEAD_DATABASE_DISABLED: 'UNAVAILABLE',
  LEAD_INDEX_UNAVAILABLE: 'UNAVAILABLE',
};

function toError(status: number, body: any): LeadFinderError {
  const rawCode = typeof body?.code === 'string' ? body.code : null;
  const message = typeof body?.error === 'string' ? body.error : null;
  const mapped = rawCode ? CODE_MAP[rawCode] : undefined;
  if (mapped) {
    return new LeadFinderError(mapped, message || LEAD_ERROR_COPY[mapped], status);
  }
  if (status === 404 || status === 410 || status === 501) {
    return new LeadFinderError('UNAVAILABLE', message || LEAD_ERROR_COPY.UNAVAILABLE, status);
  }
  return new LeadFinderError(
    'UNKNOWN',
    message || `Request failed (${status}). Nothing was charged.`,
    status,
  );
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const workspaceId = getSelectedWorkspaceId();
  if (workspaceId) headers[WORKSPACE_HEADER] = workspaceId;
  const token = await getStoredToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(path, { ...init, headers });
  } catch {
    throw new LeadFinderError('UNAVAILABLE', LEAD_ERROR_COPY.UNAVAILABLE);
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) throw toError(response.status, body);
  return body as T;
}

/** Map Stream 2's previewBusiness row onto the UI summary shape. */
function normalizeSummary(raw: any): LeadBusinessSummary {
  const provenance = Array.isArray(raw?.provenance) ? raw.provenance : [];
  return {
    id: String(raw?.id ?? ''),
    name: String(raw?.name ?? 'Unnamed business'),
    trade: raw?.trade ?? null,
    city: raw?.city ?? null,
    state: raw?.state ?? null,
    zip: raw?.postalCode ?? raw?.zip ?? null,
    distanceMi: typeof raw?.distanceMi === 'number' ? raw.distanceMi : null,
    websiteDomain: raw?.domain ?? null,
    mainlinePhone: raw?.mainPhoneMasked ?? null,
    ownerIdentified: Boolean(raw?.ownerIdentified),
    ownerRole: raw?.ownerRole ?? null,
    routeMethod: null,
    routeVerification: null,
    hasContactRoute: Boolean(raw?.hasOwnerEmail || raw?.hasGenericEmail),
    hasMobile: Boolean(raw?.hasMobile),
    unlockedEmail: Boolean(raw?.unlockedEmail),
    unlockedMobile: Boolean(raw?.unlockedMobile),
    alreadyInCrm: false,
    crmContactId: null,
    suppressed: Boolean(raw?.suppressed),
    unlockId: null,
    savedToCrm: false,
    sourceName: provenance[0]?.source ?? null,
    lastSeenAt: raw?.lastSeenAt ?? provenance[0]?.retrievedAt ?? null,
    signals: Array.isArray(raw?.categories) ? raw.categories.map(String) : [],
  };
}

function snapshotRoutes(snapshot: any): LeadContactRoute[] {
  if (!snapshot) return [];
  const routes: LeadContactRoute[] = [];
  const method = ['published', 'inferred', 'licensed', 'claimed'].includes(snapshot.method)
    ? snapshot.method
    : null;
  const verification = ['verified', 'risky', 'catch_all', 'unverified', 'invalid'].includes(
    snapshot.verificationStatus,
  )
    ? snapshot.verificationStatus
    : null;
  if (snapshot.email) {
    routes.push({
      kind: snapshot.emailKind === 'generic' ? 'generic_email' : 'owner_email',
      displayValue: snapshot.email,
      unlocked: true,
      method,
      verification,
      sourceName: snapshot.source ?? null,
      observedAt: snapshot.observedAt ?? null,
    });
  }
  if (snapshot.phone) {
    routes.push({
      kind: snapshot.phoneKind === 'mobile' ? 'mobile' : 'mainline',
      displayValue: snapshot.phone,
      unlocked: true,
      method,
      verification,
      sourceName: snapshot.source ?? null,
      observedAt: snapshot.observedAt ?? null,
    });
  }
  return routes;
}

export const leadFinderApi: LeadFinderClient = {
  async search(params) {
    const qs = new URLSearchParams();
    if (params.trade) qs.set('trade', params.trade);
    if (params.city) qs.set('city', params.city);
    if (params.state) qs.set('state', params.state);
    if (params.zip) qs.set('zip', params.zip);
    // radiusMi intentionally not sent: the API requires lat/lng and no
    // geocoding exists yet (RADIUS_NEEDS_CENTER). See CONTRACT.md.
    qs.set('limit', String(PAGE_SIZE));
    qs.set('offset', params.cursor ?? '0');
    const raw: any = await request(`${BASE}/search?${qs.toString()}`);
    let businesses = (raw?.results ?? []).map(normalizeSummary);
    // Filters the API does not support yet — applied to this page only.
    if (params.hasWebsite) businesses = businesses.filter((b) => b.websiteDomain);
    if (params.hasEmail) businesses = businesses.filter((b) => b.hasContactRoute);
    if (params.ownerIdentified) businesses = businesses.filter((b) => b.ownerIdentified);
    const total = typeof raw?.total === 'number' ? raw.total : businesses.length;
    const offset = Number(params.cursor ?? '0') || 0;
    return {
      businesses,
      total,
      nextCursor: offset + PAGE_SIZE < total ? String(offset + PAGE_SIZE) : null,
    };
  },

  async preview(business) {
    // No preview endpoint yet — synthesize from the search row, honestly.
    const routes: LeadContactRoute[] = [];
    if (business.hasContactRoute) {
      routes.push({
        kind: 'owner_email',
        displayValue: business.websiteDomain ? `••••@${business.websiteDomain}` : 'Email on file',
        unlocked: Boolean(business.unlockedEmail),
        method: null,
        verification: null,
        sourceName: business.sourceName,
        observedAt: business.lastSeenAt,
      });
    }
    const unlockableFields: UnlockField[] = [];
    if (business.hasContactRoute && !business.unlockedEmail) unlockableFields.push('email');
    if (business.hasMobile && !business.unlockedMobile) unlockableFields.push('mobile');
    return {
      business,
      addressLine: null,
      owner: business.ownerIdentified
        ? {
            name: null,
            role: business.ownerRole ?? 'owner',
            confidence: null,
            evidenceUrl: null,
            method: null,
            observedAt: business.lastSeenAt,
          }
        : null,
      routes,
      // Server accepts mobile unlocks when a verified mobile is on file;
      // the field only renders when hasMobile, never as a guess.
      mobileUnlockEnabled: Boolean(business.hasMobile),
      unlockableFields,
    };
  },

  async quote(businessId, fields) {
    const credits = fields.includes('mobile') ? UNLOCK_COST.mobile : UNLOCK_COST.email;
    const { balance } = await leadFinderApi.credits();
    if (credits > balance) {
      throw new LeadFinderError(
        'INSUFFICIENT_CREDITS',
        `Unlock needs ${credits} credits; balance is ${balance}. No charge was made.`,
      );
    }
    return {
      quoteId: `client-quote:${businessId}`,
      businessId,
      fields,
      credits,
      balanceAfter: balance - credits,
      refundTerms: REFUND_TERMS,
      expiresAt: null,
    };
  },

  async unlock(businessId, fields, quoteId) {
    const kind: UnlockField = fields.includes('mobile') ? 'mobile' : 'email';
    const raw: any = await request(`${BASE}/unlocks`, {
      method: 'POST',
      body: JSON.stringify({
        businessId,
        kind,
        idempotencyKey: `lead-unlock:${businessId}:${kind}:${quoteId}`,
      }),
    });
    const { balance } = await leadFinderApi.credits().catch(() => ({ balance: 0 }));
    return {
      unlockId: String(raw?.unlock?.id ?? ''),
      businessId,
      creditsCharged: typeof raw?.charged === 'number' ? raw.charged : 0,
      balanceAfter: balance,
      routes: snapshotRoutes(raw?.snapshot),
      alreadyUnlocked: Boolean(raw?.replayed),
    };
  },

  async save(unlockId) {
    // createDeal is not supported by the API yet (no deal creation in
    // saveUnlockToCrm); the checkbox is hidden in real mode via CONTRACT.
    const raw: any = await request(`${BASE}/unlocks/${encodeURIComponent(unlockId)}/save`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return {
      unlockId,
      contactId: raw?.contact?.id ?? null,
      companyId: raw?.company?.id ?? null,
      dealId: null,
      matchedExisting: raw?.created === false,
    };
  },

  async credits() {
    const raw: any = await request(`${BASE}/credits`);
    return {
      balance: typeof raw?.balance === 'number' ? raw.balance : 0,
      allowanceResetsAt: null,
      mobileUnlocksRemaining: null,
      topupEnabled: false,
    };
  },

  async suppress(business) {
    await request(`${BASE}/suppression`, {
      method: 'POST',
      body: JSON.stringify({ kind: 'business', value: business.id, reason: 'opt_out' }),
    });
  },

  async report() {
    throw new LeadFinderError(
      'UNKNOWN',
      'Reporting is not available yet — use "Suppress for my workspace" to block this business.',
    );
  },
};
