/**
 * Tenant Guard & Role Authorization Middleware — Stone AIO
 *
 * Implements strict tenant-scoped queries and role-based authorization to prevent:
 * - Cross-tenant IDOR access (C1, C3, C5)
 * - Privilege escalation on workspace settings, team members, and billing (C8)
 */

import { Request, Response, NextFunction } from 'express';
import { db } from '../../infrastructure/database/client.js';
import { AppError } from './error.js';

/**
 * Scoped query helper ensuring that any record lookup is strictly bounded by workspaceId.
 * If the record does not exist or belongs to another tenant, throws an AppError with statusCode 404.
 */
export async function scopedFindOrThrow<T = any>(
  model: { findFirst: (args: any) => Promise<T | null> },
  idOrWhere: string | Record<string, any>,
  workspaceId: string,
  options?: {
    select?: any;
    include?: any;
    errorMessage?: string;
  }
): Promise<T> {
  if (!idOrWhere || !workspaceId) {
    throw new AppError(404, options?.errorMessage || 'Resource not found', 'NOT_FOUND');
  }

  const where = typeof idOrWhere === 'string'
    ? { id: idOrWhere, workspaceId }
    : { ...idOrWhere, workspaceId };

  const record = await model.findFirst({
    where,
    ...(options?.select ? { select: options.select } : {}),
    ...(options?.include ? { include: options.include } : {}),
  });

  if (!record) {
    throw new AppError(404, options?.errorMessage || 'Resource not found', 'NOT_FOUND');
  }

  return record;
}

/**
 * Specifically finds a PipelineStage verified against the caller's workspaceId
 * via its parent Pipeline relation.
 */
export async function findScopedStageOrThrow(
  stageId: string,
  workspaceId: string,
  options?: { include?: any; select?: any; errorMessage?: string }
) {
  if (!stageId || !workspaceId) {
    throw new AppError(404, options?.errorMessage || 'Pipeline stage not found', 'NOT_FOUND');
  }

  const stage = await db.pipelineStage.findFirst({
    where: {
      id: stageId,
      pipeline: { workspaceId },
    },
    ...(options?.select ? { select: options.select } : {}),
    ...(options?.include ? { include: options.include } : {}),
  });

  if (!stage) {
    throw new AppError(404, options?.errorMessage || 'Pipeline stage not found', 'NOT_FOUND');
  }

  return stage;
}

/**
 * Team permission matrix (Step 5.5, server-enforced):
 *   viewer — read-only. Every mutating /api request is 403 (see
 *            requireWriteAccess, mounted globally after resolveWorkspace).
 *   member — day-to-day work: CRM, Sales create/send, Inbox reply, tasks,
 *            calendar, email marketing, workflows (draft/edit/run).
 *   admin  — member + team invite/remove/role, billing + Stripe Connect,
 *            workspace settings/config, capture sources, GDPR export,
 *            invoice mark-paid/void + CSV export, bulk CRM/opportunity
 *            actions, workflow publish, logo/file delete.
 *   owner  — admin + everything (workspace.ownerId; the creator's member
 *            row says 'admin', so ownership is resolved from ownerId).
 * Plan/team-size gating is deliberately NOT enforced here — that is a
 * pricing decision still pending with Jack.
 */
export const ROLE_RANK: Record<string, number> = {
  viewer: 0,
  member: 1,
  admin: 2,
  owner: 3,
};

export type WorkspaceRole = keyof typeof ROLE_RANK;

/** Rank of a role string; unknown/legacy values rank below viewer (deny). */
export function roleRank(role: string | null | undefined): number {
  if (!role) return -1;
  const rank = ROLE_RANK[role.toLowerCase()];
  return rank === undefined ? -1 : rank;
}

/** True when `role` meets or exceeds `minimum` in the hierarchy. */
export function roleAtLeast(role: string | null | undefined, minimum: string): boolean {
  return roleRank(role) >= roleRank(minimum) && roleRank(role) >= 0;
}

/**
 * Resolves the caller's effective role in the request workspace:
 * WorkspaceMember.role, upgraded to 'owner' when Workspace.ownerId matches.
 * Returns null for non-members (incl. members of a *different* workspace —
 * the lookup is scoped to req.workspaceId, so cross-workspace access 403s).
 */
