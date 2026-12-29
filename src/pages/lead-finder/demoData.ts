/**
 * FICTIONAL demo data — dev only.
 *
 * Used only when VITE_LEAD_FINDER_DEMO_DATA=true in a dev build (see
 * featureFlag.ts; production builds can never reach this). Every
 * business, person, phone (555 numbers), and domain (example.com) here
 * is invented for UI screenshots and interaction testing. The page
 * shows a permanent "Demo data" banner whenever this client is active,
 * so these numbers can never be mistaken for real index counts.
 */
import type { LeadFinderClient } from './api';
import {
  LeadFinderError,
  LEAD_ERROR_COPY,
  type LeadBusinessPreview,
  type LeadBusinessSummary,
  type LeadContactRoute,
} from './types';

interface DemoBusiness {
  summary: LeadBusinessSummary;
  addressLine: string;
  owner: LeadBusinessPreview['owner'];
  routes: LeadContactRoute[];
  unlockedRoutes: LeadContactRoute[];
}

const REFUND_TERMS =
  'If the unlocked email hard-bounces or turns out to be mislabeled, the credit is refunded automatically.';

function route(partial: Partial<LeadContactRoute> & Pick<LeadContactRoute, 'kind' | 'displayValue' | 'method' | 'verification'>): LeadContactRoute {
  return { unlocked: false, sourceName: null, observedAt: null, ...partial };
}

