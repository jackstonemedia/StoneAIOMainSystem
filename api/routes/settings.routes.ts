import { Router } from 'express';
import { generateSecret, generateURI, verifySync } from 'otplib';
import QRCode from 'qrcode';
import { db } from '../../infrastructure/database/client.js';
import { decryptString, encryptString } from '../services/channels/encryption.js';
import { requireRole } from '../middleware/requireRole.js';
import { validate } from '../middleware/validate.js';
import { captureServerError } from '../utils/sentry.js';
import { TeamInviteSchema, TwoFactorCodeSchema } from '../schemas/write-endpoints.schema.js';
import { getSessionId, isSessionTwoFactorVerified } from '../middleware/requireTwoFactor.js';
import { isBusinessType } from '../services/onboarding.service.js';
import {
  getWorkspaceConfig,
  updateWorkspaceConfig,
  WorkspaceConfigError,
} from '../services/workspace-config.service.js';

// TOTP clock-skew tolerance: ±30s (one step) when verifying codes.
const TOTP_TOLERANCE_SECONDS = 30;

const router = Router();

// Phase 6b (security audit H1): per-user+IP failed-code lockout for all
// TOTP endpoints. In-memory is fine for the single-replica launch; move
// to Redis with the shared rate-limit store before multi-instance.
const totpFailures = new Map<string, { count: number; resetAt: number }>();
function totpLocked(req: any, userId: string): boolean {
  const key = `${userId}:${req.ip ?? ''}`;
  const rec = totpFailures.get(key);
  return !!rec && rec.resetAt > Date.now() && rec.count >= 5;
}
function totpRecordFailure(req: any, userId: string) {
  const key = `${userId}:${req.ip ?? ''}`;
  const now = Date.now();
  const rec = totpFailures.get(key);
  if (!rec || rec.resetAt <= now) totpFailures.set(key, { count: 1, resetAt: now + 5 * 60_000 });
  else rec.count += 1;
}
function totpClearFailures(req: any, userId: string) {
  totpFailures.delete(`${userId}:${req.ip ?? ''}`);
}

// ── Workspace ─────────────────────────────────────────────────────────────────
router.get('/workspace', async (req, res) => {
  try {
    const ws = await db.workspace.findUnique({ where: { id: req.workspaceId } });
    // Honest errors: a missing workspace is a 404 and a failed read is a
    // 500 — never a fabricated { name: 'Stone AIO', plan: 'pro' } that
    // makes a broken workspace look like a healthy Pro one.
    if (!ws) return res.status(404).json({ error: 'Workspace not found' });
    res.json(ws);
  } catch (e) {
    console.error('[Workspace GET Error]', e);
    captureServerError(e); res.status(500).json({ error: 'Internal server error' });
  }
});

router.put('/workspace', requireRole('admin', 'owner'), async (req, res) => {
  try {
    const { name, requireTwoFactor, businessType, type } = req.body;
    // Onboarding sends the picked type as `type`; Settings sends
    // `businessType`. Either way it is validated and actually saved —
    // it used to be silently discarded.
    const pickedType = businessType ?? type;
    if (pickedType != null && pickedType !== '' && !isBusinessType(pickedType)) {
      return res.status(400).json({ error: 'Invalid business type' });
    }
    let ws = await db.workspace.findUnique({ where: { id: req.workspaceId } });
    if (ws) {
      ws = await db.workspace.update({
        where: { id: req.workspaceId },
        data: {
          ...(name ? { name } : {}),
          ...(typeof requireTwoFactor === 'boolean' ? { requireTwoFactor } : {}),
          ...(pickedType ? { businessType: pickedType } : {}),
        },
      });
    } else {
      ws = await db.workspace.create({
        data: {
          id: req.workspaceId,
          name: name || 'Stone AIO Workspace',
          ownerId: (req as any).auth?.userId || 'owner_default',
          ...(typeof requireTwoFactor === 'boolean' ? { requireTwoFactor } : {}),
          ...(pickedType ? { businessType: pickedType } : {}),
        },
      });
    }

    // Unified Slice F: a workspace rename is a business-name change —
    // mirror it onto the email profile so the two never disagree.
    if (name) {
      await db.businessProfile?.updateMany?.({ where: { workspaceId: req.workspaceId }, data: { businessName: name } })
        ?.catch(() => null);
    }

    // Seed default pipeline if workspace has no pipelines yet
    const existingPipeline = await db.pipeline.findFirst({ where: { workspaceId: req.workspaceId } });
    if (!existingPipeline) {
      const pipeline = await db.pipeline.create({
        data: {
          workspaceId: req.workspaceId,
          name: 'Sales Pipeline',
          isDefault: true,
        },
      });

      // isWon/isLost flags are the source of truth for won/lost — a stage
      // merely NAMED 'Won' counts as open everywhere (metrics, Today).
      const defaultStages = [
        { name: 'Lead', order: 0, color: '#64748b', probability: 10 },
        { name: 'Qualified', order: 1, color: '#818cf8', probability: 30 },
        { name: 'Proposal', order: 2, color: '#fbbf24', probability: 60 },
        { name: 'Negotiation', order: 3, color: '#a78bfa', probability: 80 },
        { name: 'Won', order: 4, color: '#34d399', probability: 100, isWon: true },
        { name: 'Lost', order: 5, color: '#f87171', probability: 0, isLost: true },
      ];

      for (const stg of defaultStages) {
        await db.pipelineStage.create({
          data: {
            pipelineId: pipeline.id,
            name: stg.name,
            order: stg.order,
            color: stg.color,
            probability: stg.probability,
            isWon: Boolean((stg as any).isWon),
            isLost: Boolean((stg as any).isLost),
          },
        });
      }
    }

    res.json(ws);
  } catch (e) {
    console.error('[Workspace PUT Error]', e);
    captureServerError(e); res.status(500).json({ error: 'Internal server error' });
  }
});

