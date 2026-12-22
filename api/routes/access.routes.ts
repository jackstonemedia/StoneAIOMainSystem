/**
 * Access links (Phase 3 Slice 2) — beta access without a card.
 *
 * Two routers, mounted at the same path in server.ts (invites pattern):
 * - publicAccessRouter BEFORE resolveWorkspace: GET /:token/preview only.
 *   Rate-limited; reveals feature level/duration/AI cap, never the token,
 *   its hash, or who the link was issued to.
 * - accessRouter AFTER resolveWorkspace: redeem + status for signed-in
 *   users, and /admin/* management gated by PLATFORM_ADMIN_USER_IDS
 *   (dev-bypass user allowed only outside production). Honest 403 else.
 *
 * The raw token appears in exactly one response: admin link creation.
 */
import { Router, Request, Response, NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import { db } from '../../infrastructure/database/client.js';
import {
  AccessError,
  createAccessLink,
  extendGrant,
  getGrantReminderState,
  isPlatformAdmin,
  listAccessLinks,
  listAuditEvents,
  listGrants,
  previewAccessLink,
  redeemAccessLink,
  revokeAccessLink,
  revokeGrant,
} from '../services/billing/access.js';
import { resolveWorkspaceEntitlement } from '../services/billing/entitlement.js';
import { activationSummary } from '../services/analytics/activation.js';
import { platformMonitor } from '../services/analytics/platform-monitor.js';

function sendAccessError(res: Response, err: unknown, logLabel: string) {
  if (err instanceof AccessError) {
    return res.status(err.status).json({ error: err.message, code: err.code });
  }
  console.error(`[Access] ${logLabel}:`, err);
  return res.status(500).json({ error: 'Access request failed.' });
}

// ── Public: preview (no auth) ────────────────────────────────────────────────
export const publicAccessRouter = Router();

const previewLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Try again in a minute.', code: 'RATE_LIMITED' },
});

publicAccessRouter.get('/:token/preview', previewLimiter, async (req: Request, res: Response) => {
  try {
    const preview = await previewAccessLink(db as any, req.params.token);
    res.json(preview);
  } catch (err) {
    sendAccessError(res, err, 'preview');
  }
});

// ── Authed: redeem / status / admin ──────────────────────────────────────────
export const accessRouter = Router();

function requirePlatformAdmin(req: Request, res: Response, next: NextFunction) {
  if (!isPlatformAdmin((req as any).userId)) {
    return res.status(403).json({
      error: 'Platform admin access required.',
      code: 'PLATFORM_ADMIN_REQUIRED',
    });
  }
  return next();
}

/** Redeemer's verified email via Clerk; null when unavailable (dev bypass,
 *  no Clerk key, lookup failure). The service honest-errors only when the
 *  link is actually restricted and the email is unknown. */
async function resolveOwnerEmail(userId: string): Promise<string | null> {
  if (!process.env.CLERK_SECRET_KEY || userId === 'test_user_new') return null;
  try {
    const { clerkClient } = await import('@clerk/express');
    const user = await clerkClient.users.getUser(userId);
    const primary = user.emailAddresses?.find((e: any) => e.id === user.primaryEmailAddressId);
    return primary?.emailAddress ?? user.emailAddresses?.[0]?.emailAddress ?? null;
  } catch (err) {
    console.error('[Access] Clerk email lookup failed:', (err as Error)?.message);
    return null;
  }
}

accessRouter.post('/redeem', async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId as string | undefined;
    if (!userId) return res.status(401).json({ error: 'Sign in to redeem this access link.', code: 'AUTH_REQUIRED' });
    const ownerEmail = await resolveOwnerEmail(userId);
    const result = await redeemAccessLink(db as any, {
      rawToken: req.body?.token,
      userId,
      workspaceId: typeof req.body?.workspaceId === 'string' ? req.body.workspaceId : (req as any).workspaceId,
      createWorkspace: req.body?.createWorkspace === true,
      workspaceName: typeof req.body?.workspaceName === 'string' ? req.body.workspaceName : null,
      ownerEmail,
    });
    res.status(201).json({
      grant: result.grant,
      workspaceId: result.workspaceId,
      createdWorkspace: result.createdWorkspace,
    });
  } catch (err) {
    sendAccessError(res, err, 'redeem');
  }
});

