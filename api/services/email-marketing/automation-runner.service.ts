/**
 * Automation runner — Email Marketing `Automation` model (complete-platform item 1).
 *
 * Before this file, `Automation` rows were CRUD-only: a business could build
 * a canvas and set it ACTIVE, and nothing ever ran. This runner makes them run:
 *
 * - `evaluateAutomationTrigger` — called from `emitTrigger` (and direct calls)
 *   for every internal event; ACTIVE automations whose trigger matches get an
 *   enrollment for the contact (reentry rules honored).
 * - `advanceEnrollment` — walks the canvas from the entry node, executing
 *   steps in order (SEND_EMAIL, WAIT, CONDITION_BRANCH, ADD_TAG, REMOVE_TAG,
 *   UPDATE_FIELD, ADD_TO_LIST, REMOVE_FROM_LIST, CREATE_TASK, ASSIGN_OWNER,
 *   INTERNAL_NOTIFICATION, WEBHOOK_CALL, GOAL_CHECK, EXIT_AUTOMATION).
 *   A WAIT parks the enrollment with `resumeAt`; the 1-min cron resumes it.
 * - `retryEnrollment` — owner-triggered resume of an enrollment parked on a
 *   step error (`lastError` set). Re-runs the failing step, never a step
 *   that already succeeded (the failure path records the failing node as
 *   `currentStepId`).
 * - `resumeDueEnrollments` — the 1-min cron entry point (WAIT resumption).
 * - `evaluateDateBasedAutomations` — the daily cron entry point (DATE_BASED
 *   triggers: birthday / contact-created anniversary, month+day match).
 *
 * Honest limits, recorded here so they are not mistaken for bugs:
 * - Tags applied BY an automation do not re-emit tag events (no cascade —
 *   chained automations could loop forever with no cycle guard).
 * - A step that fails (no mailbox, webhook down, unconfigured step) stops
 *   the enrollment at that step with `lastError` set. It is NOT retried
 *   silently and does NOT pretend the step ran.
 * - Automations are a Complete-tier feature: evaluation and resumption
 *   refuse when the workspace plan is below Plus (item 7 — a downgraded
 *   workspace's automations stop, they do not keep running).
 */
import { db } from '../../../infrastructure/database/client.js';
import { assertPlan } from '../../middleware/plan-guard.js';
import { EMAIL_AND_AUTOMATION_PLAN } from '../billing/plans.js';
import { notify, notifyAutomationFailed } from '../notifications/producers.service.js';
import { replaceEmailPlaceholders } from './mjml-compiler.service.js';

export interface AutomationTriggerEvent {
  /** StoneAIOEvent string, e.g. 'contact.created', 'campaign.opened'. */
  type: string;
  contactId?: string;
  tag?: string;
  stageId?: string;
  campaignId?: string;
  pageId?: string;
  /** Custom field name for CUSTOM_FIELD_CHANGED. */
  field?: string;
  changedFields?: string[];
  payload?: Record<string, unknown>;
}

const WAIT_MULTIPLIERS: Record<string, number> = {
  seconds: 1000,
  minutes: 60_000,
  hours: 3_600_000,
  days: 86_400_000,
};
const MAX_WAIT_MS = 30 * 86_400_000;
const MAX_STEPS = 50;

type CanvasNode = {
  id: string;
  data?: { stepType?: string; config?: Record<string, unknown>; label?: string };
};
type CanvasEdge = { source: string; target: string; sourceHandle?: string | null };

const EVENT_TO_TRIGGER: Record<string, string> = {
  'contact.created': 'CONTACT_CREATED',
  'contact.tag_added': 'TAG_ADDED',
  'contact.tag_removed': 'TAG_REMOVED',
  'form.submitted': 'FORM_SUBMITTED',
  'deal.stage_changed': 'DEAL_STAGE_CHANGED',
  'contact.updated': 'CUSTOM_FIELD_CHANGED',
  'campaign.opened': 'EMAIL_OPENED',
  'campaign.clicked': 'EMAIL_LINK_CLICKED',
  'appointment.no_show': 'APPOINTMENT_NO_SHOW',
  // Unified Slice B: these events already emit with a contactId — they just
  // were not mapped, so a booked appointment / won deal / task / reply
  // could never start an email automation.
  'appointment.booked': 'APPOINTMENT_BOOKED',
  'appointment.cancelled': 'APPOINTMENT_CANCELLED',
  'deal.won': 'DEAL_WON',
  'deal.lost': 'DEAL_LOST',
  'task.created': 'TASK_CREATED',
  'task.completed': 'TASK_COMPLETED',
  'conversation.message_received': 'CONVERSATION_REPLY',
};

function parseCanvas(canvasJson: unknown): { nodes: CanvasNode[]; edges: CanvasEdge[] } {
  const raw = (canvasJson as { nodes?: CanvasNode[]; edges?: CanvasEdge[] } | null) ?? {};
  const nodes = Array.isArray(raw.nodes) ? raw.nodes : [];
  const edges = Array.isArray(raw.edges) ? raw.edges : [];
  return { nodes, edges };
}

/** Entry node: the TRIGGER node's successor when the canvas connects it
 *  (Phase 2 Slice 2 — connecting trigger→first step used to make the entry
 *  set empty, so the enrollment completed without running anything), else
 *  the first non-TRIGGER node with no incoming edge. */
function entryNode(nodes: CanvasNode[], edges: CanvasEdge[]): CanvasNode | null {
  const trigger = nodes.find((n) => n.data?.stepType === 'TRIGGER');
  if (trigger) {
    const edge = edges.find((e) => e.source === trigger.id);
    const target = edge ? nodeById(nodes, edge.target) : null;
    if (target) return target;
  }
  const hasIncoming = new Set(edges.map((e) => e.target));
  return nodes.find((n) => n.data?.stepType !== 'TRIGGER' && !hasIncoming.has(n.id)) ?? null;
}

