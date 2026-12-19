// Phase 3 Slice 1 — entitlement resolution (paid vs beta access grant).
import { describe, it, expect, vi } from 'vitest';
import {
  resolveEntitlement,
  isGrantActive,
  getActiveGrant,
  resolveWorkspaceEntitlement,
  type GrantShape,
} from '../entitlement.js';

const NOW = new Date('2026-12-17T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

function grant(overrides: Partial<GrantShape> = {}): GrantShape {
  return {
    id: 'gr_1',
    featurePlan: 'complete',
    aiTokenCap: 2_500_000,
    status: 'active',
    startsAt: new Date(NOW.getTime() - DAY),
    endsAt: new Date(NOW.getTime() + 29 * DAY),
    ...overrides,
  };
}

describe('resolveEntitlement', () => {
  it('free workspace, no grant → free', () => {
    const e = resolveEntitlement({ plan: 'free', subscriptionStatus: 'inactive' }, null, NOW);
    expect(e).toMatchObject({ source: 'free', paidPlan: 'free', effectivePlan: 'free', grant: null, grantAiTokenCap: null });
  });

  it('paid Plus, no grant → paid plus', () => {
    const e = resolveEntitlement({ plan: 'plus', subscriptionStatus: 'active' }, null, NOW);
    expect(e).toMatchObject({ source: 'paid', paidPlan: 'plus', effectivePlan: 'plus' });
  });

  it('free + active grant → Complete features from grant, cap exposed', () => {
    const e = resolveEntitlement({ plan: 'free', subscriptionStatus: 'inactive' }, grant(), NOW);
    expect(e).toMatchObject({
      source: 'grant',
      paidPlan: 'free',
      grantPlan: 'complete',
      effectivePlan: 'complete',
      grantAiTokenCap: 2_500_000,
    });
  });

  it('paid Plus + grant → grant wins features (Complete), source grant', () => {
    const e = resolveEntitlement({ plan: 'plus', subscriptionStatus: 'active' }, grant(), NOW);
    expect(e.source).toBe('grant');
    expect(e.effectivePlan).toBe('complete');
  });

  it('paid Complete + grant → paid wins (source paid), cap still exposed for metering max()', () => {
    const e = resolveEntitlement({ plan: 'complete', subscriptionStatus: 'active' }, grant(), NOW);
    expect(e.source).toBe('paid');
    expect(e.effectivePlan).toBe('complete');
    expect(e.grantAiTokenCap).toBe(2_500_000);
  });

  it('expired grant (past endsAt, still status active) → lazy expiry to paid plan', () => {
    const e = resolveEntitlement(
      { plan: 'free', subscriptionStatus: 'inactive' },
      grant({ endsAt: new Date(NOW.getTime() - 1000) }),
      NOW,
    );
    expect(e).toMatchObject({ source: 'free', effectivePlan: 'free', grant: null });
  });

  it('revoked / converted / expired-status grants never resolve', () => {
    for (const status of ['revoked', 'converted', 'expired']) {
      const e = resolveEntitlement({ plan: 'free' }, grant({ status }), NOW);
      expect(e.effectivePlan).toBe('free');
      expect(e.grant).toBeNull();
    }
  });

  it('future-start grant does not resolve yet', () => {
    const e = resolveEntitlement(
      { plan: 'free' },
      grant({ startsAt: new Date(NOW.getTime() + DAY) }),
      NOW,
    );
    expect(e.effectivePlan).toBe('free');
  });

  it('past-due paid Complete reads Free, but an active grant still applies', () => {
    const noGrant = resolveEntitlement({ plan: 'complete', subscriptionStatus: 'past_due' }, null, NOW);
    expect(noGrant).toMatchObject({ paidPlan: 'free', storedPlan: 'complete', billingBlocked: true, effectivePlan: 'free' });
    const withGrant = resolveEntitlement({ plan: 'complete', subscriptionStatus: 'past_due' }, grant(), NOW);
    expect(withGrant).toMatchObject({ source: 'grant', effectivePlan: 'complete', billingBlocked: true });
  });

  it('platform-admin-owned free workspace → Complete (Jack/internal testing)', () => {
    const env = { NODE_ENV: 'production', PLATFORM_ADMIN_USER_IDS: 'user_jack' } as any;
    const e = resolveEntitlement({ plan: 'free', subscriptionStatus: 'inactive', ownerId: 'user_jack' }, null, NOW, env);
    expect(e).toMatchObject({ source: 'platform_admin', paidPlan: 'free', effectivePlan: 'complete' });
  });

  it('non-admin free workspace stays Free in production (customers unaffected)', () => {
    const env = { NODE_ENV: 'production', PLATFORM_ADMIN_USER_IDS: 'user_jack' } as any;
    const e = resolveEntitlement({ plan: 'free', ownerId: 'user_customer' }, null, NOW, env);
    expect(e).toMatchObject({ source: 'free', effectivePlan: 'free' });
    const noAllowlist = resolveEntitlement({ plan: 'free', ownerId: 'user_jack' }, null, NOW, { NODE_ENV: 'production' } as any);
    expect(noAllowlist.effectivePlan).toBe('free');
  });

  it('unknown workspace / garbage plan → free, never higher', () => {
    expect(resolveEntitlement(null, null, NOW).effectivePlan).toBe('free');
    expect(resolveEntitlement({ plan: 'enterprise' }, null, NOW).effectivePlan).toBe('free');
  });
});

describe('isGrantActive', () => {
  it('boundary: endsAt == now is expired; startsAt == now is active', () => {
    expect(isGrantActive(grant({ endsAt: NOW }), NOW)).toBe(false);
    expect(isGrantActive(grant({ startsAt: NOW }), NOW)).toBe(true);
    expect(isGrantActive(null, NOW)).toBe(false);
  });
});

describe('getActiveGrant / resolveWorkspaceEntitlement (stubbed db)', () => {
  it('queries only active in-window grants for the workspace', async () => {
    const findFirst = vi.fn(async () => grant());
    const db: any = { workspaceAccessGrant: { findFirst } };
    const g = await getActiveGrant(db, 'ws_1', NOW);
    expect(g?.id).toBe('gr_1');
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { workspaceId: 'ws_1', status: 'active', startsAt: { lte: NOW }, endsAt: { gt: NOW } },
      }),
    );
  });

  it('missing grants table resolves as no-grant instead of throwing', async () => {
    const db: any = {
      workspace: { findUnique: vi.fn(async () => ({ plan: 'plus', subscriptionStatus: 'active' })) },
      // no workspaceAccessGrant delegate at all
    };
    const e = await resolveWorkspaceEntitlement(db, 'ws_1', NOW);
    expect(e).toMatchObject({ source: 'paid', effectivePlan: 'plus' });
  });
});
