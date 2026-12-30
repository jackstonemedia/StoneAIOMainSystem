/**
 * Lead Finder API client — the only file that talks to Stream 2's API.
 *
 * Wired 2026-12-29 (step 3) to the real isolated file database via
 * /api/lead-database (fail-closed 410 until LEAD_DATABASE_ENABLED=true;
 * LEAD_INDEX_SQLITE_PATH points at the local 20M-row index):
 * - Search sends trade/city/state/ZIP/radius + hasWebsite/hasEmail/
 *   ownerIdentified; radius is centered server-side on the index's own
 *   businesses in that city/ZIP (no geocoding service, $0).
 * - Preview + quote are real endpoints; quote charges nothing and
 *   route-less paid unlocks stay mocked/blocked ($0 hard rule).
 * - No report endpoint: report() throws an honest unavailable error.
 * - Search is limit/offset (cursor here = offset).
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
  quote(businessId: string, fields: UnlockField[], normalizedName?: string | null): Promise<LeadUnlockQuote>;
  unlock(businessId: string, fields: UnlockField[], quoteId: string, normalizedName?: string | null): Promise<LeadUnlockResult>;
  save(unlockId: string, createDeal: boolean): Promise<LeadSaveResult>;
  credits(): Promise<LeadCredits>;
  suppress(business: LeadBusinessSummary): Promise<void>;
  report(businessId: string, reason: 'wrong' | 'closed' | 'opt_out'): Promise<void>;
}

const BASE = '/api/lead-database';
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
    hasContactRoute: Boolean(raw?.hasContactRoute || raw?.hasOwnerEmail || raw?.hasGenericEmail),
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
    addressLine: raw?.addressLine1 ?? null,
    confidence: typeof raw?.confidence === 'number' ? raw.confidence : null,
    qualityTier: raw?.qualityTier ?? null,
    release: raw?.release ?? null,
    contactRouteKind: raw?.contactRouteKind ?? null,
    normalizedName: raw?.normalizedName ?? null,
    provenance: provenance.map((x: any) => ({
      source: String(x?.source ?? ''),
      licenseBasis: x?.licenseBasis ?? null,
      retrievedAt: x?.retrievedAt ?? null,
    })),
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
      // Only an established owner route is labeled owner; generic and
      // unknown-kind published emails are business email.
      kind: snapshot.emailKind === 'owner' ? 'owner_email' : 'generic_email',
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
    // Radius searches around the city/ZIP (server centers it on the
    // index itself). Without a place there is nothing to center on.
    if (params.radiusMi && (params.city || params.zip)) {
      qs.set('radiusMi', String(params.radiusMi));
    }
    if (params.hasWebsite) qs.set('hasWebsite', 'true');
    if (params.hasEmail) qs.set('hasEmail', 'true');
    if (params.ownerIdentified) qs.set('ownerIdentified', 'true');
    qs.set('limit', String(PAGE_SIZE));
    qs.set('offset', params.cursor ?? '0');
    const raw: any = await request(`${BASE}/search?${qs.toString()}`);
    const businesses = (raw?.results ?? []).map(normalizeSummary);
    const total = typeof raw?.total === 'number' ? raw.total : businesses.length;
    const offset = Number(params.cursor ?? '0') || 0;
    return {
      businesses,
      total,
      nextCursor: offset + PAGE_SIZE < total ? String(offset + PAGE_SIZE) : null,
    };
  },

  async preview(business) {
    const hint = business.normalizedName
      ? `?name=${encodeURIComponent(business.normalizedName)}`
      : '';
    const raw: any = await request(
      `${BASE}/businesses/${encodeURIComponent(business.id)}/preview${hint}`,
    );
    const summary = normalizeSummary(raw);
    const routes: LeadContactRoute[] = [];
    if (summary.hasContactRoute) {
      routes.push({
        kind: summary.contactRouteKind === 'owner' ? 'owner_email' : 'generic_email',
        displayValue: summary.websiteDomain
          ? `••••@${summary.websiteDomain}`
          : 'Business email on file',
        unlocked: Boolean(summary.unlockedEmail),
        method: 'published',
        verification: 'unverified',
        sourceName: summary.sourceName,
        observedAt: summary.lastSeenAt,
      });
    }
    const unlockableFields: UnlockField[] = [];
    if (summary.hasContactRoute && !summary.unlockedEmail) unlockableFields.push('email');
    if (summary.hasMobile && !summary.unlockedMobile) unlockableFields.push('mobile');
    return {
      business: summary,
      addressLine:
        [summary.addressLine, [summary.city, summary.state].filter(Boolean).join(', '), summary.zip]
          .filter(Boolean)
          .join(' · ') || null,
      owner: summary.ownerIdentified
        ? {
            name: null,
            role: summary.ownerRole ?? 'owner',
            confidence: null,
            evidenceUrl: null,
            method: null,
            observedAt: summary.lastSeenAt,
          }
        : null,
      routes,
      mobileUnlockEnabled: Boolean(summary.hasMobile),
      unlockableFields,
    };
  },

  async quote(businessId, fields, normalizedName) {
    const kind: UnlockField = fields.includes('mobile') ? 'mobile' : 'email';
    const raw: any = await request(`${BASE}/unlocks/quote`, {
      method: 'POST',
      body: JSON.stringify({ businessId, kind, normalizedName: normalizedName ?? null }),
    });
    if (raw?.paidBlockedReason) {
      throw new LeadFinderError(
        'PROVIDER_UNAVAILABLE',
        'No published contact route is on file for this business, and paid enrichment is turned off. Nothing was charged.',
      );
    }
    if (!raw?.affordable) {
      throw new LeadFinderError(
        'INSUFFICIENT_CREDITS',
        `Unlock needs ${raw?.credits} credits; balance is ${raw?.balance}. No charge was made.`,
      );
    }
    return {
      quoteId: `server-quote:${businessId}:${kind}`,
      businessId,
      fields,
      credits: raw.credits,
      balanceAfter: raw.balanceAfter,
      refundTerms: raw.refundTerms ?? REFUND_TERMS,
      expiresAt: null,
      routeKind: raw.routeKind ?? null,
      paidBlockedReason: raw.paidBlockedReason ?? null,
    };
  },

  async unlock(businessId, fields, quoteId, normalizedName) {
    const kind: UnlockField = fields.includes('mobile') ? 'mobile' : 'email';
    const raw: any = await request(`${BASE}/unlocks`, {
      method: 'POST',
      body: JSON.stringify({
        businessId,
        kind,
        normalizedName: normalizedName ?? null,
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
