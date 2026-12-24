// Phase 5 token metering — the agent's Qwen choke point.
// Every agent LLM path checks the workspace's monthly budget before
// calling and records usage after. Counts prefer the API's
// provider-reported usage when present and fall back to a chars/4 estimate,
// which is always an estimate, never presented as exact.
//
// Budgets are PROVISIONAL (Blueprint 1): Billing Core still owes the
// settled tier names and prices. Unknown plans fall back to the
// lowest tier, never higher.
import type { PrismaClient } from '@prisma/client';
import {
  ACCESS_GRANT_WEB_SEARCH_PLAN,
  planConfig,
  TRIAL_DAYS,
  type CanonicalPlan,
} from '../billing/plans.js';
import {
  getActiveGrant,
  isPlatformAdmin,
  type Entitlement,
} from '../billing/entitlement.js';

/** Monthly token budgets by workspace plan string. */
export const MONTHLY_BUDGETS: Record<string, number> = {
  free: 100_000,
  starter: 500_000,
  basic: 500_000,
  pro: 2_500_000,
  plus: 2_500_000,
  team: 10_000_000,
  ultra: 10_000_000,
  complete: 10_000_000,
};

export const DEFAULT_BUDGET = 100_000;

export function budgetForPlan(plan: string | null | undefined): number {
  if (!plan) return DEFAULT_BUDGET;
  return MONTHLY_BUDGETS[plan.toLowerCase()] ?? DEFAULT_BUDGET;
}

/**
 * Trial token budget (Blueprint 3 Phase 3, D1 — Jack-confirmed
 * 2026-11-10): a trialing workspace gets the pro-rated plan budget
 * with a 500k floor, never the full plan budget. Basic 500,000 (the
 * floor binds), Plus 583,333, Complete 2,333,333 for the 7-day trial.
 * Floored to whole tokens, so the cap never exceeds the pro-rata
 * share. TRIAL_DAYS stays 7 (Jack-confirmed); a 2-week trial is a
 * one-line change he has not asked for.
 */
export const TRIAL_BUDGET_FLOOR = 500_000;

export function trialBudgetForPlan(
  plan: string | null | undefined,
  trialDays: number = TRIAL_DAYS,
): number {
  return Math.max(
    Math.floor((budgetForPlan(plan) * trialDays) / 30),
    TRIAL_BUDGET_FLOOR,
  );
}

export interface TrialWorkspaceShape {
  plan?: string | null;
  trialEndsAt?: Date | string | null;
  subscriptionStatus?: string | null;
}

/**
 * True only while the workspace is inside a live trial: Stripe
 * reports 'trialing' and the trial end is still in the future.
 * "Has never paid" needs no extra field: Stripe only reports
 * 'trialing' before the first payment is collected, and trials are
 * once per workspace (qualifiesForTrial in billing/plans.ts) — a
 * trialing workspace has, by construction, never paid. A stale
 * 'trialing' status with an expired trialEndsAt fails open to the
 * full plan budget (the meter still blocks there), never to
 * unmetered.
 */
export function isTrialingWorkspace(
  ws: TrialWorkspaceShape | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!ws || ws.subscriptionStatus !== 'trialing') return false;
  const endsAt = ws.trialEndsAt instanceof Date ? ws.trialEndsAt : ws.trialEndsAt ? new Date(ws.trialEndsAt) : null;
  if (!endsAt || Number.isNaN(endsAt.getTime())) return false;
  return endsAt > now;
}

/** The enforced monthly budget for a workspace: the trial budget
 *  while trialing, else the plan budget. */
export function budgetForWorkspace(
  ws: TrialWorkspaceShape | null | undefined,
  now: Date = new Date(),
): number {
  return isTrialingWorkspace(ws, now)
    ? trialBudgetForPlan(ws?.plan ?? null)
    : budgetForPlan(ws?.plan ?? null);
}

