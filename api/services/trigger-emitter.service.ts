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
  | 'task.completed'
  // Unified Phase 5 customer workflows — emit sites in
  // customer-workflows.service.ts / billing webhook.
  | 'estimate.sent'
  | 'estimate.approved'
  | 'estimate.declined'
  | 'invoice.sent'
  | 'job.created'
  | 'job.completed';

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
  'estimate.sent', 'estimate.approved', 'estimate.declined',
  'invoice.sent', 'job.created', 'job.completed',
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
    (typeof p.estimateId === 'string' && p.estimateId) ||
    (typeof p.customerInvoiceId === 'string' && p.customerInvoiceId) ||
    (typeof p.jobId === 'string' && p.jobId) ||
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
 * emitTrigger — internal event publisher (Unified Slice E: event outbox).
 *
 * The event is written to the OutboxEvent table FIRST, then delivered to
 * BOTH consumers — the native workflow engine (CrmTriggerSubscription →
 * queueService) and the email Automation runner (evaluateAutomationTrigger)
 * — by an immediate drain kick, with a 1-minute cron drainer as the retry /
 * crash-recovery path. Delivery failure retries with backoff and lands in
 * a visible `failed` state instead of vanishing into a console.error.
 *
 * Honest limits: callers emit after their own write commits, so the outbox
 * row is not in the same DB transaction as the entity change — a crash
 * between the entity commit and this insert still loses the event. What
 * the outbox guarantees is: once emitTrigger's insert lands, delivery is
 * at-least-once with idempotent consumers (deterministic native jobId,
 * automation enrollment dedupeKey), and duplicates of the same logical
 * occurrence deliver once (unique dedupeKey).
 *
 * Fallback: if the outbox write itself fails (DB down, table not migrated
 * yet, unserializable payload), we log loudly and attempt the old direct
 * dispatch once — same at-most-once semantics as before Slice E, never
 * worse. A unique-dedupeKey conflict is NOT a fallback case: that emit is
 * a duplicate of an already-recorded occurrence and is dropped.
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

  const outbox = (db as any).outboxEvent;
  if (outbox?.create) {
    try {
      const row = await outbox.create({
        data: {
          workspaceId,
          eventType: event,
          entityType: event.split('.')[0] ?? null,
          entityId: outboxEntityId(payload),
          payloadJson: JSON.stringify(payload),
          dedupeKey: outboxDedupeKey(workspaceId, event, payload),
          status: 'pending',
        },
      });
      // Low-latency kick; the cron drainer covers retries and any kick
      // lost to a crash. Claim semantics make double-delivery impossible.
      deliverOutboxEvent(row.id).catch((err: unknown) => {
        console.error(`[OUTBOX] kick failed for ${row.id}:`, err);
      });
      return;
    } catch (err: any) {
      if (err?.code === 'P2002') {
        // Unique dedupeKey: this logical occurrence is already recorded
        // (pending, done, or failed-visible). Delivering again would
        // double-enroll / double-run, so drop the duplicate emit.
        if (process.env.NODE_ENV !== 'production') {
          console.log(`[OUTBOX DEDUPE] suppressed duplicate ${event} in ${workspaceId}`);
        }
        return;
      }
      console.error(
        `[OUTBOX] write failed for ${event} in ${workspaceId} — falling back to direct dispatch:`,
        err,
      );
    }
  } else {
    console.error(`[OUTBOX] outboxEvent delegate unavailable — direct dispatch for ${event} in ${workspaceId}`);
  }

  // Direct-dispatch fallback (see header): one attempt, errors logged.
  const eventId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  dispatchToNativeEngine(workspaceId, event, payload, eventId).catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[TRIGGER ERROR NATIVE] ${event} ${workspaceId} — ${message}`);
  });
  dispatchToAutomations(workspaceId, event, payload).catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[TRIGGER ERROR AUTOMATIONS] ${event} ${workspaceId} — ${message}`);
  });
}

// ── Outbox dedupe / entity derivation ─────────────────────────────────────────
// Deterministic dedupeKey only where the occurrence is identifiable and
// cannot legitimately repeat for the same entity: an explicit caller
// occurrenceId/idempotencyKey, a messageId, once-per-entity lifecycle
// events (*.created, contact.deleted), and Stripe ids that fire once per
// subscription/invoice (this also collapses the verify-session + webhook
// double emit of subscription.activated). Everything else (tag_added,
// stage_changed, campaign.opened, form.submitted, payment.failed, …) can
// legitimately repeat, so it gets a unique key and relies on the 500ms
// guard above for duplicate-emit suppression, exactly as before Slice E.
const ONCE_PER_ENTITY_EVENTS = new Set<string>([
  'contact.created', 'contact.deleted', 'deal.created', 'task.created',
]);

export function outboxEntityId(payload: Record<string, unknown>): string | null {
  const p = payload as Record<string, any>;
  const candidate =
    p.estimateId ?? p.customerInvoiceId ?? p.jobId ?? p.appointmentId ??
    p.dealId ?? p.taskId ?? p.contactId ?? p.entityId ??
    p.id ?? p.deal?.id ?? p.contact?.id ?? null;
  return typeof candidate === 'string' && candidate ? candidate : null;
}

