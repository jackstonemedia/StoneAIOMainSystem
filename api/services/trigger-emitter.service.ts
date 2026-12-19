import { db } from '../../infrastructure/database/client.js';
// Static (not lazy) import: the runner only statically imports db +
// plan-guard, neither of which imports this module, so there is no cycle —
// and a static import makes concurrent dispatches share one module
// instance. (A per-call dynamic import stalled the SECOND concurrent
// dispatch in the test runner: vite-node never settled the duplicate
// import. Real Node shares the load, but the static form is also faster.)
import { evaluateAutomationTrigger } from './email-marketing/automation-runner.service.js';

// ── All internal Stone AIO event types ────────────────────────────────────────
// Unified Slice B (trigger honesty): every member of this union has at
// least one real emit site — a test (api/__tests__/unified-slice-b.test.ts)
// greps the codebase and fails if a declared event is never emitted.
// Deleted as never-emitted declarations: contact.health_score_changed,
// review.received (no review source), campaign.sent, agent.call_started /
// agent.call_ended (voice era, removed), sequence.enrolled /
// sequence.completed. Re-adding one means adding its emit site in the
// same change.
export type StoneAIOEvent =
  | 'contact.created'
  | 'contact.updated'
  | 'contact.deleted'
  | 'contact.tag_added'
  | 'contact.tag_removed'
  | 'deal.created'
  | 'deal.updated'
  | 'deal.stage_changed'
  | 'deal.won'
  | 'deal.lost'
  | 'form.submitted'
  | 'conversation.message_received'
  | 'conversation.message_sent'
  | 'appointment.booked'
  | 'appointment.cancelled'
  | 'appointment.completed'
  | 'appointment.no_show'
  | 'campaign.opened'
  | 'campaign.clicked'
  | 'payment.received'
  | 'payment.failed'
  | 'subscription.activated'
  | 'subscription.canceled'
  | 'trial.ending'
  | 'task.created'
  | 'task.completed';

/** Runtime list of the union above, for honesty tests / pickers. */
export const STONE_AIO_EVENTS: StoneAIOEvent[] = [
  'contact.created', 'contact.updated', 'contact.deleted',
  'contact.tag_added', 'contact.tag_removed',
  'deal.created', 'deal.updated', 'deal.stage_changed', 'deal.won', 'deal.lost',
  'form.submitted',
  'conversation.message_received', 'conversation.message_sent',
  'appointment.booked', 'appointment.cancelled', 'appointment.completed', 'appointment.no_show',
  'campaign.opened', 'campaign.clicked',
  'payment.received', 'payment.failed',
  'subscription.activated', 'subscription.canceled', 'trial.ending',
  'task.created', 'task.completed',
];

// ── Duplicate-emit guard ──────────────────────────────────────────────────────
// Some logical events historically had two emit sites (route + service),
// firing every workflow/automation twice. The known duplicates are removed
// at the source; this guard is the belt to that suspenders: an identical
// event for the same entity + discriminator inside a short window is one
// logical occurrence, dispatched once. Legitimate repeats carry a
// different discriminator (messageId, tag, stage) or happen later.
const DEDUPE_WINDOW_MS = 500;
const recentEmits = new Map<string, number>();

export function triggerDedupeKey(
  workspaceId: string,
  event: StoneAIOEvent,
  payload: Record<string, unknown>,
): string | null {
  const p = payload as Record<string, unknown>;
  const entity =
    (typeof p.appointmentId === 'string' && p.appointmentId) ||
    (typeof p.dealId === 'string' && p.dealId) ||
    (typeof p.taskId === 'string' && p.taskId) ||
    (typeof p.contactId === 'string' && p.contactId) ||
    (typeof p.id === 'string' && p.id) ||
    null;
  if (!entity) return null;
  const discriminator =
    (typeof p.messageId === 'string' && p.messageId) ||
    (typeof p.tag === 'string' && p.tag) ||
    (typeof p.newStageId === 'string' && p.newStageId) ||
    (typeof p.campaignId === 'string' && p.campaignId) ||
    '';
  return `${workspaceId}:${event}:${entity}:${discriminator}`;
}

