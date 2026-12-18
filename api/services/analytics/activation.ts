/**
 * Activation analytics (Phase 6) — derived from real product tables,
 * no third-party tracker, no invented numbers. Platform-admin only
 * (mounted under /api/access/admin/activation).
 *
 * Funnel: signup (workspace created) -> onboarding completed ->
 * first recipe/automation active -> first lead captured ->
 * first reply sent -> trial converted. Plus weekly active workspaces
 * (any capture/message/automation enrollment in the last 7 days).
 */
export interface ActivationSummary {
  generatedAt: string;
  windowDays: number;
  workspacesTotal: number;
  signupsInWindow: number;
  onboardingCompleted: number;
  onboardingRate: number | null;
  recipeActiveWorkspaces: number;
  leadCapturedWorkspaces: number;
  replySentWorkspaces: number;
  grantsActive: number;
  grantsConverted: number;
  conversionRate: number | null;
  weeklyActiveWorkspaces: number;
}

type Db = any;

async function distinctWorkspaceCount(rows: Array<{ workspaceId: string }>): Promise<number> {
  return new Set(rows.map((r) => r.workspaceId)).size;
}

export async function activationSummary(db: Db, windowDays = 30, now = new Date()): Promise<ActivationSummary> {
  const since = new Date(now.getTime() - windowDays * 86400_000);
  const weekAgo = new Date(now.getTime() - 7 * 86400_000);
  const [
    workspacesTotal, signupsInWindow, onboardingCompleted,
    activeAutomations, captures, replies,
    grantsActive, grantsConverted,
    weekCaptures, weekMessages, weekEnrollments,
  ] = await Promise.all([
    db.workspace.count(),
    db.workspace.count({ where: { createdAt: { gte: since } } }),
    db.workspace.count({ where: { onboardingCompletedAt: { not: null } } }),
    db.automation.findMany({ where: { status: 'ACTIVE' }, select: { workspaceId: true } }),
    db.captureEvent.findMany({ where: { status: 'accepted' }, select: { workspaceId: true } }),
    db.inboxMessage.findMany({ where: { senderType: 'agent' }, select: { workspaceId: true } }),
    db.workspaceAccessGrant.count({ where: { status: 'active' } }),
    db.workspaceAccessGrant.count({ where: { status: 'converted' } }),
    db.captureEvent.findMany({ where: { createdAt: { gte: weekAgo } }, select: { workspaceId: true } }),
    db.inboxMessage.findMany({ where: { createdAt: { gte: weekAgo } }, select: { workspaceId: true } }),
    db.automationEnrollment.findMany({ where: { enrolledAt: { gte: weekAgo } }, select: { workspaceId: true } }),
  ]);
  const grantsTotal = grantsActive + grantsConverted;
  return {
    generatedAt: now.toISOString(),
    windowDays,
    workspacesTotal,
    signupsInWindow,
    onboardingCompleted,
    onboardingRate: workspacesTotal ? onboardingCompleted / workspacesTotal : null,
    recipeActiveWorkspaces: await distinctWorkspaceCount(activeAutomations),
    leadCapturedWorkspaces: await distinctWorkspaceCount(captures),
    replySentWorkspaces: await distinctWorkspaceCount(replies),
    grantsActive,
    grantsConverted,
    conversionRate: grantsTotal ? grantsConverted / grantsTotal : null,
    weeklyActiveWorkspaces: await distinctWorkspaceCount([...weekCaptures, ...weekMessages, ...weekEnrollments]),
  };
}