export async function resolveEffectiveRole(req: Request): Promise<string | null> {
  const workspaceId = (req as any).workspaceId as string | undefined;
  const userId = (req as any).userId as string | undefined;
  if (!workspaceId || !userId) return null;

  let effectiveRole = (req as any).userRole as string | undefined;
  if (!effectiveRole) {
    const member = await db.workspaceMember?.findFirst?.({
      where: { workspaceId, userId },
      select: { role: true },
    });
    effectiveRole = member?.role;
  }
  if (effectiveRole !== 'owner') {
    const ws = await Promise.resolve(
      db.workspace?.findUnique?.({
        where: { id: workspaceId },
        select: { ownerId: true },
      }),
    ).catch(() => null);
    if (ws && ws.ownerId === userId) effectiveRole = 'owner';
  }
  if (!effectiveRole || roleRank(effectiveRole) < 0) return null;
  (req as any).userRole = effectiveRole;
  return effectiveRole;
}

/**
 * Role-based authorization middleware. Hierarchy-aware: requireRole('member')
 * admits member/admin/owner; requireRole('admin') admits admin/owner;
 * requireRole('viewer') admits any member of the workspace. Non-members
 * (including members of another workspace) get 403; missing auth context 401.
 */
export function requireRole(...allowedRoles: string[]) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const workspaceId = (req as any).workspaceId as string | undefined;
    const userId = (req as any).userId as string | undefined;
    if (!workspaceId || !userId) {
      res.status(401).json({ error: 'Unauthorized — workspace context missing' });
      return;
    }
    const effectiveRole = await resolveEffectiveRole(req);
    if (!effectiveRole) {
      res.status(403).json({ error: 'Forbidden — not a member of this workspace' });
      return;
    }
    const matches = allowedRoles.some((allowed) => roleAtLeast(effectiveRole, allowed));
    if (!matches) {
      res.status(403).json({
        error: 'Forbidden — insufficient permissions',
        required: allowedRoles,
        current: effectiveRole,
      });
      return;
    }
    next();
  };
}

// Paths that authenticate by other means and bypass resolveWorkspace (see
// api/middleware/workspace.ts) — the write guard must not 401 them.
const WRITE_GUARD_BYPASS = [
  /\/channels\/(gmail|outlook)\/callback/,
  /\/integrations\/callback\//,
  /\/capture\/forms\/[^/]+/,
  /^\/widget\//,
];

// Personal-account mutations a viewer must still be able to do: create
// their own workspace, accept an invite / redeem an access link (they are
// not yet a member of the target workspace), and manage their own 2FA.
// Everything workspace-scoped stays read-only for viewers — including
// notifications, which are workspace-wide rows, not per-user.
const PERSONAL_MUTATIONS = [
  /^\/workspaces\/?$/,
  /^\/invites\//,
  /^\/access\//,
  /^\/settings\/2fa\//,
];

/**
 * Global viewer read-only guard, mounted on /api after resolveWorkspace.
 * Reads (GET/HEAD/OPTIONS) pass for every workspace member; mutations
 * require member+. This is what makes 'viewer' real across the ~340
 * mutating handlers that carry no per-route role check, instead of
 * sprinkling requireRole('member') on each one. Per-route requireRole
 * still layers admin-only gates on top. Requests with no workspace
 * context (public/bypass routes mounted before resolveWorkspace never
 * reach here; OAuth/widget/capture bypasses are skipped explicitly).
 */
export async function requireWriteAccess(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  if (WRITE_GUARD_BYPASS.some((re) => re.test(req.path))) return next();
  if (PERSONAL_MUTATIONS.some((re) => re.test(req.path))) return next();
  const workspaceId = (req as any).workspaceId as string | undefined;
  const userId = (req as any).userId as string | undefined;
  if (!workspaceId || !userId) return next(); // downstream auth owns the 401
  const effectiveRole = await resolveEffectiveRole(req);
  if (!effectiveRole) {
    res.status(403).json({ error: 'Forbidden — not a member of this workspace' });
    return;
  }
  if (!roleAtLeast(effectiveRole, 'member')) {
    res.status(403).json({
      error: 'Forbidden — viewers have read-only access to this workspace',
      required: ['member'],
      current: effectiveRole,
    });
    return;
  }
  next();
}
