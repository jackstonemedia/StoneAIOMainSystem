/**
 * Platform Admin monitor — aggregate-only cross-workspace view for Jack.
 * No message/feedback bodies, contact PII, or credentials ever leave here:
 * every query is a count / max-timestamp / token-sum grouped by workspace.
 * lastActiveAt is derived from real product timestamps (labeled as such in
 * the UI); null means no recorded product activity, not "never logged in"
 * (there is no login-tracking source).
 */
import { resolveEntitlement } from '../billing/entitlement.js';
import { activationSummary } from './activation.js';

type Db = any;
const DAY = 86400_000;
// DeepInfra Qwen list price (verified 2026-12-18): estimate only.
const INPUT_PER_1M = 0.06;
const OUTPUT_PER_1M = 0.36;

async function groupCount(db: Db, model: string, where: any = {}): Promise<Map<string, number>> {
  const rows = await db[model].groupBy({ by: ['workspaceId'], where, _count: { _all: true } });
  return new Map(rows.map((r: any) => [r.workspaceId, r._count?._all ?? r._count ?? 0]));
}
async function groupMax(db: Db, model: string, field: string, where: any = {}): Promise<Map<string, Date>> {
  const rows = await db[model].groupBy({ by: ['workspaceId'], where, _max: { [field]: true } });
  const out = new Map<string, Date>();
  for (const r of rows) { const v = r._max?.[field]; if (v) out.set(r.workspaceId, new Date(v)); }
  return out;
}

