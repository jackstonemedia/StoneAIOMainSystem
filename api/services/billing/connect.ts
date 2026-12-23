/**
 * Stripe Connect — customer payment routing (2026-12-23).
 *
 * A workspace's customers pay the WORKSPACE, never Stone. Each workspace
 * gets its own Stripe Express connected account; customer invoices are
 * direct charges on that account ({ stripeAccount } on every call), so
 * funds settle to the business and pay out to its bank. Stone's platform
 * account is only for Stone subscription billing.
 *
 * Honest gate: until a workspace's connected account has charges +
 * payouts enabled, routing is not "ready" and NO Stripe invoice is
 * created anywhere — invoices go out via Gmail with the public status
 * page and no pay link. There is deliberately no platform fallback.
 */
import Stripe from 'stripe';
import { db } from '../../../infrastructure/database/client.js';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const prisma = db as unknown as Record<string, Row>;

export type PaymentRoutingState =
  | 'not_configured' // Stone has no STRIPE_SECRET_KEY yet
  | 'not_connected' // workspace never started Connect onboarding
  | 'onboarding_incomplete' // account exists, charges/payouts not enabled
  | 'ready'; // direct charges can be created on the connected account

export interface PaymentRouting {
  state: PaymentRoutingState;
  /** True only in `ready` — the only state that may create a pay link. */
  paymentConfigured: boolean;
  stripeAccountId: string | null;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
  /** Plain-language next step, safe to show the workspace owner. */
  message: string;
}

export class ConnectNotConfiguredError extends Error {
  code = 'CONNECT_NOT_CONFIGURED';
  constructor() {
    super('Stripe is not configured on Stone AIO yet, so customer card payments cannot be set up. Invoices can still be emailed without a pay link.');
  }
}

export function getPlatformStripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  return new Stripe(key, { apiVersion: '2026-04-22.dahlia' } as unknown as ConstructorParameters<typeof Stripe>[1]);
}

function publicBaseUrl(): string {
  return (process.env.PUBLIC_APP_URL || process.env.VITE_APP_URL || 'http://localhost:5173').replace(/\/+$/, '');
}

/** Pure routing decision — the gate every customer-payment path uses. */
export function paymentRoutingFor(
  workspace: Row | null | undefined,
  platformConfigured: boolean = Boolean(process.env.STRIPE_SECRET_KEY),
): PaymentRouting {
  const stripeAccountId = workspace?.stripeConnectAccountId ?? null;
  const chargesEnabled = Boolean(workspace?.stripeConnectChargesEnabled);
  const payoutsEnabled = Boolean(workspace?.stripeConnectPayoutsEnabled);
  const detailsSubmitted = Boolean(workspace?.stripeConnectDetailsSubmitted);
  const base = { stripeAccountId, chargesEnabled, payoutsEnabled, detailsSubmitted };
  if (!platformConfigured) {
    return {
      ...base, state: 'not_configured', paymentConfigured: false,
      message: 'Stripe is not configured on Stone AIO yet, so online card payment is unavailable. Invoices are emailed without a pay link.',
    };
  }
  if (!stripeAccountId) {
    return {
      ...base, state: 'not_connected', paymentConfigured: false,
      message: 'Connect Stripe in Settings → Integrations → Customer payments so customers pay your business directly into your bank account. Until then, invoices are emailed without an online pay link — customer money never routes through Stone AIO.',
    };
  }
  if (!chargesEnabled || !payoutsEnabled) {
    return {
      ...base, state: 'onboarding_incomplete', paymentConfigured: false,
      message: 'Finish Stripe payout setup in Settings → Integrations → Customer payments (identity/bank details). Until Stripe enables charges and payouts for your account, invoices are emailed without an online pay link.',
    };
  }
  return {
    ...base, state: 'ready', paymentConfigured: true,
    message: 'Customer card payments go directly to your Stripe account and pay out to your bank.',
  };
}

export async function getPaymentRouting(workspaceId: string): Promise<PaymentRouting> {
  const ws = await prisma.workspace.findUnique({ where: { id: workspaceId } }).catch(() => null);
  return paymentRoutingFor(ws);
}

async function persistAccountFlags(workspaceId: string, account: Row) {
  const ready = Boolean(account.charges_enabled && account.payouts_enabled);
  await prisma.workspace.update({
    where: { id: workspaceId },
    data: {
      stripeConnectAccountId: account.id,
      stripeConnectChargesEnabled: Boolean(account.charges_enabled),
      stripeConnectPayoutsEnabled: Boolean(account.payouts_enabled),
      stripeConnectDetailsSubmitted: Boolean(account.details_submitted),
      ...(ready ? { stripeConnectOnboardedAt: new Date() } : {}),
    },
  });
}

