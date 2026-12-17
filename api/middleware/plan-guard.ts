// Plan gate middleware — enforces tier access server-side.
// Resolves the workspace entitlement (paid plan vs active beta access
// grant, higher wins — see services/billing/entitlement.ts) and rejects
// below-rank workspaces with 403 + PLAN_REQUIRED so the client can
// prompt an upgrade. Reads are never gated by this middleware; route
// files apply it to mutating routes (or to non-GET methods).
//
// A workspace whose subscription is past_due, incomplete_expired, or
// unpaid is treated as Free on the paid side until resolved (the stored
// plan stays until Stripe confirms subscription.deleted, but paid
// features stop). An active access grant still applies on top — beta
// access is not revoked by a billing problem. The denial names the
// billing status in plain words when that is what actually blocks.
import type { Request, Response, NextFunction } from 'express';
import { db } from '../../infrastructure/database/client.js';
import { meetsPlan, type CanonicalPlan } from '../services/billing/plans.js';
import {
  effectivePaidPlan,
  isBillingBlockedStatus,
  resolveWorkspaceEntitlement,
  type Entitlement,
} from '../services/billing/entitlement.js';

export { isBillingBlockedStatus };

/** The paid plan gating sees: a blocked billing status reads as Free.
 *  Kept for compatibility; new code should resolve the full entitlement. */
export function effectivePlanForGating(
  plan: string | null | undefined,
  subscriptionStatus: string | null | undefined,
): CanonicalPlan {
  return effectivePaidPlan(plan, subscriptionStatus);
}

function blockedStatusMessage(status: string): string {
  const label =
    status === 'past_due'
      ? 'past due'
      : status === 'incomplete_expired'
        ? 'incomplete'
        : 'unpaid';
  return `Your subscription is ${label}. Update your payment method to restore access to paid features.`;
}

/** Denial message: name the billing problem only when the stored paid
 *  plan would have passed the gate if it weren't blocked. Otherwise the
 *  honest message is the plan requirement (e.g. a grant at Plus level
 *  hitting a Complete gate on a past-due workspace). */
function denialMessage(entitlement: Entitlement, required: CanonicalPlan): string {
  if (
    entitlement.billingBlocked &&
    entitlement.subscriptionStatus &&
    meetsPlan(entitlement.storedPlan, required)
  ) {
    return blockedStatusMessage(entitlement.subscriptionStatus);
  }
  return `This feature requires the ${required} plan or higher.`;
}

export function requirePlan(required: CanonicalPlan) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const workspaceId = (req as any).workspaceId;
      if (!workspaceId) {
        return res.status(401).json({ error: 'Workspace context required' });
      }
      const entitlement = await resolveWorkspaceEntitlement(db as any, workspaceId);
      if (!meetsPlan(entitlement.effectivePlan, required)) {
        return res.status(403).json({
          error: denialMessage(entitlement, required),
          code: 'PLAN_REQUIRED',
          requiredPlan: required,
          currentPlan: entitlement.effectivePlan,
          entitlementSource: entitlement.source,
          ...(entitlement.billingBlocked && entitlement.subscriptionStatus
            ? { subscriptionStatus: entitlement.subscriptionStatus }
            : {}),
        });
      }
      return next();
    } catch (err: any) {
      console.error('[PlanGuard] Error:', err);
      return res.status(500).json({ error: err.message || 'Plan check failed.' });
    }
  };
}

/** Service-level equivalent for code paths without req/res (agent
 *  tools, cron jobs). Throws an Error with PLAN_REQUIRED in it. */
export async function assertPlan(workspaceId: string, required: CanonicalPlan): Promise<void> {
  const entitlement = await resolveWorkspaceEntitlement(db as any, workspaceId);
  if (!meetsPlan(entitlement.effectivePlan, required)) {
    const err = new Error(`${denialMessage(entitlement, required)} (PLAN_REQUIRED)`);
    (err as any).code = 'PLAN_REQUIRED';
    (err as any).requiredPlan = required;
    (err as any).currentPlan = entitlement.effectivePlan;
    throw err;
  }
}