// ── Workspace config (Unified Slice F) ───────────────────────────────────────
// One canonical read model over Workspace + BusinessProfile + CrmSettings +
// default booking source (precedence in workspace-config.service.ts).
// GET is member-readable (Today/calendar/booking display need it); PUT is
// admin/owner, same guard as the workspace rename above.
router.get('/config', async (req, res) => {
  try {
    const config = await getWorkspaceConfig(req.workspaceId!);
    if (!config) return res.status(404).json({ error: 'Workspace not found' });
    res.json(config);
  } catch (e) {
    console.error('[Workspace Config GET Error]', e);
    res.status(500).json({ error: 'Failed to load workspace config' });
  }
});

router.put('/config', requireRole('admin', 'owner'), async (req, res) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const allowed = [
      'businessName', 'businessType', 'timezone', 'hours', 'currency',
      'senderName', 'replyToEmail', 'websiteUrl', 'phone',
    ] as const;
    const patch: Record<string, unknown> = {};
    for (const field of allowed) {
      if (body[field] !== undefined) patch[field] = body[field];
    }
    res.json(await updateWorkspaceConfig(req.workspaceId!, patch as any));
  } catch (e) {
    if (e instanceof WorkspaceConfigError) {
      return res.status(e.status).json({ error: e.message });
    }
    console.error('[Workspace Config PUT Error]', e);
    res.status(500).json({ error: 'Failed to save workspace config' });
  }
});

// ── Integrations ──────────────────────────────────────────────────────────────
router.get('/integrations', async (req, res) => {
  try {
    const integrations = await db.integration.findMany({ where: { workspaceId: req.workspaceId } });
    res.json(integrations.map(i => ({ provider: i.provider, connected: true, accountId: i.accountId })));
  } catch (e) { res.json([]); }
});

// ── Team ──────────────────────────────────────────────────────────────────────
// Resolve each member's display name from Clerk (best-effort). WorkspaceMember
// rows carry only a Clerk userId — no name lives in our DB. When Clerk is
// unavailable (dev bypass, no keys) the userId itself is the display name,
// never an invented "John Doe".
async function withMemberDisplayNames(members: any[]) {
  if (members.length === 0) return members;
  try {
    const { clerkClient } = await import('@clerk/express');
    const users = await clerkClient.users.getUserList({ userId: members.map((m: any) => m.userId) });
    const byId = new Map((users.data as any[]).map((u: any) => [u.id, u]));
    return members.map((m: any) => {
      const u = byId.get(m.userId) as any;
      const name = u
        ? [u.firstName, u.lastName].filter(Boolean).join(' ') || u.emailAddresses?.[0]?.emailAddress
        : null;
      return { ...m, displayName: name || m.userId };
    });
  } catch {
    return members.map((m: any) => ({ ...m, displayName: m.userId }));
  }
}

