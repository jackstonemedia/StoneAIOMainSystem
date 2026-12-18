import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';

// Phase 3 Slice 4 — Stripe lifecycle honesty: no card trial at
// checkout (the beta access link is the trial path), grantId metadata
// + conversion marking, entitlement block on subscription-status,
// honest 503 without STRIPE_SECRET_KEY, past-due/cancel webhook states.
const workspaceFindUnique = vi.fn();
const workspaceFindFirst = vi.fn();
const workspaceUpdate = vi.fn();
const memberFindFirst = vi.fn();
const grantFindFirst = vi.fn();
const grantFindUnique = vi.fn();
const grantUpdate = vi.fn();
const auditCreate = vi.fn();
const checkoutCreate = vi.fn();
const sessionRetrieve = vi.fn();
const portalCreate = vi.fn();

vi.mock('../../../infrastructure/database/client.js', () => ({
  db: {
    workspace: {
      findUnique: (...a: any[]) => workspaceFindUnique(...a),
      findFirst: (...a: any[]) => workspaceFindFirst(...a),
      update: (...a: any[]) => workspaceUpdate(...a),
    },
    workspaceMember: { findFirst: (...a: any[]) => memberFindFirst(...a) },
    workspaceAccessGrant: {
      findFirst: (...a: any[]) => grantFindFirst(...a),
      findUnique: (...a: any[]) => grantFindUnique(...a),
      update: (...a: any[]) => grantUpdate(...a),
    },
    accessAuditEvent: { create: (...a: any[]) => auditCreate(...a) },
    agentTokenUsage: { findUnique: vi.fn(async () => null) },
    assistantUsage: { aggregate: vi.fn(async () => ({ _sum: { tokens: 0 } })) },
  },
}));

vi.mock('../../services/trigger-emitter.service.js', () => ({
  emitTrigger: vi.fn(async () => {}),
}));
vi.mock('../../../infrastructure/database/idempotency.js', () => ({
  claimWebhookEvent: vi.fn(async () => true), completeWebhookEvent: vi.fn(async () => {}), releaseWebhookEvent: vi.fn(async () => {}),
}));

vi.mock('stripe', () => ({
  default: class MockStripe {
    checkout = { sessions: {
      create: (...a: any[]) => checkoutCreate(...a),
      retrieve: (...a: any[]) => sessionRetrieve(...a),
    } };
    billingPortal = { sessions: { create: (...a: any[]) => portalCreate(...a) } };
    subscriptions = {
      retrieve: vi.fn(async () => ({ status: 'active' })),
      list: vi.fn(async () => ({ data: [] })),
    };
    paymentMethods = { retrieve: vi.fn(async () => ({})) };
    invoices = { list: vi.fn(async () => ({ data: [] })) };
    webhooks = { constructEvent: vi.fn(() => { throw new Error('bad signature'); }) };
  },
}));

import billingRouter, { stripeWebhookHandler } from '../billing.routes.js';

function createApp() {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).workspaceId = 'ws1';
    (req as any).userId = 'user-1';
    (req as any).userRole = 'admin';
    next();
  });
  app.use('/api', billingRouter);
  return app;
}

const DAY = 24 * 60 * 60 * 1000;
const activeGrant = (over: any = {}) => ({
  id: 'grant-1',
  workspaceId: 'ws1',
  featurePlan: 'complete',
  aiTokenCap: 2_500_000,
  status: 'active',
  startsAt: new Date(Date.now() - 5 * DAY),
  endsAt: new Date(Date.now() + 25 * DAY),
  ...over,
});

const freeWs = (over: any = {}) => ({
  id: 'ws1', name: 'WS', plan: 'free', subscriptionStatus: null,
  stripeCustomerId: null, stripeSubscriptionId: null, trialEndsAt: null,
  ownerId: 'user-1', creditsUsed: 0, creditsLimit: 500, ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  process.env.STRIPE_SECRET_KEY = 'sk_test_x';
  process.env.PUBLIC_APP_URL = 'https://app.stoneaio.example';
  delete process.env.STRIPE_WEBHOOK_SECRET;
  workspaceFindUnique.mockResolvedValue(freeWs());
  workspaceFindFirst.mockResolvedValue(freeWs({ stripeCustomerId: 'cus_1' }));
  workspaceUpdate.mockResolvedValue(freeWs());
  memberFindFirst.mockResolvedValue({ role: 'admin' });
  grantFindFirst.mockResolvedValue(null);
  grantFindUnique.mockResolvedValue(null);
  grantUpdate.mockImplementation(async ({ where, data }: any) => ({ id: where.id, ...data }));
  auditCreate.mockResolvedValue({});
  checkoutCreate.mockResolvedValue({ url: 'https://checkout.example', id: 'cs_1' });
  portalCreate.mockResolvedValue({ url: 'https://portal.example' });
});
afterEach(() => {
  delete process.env.PUBLIC_APP_URL;
  delete process.env.STRIPE_SECRET_KEY;
});