/**
 * Start/resume Express onboarding. Creates the connected account once
 * (idempotency key per workspace so a double-click cannot mint two),
 * then returns a fresh account link. The owner completes KYC/bank
 * details on Stripe's hosted flow — Stone never sees them.
 */
export async function createConnectOnboardingLink(workspaceId: string): Promise<{ url: string; routing: PaymentRouting }> {
  const stripe = getPlatformStripe();
  if (!stripe) throw new ConnectNotConfiguredError();
  const ws = await prisma.workspace.findUnique({ where: { id: workspaceId } });
  if (!ws) throw new Error('Workspace not found.');
  let accountId: string | null = ws.stripeConnectAccountId ?? null;
  if (!accountId) {
    const account = await stripe.accounts.create(
      {
        type: 'express',
        capabilities: {
          card_payments: { requested: true },
          transfers: { requested: true },
        },
        business_profile: { name: ws.name || undefined },
        metadata: { workspaceId },
      } as Stripe.AccountCreateParams,
      { idempotencyKey: `connect-account:${workspaceId}` },
    );
    accountId = account.id;
    await persistAccountFlags(workspaceId, account as unknown as Row);
  }
  const base = publicBaseUrl();
  const link = await stripe.accountLinks.create({
    account: accountId,
    type: 'account_onboarding',
    refresh_url: `${base}/settings?tab=integrations&stripe_connect=refresh`,
    return_url: `${base}/settings?tab=integrations&stripe_connect=return`,
  });
  return { url: link.url, routing: await getPaymentRouting(workspaceId) };
}

/** Re-read the account from Stripe and persist flags (return-from-Stripe). */
export async function refreshConnectStatus(workspaceId: string): Promise<PaymentRouting> {
  const stripe = getPlatformStripe();
  const ws = await prisma.workspace.findUnique({ where: { id: workspaceId } }).catch(() => null);
  if (!stripe || !ws?.stripeConnectAccountId) return paymentRoutingFor(ws);
  const account = await stripe.accounts.retrieve(ws.stripeConnectAccountId);
  // An account whose metadata names another workspace is never adopted.
  if (account.metadata?.workspaceId && account.metadata.workspaceId !== workspaceId) {
    throw new Error('Connected Stripe account does not belong to this workspace.');
  }
  await persistAccountFlags(workspaceId, account as unknown as Row);
  return getPaymentRouting(workspaceId);
}

/** Express dashboard login link (payouts, refunds, tax forms live there). */
export async function createConnectDashboardLink(workspaceId: string): Promise<{ url: string }> {
  const stripe = getPlatformStripe();
  if (!stripe) throw new ConnectNotConfiguredError();
  const ws = await prisma.workspace.findUnique({ where: { id: workspaceId } });
  if (!ws?.stripeConnectAccountId) {
    throw new Error('Connect Stripe first — there is no payout account for this workspace yet.');
  }
  const link = await stripe.accounts.createLoginLink(ws.stripeConnectAccountId);
  return { url: link.url };
}

/**
 * `account.updated` Connect webhook: sync flags for the workspace that
 * owns this connected account. Returns false when no workspace owns it.
 */
export async function handleConnectAccountUpdated(account: Row): Promise<boolean> {
  if (!account?.id || !prisma.workspace?.findFirst) return false;
  const ws = await prisma.workspace.findFirst({
    where: { stripeConnectAccountId: account.id },
  }).catch(() => null);
  if (!ws) return false;
  if (account.metadata?.workspaceId && account.metadata.workspaceId !== ws.id) return false;
  await persistAccountFlags(ws.id, account);
  return true;
}

/**
 * Optional Stone application fee on customer payments, in basis points.
 * Default 0 — Stone takes nothing from customer payments until Jack
 * decides otherwise. Capped at 1000 bps (10%) as a sanity bound.
 */
export function applicationFeeCents(totalCents: number): number {
  const bps = Number(process.env.STRIPE_CONNECT_APPLICATION_FEE_BPS || 0);
  if (!Number.isFinite(bps) || bps <= 0) return 0;
  return Math.round((totalCents * Math.min(bps, 1000)) / 10_000);
}
