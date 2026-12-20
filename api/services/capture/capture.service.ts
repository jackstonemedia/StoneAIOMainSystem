/**
 * Lead Capture spine — Phase 2 Slice 1.
 *
 * Every public entry point (website form webhook, booking link, live-chat
 * widget, QR/share link) funnels through captureLead() so a lead always
 * becomes the same thing: a resolved-or-created CRM contact (blanks filled,
 * tags merged, source labeled), a CaptureEvent record, an idempotent
 * follow-up task for the workspace owner, an owner notification, and
 * contact.created / form.submitted triggers — fired ONLY for an accepted,
 * non-duplicate capture. No outbound sends happen here.
 *
 * Dedupe: the same identity (email, else phone) through the same source
 * inside DEDUPE_WINDOW_MS is a 'duplicate' event — recorded for analytics,
 * but no second contact/task/trigger. The accepted row carries the unique
 * dedupeKey, so two concurrent identical submissions cannot both be
 * accepted: the loser hits the unique index and is recorded as duplicate.
 */
import crypto from 'node:crypto';
import { db } from '../../../infrastructure/database/client.js';
import { emitTrigger } from '../trigger-emitter.service.js';
import { notify } from '../notifications/producers.service.js';
import {
  DEFAULT_BOOKING_DURATIONS,
  DEFAULT_BOOKING_HOURS,
  DEFAULT_BOOKING_TIMEZONE,
  isValidTimezone,
  parseBookingDurations,
  parseBookingHours,
} from './booking-time.js';

export const CAPTURE_KINDS = ['form', 'booking', 'widget', 'qr', 'manual'] as const;
export type CaptureKind = (typeof CAPTURE_KINDS)[number];

export const DEDUPE_WINDOW_MS = 24 * 60 * 60 * 1000;

// ── Normalization ────────────────────────────────────────────────────────────

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  if (!email || email.length > 254) return null;
  // Deliberately simple shape check (one @, a dot in the domain, no spaces) —
  // deliverability is proven by a reply, not by a regex.
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

/**
 * Normalize a phone to +<digits> when it looks like a real number.
 * 10 digits → +1…, 11 digits starting with 1 → +1…, an explicit leading +
 * keeps its country code. Anything else returns the trimmed input (stored
 * as given) or null when empty/too short to be a phone.
 */
export function normalizePhone(raw: unknown): string | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const input = String(raw).trim();
  if (!input) return null;
  const digits = input.replace(/\D/g, '');
  if (digits.length < 7) return null;
  if (input.startsWith('+')) return `+${digits}`;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  return digits.length >= 11 ? `+${digits}` : input;
}

export function splitName(raw: unknown): { firstName: string; lastName: string } {
  const name = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  if (!name) return { firstName: '', lastName: '' };
  const [first, ...rest] = name.split(' ');
  return { firstName: first, lastName: rest.join(' ') };
}

function cleanString(raw: unknown, max: number): string | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim().slice(0, max);
  return v || null;
}

// ── Secrets ──────────────────────────────────────────────────────────────────
// The plaintext secret is shown once (on rotate) and never stored — only
// sha256(secret). Callers authenticate either by sending the secret in the
// x-capture-secret header (hash-compared, constant time) or an HMAC
// signature: x-capture-signature: sha256=<hex HMAC-SHA256 of the raw body,
// keyed with the stored hash hex>. Keying the HMAC with the hash means the
// server never needs the plaintext; the hash alone cannot be reversed into
// the secret a human configured, and rotating invalidates both forms.

export function hashCaptureSecret(secret: string): string {
  return crypto.createHash('sha256').update(secret).digest('hex');
}

export function generateCaptureSecret(): string {
  return `capsec_${crypto.randomBytes(24).toString('base64url')}`;
}

export function generatePublicKey(): string {
  return `cap_${crypto.randomBytes(18).toString('base64url')}`;
}

