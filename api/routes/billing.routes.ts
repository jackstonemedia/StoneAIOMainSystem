import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { db } from '../../infrastructure/database/client.js';
import Stripe from 'stripe';
import { emitTrigger } from '../services/trigger-emitter.service.js';
import { claimWebhookEvent, completeWebhookEvent, releaseWebhookEvent } from '../../infrastructure/database/idempotency.js';
import { validate } from '../middleware/validate.js';
import { requireRole } from '../middleware/tenant-guard.js';
import {
  PLAN_CONFIGS,
  normalizePlan,
  isKnownPlan,
} from '../services/billing/plans.js';
import { getActiveGrant, resolveWorkspaceEntitlement } from '../services/billing/entitlement.js';
import { markGrantConverted } from '../services/billing/access.js';
import { getUsage, budgetForWorkspace, isTrialingWorkspace, monthKey } from '../services/assistant/metering.js';
import { notifyBillingProblem } from '../services/notifications/producers.service.js';
import { createInvoice, sendInvoice, handleCustomerInvoiceStripeEvent, CustomerWorkflowError } from '../services/customer-workflows.service.js';
import {
  getPaymentRouting,
  refreshConnectStatus,
  createConnectOnboardingLink,
  createConnectDashboardLink,
  handleConnectAccountUpdated,
  ConnectNotConfiguredError,
} from '../services/billing/connect.js';

const createCheckoutSchema = {
  body: z.object({
    planId: z.string().min(1, 'planId is required'),
    returnUrl: z.string().url().optional(),
  }),
};

const createPaymentIntentSchema = {
  body: z.object({
    amount: z.coerce.number().positive('Amount must be greater than 0').max(100000, 'Amount exceeds the $100,000 invoice cap'),
    dealId: z.string().min(1, 'dealId is required'),
  }),
};

const router = Router();

/** No STRIPE_SECRET_KEY is a deployment state, not a server fault:
 *  checkout/portal/verify answer an honest 503 with a stable code
 *  instead of a 500 that reads like a crash (Phase 3 Slice 4). */
export class BillingNotConfiguredError extends Error {
  code = 'BILLING_NOT_CONFIGURED';
  constructor() {
    super('Billing is not configured yet. Paid checkout opens once Stripe is connected — your current access is unchanged.');
  }
}

function getStripe() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    throw new BillingNotConfiguredError();
  }
  return new Stripe(key, { apiVersion: '2026-04-22.dahlia' as any });
}

function sendBillingError(res: Response, err: any, fallback: string) {
  if (err instanceof BillingNotConfiguredError) {
    return res.status(503).json({ error: err.message, code: err.code });
  }
  return res.status(500).json({ error: err?.message || fallback });
}

/**
 * Beta-access conversion (Phase 3 Slice 4): a completed paid checkout
 * for a workspace holding an access grant marks the grant converted
 * (+ audit via markGrantConverted). The grantId rides in checkout
 * metadata; the active-grant lookup is the fallback for sessions
 * created before metadata carried it. A grantId naming another
 * workspace's grant is never converted. Non-fatal: billing success
 * must not fail because conversion bookkeeping did.
 */
async function convertGrantOnPaidCheckout(
  workspaceId: string,
  metadataGrantId: string | null | undefined,
  source: 'webhook' | 'verify-session',
): Promise<void> {
  try {
    let grantId = metadataGrantId || null;
    if (grantId) {
      const grant = await (db as any).workspaceAccessGrant.findUnique({ where: { id: grantId } });
      if (!grant || grant.workspaceId !== workspaceId) {
        console.warn(`[Stripe] ${source}: metadata grantId does not belong to workspace ${workspaceId}; not converting.`);
        grantId = null;
      }
    }
    if (!grantId) {
      const active = await getActiveGrant(db as any, workspaceId);
      grantId = active?.id ?? null;
    }
    if (grantId) {
      await markGrantConverted(db as any, grantId, 'system', { source });
    }
  } catch (err: any) {
    console.warn(`[Stripe] ${source}: grant conversion bookkeeping failed (non-fatal):`, err?.message || err);
  }
}

// The only origins a checkout return may point at: the configured app
// origin, plus localhost in non-production (dev). A caller-supplied
// returnUrl anywhere else is an open redirect off a Stripe success
// page — reject it, never honour it (Phase 2 Slice 5).
export function allowedReturnOrigin(returnUrl: string | undefined): string | null {
  const configured = process.env.PUBLIC_APP_URL || process.env.VITE_APP_URL || 'http://localhost:5173';
  if (!returnUrl) return configured.replace(/\/+$/, '');
  let parsed: URL;
  try { parsed = new URL(returnUrl); } catch { return null; }
  const allowed = new Set<string>();
  try { allowed.add(new URL(configured).origin); } catch { /* misconfigured env: fall through */ }
  if (process.env.NODE_ENV !== 'production') {
    allowed.add('http://localhost:5173');
    allowed.add('http://127.0.0.1:5173');
  }
  return allowed.has(parsed.origin) ? parsed.origin : null;
}

