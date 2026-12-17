// Phase 3 Slice 2 — access link service (beta access without a card).
//
// Security rules (blueprint build rules):
// - The raw token is generated here, returned ONCE at creation, and never
//   stored, logged, or exported. Only its sha256 hash persists.
// - Every lifecycle event writes an AccessAuditEvent (create / revoke /
//   redeem / extend / revoke-grant / expire / convert).
// - Expiry/revoke/convert are entitlement-only; workspace data is never
//   touched.
//
// All functions take `db` first (metering.ts pattern) so tests drive them
// with a fake. Errors are AccessError with an HTTP status + stable code.
import crypto from 'crypto';
import {
  ACCESS_GRANT_AI_TOKEN_CAP,
  ACCESS_GRANT_DURATION_DAYS,
  ACCESS_GRANT_FEATURE_PLAN,
  isKnownPlan,
  normalizePlan,
} from './plans.js';
import { isGrantActive } from './entitlement.js';

export class AccessError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Dev-bypass user id set by resolveWorkspace when Clerk is absent. */
export const DEV_BYPASS_USER_ID = 'test_user_new';

/**
 * Platform-admin gate: PLATFORM_ADMIN_USER_IDS env allowlist of Clerk
 * user ids (comma-separated). The dev-bypass user counts only outside
 * production, so local dev works without Clerk while prod can never be
 * administered by the bypass identity.
 */
