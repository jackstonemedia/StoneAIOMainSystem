/**
 * Notification producers — Unified Slice F (roadmap B-2).
 *
 * Every intended in-app notification, in one enumerable place. Before this
 * slice the read side (list/unread/SSE/preferences/TopBar badge) existed
 * but producers were scattered direct `db.notification.create` calls with
 * no SSE broadcast, no dedupe, and most events missing entirely; the panel
 * even read localStorage, so produced rows were invisible.
 *
 * `notify()` is the only write path: preference check → dedupe (same
 * workspace + dedupeKey inside the window) → create → workspace-scoped SSE
 * broadcast. It never throws into the caller — a failed bell must not fail
 * a booking, a webhook, or an automation run.
 *
 * Producers and deep links:
 *   new lead/capture   capture.service + ads-lead.service (existing,
 *                      rerouted) → /crm/contacts/:id, /ads/campaigns/:id
 *   inbox reply        Gmail poller + Outlook webhook → /conversations/:id
 *   task due/overdue   sweepTaskDueNotifications (hourly cron) → /crm/tasks
 *   appointment        createAppointment / public booking / cancel
 *                      → /business/calendar
 *   automation failed  automation runner failure path
 *                      → /email-marketing/automations
 *   beta expiry        sweepBetaExpiryNotifications (hourly cron)
 *                      → /settings?tab=billing
 *   billing problem    Stripe webhook payment_failed / subscription
 *                      past_due|unpaid|canceled → /settings?tab=billing
 *   feedback received  POST /api/feedback → /settings?tab=feedback
 * System/user-configured creates (automation INTERNAL_NOTIFICATION step,
 * workflow node, A/B test, reaction engine) also route through notify()
 * with no preference key, so they broadcast live like everything else.
 */
import { db } from '../../../infrastructure/database/client.js';
import { broadcastSSE } from '../../routes/notifications.routes.js';
import {
  isNotificationEnabled,
  type NotificationKey,
} from './preferences.service.js';
import { getWorkspaceConfig } from '../workspace-config.service.js';

export interface NotifyInput {
  /** Preference toggle gating this producer; omit for system/configured. */
  key?: NotificationKey;
  type: string;
  title: string;
  body?: string | null;
  /** In-app deep link the panel navigates to. */
  link?: string | null;
  /** Repeat suppression identity, e.g. `task_due:<taskId>`. */
  dedupeKey?: string;
  /** How long a same-dedupeKey notification suppresses repeats. */
  dedupeWindowMs?: number;
}

const DEFAULT_DEDUPE_WINDOW_MS = 15 * 60_000;

export async function notify(
  workspaceId: string,
  input: NotifyInput,
): Promise<{ id: string } | null> {
  try {
    if (!workspaceId || !input.title?.trim()) return null;
    if (input.key && !(await isNotificationEnabled(workspaceId, input.key))) {
      return null;
    }
    if (input.dedupeKey) {
      const since = new Date(
        Date.now() - (input.dedupeWindowMs ?? DEFAULT_DEDUPE_WINDOW_MS),
      );
      const existing = await db.notification.findFirst?.({
        where: {
          workspaceId,
          dedupeKey: input.dedupeKey,
          createdAt: { gte: since },
        },
        select: { id: true },
      });
      if (existing) return null;
    }
    const row = await db.notification.create({
      data: {
        workspaceId,
        title: input.title.slice(0, 300),
        body: input.body ? input.body.slice(0, 1000) : null,
        type: input.type,
        link: input.link ?? null,
        dedupeKey: input.dedupeKey ?? null,
        read: false,
      },
    });
    // Workspace-scoped: broadcastSSE drops payloads for other workspaces.
    broadcastSSE('notification', {
      workspaceId,
      notificationId: row.id,
      type: row.type,
      title: row.title,
    });
    return { id: row.id };
  } catch (err) {
    console.error('[Notifications] producer failed (non-fatal):', err);
    return null;
  }
}

