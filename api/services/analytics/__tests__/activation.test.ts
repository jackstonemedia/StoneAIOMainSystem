import { describe, it, expect } from 'vitest';
import { activationSummary } from '../activation.js';

function fakeDb() {
  return {
    workspace: { count: async (args?: any) => args?.where?.onboardingCompletedAt ? 3 : args?.where?.createdAt ? 2 : 4 },
    automation: { findMany: async () => [{ workspaceId: 'a' }, { workspaceId: 'a' }, { workspaceId: 'b' }] },
    captureEvent: { findMany: async (args: any) => args.where.createdAt ? [{ workspaceId: 'a' }] : [{ workspaceId: 'a' }, { workspaceId: 'c' }] },
    inboxMessage: { findMany: async (args: any) => args.where.createdAt ? [{ workspaceId: 'b' }] : [{ workspaceId: 'a' }] },
    workspaceAccessGrant: { count: async (args: any) => args.where.status === 'active' ? 3 : 1 },
    automationEnrollment: { findMany: async () => [{ workspaceId: 'c' }] },
  };
}

describe('activationSummary', () => {
  it('derives funnel + WAU from real tables, deduped by workspace', async () => {
    const s = await activationSummary(fakeDb(), 30, new Date('2026-12-17T00:00:00Z'));
    expect(s.workspacesTotal).toBe(4);
    expect(s.signupsInWindow).toBe(2);
    expect(s.onboardingRate).toBe(0.75);
    expect(s.recipeActiveWorkspaces).toBe(2);
    expect(s.leadCapturedWorkspaces).toBe(2);
    expect(s.replySentWorkspaces).toBe(1);
    expect(s.conversionRate).toBe(0.25);
    expect(s.weeklyActiveWorkspaces).toBe(3);
  });
});
