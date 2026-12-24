import { Request, Response, NextFunction } from 'express';
import { db } from '../../infrastructure/database/client.js';

/**
 * First sign-in provisioning (item 1.3) — race-safe.
 *
 * Simultaneous first requests for one user must create exactly ONE
 * workspace and all succeed with the same id. Two layers:
 *  1. In-process per-user in-flight dedup (same instance shares one
 *     provisioning promise).
 *  2. A Postgres advisory transaction lock keyed by userId + a membership
 *     re-check inside the lock, so concurrent instances/processes also
 *     converge: the loser finds the winner's membership and returns it
 *     instead of creating a second workspace or erroring. (No unique
 *     constraint can do this — a user may belong to many workspaces.)
 */
const provisioningInFlight = new Map<string, Promise<string>>();

export function ensureWorkspaceForUser(userId: string): Promise<string> {
  const inFlight = provisioningInFlight.get(userId);
  if (inFlight) return inFlight;
  const promise = (async () => {
    const existing = await db.workspaceMember.findFirst({
      where: { userId },
      select: { workspaceId: true },
    });
    if (existing) return existing.workspaceId;
    return db.$transaction(async (tx: any) => {
      if (typeof tx.$executeRaw === 'function') {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`workspace-provision:${userId}`}, 0))`;
      }
      // Re-check inside the lock: a concurrent first request may have won.
      const winner = await tx.workspaceMember.findFirst({
        where: { userId },
        select: { workspaceId: true },
      });
      if (winner) return winner.workspaceId;
      await tx.user.upsert({
        where: { clerkId: userId },
        update: {},
        create: { clerkId: userId },
      });
      const workspace = await tx.workspace.create({
        data: { name: 'My Stone AIO Workspace', ownerId: userId, plan: 'free' },
      });
      await tx.workspaceMember.create({
        data: { workspaceId: workspace.id, userId, role: 'admin' },
      });
      return workspace.id as string;
    });
  })();
  provisioningInFlight.set(userId, promise);
  promise.then(
    () => provisioningInFlight.delete(userId),
    () => provisioningInFlight.delete(userId),
  );
  return promise;
}

/**
 * Resolves the workspaceId for the incoming request.
 *
 * Dev mode  (no CLERK_SECRET_KEY): uses a hardcoded dev workspace so local
 *           development works without Clerk credentials.
 *
 * Prod mode: verifies the Clerk JWT from the Authorization header, extracts
 *            the userId, then looks up the user's workspace via WorkspaceMember.
 */
export async function resolveWorkspace(req: Request, res: Response, next: NextFunction) {
  if (process.env.NODE_ENV !== 'production') console.log(`[resolveWorkspace] Processing request for ${req.path}`);
  try {
    // ── OAuth callback bypass — browser redirects from Google/Microsoft/Meta ──
    // These don't carry JWT tokens; they authenticate via the signed state param
    // (Tier 2 Fix 1: HMAC-SHA256 + expiry, verified in each callback handler).
    // Without this bypass the Meta callback 401s in production before the
    // handler ever runs — the redirect carries no Authorization header.
    if (req.path.match(/\/channels\/(gmail|outlook)\/callback/) || req.path.match(/\/integrations\/callback\//)) {
      if (process.env.NODE_ENV !== 'production') console.log(`[resolveWorkspace] Skipping JWT for OAuth callback: ${req.path}`);
      return next();
    }

    // ── External form capture bypass — no JWT from public website forms ────────
    if (req.path.match(/\/capture\/forms\/[^/]+/)) {
      return next();
    }

    // ── Public widget bypass — the live-chat widget is embedded on
    // third-party websites and authenticates with its own inbox embed
    // token (resolveInboxChannel), not a Clerk JWT. Without this bypass
    // every token-less widget request 401s here in production before
    // the widget router ever runs (Complete-platform item 10).
    if (req.path.match(/^\/widget\//)) {
      return next();
    }

    // ── Dev bypass ────────────────────────────────────────────────────────────
    if (!process.env.CLERK_SECRET_KEY) {
      if (process.env.NODE_ENV === 'production') {
        console.error('[resolveWorkspace] ❌ FATAL: CLERK_SECRET_KEY is missing in production.');
        return res.status(500).json({ error: 'Server authentication configuration error' });
      }
      console.log(`[resolveWorkspace] ⚠️ WARNING: CLERK_SECRET_KEY is MISSING. Using dev bypass.`);
      req.userId = 'test_user_new';
      // We fall through to check for workspace membership even in dev mode
      // so we can test the auto-provisioning logic.
    } else {
      if (process.env.NODE_ENV !== 'production') console.log(`[resolveWorkspace] 🔒 CLERK_SECRET_KEY is present. Verifying token...`);
      // ── Validate Authorization header (or ?token= query param for SSE) ──────
      // EventSource cannot set custom headers, so SSE clients pass the JWT as a
      // query param. Accept it as a fallback only — never for mutating requests.
      const authHeader = req.headers.authorization;
      const queryToken = req.method === 'GET' && typeof req.query.token === 'string' ? req.query.token : null;
      const rawToken = authHeader?.startsWith('Bearer ')
        ? authHeader.split(' ')[1]
        : queryToken;

      if (!rawToken) {
        // In non-production, fall back to dev bypass if no token is provided.
        if (process.env.NODE_ENV === 'production') {
          return res.status(401).json({ error: 'Missing or invalid Authorization header' });
        }
        console.log('[resolveWorkspace] Dev mode & no token. Falling back to dev bypass user.');
        req.userId = 'test_user_new';
      } else {
        const token = rawToken;

        // ── Verify Clerk JWT server-side ──────────────────────────────────────
        const { verifyToken } = await import('@clerk/express');

        let userId: string;
        try {
          const payload = await verifyToken(token, {
            secretKey: process.env.CLERK_SECRET_KEY,
          });
          userId = payload.sub;
          if (process.env.NODE_ENV !== 'production') console.log(`[resolveWorkspace] ✅ Token verified. Clerk User ID (sub): ${userId}`);
        } catch (err: any) {
          console.error(`[resolveWorkspace] ❌ Token verification failed:`, err.message);
          return res.status(401).json({ error: 'Invalid or expired token' });
        }

        req.userId = userId;
      }
    }

    const userId = req.userId!;

    // ── Dev-only eval workspace override (Phase 1 harness) ───────────────────
    // Lets the eval runner act as the seeded eval workspace in dev. The
    // header is IGNORED in production, and it is only honored when the dev
    // user is actually a member of that workspace. A present-but-unmatched
    // header fails loudly (400) instead of silently running as the wrong
    // workspace, so harness misconfiguration can never masquerade as an
    // eval result.
    if (process.env.NODE_ENV !== 'production' && req.headers['x-eval-workspace']) {
      const evalWorkspaceId = String(req.headers['x-eval-workspace']);
      const evalMember = await db.workspaceMember.findFirst({
        where: { userId, workspaceId: evalWorkspaceId },
        select: { workspaceId: true, role: true },
      });
      if (!evalMember) {
        return res.status(400).json({ error: 'Eval workspace override rejected: dev user is not a member of that workspace' });
      }
      req.workspaceId = evalMember.workspaceId;
      (req as any).userRole = evalMember.role;
      return next();
    }

    // ── Client-selected workspace (complete-platform item 4) ──────────────
    // The client sends its selection as an `x-workspace-id` header (or, for
    // EventSource streams that cannot set headers, a `?workspaceId=` query
    // param on GET requests only). It is honoured ONLY when the user is a
    // member of that workspace; anything else fails loudly with 400 — the
    // same stance as the eval override above — never a silent landing in
    // the wrong workspace. No selection = first membership (today's
    // behaviour, unchanged).
    const selectedWorkspaceId =
      (typeof req.headers['x-workspace-id'] === 'string' && req.headers['x-workspace-id']) ||
      (req.method === 'GET' && typeof req.query.workspaceId === 'string' ? req.query.workspaceId : null) ||
      null;
    if (selectedWorkspaceId) {
      const selectedMember = await db.workspaceMember.findFirst({
        where: { userId, workspaceId: selectedWorkspaceId },
        select: { workspaceId: true, role: true },
      });
      if (!selectedMember) {
        return res.status(400).json({ error: 'Workspace selection rejected: you are not a member of that workspace' });
      }
      req.workspaceId = selectedMember.workspaceId;
      (req as any).userRole = selectedMember.role;
      return next();
    }

    // ── Look up workspace via WorkspaceMember ─────────────────────────────────
    const member = await db.workspaceMember.findFirst({
      where: { userId },
      select: { workspaceId: true, role: true },
    });

    if (!member) {
      if (process.env.NODE_ENV !== 'production') console.log(`[resolveWorkspace] New user detected (${userId}). Initializing workspace...`);

      try {
        req.workspaceId = await ensureWorkspaceForUser(userId);
        (req as any).userRole = 'admin'; // creator of a fresh workspace
        return next();
      } catch (err: any) {
        console.error('[resolveWorkspace] Initialization failed:', err.message);
        return res.status(500).json({ error: 'Failed to initialize user workspace' });
      }
    }

    req.workspaceId = member.workspaceId;
    (req as any).userRole = member.role;
    if (process.env.NODE_ENV !== 'production') console.log(`[resolveWorkspace] Resolved: ${userId} -> ${member.workspaceId} (${req.path})`);
    next();
  } catch (error) {
    console.error('[resolveWorkspace] Error:', error);
    res.status(401).json({ error: 'Authentication failed' });
  }
}
