/**
 * Beta access-link client (Phase 3 Slice 3).
 *
 * Shapes mirror api/routes/access.routes.ts exactly:
 * - GET  /api/access/:token/preview  (public)  → AccessPreview | {error, code}
 * - POST /api/access/redeem          (authed)  → {grant, workspaceId, createdWorkspace}
 * - GET  /api/access/status          (authed)  → AccessStatus
 * - /api/access/admin/*              (platform admin only)
 *
 * apiFetch throws away the error `code`, and the access page must tell
 * invalid / expired / revoked / exhausted apart honestly — so these calls
 * use fetch directly and return {ok, status, data} instead of throwing.
 */
import { getStoredToken } from './apiClient';
import { getSelectedWorkspaceId, WORKSPACE_HEADER } from './workspaceSelection';

export interface AccessPreview {
  valid: true;
  label: string | null;
  featurePlan: string;
  durationDays: number;
  aiTokenCap: number;
  linkExpiresAt: string | null;
  restricted: boolean;
}

export interface AccessGrant {
  id: string;
  workspaceId: string;
  accessLinkId: string;
  ownerId: string;
  featurePlan: string;
  aiTokenCap: number;
  status: string;
  startsAt: string;
  endsAt: string;
  extendedDays?: number;
  createdAt?: string;
}

export interface GrantReminder {
  state: 'none' | 'active' | 'expired' | 'revoked' | 'converted';
  grantId: string | null;
  featurePlan: string | null;
  aiTokenCap: number | null;
  startsAt: string | null;
  endsAt: string | null;
  daysRemaining: number | null;
  milestone: 'day21' | 'day25' | 'day30' | null;
  message: string | null;
}

export interface AccessStatus {
  source: 'paid' | 'grant' | 'free' | 'platform_admin';
  effectivePlan: string;
  paidPlan: string;
  billingBlocked: boolean;
  grant: {
    id: string;
    featurePlan: string;
    aiTokenCap: number;
    startsAt: string;
    endsAt: string;
  } | null;
  reminder: GrantReminder;
  isPlatformAdmin: boolean;
  userId?: string | null;
}

export interface AccessLinkRow {
  id: string;
  label: string | null;
  featurePlan: string;
  durationDays: number;
  aiTokenCap: number;
  maxRedemptions: number;
  redemptionCount: number;
  status: string;
  expiresAt: string | null;
  allowedEmail: string | null;
  allowedDomain: string | null;
  allowOwnerMultiple: boolean;
  createdBy: string;
  createdAt: string;
  revokedAt: string | null;
}

export interface AccessAuditEvent {
  id: string;
  eventType: string;
  workspaceId: string | null;
  accessLinkId: string | null;
  grantId: string | null;
  actorId: string | null;
  reason: string | null;
  metadataJson: string | null;
  createdAt: string;
}

export interface ApiResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  error: string | null;
  code: string | null;
}

export async function accessFetch<T>(url: string, options: RequestInit = {}): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers ?? {}) as Record<string, string>),
  };
  const selectedWorkspaceId = getSelectedWorkspaceId();
  if (selectedWorkspaceId) headers[WORKSPACE_HEADER] = selectedWorkspaceId;
  const token = await getStoredToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  try {
    const response = await fetch(url, { ...options, headers });
    const data = (await response.json().catch(() => null)) as any;
    return {
      ok: response.ok,
      status: response.status,
      data: response.ok ? (data as T) : null,
      error: response.ok ? null : (typeof data?.error === 'string' ? data.error : `Request failed (${response.status})`),
      code: typeof data?.code === 'string' ? data.code : null,
    };
  } catch {
    return { ok: false, status: 0, data: null, error: 'Could not reach Stone AIO. Check your connection and try again.', code: 'NETWORK_ERROR' };
  }
}

// ── Pure copy / state helpers (unit-tested) ──────────────────────────────────

/** "2,500,000" → plain language, never a bare token count on its own. */
export function aiCapPlainLanguage(_aiTokenCap: number): string {
  // Jack priority 2026-12-17: AI runs on free capacity, so beta AI is a
  // bounded daily allowance, never a guaranteed token volume. The stored
  // cap remains an internal cost guardrail, not a customer promise.
  return 'a bounded daily AI allowance while you test. AI capacity is shared during beta, so on busy days AI actions may queue or pause until capacity resets — your CRM, inbox, recipes, and tasks keep working, and nothing is charged.';
}