// Re-exported for existing importers (billing-security tests).
export { PLAN_CONFIGS };

// ── 1. Create Checkout Session for Subscriptions ────────────────────────────
router.post('/billing/create-checkout-session', requireRole('admin', 'owner'), validate(createCheckoutSchema), async (req: Request, res: Response) => {
  try {
    const { planId, returnUrl } = req.body;
    const workspaceId = (req as any).workspaceId;
    if (!workspaceId) {
      return res.status(401).json({ error: 'Workspace context required' });
    }
    
    if (!planId || !isKnownPlan(planId)) {
      return res.status(400).json({ error: `Invalid plan ID: ${planId}. Supported: free, basic, plus, complete.` });
    }

    const normalizedPlanId = normalizePlan(planId);
    if (normalizedPlanId === 'free') return res.status(400).json({ error: 'Free does not use checkout. Choose Basic, Plus, or Complete, or use the beta access link.' });
    const planConfig = PLAN_CONFIGS[normalizedPlanId];
    const ws = await (db as any).workspace.findUnique({ where: { id: workspaceId } });
    if (ws?.stripeSubscriptionId && ['active','trialing','past_due','incomplete'].includes(ws.subscriptionStatus || '')) {
      return res.status(409).json({ error: 'This workspace already has a Stripe subscription. Use the billing portal to change or cancel it.', code: 'SUBSCRIPTION_EXISTS' });
    }
    const stripe = getStripe();

    // No card trial at checkout (Phase 3 Slice 4): the beta access
    // link is the trial path — 30 days Complete-level, no card. A
    // second, card-first 7-day trial only confused the offer.
    // qualifiesForTrial/TRIAL_DAYS stay in plans.ts for metering
    // workspaces that trialed under the old flow.
    // Conversion: when this workspace holds an active beta grant,
    // its id rides in the metadata so webhook/verify can mark the
    // grant converted on payment.
    const activeGrant = await getActiveGrant(db as any, workspaceId);

    const baseUrl = allowedReturnOrigin(returnUrl);
    if (!baseUrl) {
      return res.status(400).json({ error: 'returnUrl must be this app\'s origin' });
    }
    const successUrl = `${baseUrl}/settings?tab=billing&session_id={CHECKOUT_SESSION_ID}&success=true`;
    const cancelUrl = `${baseUrl}/settings?tab=billing&canceled=true`;

    // Check if custom Price ID exists in env, else use dynamic price_data
    const envPriceKey = `STRIPE_PRICE_${normalizedPlanId.toUpperCase()}`;
    const configuredPriceId = process.env[envPriceKey];

    let lineItems: Stripe.Checkout.SessionCreateParams.LineItem[];

    if (configuredPriceId) {
      lineItems = [{ price: configuredPriceId, quantity: 1 }];
    } else {
      lineItems = [{
        price_data: {
          currency: 'usd',
          product_data: {
            name: `Stone AIO ${planConfig.name}`,
            description: `Access to Stone AIO ${planConfig.name} (${planConfig.creditsLimit.toLocaleString()} monthly AI credits).`,
          },
          unit_amount: planConfig.amount,
          recurring: { interval: 'month' },
        },
        quantity: 1,
      }];
    }

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      mode: 'subscription',
      line_items: lineItems,
      success_url: successUrl,
      cancel_url: cancelUrl,
      client_reference_id: workspaceId,
      ...(ws?.stripeCustomerId ? { customer: ws.stripeCustomerId } : {}),
      metadata: {
        workspaceId,
        planId: normalizedPlanId,
        ...(activeGrant ? { grantId: activeGrant.id } : {}),
      },
      subscription_data: {
        metadata: {
          workspaceId,
          planId: normalizedPlanId,
          ...(activeGrant ? { grantId: activeGrant.id } : {}),
        },
      },
    }, { idempotencyKey: `checkout:${workspaceId}:${normalizedPlanId}:${Math.floor(Date.now()/60000)}` });

    return res.json({ url: session.url, sessionId: session.id });
  } catch (error: any) {
    console.error('[Stripe] Checkout session creation error:', error);
    return sendBillingError(res, error, 'Failed to initiate checkout session.');
  }
});