function isDuplicateEmit(key: string | null): boolean {
  if (!key) return false;
  const now = Date.now();
  // Opportunistic prune so the map cannot grow unbounded.
  if (recentEmits.size > 5000) {
    for (const [k, t] of recentEmits) {
      if (now - t > DEDUPE_WINDOW_MS) recentEmits.delete(k);
    }
  }
  const last = recentEmits.get(key);
  recentEmits.set(key, now);
  return last !== undefined && now - last <= DEDUPE_WINDOW_MS;
}

/**
 * emitTrigger — fire-and-forget internal event publisher.
 *
 * Fires events to BOTH consumers:
 *  - the native workflow engine (CrmTriggerSubscription → queueService)
 *  - the email Automation runner (evaluateAutomationTrigger — Slice 1c)
 *
 * This function NEVER throws — a trigger failure must never
 * block or fail the originating request.
 */
export async function emitTrigger(
  workspaceId: string,
  event: StoneAIOEvent,
  payload: Record<string, unknown>
): Promise<void> {
  // Duplicate-emit guard (see above): same logical occurrence dispatched once.
  if (isDuplicateEmit(triggerDedupeKey(workspaceId, event, payload))) {
    if (process.env.NODE_ENV !== 'production') {
      console.log(`[TRIGGER DEDUPE] suppressed duplicate ${event} in ${workspaceId}`);
    }
    return;
  }
  // One occurrence id per dispatch: the native queue jobId derives from it,
  // so a retried enqueue of THIS dispatch cannot create a second run,
  // while a later legitimate repeat of the event still runs.
  const eventId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  // ── Dispatch to Native Workflow Engine ──────────────────────────────────────
  dispatchToNativeEngine(workspaceId, event, payload, eventId).catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[TRIGGER ERROR NATIVE] ${event} ${workspaceId} — ${message}`);
  });

  // ── Dispatch to Email Automations (Slice 1c) ───────────────────────────────
  dispatchToAutomations(workspaceId, event, payload).catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[TRIGGER ERROR AUTOMATIONS] ${event} ${workspaceId} — ${message}`);
  });
}

/**
 * Looks up CrmTriggerSubscription records for this workspace + event,
 * and enqueues a native workflow run for each active subscription.
 */
async function dispatchToNativeEngine(
  workspaceId: string,
  event: StoneAIOEvent,
  payload: Record<string, unknown>,
  eventId: string
): Promise<void> {
  // Derive entityType and eventType from the event string
  // e.g. 'contact.created' → entityType='contact', eventType='created'
  const [entityType, eventType] = event.split('.');
  if (!entityType || !eventType) return;

  let subscriptions: any[] = [];
  try {
    subscriptions = await (db as any).crmTriggerSubscription?.findMany({
      where: {
        workspaceId,
        entityType,
        eventType,
        active: true
      },
      include: { workflow: { select: { id: true, status: true, engineType: true } } }
    }) ?? [];
  } catch {
    // Model may not exist yet in an early migration — skip silently
    return;
  }

  if (!subscriptions.length) return;

  // Lazy-import queue service to avoid circular dependency at module load time
  const { queueService } = await import('./workflow-engine/queue.service.js');

  const eligible = subscriptions.filter(sub => {
    if (sub.workflow?.status !== 'published') return false;
    if (sub.workflow?.engineType !== 'native') return false;

    let filtersJson: Record<string, unknown> = {};
    try { filtersJson = sub.filtersJson ? JSON.parse(sub.filtersJson) : {}; } catch { /* ignore */ }

    if (filtersJson.pipelineId && payload.pipelineId !== filtersJson.pipelineId) return false;
    if (filtersJson.stageId && payload.stageId !== filtersJson.stageId) return false;
    if (filtersJson.tagName && !String(payload.tags || '').includes(String(filtersJson.tagName))) return false;

    return true;
  });

  if (process.env.NODE_ENV !== 'production' && eligible.length) {
    console.log(`[NATIVE TRIGGER] ${event} → ${eligible.length} workflow(s)`);
  }

  await Promise.all(
    eligible.map(sub =>
      queueService.enqueue({
        workspaceId,
        workflowId: sub.workflowId,
        triggerData: { event, entityType, eventType, data: payload },
        mode: 'production',
        // Deterministic per dispatch+workflow: Bull dedupes a retried
        // enqueue of the same dispatch instead of running it twice.
        jobId: `trigger:${eventId}:${sub.workflowId}`,
      })
    )
  );
}

