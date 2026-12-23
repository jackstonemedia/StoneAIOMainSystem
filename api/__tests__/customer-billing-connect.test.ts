/**
 * Customer billing payment routing (Stripe Connect, 2026-12-23).
 *
 * The regression this locks down: customer invoices used to be created
 * on Stone's platform Stripe account, so client money settled to Stone.
 * Now: no connected account (or incomplete onboarding) = no Stripe
 * invoice anywhere + honest warning; ready = every Stripe call carries
 * { stripeAccount }; webhook events from the wrong account never mark
 * an invoice paid; legacy platform pay links are suppressed.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const state = vi.hoisted(() => ({
  rows: {} as Record<string, any[]>,
  sentMail: [] as any[],
  stripeCalls: [] as Array<{ method: string; data: any; opts: any }>,
  accounts: {} as Record<string, any>,
  seq: 0,
}));

function matchWhere(row: any, where: any): boolean {
  if (!where) return true;
  return Object.entries<any>(where).every(([k, v]) => row[k] === v);
}
function model(name: string) {
  const rows = () => (state.rows[name] ??= []);
  const withIncludes = (row: any, include: any) => {
    if (!row || !include) return row;
    const out = { ...row };
    for (const rel of Object.keys(include)) {
      const table = { contact: 'contact', deal: 'deal' }[rel];
      if (table && row[`${rel}Id`]) out[rel] = (state.rows[table] || []).find((r) => r.id === row[`${rel}Id`]) ?? null;
      if (rel === 'lineItems') out.lineItems = [];
    }
    return out;
  };
  return {
    findMany: vi.fn(async ({ where, include }: any = {}) => rows().filter((r) => matchWhere(r, where)).map((r) => withIncludes(r, include))),
    findFirst: vi.fn(async ({ where, include }: any = {}) => withIncludes(rows().find((r) => matchWhere(r, where)) ?? null, include)),
    findUnique: vi.fn(async ({ where, include }: any = {}) => withIncludes(rows().find((r) => matchWhere(r, where)) ?? null, include)),
    create: vi.fn(async ({ data }: any) => {
      const row = { id: `${name}_${++state.seq}`, createdAt: new Date(), updatedAt: new Date(), ...data };
      rows().push(row);
      return row;
    }),
    update: vi.fn(async ({ where, data }: any) => {
      const row = rows().find((r) => matchWhere(r, where));
      if (!row) throw new Error('not found');
      Object.assign(row, data, { updatedAt: new Date() });
      return row;
    }),
  };
}

vi.mock('../../infrastructure/database/client.js', () => {
  const cache: Record<string, any> = {};
  return { db: new Proxy({}, { get: (_t, prop: string) => (cache[prop] ??= model(prop)) }) };
});
vi.mock('../services/trigger-emitter.service.js', () => ({ emitTrigger: vi.fn(async () => {}) }));
vi.mock('../services/notifications/producers.service.js', () => ({
  notify: vi.fn(async () => ({ id: 'n1' })),
  notifyBillingProblem: vi.fn(async () => null),
}));
vi.mock('../services/channels/gmail.service.js', () => ({
  sendGmailMessage: vi.fn(async (_c: string, to: string, subject: string, body: string) => {
    state.sentMail.push({ to, subject, body });
    return { messageId: 'm1', threadId: 't1' };
  }),
}));
vi.mock('../services/workspace-config.service.js', () => ({
  getWorkspaceConfig: vi.fn(async () => ({ businessName: 'Acme Plumbing', senderName: 'Acme Plumbing' })),
}));
vi.mock('stripe', () => ({
  default: class FakeStripe {
    customers = {
      list: vi.fn(async (data: any, opts: any) => { state.stripeCalls.push({ method: 'customers.list', data, opts }); return { data: [] }; }),
      create: vi.fn(async (data: any, opts: any) => { state.stripeCalls.push({ method: 'customers.create', data, opts }); return { id: `cus_${++state.seq}`, ...data }; }),
    };
    invoiceItems = {
      create: vi.fn(async (data: any, opts: any) => { state.stripeCalls.push({ method: 'invoiceItems.create', data, opts }); return { id: `ii_${++state.seq}` }; }),
    };
    invoices = {
      create: vi.fn(async (data: any, opts: any) => {
        state.stripeCalls.push({ method: 'invoices.create', data, opts });
        return { id: `in_${++state.seq}`, ...data, hosted_invoice_url: null, invoice_pdf: null };
      }),
      sendInvoice: vi.fn(async (id: string, _params: any, opts: any) => {
        state.stripeCalls.push({ method: 'invoices.sendInvoice', data: { id }, opts });
        return { id, hosted_invoice_url: `https://invoice.stripe.test/${id}`, invoice_pdf: `https://invoice.stripe.test/${id}.pdf` };
      }),
    };
    accounts = {
      create: vi.fn(async (data: any, opts: any) => {
        state.stripeCalls.push({ method: 'accounts.create', data, opts });
        const acct = { id: `acct_new${++state.seq}`, charges_enabled: false, payouts_enabled: false, details_submitted: false, metadata: data.metadata };
        state.accounts[acct.id] = acct;
        return acct;
      }),
      retrieve: vi.fn(async (id: string) => state.accounts[id]),
      createLoginLink: vi.fn(async (id: string) => ({ url: `https://connect.stripe.test/${id}` })),
    };
    accountLinks = {
      create: vi.fn(async (data: any) => {
        state.stripeCalls.push({ method: 'accountLinks.create', data, opts: undefined });
        return { url: `https://connect.stripe.test/onboard/${data.account}` };
      }),
    };
  },
}));

import * as svc from '../services/customer-workflows.service.js';
import {
  paymentRoutingFor,
  createConnectOnboardingLink,
  refreshConnectStatus,
  handleConnectAccountUpdated,
  applicationFeeCents,
} from '../services/billing/connect.js';

function seed(wsOverrides: Record<string, any> = {}) {
  state.rows = {
    workspace: [{ id: 'ws1', name: 'Acme Plumbing', ownerId: 'owner1', stripeCustomerId: 'cus_stone_sub', ...wsOverrides }],
    workspaceMember: [],
    contact: [{ id: 'c1', workspaceId: 'ws1', firstName: 'Dana', lastName: 'Lee', email: 'dana@example.com', dndEnabled: false }],
    deal: [{ id: 'd1', workspaceId: 'ws1', title: 'Water heater install', amount: 1650, currency: 'USD', contactId: 'c1', companyId: null, status: 'open' }],
    opportunityLineItem: [],
    channelConnection: [{ id: 'gmail1', workspaceId: 'ws1', provider: 'gmail', isActive: true }],
  };
  state.sentMail = [];
  state.stripeCalls = [];
  state.accounts = {};
}

beforeEach(() => {
  seed();
  process.env.STRIPE_SECRET_KEY = 'sk_test_fake';
  delete process.env.STRIPE_CONNECT_APPLICATION_FEE_BPS;
});
afterEach(() => {
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.STRIPE_CONNECT_APPLICATION_FEE_BPS;
});

async function createAndSend() {
  const inv = await svc.createInvoice('ws1', 'owner1', { dealId: 'd1' });
  return svc.sendInvoice('ws1', 'owner1', inv.id);
}

describe('payment routing gate', () => {
  it('routing decision matrix', () => {
    expect(paymentRoutingFor({}, false).state).toBe('not_configured');
    expect(paymentRoutingFor({}, true).state).toBe('not_connected');
    expect(paymentRoutingFor({ stripeConnectAccountId: 'acct_1' }, true).state).toBe('onboarding_incomplete');
    expect(paymentRoutingFor({ stripeConnectAccountId: 'acct_1', stripeConnectChargesEnabled: true }, true).state).toBe('onboarding_incomplete');
    const ready = paymentRoutingFor(
      { stripeConnectAccountId: 'acct_1', stripeConnectChargesEnabled: true, stripeConnectPayoutsEnabled: true }, true);
    expect(ready.state).toBe('ready');
    expect(ready.paymentConfigured).toBe(true);
  });

  it('platform key set but workspace not connected: NO Stripe invoice created, honest warning, no pay link', async () => {
    const sent = await createAndSend();
    expect(state.stripeCalls).toHaveLength(0);
    expect(sent.paymentConfigured).toBe(false);
    expect(sent.paymentRouting).toBe('not_connected');
    expect(sent.warning).toContain('Connect Stripe');
    expect(sent.invoice.hostedInvoiceUrl).toBeNull();
    expect(sent.invoice.stripeInvoiceId).toBeFalsy();
    expect(state.sentMail[0].body).toContain('Online payment is not set up yet');
    expect(state.sentMail[0].body).not.toContain('Pay online:');
  });

  it('onboarding incomplete: still no Stripe invoice, warning says finish setup', async () => {
    seed({ stripeConnectAccountId: 'acct_1', stripeConnectChargesEnabled: false, stripeConnectPayoutsEnabled: false });
    const sent = await createAndSend();
    expect(state.stripeCalls).toHaveLength(0);
    expect(sent.paymentRouting).toBe('onboarding_incomplete');
    expect(sent.warning).toContain('Finish Stripe payout setup');
  });

  it('ready: every Stripe call carries stripeAccount, invoice stores it, pay link surfaces', async () => {
    seed({ stripeConnectAccountId: 'acct_ws1', stripeConnectChargesEnabled: true, stripeConnectPayoutsEnabled: true });
    const sent = await createAndSend();
    expect(sent.paymentConfigured).toBe(true);
    expect(sent.paymentRouting).toBe('ready');
    expect(sent.warning).toBeUndefined();
    expect(sent.invoice.stripeAccountId).toBe('acct_ws1');
    expect(sent.invoice.hostedInvoiceUrl).toContain('invoice.stripe.test');
    expect(state.sentMail[0].body).toContain('Pay online:');
    expect(state.stripeCalls.length).toBeGreaterThan(0);
    for (const call of state.stripeCalls) {
      expect(call.opts, `${call.method} must carry stripeAccount`).toEqual({ stripeAccount: 'acct_ws1' });
    }
    // No application fee by default.
    const create = state.stripeCalls.find((c) => c.method === 'invoices.create');
    expect(create.data.application_fee_amount).toBeUndefined();
  });

  it('application fee only when env bps set', async () => {
    expect(applicationFeeCents(10000)).toBe(0);
    process.env.STRIPE_CONNECT_APPLICATION_FEE_BPS = '100';
    expect(applicationFeeCents(10000)).toBe(100);
    seed({ stripeConnectAccountId: 'acct_ws1', stripeConnectChargesEnabled: true, stripeConnectPayoutsEnabled: true });
    await createAndSend();
    const create = state.stripeCalls.find((c) => c.method === 'invoices.create');
    expect(create.data.application_fee_amount).toBe(1650);
  });

  it('legacy platform-account pay link is suppressed on present + public page + resend', async () => {
    const inv = await svc.createInvoice('ws1', 'owner1', { dealId: 'd1' });
    const row = state.rows.customerInvoice[0];
    Object.assign(row, {
      status: 'sent', stripeInvoiceId: 'in_legacy_platform', stripeAccountId: null,
      hostedInvoiceUrl: 'https://invoice.stripe.test/legacy', invoicePdfUrl: 'https://invoice.stripe.test/legacy.pdf',
    });
    const listed = await svc.listInvoices('ws1', { dealId: 'd1' });
    expect(listed[0].hostedInvoiceUrl).toBeNull();
    const sent = await svc.sendInvoice('ws1', 'owner1', inv.id);
    expect(state.stripeCalls).toHaveLength(0);
    expect(sent.invoice.hostedInvoiceUrl).toBeNull();
    expect(state.sentMail[0].body).not.toContain('legacy');
    expect(row.hostedInvoiceUrl).toBeNull();
  });
});

describe('connect onboarding + webhook sync', () => {
  it('onboarding creates Express account once with workspace metadata + idempotency, returns link', async () => {
    const first = await createConnectOnboardingLink('ws1');
    expect(first.url).toContain('connect.stripe.test/onboard/');
    expect(first.routing.state).toBe('onboarding_incomplete');
    const create = state.stripeCalls.find((c) => c.method === 'accounts.create');
    expect(create.data.type).toBe('express');
    expect(create.data.metadata.workspaceId).toBe('ws1');
    expect(create.opts.idempotencyKey).toBe('connect-account:ws1');
    await createConnectOnboardingLink('ws1');
    expect(state.stripeCalls.filter((c) => c.method === 'accounts.create')).toHaveLength(1);
  });

  it('refresh + account.updated flip the gate to ready', async () => {
    const { routing } = await createConnectOnboardingLink('ws1');
    const acctId = routing.stripeAccountId!;
    state.accounts[acctId] = { id: acctId, charges_enabled: true, payouts_enabled: true, details_submitted: true, metadata: { workspaceId: 'ws1' } };
    expect((await refreshConnectStatus('ws1')).state).toBe('ready');

    seed({ stripeConnectAccountId: 'acct_9' });
    const handled = await handleConnectAccountUpdated({
      id: 'acct_9', charges_enabled: true, payouts_enabled: true, details_submitted: true, metadata: { workspaceId: 'ws1' },
    });
    expect(handled).toBe(true);
    expect(state.rows.workspace[0].stripeConnectChargesEnabled).toBe(true);
    expect(await handleConnectAccountUpdated({ id: 'acct_unknown', charges_enabled: true, payouts_enabled: true })).toBe(false);
  });

  it('webhook paid from wrong account (or platform) never marks connected invoice paid', async () => {
    seed({ stripeConnectAccountId: 'acct_ws1', stripeConnectChargesEnabled: true, stripeConnectPayoutsEnabled: true });
    const sent = await createAndSend();
    const stripeInvoiceId = sent.invoice.stripeInvoiceId;
    const meta = { customerInvoiceId: sent.invoice.id, workspaceId: 'ws1' };
    expect(await svc.handleCustomerInvoiceStripeEvent('invoice.paid',
      { id: stripeInvoiceId, amount_paid: 165000, metadata: meta }, 'acct_attacker')).toBe(true);
    expect(state.rows.customerInvoice[0].status).toBe('sent');
    expect(await svc.handleCustomerInvoiceStripeEvent('invoice.paid',
      { id: stripeInvoiceId, amount_paid: 165000, metadata: meta }, null)).toBe(true);
    expect(state.rows.customerInvoice[0].status).toBe('sent');
    expect(await svc.handleCustomerInvoiceStripeEvent('invoice.paid',
      { id: stripeInvoiceId, amount_paid: 165000, metadata: meta }, 'acct_ws1')).toBe(true);
    expect(state.rows.customerInvoice[0].status).toBe('paid');
    // Unknown Connect invoice is claimed, never falls to subscription handling.
    expect(await svc.handleCustomerInvoiceStripeEvent('invoice.paid',
      { id: 'in_unknown', amount_paid: 1, metadata: {} }, 'acct_other')).toBe(true);
    expect(await svc.handleCustomerInvoiceStripeEvent('invoice.paid',
      { id: 'in_stone_sub', amount_paid: 4900, metadata: {} }, null)).toBe(false);
  });
});