// ── Inbox reply ──────────────────────────────────────────────────────────────

export async function notifyInboxReply(
  workspaceId: string,
  conversationId: string,
  fromLabel: string,
  subject?: string | null,
): Promise<void> {
  await notify(workspaceId, {
    key: 'inbox_reply',
    type: 'inbox_reply',
    title: `New reply from ${fromLabel}`,
    body: subject ? `Re: ${subject}` : 'Open the conversation to reply.',
    link: `/conversations/${conversationId}`,
    // A burst of replies in one thread is one bell, not ten.
    dedupeKey: `inbox_reply:${conversationId}`,
    dedupeWindowMs: 15 * 60_000,
  });
}

// ── Appointment booked / cancelled ───────────────────────────────────────────

export async function notifyAppointment(
  workspaceId: string,
  kind: 'booked' | 'cancelled',
  appointment: { id: string; title: string; startTime: Date },
  contactName?: string | null,
): Promise<void> {
  const when = appointment.startTime.toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  await notify(workspaceId, {
    key: 'appointment',
    type: kind === 'booked' ? 'appointment_booked' : 'appointment_cancelled',
    title:
      kind === 'booked'
        ? `Appointment booked${contactName ? ` with ${contactName}` : ''}`
        : `Appointment cancelled${contactName ? ` with ${contactName}` : ''}`,
    body: `${appointment.title} — ${when}`,
    link: '/business/calendar',
    dedupeKey: `appointment_${kind}:${appointment.id}`,
    dedupeWindowMs: 24 * 60 * 60_000,
  });
}

// ── Automation failed ────────────────────────────────────────────────────────

export async function notifyAutomationFailed(
  workspaceId: string,
  enrollmentId: string,
  automationName: string | null,
  error: string,
): Promise<void> {
  await notify(workspaceId, {
    key: 'automation_failed',
    type: 'automation_failed',
    title: `Automation stopped${automationName ? `: ${automationName}` : ''}`,
    body: error.slice(0, 300),
    link: '/email-marketing/automations',
    dedupeKey: `automation_failed:${enrollmentId}:${error.slice(0, 80)}`,
    dedupeWindowMs: 6 * 60 * 60_000,
  });
}

// ── Billing problem ──────────────────────────────────────────────────────────

export async function notifyBillingProblem(
  workspaceId: string,
  title: string,
  body: string,
  dedupeKey: string,
): Promise<void> {
  await notify(workspaceId, {
    key: 'billing',
    type: 'billing_problem',
    title,
    body,
    link: '/settings?tab=billing',
    dedupeKey,
    dedupeWindowMs: 24 * 60 * 60_000,
  });
}

// ── Feedback received ────────────────────────────────────────────────────────

export async function notifyFeedbackReceived(
  workspaceId: string,
  feedbackId: string,
  kind: string,
  body: string,
): Promise<void> {
  await notify(workspaceId, {
    key: 'feedback',
    type: 'feedback_received',
    title: kind === 'bug' ? 'New bug report' : kind === 'support' ? 'New support note' : 'New feedback',
    body: body.slice(0, 300),
    link: '/settings?tab=feedback',
    dedupeKey: `feedback:${feedbackId}`,
  });
}

// ── Task due / overdue sweep ─────────────────────────────────────────────────

/** End of today in `tz` (UTC instant), or server-local when tz is null. */
function endOfToday(tz: string | null, now: Date): Date {
  if (!tz) {
    const d = new Date(now);
    d.setHours(23, 59, 59, 999);
    return d;
  }
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  // Tomorrow's local midnight as UTC, resolved with one offset re-check.
  const guess = Date.UTC(get('year'), get('month') - 1, get('day') + 1, 0, 0, 0, 0);
  const offsetAt = (date: Date) => {
    const p = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(date);
    const g = (t: string) => Number(p.find((x) => x.type === t)?.value ?? 0);
    return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'), g('second')) - date.getTime();
  };
  let start = new Date(guess - offsetAt(new Date(guess)));
  const offset2 = offsetAt(start);
  if (offset2 !== offsetAt(new Date(guess))) start = new Date(guess - offset2);
  return new Date(start.getTime() - 1);
}