const SEED: DemoBusiness[] = [
  {
    summary: {
      id: 'demo-1', name: 'Summit Painting Co.', trade: 'Painting', city: 'Newark', state: 'NJ', zip: '07102',
      distanceMi: 1.2, websiteDomain: 'summitpainting.example.com', mainlinePhone: '(555) 014-2201',
      ownerIdentified: true, routeMethod: 'published', routeVerification: 'verified',
      alreadyInCrm: false, crmContactId: null, suppressed: false, unlockId: null, savedToCrm: false,
      sourceName: 'Overture Places', lastSeenAt: '2026-12-20T00:00:00Z', signals: ['Licensed'],
    },
    addressLine: '418 Demo Ave, Newark, NJ 07102',
    owner: { name: 'Alex Demo', role: 'owner', confidence: 0.92, evidenceUrl: 'https://example.com/about', method: 'Business website (About page)', observedAt: '2026-12-18T00:00:00Z' },
    routes: [route({ kind: 'owner_email', displayValue: 'a•••@summitpainting.example.com', method: 'published', verification: 'verified', sourceName: 'Business website', observedAt: '2026-12-18T00:00:00Z' })],
    unlockedRoutes: [route({ kind: 'owner_email', displayValue: 'alex@summitpainting.example.com', method: 'published', verification: 'verified', sourceName: 'Business website', observedAt: '2026-12-18T00:00:00Z', unlocked: true })],
  },
  {
    summary: {
      id: 'demo-2', name: 'Harbor Fence & Deck', trade: 'Fence & deck', city: 'Newark', state: 'NJ', zip: '07105',
      distanceMi: 2.8, websiteDomain: 'harborfence.example.com', mainlinePhone: '(555) 014-8840',
      ownerIdentified: true, routeMethod: 'inferred', routeVerification: 'catch_all',
      alreadyInCrm: false, crmContactId: null, suppressed: false, unlockId: null, savedToCrm: false,
      sourceName: 'Overture Places', lastSeenAt: '2026-12-19T00:00:00Z', signals: [],
    },
    addressLine: '77 Sample St, Newark, NJ 07105',
    owner: { name: 'Jordan Sample', role: 'owner', confidence: 0.78, evidenceUrl: 'https://example.com/team', method: 'Business website (Team page)', observedAt: '2026-12-15T00:00:00Z' },
    routes: [route({ kind: 'owner_email', displayValue: 'j•••@harborfence.example.com', method: 'inferred', verification: 'catch_all', sourceName: 'Pattern inference + verification', observedAt: '2026-12-15T00:00:00Z' })],
    unlockedRoutes: [route({ kind: 'owner_email', displayValue: 'jordan@harborfence.example.com', method: 'inferred', verification: 'catch_all', sourceName: 'Pattern inference + verification', observedAt: '2026-12-15T00:00:00Z', unlocked: true })],
  },
  {
    summary: {
      id: 'demo-3', name: 'Brightline Flooring', trade: 'Flooring', city: 'Elizabeth', state: 'NJ', zip: '07201',
      distanceMi: 6.4, websiteDomain: 'brightlinefloors.example.com', mainlinePhone: '(555) 019-3317',
      ownerIdentified: false, routeMethod: 'published', routeVerification: 'verified',
      alreadyInCrm: false, crmContactId: null, suppressed: false, unlockId: null, savedToCrm: false,
      sourceName: 'Overture Places', lastSeenAt: '2026-12-21T00:00:00Z', signals: ['New license'],
    },
    addressLine: '1200 Placeholder Blvd, Elizabeth, NJ 07201',
    owner: null,
    routes: [route({ kind: 'generic_email', displayValue: 'i•••@brightlinefloors.example.com', method: 'published', verification: 'verified', sourceName: 'Business website', observedAt: '2026-12-21T00:00:00Z' })],
    unlockedRoutes: [route({ kind: 'generic_email', displayValue: 'info@brightlinefloors.example.com', method: 'published', verification: 'verified', sourceName: 'Business website', observedAt: '2026-12-21T00:00:00Z', unlocked: true })],
  },
  {
    summary: {
      id: 'demo-4', name: 'Northgate Painting', trade: 'Painting', city: 'Newark', state: 'NJ', zip: '07104',
      distanceMi: 3.1, websiteDomain: null, mainlinePhone: '(555) 011-9026',
      ownerIdentified: true, routeMethod: null, routeVerification: null,
      alreadyInCrm: true, crmContactId: 'demo-contact-4', suppressed: false, unlockId: null, savedToCrm: false,
      sourceName: 'License board', lastSeenAt: '2026-12-10T00:00:00Z', signals: ['Licensed'],
    },
    addressLine: '9 Fixture Way, Newark, NJ 07104',
    owner: { name: 'Sam Fixture', role: 'owner', confidence: 0.88, evidenceUrl: null, method: 'State license board', observedAt: '2026-12-10T00:00:00Z' },
    routes: [],
    unlockedRoutes: [],
  },
  {
    summary: {
      id: 'demo-5', name: 'Cedar & Stone Remodeling', trade: 'Remodeling', city: 'Jersey City', state: 'NJ', zip: '07304',
      distanceMi: 8.9, websiteDomain: 'cedarstone.example.com', mainlinePhone: '(555) 017-6642',
      ownerIdentified: true, routeMethod: 'licensed', routeVerification: 'verified',
      alreadyInCrm: false, crmContactId: null, suppressed: true, unlockId: null, savedToCrm: false,
      sourceName: 'Overture Places', lastSeenAt: '2026-12-12T00:00:00Z', signals: [],
    },
    addressLine: '250 Mockingbird Ln, Jersey City, NJ 07304',
    owner: { name: 'Riley Mock', role: 'owner', confidence: 0.9, evidenceUrl: 'https://example.com/about', method: 'Business website (About page)', observedAt: '2026-12-12T00:00:00Z' },
    routes: [route({ kind: 'owner_email', displayValue: 'r•••@cedarstone.example.com', method: 'licensed', verification: 'verified', sourceName: 'Licensed provider', observedAt: '2026-12-12T00:00:00Z' })],
    unlockedRoutes: [],
  },
  {
    summary: {
      id: 'demo-6', name: 'Fresh Coat Painters', trade: 'Painting', city: 'Newark', state: 'NJ', zip: '07103',
      distanceMi: 1.9, websiteDomain: 'freshcoat.example.com', mainlinePhone: '(555) 013-5519',
      ownerIdentified: true, routeMethod: 'published', routeVerification: 'verified',
      alreadyInCrm: false, crmContactId: null, suppressed: false, unlockId: 'demo-unlock-6', savedToCrm: true,
      sourceName: 'Overture Places', lastSeenAt: '2026-12-22T00:00:00Z', signals: ['Licensed', 'Hiring'],
    },
    addressLine: '63 Example Rd, Newark, NJ 07103',
    owner: { name: 'Casey Example', role: 'owner', confidence: 0.95, evidenceUrl: 'https://example.com/about', method: 'Business website (About page)', observedAt: '2026-12-22T00:00:00Z' },
    routes: [route({ kind: 'owner_email', displayValue: 'casey@freshcoat.example.com', method: 'published', verification: 'verified', sourceName: 'Business website', observedAt: '2026-12-22T00:00:00Z', unlocked: true })],
    unlockedRoutes: [route({ kind: 'owner_email', displayValue: 'casey@freshcoat.example.com', method: 'published', verification: 'verified', sourceName: 'Business website', observedAt: '2026-12-22T00:00:00Z', unlocked: true })],
  },
];