export function isPlatformAdmin(
  userId: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (!userId) return false;
  if (userId === DEV_BYPASS_USER_ID && env.NODE_ENV !== 'production') return true;
  const allowlist = (env.PLATFORM_ADMIN_USER_IDS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return allowlist.includes(userId);
}

// ── Tokens ───────────────────────────────────────────────────────────────────

export function generateAccessToken(): string {
  return `sa_${crypto.randomBytes(32).toString('base64url')}`;
}

export function hashAccessToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function requireTokenShape(rawToken: unknown): string {
  if (typeof rawToken !== 'string' || rawToken.length < 16 || rawToken.length > 200) {
    throw new AccessError(404, 'LINK_NOT_FOUND', 'This access link is not valid.');
  }
  return rawToken;
}

// ── Audit ────────────────────────────────────────────────────────────────────

export type AccessEventType =
  | 'link_created'
  | 'link_revoked'
  | 'grant_redeemed'
  | 'grant_extended'
  | 'grant_revoked'
  | 'grant_expired'
  | 'grant_converted';

export async function writeAudit(
  db: any,
  event: {
    eventType: AccessEventType;
    workspaceId?: string | null;
    accessLinkId?: string | null;
    grantId?: string | null;
    actorId?: string | null;
    reason?: string | null;
    metadata?: Record<string, unknown> | null;
  },
): Promise<void> {
  await db.accessAuditEvent.create({
    data: {
      eventType: event.eventType,
      workspaceId: event.workspaceId ?? null,
      accessLinkId: event.accessLinkId ?? null,
      grantId: event.grantId ?? null,
      actorId: event.actorId ?? null,
      reason: event.reason ?? null,
      metadataJson: event.metadata ? JSON.stringify(event.metadata) : null,
    },
  });
}

// ── Link creation / listing / revoke ─────────────────────────────────────────

export interface CreateAccessLinkInput {
  label?: string | null;
  featurePlan?: string | null;
  durationDays?: number | null;
  aiTokenCap?: number | null;
  maxRedemptions?: number | null;
  expiresAt?: string | Date | null;
  allowedEmail?: string | null;
  allowedDomain?: string | null;
  allowOwnerMultiple?: boolean | null;
}

/** Link row as APIs may return it — tokenHash stripped, always. */
export function publicAccessLink(link: any) {
  if (!link) return link;
  const { tokenHash: _stripped, ...rest } = link;
  return rest;
}

function validateCreateInput(input: CreateAccessLinkInput, now: Date) {
  const featurePlan = input.featurePlan ?? ACCESS_GRANT_FEATURE_PLAN;
  if (!isKnownPlan(featurePlan) || normalizePlan(featurePlan) === 'free') {
    throw new AccessError(400, 'INVALID_FEATURE_PLAN', 'Feature plan must be basic, plus, or complete.');
  }
  const durationDays = input.durationDays ?? ACCESS_GRANT_DURATION_DAYS;
  if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 90) {
    throw new AccessError(400, 'INVALID_DURATION', 'Duration must be a whole number of days between 1 and 90.');
  }
  const aiTokenCap = input.aiTokenCap ?? ACCESS_GRANT_AI_TOKEN_CAP;
  if (!Number.isInteger(aiTokenCap) || aiTokenCap < 10_000 || aiTokenCap > ACCESS_GRANT_AI_TOKEN_CAP) {
    throw new AccessError(
      400,
      'INVALID_AI_CAP',
      `AI token cap must be between 10,000 and ${ACCESS_GRANT_AI_TOKEN_CAP.toLocaleString()} (the grant cap bound).`,
    );
  }
  const maxRedemptions = input.maxRedemptions ?? 1;
  if (!Number.isInteger(maxRedemptions) || maxRedemptions < 1 || maxRedemptions > 1000) {
    throw new AccessError(400, 'INVALID_MAX_REDEMPTIONS', 'Max redemptions must be between 1 and 1000.');
  }
  let expiresAt: Date | null = null;
  if (input.expiresAt) {
    expiresAt = input.expiresAt instanceof Date ? input.expiresAt : new Date(input.expiresAt);
    if (Number.isNaN(expiresAt.getTime()) || expiresAt <= now) {
      throw new AccessError(400, 'INVALID_LINK_EXPIRY', 'Link expiry must be a future date.');
    }
  }
  let allowedEmail: string | null = null;
  if (input.allowedEmail) {
    allowedEmail = String(input.allowedEmail).trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(allowedEmail)) {
      throw new AccessError(400, 'INVALID_ALLOWED_EMAIL', 'Allowed email is not a valid email address.');
    }
  }
  let allowedDomain: string | null = null;
  if (input.allowedDomain) {
    allowedDomain = String(input.allowedDomain).trim().toLowerCase().replace(/^@/, '');
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(allowedDomain)) {
      throw new AccessError(400, 'INVALID_ALLOWED_DOMAIN', 'Allowed domain is not a valid domain.');
    }
  }
  return {
    label: input.label ? String(input.label).slice(0, 200) : null,
    featurePlan: normalizePlan(featurePlan),
    durationDays,
    aiTokenCap,
    maxRedemptions,
    expiresAt,
    allowedEmail,
    allowedDomain,
    allowOwnerMultiple: input.allowOwnerMultiple === true,
  };
}

/** Create a link. The raw token is in the return value exactly once. */
export async function createAccessLink(
  db: any,
  actorId: string,
  input: CreateAccessLinkInput = {},
  now: Date = new Date(),
) {
  const fields = validateCreateInput(input, now);
  const rawToken = generateAccessToken();
  const link = await db.accessLink.create({
    data: { ...fields, tokenHash: hashAccessToken(rawToken), status: 'active', createdBy: actorId },
  });
  await writeAudit(db, {
    eventType: 'link_created',
    accessLinkId: link.id,
    actorId,
    metadata: {
      label: fields.label,
      featurePlan: fields.featurePlan,
      durationDays: fields.durationDays,
      aiTokenCap: fields.aiTokenCap,
      maxRedemptions: fields.maxRedemptions,
      restricted: !!(fields.allowedEmail || fields.allowedDomain),
    },
  });
  return { link: publicAccessLink(link), token: rawToken, accessPath: `/access/${rawToken}` };
}

export async function listAccessLinks(db: any) {
  const links = await db.accessLink.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
  return links.map(publicAccessLink);
}