router.get('/team', async (req, res) => {
  try {
    const members = await db.workspaceMember.findMany({ where: { workspaceId: req.workspaceId } });
    // Rows left by the old fake-invite flow (userId "pending_...") were never
    // members — they can never match a real Clerk user. Filter them from the
    // list instead of showing them as people.
    const visible = members.filter((m: any) => !m.userId.startsWith('pending_'));
    res.json(await withMemberDisplayNames(visible));
  } catch (e) { captureServerError(e); res.status(500).json({ error: 'Internal server error' }); }
});

router.post('/team/invite', requireRole('admin'), validate({ body: TeamInviteSchema }), async (req, res) => {
  try {
    const { email, role = 'member' } = (req.body || {}) as { email?: string; role?: string };
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!cleanEmail || !cleanEmail.includes('@')) return res.status(400).json({ error: 'A valid email is required' });
    if (role !== 'viewer' && role !== 'member' && role !== 'admin') return res.status(400).json({ error: 'role must be viewer, member or admin' });

    const existing = await db.workspaceInvite.findFirst({
      where: { workspaceId: req.workspaceId, email: cleanEmail, acceptedAt: null, expiresAt: { gt: new Date() } },
    });
    if (existing) {
      return res.status(409).json({ error: 'An invite is already pending for this email. Revoke it first to send a new one.' });
    }

    // Invites are sent by real email through the workspace's Gmail connection.
    const gmailConn = await db.channelConnection.findFirst({
      where: { workspaceId: req.workspaceId, provider: 'gmail', isActive: true },
    });
    if (!gmailConn) {
      return res.status(503).json({ error: 'Connect Gmail in Settings > Integrations first — invites are sent by email.' });
    }

    const { nanoid } = await import('nanoid');
    const token = nanoid(32);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const invite = await db.workspaceInvite.create({
      data: {
        workspaceId: req.workspaceId,
        email: cleanEmail,
        role,
        token,
        expiresAt,
        invitedBy: req.userId || 'system',
      },
    });

    const ws = await db.workspace.findUnique({ where: { id: req.workspaceId }, select: { name: true } });
    const appUrl = (process.env.PUBLIC_APP_URL || process.env.VITE_APP_URL || 'http://localhost:3000').replace(/\/$/, '');
    const acceptUrl = `${appUrl}/invite/${token}`;
    try {
      const { sendGmailMessage } = await import('../services/channels/gmail.service.js');
      await sendGmailMessage(
        gmailConn.id,
        cleanEmail,
        `You've been invited to join ${ws?.name || 'Stone AIO'}`,
        `You've been invited to join ${ws?.name || 'Stone AIO'} on Stone AIO as a ${role}.\n\nAccept your invite here:\n${acceptUrl}\n\nThis invite expires in 7 days. If you don't have a Stone AIO account yet, sign up first, then open this link again.`,
      );
    } catch (sendErr) {
      // The email never went out — don't leave a useless invite behind.
      await db.workspaceInvite.delete({ where: { id: invite.id } }).catch(() => null);
      console.error('[Team Invite] Email send failed:', sendErr);
      return res.status(502).json({ error: `Invite email could not be sent: ${sendErr instanceof Error ? sendErr.message : String(sendErr)}` });
    }

    res.json({ success: true, invite: { id: invite.id, email: invite.email, role: invite.role, expiresAt: invite.expiresAt } });
  } catch (e) { captureServerError(e); res.status(500).json({ error: 'Internal server error' }); }
});

