/**
 * Lead Finder API contract — Stream 3's documented guess for Stream 2.
 *
 * Source: results-blueprint.md §"API / UI design" (Phase 0, 2026-12-29).
 * The blueprint fixes paths, query params, error codes, and semantics;
 * exact JSON field names were not specified, so the camelCase shapes
 * below are the UI's assumption. Stream 2: either match these, or tell
 * Stream 3 what changed — api.ts is the only file that needs editing.
 * Full prose contract: ./CONTRACT.md
 *
 * Labeling rules baked into the types (blueprint build rules):
 * - method 'inferred' is always displayed as inferred, never verified.
 * - verification 'catch_all' is displayed as "Risky", never "verified".
 * - kind 'mainline' is never relabeled mobile; mobile unlock only
 *   exists when the API says mobileUnlockEnabled (precision gate).
 * - owner role 'registered_agent' is never displayed as owner.
 */

export type LeadRouteMethod = 'published' | 'inferred' | 'licensed' | 'claimed';
export type LeadVerification = 'verified' | 'risky' | 'catch_all' | 'unverified' | 'invalid';
export type LeadContactKind = 'generic_email' | 'owner_email' | 'mainline' | 'mobile' | 'form';
export type LeadOwnerRole = 'owner' | 'officer' | 'manager' | 'registered_agent' | 'unknown';
export type UnlockField = 'email' | 'mobile';

export interface LeadSearchParams {
  trade?: string;
  city?: string;
  state?: string;
  zip?: string;
  radiusMi?: number;
  hasWebsite?: boolean;
  hasEmail?: boolean;
  ownerIdentified?: boolean;
  cursor?: string;
}

export interface LeadBusinessSummary {
  id: string;
  name: string;
  trade: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  distanceMi: number | null;
  websiteDomain: string | null;
  /** Public mainline number — business data, safe to show pre-unlock. */
  mainlinePhone: string | null;
  ownerIdentified: boolean;
  /** Best contact route available, for the badge. Null = none found yet. */
  routeMethod: LeadRouteMethod | null;
  routeVerification: LeadVerification | null;
  alreadyInCrm: boolean;
  crmContactId: string | null;
  suppressed: boolean;
  unlockId: string | null;
  savedToCrm: boolean;
  /** Provenance summary for the list row. */
  sourceName: string | null;
  lastSeenAt: string | null;
  signals: string[];
  /** Stream 2 search preview flags (method/verification not exposed pre-unlock). */
  hasContactRoute?: boolean;
  hasMobile?: boolean;
  addressLine?: string | null;
  confidence?: number | null;
  qualityTier?: string | null;
  release?: string | null;
  /** owner | generic | unknown (published, owner not established) */
  contactRouteKind?: 'owner' | 'generic' | 'unknown' | null;
  normalizedName?: string | null;
  provenance?: { source: string; licenseBasis: string | null; retrievedAt: string | null }[];
  unlockedEmail?: boolean;
  unlockedMobile?: boolean;
  ownerRole?: LeadOwnerRole | null;
}

export interface LeadSearchResult {
  businesses: LeadBusinessSummary[];
  /** Total matching in the index for this search (counted, not marketing). */
  total: number;
  nextCursor: string | null;
}

export interface LeadOwnerClaim {
  /** Null when the API identifies an owner but withholds the name pre-unlock. */
  name: string | null;
  role: LeadOwnerRole;
  /** 0–1. Displayed as a percentage only when present. */
  confidence: number | null;
  evidenceUrl: string | null;
  method: string | null;
  observedAt: string | null;
}

export interface LeadContactRoute {
  kind: LeadContactKind;
  /** Masked pre-unlock (e.g. "a•••@example.com"); full value post-unlock. */
  displayValue: string;
  unlocked: boolean;
  /** Null when the API does not expose method/verification pre-unlock. */
  method: LeadRouteMethod | null;
  verification: LeadVerification | null;
  sourceName: string | null;
  observedAt: string | null;
}

export interface LeadBusinessPreview {
  business: LeadBusinessSummary;
  addressLine: string | null;
  owner: LeadOwnerClaim | null;
  routes: LeadContactRoute[];
  /** Mobile field stays hidden entirely until the precision gate passes. */
  mobileUnlockEnabled: boolean;
  unlockableFields: UnlockField[];
}

export interface LeadUnlockQuote {
  quoteId: string;
  routeKind?: 'owner' | 'generic' | 'unknown' | null;
  paidBlockedReason?: string | null;
  businessId: string;
  fields: UnlockField[];
  credits: number;
  balanceAfter: number;
  refundTerms: string;
  expiresAt: string | null;
}

export interface LeadUnlockResult {
  unlockId: string;
  businessId: string;
  creditsCharged: number;
  balanceAfter: number;
  routes: LeadContactRoute[];
  alreadyUnlocked: boolean;
}

export interface LeadSaveResult {
  unlockId: string;
  contactId: string | null;
  companyId: string | null;
  dealId: string | null;
  /** True when dedupe matched an existing CRM record instead of creating. */
  matchedExisting: boolean;
}

export interface LeadCredits {
  balance: number;
  /** Included allowance reset date, when the plan has one. */
  allowanceResetsAt: string | null;
  mobileUnlocksRemaining: number | null;
  topupEnabled: boolean;
}

export type LeadFinderErrorCode =
  | 'INSUFFICIENT_CREDITS'
  | 'SUPPRESSED'
  | 'ALREADY_UNLOCKED'
  | 'PROVIDER_UNAVAILABLE'
  | 'GLOBAL_CAP_REACHED'
  | 'UNAVAILABLE'
  | 'UNKNOWN';

export class LeadFinderError extends Error {
  code: LeadFinderErrorCode;
  status: number | null;
  constructor(code: LeadFinderErrorCode, message: string, status: number | null = null) {
    super(message);
    this.name = 'LeadFinderError';
    this.code = code;
    this.status = status;
  }
}

/** Plain-language copy per error code, with the next action. */
export const LEAD_ERROR_COPY: Record<LeadFinderErrorCode, string> = {
  INSUFFICIENT_CREDITS:
    'Not enough lead credits for this unlock. Nothing was charged.',
  SUPPRESSED:
    'This business has opted out or is suppressed, so it cannot be unlocked or saved.',
  ALREADY_UNLOCKED:
    'This lead is already unlocked for your workspace. You were not charged again.',
  PROVIDER_UNAVAILABLE:
    'The contact provider is unavailable right now. Nothing was charged — try again later.',
  GLOBAL_CAP_REACHED:
    'Lead unlocks are paused for today to stay within budget. Search still works; nothing was charged.',
  UNAVAILABLE:
    'Lead Finder is not available yet. The lead database service has not been turned on for this workspace.',
  UNKNOWN: 'Something went wrong. Nothing was charged.',
};