export async function revokeAccessLink(db: any, actorId: string, linkId: string, reason?: string | null) {
  const link = await db.accessLink.findUnique({ where: { id: linkId } });
  if (!link) throw new AccessError(404, 'LINK_NOT_FOUND', 'Access link not found.');
  if (link.status === 'revoked') {
    throw new AccessError(409, 'LINK_ALREADY_REVOKED', 'This access link is already revoked.');
  }
  const updated = await db.accessLink.update({
    where: { id: linkId },
    data: { status: 'revoked', revokedAt: new Date(), revokedBy: actorId },
  });
  await writeAudit(db, {
    eventType: 'link_revoked',
    accessLinkId: linkId,
    actorId,
    reason: reason ?? null,
  });
  return publicAccessLink(updated);
}

// ── Preview + redeem ─────────────────────────────────────────────────────────

async function findLinkByToken(db: any, rawToken: string) {
  return db.accessLink.findUnique({ where: { tokenHash: hashAccessToken(rawToken) } });
}

function assertLinkRedeemable(link: any, now: Date): void {
  if (!link) throw new AccessError(404, 'LINK_NOT_FOUND', 'This access link is not valid.');
  if (link.status === 'revoked') {
    throw new AccessError(410, 'LINK_REVOKED', 'This access link has been revoked.');
  }
  if (link.expiresAt && new Date(link.expiresAt) <= now) {
    throw new AccessError(410, 'LINK_EXPIRED', 'This access link has expired.');
  }
  if (link.redemptionCount >= link.maxRedemptions) {
    throw new AccessError(409, 'LINK_EXHAUSTED', 'This access link has already been fully redeemed.');
  }
}

/**
 * Public preview: enough for the access page to render honestly, nothing
 * that leaks the token, its hash, the restricted email, or counts.
 */
export async function previewAccessLink(db: any, rawToken: unknown, now: Date = new Date()) {
  const token = requireTokenShape(rawToken);
  const link = await findLinkByToken(db, token);
  assertLinkRedeemable(link, now);
  return {
    valid: true,
    label: link.label,
    featurePlan: link.featurePlan,
    durationDays: link.durationDays,
    aiTokenCap: link.aiTokenCap,
    linkExpiresAt: link.expiresAt,
    restricted: !!(link.allowedEmail || link.allowedDomain),
  };
}

export interface RedeemInput {
  rawToken: unknown;
  userId: string;
  /** Target workspace (defaults to the request's resolved workspace). */
  workspaceId?: string | null;
  /** Create a fresh workspace for the grant instead of using an existing one. */
  createWorkspace?: boolean;
  workspaceName?: string | null;
  /** Redeemer's verified email (via Clerk) when available; null when not. */
  ownerEmail?: string | null;
}

