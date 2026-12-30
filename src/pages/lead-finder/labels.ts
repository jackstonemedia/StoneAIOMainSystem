/**
 * Display labels with the blueprint's honesty rules enforced in one place:
 * inferred stays "Inferred", catch-all is "Risky" (never "verified"),
 * registered agent is never "Owner", mainline is never "Mobile".
 */
import type { LeadContactKind, LeadOwnerRole, LeadRouteMethod, LeadVerification } from './types';

export const METHOD_LABEL: Record<LeadRouteMethod, string> = {
  published: 'Published',
  inferred: 'Inferred',
  licensed: 'Licensed',
  claimed: 'Claimed by owner',
};

export const VERIFICATION_LABEL: Record<LeadVerification, string> = {
  verified: 'Verified',
  risky: 'Risky',
  catch_all: 'Risky — catch-all domain',
  unverified: 'Unverified',
  invalid: 'Invalid',
};

export const KIND_LABEL: Record<LeadContactKind, string> = {
  generic_email: 'Business email',
  owner_email: 'Owner email',
  mainline: 'Mainline phone',
  mobile: 'Mobile',
  form: 'Contact form',
};

export const ROLE_LABEL: Record<LeadOwnerRole, string> = {
  owner: 'Owner',
  officer: 'Officer',
  manager: 'Manager',
  registered_agent: 'Registered agent (not the owner)',
  unknown: 'Role unknown',
};

export function formatDate(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

const TRADE_LABEL: Record<string, string> = {
  painting: 'Painting', plumbing: 'Plumbing', hvac: 'HVAC',
  electrical: 'Electrical', roofing: 'Roofing', landscaping: 'Landscaping',
  cleaning: 'Cleaning', flooring: 'Flooring', fence_deck: 'Fence & deck',
  remodeling: 'Remodeling', general_contractor: 'General contractor',
  handyman: 'Handyman',
};

/** Index values are snake_case; display them as plain words. */
export function tradeLabel(trade: string | null | undefined): string | null {
  if (!trade) return null;
  return TRADE_LABEL[trade.toLowerCase()] ?? prettify(trade);
}

export function prettify(value: string): string {
  const words = value.replace(/_/g, ' ').trim();
  return words ? words[0].toUpperCase() + words.slice(1) : words;
}