function successor(nodeId: string, edges: CanvasEdge[], handle?: string | null): CanvasNode | null {
  const edge = edges.find((e) => e.source === nodeId && (handle ? e.sourceHandle === handle : true));
  return edge ? ({ id: edge.target } as CanvasNode) : null;
}

function nodeById(nodes: CanvasNode[], id: string | null | undefined): CanvasNode | null {
  if (!id) return null;
  return nodes.find((n) => n.id === id) ?? null;
}

export async function isAutomationAllowed(workspaceId: string): Promise<boolean> {
  try {
    await assertPlan(workspaceId, EMAIL_AND_AUTOMATION_PLAN);
    return true;
  } catch {
    return false;
  }
}

function matchesTriggerConfig(
  triggerType: string,
  triggerConfig: Record<string, unknown>,
  event: AutomationTriggerEvent,
): boolean {
  switch (triggerType) {
    case 'TAG_ADDED':
    case 'TAG_REMOVED': {
      const want = typeof triggerConfig.tag === 'string' ? triggerConfig.tag.trim() : '';
      return !want || event.tag === want;
    }
    case 'DEAL_STAGE_CHANGED': {
      const want = typeof triggerConfig.stageId === 'string' ? triggerConfig.stageId : '';
      const got = event.stageId ?? (event.payload as any)?.newStage ?? (event.payload as any)?.deal?.stageId;
      return !want || got === want;
    }
    case 'EMAIL_OPENED':
    case 'EMAIL_LINK_CLICKED': {
      const want = typeof triggerConfig.campaignId === 'string' ? triggerConfig.campaignId : '';
      return !want || event.campaignId === want;
    }
    case 'FORM_SUBMITTED': {
      const want = typeof triggerConfig.pageId === 'string' ? triggerConfig.pageId : '';
      return !want || event.pageId === want;
    }
    case 'CUSTOM_FIELD_CHANGED': {
      const want = typeof triggerConfig.field === 'string' ? triggerConfig.field.trim() : '';
      if (!want) return false;
      const changed = event.changedFields ?? (event.field ? [event.field] : []);
      return changed.includes(want);
    }
    default:
      return true;
  }
}

function resolveContactId(event: AutomationTriggerEvent): string | null {
  const p = (event.payload ?? {}) as Record<string, unknown>;
  return (
    event.contactId ??
    (typeof p.contactId === 'string' ? p.contactId : null) ??
    (typeof (p.deal as any)?.contactId === 'string' ? (p.deal as any).contactId : null) ??
    (typeof (p.contact as any)?.id === 'string' ? (p.contact as any).id : null) ??
    null
  );
}

async function exitEnrollment(id: string, reason: string): Promise<void> {
  await db.automationEnrollment.update({
    where: { id },
    data: { exitedAt: new Date(), exitReason: reason as never, currentStepId: null, resumeAt: null },
  });
}

/** Create an enrollment if the reentry rules allow it, then start it. Null when skipped. */
async function maybeEnroll(
  automation: { id: string; workspaceId: string; reentryAllowed: boolean; reentryCooldownDays: number },
  contactId: string,
  context?: Record<string, unknown>,
): Promise<{ id: string } | null> {
  // Event dedupe: one enrollment per logical event occurrence, ever —
  // except one that exited because the appointment moved/cancelled
  // (APPOINTMENT_CHANGED), which may re-enroll when the new time is due.
  // `dedupeKey` is set by evaluateAutomationTrigger from the event type +
  // entity id (appointment/deal/task/message), so a duplicate emit site
  // firing the same logical event cannot double-enroll even when the
  // first enrollment already completed and re-entry is allowed. The
  // appointment-reminder scanner predates dedupeKey and keys on
  // appointmentId alone; both are honored.
  const appointmentId = typeof context?.appointmentId === 'string' ? context.appointmentId : null;
  const dedupeKey = typeof context?.dedupeKey === 'string' ? context.dedupeKey : null;
  if (appointmentId || dedupeKey) {
    const priorForEvent = await db.automationEnrollment.findMany({
      where: { automationId: automation.id, contactId },
    });
    const dupe = (priorForEvent as any[]).some((e) => {
      if (e.exitReason === 'APPOINTMENT_CHANGED') return false;
      const ctx = e.contextJson as any;
      if (dedupeKey && ctx?.dedupeKey === dedupeKey) return true;
      // Reminder-scanner enrollments carry only appointmentId (no dedupeKey).
      if (!dedupeKey && appointmentId && ctx?.appointmentId === appointmentId) return true;
      return false;
    });
    if (dupe) return null;
  }
  const prior = await db.automationEnrollment.findMany({
    where: { automationId: automation.id, contactId },
    orderBy: { enrolledAt: 'desc' },
    take: 1,
  });
  const latest = prior[0] as
    | { id: string; exitedAt: Date | null }
    | undefined;
  if (latest && !latest.exitedAt) return null; // already active in this automation
  if (latest && !automation.reentryAllowed) return null; // one run per contact, ever
  if (latest?.exitedAt && automation.reentryAllowed && automation.reentryCooldownDays > 0) {
    const daysSinceExit = (Date.now() - new Date(latest.exitedAt).getTime()) / 86_400_000;
    if (daysSinceExit < automation.reentryCooldownDays) return null;
  }

  const enrollment = await db.automationEnrollment.create({
    data: {
      workspaceId: automation.workspaceId, automationId: automation.id, contactId,
      ...(context ? { contextJson: context as never } : {}),
    },
  });
  await advanceEnrollment(enrollment.id);
  return enrollment as { id: string };
}

/**
 * Manual enrollment (Slice 1c) — the "Enroll" button in AutomationsList.
 * Only MANUAL_ENROLLMENT automations accept it: enrolling a contact by
 * hand into a CONTACT_CREATED automation would bypass its trigger, so the
 * route returns a plain-words 400 for that. Returns the enrollment, or
 * null when the reentry guard declines (already active in this automation,
 * or one-run-per-contact and already ran).
 */