export async function redeemAccessLink(db: any, input: RedeemInput, now: Date = new Date()) {
  const token = requireTokenShape(input.rawToken);
  if (!input.userId) throw new AccessError(401, 'AUTH_REQUIRED', 'Sign in to redeem this access link.');

  const run = async (tx: any) => {
    const link = await findLinkByToken(tx, token);
    assertLinkRedeemable(link, now);

    // Email/domain restriction, enforced only when set on the link. If the
    // redeemer's email cannot be verified, say so honestly instead of
    // waving them through or blaming them.
    if (link.allowedEmail || link.allowedDomain) {
      const email = input.ownerEmail?.trim().toLowerCase() || null;
      if (!email) {
        throw new AccessError(
          422,
          'EMAIL_VERIFICATION_UNAVAILABLE',
          'This access link is restricted to a specific email, and we could not verify your account email. Sign in with the invited email and try again.',
        );
      }
      if (link.allowedEmail && email !== link.allowedEmail) {
        throw new AccessError(403, 'EMAIL_NOT_ALLOWED', 'This access link was issued for a different email address.');
      }
      if (link.allowedDomain && !email.endsWith(`@${link.allowedDomain}`)) {
        throw new AccessError(403, 'DOMAIN_NOT_ALLOWED', 'This access link was issued for a different email domain.');
      }
    }

    // Resolve the target workspace: fresh one on request, else the given
    // workspace (membership verified — never grant into someone else's).
    let workspaceId: string;
    let createdWorkspace = false;
    if (input.createWorkspace) {
      await tx.user.upsert({ where: { clerkId: input.userId }, update: {}, create: { clerkId: input.userId } });
      const workspace = await tx.workspace.create({
        data: {
          name: (input.workspaceName?.trim() || 'My Stone AIO Workspace').slice(0, 200),
          ownerId: input.userId,
          plan: 'free',
        },
      });
      await tx.workspaceMember.create({
        data: { workspaceId: workspace.id, userId: input.userId, role: 'admin' },
      });
      workspaceId = workspace.id;
      createdWorkspace = true;
    } else {
      if (!input.workspaceId) {
        throw new AccessError(400, 'WORKSPACE_REQUIRED', 'Choose a workspace for this access grant.');
      }
      const member = await tx.workspaceMember.findFirst({
        where: { workspaceId: input.workspaceId, userId: input.userId },
        select: { workspaceId: true },
      });
      if (!member) {
        throw new AccessError(403, 'NOT_A_MEMBER', 'You are not a member of that workspace.');
      }
      workspaceId = input.workspaceId;
    }

    // One active grant per workspace.
    const workspaceGrant = await tx.workspaceAccessGrant.findFirst({
      where: { workspaceId, status: 'active', endsAt: { gt: now } },
      orderBy: { endsAt: 'desc' },
    });
    if (workspaceGrant) {
      throw new AccessError(
        409,
        'WORKSPACE_ALREADY_GRANTED',
        `This workspace already has active beta access until ${new Date(workspaceGrant.endsAt).toISOString().slice(0, 10)}.`,
      );
    }
    // One active grant per owner across workspaces, unless the link opts out.
    if (!link.allowOwnerMultiple) {
      const ownerGrant = await tx.workspaceAccessGrant.findFirst({
        where: { ownerId: input.userId, status: 'active', endsAt: { gt: now } },
        orderBy: { endsAt: 'desc' },
      });
      if (ownerGrant) {
        throw new AccessError(
          409,
          'OWNER_ALREADY_GRANTED',
          'Your account already has active beta access on another workspace.',
        );
      }
    }

    // Claim a redemption slot atomically: the conditional update loses the
    // race cleanly instead of over-redeeming a capped link.
    const claimed = await tx.accessLink.updateMany({
      where: { id: link.id, status: 'active', redemptionCount: { lt: link.maxRedemptions } },
      data: { redemptionCount: { increment: 1 } },
    });
    if (!claimed || claimed.count !== 1) {
      throw new AccessError(409, 'LINK_EXHAUSTED', 'This access link has already been fully redeemed.');
    }

    const grant = await tx.workspaceAccessGrant.create({
      data: {
        workspaceId,
        accessLinkId: link.id,
        ownerId: input.userId,
        featurePlan: link.featurePlan,
        aiTokenCap: link.aiTokenCap,
        status: 'active',
        startsAt: now,
        endsAt: new Date(now.getTime() + link.durationDays * DAY_MS),
      },
    });
    await writeAudit(tx, {
      eventType: 'grant_redeemed',
      workspaceId,
      accessLinkId: link.id,
      grantId: grant.id,
      actorId: input.userId,
      metadata: { durationDays: link.durationDays, createdWorkspace },
    });
    return { grant, workspaceId, createdWorkspace };
  };

  return typeof db.$transaction === 'function' ? db.$transaction(run) : run(db);
}

// ── Grant admin: list / extend / revoke / convert ────────────────────────────

export async function listGrants(db: any, status?: string | null) {
  return db.workspaceAccessGrant.findMany({
    where: status ? { status } : undefined,
    orderBy: { createdAt: 'desc' },
    take: 200,
  });
}

export const EXTEND_DAY_OPTIONS = [7, 14, 30];