/** Calendar month bucket key, UTC. A new month is a new bucket. */
export function monthKey(d: Date = new Date()): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** First day of next month (UTC), for the reset message. */
export function nextResetLabel(d: Date = new Date()): string {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const next = m === 12 ? new Date(Date.UTC(y + 1, 0, 1)) : new Date(Date.UTC(y, m, 1));
  return next.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

// Token usage helpers live in packages/ai/usage.ts (shared with the engine,
// which cannot import the API layer). Imported here for local use and
// re-exported so every existing import from metering.js keeps working.
import { estimateTokens, extractUsage, type TokenUsage } from '../../../packages/ai/usage.js';
import { estimateQwenCostUsd, isAiKillSwitchOn } from '../../../packages/ai/qwen-client.js';
export { estimateTokens, extractUsage, type TokenUsage } from '../../../packages/ai/usage.js';

export interface UsageTotal extends TokenUsage {
  total: number;
}

/** Current month's usage for a workspace (zeros when no bucket yet).
 * The total is the sum of the OLD agent's monthly bucket
 * (`agent_token_usage`) and the NEW assistant's daily per-user table
 * (`assistant_usage`, rolled up by month) — the two tables are the two
 * write paths for the same workspace budget, and each turn writes to
 * exactly one of them, so the sum never double-counts. The input/output
 * split comes from the old bucket only: `assistant_usage` stores a
 * single `tokens` figure with no split. */
export async function getUsage(
  db: PrismaClient,
  workspaceId: string,
  month: string = monthKey(),
): Promise<UsageTotal> {
  const row = await (db as any).agentTokenUsage.findUnique({
    where: { workspaceId_month: { workspaceId, month } },
  });
  const agent = row
    ? { input: row.inputTokens, output: row.outputTokens, total: row.totalTokens }
    : { input: 0, output: 0, total: 0 };
  const assistantTokens = await getAssistantUsage(db, workspaceId, month);
  return { input: agent.input, output: agent.output, total: agent.total + assistantTokens };
}

/**
 * Monthly rollup of the NEW assistant's daily per-user usage
 * (`assistant_usage.tokens`, one row per workspace+user+day).
 * Defensive by design: if the table does not exist yet (the Assistant*
 * tables have no production migration — launch gap C.1), return 0
 * instead of breaking this shared path, which the old agent's
 * `checkBudget` also reads. A missing table means the assistant is
 * unmetered (its current state), never a crash in the old agent.
 */
export async function getAssistantUsage(
  db: PrismaClient,
  workspaceId: string,
  month: string = monthKey(),
): Promise<number> {
  try {
    const agg = await (db as any).assistantUsage.aggregate({
      _sum: { tokens: true },
      where: { workspaceId, day: { startsWith: month } },
    });
    return agg?._sum?.tokens ?? 0;
  } catch (err) {
    console.warn(
      '[Metering] assistant_usage rollup unavailable, counting 0:',
      (err as Error)?.message,
    );
    return 0;
  }
}

// ── Daily caps, cost aggregation, alerts (Qwen slice 4) ─────────────
// In-memory per-process daily counters fed by recordUsage (the shared
// metering choke point). They reset on restart and at UTC midnight;
// the monthly DB bucket remains the durable budget. Caps are env-set
// (AI_DAILY_WORKSPACE_TOKEN_CAP / AI_DAILY_WORKSPACE_ACTION_CAP);
// unset = no daily cap. Alerts are log + admin-visible state only —
// no external sends.

export interface DailyAiUsage {
  day: string;
  tokens: number;
  actions: number;
  estCostUsd: number;
  /** Web searches (Exa) run today + their estimated cost. */
  searches: number;
  searchEstCostUsd: number;
  /** Tier cap most recently applied to this workspace today (after
   *  the env ceiling), so getAiCostState reports what was enforced. */
  searchCap?: number;
  alerted80: boolean;
  alerted100: boolean;
}

const dailyUsage = new Map<string, DailyAiUsage>();

export function dayKey(d: Date = new Date()): string {
  return d.toISOString().slice(0, 10);
}

function dailyCap(envName: string): number | null {
  const raw = process.env[envName]?.trim();
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
}

export function dailyCaps(): { tokenCap: number | null; actionCap: number | null } {
  return {
    tokenCap: dailyCap('AI_DAILY_WORKSPACE_TOKEN_CAP'),
    actionCap: dailyCap('AI_DAILY_WORKSPACE_ACTION_CAP'),
  };
}

function dailyEntry(workspaceId: string): DailyAiUsage {
  const day = dayKey();
  const key = `${workspaceId}|${day}`;
  let entry = dailyUsage.get(key);
  if (!entry) {
    entry = { day, tokens: 0, actions: 0, estCostUsd: 0, searches: 0, searchEstCostUsd: 0, alerted80: false, alerted100: false };
    dailyUsage.set(key, entry);
    // Prune stale days so the map stays bounded.
    for (const k of dailyUsage.keys()) if (!k.endsWith(`|${day}`)) dailyUsage.delete(k);
  }
  return entry;
}

/** True when today's recorded usage already hit a configured daily cap. */
export function dailyCapExceeded(workspaceId: string): boolean {
  const { tokenCap, actionCap } = dailyCaps();
  if (tokenCap === null && actionCap === null) return false;
  const entry = dailyEntry(workspaceId);
  return (tokenCap !== null && entry.tokens >= tokenCap) ||
    (actionCap !== null && entry.actions >= actionCap);
}

export function dailyCapMessage(): string {
  return 'AI is paused for this workspace for the rest of today (daily AI limit reached). ' +
    'The rest of Stone AIO works normally, and AI resumes tomorrow. Contact support if you need a higher limit.';
}

/** Admin-visible AI cost/cap state for one workspace (no secrets).
 *  `dailySearchCap` is the tier cap actually applied: the explicit
 *  `searchCap` when the caller resolved one, else the cap last
 *  enforced for this workspace today, else the Free cap (unknown
 *  workspace reads as Free, never higher). The env ceiling applies
 *  in every case. */
export function getAiCostState(workspaceId: string, searchCap?: number) {
  const entry = dailyEntry(workspaceId);
  const caps = dailyCaps();
  return {
    killSwitch: isAiKillSwitchOn(),
    day: entry.day,
    dailyTokens: entry.tokens,
    dailyActions: entry.actions,
    dailyEstCostUsd: Number(entry.estCostUsd.toFixed(6)),
    dailyTokenCap: caps.tokenCap,
    dailyActionCap: caps.actionCap,
    dailyCapExceeded: dailyCapExceeded(workspaceId),
    dailySearches: entry.searches,
    dailySearchEstCostUsd: Number(entry.searchEstCostUsd.toFixed(6)),
    dailySearchCap: effectiveWebSearchCap(searchCap ?? entry.searchCap),
  };
}

/** Test hook: clear in-memory daily counters. */
export function resetDailyAiUsage(): void {
  dailyUsage.clear();
  searchBurst.clear();
}

// ── Web search (Exa) metering ───────────────────────────────────────
// Same in-memory daily counters as AI usage (UTC day bucket; counters
// reset on restart and at UTC midnight — persisting them is a known
// follow-up, and tiering bounds what a restart re-opens). The daily
// cap is tiered by plan (plans.ts webSearchDailyCap: Free 5 / Basic
// 20 / Plus 50 / Complete 100 searches/workspace/day) plus a burst
// limit so one conversation cannot hammer the provider. Env
// WEB_SEARCH_DAILY_WORKSPACE_CAP, when set to a positive number, is a
// global ceiling for incidents: it can only lower a tier cap, never
// raise one. Both limits are enforced before the Exa call; the search
// is recorded when the gate passes (a failed provider call still
// consumed the attempt), and never recorded when blocked.

export const WEB_SEARCH_BURST_PER_MINUTE = 10;

const searchBurst = new Map<string, number[]>();

/** Tier cap for a plan string. Legacy aliases normalize via
 *  normalizePlan (starter→Basic, pro→Plus, team/ultra→Complete);
 *  unknown/missing reads as Free, never higher. */
export function webSearchDailyCapForPlan(plan: string | null | undefined): number {
  return planConfig(plan).webSearchDailyCap;
}

/** Ops ceiling from env, or null when unset/invalid (tier cap stands). */
export function webSearchEnvCeiling(): number | null {
  const raw = process.env.WEB_SEARCH_DAILY_WORKSPACE_CAP?.trim();
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
}

/** The cap actually enforced: the resolved tier cap (Free when the
 *  caller resolved none or passed garbage) clamped by the env
 *  ceiling. The ceiling only ever lowers. */
export function effectiveWebSearchCap(tierCap?: number | null): number {
  const tier =
    typeof tierCap === 'number' && Number.isFinite(tierCap) && tierCap > 0
      ? Math.floor(tierCap)
      : webSearchDailyCapForPlan('free');
  const ceiling = webSearchEnvCeiling();
  return ceiling === null ? tier : Math.min(tier, ceiling);
}

const PLAN_LABELS: Record<CanonicalPlan, string> = {
  free: 'the Free plan',
  basic: 'the Basic plan',
  plus: 'the Plus plan',
  complete: 'the Complete plan',
};

/**
 * Resolve a workspace entitlement to its web-search cap + the label
 * the limit message names. Platform-admin-owned → Complete (100).
 * An active beta grant contributes the Plus cap (50) — search follows
 * the grant's bounded budget, not its Complete feature level — and a
 * paid plan above that keeps its higher cap (max, mirroring the AI
 * token budget rule). Blocked subscription status already reads as
 * Free in `paidPlan`, so a past-due workspace drops to 5/day unless a
 * grant is active (beta access is not revoked by a billing problem).
 */
export function webSearchCapForEntitlement(
  entitlement: Entitlement,
): { cap: number; planLabel: string } {
  if (entitlement.source === 'platform_admin') {
    return { cap: webSearchDailyCapForPlan('complete'), planLabel: PLAN_LABELS.complete };
  }
  const paidCap = webSearchDailyCapForPlan(entitlement.paidPlan);
  const grantCap = entitlement.grant
    ? webSearchDailyCapForPlan(ACCESS_GRANT_WEB_SEARCH_PLAN)
    : 0;
  if (grantCap > paidCap) {
    return { cap: grantCap, planLabel: 'beta access' };
  }
  return { cap: paidCap, planLabel: PLAN_LABELS[entitlement.paidPlan] };
}

export function checkAndRecordWebSearch(
  workspaceId: string,
  estCostUsd: number,
  tierCap?: number | null,
  now: number = Date.now(),
): { allowed: boolean; reason?: 'daily_cap' | 'burst'; searchesToday: number; cap: number } {
  const cap = effectiveWebSearchCap(tierCap);
  const entry = dailyEntry(workspaceId);
  entry.searchCap = cap;
  if (entry.searches >= cap) {
    return { allowed: false, reason: 'daily_cap', searchesToday: entry.searches, cap };
  }
  const recent = (searchBurst.get(workspaceId) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= WEB_SEARCH_BURST_PER_MINUTE) {
    searchBurst.set(workspaceId, recent);
    return { allowed: false, reason: 'burst', searchesToday: entry.searches, cap };
  }
  recent.push(now);
  searchBurst.set(workspaceId, recent);
  entry.searches += 1;
  entry.searchEstCostUsd += estCostUsd;
  console.info(
    `[WEB-SEARCH-COST] workspace=${workspaceId} estUsd=${estCostUsd.toFixed(6)} ` +
    `daySearches=${entry.searches}/${cap} daySearchEstUsd=${entry.searchEstCostUsd.toFixed(6)}`,
  );
  return { allowed: true, searchesToday: entry.searches, cap };
}

function trackDaily(workspaceId: string, usage: TokenUsage): void {
  const entry = dailyEntry(workspaceId);
  const tokens = usage.input + usage.output;
  entry.tokens += tokens;
  entry.actions += 1;
  const cost = typeof usage.costUsd === 'number'
    ? usage.costUsd
    : estimateQwenCostUsd({
        input: usage.input,
        output: usage.output,
        cachedInput: usage.cachedInput ?? 0,
        total: tokens,
      });
  entry.estCostUsd += cost;
  console.info(
    `[AI-COST] workspace=${workspaceId} tokens=${tokens} estUsd=${cost.toFixed(6)} ` +
    `dayTokens=${entry.tokens} dayActions=${entry.actions} dayEstUsd=${entry.estCostUsd.toFixed(6)}`,
  );
  const { tokenCap, actionCap } = dailyCaps();
  const pct = Math.max(
    tokenCap ? entry.tokens / tokenCap : 0,
    actionCap ? entry.actions / actionCap : 0,
  );
  if (pct >= 1 && !entry.alerted100) {
    entry.alerted100 = true;
    console.warn(`[AI-COST-ALERT] workspace=${workspaceId} daily AI cap reached (tokens=${entry.tokens}/${tokenCap ?? '-'} actions=${entry.actions}/${actionCap ?? '-'}); AI paused for this workspace until tomorrow.`);
  } else if (pct >= 0.8 && !entry.alerted80) {
    entry.alerted80 = true;
    console.warn(`[AI-COST-ALERT] workspace=${workspaceId} at ${Math.round(pct * 100)}% of daily AI cap (tokens=${entry.tokens}/${tokenCap ?? '-'} actions=${entry.actions}/${actionCap ?? '-'}).`);
  }
}

/** Add one call's usage to the month's bucket (upsert-increment). */
export async function recordUsage(
  db: PrismaClient,
  workspaceId: string,
  usage: TokenUsage,
  month: string = monthKey(),
): Promise<void> {
  trackDaily(workspaceId, usage);
  await (db as any).agentTokenUsage.upsert({
    where: { workspaceId_month: { workspaceId, month } },
    update: {
      inputTokens: { increment: usage.input },
      outputTokens: { increment: usage.output },
      totalTokens: { increment: usage.input + usage.output },
    },
    create: {
      workspaceId,
      month,
      inputTokens: usage.input,
      outputTokens: usage.output,
      totalTokens: usage.input + usage.output,
    },
  });
}

export interface BudgetCheck {
  allowed: boolean;
  used: number;
  budget: number;
  pct: number;
  month: string;
  plan: string | null;
  /** True when blocked by the daily cap rather than the monthly budget. */
  dailyCapExceeded?: boolean;
}

/**
 * Whether the workspace may make another LLM call. Bypass skips the
 * block only (usage is still recorded); it exists for the dev-only
 * eval workspace and must never be true in production.
 */
export async function checkBudget(
  db: PrismaClient,
  workspaceId: string,
  opts: { bypass?: boolean } = {},
): Promise<BudgetCheck> {
  const month = monthKey();
  const ws = await (db as any).workspace.findUnique({
    where: { id: workspaceId },
    select: { plan: true, trialEndsAt: true, subscriptionStatus: true, ownerId: true },
  });
  const plan = ws?.plan ?? null;
  // Phase 3: an active beta access grant raises the budget floor to its
  // AI cap (default 2.5M) — max(paid/trial budget, grant cap). The grant
  // never grants Complete's 10M through its feature level, and a paid
  // workspace above the cap keeps its higher paid budget.
  const grant = await getActiveGrant(db as any, workspaceId);
  // Platform-admin-owned workspace (Jack / internal) resolves Complete
  // entitlement, including the Complete AI budget floor.
  const budget = isPlatformAdmin((ws as any)?.ownerId)
    ? Math.max(budgetForWorkspace(ws), budgetForPlan('complete'))
    : grant
      ? Math.max(budgetForWorkspace(ws), grant.aiTokenCap)
      : budgetForWorkspace(ws);
  const used = (await getUsage(db, workspaceId, month)).total;
  const dailyBlocked = opts.bypass !== true && dailyCapExceeded(workspaceId);
  return {
    allowed: !dailyBlocked && (opts.bypass === true || used < budget),
    dailyCapExceeded: dailyBlocked,
    used,
    budget,
    pct: budget > 0 ? Math.round((used / budget) * 100) : 0,
    month,
    plan,
  };
}

/** True only when this recording crosses the 80% line (warn once). */
export function crossedWarningThreshold(usedBefore: number, usedAfter: number, budget: number): boolean {
  return usedBefore < budget * 0.8 && usedAfter >= budget * 0.8;
}

/**
 * Budget gate for the NEW assistant paths (chat turns, temporary chat,
 * scheduled tasks, regenerate/edit). Returns the plain-words block
 * message when the workspace has used its monthly plan budget.
 * Never throws: a metering read failure logs loudly and allows the
 * request, so a metering outage can't take the assistant down. The
 * post-turn usage recording still runs, so usage is not silently lost.
 * (The orchestrator does not use this helper — it needs the raw
 * BudgetCheck numbers for the 80% warning — but follows the same
 * fail-open-on-read-error rule.)
 */
export async function checkAssistantBudget(
  db: PrismaClient,
  workspaceId: string,
): Promise<{ allowed: boolean; message?: string }> {
  try {
    const check = await checkBudget(db, workspaceId);
    if (check.allowed) return { allowed: true };
    return { allowed: false, message: budgetExhaustedMessage(check) };
  } catch (err) {
    console.error(
      '[AssistantBudget] Budget check failed (allowing request):',
      (err as Error)?.message,
    );
    return { allowed: true };
  }
}

export function budgetExhaustedMessage(check: BudgetCheck): string {
  if (check.dailyCapExceeded) return dailyCapMessage();
  return (
    `Your AI Agent token budget for this month is used up (${check.used.toLocaleString()} of ` +
    `${check.budget.toLocaleString()} tokens). It resets on ${nextResetLabel()}. ` +
    `Contact support if you need a higher limit.`
  );
}

export function budgetWarningMessage(used: number, budget: number): string {
  const pct = Math.round((used / budget) * 100);
  return (
    `Heads up: you have used ${pct}% of this month's AI Agent token budget ` +
    `(${used.toLocaleString()} of ${budget.toLocaleString()} tokens).`
  );
}