export async function enrollContactManually(
  workspaceId: string,
  automationId: string,
  contactId: string,
): Promise<{ id: string } | null> {
  if (!(await isAutomationAllowed(workspaceId))) {
    throw new Error(`Automations require the ${EMAIL_AND_AUTOMATION_PLAN[0].toUpperCase()}${EMAIL_AND_AUTOMATION_PLAN.slice(1)} plan.`);
  }
  const automation = await db.automation.findFirst({
    where: { id: automationId, workspaceId },
  });
  if (!automation) throw new Error('Automation not found.');
  if (automation.status !== 'ACTIVE') {
    throw new Error(
      `Automation is ${automation.status} — activate it before enrolling contacts.`,
    );
  }
  if (automation.triggerType !== 'MANUAL_ENROLLMENT') {
    throw new Error('Only MANUAL_ENROLLMENT automations accept manual enrollment.');
  }
  const contact = await db.contact.findFirst({
    where: { id: contactId, workspaceId },
    select: { id: true },
  });
  if (!contact) throw new Error('Contact not found.');
  return maybeEnroll(automation, contactId);
}

/**
 * Explicit owner enrollment (Phase 2 Slice 2 bulk enroll) — the owner
 * picks the contacts, so any ACTIVE automation accepts it (reactivation,
 * review request). Reentry rules still apply. Returns null when the
 * reentry guard declines.
 */
export async function enrollContactExplicit(
  workspaceId: string,
  automationId: string,
  contactId: string,
): Promise<{ id: string } | null> {
  if (!(await isAutomationAllowed(workspaceId))) {
    throw new Error(`Automations require the ${EMAIL_AND_AUTOMATION_PLAN[0].toUpperCase()}${EMAIL_AND_AUTOMATION_PLAN.slice(1)} plan.`);
  }
  const automation = await db.automation.findFirst({ where: { id: automationId, workspaceId } });
  if (!automation) throw new Error('Automation not found.');
  if (automation.status !== 'ACTIVE') {
    throw new Error(`Automation is ${automation.status} — activate it before enrolling contacts.`);
  }
  const contact = await db.contact.findFirst({
    where: { id: contactId, workspaceId },
    select: { id: true },
  });
  if (!contact) throw new Error('Contact not found.');
  return maybeEnroll(automation, contactId);
}

export async function evaluateAutomationTrigger(
  workspaceId: string,
  event: AutomationTriggerEvent,
  opts: { throwOnEnrollError?: boolean } = {},
): Promise<void> {
  const triggerType = EVENT_TO_TRIGGER[event.type];
  if (!triggerType) return;
  const contactId = resolveContactId(event);
  if (!contactId) return;
  if (!(await isAutomationAllowed(workspaceId))) return;

  const automations = await db.automation.findMany({
    where: { workspaceId, status: 'ACTIVE', triggerType: triggerType as never },
  });
  // Enrollment context: which record triggered this run (shown nowhere yet,
  // but it is the dedupe + audit trail) and a dedupeKey for events that
  // identify one logical occurrence. Events without an entity id
  // (contact.created, tag changes) rely on the active/re-entry guards.
  const p = (event.payload ?? {}) as Record<string, unknown>;
  const entityId =
    (typeof p.appointmentId === 'string' && p.appointmentId) ||
    (typeof p.dealId === 'string' && p.dealId) ||
    (typeof p.taskId === 'string' && p.taskId) ||
    (typeof p.messageId === 'string' && p.messageId) ||
    null;
  const context: Record<string, unknown> = { triggerEvent: event.type };
  if (typeof p.appointmentId === 'string') context.appointmentId = p.appointmentId;
  if (typeof p.dealId === 'string') context.dealId = p.dealId;
  if (typeof p.taskId === 'string') context.taskId = p.taskId;
  if (typeof p.conversationId === 'string') context.conversationId = p.conversationId;
  if (entityId) context.dedupeKey = `${event.type}:${entityId}`;
  // Slice E outbox: events with no entity occurrence id (contact.created,
  // tag changes, form, campaign) dedupe enrollment on the outbox row, so
  // an outbox retry after a partial delivery cannot double-enroll.
  else if (typeof p.outboxEventId === 'string') context.dedupeKey = `outbox:${p.outboxEventId}`;

  for (const automation of automations as any[]) {
    const triggerConfig = (automation.triggerConfig ?? {}) as Record<string, unknown>;
    if (!matchesTriggerConfig(triggerType, triggerConfig, event)) continue;
    await maybeEnroll(automation, contactId, context).catch((err: unknown) => {
      console.error(`[AutomationRunner] enroll failed (${automation.id} / ${contactId}):`, err);
      // Outbox delivery (Slice E) must see the failure to retry / mark the
      // event failed-visible instead of silently dropping the enrollment.
      if (opts.throwOnEnrollError) throw err;
    });
  }
}

/**
 * Render automation placeholders, including the template syntax
 * {{contact.first_name | fallback:"there"}} (item 1.8) alongside
 * {{firstName}} / {{lastName}} / {{email}} / {{phone}} / {{company}} /
 * {{fullName}}. Unknown keys stay as-is.
 */
export function renderAutomationTemplate(
  text: string,
  contact: { firstName?: string | null; lastName?: string | null; email?: string | null; phone?: string | null },
  companyName?: string | null,
): string {
  return replaceEmailPlaceholders(text, {
    contact: {
      first_name: contact.firstName ?? null,
      last_name: contact.lastName ?? null,
      email: contact.email ?? null,
      phone: contact.phone ?? null,
    },
    businessName: companyName ?? null,
  });
}