// Pending invites for the workspace (admins only; tokens never leave the server).
router.get('/team/invites', requireRole('admin'), async (req, res) => {
  try {
    const invites = await db.workspaceInvite.findMany({
      where: { workspaceId: req.workspaceId, acceptedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    res.json(invites.map(({ token, ...rest }: any) => rest));
  } catch (e) { captureServerError(e); res.status(500).json({ error: 'Internal server error' }); }
});

router.delete('/team/invites/:id', requireRole('admin'), async (req, res) => {
  try {
    const invite = await db.workspaceInvite.findFirst({ where: { id: req.params.id, workspaceId: req.workspaceId } });
    if (!invite) return res.status(404).json({ error: 'Invite not found' });
    await db.workspaceInvite.delete({ where: { id: invite.id } });
    res.json({ success: true });
  } catch (e) { captureServerError(e); res.status(500).json({ error: 'Internal server error' }); }
});

// Role change (Step 5.5): admin/owner only. The workspace owner cannot be
// demoted, and the last admin cannot be demoted/removed — a workspace must
// always keep someone who can manage team/billing/settings.
router.patch('/team/:userId/role', requireRole('admin'), async (req, res) => {
  try {
    const role = (req.body || {}).role as string;
    if (role !== 'viewer' && role !== 'member' && role !== 'admin') {
      return res.status(400).json({ error: 'role must be viewer, member or admin' });
    }
    const target = await db.workspaceMember.findFirst({
      where: { workspaceId: req.workspaceId, userId: req.params.userId },
    });
    if (!target) return res.status(404).json({ error: 'Team member not found' });
    const ws = await db.workspace.findUnique({ where: { id: req.workspaceId }, select: { ownerId: true } });
    if (ws?.ownerId === req.params.userId && role !== 'admin') {
      return res.status(409).json({ error: 'The workspace owner cannot be demoted.' });
    }
    if (target.role === 'admin' && role !== 'admin') {
      const admins = await db.workspaceMember.count({ where: { workspaceId: req.workspaceId, role: 'admin' } });
      if (admins <= 1) return res.status(409).json({ error: 'Cannot demote the last admin of the workspace.' });
    }
    const updated = await db.workspaceMember.update({
      where: { workspaceId_userId: { workspaceId: req.workspaceId, userId: req.params.userId } },
      data: { role },
    });
    res.json({ success: true, member: { userId: updated.userId, role: updated.role } });
  } catch (e) { captureServerError(e); res.status(500).json({ error: 'Internal server error' }); }
});

router.delete('/team/:userId', requireRole('admin'), async (req, res) => {
  try {
    const target = await db.workspaceMember.findFirst({
      where: { workspaceId: req.workspaceId, userId: req.params.userId },
    });
    if (!target) return res.status(404).json({ error: 'Team member not found' });
    const ws = await db.workspace.findUnique({ where: { id: req.workspaceId }, select: { ownerId: true } });
    if (ws?.ownerId === req.params.userId) {
      return res.status(409).json({ error: 'The workspace owner cannot be removed.' });
    }
    if (target.role === 'admin') {
      const admins = await db.workspaceMember.count({ where: { workspaceId: req.workspaceId, role: 'admin' } });
      if (admins <= 1) return res.status(409).json({ error: 'Cannot remove the last admin of the workspace.' });
    }
    await db.workspaceMember.delete({
      where: { workspaceId_userId: { workspaceId: req.workspaceId, userId: req.params.userId } },
    });
    res.json({ success: true });
  } catch (e) { captureServerError(e); res.status(500).json({ error: 'Internal server error' }); }
});

// ── Security — Password ───────────────────────────────────────────────────────
// REMOVED (Tier 1 Fix 1): the old PUT /password returned success without
// changing anything. Passwords are owned by Clerk — the frontend now calls
// Clerk's user.updatePassword() directly. There is no password endpoint here
// on purpose, so no client can ever see a fake success again.

// ── Security — 2FA (real TOTP) ────────────────────────────────────────────────
// The secret is random per user, stored ENCRYPTED (AES-256-GCM), and returned
// exactly once at setup (as the manual key + a locally-generated QR data URL
// — the secret is never sent to a third-party QR service). Verify checks the
// code against the stored secret; only then is 2FA enabled.

function clerkConfigured(): boolean {
  return !!process.env.CLERK_SECRET_KEY;
}

// The Clerk session id (sid) from the already-verified JWT, used only to mark
// which session is the current one. Null in dev-bypass mode (no token).
function currentSessionId(req: any): string | null {
  const auth = req.headers?.authorization;
  const token = typeof auth === 'string' && auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if (!token) return null;
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    return typeof payload.sid === 'string' ? payload.sid : null;
  } catch {
    return null;
  }
}

router.get('/2fa/status', async (req, res) => {
  try {
    const userId = (req as any).userId as string | undefined;
    const row = userId ? await db.userTwoFactor.findUnique({ where: { userId } }) : null;
    const ws = (req as any).workspaceId
      ? await db.workspace.findUnique({ where: { id: (req as any).workspaceId }, select: { requireTwoFactor: true } })
      : null;
    res.json({
      enabled: !!row?.enabled,
      configured: !!row,
      // Whether THIS sign-in session has passed the TOTP challenge (Fix 17).
      verified: userId ? await isSessionTwoFactorVerified(req) : false,
      requireTwoFactor: !!ws?.requireTwoFactor,
    });
  } catch (e) {
    res.json({ enabled: false, configured: false, verified: false, requireTwoFactor: false });
  }
});

router.get('/2fa/setup', async (req, res) => {
  try {
    const userId = (req as any).userId as string | undefined;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });
    // H1: setup must never silently disable an enabled 2FA — a stolen
    // session is exactly the threat 2FA exists for. Disabling requires
    // the current code via DELETE /2fa first.
    const existing = await db.userTwoFactor.findUnique({ where: { userId } });
    if (existing?.enabled) {
      return res.status(409).json({ error: '2FA is already enabled. Disable it with your current code before setting up again.' });
    }
    const secret = generateSecret();
    const otpUri = generateURI({ issuer: 'StoneAIO', label: userId, secret });
    const qrCodeUrl = await QRCode.toDataURL(otpUri);
    await db.userTwoFactor.upsert({
      where: { userId },
      update: { secretEncrypted: encryptString(secret), enabled: false, enabledAt: null },
      create: { userId, secretEncrypted: encryptString(secret), enabled: false },
    });
    res.json({ secret, qrCodeUrl });
  } catch (e) {
    console.error('[2FA setup]', e);
    res.status(500).json({ error: 'Failed to start 2FA setup' });
  }
});