function timingSafeEqualHex(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

export function verifyCaptureSecret(
  secretHash: string,
  headers: { secret?: string | null; signature?: string | null },
  rawBody?: Buffer | string | null,
): boolean {
  if (headers.secret) {
    return timingSafeEqualHex(hashCaptureSecret(headers.secret), secretHash);
  }
  if (headers.signature && rawBody != null) {
    const provided = headers.signature.replace(/^sha256=/i, '').trim().toLowerCase();
    const expected = crypto.createHmac('sha256', secretHash).update(rawBody).digest('hex');
    return timingSafeEqualHex(provided, expected);
  }
  return false;
}

// ── Capture sources ──────────────────────────────────────────────────────────

export interface CaptureSourceRow {
  id: string;
  workspaceId: string;
  kind: string;
  label: string;
  publicKey: string;
  secretHash: string | null;
  enabled: boolean;
  tag: string | null;
  createTask: boolean;
  taskDueHours: number;
  allowedOriginsJson: string;
  slug: string | null;
  timezone: string;
  bookingTitle: string | null;
  bookingDescription: string | null;
  hoursJson: string;
  durationsJson: string;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** Public shape for the settings API — secretHash never leaves the server. */
export function serializeCaptureSource(s: CaptureSourceRow) {
  const { secretHash, ...rest } = s;
  return {
    ...rest,
    hasSecret: !!secretHash,
    allowedOrigins: parseAllowedOrigins(s.allowedOriginsJson),
    hours: parseBookingHours(s.hoursJson),
    durations: parseBookingDurations(s.durationsJson),
  };
}

export function parseAllowedOrigins(json: string | null | undefined): string[] {
  try {
    const raw = JSON.parse(json || '[]');
    return Array.isArray(raw) ? raw.filter((o: any) => typeof o === 'string' && o) : [];
  } catch {
    return [];
  }
}

export function slugifyLabel(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
}

async function uniqueBookingSlug(base: string): Promise<string> {
  const root = slugifyLabel(base) || 'book';
  let slug = root;
  for (let i = 0; i < 20; i++) {
    const existing = await db.captureSource.findUnique({ where: { slug }, select: { id: true } });
    if (!existing) return slug;
    slug = `${root}-${crypto.randomBytes(3).toString('hex')}`;
  }
  return `${root}-${crypto.randomBytes(6).toString('hex')}`;
}

export async function createCaptureSource(
  workspaceId: string,
  input: {
    kind?: string;
    label?: string;
    tag?: string | null;
    createTask?: boolean;
    taskDueHours?: number;
    timezone?: string;
    bookingTitle?: string | null;
    bookingDescription?: string | null;
    slug?: string | null;
    isDefault?: boolean;
    /** Appointment-type templates (Phase 6): durations/hours at create. */
    durations?: number[];
    hours?: { days: number[]; startHour: number; endHour: number };
  },
): Promise<CaptureSourceRow> {
  const kind = (CAPTURE_KINDS as readonly string[]).includes(input.kind || '') ? input.kind! : 'form';
  const label = cleanString(input.label, 80) || defaultLabelForKind(kind);
  const slug = kind === 'booking'
    ? await uniqueBookingSlug(input.slug || label)
    : null;
  return db.captureSource.create({
    data: {
      workspaceId,
      kind,
      label,
      publicKey: generatePublicKey(),
      tag: cleanString(input.tag, 60),
      createTask: input.createTask !== false,
      taskDueHours: clampTaskDueHours(input.taskDueHours),
      timezone: isValidTimezone(input.timezone) ? input.timezone! : DEFAULT_BOOKING_TIMEZONE,
      bookingTitle: cleanString(input.bookingTitle, 120),
      bookingDescription: cleanString(input.bookingDescription, 500),
      ...(Array.isArray(input.durations) && input.durations.length
        ? { durationsJson: JSON.stringify(parseBookingDurations(JSON.stringify(input.durations))) }
        : {}),
      ...(input.hours && typeof input.hours === 'object'
        ? { hoursJson: JSON.stringify(parseBookingHours(JSON.stringify(input.hours))) }
        : {}),
      slug,
      isDefault: !!input.isDefault,
    },
  });
}

function defaultLabelForKind(kind: string): string {
  switch (kind) {
    case 'booking': return 'Booking link';
    case 'widget': return 'Website chat';
    case 'qr': return 'QR code';
    case 'manual': return 'Manual';
    default: return 'Website form';
  }
}

export function clampTaskDueHours(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 24;
  return Math.min(24 * 30, Math.max(1, Math.round(n)));
}

/**
 * Every workspace gets a default form source (real public key for the
 * webhook URL — the old Settings page showed the workspace id, and a
 * placeholder before that loaded) and a default booking source (stable
 * slug) the first time the Lead Capture Kit is opened. Idempotent.
 */
export async function ensureDefaultCaptureSources(workspaceId: string): Promise<CaptureSourceRow[]> {
  const existing = await db.captureSource.findMany({
    where: { workspaceId },
    orderBy: { createdAt: 'asc' },
  });
  const out = [...existing];
  if (!existing.some((s: any) => s.kind === 'form' && s.isDefault)) {
    out.push(await createCaptureSource(workspaceId, { kind: 'form', label: 'Website form', isDefault: true }));
  }
  if (!existing.some((s: any) => s.kind === 'booking' && s.isDefault)) {
    const ws = await db.workspace.findUnique({ where: { id: workspaceId }, select: { name: true } });
    out.push(await createCaptureSource(workspaceId, {
      kind: 'booking',
      label: 'Booking link',
      slug: ws?.name || 'book',
      isDefault: true,
    }));
  }
  return out;
}

export async function rotateCaptureSecret(workspaceId: string, sourceId: string): Promise<string | null> {
  const source = await db.captureSource.findFirst({ where: { id: sourceId, workspaceId } });
  if (!source) return null;
  const secret = generateCaptureSecret();
  await db.captureSource.update({ where: { id: source.id }, data: { secretHash: hashCaptureSecret(secret) } });
  return secret;
}

export async function clearCaptureSecret(workspaceId: string, sourceId: string): Promise<boolean> {
  const source = await db.captureSource.findFirst({ where: { id: sourceId, workspaceId } });
  if (!source) return false;
  await db.captureSource.update({ where: { id: source.id }, data: { secretHash: null } });
  return true;
}

// ── The spine ────────────────────────────────────────────────────────────────

export interface CaptureLeadInput {
  workspaceId: string;
  source?: CaptureSourceRow | null;
  kind: CaptureKind;
  firstName?: unknown;
  lastName?: unknown;
  name?: unknown;
  email?: unknown;
  phone?: unknown;
  /** Extra tag beyond the source's tag. */
  tag?: string | null;
  utm?: Record<string, unknown> | null;
  referrer?: string | null;
  metadata?: Record<string, unknown> | null;
  /**
   * Overrides the identity used for dedupe (e.g. booking: email+start time,
   * widget: conversation id) so distinct actions by the same person are not
   * collapsed into one duplicate.
   */
  dedupeScope?: string | null;
  /** Skip the follow-up task even when the source asks for one. */
  skipTask?: boolean;
  taskTitle?: string;
  now?: Date;
}

export interface CaptureLeadResult {
  status: 'accepted' | 'duplicate';
  contact: any;
  event: any;
  task: any | null;
  isNewContact: boolean;
}

function identityKeyFor(workspaceId: string, sourceId: string | null, kind: string, email: string | null, phone: string | null, scope?: string | null): string {
  const identity = scope || email || phone || 'anonymous';
  // Phase 6: workspace-scoped — a source-less capture in one workspace
  // must never dedupe against another workspace's identical lead.
  return `${workspaceId}:${sourceId || kind}:${identity}`;
}

async function resolveOrCreateContact(
  workspaceId: string,
  fields: { firstName: string; lastName: string; email: string | null; phone: string | null },
  sourceLabel: string,
  tags: string[],
): Promise<{ contact: any; isNew: boolean }> {
  let contact: any = null;
  if (fields.email) {
    contact = await db.contact.findFirst({
      where: { workspaceId, email: { equals: fields.email, mode: 'insensitive' } },
    });
  }
  if (!contact && fields.phone) {
    const digits = fields.phone.replace(/\D/g, '');
    contact = await db.contact.findFirst({
      where: { workspaceId, phone: { in: [fields.phone, digits, `+${digits}`] } },
    });
  }

  if (!contact) {
    const created = await db.contact.create({
      data: {
        workspaceId,
        firstName: fields.firstName || 'Unknown',
        lastName: fields.lastName || '',
        email: fields.email,
        phone: fields.phone,
        source: sourceLabel,
        tagsJson: JSON.stringify(tags),
      },
    });
    return { contact: created, isNew: true };
  }

  // Fill blanks only — a capture must never overwrite what the business
  // already knows about a person. Tags merge; source keeps the original.
  const patch: Record<string, unknown> = {};
  if (!contact.firstName || contact.firstName === 'Unknown') {
    if (fields.firstName) patch.firstName = fields.firstName;
  }
  if (!contact.lastName && fields.lastName) patch.lastName = fields.lastName;
  if (!contact.email && fields.email) patch.email = fields.email;
  if (!contact.phone && fields.phone) patch.phone = fields.phone;
  if (!contact.source) patch.source = sourceLabel;
  let existingTags: string[] = [];
  try { existingTags = JSON.parse(contact.tagsJson || '[]'); } catch { existingTags = []; }
  const mergedTags = [...new Set([...existingTags, ...tags])];
  if (mergedTags.length !== existingTags.length) patch.tagsJson = JSON.stringify(mergedTags);

  if (Object.keys(patch).length > 0) {
    contact = await db.contact.update({ where: { id: contact.id }, data: patch });
  }
  return { contact, isNew: false };
}

export async function captureLead(input: CaptureLeadInput): Promise<CaptureLeadResult> {
  const now = input.now ?? new Date();
  const source = input.source ?? null;
  const email = normalizeEmail(input.email);
  const phone = normalizePhone(input.phone);
  const fromName = splitName(input.name);
  const firstName = cleanString(input.firstName, 80) || fromName.firstName;
  const lastName = cleanString(input.lastName, 80) || fromName.lastName;
  const sourceLabel = source?.label || defaultLabelForKind(input.kind);
  const tags = [...new Set([source?.tag, input.tag].filter((t): t is string => !!t))];
  const identityKey = identityKeyFor(input.workspaceId, source?.id ?? null, input.kind, email, phone, input.dedupeScope);
  const dedupeKey = `${identityKey}:${Math.floor(now.getTime() / DEDUPE_WINDOW_MS)}`;

  const utm = sanitizeUtm(input.utm);
  const eventBase = {
    workspaceId: input.workspaceId,
    captureSourceId: source?.id ?? null,
    kind: input.kind,
    identityKey,
    utmJson: utm ? JSON.stringify(utm) : null,
    referrer: cleanString(input.referrer, 500),
    metadataJson: input.metadata ? JSON.stringify(input.metadata).slice(0, 4000) : null,
  };

  // Duplicate inside the window: record the attempt, fire nothing.
  const prior = await db.captureEvent.findFirst({
    where: {
      workspaceId: input.workspaceId,
      identityKey,
      status: 'accepted',
      createdAt: { gte: new Date(now.getTime() - DEDUPE_WINDOW_MS) },
    },
    orderBy: { createdAt: 'desc' },
  });
  if (prior) {
    const event = await db.captureEvent.create({
      data: { ...eventBase, status: 'duplicate', contactId: prior.contactId, taskId: prior.taskId },
    });
    const contact = prior.contactId
      ? await db.contact.findUnique({ where: { id: prior.contactId } })
      : null;
    return { status: 'duplicate', contact, event, task: null, isNewContact: false };
  }

  const { contact, isNew } = await resolveOrCreateContact(
    input.workspaceId,
    { firstName, lastName, email, phone },
    sourceLabel,
    tags,
  );

  // Claim the dedupeKey before side effects: a concurrent identical
  // submission loses here and is recorded as a duplicate instead of
  // double-creating the task / double-firing triggers.
  let event: any;
  try {
    event = await db.captureEvent.create({
      data: { ...eventBase, status: 'accepted', dedupeKey, contactId: contact.id },
    });
  } catch (err: any) {
    if (err?.code === 'P2002') {
      const dup = await db.captureEvent.create({
        data: { ...eventBase, status: 'duplicate', contactId: contact.id },
      });
      return { status: 'duplicate', contact, event: dup, task: null, isNewContact: false };
    }
    throw err;
  }

  // Follow-up task, assigned to the workspace owner, due per source config
  // (default +24h). Idempotent: only the accepted event creates one, and an
  // already-open capture follow-up for this contact is reused.
  let task: any = null;
  const wantTask = !input.skipTask && (source ? source.createTask : true);
  if (wantTask) {
    const title = input.taskTitle || `Follow up with ${[contact.firstName, contact.lastName].filter(Boolean).join(' ') || email || phone || 'new lead'}`;
    task = await db.task.findFirst({
      where: { workspaceId: input.workspaceId, contactId: contact.id, title, status: 'pending' },
    });
    if (!task) {
      const ws = await db.workspace.findUnique({
        where: { id: input.workspaceId },
        select: { ownerId: true },
      });
      task = await db.task.create({
        data: {
          workspaceId: input.workspaceId,
          contactId: contact.id,
          title,
          description: `New lead captured via ${sourceLabel}. Reach out while it's fresh.`,
          type: 'follow_up',
          priority: 'high',
          status: 'pending',
          assigneeId: ws?.ownerId ?? null,
          dueDate: new Date(now.getTime() + clampTaskDueHours(source?.taskDueHours ?? 24) * 60 * 60 * 1000),
        },
      });
    }
    await db.captureEvent.update({ where: { id: event.id }, data: { taskId: task.id } });
    event = { ...event, taskId: task.id };
  }

  // Owner notification through the producers service (Slice F): honours
  // the new-contact preference, dedupes per capture event, broadcasts SSE.
  await notify(input.workspaceId, {
    key: 'new_contact',
    type: 'new_lead',
    title: `New lead from ${sourceLabel}`,
    body: `${[contact.firstName, contact.lastName].filter(Boolean).join(' ') || email || phone || 'A new contact'} was captured via ${sourceLabel}.`,
    link: `/crm/contacts/${contact.id}`,
    dedupeKey: `new_lead:${event.id}`,
  });

  // Triggers only for an accepted, non-duplicate capture. contact.created
  // only when the contact is actually new; form.submitted only for forms.
  if (isNew) {
    emitTrigger(input.workspaceId, 'contact.created', {
      contactId: contact.id,
      email: contact.email,
      source: sourceLabel,
      captureKind: input.kind,
      captureSourceId: source?.id ?? null,
    }).catch(() => {});
  }
  if (input.kind === 'form' || input.kind === 'qr') {
    emitTrigger(input.workspaceId, 'form.submitted', {
      contactId: contact.id,
      captureSourceId: source?.id ?? null,
      source: sourceLabel,
    }).catch(() => {});
  }

  return { status: 'accepted', contact, event, task, isNewContact: isNew };
}

/** Record a spam attempt (honeypot) — analytics only, no contact/task/trigger. */
export async function recordSpamCapture(input: {
  workspaceId: string;
  source?: CaptureSourceRow | null;
  kind: CaptureKind;
  email?: unknown;
  referrer?: string | null;
}): Promise<void> {
  const email = normalizeEmail(input.email);
  await db.captureEvent.create({
    data: {
      workspaceId: input.workspaceId,
      captureSourceId: input.source?.id ?? null,
      kind: input.kind,
      status: 'spam',
      identityKey: identityKeyFor(input.workspaceId, input.source?.id ?? null, input.kind, email, null),
      referrer: cleanString(input.referrer, 500),
    },
  }).catch(() => {});
}

export function sanitizeUtm(raw: Record<string, unknown> | null | undefined): Record<string, string> | null {
  if (!raw || typeof raw !== 'object') return null;
  const out: Record<string, string> = {};
  for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content']) {
    const v = cleanString((raw as any)[key], 200);
    if (v) out[key] = v;
  }
  return Object.keys(out).length ? out : null;
}

// ── Analytics ────────────────────────────────────────────────────────────────

export interface CaptureAnalytics {
  totals: { accepted: number; duplicate: number; spam: number; booked: number };
  bySource: { captureSourceId: string | null; label: string; kind: string; accepted: number; duplicate: number; spam: number; booked: number }[];
  byKind: { kind: string; accepted: number; duplicate: number; spam: number }[];
}

export async function captureAnalytics(workspaceId: string, sinceDays = 30): Promise<CaptureAnalytics> {
  const since = new Date(Date.now() - Math.min(365, Math.max(1, sinceDays)) * 24 * 60 * 60 * 1000);
  const [grouped, sources, booked, bookedBySource] = await Promise.all([
    db.captureEvent.groupBy({
      by: ['captureSourceId', 'kind', 'status'],
      where: { workspaceId, createdAt: { gte: since } },
      _count: { _all: true },
    }),
    db.captureSource.findMany({ where: { workspaceId }, select: { id: true, label: true, kind: true } }),
    db.appointment.count({
      where: { workspaceId, captureEventId: { not: null }, createdAt: { gte: since }, status: { notIn: ['cancelled'] } },
    }),
    // Booked per source counts real appointments, not accepted booking
    // captures (a conflicted double-book still captures the lead).
    db.appointment.groupBy({
      by: ['captureSourceId'],
      where: { workspaceId, captureSourceId: { not: null }, createdAt: { gte: since }, status: { notIn: ['cancelled'] } },
      _count: { _all: true },
    }),
  ]);
  const labelById = new Map(sources.map((s: any) => [s.id, s]));
  const totals = { accepted: 0, duplicate: 0, spam: 0, booked };
  const bySourceMap = new Map<string, CaptureAnalytics['bySource'][number]>();
  const byKindMap = new Map<string, CaptureAnalytics['byKind'][number]>();

  for (const row of grouped as any[]) {
    const count = row._count._all as number;
    const status = row.status as 'accepted' | 'duplicate' | 'spam';
    if (status in totals) (totals as any)[status] += count;

    const srcKey = row.captureSourceId || `kind:${row.kind}`;
    if (!bySourceMap.has(srcKey)) {
      const src = row.captureSourceId ? labelById.get(row.captureSourceId) : null;
      bySourceMap.set(srcKey, {
        captureSourceId: row.captureSourceId ?? null,
        label: src?.label || defaultLabelForKind(row.kind),
        kind: src?.kind || row.kind,
        accepted: 0, duplicate: 0, spam: 0, booked: 0,
      });
    }
    const bucket = bySourceMap.get(srcKey)!;
    if (status in bucket) (bucket as any)[status] += count;

    if (!byKindMap.has(row.kind)) byKindMap.set(row.kind, { kind: row.kind, accepted: 0, duplicate: 0, spam: 0 });
    const kindBucket = byKindMap.get(row.kind)!;
    if (status in kindBucket) (kindBucket as any)[status] += count;
  }

  for (const row of bookedBySource as any[]) {
    const bucket = bySourceMap.get(row.captureSourceId);
    if (bucket) bucket.booked = row._count._all;
  }

  return {
    totals,
    bySource: [...bySourceMap.values()].sort((a, b) => b.accepted - a.accepted),
    byKind: [...byKindMap.values()].sort((a, b) => b.accepted - a.accepted),
  };
}

export { DEFAULT_BOOKING_DURATIONS, DEFAULT_BOOKING_HOURS, DEFAULT_BOOKING_TIMEZONE };
