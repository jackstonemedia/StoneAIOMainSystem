// Phase 3 Slice 1 — entitlement resolution (single source of truth for
// "what can this workspace do right now").
//
// A workspace's entitlement is the higher of:
//   - its paid plan (a blocked billing status — past_due, incomplete,
//     incomplete_expired, unpaid, canceled, paused — reads as Free until resolved), and
//   - an active WorkspaceAccessGrant (beta access link redemption:
//     Complete-level features for a bounded window), and
//   - platform-admin ownership: a workspace whose owner is on the
//     PLATFORM_ADMIN_USER_IDS allowlist resolves Complete, so Jack /
//     the internal Stone AIO workspace can test every feature without
//     a fake subscription. Customers are unaffected — only env-
//     allowlisted owners qualify.
//
// The grant raises the FEATURE level only. The AI token budget is
// resolved in metering.ts as max(paid/trial budget, grant.aiTokenCap)
// while a grant is active — a grant workspace never inherits Complete's
// 10M budget through its feature level; its cap (default 2.5M) bounds it.
//
// Expiry is lazy: a grant past endsAt simply stops resolving as active,
// so features fall back to the paid plan (usually Free) with all data
// intact. The sweep in access.ts marks such grants 'expired' + audits.
import {
  meetsPlan,
  normalizePlan,
  planRank,
  type CanonicalPlan,
} from './plans.js';

/** Dev-bypass user id set by resolveWorkspace when Clerk is absent. */
export const DEV_BYPASS_USER_ID = 'test_user_new';

/**
 * Platform-admin gate: PLATFORM_ADMIN_USER_IDS env allowlist of Clerk
 * user ids (comma-separated). The dev-bypass user counts only outside
 * production, so local dev works without Clerk while prod can never be
 * administered by the bypass identity. (Moved here from access.ts so
 * entitlement resolution can use it without a circular import;
 * access.ts re-exports it.)
 */
export function isPlatformAdmin(
  userId: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (!userId) return false;
  if (userId === DEV_BYPASS_USER_ID && env.NODE_ENV !== 'production') return true;
  const allowlist = (env.PLATFORM_ADMIN_USER_IDS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return allowlist.includes(userId);
}

/** Subscription statuses that suspend paid access until resolved. */
const BLOCKED_SUBSCRIPTION_STATUSES = new Set(['past_due', 'incomplete', 'incomplete_expired', 'unpaid', 'canceled', 'paused']);

export function isBillingBlockedStatus(status: string | null | undefined): boolean {
  return !!status && BLOCKED_SUBSCRIPTION_STATUSES.has(status);
}

/** The paid plan gating sees: a blocked billing status reads as Free. */
export function effectivePaidPlan(
  plan: string | null | undefined,
  subscriptionStatus: string | null | undefined,
): CanonicalPlan {
  if (isBillingBlockedStatus(subscriptionStatus)) return 'free';
  return normalizePlan(plan);
}

export interface GrantShape {
  id: string;
  featurePlan: string;
  aiTokenCap: number;
  status: string;
  startsAt: Date | string;
  endsAt: Date | string;
}

/** True while the grant is live: status active and now inside its window. */
export function isGrantActive(
  grant: GrantShape | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!grant || grant.status !== 'active') return false;
  const startsAt = grant.startsAt instanceof Date ? grant.startsAt : new Date(grant.startsAt);
  const endsAt = grant.endsAt instanceof Date ? grant.endsAt : new Date(grant.endsAt);
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) return false;
  return startsAt <= now && endsAt > now;
}

export type EntitlementSource = 'paid' | 'grant' | 'free' | 'platform_admin';