export function createDemoLeadFinderClient(): LeadFinderClient {
  // Deep copy so unlock/save mutations don't leak across mounts.
  const businesses: DemoBusiness[] = JSON.parse(JSON.stringify(SEED));
  let balance = 42;

  const find = (id: string) => {
    const found = businesses.find((b) => b.summary.id === id);
    if (!found) throw new LeadFinderError('UNKNOWN', 'Demo business not found.');
    return found;
  };
  const delay = () => new Promise((r) => setTimeout(r, 250));

  return {
    async search(params) {
      await delay();
      const trade = params.trade?.toLowerCase();
      const city = params.city?.toLowerCase();
      const results = businesses
        .map((b) => b.summary)
        .filter((s) => !trade || s.trade?.toLowerCase().includes(trade.replace(/s$/, '')))
        .filter((s) => !city || s.city?.toLowerCase().includes(city))
        .filter((s) => !params.zip || s.zip === params.zip)
        .filter((s) => !params.hasWebsite || s.websiteDomain)
        .filter((s) => !params.hasEmail || s.routeMethod)
        .filter((s) => !params.ownerIdentified || s.ownerIdentified)
        .filter((s) => !params.radiusMi || (s.distanceMi ?? 0) <= params.radiusMi);
      return { businesses: results, total: results.length, nextCursor: null };
    },
    async preview(business) {
      await delay();
      const b = find(business.id);
      return {
        business: b.summary,
        addressLine: b.addressLine,
        owner: b.owner,
        routes: b.routes,
        mobileUnlockEnabled: false,
        unlockableFields: b.routes.length > 0 && !b.summary.unlockId ? ['email'] : [],
      };
    },
    async quote(businessId, fields) {
      await delay();
      const b = find(businessId);
      if (b.summary.suppressed) throw new LeadFinderError('SUPPRESSED', LEAD_ERROR_COPY.SUPPRESSED);
      const credits = fields.includes('mobile') ? 8 : 1;
      if (credits > balance) throw new LeadFinderError('INSUFFICIENT_CREDITS', LEAD_ERROR_COPY.INSUFFICIENT_CREDITS);
      return {
        quoteId: `demo-quote-${businessId}`,
        businessId,
        fields,
        credits,
        balanceAfter: balance - credits,
        refundTerms: REFUND_TERMS,
        expiresAt: null,
      };
    },
    async unlock(businessId, fields) {
      await delay();
      const b = find(businessId);
      if (b.summary.suppressed) throw new LeadFinderError('SUPPRESSED', LEAD_ERROR_COPY.SUPPRESSED);
      if (b.summary.unlockId) {
        return { unlockId: b.summary.unlockId, businessId, creditsCharged: 0, balanceAfter: balance, routes: b.unlockedRoutes, alreadyUnlocked: true };
      }
      const credits = fields.includes('mobile') ? 8 : 1;
      if (credits > balance) throw new LeadFinderError('INSUFFICIENT_CREDITS', LEAD_ERROR_COPY.INSUFFICIENT_CREDITS);
      balance -= credits;
      b.summary.unlockId = `demo-unlock-${businessId}`;
      b.routes = b.unlockedRoutes;
      return { unlockId: b.summary.unlockId, businessId, creditsCharged: credits, balanceAfter: balance, routes: b.unlockedRoutes, alreadyUnlocked: false };
    },
    async save(unlockId, createDeal) {
      await delay();
      const b = businesses.find((x) => x.summary.unlockId === unlockId);
      if (!b) throw new LeadFinderError('UNKNOWN', 'Unlock not found (demo).');
      if (b.summary.suppressed) throw new LeadFinderError('SUPPRESSED', LEAD_ERROR_COPY.SUPPRESSED);
      const matchedExisting = b.summary.alreadyInCrm;
      b.summary.savedToCrm = true;
      b.summary.alreadyInCrm = true;
      b.summary.crmContactId = b.summary.crmContactId ?? `demo-contact-${b.summary.id}`;
      return {
        unlockId,
        contactId: b.summary.crmContactId,
        companyId: `demo-company-${b.summary.id}`,
        dealId: createDeal ? `demo-deal-${b.summary.id}` : null,
        matchedExisting,
      };
    },
    async credits() {
      await delay();
      return { balance, allowanceResetsAt: '2027-01-01T00:00:00Z', mobileUnlocksRemaining: null, topupEnabled: false };
    },
    async suppress(business) {
      await delay();
      find(business.id).summary.suppressed = true;
    },
    async report() {
      await delay();
    },
  };
}