router.post('/2fa/verify', validate({ body: TwoFactorCodeSchema }), async (req, res) => {
  const { code } = req.body;
  if (!code || String(code).length !== 6) {
    return res.status(400).json({ error: 'A 6-digit verification code is required' });
  }
  try {
    const userId = (req as any).userId as string | undefined;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });
    if (totpLocked(req, userId)) return res.status(429).json({ error: 'Too many failed codes. Wait 5 minutes and try again.' });
    const row = await db.userTwoFactor.findUnique({ where: { userId } });
    if (!row) {
      return res.status(400).json({ error: 'Set up 2FA first — no secret is stored for this account.' });
    }
    const ok = verifySync({
      token: String(code),
      secret: decryptString(row.secretEncrypted),
      epochTolerance: TOTP_TOLERANCE_SECONDS,
    }).valid;
    if (!ok) {
      totpRecordFailure(req, userId);
      return res.status(400).json({ error: 'Invalid code. Check your authenticator app and try again.' });
    }
    totpClearFailures(req, userId);
    await db.userTwoFactor.update({
      where: { userId },
      data: { enabled: true, enabledAt: new Date() },
    });
    // Enabling 2FA in this session proves it — the session is verified, so
    // the user isn't immediately challenged again for the code just entered.
    const sessionId = getSessionId(req);
    if (sessionId) {
      await db.twoFactorSession.upsert({
        where: { sessionId },
        update: { userId, verifiedAt: new Date() },
        create: { sessionId, userId, verifiedAt: new Date() },
      });
    }
    res.json({ success: true, message: '2FA enabled successfully' });
  } catch (e) {
    console.error('[2FA verify]', e);
    res.status(500).json({ error: 'Failed to verify code' });
  }
});

// ── Security — 2FA challenge (Fix 17) ────────────────────────────────────────
// Verifies a TOTP code for the CURRENT sign-in session. Called by the
// TwoFactorGate after sign-in when 2FA is enabled and this session hasn't
// passed the challenge yet. Success records the session as verified;
// the requireTwoFactor middleware then lets API calls through.
router.post('/2fa/challenge', validate({ body: TwoFactorCodeSchema }), async (req, res) => {
  const { code } = req.body;
  if (!code || String(code).length !== 6) {
    return res.status(400).json({ error: 'A 6-digit verification code is required' });
  }
  try {
    const userId = (req as any).userId as string | undefined;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });
    if (totpLocked(req, userId)) return res.status(429).json({ error: 'Too many failed codes. Wait 5 minutes and try again.' });
    const row = await db.userTwoFactor.findUnique({ where: { userId } });
    if (!row?.enabled) {
      return res.status(400).json({ error: 'Two-factor authentication is not enabled for this account.' });
    }
    const ok = verifySync({
      token: String(code),
      secret: decryptString(row.secretEncrypted),
      epochTolerance: TOTP_TOLERANCE_SECONDS,
    }).valid;
    if (!ok) {
      totpRecordFailure(req, userId);
      return res.status(400).json({ error: 'Invalid code. Check your authenticator app and try again.' });
    }
    totpClearFailures(req, userId);
    const sessionId = getSessionId(req);
    if (!sessionId) {
      return res.status(400).json({ error: 'Could not identify this sign-in session. Sign in again.' });
    }
    await db.twoFactorSession.upsert({
      where: { sessionId },
      update: { userId, verifiedAt: new Date() },
      create: { sessionId, userId, verifiedAt: new Date() },
    });
    res.json({ success: true, message: 'Two-factor verification passed' });
  } catch (e) {
    console.error('[2FA challenge]', e);
    res.status(500).json({ error: 'Failed to verify code' });
  }
});