function parseTags(tagsJson: string | null | undefined): string[] {
  try {
    const v = JSON.parse(tagsJson ?? '[]');
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

function parseCustomFields(json: string | null | undefined): Record<string, unknown> {
  try {
    const v = JSON.parse(json ?? '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function evaluateAutomationCondition(
  cfg: Record<string, unknown>,
  contact: {
    tagsJson?: string | null;
    email?: string | null;
    firstName?: string | null;
    lastName?: string | null;
    phone?: string | null;
    status?: string | null;
    source?: string | null;
    customFieldsJson?: string | null;
    deals?: { pipelineStage?: { id?: string; name?: string } | null }[];
  },
): boolean {
  const field = typeof cfg.field === 'string' ? cfg.field : 'tag';
  const operator = typeof cfg.operator === 'string' ? cfg.operator : 'contains';
  const value = typeof cfg.value === 'string' ? cfg.value : '';

  let actual: unknown;
  if (field === 'tag') {
    actual = parseTags(contact.tagsJson);
  } else if (field === 'dealStage') {
    actual = (contact.deals ?? []).map((d) => d.pipelineStage?.name ?? '').filter(Boolean);
    const ids = (contact.deals ?? []).map((d) => (d as any).pipelineStageId ?? '').filter(Boolean);
    if (operator === 'equals' || operator === 'not_equals') {
      const hit =
        (actual as string[]).some((s) => s.toLowerCase() === value.toLowerCase()) ||
        ids.some((s) => s === value);
      return operator === 'equals' ? hit : !hit;
    }
  } else if (field === 'customField') {
    const name = typeof cfg.customFieldName === 'string' ? cfg.customFieldName : '';
    actual = name ? parseCustomFields(contact.customFieldsJson)[name] : undefined;
  } else if (field === 'company') {
    actual = (contact as any).companyName ?? '';
  } else {
    actual = (contact as any)[field] ?? '';
  }

  const actualStr = Array.isArray(actual) ? '' : String(actual ?? '');
  switch (operator) {
    case 'exists':
      return Array.isArray(actual) ? actual.length > 0 : actualStr.trim() !== '';
    case 'not_exists':
      return Array.isArray(actual) ? actual.length === 0 : actualStr.trim() === '';
    case 'contains':
      if (Array.isArray(actual)) return actual.some((t) => t.toLowerCase() === value.toLowerCase());
      return actualStr.toLowerCase().includes(value.toLowerCase());
    case 'not_contains':
      if (Array.isArray(actual)) return !actual.some((t) => t.toLowerCase() === value.toLowerCase());
      return !actualStr.toLowerCase().includes(value.toLowerCase());
    case 'equals':
      if (Array.isArray(actual)) return actual.some((t) => t.toLowerCase() === value.toLowerCase());
      return actualStr.toLowerCase() === value.toLowerCase();
    case 'not_equals':
      if (Array.isArray(actual)) return !actual.some((t) => t.toLowerCase() === value.toLowerCase());
      return actualStr.toLowerCase() !== value.toLowerCase();
    default:
      return false;
  }
}

function stripHtml(html: string): string {
  return html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<\/li>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function sendAutomationEmail(
  workspaceId: string,
  automationId: string,
  enrollmentId: string,
  contact: { id: string; email?: string | null; firstName?: string | null; lastName?: string | null; phone?: string | null },
  cfg: Record<string, unknown>,
  companyName: string | null,
): Promise<void> {
  const subject = renderAutomationTemplate(String(cfg.subject ?? ''), contact, companyName).trim();
  const body = renderAutomationTemplate(String(cfg.body ?? ''), contact, companyName);
  if (!subject) throw new Error('SEND_EMAIL step has no subject configured.');
  if (!body.trim()) throw new Error('SEND_EMAIL step has no body configured.');
  if (!contact.email) return; // No address: nothing to send, step is a no-op, flow continues.

  const { isEmailSuppressed } = await import('./audience.service.js');
  if (await isEmailSuppressed(workspaceId, contact.email)) {
    await exitEnrollment(enrollmentId, 'UNSUBSCRIBED');
    throw new EnrollmentExitedError();
  }
  const unsub = await db.emailEvent.findFirst({
    where: { workspaceId, contactId: contact.id, eventType: 'UNSUBSCRIBED' },
  });
  if (unsub) {
    await exitEnrollment(enrollmentId, 'UNSUBSCRIBED');
    throw new EnrollmentExitedError();
  }

  const { selectNextMailbox, recordSendSuccess, recordSendAuthError } = await import(
    './mailbox-pool.service.js'
  );
  const mailbox = await selectNextMailbox(workspaceId);
  if (!mailbox) {
    throw new Error(
      'No available outreach mailboxes (Gmail or Outlook) in this workspace. All daily send limits may be reached or no inboxes are connected. Check Settings → Email Outreach.',
    );
  }
  const fromName = typeof cfg.fromName === 'string' && cfg.fromName.trim() ? cfg.fromName.trim() : undefined;
  // Item 1.7: automation emails carry the business postal address when one
  // is on file (campaign/test sends are blocked without it; automation
  // steps append-only so a running flow is not silently killed).
  const { getWorkspaceMailingAddress, appendMailingAddressFooterHtml, appendMailingAddressFooterText } =
    await import('./mailing-address.js');
  const mailingAddress = await getWorkspaceMailingAddress(workspaceId).catch(() => null);
  const bodyWithAddress = mailingAddress && body.includes('<')
    ? appendMailingAddressFooterHtml(body, mailingAddress)
    : body;
  const plainText = mailingAddress
    ? appendMailingAddressFooterText(stripHtml(bodyWithAddress), mailingAddress)
    : stripHtml(body);

  try {
    if (mailbox.provider === 'gmail') {
      const { sendGmailMessage } = await import('../channels/gmail.service.js');
      const result = await sendGmailMessage(mailbox.id, contact.email, subject, plainText, undefined, bodyWithAddress, fromName);
      await recordSendSuccess(mailbox.id);
      await writeAutomationEmailEvents(workspaceId, automationId, enrollmentId, contact, subject, bodyWithAddress, result.messageId);
    } else if (mailbox.provider === 'outlook') {
      const { sendOutlookEmail } = await import('../channels/outlook.service.js');
      await sendOutlookEmail(mailbox.id, contact.email, subject, plainText);
      await recordSendSuccess(mailbox.id);
      await writeAutomationEmailEvents(workspaceId, automationId, enrollmentId, contact, subject, bodyWithAddress, null);
    } else {
      throw new Error(`Unsupported mailbox provider: ${String((mailbox as any).provider)}`);
    }
  } catch (err: unknown) {
    if (err instanceof EnrollmentExitedError) throw err;
    await recordSendAuthError(mailbox.id, err instanceof Error ? err.message : String(err)).catch(() => undefined);
    throw err;
  }
}

class EnrollmentExitedError extends Error {
  constructor() {
    super('enrollment exited');
    this.name = 'EnrollmentExitedError';
  }
}

async function writeAutomationEmailEvents(
  workspaceId: string,
  automationId: string,
  enrollmentId: string,
  contact: { id: string; email?: string | null },
  subject: string,
  body: string,
  messageId: string | null,
): Promise<void> {
  try {
    await db.emailEvent.create({
      data: {
        workspaceId,
        contactId: contact.id,
        automationEnrollmentId: enrollmentId,
        eventType: 'SENT',
        metadata: { subject, messageId, automationId },
      },
    });
  } catch (err: unknown) {
    console.warn('[AutomationRunner] Failed to write EmailEvent:', err instanceof Error ? err.message : String(err));
  }
  try {
    await db.contactEvent.create({
      data: {
        contactId: contact.id,
        type: 'email_sent',
        title: `Email sent: ${subject}`,
        content: body,
        metadataJson: JSON.stringify({ subject, to: contact.email, source: 'automation', automationId }),
      },
    });
  } catch (err: unknown) {
    console.warn('[AutomationRunner] Failed to write ContactEvent:', err instanceof Error ? err.message : String(err));
  }
}

const UPDATE_FIELD_ALLOWLIST = ['firstName', 'lastName', 'phone', 'location', 'title', 'status', 'source', 'about'];

/** The configured user must belong to this workspace (member row or the
 *  workspace owner) — an automation must never assign work to an outsider
 *  id pasted into a canvas. */
async function assertWorkspaceMember(workspaceId: string, userId: string, what: string): Promise<void> {
  const member = await (db as any).workspaceMember?.findFirst?.({
    where: { workspaceId, userId },
  }).catch(() => null);
  if (member) return;
  const workspace = await db.workspace.findUnique({
    where: { id: workspaceId },
    select: { ownerId: true },
  }).catch(() => null);
  if ((workspace as any)?.ownerId === userId) return;
  throw new Error(`${what} is not a member of this workspace.`);
}

/**
 * Advance one enrollment through its canvas. Starts at the enrollment's
 * currentStepId (resume) or the first entry node. Stops at a WAIT (parks
 * with resumeAt), at an exit, at the end of the chain, or on a step error
 * (lastError set, no silent retry).
 */
export async function advanceEnrollment(enrollmentId: string, afterWaitId?: string): Promise<void> {
  const enrollment = (await db.automationEnrollment.findUnique({ where: { id: enrollmentId } })) as
    | { id: string; workspaceId: string; automationId: string; contactId: string; currentStepId: string | null; attempts: number }
    | null;
  if (!enrollment) return;

  const automation = (await db.automation.findUnique({ where: { id: enrollment.automationId } })) as
    | { id: string; workspaceId: string; status: string; canvasJson: unknown }
    | null;
  if (!automation) {
    await exitEnrollment(enrollmentId, 'COMPLETED_ALL_STEPS');
    return;
  }
  // Pause parks in-flight enrollments (Phase 2 Slice 2): a PAUSED/DRAFT
  // automation holds its contacts exactly where they are — no step runs,
  // nothing exits. Waits keep their original resume time; anything overdue
  // runs when the automation is re-activated (the 1-min cron picks it up).
  if (automation.status === 'ARCHIVED') {
    await exitEnrollment(enrollmentId, 'MANUALLY_REMOVED');
    return;
  }
  if (automation.status !== 'ACTIVE') return;
  const contact = (await db.contact.findUnique({
    where: { id: enrollment.contactId },
    include: { deals: { include: { pipelineStage: true } } },
  })) as any;
  if (!contact) {
    await exitEnrollment(enrollmentId, 'CONTACT_DELETED');
    return;
  }
  let companyName: string | null = null;
  if (contact.companyId) {
    const company = (await db.company.findUnique({ where: { id: contact.companyId }, select: { name: true } })) as
      | { name: string | null }
      | null;
    companyName = company?.name ?? null;
  }
  const contactWithCompany = { ...contact, companyName };

  const { nodes, edges } = parseCanvas(automation.canvasJson);
  let current: CanvasNode | null;
  if (afterWaitId) {
    const waitNode = nodeById(nodes, afterWaitId);
    const nextId = waitNode ? successor(waitNode.id, edges)?.id : null;
    current = nodeById(nodes, nextId);
  } else if (enrollment.currentStepId) {
    current = nodeById(nodes, enrollment.currentStepId);
  } else {
    current = entryNode(nodes, edges);
  }
  if (afterWaitId) {
    await db.automationEnrollment.update({ where: { id: enrollmentId }, data: { resumeAt: null } });
  }

  let steps = 0;
  try {
    while (current && steps < MAX_STEPS) {
      steps += 1;
      const stepType = current.data?.stepType ?? '';
      const cfg = (current.data?.config ?? {}) as Record<string, unknown>;
      const next = (handle?: string | null): CanvasNode | null => {
        const edge = edges.find((e) => e.source === current!.id && (handle ? e.sourceHandle === handle : true));
        return edge ? nodeById(nodes, edge.target) : null;
      };

      if (stepType === 'SEND_EMAIL') {
        await sendAutomationEmail(enrollment.workspaceId, automation.id, enrollmentId, contact, cfg, companyName);
        await db.automationEnrollment.update({ where: { id: enrollmentId }, data: { currentStepId: current.id } });
        current = next();
        continue;
      }

      if (stepType === 'WAIT') {
        const amount = typeof cfg.amount === 'number' ? cfg.amount : NaN;
        const unit = typeof cfg.unit === 'string' && WAIT_MULTIPLIERS[cfg.unit] ? cfg.unit : 'days';
        if (!Number.isFinite(amount) || amount <= 0) {
          throw new Error('WAIT step has no duration configured.');
        }
        const durationMs = amount * WAIT_MULTIPLIERS[unit];
        if (durationMs > MAX_WAIT_MS) throw new Error('WAIT step exceeds the 30-day maximum.');
        await db.automationEnrollment.update({
          where: { id: enrollmentId },
          data: { currentStepId: current.id, resumeAt: new Date(Date.now() + durationMs) },
        });
        return; // Parked — the 1-min cron resumes it.
      }

      if (stepType === 'CONDITION_BRANCH') {
        const result = evaluateAutomationCondition(cfg, contactWithCompany);
        current = next(result ? 'TRUE_PATH' : 'FALSE_PATH');
        if (!current) {
          await exitEnrollment(enrollmentId, 'COMPLETED_ALL_STEPS');
          return;
        }
        continue;
      }

      if (stepType === 'GOAL_CHECK') {
        if (evaluateAutomationCondition(cfg, contactWithCompany)) {
          await exitEnrollment(enrollmentId, 'GOAL_MET');
          return;
        }
        current = next();
        continue;
      }

      if (stepType === 'ADD_TAG' || stepType === 'REMOVE_TAG') {
        const tag = typeof cfg.tag === 'string' ? cfg.tag.trim() : '';
        if (!tag) throw new Error(`${stepType} step has no tag configured.`);
        const tags = parseTags(contact.tagsJson);
        const updated = stepType === 'ADD_TAG'
          ? (tags.includes(tag) ? tags : [...tags, tag])
          : tags.filter((t) => t !== tag);
        await db.contact.update({ where: { id: contact.id }, data: { tagsJson: JSON.stringify(updated) } });
        contact.tagsJson = JSON.stringify(updated);
        await db.automationEnrollment.update({ where: { id: enrollmentId }, data: { currentStepId: current.id } });
        current = next();
        continue;
      }

      if (stepType === 'UPDATE_FIELD') {
        const field = typeof cfg.field === 'string' ? cfg.field : '';
        const value = typeof cfg.value === 'string' ? cfg.value : '';
        if (field === 'customField') {
          const name = typeof cfg.customFieldName === 'string' ? cfg.customFieldName.trim() : '';
          if (!name) throw new Error('UPDATE_FIELD step has no custom field name configured.');
          const fields = parseCustomFields(contact.customFieldsJson);
          fields[name] = value;
          await db.contact.update({ where: { id: contact.id }, data: { customFieldsJson: JSON.stringify(fields) } });
          contact.customFieldsJson = JSON.stringify(fields);
        } else if (UPDATE_FIELD_ALLOWLIST.includes(field)) {
          await db.contact.update({ where: { id: contact.id }, data: { [field]: value } as never });
          contact[field] = value;
        } else {
          throw new Error(`UPDATE_FIELD step has an unsupported field: ${field || '(none)'}.`);
        }
        await db.automationEnrollment.update({ where: { id: enrollmentId }, data: { currentStepId: current.id } });
        current = next();
        continue;
      }

      if (stepType === 'ADD_TO_LIST' || stepType === 'REMOVE_FROM_LIST') {
        // EmailList + ContactListMembership are real (audience.service);
        // the canvas hid these steps claiming no List model existed.
        // Consent source AUTOMATION records how the membership happened.
        // List joins do NOT re-emit (same no-cascade rule as tags), so
        // LIST_JOINED stays unoffered as a trigger.
        const listId = typeof cfg.listId === 'string' ? cfg.listId.trim() : '';
        if (!listId) throw new Error(`${stepType} step has no list configured.`);
        const { addContactToList, removeContactFromList } = await import('./audience.service.js');
        if (stepType === 'ADD_TO_LIST') {
          await addContactToList(enrollment.workspaceId, contact.id, listId, 'AUTOMATION' as never);
        } else {
          const list = await db.emailList.findFirst({
            where: { id: listId, workspaceId: enrollment.workspaceId },
            select: { id: true },
          });
          if (!list) throw new Error('REMOVE_FROM_LIST step list not found in this workspace.');
          await removeContactFromList(enrollment.workspaceId, contact.id, listId);
        }
        await db.automationEnrollment.update({ where: { id: enrollmentId }, data: { currentStepId: current.id } });
        current = next();
        continue;
      }

      if (stepType === 'CREATE_TASK') {
        const title = renderAutomationTemplate(String(cfg.title ?? ''), contact, companyName).trim();
        if (!title) throw new Error('CREATE_TASK step has no title configured.');
        const description = renderAutomationTemplate(String(cfg.description ?? ''), contact, companyName).trim();
        const dueInDays = typeof cfg.dueInDays === 'number' && Number.isFinite(cfg.dueInDays)
          ? Math.min(365, Math.max(0, cfg.dueInDays))
          : 1;
        const priority = ['low', 'medium', 'high'].includes(String(cfg.priority)) ? String(cfg.priority) : 'medium';
        const assigneeId = typeof cfg.assigneeId === 'string' && cfg.assigneeId.trim() ? cfg.assigneeId.trim() : null;
        if (assigneeId) await assertWorkspaceMember(enrollment.workspaceId, assigneeId, 'CREATE_TASK assignee');
        await db.task.create({
          data: {
            workspaceId: enrollment.workspaceId,
            contactId: contact.id,
            companyId: contact.companyId ?? null,
            title,
            description: description || null,
            type: 'follow_up',
            priority,
            status: 'pending',
            assigneeId,
            dueDate: new Date(Date.now() + dueInDays * 86_400_000),
          },
        });
        await db.automationEnrollment.update({ where: { id: enrollmentId }, data: { currentStepId: current.id } });
        current = next();
        continue;
      }

      if (stepType === 'ASSIGN_OWNER') {
        const ownerId = typeof cfg.ownerId === 'string' ? cfg.ownerId.trim() : '';
        if (!ownerId) throw new Error('ASSIGN_OWNER step has no owner configured.');
        await assertWorkspaceMember(enrollment.workspaceId, ownerId, 'ASSIGN_OWNER owner');
        // ownerId and assignedUserId are the two assignment columns on
        // Contact; keep them in sync so every surface agrees.
        await db.contact.update({
          where: { id: contact.id },
          data: { ownerId, assignedUserId: ownerId },
        });
        contact.ownerId = ownerId;
        contact.assignedUserId = ownerId;
        await db.automationEnrollment.update({ where: { id: enrollmentId }, data: { currentStepId: current.id } });
        current = next();
        continue;
      }

      if (stepType === 'INTERNAL_NOTIFICATION') {
        const title = renderAutomationTemplate(String(cfg.title ?? ''), contact, companyName).trim();
        if (!title) throw new Error('INTERNAL_NOTIFICATION step has no title configured.');
        const body = renderAutomationTemplate(String(cfg.body ?? ''), contact, companyName).trim();
        await notify(enrollment.workspaceId, {
          title,
          body: body || null,
          type: 'automation',
          link: `/crm/contacts/${contact.id}`,
        });
        await db.automationEnrollment.update({ where: { id: enrollmentId }, data: { currentStepId: current.id } });
        current = next();
        continue;
      }

      if (stepType === 'WEBHOOK_CALL') {
        const url = typeof cfg.url === 'string' ? cfg.url.trim() : '';
        if (!url) throw new Error('WEBHOOK_CALL step has no URL configured.');
        const method = cfg.method === 'GET' ? 'GET' : 'POST';
        const res = await fetch(url, {
          method,
          headers: { 'content-type': 'application/json' },
          body: method === 'POST'
            ? JSON.stringify({ workspaceId: enrollment.workspaceId, automationId: automation.id, contactId: contact.id, contact: { id: contact.id, email: contact.email, firstName: contact.firstName, lastName: contact.lastName } })
            : undefined,
          signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) throw new Error(`Webhook call failed with HTTP ${res.status}.`);
        await db.automationEnrollment.update({ where: { id: enrollmentId }, data: { currentStepId: current.id } });
        current = next();
        continue;
      }

      if (stepType === 'EXIT_AUTOMATION') {
        await exitEnrollment(enrollmentId, 'EXITED_BY_STEP');
        return;
      }

      throw new Error(`Unknown automation step type: ${stepType || '(none)'}.`);
    }

    if (steps >= MAX_STEPS) {
      throw new Error(`Automation exceeded ${MAX_STEPS} steps (possible cycle).`);
    }
    // Ran out of steps: the enrollment completed its reachable chain.
    await exitEnrollment(enrollmentId, 'COMPLETED_ALL_STEPS');
  } catch (err: unknown) {
    if (err instanceof EnrollmentExitedError) return; // Already exited (e.g. UNSUBSCRIBED).
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[AutomationRunner] enrollment ${enrollmentId} stopped:`, message);
    await db.automationEnrollment.update({
      where: { id: enrollmentId },
      data: {
        lastError: message.slice(0, 500),
        attempts: (enrollment.attempts ?? 0) + 1,
        // Record the FAILING node so retry re-runs exactly that step.
        // (Before Slice B, currentStepId stayed on the last *successful*
        // step, so any resume would have re-run it — e.g. a second email.)
        ...(current ? { currentStepId: current.id } : {}),
        resumeAt: null,
      },
    });
    // Notification producer (Slice F): a stopped automation rings the bell
    // instead of only showing in the enrollments modal. Deduped per
    // enrollment + error so a retry loop cannot spam.
    const failedAutomation = await db.automation
      .findUnique({ where: { id: enrollment.automationId }, select: { name: true } })
      .catch(() => null);
    await notifyAutomationFailed(
      enrollment.workspaceId,
      enrollmentId,
      failedAutomation?.name ?? null,
      message,
    );
  }
}

/**
 * Owner-triggered retry of an enrollment parked on a step error
 * (Unified Slice B). Only a failed, not-exited enrollment of an ACTIVE
 * automation in the caller's workspace can retry; anything else is a
 * plain-words error, never a silent no-op. The failing step re-runs
 * (advanceEnrollment starts at currentStepId, which the failure path
 * records as the failing node); steps that already succeeded do not.
 * Returns the enrollment's state after the retry attempt — which may
 * legitimately be "failed again" with a fresh lastError.
 */
export async function retryEnrollment(
  workspaceId: string,
  automationId: string,
  enrollmentId: string,
): Promise<{
  id: string; status: string; lastError: string | null;
  exitReason: string | null; currentStepId: string | null; attempts: number;
}> {
  if (!(await isAutomationAllowed(workspaceId))) {
    throw new Error(`Automations require the ${EMAIL_AND_AUTOMATION_PLAN[0].toUpperCase()}${EMAIL_AND_AUTOMATION_PLAN.slice(1)} plan.`);
  }
  const enrollment = (await db.automationEnrollment.findFirst({
    where: { id: enrollmentId, workspaceId, automationId },
  })) as any;
  if (!enrollment) throw new Error('Enrollment not found.');
  if (enrollment.exitedAt) {
    throw new Error('This contact already exited the automation — there is nothing to retry.');
  }
  if (!enrollment.lastError) {
    throw new Error(
      enrollment.resumeAt
        ? 'This contact is waiting for their next step, not stopped on an error.'
        : 'This contact is not stopped on an error — nothing to retry.',
    );
  }
  const automation = await db.automation.findFirst({
    where: { id: automationId, workspaceId },
    select: { status: true },
  });
  if (!automation) throw new Error('Automation not found.');
  if (automation.status !== 'ACTIVE') {
    throw new Error(`Automation is ${automation.status} — activate it before retrying.`);
  }
  await db.automationEnrollment.update({
    where: { id: enrollmentId },
    data: { lastError: null, resumeAt: null },
  });
  await advanceEnrollment(enrollmentId);
  const after = (await db.automationEnrollment.findUnique({ where: { id: enrollmentId } })) as any;
  return {
    id: after.id,
    status: after.exitedAt ? 'exited' : after.lastError ? 'error' : after.resumeAt ? 'waiting' : 'active',
    lastError: after.lastError ?? null,
    exitReason: after.exitReason ?? null,
    currentStepId: after.currentStepId ?? null,
    attempts: after.attempts ?? 0,
  };
}

/** 1-min cron: resume enrollments whose WAIT finished. Returns the count resumed. */
export async function resumeDueEnrollments(): Promise<number> {
  const due = (await db.automationEnrollment.findMany({
    where: { resumeAt: { lte: new Date() }, exitedAt: null },
  })) as { id: string; workspaceId: string; currentStepId: string | null }[];
  let resumed = 0;
  for (const enrollment of due) {
    if (!(await isAutomationAllowed(enrollment.workspaceId))) continue;
    if (!enrollment.currentStepId) continue;
    const automation = await db.automation.findUnique({
      where: { id: (enrollment as any).automationId },
      select: { status: true },
    }).catch(() => null);
    if (automation && automation.status !== 'ACTIVE') continue; // parked by pause
    await advanceEnrollment(enrollment.id, enrollment.currentStepId).catch((err: unknown) => {
      console.error(`[AutomationRunner] resume failed (${enrollment.id}):`, err);
    });
    resumed += 1;
  }
  return resumed;
}

/** Daily cron: enroll contacts whose DATE_BASED field (birthday / created anniversary) is today. */
export async function evaluateDateBasedAutomations(): Promise<number> {
  let enrolled = 0;
  const automations = (await db.automation.findMany({
    where: { status: 'ACTIVE', triggerType: 'DATE_BASED' as never },
  })) as any[];
  const today = new Date();
  for (const automation of automations) {
    if (!(await isAutomationAllowed(automation.workspaceId))) continue;
    const field = (automation.triggerConfig as any)?.dateField === 'createdAt' ? 'createdAt' : 'dateOfBirth';
    const contacts = (await db.contact.findMany({
      where: { workspaceId: automation.workspaceId },
      select: { id: true, dateOfBirth: true, createdAt: true },
    })) as { id: string; dateOfBirth: Date | null; createdAt: Date }[];
    for (const c of contacts) {
      const d = c[field] ? new Date(c[field] as unknown as string) : null;
      if (!d || Number.isNaN(d.getTime())) continue;
      if (d.getUTCMonth() === today.getUTCMonth() && d.getUTCDate() === today.getUTCDate()) {
        const enr = await maybeEnroll(automation, c.id).catch(() => null);
        if (enr) enrolled += 1;
      }
    }
  }
  return enrolled;
}

/**
 * Appointment-reminder scanner (Phase 2 Slice 2, 5-min cron).
 *
 * APPOINTMENT_REMINDER automations carry `hoursBefore` in triggerConfig.
 * The scanner enrolls the contact of every scheduled/confirmed appointment
 * starting within that window (one enrollment per appointment — see
 * maybeEnroll dedupe). The recipe canvas sends the reminder immediately on
 * enrollment, so "cancel before the window" simply never enrolls.
 *
 * In-flight reminder enrollments (e.g. a user-edited canvas with a WAIT
 * before the email) exit with APPOINTMENT_CHANGED when their appointment
 * is cancelled, marked no-show/completed, deleted, or rescheduled beyond
 * the window; a rescheduled appointment re-enrolls when its new time
 * enters the window. A reschedule that stays inside the window keeps the
 * enrollment (the reminder is due soon either way).
 */
export async function scanAppointmentReminders(now: Date = new Date()): Promise<{ enrolled: number; exited: number }> {
  let enrolled = 0;
  let exited = 0;
  const automations = (await db.automation.findMany({
    where: { status: 'ACTIVE', triggerType: 'APPOINTMENT_REMINDER' as never },
  })) as any[];
  for (const automation of automations) {
    if (!(await isAutomationAllowed(automation.workspaceId))) continue;
    const cfg = (automation.triggerConfig ?? {}) as Record<string, unknown>;
    const hoursBefore = typeof cfg.hoursBefore === 'number' && cfg.hoursBefore > 0 ? cfg.hoursBefore : 24;
    const windowEnd = new Date(now.getTime() + hoursBefore * 3_600_000);

    // Exit in-flight enrollments whose appointment went away or moved out.
    const inFlight = (await db.automationEnrollment.findMany({
      where: { automationId: automation.id, exitedAt: null },
    })) as any[];
    for (const enrollment of inFlight) {
      const appointmentId = (enrollment.contextJson as any)?.appointmentId;
      if (typeof appointmentId !== 'string') continue;
      const appt = (await db.appointment.findUnique({ where: { id: appointmentId } }).catch(() => null)) as any;
      const gone = !appt || ['cancelled', 'no_show', 'completed'].includes(appt.status);
      const movedOut = appt && new Date(appt.startTime).getTime() > windowEnd.getTime();
      if (gone || movedOut) {
        await exitEnrollment(enrollment.id, 'APPOINTMENT_CHANGED');
        exited += 1;
      }
    }

    const appointments = (await db.appointment.findMany({
      where: {
        workspaceId: automation.workspaceId,
        status: { in: ['scheduled', 'confirmed'] },
        startTime: { gt: now, lte: windowEnd },
      },
    })) as any[];
    for (const appt of appointments) {
      if (!appt.contactId) continue;
      const enr = await maybeEnroll(automation, appt.contactId, { appointmentId: appt.id }).catch((err: unknown) => {
        console.error(`[AutomationRunner] reminder enroll failed (${automation.id} / ${appt.id}):`, err);
        return null;
      });
      if (enr) enrolled += 1;
    }
  }
  return { enrolled, exited };
}