export async function platformMonitor(db: Db, now = new Date()) {
  const [workspaces, grants, activation] = await Promise.all([
    db.workspace.findMany({
      select: { id: true, name: true, ownerId: true, plan: true, subscriptionStatus: true, trialEndsAt: true, onboardingCompletedAt: true, onboardingSkippedAt: true, businessType: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    }),
    db.workspaceAccessGrant.findMany({
      where: { status: 'active' },
      select: { id: true, workspaceId: true, featurePlan: true, aiTokenCap: true, status: true, startsAt: true, endsAt: true, extendedDays: true },
      orderBy: { endsAt: 'desc' },
    }),
    activationSummary(db, 30, now),
  ]);
  const grantByWs = new Map<string, any>();
  for (const g of grants) if (!grantByWs.has(g.workspaceId)) grantByWs.set(g.workspaceId, g);

  const [gmail, contacts, captures, convs, inboxConvs, appts, deals, tasks, automations, workflows, feedbackOpen, feedbackTotal, members] = await Promise.all([
    groupCount(db, 'channelConnection', { provider: 'gmail', isActive: true }),
    groupCount(db, 'contact'), groupCount(db, 'captureEvent', { status: 'accepted' }),
    groupCount(db, 'conversation'), groupCount(db, 'inboxConversation'),
    groupCount(db, 'appointment'), groupCount(db, 'deal'), groupCount(db, 'task'),
    groupCount(db, 'automation', { status: 'ACTIVE' }),
    groupCount(db, 'workflow', { status: 'active' }),
    groupCount(db, 'feedbackItem', { status: 'open' }), groupCount(db, 'feedbackItem'),
    groupCount(db, 'workspaceMember'),
  ]);
  // AI tokens: current month AgentTokenUsage sums.
  const month = now.toISOString().slice(0, 7);
  const usageRows = await db.agentTokenUsage.groupBy({
    by: ['workspaceId'], where: { month },
    _sum: { inputTokens: true, outputTokens: true, totalTokens: true },
  });
  const usage = new Map(usageRows.map((r: any) => [r.workspaceId, r._sum ?? {}]));

  const maxMaps = await Promise.all([
    groupMax(db, 'captureEvent', 'createdAt'), groupMax(db, 'contact', 'createdAt'),
    groupMax(db, 'conversation', 'lastMessageAt'), groupMax(db, 'inboxConversation', 'lastActivityAt'),
    groupMax(db, 'appointment', 'createdAt'), groupMax(db, 'task', 'createdAt'),
    groupMax(db, 'deal', 'createdAt'), groupMax(db, 'feedbackItem', 'createdAt'),
    groupMax(db, 'automationEnrollment', 'enrolledAt'), groupMax(db, 'assistantUsage', 'updatedAt'),
  ]);

  const rows = workspaces.map((ws: any) => {
    const grant = grantByWs.get(ws.id) ?? null;
    const ent = resolveEntitlement(ws, grant, now);
    let lastActive: Date | null = null;
    for (const m of maxMaps) { const v = m.get(ws.id); if (v && (!lastActive || v > lastActive)) lastActive = v; }
    const u: any = usage.get(ws.id) ?? {};
    const input = u.inputTokens ?? 0, output = u.outputTokens ?? 0;
    const counts = {
      contacts: contacts.get(ws.id) ?? 0, captures: captures.get(ws.id) ?? 0,
      conversations: (convs.get(ws.id) ?? 0) + (inboxConvs.get(ws.id) ?? 0),
      appointments: appts.get(ws.id) ?? 0, deals: deals.get(ws.id) ?? 0, tasks: tasks.get(ws.id) ?? 0,
      automationsActive: (automations.get(ws.id) ?? 0) + (workflows.get(ws.id) ?? 0),
      feedbackOpen: feedbackOpen.get(ws.id) ?? 0, feedbackTotal: feedbackTotal.get(ws.id) ?? 0,
      members: members.get(ws.id) ?? 0,
    };
    const gmailConnected = (gmail.get(ws.id) ?? 0) > 0;
    const activated = !!ws.onboardingCompletedAt && (counts.captures > 0 || counts.contacts > 0) && (gmailConnected || counts.automationsActive > 0);
    const flags: string[] = [];
    if (!activated) flags.push('never_activated');
    if (grant && new Date(grant.endsAt).getTime() - now.getTime() <= 7 * DAY && new Date(grant.endsAt) > now) flags.push('trial_ending_soon');
    if (lastActive && now.getTime() - lastActive.getTime() > 14 * DAY) flags.push('inactive_14d');
    if (!lastActive && now.getTime() - new Date(ws.createdAt).getTime() > 3 * DAY) flags.push('no_activity');
    if (counts.feedbackOpen > 0) flags.push('open_feedback');
    if (ent.billingBlocked) flags.push('billing_blocked');
    return {
      id: ws.id, name: ws.name, ownerId: ws.ownerId, businessType: ws.businessType ?? null,
      createdAt: ws.createdAt, lastActiveAt: lastActive?.toISOString() ?? null,
      effectivePlan: ent.effectivePlan, paidPlan: ent.paidPlan, source: ent.source,
      subscriptionStatus: ws.subscriptionStatus ?? null, billingBlocked: ent.billingBlocked,
      trialEndsAt: ws.trialEndsAt ?? null,
      grant: grant ? { id: grant.id, featurePlan: grant.featurePlan, endsAt: grant.endsAt, extendedDays: grant.extendedDays ?? 0, aiTokenCap: grant.aiTokenCap } : null,
      onboarding: ws.onboardingCompletedAt ? 'completed' : ws.onboardingSkippedAt ? 'skipped' : 'not_started',
      gmailConnected, activated, counts, flags,
      ai: { month, inputTokens: input, outputTokens: output, totalTokens: u.totalTokens ?? input + output,
        estimatedCostUsd: Math.round(((input / 1e6) * INPUT_PER_1M + (output / 1e6) * OUTPUT_PER_1M) * 10000) / 10000 },
    };
  });
  return {
    generatedAt: now.toISOString(),
    summary: {
      workspaces: rows.length,
      activated: rows.filter((r: any) => r.activated).length,
      stuck: rows.filter((r: any) => r.flags.includes('never_activated') || r.flags.includes('no_activity')).length,
      trialEndingSoon: rows.filter((r: any) => r.flags.includes('trial_ending_soon')).length,
      openFeedback: rows.reduce((s: number, r: any) => s + r.counts.feedbackOpen, 0),
      aiTokensThisMonth: rows.reduce((s: number, r: any) => s + r.ai.totalTokens, 0),
      aiEstimatedCostUsd: Math.round(rows.reduce((s: number, r: any) => s + r.ai.estimatedCostUsd, 0) * 10000) / 10000,
    },
    activation, workspaces: rows,
    notes: ['Aggregate counts only — no message or feedback content.', 'Last active is derived from product activity timestamps; there is no login tracker.', 'AI cost is an estimate at DeepInfra list price.'],
  };
}