/**
 * Open tasks due today or overdue, one notification per task per ~day.
 * Runs hourly from server.ts; dedupe makes the cadence safe. "Today" is
 * the workspace's configured timezone (Slice F config), not the server's.
 */
export async function sweepTaskDueNotifications(
  now: Date = new Date(),
): Promise<number> {
  const horizon = new Date(now.getTime() + 36 * 60 * 60_000);
  const tasks = await db.task.findMany({
    where: {
      status: { notIn: ['completed', 'done', 'cancelled'] },
      dueDate: { not: null, lte: horizon },
    },
    orderBy: { dueDate: 'asc' },
    take: 500,
    select: { id: true, workspaceId: true, title: true, dueDate: true },
  });
  const tzByWorkspace = new Map<string, string | null>();
  let sent = 0;
  for (const task of tasks) {
    if (!task.dueDate) continue;
    if (!tzByWorkspace.has(task.workspaceId)) {
      const config = await getWorkspaceConfig(task.workspaceId).catch(() => null);
      tzByWorkspace.set(task.workspaceId, config?.timezone ?? null);
    }
    const tz = tzByWorkspace.get(task.workspaceId) ?? null;
    if (task.dueDate > endOfToday(tz, now)) continue; // due tomorrow there
    const overdue = task.dueDate < now;
    const row = await notify(task.workspaceId, {
      key: 'task_due',
      type: overdue ? 'task_overdue' : 'task_due',
      title: overdue ? `Task overdue: ${task.title}` : `Task due today: ${task.title}`,
      body: `Due ${task.dueDate.toLocaleString('en-US', tz ? { timeZone: tz } : undefined)}`,
      link: '/crm/tasks',
      dedupeKey: `task_due:${task.id}`,
      dedupeWindowMs: 20 * 60 * 60_000,
    });
    if (row) sent += 1;
  }
  return sent;
}

// ── Beta expiry sweep ────────────────────────────────────────────────────────

/**
 * Beta access ending soon (≤9 days, matching the day-21 reminder milestone)
 * or just ended. Runs hourly beside the grant expiry sweep; 20h dedupe
 * keeps it to roughly one bell a day. Link goes to billing, where the
 * conversion offer lives.
 */
export async function sweepBetaExpiryNotifications(
  now: Date = new Date(),
): Promise<number> {
  const soon = new Date(now.getTime() + 9 * 24 * 60 * 60_000);
  const recent = new Date(now.getTime() - 2 * 24 * 60 * 60_000);
  const grants = await db.workspaceAccessGrant.findMany({
    where: {
      OR: [
        { status: 'active', endsAt: { gt: now, lte: soon } },
        { status: 'expired', endsAt: { gte: recent, lte: now } },
        { status: 'active', endsAt: { gte: recent, lte: now } },
      ],
    },
    take: 500,
    select: { id: true, workspaceId: true, endsAt: true, status: true },
  });
  let sent = 0;
  for (const grant of grants) {
    const ended = grant.endsAt <= now;
    const days = Math.max(0, Math.ceil((grant.endsAt.getTime() - now.getTime()) / 86_400_000));
    const row = await notify(grant.workspaceId, {
      key: 'beta_expiry',
      type: 'beta_expiry',
      title: ended
        ? 'Your beta access has ended'
        : `Beta access ends in ${days} day${days === 1 ? '' : 's'}`,
      body: ended
        ? 'This workspace is on the Free plan. Your data is intact — upgrade any time to restore full access.'
        : 'Pick a plan to keep everything running — your data stays either way.',
      link: '/settings?tab=billing',
      dedupeKey: `beta_expiry:${grant.id}:${ended ? 'ended' : days}`,
      dedupeWindowMs: 20 * 60 * 60_000,
    });
    if (row) sent += 1;
  }
  return sent;
}
