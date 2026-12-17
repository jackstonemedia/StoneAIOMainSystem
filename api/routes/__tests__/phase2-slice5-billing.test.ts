import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';

// Phase 2 Slice 5 — billing honesty: verify-session role + metadata
// workspace match + no Plus default, returnUrl allowlist, portal does
// not mint a customer for a workspace that never checked out.
const workspaceFindUnique = vi.fn();
const workspaceUpdate = vi.fn();
const memberFindFirst = vi.fn();
const sessionRetrieve = vi.fn();
const checkoutCreate = vi.fn();
const customerCreate = vi.fn();

vi.mock('../../../infrastructure/database/client.js', () => ({
  db: {
    workspace: {
      findUnique: (...a: any[]) => workspaceFindUnique(...a),
      findFirst: (...a: any[]) => workspaceFindUnique(...a),
      update: (...a: any[]) => workspaceUpdate(...a),
    },
    workspaceMember: { findFirst: (...a: any[]) => memberFindFirst(...a) },
  },
}));

vi.mock('stripe', () => ({
  default: class MockStripe {
    checkout = { sessions: {
      retrieve: (...a: any[]) => sessionRetrieve(...a),
      create: (...a: any[]) => checkoutCreate(...a),
    } };
    customers = { create: (...a: any[]) => customerCreate(...a) };
    billingPortal = { sessions: { create: vi.fn(async () => ({ url: 'https://portal.example' })) } };
    subscriptions = { retrieve: vi.fn(async () => ({ status: 'active' })) };
  },
}));

import billingRouter, { allowedReturnOrigin } from '../billing.routes.js';

function createApp(userRole = 'admin') {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).workspaceId = 'ws1';
    (req as any).userId = 'user-1';
    (req as any).userRole = userRole;
    next();
  });
  app.use('/api', billingRouter);
  return app;
}

const paidSession = (over: any = {}) => ({
  payment_status: 'paid',
  status: 'complete',
  client_reference_id: 'ws1',
  metadata: { workspaceId: 'ws1', planId: 'basic' },
  customer: 'cus_1',
  subscription: 'sub_1',
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  process.env.STRIPE_SECRET_KEY = 'sk_test_x';
  process.env.PUBLIC_APP_URL = 'https://app.stoneaio.example';
  workspaceFindUnique.mockResolvedValue({ id: 'ws1', name: 'WS', plan: 'free', stripeCustomerId: null, ownerId: 'user-1' });
  workspaceUpdate.mockResolvedValue({ id: 'ws1', plan: 'basic' });
  memberFindFirst.mockResolvedValue({ role: 'admin' });
  checkoutCreate.mockResolvedValue({ url: 'https://checkout.example', id: 'cs_1' });
});
afterEach(() => { delete process.env.PUBLIC_APP_URL; });

describe('verify-session', () => {
  it('success:true only for a paid session naming this workspace + a known plan', async () => {
    sessionRetrieve.mockResolvedValue(paidSession());
    const res = await request(createApp()).post('/api/billing/verify-session').send({ sessionId: 'cs_1' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.plan).toBe('basic');
  });

  it('verify success:false for an unpaid/incomplete session (no plan change)', async () => {
    sessionRetrieve.mockResolvedValue(paidSession({ payment_status: 'unpaid', status: 'open' }));
    const res = await request(createApp()).post('/api/billing/verify-session').send({ sessionId: 'cs_1' });
    expect(res.body.success).toBe(false);
    expect(workspaceUpdate).not.toHaveBeenCalled();
  });

  it('rejects a session with missing workspace metadata (never applied to caller)', async () => {
    sessionRetrieve.mockResolvedValue(paidSession({ client_reference_id: null, metadata: { planId: 'complete' } }));
    const res = await request(createApp()).post('/api/billing/verify-session').send({ sessionId: 'cs_1' });
    expect(res.status).toBe(403);
    expect(workspaceUpdate).not.toHaveBeenCalled();
  });

  it('rejects a session belonging to another workspace', async () => {
    sessionRetrieve.mockResolvedValue(paidSession({ client_reference_id: 'ws-other', metadata: { workspaceId: 'ws-other', planId: 'basic' } }));
    const res = await request(createApp()).post('/api/billing/verify-session').send({ sessionId: 'cs_1' });
    expect(res.status).toBe(403);
    expect(workspaceUpdate).not.toHaveBeenCalled();
  });

  it('no Plus default: missing/unknown plan metadata is an error', async () => {
    sessionRetrieve.mockResolvedValue(paidSession({ metadata: { workspaceId: 'ws1' } }));
    const res = await request(createApp()).post('/api/billing/verify-session').send({ sessionId: 'cs_1' });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(workspaceUpdate).not.toHaveBeenCalled();
  });

  it('requires admin/owner role', async () => {
    sessionRetrieve.mockResolvedValue(paidSession());
    memberFindFirst.mockResolvedValue({ role: 'member' });
    workspaceFindUnique.mockResolvedValue({ id: 'ws1', ownerId: 'someone-else' });
    const res = await request(createApp('member')).post('/api/billing/verify-session').send({ sessionId: 'cs_1' });
    expect(res.status).toBe(403);
    expect(workspaceUpdate).not.toHaveBeenCalled();
  });
});

describe('returnUrl allowlist', () => {
  it('allows the app origin, rejects foreign origins', () => {
    expect(allowedReturnOrigin('https://app.stoneaio.example')).toBe('https://app.stoneaio.example');
    expect(allowedReturnOrigin('https://evil.example/phish')).toBeNull();
    expect(allowedReturnOrigin('not a url')).toBeNull();
    expect(allowedReturnOrigin(undefined)).toBe('https://app.stoneaio.example');
  });

  it('checkout creation 400s on a foreign returnUrl (open redirect)', async () => {
    const res = await request(createApp())
      .post('/api/billing/create-checkout-session')
      .send({ planId: 'basic', returnUrl: 'https://evil.example' });
    expect(res.status).toBe(400);
    expect(checkoutCreate).not.toHaveBeenCalled();
  });
});

describe('customer portal', () => {
  it('does not mint a Stripe customer for a workspace that never checked out', async () => {
    const res = await request(createApp()).post('/api/billing/create-portal-session').send({});
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/No billing account yet/);
    expect(customerCreate).not.toHaveBeenCalled();
  });
});
