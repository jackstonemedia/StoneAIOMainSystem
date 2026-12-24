import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Item 1.3 — first sign-in race: simultaneous first requests for one new
 * user must create exactly ONE workspace, all succeed, all land in it.
 * Stateful fake DB with artificial latency so requests truly overlap;
 * $executeRaw records the advisory-lock call (the cross-instance guard).
 */

const state = vi.hoisted(() => ({
  members: [] as any[],
  workspaces: [] as any[],
  users: [] as any[],
  advisoryLocks: [] as string[],
  seq: 0,
}));

const tick = () => new Promise((r) => setTimeout(r, 5));

vi.mock('../../../infrastructure/database/client.js', () => {
  const db: any = {
    workspaceMember: {
      findFirst: async ({ where }: any) => {
        await tick();
        return state.members.find((m) => m.userId === where.userId) ?? null;
      },
      create: async ({ data }: any) => {
        await tick();
        const row = { ...data };
        state.members.push(row);
        return row;
      },
    },
    user: {
      upsert: async ({ where, create }: any) => {
        await tick();
        let row = state.users.find((u) => u.clerkId === where.clerkId);
        if (!row) { row = { id: `u-${++state.seq}`, ...create }; state.users.push(row); }
        return row;
      },
    },
    workspace: {
      create: async ({ data }: any) => {
        await tick();
        const row = { id: `ws-${++state.seq}`, ...data };
        state.workspaces.push(row);
        return row;
      },
    },
    $executeRaw: async (strings: TemplateStringsArray, ...values: any[]) => {
      state.advisoryLocks.push(`${strings.join('?')} :: ${values.join(',')}`);
      return 1;
    },
    $transaction: async (cb: any) => cb(db),
  };
  return { db };
});

import { resolveWorkspace, ensureWorkspaceForUser } from '../workspace.js';

beforeEach(() => {
  state.members.splice(0);
  state.workspaces.splice(0);
  state.users.splice(0);
  state.advisoryLocks.splice(0);
  process.env.NODE_ENV = 'development';
  delete process.env.CLERK_SECRET_KEY;
});

describe('first sign-in workspace race (1.3)', () => {
  it('10 simultaneous first requests create one workspace, no errors', async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, async () => {
        const req: any = { path: '/crm/contacts', headers: {}, query: {}, method: 'GET' };
        const res: any = { status: vi.fn().mockReturnThis(), json: vi.fn() };
        const next = vi.fn();
        await resolveWorkspace(req, res, next);
        return { req, res, next };
      }),
    );
    expect(state.workspaces).toHaveLength(1);
    expect(state.members).toHaveLength(1);
    expect(state.users).toHaveLength(1);
    const ids = new Set(results.map((r) => r.req.workspaceId));
    expect(ids.size).toBe(1);
    expect([...ids][0]).toBe(state.workspaces[0].id);
    for (const r of results) {
      expect(r.next).toHaveBeenCalledTimes(1);
      expect(r.res.status).not.toHaveBeenCalled();
    }
    expect(state.advisoryLocks.length).toBeGreaterThanOrEqual(1);
    expect(state.advisoryLocks[0]).toContain('pg_advisory_xact_lock');
  });

  it('ensureWorkspaceForUser is idempotent for an existing member', async () => {
    const first = await ensureWorkspaceForUser('user_new');
    const second = await ensureWorkspaceForUser('user_new');
    expect(second).toBe(first);
    expect(state.workspaces).toHaveLength(1);
  });
});
