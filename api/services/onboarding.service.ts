/**
 * Onboarding first-win state (Phase 2 Slice 3).
 *
 * The workspace row is the record: businessType (validated, drives the
 * recipe suggestion), onboardingProgressJson ({ step, answers } saved per
 * step so a refresh resumes), onboardingSkippedAt (an honest, resumable
 * skip — NOT completion), onboardingCompletedAt (finished setup).
 * Progress answers are a small allowlisted set of strings; anything else
 * a client sends is dropped, never stored.
 */

export const BUSINESS_TYPES = [
  'local',
  'home-services',
  'agency',
  'coaching',
  'realestate',
  'ecommerce',
  'saas',
  'other',
] as const;

export type BusinessType = (typeof BUSINESS_TYPES)[number];

export function isBusinessType(v: unknown): v is BusinessType {
  return typeof v === 'string' && (BUSINESS_TYPES as readonly string[]).includes(v);
}

export const ONBOARDING_GOALS = [
  'more-leads',
  'faster-follow-up',
  'fewer-no-shows',
  'more-reviews',
  'win-back',
] as const;

const ANSWER_KEYS = [
  'businessName',
  'businessType',
  'goal',
  'customersChoice',
  'gmailChoice',
  'recipeKey',
  'theme',
  'timezone',
  // Comma-separated setup-checklist item ids the owner consciously
  // skipped (Phase 6). Sanitized to known ids below; a skip is
  // reversible and never marks the underlying work done.
  'checklistSkips',
] as const;

/** Guided setup checklist items (Phase 6). Branding is info-only. */
export const CHECKLIST_ITEM_IDS = [
  'business-info',
  'branding',
  'hours-timezone',
  'team',
  'customers',
  'gmail',
  'pipeline',
  'booking',
  'recipe',
  'community',
] as const;

export type ChecklistItemId = (typeof CHECKLIST_ITEM_IDS)[number];

export function parseChecklistSkips(raw: string | undefined | null): ChecklistItemId[] {
  if (!raw) return [];
  const known = new Set<string>(CHECKLIST_ITEM_IDS);
  return [...new Set(raw.split(',').map((s) => s.trim()).filter((s) => known.has(s)))] as ChecklistItemId[];
}

export const ONBOARDING_TOTAL_STEPS = 2;

export interface OnboardingProgress {
  step: number;
  answers: Record<string, string>;
}

export function sanitizeAnswers(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const key of ANSWER_KEYS) {
    const v = (raw as Record<string, unknown>)[key];
    if (typeof v === 'string' && v.trim()) out[key] = v.trim().slice(0, 200);
  }
  if (out.businessType && !isBusinessType(out.businessType)) delete out.businessType;
  if (out.goal && !(ONBOARDING_GOALS as readonly string[]).includes(out.goal)) delete out.goal;
  if (out.checklistSkips) {
    const skips = parseChecklistSkips(out.checklistSkips);
    if (skips.length) out.checklistSkips = skips.join(',');
    else delete out.checklistSkips;
  }
  return out;
}

export function sanitizeProgress(raw: unknown): OnboardingProgress | null {
  if (!raw || typeof raw !== 'object') return null;
  const stepRaw = Number((raw as Record<string, unknown>).step);
  const step = Number.isFinite(stepRaw)
    ? Math.min(Math.max(Math.trunc(stepRaw), 1), ONBOARDING_TOTAL_STEPS)
    : 1;
  return { step, answers: sanitizeAnswers((raw as Record<string, unknown>).answers) };
}

export function parseProgress(json: string | null | undefined): OnboardingProgress | null {
  if (!json) return null;
  try {
    return sanitizeProgress(JSON.parse(json));
  } catch {
    return null;
  }
}

/**
 * Which recipe to suggest first. Goal wins; business type breaks the tie
 * for appointment-heavy businesses. Keys must exist in the recipes
 * catalog (api/services/email-marketing/recipes.ts).
 */
export function recommendedRecipeKey(
  businessType?: string | null,
  goal?: string | null,
): string {
  switch (goal) {
    case 'fewer-no-shows':
      return 'appointment-reminder-noshow';
    case 'more-reviews':
      return 'review-request';
    case 'win-back':
      return 'reactivation';
    case 'faster-follow-up':
      return 'quote-follow-up';
    case 'more-leads':
      return 'new-lead-follow-up';
    default:
      break;
  }
  if (businessType === 'home-services' || businessType === 'local' || businessType === 'realestate') {
    return 'appointment-reminder-noshow';
  }
  return 'new-lead-follow-up';
}