describe('checkout: no card trial, grant metadata', () => {
  it('creates a subscription checkout with no trial_period_days and no grantId without a grant', async () => {
    const res = await request(createApp())
      .post('/api/billing/create-checkout-session')
      .send({ planId: 'plus', returnUrl: 'https://app.stoneaio.example' });
    expect(res.status).toBe(200);
    const params = checkoutCreate.mock.calls[0][0];
    expect(params.mode).toBe('subscription');
    expect(params.subscription_data).not.toHaveProperty('trial_period_days');
    expect(JSON.stringify(params)).not.toContain('trial');
    expect(params.metadata).toEqual({ workspaceId: 'ws1', planId: 'plus' });
  });

  it('carries grantId in session + subscription metadata when a grant is active', async () => {
    grantFindFirst.mockResolvedValue(activeGrant());
    const res = await request(createApp())
      .post('/api/billing/create-checkout-session')
      .send({ planId: 'complete', returnUrl: 'https://app.stoneaio.example' });
    expect(res.status).toBe(200);
    const params = checkoutCreate.mock.calls[0][0];
    expect(params.metadata.grantId).toBe('grant-1');
    expect(params.subscription_data.metadata.grantId).toBe('grant-1');
    expect(params.subscription_data).not.toHaveProperty('trial_period_days');
  });
});

describe('no STRIPE_SECRET_KEY: honest 503, never a fake 500/success', () => {
  beforeEach(() => { delete process.env.STRIPE_SECRET_KEY; });

  it('checkout → 503 BILLING_NOT_CONFIGURED', async () => {
    const res = await request(createApp())
      .post('/api/billing/create-checkout-session')
      .send({ planId: 'plus', returnUrl: 'https://app.stoneaio.example' });
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('BILLING_NOT_CONFIGURED');
    expect(checkoutCreate).not.toHaveBeenCalled();
  });

  it('portal → 503 BILLING_NOT_CONFIGURED', async () => {
    const res = await request(createApp()).post('/api/billing/create-portal-session').send({});
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('BILLING_NOT_CONFIGURED');
    expect(portalCreate).not.toHaveBeenCalled();
  });

  it('verify-session → 503 BILLING_NOT_CONFIGURED', async () => {
    const res = await request(createApp())
      .post('/api/billing/verify-session')
      .send({ sessionId: 'cs_1' });
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('BILLING_NOT_CONFIGURED');
    expect(workspaceUpdate).not.toHaveBeenCalled();
  });
});

describe('grant conversion on paid checkout', () => {
  const paidSession = (over: any = {}) => ({
    payment_status: 'paid',
    status: 'complete',
    client_reference_id: 'ws1',
    metadata: { workspaceId: 'ws1', planId: 'plus', grantId: 'grant-1' },
    customer: 'cus_1',
    subscription: 'sub_1',
    ...over,
  });

  it('verify-session marks the grant converted and audits it', async () => {
    sessionRetrieve.mockResolvedValue(paidSession());
    grantFindUnique.mockResolvedValue(activeGrant());
    const res = await request(createApp())
      .post('/api/billing/verify-session')
      .send({ sessionId: 'cs_1' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(grantUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'grant-1' },
      data: expect.objectContaining({ status: 'converted' }),
    }));
    expect(auditCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ eventType: 'grant_converted', grantId: 'grant-1', workspaceId: 'ws1' }),
    }));
  });

  it('verify-session never converts another workspace\'s grant', async () => {
    sessionRetrieve.mockResolvedValue(paidSession());
    grantFindUnique.mockResolvedValue(activeGrant({ workspaceId: 'ws-other' }));
    grantFindFirst.mockResolvedValue(null);
    const res = await request(createApp())
      .post('/api/billing/verify-session')
      .send({ sessionId: 'cs_1' });
    expect(res.status).toBe(200);
    expect(grantUpdate).not.toHaveBeenCalled();
    expect(auditCreate).not.toHaveBeenCalled();
  });

  it('webhook checkout.session.completed marks the grant converted and audits it', async () => {
    grantFindUnique.mockResolvedValue(activeGrant());
    const req: any = {
      headers: {},
      body: {
        id: 'evt_1',
        type: 'checkout.session.completed',
        data: { object: paidSession() },
      },
    };
    const res: any = { status: vi.fn(() => res), send: vi.fn(() => res), json: vi.fn(() => res) };
    await stripeWebhookHandler(req, res);
    expect(res.json).toHaveBeenCalledWith({ received: true });
    expect(grantUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'grant-1' },
      data: expect.objectContaining({ status: 'converted' }),
    }));
    expect(auditCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ eventType: 'grant_converted', grantId: 'grant-1' }),
    }));
  });
});