router.delete('/2fa', async (req, res) => {
  const { code } = req.body ?? {};
  try {
    const userId = (req as any).userId as string | undefined;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });
    if (totpLocked(req, userId)) return res.status(429).json({ error: 'Too many failed codes. Wait 5 minutes and try again.' });
    const row = await db.userTwoFactor.findUnique({ where: { userId } });
    if (!row?.enabled) return res.status(400).json({ error: '2FA is not enabled for this account.' });
    if (!code || String(code).length !== 6) {
      return res.status(400).json({ error: 'Enter the current 6-digit code from your authenticator app to disable 2FA.' });
    }
    const ok = verifySync({
      token: String(code),
      secret: decryptString(row.secretEncrypted),
      epochTolerance: TOTP_TOLERANCE_SECONDS,
    }).valid;
    if (!ok) { totpRecordFailure(req, userId); return res.status(400).json({ error: 'Invalid code.' }); }
    totpClearFailures(req, userId);
    await db.userTwoFactor.delete({ where: { userId } });
    res.json({ success: true, message: '2FA disabled' });
  } catch (e) {
    console.error('[2FA disable]', e);
    res.status(500).json({ error: 'Failed to disable 2FA' });
  }
});

// ── Security — Sessions (real Clerk sessions) ────────────────────────────────
// Lists and revokes the current user's real Clerk sessions. In dev-bypass
// mode (no CLERK_SECRET_KEY) these honestly 503 instead of returning fake rows.
router.get('/sessions', async (req, res) => {
  if (!clerkConfigured()) {
    return res.status(503).json({ error: 'Sessions are managed by Clerk and are unavailable in dev mode (no CLERK_SECRET_KEY).' });
  }
  try {
    const { clerkClient } = await import('@clerk/express');
    const userId = (req as any).userId as string | undefined;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });
    const sessions = (await clerkClient.sessions.getSessionList({ userId })).data;
    const currentId = currentSessionId(req);
    res.json(
      sessions.map((s: any) => ({
        id: s.id,
        status: s.status,
        lastActiveAt: s.lastActiveAt ? new Date(s.lastActiveAt).toISOString() : null,
        expireAt: s.expireAt ? new Date(s.expireAt).toISOString() : null,
        isCurrent: currentId ? s.id === currentId : false,
      })),
    );
  } catch (e) {
    console.error('[Sessions list]', e);
    res.status(500).json({ error: 'Failed to list sessions' });
  }
});

router.delete('/sessions/:sessionId', async (req, res) => {
  if (!clerkConfigured()) {
    return res.status(503).json({ error: 'Sessions are managed by Clerk and are unavailable in dev mode (no CLERK_SECRET_KEY).' });
  }
  try {
    const { clerkClient } = await import('@clerk/express');
    const userId = (req as any).userId as string | undefined;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });
    const currentId = currentSessionId(req);
    if (currentId && req.params.sessionId === currentId) {
      return res.status(400).json({ error: 'You cannot revoke your current session here. Sign out instead.' });
    }
    const sessions = (await clerkClient.sessions.getSessionList({ userId })).data;
    if (!sessions.some((s: any) => s.id === req.params.sessionId)) {
      return res.status(404).json({ error: 'Session not found' });
    }
    await clerkClient.sessions.revokeSession(req.params.sessionId);
    res.json({ success: true, message: 'Session revoked' });
  } catch (e) {
    console.error('[Session revoke]', e);
    res.status(500).json({ error: 'Failed to revoke session' });
  }
});

export default router;
