// Billing Core — plan guard middleware unit tests.
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../infrastructure/database/client.js', () => {
  return {
    db: {
      workspace: { findUnique: vi.fn() },
      workspaceAccessGrant: { findFirst: vi.fn(async () => null) },
    },
  };
});

import { db } from '../../../infrastructure/database/client.js';
import { requirePlan, assertPlan } from '../plan-guard.js';

function mockRes() {
  const res: any = {};
  res.status = vi.fn(() => res);
  res.json = vi.fn(() => res);
  return res;
}

describe('requirePlan', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('allows a Complete workspace into Complete features', async () => {
    (db.workspace.findUnique as any).mockResolvedValue({ plan: 'complete' });
    const req: any = { workspaceId: 'ws_1' };
    const res = mockRes();
    const next = vi.fn();
    await requirePlan('complete')(req, res, next);
    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });

  it('rejects a Plus workspace from Complete features with PLAN_REQUIRED', async () => {
    (db.workspace.findUnique as any).mockResolvedValue({ plan: 'plus' });
    const req: any = { workspaceId: 'ws_1' };
    const res = mockRes();
    const next = vi.fn();
    await requirePlan('complete')(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'PLAN_REQUIRED', requiredPlan: 'complete' }));
  });

  it('allows platform-admin-owned Free workspace into Plus automations/email gate', async () => {
    process.env.PLATFORM_ADMIN_USER_IDS = 'user_jack';
    try {
      (db.workspace.findUnique as any).mockResolvedValue({ plan: 'free', ownerId: 'user_jack' });
      const req: any = { workspaceId: 'ws_1' };
      const res = mockRes(); const next = vi.fn();
      await requirePlan('plus')(req, res, next);
      expect(next).toHaveBeenCalled();
      await expect(assertPlan('ws_1', 'complete')).resolves.toBeUndefined();
    } finally { delete process.env.PLATFORM_ADMIN_USER_IDS; }
  });

  it('still blocks a Free customer workspace from Plus gate', async () => {
    (db.workspace.findUnique as any).mockResolvedValue({ plan: 'free', ownerId: 'user_customer' });
    const req: any = { workspaceId: 'ws_1' };
    const res = mockRes(); const next = vi.fn();
    await requirePlan('plus')(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it('rejects without workspace context', async () => {
    const req: any = {};
    const res = mockRes();
    const next = vi.fn();
    await requirePlan('complete')(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('assertPlan throws with PLAN_REQUIRED for gated workspaces', async () => {
    (db.workspace.findUnique as any).mockResolvedValue({ plan: 'free' });
    await expect(assertPlan('ws_1', 'complete')).rejects.toThrow('PLAN_REQUIRED');
  });

  it('denial names Plus for email/automations on a Basic workspace', async () => {
    (db.workspace.findUnique as any).mockResolvedValue({ plan: 'basic', subscriptionStatus: 'active' });
    const req: any = { workspaceId: 'ws_1' };
    const res = mockRes();
    const next = vi.fn();
    await requirePlan('plus')(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'PLAN_REQUIRED',
        requiredPlan: 'plus',
        currentPlan: 'basic',
        error: 'This feature requires the plus plan or higher.',
      }),
    );
  });

  it('a Plus workspace passes the email/automations gate (Phase 3 flip)', async () => {
    (db.workspace.findUnique as any).mockResolvedValue({ plan: 'plus', subscriptionStatus: 'active' });
    const next = vi.fn();
    await requirePlan('plus')({ workspaceId: 'ws_1' } as any, mockRes(), next);
    expect(next).toHaveBeenCalled();
  });

  it('an active beta grant passes Complete gates on a Free workspace', async () => {
    (db.workspace.findUnique as any).mockResolvedValue({ plan: 'free', subscriptionStatus: 'inactive' });
    ((db as any).workspaceAccessGrant.findFirst as any).mockResolvedValue({
      id: 'gr_1', featurePlan: 'complete', aiTokenCap: 2_500_000, status: 'active',
      startsAt: new Date(Date.now() - 1000), endsAt: new Date(Date.now() + 86_400_000),
    });
    const next = vi.fn();
    await requirePlan('complete')({ workspaceId: 'ws_1' } as any, mockRes(), next);
    expect(next).toHaveBeenCalled();
    await expect(assertPlan('ws_1', 'complete')).resolves.toBeUndefined();
  });

  it('an expired grant no longer passes (lazy expiry → Free)', async () => {
    (db.workspace.findUnique as any).mockResolvedValue({ plan: 'free', subscriptionStatus: 'inactive' });
    // getActiveGrant filters endsAt > now in the query; an expired grant
    // therefore reads as null here.
    ((db as any).workspaceAccessGrant.findFirst as any).mockResolvedValue(null);
    const res = mockRes();
    const next = vi.fn();
    await requirePlan('plus')({ workspaceId: 'ws_1' } as any, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });
});