export interface Entitlement {
  /** Where the effective plan comes from. 'grant' only when the grant
   *  strictly outranks the paid plan; a paid Complete workspace with a
   *  grant is 'paid'. */
  source: EntitlementSource;
  /** Paid plan after blocked-status handling. */
  paidPlan: CanonicalPlan;
  /** Stored plan string, normalized (ignores blocked status). */
  storedPlan: CanonicalPlan;
  subscriptionStatus: string | null;
  billingBlocked: boolean;
  /** Active grant, or null (expired/revoked/converted grants never appear). */
  grant: GrantShape | null;
  /** Feature plan from the active grant, or null. */
  grantPlan: CanonicalPlan | null;
  /** Higher of paidPlan and grantPlan — what feature gates check. */
  effectivePlan: CanonicalPlan;
  /** Grant AI cap while a grant is active, else null. Metering takes
   *  max(paid/trial budget, this). */
  grantAiTokenCap: number | null;
}

export interface WorkspaceBillingShape {
  plan?: string | null;
  subscriptionStatus?: string | null;
  ownerId?: string | null;
}

/** Pure resolution — no DB. `grant` may be any grant row (or null); only
 *  an active one counts. */
export function resolveEntitlement(
  workspace: WorkspaceBillingShape | null | undefined,
  grant: GrantShape | null | undefined,
  now: Date = new Date(),
  env: NodeJS.ProcessEnv = process.env,
): Entitlement {
  const storedPlan = normalizePlan(workspace?.plan);
  const subscriptionStatus = workspace?.subscriptionStatus ?? null;
  const billingBlocked = isBillingBlockedStatus(subscriptionStatus);
  const paidPlan = effectivePaidPlan(workspace?.plan, subscriptionStatus);
  const activeGrant = isGrantActive(grant, now) ? (grant as GrantShape) : null;
  const grantPlan = activeGrant ? normalizePlan(activeGrant.featurePlan) : null;
  const grantWins = grantPlan !== null && planRank(grantPlan) > planRank(paidPlan);
  const platformAdmin = isPlatformAdmin(workspace?.ownerId, env);
  const effectivePlan: CanonicalPlan = platformAdmin
    ? 'complete'
    : grantWins
      ? (grantPlan as CanonicalPlan)
      : paidPlan;
  const source: EntitlementSource = platformAdmin
    ? 'platform_admin'
    : grantWins
      ? 'grant'
      : paidPlan !== 'free'
        ? 'paid'
        : 'free';
  return {
    source,
    paidPlan,
    storedPlan,
    subscriptionStatus,
    billingBlocked,
    grant: activeGrant,
    grantPlan,
    effectivePlan,
    grantAiTokenCap: activeGrant ? activeGrant.aiTokenCap : null,
  };
}

/** Does this entitlement satisfy a feature gate? */
export function entitlementMeets(entitlement: Entitlement, required: CanonicalPlan): boolean {
  return meetsPlan(entitlement.effectivePlan, required);
}

/**
 * The workspace's currently-active grant, or null. Defensive like
 * metering's assistant-usage rollup: if the grants table is unavailable
 * (e.g. code deployed ahead of the migration), log loudly and resolve
 * as no-grant rather than 500-ing every gated route — paid workspaces
 * are unaffected and beta access resumes once the table exists.
 */
export async function getActiveGrant(
  db: any,
  workspaceId: string,
  now: Date = new Date(),
): Promise<GrantShape | null> {
  try {
    const grant = await db.workspaceAccessGrant.findFirst({
      where: { workspaceId, status: 'active', startsAt: { lte: now }, endsAt: { gt: now } },
      orderBy: { endsAt: 'desc' },
    });
    return grant ?? null;
  } catch (err) {
    console.error(
      '[Entitlement] access grant lookup unavailable, resolving without grant:',
      (err as Error)?.message,
    );
    return null;
  }
}

/** DB-backed resolution for a workspace id. Unknown workspace → Free. */
export async function resolveWorkspaceEntitlement(
  db: any,
  workspaceId: string,
  now: Date = new Date(),
): Promise<Entitlement> {
  const [ws, grant] = await Promise.all([
    db.workspace.findUnique({
      where: { id: workspaceId },
      select: { plan: true, subscriptionStatus: true, ownerId: true },
    }),
    getActiveGrant(db, workspaceId, now),
  ]);
  return resolveEntitlement(ws, grant, now);
}