export function planLabel(plan: string | null | undefined): string {
  switch ((plan ?? '').toLowerCase()) {
    case 'complete': return 'Complete';
    case 'plus': return 'Plus';
    case 'basic': return 'Basic';
    default: return 'Free';
  }
}

/** Whole days until endsAt, ceil'd the same way the server reminder does. */
export function daysRemainingUntil(endsAt: string | Date, now: Date = new Date()): number {
  const end = endsAt instanceof Date ? endsAt : new Date(endsAt);
  if (Number.isNaN(end.getTime())) return 0;
  return Math.max(0, Math.ceil((end.getTime() - now.getTime()) / (24 * 60 * 60 * 1000)));
}

export function daysLeftLabel(days: number): string {
  if (days <= 0) return 'ends today';
  if (days === 1) return '1 day left';
  return `${days} days left`;
}

/** Honest headline per preview/redeem failure code — never a generic lie. */
export function accessErrorHeadline(code: string | null): string {
  switch (code) {
    case 'LINK_EXPIRED': return 'This access link has expired';
    case 'LINK_REVOKED': return 'This access link was revoked';
    case 'LINK_EXHAUSTED': return 'This access link has already been used';
    case 'LINK_NOT_FOUND': return 'This access link is not valid';
    case 'WORKSPACE_ALREADY_GRANTED': return 'This workspace already has beta access';
    case 'OWNER_ALREADY_GRANTED': return 'Your account already has beta access';
    case 'EMAIL_NOT_ALLOWED':
    case 'DOMAIN_NOT_ALLOWED': return 'This link was issued for a different email';
    case 'EMAIL_VERIFICATION_UNAVAILABLE': return 'We could not verify your email';
    case 'RATE_LIMITED': return 'Too many attempts';
    default: return 'This access link is unavailable';
  }
}

/**
 * Only same-app paths may be honoured as a post-auth redirect — an
 * absolute or protocol-relative URL here would be an open redirect.
 */
export function safeInternalRedirect(value: string | null | undefined): string | null {
  if (!value) return null;
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return null;
  return value;
}

/** sessionStorage key holding the pending /access/:token path across the
 *  signup/login/OAuth round-trip, so the token is never lost. */
export const PENDING_ACCESS_KEY = 'stone-aio-pending-access';

export function rememberPendingAccess(token: string): void {
  try {
    sessionStorage.setItem(PENDING_ACCESS_KEY, `/access/${token}`);
  } catch { /* private mode — the redirect param still carries it */ }
}

export function pendingAccessPath(): string | null {
  try {
    return safeInternalRedirect(sessionStorage.getItem(PENDING_ACCESS_KEY));
  } catch {
    return null;
  }
}

export function clearPendingAccess(): void {
  try {
    sessionStorage.removeItem(PENDING_ACCESS_KEY);
  } catch { /* ignore */ }
}

/**
 * Banner visibility: show only when the server sent a reminder message
 * (day-21 / day-25 / day-30 milestones), and respect a dismissal for
 * that exact milestone+grant — a later milestone shows again.
 */
export function bannerDismissalKey(reminder: GrantReminder | null | undefined): string | null {
  if (!reminder?.message || !reminder.milestone || !reminder.grantId) return null;
  return `stone-aio-beta-banner-${reminder.grantId}-${reminder.milestone}`;
}

export function shouldShowBetaBanner(
  reminder: GrantReminder | null | undefined,
  dismissedKeys: ReadonlySet<string>,
): boolean {
  const key = bannerDismissalKey(reminder);
  return key !== null && !dismissedKeys.has(key);
}

/**
 * Where signup/login should land: an explicit ?redirect= (validated to a
 * same-app path), else a pending beta access link, else the dashboard.
 * This is what preserves the access token across the auth round-trip.
 */
export function postAuthDestination(search: string): string {
  const param = safeInternalRedirect(new URLSearchParams(search).get('redirect'));
  return param ?? pendingAccessPath() ?? '/dashboard';
}