export function outboxDedupeKey(
  workspaceId: string,
  event: StoneAIOEvent,
  payload: Record<string, unknown>,
): string {
  const p = payload as Record<string, any>;
  const explicit =
    (typeof p.occurrenceId === 'string' && p.occurrenceId) ||
    (typeof p.idempotencyKey === 'string' && p.idempotencyKey) ||
    null;
  const entityId = outboxEntityId(payload);
  let occurrence: string | null = explicit;
  if (!occurrence && typeof p.messageId === 'string' && p.messageId) {
    occurrence = `msg:${p.messageId}`;
  }
  if (!occurrence && ONCE_PER_ENTITY_EVENTS.has(event) && entityId) {
    occurrence = 'once';
  }
  if (!occurrence && (event === 'subscription.activated' || event === 'subscription.canceled' || event === 'trial.ending')
      && typeof p.subscriptionId === 'string' && p.subscriptionId) {
    occurrence = `sub:${p.subscriptionId}`;
  }
  if (!occurrence && event === 'payment.received' && typeof p.invoiceId === 'string' && p.invoiceId) {
    occurrence = `inv:${p.invoiceId}`;
  }
  if (!occurrence) {
    occurrence = `u:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  }
  return `${workspaceId}:${event}:${entityId ?? '-'}:${occurrence}`;
}

// ── Outbox delivery ───────────────────────────────────────────────────────────
export const OUTBOX_MAX_ATTEMPTS = 5;
// Delay before retry N (after attempt N fails): 30s, 2m, 10m, 30m.
const OUTBOX_BACKOFF_MS = [30_000, 120_000, 600_000, 1_800_000];
// A row stuck in `processing` longer than this is assumed crashed mid-
// delivery and returned to pending by the drainer.
const OUTBOX_STALE_PROCESSING_MS = 5 * 60_000;

export type OutboxDeliveryResult = 'done' | 'retry' | 'failed' | 'skipped';

/**
 * Deliver one outbox row to both consumers. Idempotent: the pending →
 * processing claim is atomic (only one drainer wins), the native queue
 * jobId derives from the row id, and the automation runner dedupes
 * enrollment on the row id / entity occurrence — so a retry after a
 * partial success cannot double-run or double-enroll.
 */
export async function deliverOutboxEvent(id: string): Promise<OutboxDeliveryResult> {
  const outbox = (db as any).outboxEvent;
  if (!outbox) return 'skipped';
  const claimed = await outbox.updateMany({
    where: { id, status: 'pending' },
    data: { status: 'processing', attempts: { increment: 1 } },
  });
  if (!claimed?.count) return 'skipped';
  const row = await outbox.findUnique({ where: { id } });
  if (!row) return 'skipped';

  const fail = async (message: string, poison = false): Promise<OutboxDeliveryResult> => {
    const exhausted = poison || row.attempts >= OUTBOX_MAX_ATTEMPTS;
    await outbox.update({
      where: { id },
      data: exhausted
        ? { status: 'failed', lastError: message, nextAttemptAt: null }
        : {
            status: 'pending',
            lastError: message,
            nextAttemptAt: new Date(
              Date.now() + OUTBOX_BACKOFF_MS[Math.min(row.attempts - 1, OUTBOX_BACKOFF_MS.length - 1)],
            ),
          },
    });
    console.error(
      `[OUTBOX] ${exhausted ? 'FAILED' : 'retry scheduled'} ${row.eventType} ${id} ` +
      `(attempt ${row.attempts}/${OUTBOX_MAX_ATTEMPTS}): ${message}`,
    );
    return exhausted ? 'failed' : 'retry';
  };

  if (!STONE_AIO_EVENTS.includes(row.eventType)) {
    return fail(`Unknown event type "${row.eventType}" — poison event, not retrying.`, true);
  }
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(row.payloadJson);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('payload is not an object');
  } catch (err: any) {
    return fail(`Unparseable payloadJson: ${err?.message ?? err}`, true);
  }
  // The runner keys enrollment dedupe on this when the event has no
  // entity occurrence id of its own (contact.created, tag, form, campaign).
  payload = { ...payload, outboxEventId: row.id };

  // Attempt BOTH consumers even if the first fails; idempotency above
  // makes the whole-row retry safe.
  const errors: string[] = [];
  try {
    await dispatchToNativeEngine(row.workspaceId, row.eventType, payload, `outbox:${row.id}`);
  } catch (err: any) {
    errors.push(`native: ${err?.message ?? err}`);
  }
  try {
    await dispatchToAutomations(row.workspaceId, row.eventType, payload, { throwOnEnrollError: true });
  } catch (err: any) {
    errors.push(`automations: ${err?.message ?? err}`);
  }
  if (errors.length) return fail(errors.join('; '));

  await outbox.update({
    where: { id },
    data: { status: 'done', processedAt: new Date(), lastError: null, nextAttemptAt: null },
  });
  return 'done';
}

/**
 * Cron drainer: recover stale `processing` rows, then deliver due
 * `pending` rows oldest-first. Returns counts for logging/visibility.
 */
export async function drainOutbox(limit = 50): Promise<{ done: number; retry: number; failed: number; recovered: number }> {
  const outbox = (db as any).outboxEvent;
  const counts = { done: 0, retry: 0, failed: 0, recovered: 0 };
  if (!outbox) return counts;
  const now = new Date();
  const recovered = await outbox.updateMany({
    where: { status: 'processing', updatedAt: { lt: new Date(now.getTime() - OUTBOX_STALE_PROCESSING_MS) } },
    data: { status: 'pending', nextAttemptAt: null },
  });
  counts.recovered = recovered?.count ?? 0;
  const due = await outbox.findMany({
    where: {
      status: 'pending',
      OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
    },
    orderBy: { createdAt: 'asc' },
    take: Math.max(1, Math.min(limit, 200)),
    select: { id: true },
  });
  for (const { id } of due) {
    const result = await deliverOutboxEvent(id).catch((err: unknown) => {
      console.error(`[OUTBOX] drain delivery threw for ${id}:`, err);
      return 'skipped' as OutboxDeliveryResult;
    });
    if (result === 'done') counts.done++;
    else if (result === 'retry') counts.retry++;
    else if (result === 'failed') counts.failed++;
  }
  return counts;
}

/** Workspace-scoped outbox visibility (failure surface for the API). */
export async function listOutboxEvents(
  workspaceId: string,
  opts: { status?: string; limit?: number } = {},
): Promise<any[]> {
  const outbox = (db as any).outboxEvent;
  if (!outbox) return [];
  const status = ['pending', 'processing', 'done', 'failed'].includes(opts.status ?? '')
    ? opts.status
    : undefined;
  return outbox.findMany({
    where: { workspaceId, ...(status ? { status } : {}) },
    orderBy: { createdAt: 'desc' },
    take: Math.max(1, Math.min(opts.limit ?? 50, 200)),
  });
}

/**
 * Manually requeue a failed event (workspace-scoped). Returns false when
 * no failed row with that id exists in the workspace — a foreign id is
 * indistinguishable from a missing one.
 */
export async function retryOutboxEvent(workspaceId: string, id: string): Promise<boolean> {
  const outbox = (db as any).outboxEvent;
  if (!outbox) return false;
  const updated = await outbox.updateMany({
    where: { id, workspaceId, status: 'failed' },
    data: { status: 'pending', attempts: 0, nextAttemptAt: null },
  });
  if (!updated?.count) return false;
  deliverOutboxEvent(id).catch((err: unknown) => {
    console.error(`[OUTBOX] manual retry kick failed for ${id}:`, err);
  });
  return true;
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

  // Errors propagate (Slice E): the outbox drainer must see delivery
  // failure to retry / mark failed. The direct-dispatch fallback in
  // emitTrigger catches and logs, preserving the old never-throw contract.
  const subscriptions: any[] = await (db as any).crmTriggerSubscription.findMany({
    where: {
      workspaceId,
      entityType,
      eventType,
      active: true
    },
    include: { workflow: { select: { id: true, status: true, engineType: true } } }
  }) ?? [];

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
  payload: Record<string, unknown>,
  opts: { throwOnEnrollError?: boolean } = {},
): Promise<void> {
  const p = payload as Record<string, unknown>;
  const contactId =
    typeof p.contactId === 'string' ? (p.contactId as string) : undefined;
  const base = { payload: p };

  switch (event) {
    case 'contact.created':
      return evaluateAutomationTrigger(workspaceId, { type: event, contactId, ...base }, opts);
    case 'contact.tag_added':
    case 'contact.tag_removed':
      return evaluateAutomationTrigger(workspaceId, {
        type: event,
        contactId,
        tag: typeof p.tag === 'string' ? (p.tag as string) : undefined,
        ...base,
      }, opts);
    case 'form.submitted':
      return evaluateAutomationTrigger(workspaceId, {
        type: event,
        contactId,
        pageId: typeof p.pageId === 'string' ? (p.pageId as string) : undefined,
        ...base,
      }, opts);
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
      }, opts);
    case 'contact.updated':
      return evaluateAutomationTrigger(workspaceId, {
        type: event,
        contactId,
        changedFields: Array.isArray(p.changedCustomFields)
          ? (p.changedCustomFields as string[])
          : [],
        ...base,
      }, opts);
    case 'appointment.no_show':
    case 'appointment.booked':
    case 'appointment.cancelled':
    case 'conversation.message_received':
      // Payloads already carry contactId + appointmentId/conversationId/
      // messageId; the runner derives context + dedupeKey from them.
      return evaluateAutomationTrigger(workspaceId, { type: event, contactId, ...base }, opts);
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
      }, opts);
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
      }, opts);
    }
    case 'campaign.opened':
    case 'campaign.clicked':
      return evaluateAutomationTrigger(workspaceId, {
        type: event,
        contactId,
        campaignId: typeof p.campaignId === 'string' ? (p.campaignId as string) : undefined,
        ...base,
      }, opts);
    default:
      return;
  }
}