// ── 2. Verify Session after Checkout Redirect ───────────────────────────────
router.post('/billing/verify-session', requireRole('admin', 'owner'), async (req: Request, res: Response) => {
  try {
    const { sessionId } = req.body;
    const workspaceId = (req as any).workspaceId;
    if (!workspaceId) return res.status(401).json({ error: 'Workspace context required' });
    if (!sessionId) return res.status(400).json({ error: 'Session ID is required' });

    const stripe = getStripe();
    const session = await stripe.checkout.sessions.retrieve(sessionId);

    // The session must name THIS workspace in its metadata. A session
    // with missing workspace metadata is never applied to the caller
    // (Phase 2 Slice 5) — that would let any paid session upgrade any
    // workspace whose admin pasted its id.
    const sessionWorkspaceId = session.client_reference_id || session.metadata?.workspaceId;
    if (!sessionWorkspaceId || sessionWorkspaceId !== workspaceId) {
      return res.status(403).json({ error: 'Forbidden: Checkout session does not belong to this workspace.' });
    }

    if (session.payment_status === 'paid' && session.status === 'complete') {
      const targetWsId = sessionWorkspaceId;
      // No Plus default (Phase 2 Slice 5, same rule as the webhook):
      // missing/unknown plan metadata is an error, not a paid tier.
      if (!session.metadata?.planId || !isKnownPlan(session.metadata.planId)) {
        return res.status(400).json({
          success: false,
          error: 'Checkout session has no valid plan metadata; nothing was changed. Contact support if you were charged.',
        });
      }
      const planId = normalizePlan(session.metadata.planId);
      const planConfig = PLAN_CONFIGS[planId];

      // Prefer the live subscription's status (trialing vs active) and
      // trial end when Stripe has them; fall back to active.
      let subscriptionStatus: string | undefined;
      let trialEndsAt: Date | undefined;
      try {
        if (typeof session.subscription === 'string' && session.subscription) {
          const sub = await stripe.subscriptions.retrieve(session.subscription);
          if (sub.status) subscriptionStatus = sub.status;
          if (sub.trial_end) trialEndsAt = new Date(sub.trial_end * 1000);
        }
      } catch {
        // Non-fatal: the workspace update below still records the plan.
      }

      const updatedWs = await (db as any).workspace.update({
        where: { id: targetWsId },
        data: {
          plan: planId,
          stripeCustomerId: (session.customer as string) || undefined,
          stripeSubscriptionId: (session.subscription as string) || undefined,
          ...(subscriptionStatus ? { subscriptionStatus } : {}),
          ...(trialEndsAt ? { trialEndsAt } : {}),
          creditsLimit: planConfig.creditsLimit,
        }
      }).catch((err: any) => {
        console.warn('[Stripe Verify] Workspace update failed:', err);
        return null;
      });

      await emitTrigger(targetWsId, 'subscription.activated', {
        planId,
        customerId: session.customer,
        subscriptionId: session.subscription,
      }).catch(() => {});

      await convertGrantOnPaidCheckout(targetWsId, session.metadata?.grantId, 'verify-session');

      return res.json({
        success: true,
        plan: planId,
        planName: planConfig.name,
        creditsLimit: planConfig.creditsLimit,
        workspace: updatedWs,
      });
    }

    return res.json({ success: false, status: session.status });
  } catch (err: any) {
    console.error('[Stripe Verify] Error:', err);
    return sendBillingError(res, err, 'Failed to verify session');
  }
});

// ── 3. Dev / Sandbox Plan Switcher ───────────────────────────────────────────
router.post('/billing/dev-set-plan', requireRole('admin', 'owner'), async (req: Request, res: Response) => {
  // Hard-blocked in production and disabled unless explicit dev bypass flag is set
  if (process.env.NODE_ENV === 'production' || process.env.ENABLE_DEV_BILLING_BYPASS !== 'true') {
    return res.status(403).json({ error: 'Forbidden: dev plan switching is disabled.' });
  }
  try {
    // Phase 0: dev-only switcher — never settable from production.
    if (process.env.NODE_ENV === 'production') {
      return res.status(403).json({ error: 'Dev plan switcher is disabled in production' });
    }
    const { planId } = req.body;
    const workspaceId = (req as any).workspaceId;
    if (!workspaceId) return res.status(401).json({ error: 'Workspace context required' });
    if (!isKnownPlan(planId)) {
      return res.status(400).json({ error: `Invalid plan ID: ${planId}. Supported: free, basic, plus, complete.` });
    }
    const normalizedPlan = normalizePlan(planId);

    const planConfig = PLAN_CONFIGS[normalizedPlan];

    const updated = await (db as any).workspace.update({
      where: { id: workspaceId },
      data: {
        plan: normalizedPlan,
        creditsLimit: planConfig.creditsLimit,
        subscriptionStatus: normalizedPlan === 'free' ? 'inactive' : 'active',
      }
    });

    return res.json({ success: true, plan: normalizedPlan, workspace: updated });
  } catch (err: any) {
    console.error('[Billing dev-set-plan] Error:', err);
    return res.status(500).json({ error: err.message });
  }
});

// ── 4. Create Stripe Customer Portal Session ─────────────────────────────────
router.post('/billing/create-portal-session', requireRole('admin', 'owner'), async (req: Request, res: Response) => {
  try {
    const workspaceId = (req as any).workspaceId;
    if (!workspaceId) return res.status(401).json({ error: 'Workspace context required' });

    // No Stripe key = honest 503 before anything else (Slice 4).
    const stripe = getStripe();

    let customerId: string | null = null;
    const ws = await (db as any).workspace.findUnique({ where: { id: workspaceId } });
    customerId = ws?.stripeCustomerId || null;

    if (!customerId) {
      // No Stripe customer = never checked out. Minting one here made
      // the portal open on an empty customer and look like billing
      // existed (Phase 2 Slice 5) — say the honest thing instead.
      return res.status(400).json({
        error: 'No billing account yet. Choose a paid plan first; the Stripe portal opens after your first checkout.',
      });
    }

    const baseUrl = process.env.PUBLIC_APP_URL || process.env.VITE_APP_URL || 'http://localhost:5173';
    const portalSession = await stripe.billingPortal.sessions.create({
      customer: customerId,
      return_url: `${baseUrl}/settings?tab=billing`,
    });

    return res.json({ url: portalSession.url });
  } catch (error: any) {
    console.error('[Stripe] Portal session error:', error);
    return sendBillingError(res, error, 'Failed to open customer portal.');
  }
});