describe('subscription-status entitlement block', () => {
  it('grant workspace: source grant, Complete effective, countdown + 2.5M aiBudget', async () => {
    grantFindFirst.mockResolvedValue(activeGrant());
    const res = await request(createApp()).get('/api/billing/subscription-status');
    expect(res.status).toBe(200);
    expect(res.body.plan).toBe('free'); // paid plan unchanged
    expect(res.body.entitlement).toMatchObject({
      source: 'grant',
      effectivePlan: 'complete',
      paidPlan: 'free',
      billingBlocked: false,
      aiBudget: 2_500_000,
    });
    expect(res.body.entitlement.grant).toMatchObject({
      id: 'grant-1', status: 'active', aiTokenCap: 2_500_000, daysRemaining: 25,
    });
    expect(res.body.entitlement.grant.endsAt).toBeTruthy();
    // The displayed token budget is the enforced one, not Free's 100k.
    expect(res.body.tokenUsage.budget).toBe(2_500_000);
  });

  it('paid active workspace: source paid, no grant, plan budget', async () => {
    workspaceFindUnique.mockResolvedValue(freeWs({ plan: 'plus', subscriptionStatus: 'active', stripeCustomerId: 'cus_1' }));
    const res = await request(createApp()).get('/api/billing/subscription-status');
    expect(res.body.entitlement).toMatchObject({
      source: 'paid', effectivePlan: 'plus', paidPlan: 'plus', grant: null, aiBudget: 2_500_000,
    });
  });

  it('past-due workspace gates to Free: source free, billingBlocked true', async () => {
    workspaceFindUnique.mockResolvedValue(freeWs({ plan: 'complete', subscriptionStatus: 'past_due', stripeCustomerId: 'cus_1' }));
    const res = await request(createApp()).get('/api/billing/subscription-status');
    expect(res.body.entitlement).toMatchObject({
      source: 'free', effectivePlan: 'free', paidPlan: 'free', billingBlocked: true,
    });
  });

  it('plain free workspace: source free, Free budget', async () => {
    const res = await request(createApp()).get('/api/billing/subscription-status');
    expect(res.body.entitlement).toMatchObject({
      source: 'free', effectivePlan: 'free', grant: null, aiBudget: 100_000,
    });
  });
});

describe('past-due / cancel webhook states gate honestly', () => {
  const webhook = async (type: string, object: any) => {
    const req: any = { headers: {}, body: { id: `evt_${type}`, type, data: { object } } };
    const res: any = { status: vi.fn(() => res), send: vi.fn(() => res), json: vi.fn(() => res) };
    await stripeWebhookHandler(req, res);
    return res;
  };

  it('invoice.payment_failed stores past_due', async () => {
    await webhook('invoice.payment_failed', { id: 'in_1', customer: 'cus_1', amount_due: 4900, metadata: {} });
    expect(workspaceUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'ws1' },
      data: { subscriptionStatus: 'past_due' },
    }));
  });

  it('customer.subscription.updated stores the Stripe status verbatim', async () => {
    await webhook('customer.subscription.updated', { id: 'sub_1', customer: 'cus_1', status: 'past_due', metadata: {} });
    expect(workspaceUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ subscriptionStatus: 'past_due' }),
    }));
  });

  it('customer.subscription.deleted drops the workspace to Free/canceled', async () => {
    await webhook('customer.subscription.deleted', { id: 'sub_1', customer: 'cus_1' });
    expect(workspaceUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'ws1' },
      data: expect.objectContaining({ plan: 'free', subscriptionStatus: 'canceled' }),
    }));
  });
});