/** Entitlement + countdown for the current workspace (banner/billing UI). */
accessRouter.get('/status', async (req: Request, res: Response) => {
  try {
    const workspaceId = (req as any).workspaceId as string;
    const [entitlement, reminder] = await Promise.all([
      resolveWorkspaceEntitlement(db as any, workspaceId),
      getGrantReminderState(db as any, workspaceId),
    ]);
    res.json({
      source: entitlement.source,
      effectivePlan: entitlement.effectivePlan,
      paidPlan: entitlement.paidPlan,
      billingBlocked: entitlement.billingBlocked,
      grant: entitlement.grant
        ? {
            id: entitlement.grant.id,
            featurePlan: entitlement.grant.featurePlan,
            aiTokenCap: entitlement.grant.aiTokenCap,
            startsAt: entitlement.grant.startsAt,
            endsAt: entitlement.grant.endsAt,
          }
        : null,
      reminder,
      isPlatformAdmin: isPlatformAdmin((req as any).userId),
      userId: (req as any).userId ?? null,
    });
  } catch (err) {
    sendAccessError(res, err, 'status');
  }
});

// ── Admin ────────────────────────────────────────────────────────────────────

accessRouter.post('/admin/links', requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const created = await createAccessLink(db as any, (req as any).userId, req.body ?? {});
    // The one and only time the raw token leaves the server.
    res.status(201).json(created);
  } catch (err) {
    sendAccessError(res, err, 'admin create link');
  }
});

accessRouter.get('/admin/activation', requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const days = Math.min(365, Math.max(1, Number(req.query.days) || 30));
    res.json(await activationSummary(db as any, days));
  } catch (err) {
    sendAccessError(res, err, 'admin activation');
  }
});

accessRouter.get('/admin/monitor', requirePlatformAdmin, async (_req: Request, res: Response) => {
  try { res.json(await platformMonitor(db as any)); }
  catch (err) { sendAccessError(res, err, 'admin monitor'); }
});

accessRouter.get('/admin/links', requirePlatformAdmin, async (_req: Request, res: Response) => {
  try {
    res.json({ links: await listAccessLinks(db as any) });
  } catch (err) {
    sendAccessError(res, err, 'admin list links');
  }
});

accessRouter.post('/admin/links/:id/revoke', requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const link = await revokeAccessLink(
      db as any,
      (req as any).userId,
      req.params.id,
      typeof req.body?.reason === 'string' ? req.body.reason : null,
    );
    res.json({ link });
  } catch (err) {
    sendAccessError(res, err, 'admin revoke link');
  }
});

accessRouter.get('/admin/grants', requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : null;
    res.json({ grants: await listGrants(db as any, status) });
  } catch (err) {
    sendAccessError(res, err, 'admin list grants');
  }
});

accessRouter.post('/admin/grants/:id/extend', requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const grant = await extendGrant(
      db as any,
      (req as any).userId,
      req.params.id,
      Number(req.body?.days),
      typeof req.body?.reason === 'string' ? req.body.reason : '',
    );
    res.json({ grant });
  } catch (err) {
    sendAccessError(res, err, 'admin extend grant');
  }
});

accessRouter.post('/admin/grants/:id/revoke', requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const grant = await revokeGrant(
      db as any,
      (req as any).userId,
      req.params.id,
      typeof req.body?.reason === 'string' ? req.body.reason : null,
    );
    res.json({ grant });
  } catch (err) {
    sendAccessError(res, err, 'admin revoke grant');
  }
});

accessRouter.get('/admin/audit', requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const events = await listAuditEvents(db as any, {
      workspaceId: typeof req.query.workspaceId === 'string' ? req.query.workspaceId : undefined,
      grantId: typeof req.query.grantId === 'string' ? req.query.grantId : undefined,
      accessLinkId: typeof req.query.accessLinkId === 'string' ? req.query.accessLinkId : undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
    });
    res.json({ events });
  } catch (err) {
    sendAccessError(res, err, 'admin audit');
  }
});