export async function extendGrant(
  db: any,
  actorId: string,
  grantId: string,
  days: number,
  reason: string,
  now: Date = new Date(),
) {
  if (!EXTEND_DAY_OPTIONS.includes(days)) {
    throw new AccessError(400, 'INVALID_EXTENSION', `Extension must be one of ${EXTEND_DAY_OPTIONS.join(', ')} days.`);
  }
  if (!reason?.trim()) {
    throw new AccessError(400, 'REASON_REQUIRED', 'An extension reason is required for the audit trail.');
  }
  const grant = await db.workspaceAccessGrant.findUnique({ where: { id: grantId } });
  if (!grant) throw new AccessError(404, 'GRANT_NOT_FOUND', 'Access grant not found.');
  if (grant.status === 'revoked' || grant.status === 'converted') {
    throw new AccessError(409, 'GRANT_NOT_EXTENDABLE', `A ${grant.status} grant cannot be extended.`);
  }
  // Extending after expiry restarts from today (the lapsed days are not
  // silently charged against the extension); before expiry it stacks.
  const previousEndsAt = new Date(grant.endsAt);
  const afterExpiry = previousEndsAt <= now;
  const base = afterExpiry ? now : previousEndsAt;
  const newEndsAt = new Date(base.getTime() + days * DAY_MS);
  const updated = await db.workspaceAccessGrant.update({
    where: { id: grantId },
    data: {
      status: 'active',
      endsAt: newEndsAt,
      extendedDays: (grant.extendedDays ?? 0) + days,
    },
  });
  await writeAudit(db, {
    eventType: 'grant_extended',
    workspaceId: grant.workspaceId,
    accessLinkId: grant.accessLinkId,
    grantId,
    actorId,
    reason: reason.trim(),
    metadata: { days, previousEndsAt: previousEndsAt.toISOString(), newEndsAt: newEndsAt.toISOString(), afterExpiry },
  });
  return updated;
}

export async function revokeGrant(
  db: any,
  actorId: string,
  grantId: string,
  reason?: string | null,
  now: Date = new Date(),
) {
  const grant = await db.workspaceAccessGrant.findUnique({ where: { id: grantId } });
  if (!grant) throw new AccessError(404, 'GRANT_NOT_FOUND', 'Access grant not found.');
  if (grant.status === 'revoked') {
    throw new AccessError(409, 'GRANT_ALREADY_REVOKED', 'This access grant is already revoked.');
  }
  if (grant.status === 'converted') {
    throw new AccessError(409, 'GRANT_CONVERTED', 'This grant already converted to a paid plan.');
  }
  const updated = await db.workspaceAccessGrant.update({
    where: { id: grantId },
    data: { status: 'revoked', revokedAt: now, revokedBy: actorId },
  });
  await writeAudit(db, {
    eventType: 'grant_revoked',
    workspaceId: grant.workspaceId,
    accessLinkId: grant.accessLinkId,
    grantId,
    actorId,
    reason: reason ?? null,
  });
  return updated;
}

/** Mark a grant converted to paid (Slice 4 Stripe webhook/verify calls this). */
export async function markGrantConverted(
  db: any,
  grantId: string,
  actorId: string = 'system',
  metadata?: Record<string, unknown> | null,
  now: Date = new Date(),
) {
  const grant = await db.workspaceAccessGrant.findUnique({ where: { id: grantId } });
  if (!grant) throw new AccessError(404, 'GRANT_NOT_FOUND', 'Access grant not found.');
  if (grant.status === 'converted') return grant; // idempotent for webhook retries
  const updated = await db.workspaceAccessGrant.update({
    where: { id: grantId },
    data: { status: 'converted', convertedAt: now },
  });
  await writeAudit(db, {
    eventType: 'grant_converted',
    workspaceId: grant.workspaceId,
    accessLinkId: grant.accessLinkId,
    grantId,
    actorId,
    metadata: metadata ?? null,
  });
  return updated;
}

// ── Expiry sweep + reminders ─────────────────────────────────────────────────