/**
 * Normalize a StoneAIOEvent into an AutomationTriggerEvent and hand it to
 * the email Automation runner (Slice 1c). Unmapped events are ignored —
 * the runner only cares about the event→trigger mappings in
 * EVENT_TO_TRIGGER (16 since Unified Slice B).
 *
 * Normalization notes (the emit sites do NOT all share one payload shape):
 *  - contact.created / contact.updated carry `contactId` directly (service
 *    emits); the runner also resolves contactId from payload.contact.id /
 *    payload.deal.contactId as a fallback.
 *  - deal.stage_changed (service emit) carries `newStageId` + `contactId`;
 *    the route's old `{ deal, newStage }` shape was a second, duplicate
 *    emit and was removed in Slice 1c — only the service shape is mapped.
 *  - contact.updated carries `changedCustomFields` (custom field NAMES that
 *    changed — computed by updateContact from a before/after diff); the
 *    runner matches CUSTOM_FIELD_CHANGED against that list.
 *  - form.submitted carries `contactId` + `pageId` (landing page id; the
 *    raw capture webhook has no page, so pageId is absent and matches
 *    "any page" configs).
 */
async function dispatchToAutomations(
  workspaceId: string,
  event: StoneAIOEvent,
  payload: Record<string, unknown>
): Promise<void> {
  const p = payload as Record<string, unknown>;
  const contactId =
    typeof p.contactId === 'string' ? (p.contactId as string) : undefined;
  const base = { payload: p };

  switch (event) {
    case 'contact.created':
      return evaluateAutomationTrigger(workspaceId, { type: event, contactId, ...base });
    case 'contact.tag_added':
    case 'contact.tag_removed':
      return evaluateAutomationTrigger(workspaceId, {
        type: event,
        contactId,
        tag: typeof p.tag === 'string' ? (p.tag as string) : undefined,
        ...base,
      });
    case 'form.submitted':
      return evaluateAutomationTrigger(workspaceId, {
        type: event,
        contactId,
        pageId: typeof p.pageId === 'string' ? (p.pageId as string) : undefined,
        ...base,
      });
    case 'deal.stage_changed':
      return evaluateAutomationTrigger(workspaceId, {
        type: event,
        contactId,
        stageId:
          typeof p.newStageId === 'string'
            ? (p.newStageId as string)
            : typeof p.newStage === 'string'
              ? (p.newStage as string)
              : undefined,
        ...base,
      });
    case 'contact.updated':
      return evaluateAutomationTrigger(workspaceId, {
        type: event,
        contactId,
        changedFields: Array.isArray(p.changedCustomFields)
          ? (p.changedCustomFields as string[])
          : [],
        ...base,
      });
    case 'appointment.no_show':
    case 'appointment.booked':
    case 'appointment.cancelled':
    case 'conversation.message_received':
      // Payloads already carry contactId + appointmentId/conversationId/
      // messageId; the runner derives context + dedupeKey from them.
      return evaluateAutomationTrigger(workspaceId, { type: event, contactId, ...base });
    case 'deal.won':
    case 'deal.lost': {
      // Service emits carry dealId + contactId; the workflow update-deal
      // node emits the raw deal row (id + contactId). Normalize both.
      const dealId =
        typeof p.dealId === 'string' ? p.dealId : typeof p.id === 'string' ? p.id : undefined;
      return evaluateAutomationTrigger(workspaceId, {
        type: event,
        contactId,
        payload: { ...p, ...(dealId ? { dealId } : {}) },
      });
    }
    case 'task.created':
    case 'task.completed': {
      // Route emits the raw task row (id + contactId, possibly null).
      // A task with no contact cannot enroll anyone — the runner drops it.
      const taskId =
        typeof p.taskId === 'string' ? p.taskId : typeof p.id === 'string' ? p.id : undefined;
      return evaluateAutomationTrigger(workspaceId, {
        type: event,
        contactId,
        payload: { ...p, ...(taskId ? { taskId } : {}) },
      });
    }
    case 'campaign.opened':
    case 'campaign.clicked':
      return evaluateAutomationTrigger(workspaceId, {
        type: event,
        contactId,
        campaignId: typeof p.campaignId === 'string' ? (p.campaignId as string) : undefined,
        ...base,
      });
    default:
      return;
  }
}