// ── 5. Subscription Status & Credits ─────────────────────────────────────────
router.get('/billing/subscription-status', async (req: Request, res: Response) => {
  try {
    const workspaceId = (req as any).workspaceId;
    if (!workspaceId) return res.status(401).json({ error: 'Workspace context required' });
    const ws = await (db as any).workspace.findUnique({ where: { id: workspaceId } });

    let activeSubscription: any = null;
    let paymentMethod: any = null;

    if (ws?.stripeCustomerId && process.env.STRIPE_SECRET_KEY) {
      try {
        const stripe = getStripe();
        const subs = await stripe.subscriptions.list({
          customer: ws.stripeCustomerId,
          status: 'all',
          limit: 1,
        });
        if (subs.data.length > 0) {
          activeSubscription = subs.data[0];
          if (activeSubscription.default_payment_method) {
            const pmId = typeof activeSubscription.default_payment_method === 'string'
              ? activeSubscription.default_payment_method
              : activeSubscription.default_payment_method.id;
            paymentMethod = await stripe.paymentMethods.retrieve(pmId);
          }
        }
      } catch (err) {
        console.warn('[Stripe] Failed to retrieve subscription details:', err);
      }
    }

    const currentPlan = normalizePlan(ws?.plan);
    const config = PLAN_CONFIGS[currentPlan];

    // Entitlement block (Phase 3 Slice 4): where the effective plan
    // actually comes from — paid, beta grant, or free — with the
    // grant countdown and the AI budget metering really enforces
    // (max(paid/trial budget, grant cap) while a grant is active).
    const entitlement = await resolveWorkspaceEntitlement(db as any, workspaceId);
    const aiBudget = entitlement.source === 'platform_admin'
      ? Math.max(budgetForWorkspace(ws as any), PLAN_CONFIGS.complete.tokenBudget)
      : entitlement.grant
        ? Math.max(budgetForWorkspace(ws as any), entitlement.grant.aiTokenCap)
        : budgetForWorkspace(ws as any);
    const entitlementBlock = {
      source: entitlement.source,
      effectivePlan: entitlement.effectivePlan,
      paidPlan: entitlement.paidPlan,
      billingBlocked: entitlement.billingBlocked,
      grant: entitlement.grant
        ? {
            id: entitlement.grant.id,
            featurePlan: entitlement.grant.featurePlan,
            status: entitlement.grant.status,
            endsAt: entitlement.grant.endsAt,
            daysRemaining: Math.max(
              0,
              Math.ceil((new Date(entitlement.grant.endsAt).getTime() - Date.now()) / (24 * 60 * 60 * 1000)),
            ),
            aiTokenCap: entitlement.grant.aiTokenCap,
          }
        : null,
      aiBudget,
    };

    // The enforced meter is token usage (Phase 5); legacy credits are
    // display-only and nothing consumes them.
    let tokenUsage = null;
    try {
      const usage = await getUsage(db as any, workspaceId);
      // Trial workspaces see their trial budget here (Blueprint 3
      // Phase 3, D1) — the same number the pre-flight gate enforces —
      // never the full plan budget.
      const budget = aiBudget;
      tokenUsage = {
        month: monthKey(),
        used: usage.total,
        input: usage.input,
        output: usage.output,
        budget,
        isTrial: isTrialingWorkspace(ws as any),
        remaining: Math.max(0, budget - usage.total),
        pct: budget > 0 ? Math.round((usage.total / budget) * 100) : 0,
      };
    } catch {
      // Non-fatal: billing status still returns without usage.
    }

    return res.json({
      plan: currentPlan,
      planName: config.name,
      entitlement: entitlementBlock,
      creditsUsed: (ws as any)?.creditsUsed ?? 0,
      creditsLimit: (ws as any)?.creditsLimit ?? config.creditsLimit,
      tokenUsage,
      trialEndsAt: (ws as any)?.trialEndsAt ?? null,
      subscriptionStatus: (ws as any)?.subscriptionStatus ?? null,
      subscription: activeSubscription,
      paymentMethod: paymentMethod?.card ? {
        brand: paymentMethod.card.brand,
        last4: paymentMethod.card.last4,
        expMonth: paymentMethod.card.exp_month,
        expYear: paymentMethod.card.exp_year,
      } : null,
    });
  } catch (error: any) {
    console.error('[Stripe] Subscription status error:', error);
    return res.status(500).json({ error: error.message || 'Failed to retrieve subscription status.' });
  }
});