/**
 * Mark lapsed grants expired + audit. Entitlement already ignores them
 * (lazy expiry); this keeps stored status and the audit trail honest.
 */
export async function sweepExpiredGrants(db: any, now: Date = new Date()): Promise<number> {
  const lapsed = await db.workspaceAccessGrant.findMany({
    where: { status: 'active', endsAt: { lte: now } },
    take: 500,
  });
  let swept = 0;
  for (const grant of lapsed) {
    await db.workspaceAccessGrant.update({ where: { id: grant.id }, data: { status: 'expired' } });
    await writeAudit(db, {
      eventType: 'grant_expired',
      workspaceId: grant.workspaceId,
      accessLinkId: grant.accessLinkId,
      grantId: grant.id,
      actorId: 'system',
      metadata: { endsAt: new Date(grant.endsAt).toISOString() },
    });
    swept += 1;
  }
  return swept;
}

export interface GrantReminderState {
  state: 'none' | 'active' | 'expired' | 'revoked' | 'converted';
  grantId: string | null;
  featurePlan: string | null;
  aiTokenCap: number | null;
  startsAt: Date | null;
  endsAt: Date | null;
  daysRemaining: number | null;
  /** Day-21 / day-25 / day-30 milestones, by days remaining (9 / 5 / 0). */
  milestone: 'day21' | 'day25' | 'day30' | null;
  message: string | null;
}

/** In-app countdown/reminder state for a workspace's latest grant. */
export async function getGrantReminderState(
  db: any,
  workspaceId: string,
  now: Date = new Date(),
): Promise<GrantReminderState> {
  const grant = await db.workspaceAccessGrant.findFirst({
    where: { workspaceId },
    orderBy: { createdAt: 'desc' },
  });
  if (!grant) {
    return {
      state: 'none', grantId: null, featurePlan: null, aiTokenCap: null,
      startsAt: null, endsAt: null, daysRemaining: null, milestone: null, message: null,
    };
  }
  const endsAt = new Date(grant.endsAt);
  const active = isGrantActive(grant, now);
  const state: GrantReminderState['state'] = active
    ? 'active'
    : grant.status === 'active'
      ? 'expired'
      : grant.status;
  const daysRemaining = Math.max(0, Math.ceil((endsAt.getTime() - now.getTime()) / DAY_MS));
  let milestone: GrantReminderState['milestone'] = null;
  let message: string | null = null;
  if (state === 'active' && daysRemaining <= 5) {
    milestone = 'day25';
    message = `Your beta access ends in ${daysRemaining} day${daysRemaining === 1 ? '' : 's'}. Pick a plan to keep everything running — your data stays either way.`;
  } else if (state === 'active' && daysRemaining <= 9) {
    milestone = 'day21';
    message = `Your beta access ends in ${daysRemaining} days. Tell us what is working, and pick a plan when you are ready.`;
  } else if (state === 'expired') {
    milestone = 'day30';
    message = 'Your beta access has ended and this workspace is on the Free plan. Your data is intact — upgrade any time to restore full access.';
  }
  return {
    state,
    grantId: grant.id,
    featurePlan: grant.featurePlan,
    aiTokenCap: grant.aiTokenCap,
    startsAt: new Date(grant.startsAt),
    endsAt,
    daysRemaining: state === 'active' ? daysRemaining : 0,
    milestone,
    message,
  };
}

export async function listAuditEvents(
  db: any,
  filter: { workspaceId?: string; grantId?: string; accessLinkId?: string; limit?: number } = {},
) {
  const where: Record<string, unknown> = {};
  if (filter.workspaceId) where.workspaceId = filter.workspaceId;
  if (filter.grantId) where.grantId = filter.grantId;
  if (filter.accessLinkId) where.accessLinkId = filter.accessLinkId;
  const take = Math.min(Math.max(filter.limit ?? 100, 1), 500);
  return db.accessAuditEvent.findMany({ where, orderBy: { createdAt: 'desc' }, take });
}