// ── 4. Invoices List ─────────────────────────────────────────────────────────
router.get('/billing/invoices', async (req: Request, res: Response) => {
  try {
    const workspaceId = (req as any).workspaceId;
    if (!workspaceId) return res.status(401).json({ error: 'Workspace context required' });
    const ws = await (db as any).workspace.findUnique({ where: { id: workspaceId } });

    if (!ws?.stripeCustomerId || !process.env.STRIPE_SECRET_KEY) {
      return res.json({ invoices: [] });
    }

    const stripe = getStripe();
    const invoices = await stripe.invoices.list({
      customer: ws.stripeCustomerId,
      limit: 10,
    });

    const formatted = invoices.data.map(inv => ({
      id: inv.number || inv.id,
      date: new Date(inv.created * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
      amount: `$${((inv.amount_paid || inv.total) / 100).toFixed(2)}`,
      status: inv.status === 'paid' ? 'Paid' : inv.status || 'Pending',
      pdfUrl: inv.invoice_pdf || inv.hosted_invoice_url,
    }));

    return res.json({ invoices: formatted });
  } catch (error: any) {
    console.error('[Stripe] Invoices error:', error);
    return res.status(500).json({ error: error.message || 'Failed to load invoices.' });
  }
});

// ── 4b. Stripe Connect — customer payment routing ────────────────────────────
// Each workspace's customers pay the workspace's own connected account
// (direct charges; payouts to its bank), never Stone's platform account.
// Owner/admin only: onboarding involves identity + bank details on
// Stripe's hosted flow. No STRIPE_SECRET_KEY = honest 503.
function sendConnectError(res: Response, err: any, fallback: string) {
  if (err instanceof ConnectNotConfiguredError) {
    return res.status(503).json({ error: err.message, code: err.code });
  }
  return res.status(500).json({ error: err?.message || fallback });
}

router.get('/billing/connect/status', requireRole('admin', 'owner'), async (req: Request, res: Response) => {
  try {
    const workspaceId = (req as any).workspaceId;
    // ?refresh=1 re-reads the account from Stripe (return from onboarding).
    const routing = req.query.refresh === '1'
      ? await refreshConnectStatus(workspaceId)
      : await getPaymentRouting(workspaceId);
    return res.json(routing);
  } catch (error: any) {
    return sendConnectError(res, error, 'Failed to load Stripe payout status');
  }
});

router.post('/billing/connect/onboarding-link', requireRole('admin', 'owner'), async (req: Request, res: Response) => {
  try {
    const workspaceId = (req as any).workspaceId;
    return res.json(await createConnectOnboardingLink(workspaceId));
  } catch (error: any) {
    return sendConnectError(res, error, 'Failed to start Stripe payout setup');
  }
});

router.post('/billing/connect/dashboard-link', requireRole('admin', 'owner'), async (req: Request, res: Response) => {
  try {
    const workspaceId = (req as any).workspaceId;
    return res.json(await createConnectDashboardLink(workspaceId));
  } catch (error: any) {
    return sendConnectError(res, error, 'Failed to open Stripe dashboard');
  }
});

// ── 5. CRM Client Invoicing (Deals/Opportunities) ────────────────────────────
// Unified Phase 5: this legacy endpoint now creates a real CustomerInvoice
// record (line-item snapshot from the deal) and sends it through the
// customer-workflows service — Gmail + public status link, plus a Stripe
// hosted invoice when STRIPE_SECRET_KEY is configured. The old version
// fired a Stripe invoice from a manual amount and stored nothing, so the
// invoice was invisible in-app and its payment never emitted
// payment.received (the webhook resolved the workspace by the Stone
// subscription customer). Response keeps { success, invoiceId } for
// compat; invoiceId is the local CustomerInvoice id.
router.post('/stripe/create-payment-intent', validate(createPaymentIntentSchema), requireRole('admin', 'owner'), async (req: Request, res: Response) => {
  try {
    const { amount, dealId } = req.body;
    const workspaceId = (req as any).workspaceId;
    const userId = (req as any).userId || 'system';
    const invoice = await createInvoice(workspaceId, userId, {
      dealId,
      amountCents: Math.round(amount * 100),
    });
    const sent = await sendInvoice(workspaceId, userId, invoice.id);
    return res.json({
      success: true,
      invoiceId: invoice.id,
      stripeInvoiceId: sent.invoice.stripeInvoiceId ?? null,
      invoiceLink: sent.invoiceLink,
      paymentConfigured: sent.paymentConfigured,
      paymentRouting: sent.paymentRouting,
      ...(sent.warning ? { warning: sent.warning } : {}),
    });
  } catch (error: any) {
    if (error instanceof CustomerWorkflowError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error('Stripe error:', error);
    return sendBillingError(res, error, 'Failed to generate invoice');
  }
});

// ── 6. Standalone Public Webhook Handler ─────────────────────────────────────
// SECURITY: in production, a missing/invalid signature is a 400 —
// the handler NEVER processes an unverified body there (an attacker
// could otherwise POST fake subscription events and activate plans).
// The unverified path exists only in non-production, for local dev,
// and logs a warning every time it fires. The webhook secret comes
// from STRIPE_WEBHOOK_SECRET only; no fallback secret lives in code.
// NOTE: server.ts captures the raw body BEFORE express.json() (pre-json
// middleware for /api/webhooks/stripe + /api/stripe/webhook) and stores it
// on req.rawBody — constructEvent needs the raw bytes, and a parsed object
// body always fails verification. Before 2026-11-07 the handler got the
// parsed object (route-level raw() after json() is a no-op), so EVERY
// production event 400'd. Fixed in agent/webhook-raw-body-fix.
/**
 * Email the workspace owner that their trial is ending (Tier 2 fix 3).
 * Best-effort only: the owner's email lives in Clerk (the User table
 * has no email column), and the send goes through the workspace's
 * active Gmail connection. Any step can fail — no Clerk configured in
 * dev, no Gmail connected — so the caller logs failures and moves on;
 * the webhook itself never fails because of this.
 */
async function notifyTrialEnding(ws: {
  id: string;
  ownerId: string;
  name: string;
  trialEndsAt?: Date | null;
}): Promise<void> {
  const { clerkClient } = await import('@clerk/express');
  const clerkUser = await clerkClient.users.getUser(ws.ownerId);
  const ownerEmail =
    clerkUser?.emailAddresses?.find((e: any) => e.id === clerkUser.primaryEmailAddressId)?.emailAddress ??
    clerkUser?.emailAddresses?.[0]?.emailAddress;
  if (!ownerEmail) {
    console.warn(`[Stripe Webhook] trial_will_end: no email address found for workspace ${ws.id} owner; skipping email.`);
    return;
  }
  const gmailConn = await (db as any).channelConnection.findFirst({
    where: { workspaceId: ws.id, provider: 'gmail', isActive: true },
  });
  if (!gmailConn) {
    console.warn(`[Stripe Webhook] trial_will_end: no active Gmail connection for workspace ${ws.id}; skipping email to ${ownerEmail}.`);
    return;
  }
  const trialEnd = ws.trialEndsAt ? new Date(ws.trialEndsAt) : null;
  const endLabel = trialEnd
    ? trialEnd.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
    : 'soon';
  const appUrl = process.env.PUBLIC_APP_URL || process.env.VITE_APP_URL || 'http://localhost:5173';
  const { sendGmailMessage } = await import('../services/channels/gmail.service.js');
  await sendGmailMessage(
    gmailConn.id,
    ownerEmail,
    'Your Stone AIO trial ends soon',
    `Hi,\n\nYour Stone AIO trial for the workspace "${ws.name}" ends on ${endLabel}. After that, the workspace moves to the Free plan unless you choose a paid plan.\n\nYou can pick a plan in Settings → Billing: ${appUrl}/settings?tab=billing\n\n— Stone AIO`,
  );
}

export async function stripeWebhookHandler(req: Request, res: Response) {
  const sig = req.headers['stripe-signature'];
  // Two endpoints in Stripe point here: the platform endpoint
  // (STRIPE_WEBHOOK_SECRET, Stone subscriptions) and the Connect
  // endpoint (STRIPE_CONNECT_WEBHOOK_SECRET, connected-account events
  // carrying event.account). Either secret may verify an event.
  const secrets = [process.env.STRIPE_WEBHOOK_SECRET, process.env.STRIPE_CONNECT_WEBHOOK_SECRET]
    .filter((v): v is string => Boolean(v));

  let event: Stripe.Event | null = null;

  try {
    const stripe = getStripe();

    if (sig && secrets.length) {
      let lastErr: any = null;
      for (const secret of secrets) {
        try {
          event = stripe.webhooks.constructEvent((req as any).rawBody ?? req.body, sig, secret);
          break;
        } catch (err: any) { lastErr = err; }
      }
      if (!event) throw lastErr || new Error('signature verification failed');
    } else if (process.env.NODE_ENV === 'production') {
      console.error('[Stripe Webhook] Rejected: missing signature or webhook secret in production.');
      return res.status(400).send('Webhook Error: signature verification required in production.');
    } else {
      console.warn('[Stripe Webhook] Processing UNVERIFIED body (non-production only).');
      event = typeof req.body === 'string' || Buffer.isBuffer(req.body)
        ? JSON.parse(req.body.toString())
        : req.body;
    }
  } catch (err: any) {
    console.error('[Stripe Webhook] Verification error:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  if (!event) {
    return res.status(400).send('Invalid event payload');
  }

  // P1.2: Check idempotency to prevent duplicate processing on retried webhooks
  if (event.id) {
    const isNew = await claimWebhookEvent('stripe', event.id, { type: event.type });
    if (!isNew) {
      console.log(`[Stripe Webhook] Duplicate event ${event.id} (${event.type}) ignored.`);
      return res.json({ received: true, duplicate: true });
    }
  }

  try {
    // Connect account lifecycle: sync charges/payouts flags so the
    // routing gate opens/closes without waiting for a manual refresh.
    if (event.type === 'account.updated') {
      await handleConnectAccountUpdated(event.data.object as any);
      if (event.id) await completeWebhookEvent('stripe', event.id);
      return res.json({ received: true });
    }
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;
        const workspaceId = session.client_reference_id || session.metadata?.workspaceId;
        const rawPlanId = session.metadata?.planId;
        // A missing or unknown plan id is a configuration error, not a
        // purchase — never fall back to a paid plan (Tier 2 fix 3).
        const planId = rawPlanId && isKnownPlan(rawPlanId) ? normalizePlan(rawPlanId) : null;
        const customerId = session.customer as string;
        const subscriptionId = session.subscription as string;

        if (workspaceId && session.payment_status !== 'paid') {
          console.warn(`[Stripe Webhook] checkout.session.completed unpaid (${session.payment_status}) for ${workspaceId}; granting nothing.`);
        } else if (workspaceId) {
          // Only record a subscription status Stripe actually returned —
          // never invent 'active' when no subscription was retrieved
          // (a checkout without one must not clobber a past_due status).
          let subscriptionStatus: string | undefined;
          let trialEndsAt: Date | undefined;
          try {
            const stripe = getStripe();
            if (subscriptionId) {
              const sub = await stripe.subscriptions.retrieve(subscriptionId);
              if (sub.status) subscriptionStatus = sub.status;
              if (sub.trial_end) trialEndsAt = new Date(sub.trial_end * 1000);
            }
          } catch {
            // Non-fatal: the workspace update below still records the plan.
          }
          if (!planId) {
            console.error(
              `[Stripe Webhook] checkout.session.completed for workspace ${workspaceId} has no valid metadata.planId (got ${JSON.stringify(rawPlanId ?? null)}) — leaving the plan unchanged.`,
            );
            // Record the Stripe linkage (factual) but grant NOTHING: no
            // plan change, no credits change, no activation trigger.
            await (db as any).workspace.update({
              where: { id: workspaceId },
              data: {
                stripeCustomerId: customerId || undefined,
                stripeSubscriptionId: subscriptionId || undefined,
                ...(subscriptionStatus ? { subscriptionStatus } : {}),
                ...(trialEndsAt ? { trialEndsAt } : {}),
              },
            }).catch((e: any) => console.error('[Stripe Webhook] Workspace update error:', e));
          } else {
            await (db as any).workspace.update({
              where: { id: workspaceId },
              data: {
                plan: planId,
                stripeCustomerId: customerId || undefined,
                stripeSubscriptionId: subscriptionId || undefined,
                ...(subscriptionStatus ? { subscriptionStatus } : {}),
                ...(trialEndsAt ? { trialEndsAt } : {}),
                creditsLimit: PLAN_CONFIGS[planId].creditsLimit,
              },
            }).catch((e: any) => console.error('[Stripe Webhook] Workspace update error:', e));

            await emitTrigger(workspaceId, 'subscription.activated', {
              planId,
              customerId,
              subscriptionId,
            }).catch(() => {});

            await convertGrantOnPaidCheckout(workspaceId, session.metadata?.grantId, 'webhook');
          }
        }
        break;
      }

      case 'customer.subscription.updated': {
        const sub = event.data.object as Stripe.Subscription;
        const customerId = sub.customer as string;
        const ws = customerId ? await (db as any).workspace.findFirst({ where: { stripeCustomerId: customerId } }) : null;
        if (ws) {
          // Portal plan changes carry the plan in subscription metadata.
          const metaPlan = (sub.metadata as any)?.planId;
          await (db as any).workspace.update({
            where: { id: ws.id },
            data: {
              ...(metaPlan && isKnownPlan(metaPlan) ? { plan: normalizePlan(metaPlan) } : {}),
              subscriptionStatus: sub.status,
              ...(sub.trial_end ? { trialEndsAt: new Date(sub.trial_end * 1000) } : {}),
            },
          }).catch(() => {});
          // Notification producer (Slice F): billing problem bell.
          if (['past_due', 'unpaid', 'incomplete'].includes(sub.status)) {
            await notifyBillingProblem(
              ws.id,
              'Billing problem: subscription ' + sub.status.replace('_', ' '),
              'Your subscription needs attention to keep paid features running. Open Billing to update your payment method.',
              `billing_problem:subscription:${sub.id}:${sub.status}`,
            );
          }
        }
        break;
      }

      case 'customer.subscription.deleted': {
        const sub = event.data.object as Stripe.Subscription;
        const customerId = sub.customer as string;
        const ws = customerId ? await (db as any).workspace.findFirst({ where: { stripeCustomerId: customerId } }) : null;
        if (ws) {
          await (db as any).workspace.update({
            where: { id: ws.id },
            data: {
              plan: 'free',
              subscriptionStatus: 'canceled',
              creditsLimit: PLAN_CONFIGS.free.creditsLimit,
            },
          }).catch(() => {});

          await emitTrigger(ws.id, 'subscription.canceled', {
            customerId,
            subscriptionId: sub.id,
          }).catch(() => {});
          await notifyBillingProblem(
            ws.id,
            'Subscription cancelled',
            'Your subscription was cancelled and this workspace is on the Free plan. Your data is intact — resubscribe any time.',
            `billing_problem:subscription_canceled:${sub.id}`,
          );
        }
        break;
      }

      case 'invoice.paid': {
        const invoice = event.data.object as Stripe.Invoice;
        // Customer invoice (workspace billing ITS customer) first: it
        // must never be treated as Stone subscription billing.
        if (await handleCustomerInvoiceStripeEvent('invoice.paid', invoice as any, (event as any).account ?? null)) break;
        const dealId = invoice.metadata?.dealId;

        const deal = dealId ? await db.deal.findFirst({ where: { id: dealId, ...(invoice.metadata?.workspaceId ? { workspaceId: invoice.metadata.workspaceId } : {}) }, include: { pipelineStage: { include: { pipeline: { include: { stages: true } } } } } }).catch(() => null) : null;
        if (deal) {
          const wonStage = (deal as any).pipelineStage?.pipeline?.stages?.find((st: any) => st.isWon || /won/i.test(st.name || ''));
          if (wonStage) await db.deal.update({ where: { id: deal.id }, data: { pipelineStageId: wonStage.id } });

          await db.activity.create({
            data: {
              dealId: deal.id,
              type: 'payment',
              title: 'Invoice Paid',
              notes: `Stripe invoice ${invoice.id} for $${((invoice.amount_paid || 0) / 100).toFixed(2)} was paid.`,
            }
          }).catch(() => {});
        }

        const customerId = invoice.customer as string;
        const ws = customerId ? await (db as any).workspace.findFirst({ where: { stripeCustomerId: customerId } }) : null;
        const workspaceId = ws?.id;

        if (workspaceId) {
          await emitTrigger(workspaceId, 'payment.received', {
            invoiceId: invoice.id,
            amount: (invoice.amount_paid || 0) / 100,
            currency: invoice.currency,
            customerId,
            paidAt: new Date().toISOString(),
          }).catch(console.error);
        } else {
          console.warn('[Stripe Webhook] payment.received: No workspace found for customer:', customerId);
        }
        break;
      }

      case 'invoice.payment_failed': {
        const invoice = event.data.object as Stripe.Invoice;
        // A customer's failed invoice is not the workspace's Stone
        // subscription going past due.
        if (await handleCustomerInvoiceStripeEvent('invoice.payment_failed', invoice as any, (event as any).account ?? null)) break;
        const customerId = invoice.customer as string;
        const ws = customerId ? await (db as any).workspace.findFirst({ where: { stripeCustomerId: customerId } }) : null;
        const workspaceId = ws?.id;

        if (workspaceId) {
          // The payment failed: the subscription is past due until Stripe
          // says otherwise. Stored here as well as on
          // customer.subscription.updated (Tier 2 fix 3).
          await (db as any).workspace.update({
            where: { id: workspaceId },
            data: { subscriptionStatus: 'past_due' },
          }).catch(() => {});
          await emitTrigger(workspaceId, 'payment.failed', {
            invoiceId: invoice.id,
            amount: (invoice.amount_due || 0) / 100,
            customerId,
          }).catch(console.error);
          await notifyBillingProblem(
            workspaceId,
            'Payment failed',
            `We could not collect $${((invoice.amount_due || 0) / 100).toFixed(2)}. Update your payment method in Billing to keep paid features running.`,
            `billing_problem:invoice:${invoice.id}`,
          );
        } else {
          console.warn('[Stripe Webhook] payment.failed: No workspace found for customer:', customerId);
        }
        break;
      }

      case 'customer.subscription.trial_will_end': {
        const sub = event.data.object as Stripe.Subscription;
        const customerId = sub.customer as string;
        const ws = customerId ? await (db as any).workspace.findFirst({ where: { stripeCustomerId: customerId } }) : null;
        if (ws) {
          // Record: fire the internal trigger so workflows can act on the
          // ending trial. Never change the plan or the stored status here.
          await emitTrigger(ws.id, 'trial.ending', {
            customerId,
            subscriptionId: sub.id,
            trialEndsAt: sub.trial_end ? new Date(sub.trial_end * 1000).toISOString() : undefined,
          }).catch(() => {});
          // Notify: email the workspace owner when possible. Any failure
          // is logged, never fatal to the webhook.
          await notifyTrialEnding(ws).catch((e: any) =>
            console.warn('[Stripe Webhook] trial_will_end notify failed (non-fatal):', e?.message || String(e)),
          );
        }
        break;
      }

      default:
        break;
    }

    if (event.id) await completeWebhookEvent('stripe', event.id);
    return res.json({ received: true });
  } catch (e: any) {
    if (event.id) await releaseWebhookEvent('stripe', event.id);
    console.error('[Stripe Webhook] Processing error:', e);
    return res.status(500).send('Server Error');
  }
}

export default router;
