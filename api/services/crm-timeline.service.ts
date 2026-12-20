/**
 * CRM timeline (Phase 2 Slice 4) — one normalized, deduped history per
 * contact / company / opportunity, merged from every store that already
 * links to the record: contact/company events, opportunity logs, generic
 * Activity rows, conversations + inbox threads, appointments, deals,
 * automation enrollments, campaign/email events, tasks, feedback, capture
 * events, and AI-assistant-created events (ContactEvent metadata).
 *
 * Dedupe hazards handled here (verified in code):
 * - Campaign/automation send writes EmailEvent(SENT) + ContactEvent(email)
 *   (+ CampaignRecipient.sentAt) for one send → the ContactEvent (richest:
 *   subject + body) wins, the twins are dropped.
 * - Campaign open/click/reply writes EmailEvent + CampaignRecipient stamps
 *   → EmailEvent wins.
 * - Opportunity creation writes OpportunityActivityLog(created) and, via the
 *   CRM route, ContactEvent(deal_created) → one item wins.
 * - Assistant task creation writes Task + ContactEvent(task, metadata.taskId)
 *   → the Task wins.
 *
 * The entity is always workspace-scoped first: a record in another
 * workspace reads as null (route → 404), never as data.
 */
import { db } from '../../infrastructure/database/client.js';

export interface TimelineItem {
  id: string;
  kind: string;
  occurredAt: string;
  title: string;
  body: string | null;
  actor: string | null;
  source: string;
  href: string | null;
}

export interface TimelineOptions {
  kind?: string; // single kind or comma-separated list
  cursor?: string;
  limit?: number;
}

export interface TimelinePage {
  items: TimelineItem[];
  nextCursor: string | null;
}

const SOURCE_CAP = 500;
const DEDUPE_WINDOW_MS = 10 * 60 * 1000;

function parseMeta(v: unknown): Record<string, any> {
  if (!v) return {};
  if (typeof v === 'object') return v as Record<string, any>;
  try {
    const p = JSON.parse(String(v));
    return p && typeof p === 'object' ? p : {};
  } catch {
    return {};
  }
}

function iso(d: Date | string | null | undefined): string {
  return d instanceof Date ? d.toISOString() : new Date(d as any).toISOString();
}

function kindForEventType(type: string): string {
  const t = String(type || '').toLowerCase();
  if (['note', 'internal_comment', 'internal'].includes(t)) return 'note';
  if (t.startsWith('email')) return 'email';
  if (t === 'sms' || t.startsWith('sms')) return 'sms';
  if (t.includes('call')) return 'call';
  if (t.includes('appointment') || t.includes('meeting')) return 'appointment';
  if (t.includes('deal') || t.includes('opportunity')) return 'opportunity';
  if (t.includes('task')) return 'task';
  if (t.includes('campaign')) return 'campaign';
  if (t.includes('automation') || t.includes('sequence')) return 'automation';
  if (t.includes('estimate')) return 'estimate';
  if (t.includes('invoice') || t.includes('payment')) return 'invoice';
  if (t === 'job' || t.includes('job_')) return 'job';
  if (t.includes('feedback')) return 'feedback';
  if (t.includes('capture') || t.includes('form')) return 'capture';
  return 'activity';
}

function actorFromMeta(meta: Record<string, any>): string | null {
  if (meta.createdByAssistant || meta.source === 'assistant') return 'AI Assistant';
  if (typeof meta.createdForUserName === 'string' && meta.createdForUserName) return meta.createdForUserName;
  if (typeof meta.userName === 'string' && meta.userName) return meta.userName;
  return null;
}

interface RawItem extends TimelineItem {
  _meta?: Record<string, any>;
  _refId?: string; // e.g. campaignId / dealId for dedupe matching
}

function strip(items: RawItem[]): TimelineItem[] {
  return items.map(({ _meta, _refId, ...rest }) => rest);
}

function encodeCursor(item: TimelineItem): string {
  return Buffer.from(JSON.stringify({ t: item.occurredAt, id: item.id }), 'utf8').toString('base64url');
}

function decodeCursor(cursor?: string): { t: string; id: string } | null {
  if (!cursor) return null;
  try {
    const p = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (typeof p?.t === 'string' && typeof p?.id === 'string') return p;
  } catch { /* invalid cursor → first page */ }
  return null;
}

function paginate(items: RawItem[], opts: TimelineOptions): TimelinePage {
  const kinds = opts.kind ? opts.kind.split(',').map((k) => k.trim()).filter(Boolean) : null;
  let filtered = kinds && kinds.length ? items.filter((i) => kinds.includes(i.kind)) : items;
  filtered = [...filtered].sort((a, b) =>
    a.occurredAt === b.occurredAt ? (a.id < b.id ? 1 : -1) : a.occurredAt < b.occurredAt ? 1 : -1,
  );
  const cur = decodeCursor(opts.cursor);
  if (cur) {
    filtered = filtered.filter(
      (i) => i.occurredAt < cur.t || (i.occurredAt === cur.t && i.id < cur.id),
    );
  }
  const limit = Math.min(200, Math.max(1, opts.limit || 50));
  const page = filtered.slice(0, limit);
  return {
    items: strip(page),
    nextCursor: filtered.length > limit && page.length ? encodeCursor(page[page.length - 1]) : null,
  };
}

const within = (a: string, b: string) => Math.abs(new Date(a).getTime() - new Date(b).getTime()) <= DEDUPE_WINDOW_MS;

// ── Source collectors ─────────────────────────────────────────────────────────

async function contactEventItems(contactIds: string[]): Promise<RawItem[]> {
  if (!contactIds.length) return [];
  const rows = await db.contactEvent.findMany({
    where: { contactId: { in: contactIds } },
    orderBy: { createdAt: 'desc' },
    take: SOURCE_CAP,
  });
  return rows.map((e: any) => {
    const meta = parseMeta(e.metadataJson);
    return {
      id: `contact-event:${e.id}`,
      kind: kindForEventType(e.type),
      occurredAt: iso(e.createdAt),
      title: e.title || 'Activity',
      body: e.content ?? null,
      actor: actorFromMeta(meta),
      source: 'contact_event',
      href: `/crm/contacts/${e.contactId}`,
      _meta: { ...meta, _type: e.type, _contactId: e.contactId },
      _refId: meta.campaignId || meta.taskId || undefined,
    };
  });
}

async function companyEventItems(companyId: string): Promise<RawItem[]> {
  const rows = await db.companyEvent.findMany({
    where: { companyId },
    orderBy: { createdAt: 'desc' },
    take: SOURCE_CAP,
  });
  return rows.map((e: any) => {
    const meta = parseMeta(e.metadataJson);
    return {
      id: `company-event:${e.id}`,
      kind: kindForEventType(e.type),
      occurredAt: iso(e.createdAt),
      title: e.title || 'Activity',
      body: e.content ?? null,
      actor: actorFromMeta(meta),
      source: 'company_event',
      href: `/crm/companies/${companyId}`,
      _meta: { ...meta, _type: e.type },
    };
  });
}

async function opportunityLogItems(dealIds: string[], workspaceId: string): Promise<RawItem[]> {
  if (!dealIds.length) return [];
  const rows = await db.opportunityActivityLog.findMany({
    where: { workspaceId, dealId: { in: dealIds } },
    orderBy: { createdAt: 'desc' },
    take: SOURCE_CAP,
  });
  return rows.map((e: any) => {
    const meta = parseMeta(e.metadataJson);
    const kind = ['created', 'stage_change', 'won_lost', 'field_edit', 'owner_reassigned', 'tags_changed', 'line_item', 'file'].includes(e.type)
      ? 'opportunity'
      : kindForEventType(e.type);
    return {
      id: `opportunity-log:${e.id}`,
      kind,
      occurredAt: iso(e.createdAt),
      title: e.title || 'Opportunity activity',
      body: e.description ?? null,
      actor: e.userName || actorFromMeta(meta),
      source: 'opportunity_log',
      href: `/crm/opportunities/${e.dealId}`,
      _meta: { ...meta, _type: e.type, _dealId: e.dealId },
      _refId: e.dealId,
    };
  });
}

async function activityItems(where: any): Promise<RawItem[]> {
  const rows = await db.activity.findMany({ where, orderBy: { createdAt: 'desc' }, take: SOURCE_CAP });
  return rows.map((a: any) => ({
    id: `activity:${a.id}`,
    kind: kindForEventType(a.type),
    occurredAt: iso(a.createdAt),
    title: a.title || 'Activity',
    body: a.notes ?? null,
    actor: null,
    source: 'activity',
    href: a.dealId
      ? `/crm/opportunities/${a.dealId}`
      : a.contactId
        ? `/crm/contacts/${a.contactId}`
        : a.companyId
          ? `/crm/companies/${a.companyId}`
          : null,
    _meta: { _type: a.type },
  }));
}

async function conversationItems(contactIds: string[], workspaceId: string): Promise<RawItem[]> {
  if (!contactIds.length) return [];
  const convos = await db.conversation.findMany({
    where: { workspaceId, contactId: { in: contactIds } },
    select: { id: true, channel: true, subject: true, contactId: true },
    take: SOURCE_CAP,
  });
  if (!convos.length) return [];
  const byId = new Map(convos.map((c: any) => [c.id, c]));
  const msgs = await db.conversationMessage.findMany({
    where: { conversationId: { in: convos.map((c: any) => c.id) } },
    orderBy: { createdAt: 'desc' },
    take: SOURCE_CAP,
  });
  return msgs.map((m: any) => {
    const convo = byId.get(m.conversationId);
    const channel = m.channel || convo?.channel || 'message';
    return {
      id: `conversation-message:${m.id}`,
      kind: channel === 'email' ? 'email' : channel === 'sms' ? 'sms' : 'message',
      occurredAt: iso(m.createdAt),
      title: `${m.direction === 'inbound' ? 'Received' : 'Sent'} ${channel}${convo?.subject ? `: ${convo.subject}` : ''}`,
      body: m.body ?? null,
      actor: m.direction === 'inbound' ? 'Contact' : null,
      source: 'conversation',
      href: '/conversations',
      _meta: { _contactId: convo?.contactId },
    };
  });
}

async function inboxItems(contactIds: string[], workspaceId: string): Promise<RawItem[]> {
  if (!contactIds.length) return [];
  const convos = await db.inboxConversation.findMany({
    where: { workspaceId, crmContactId: { in: contactIds } },
    select: { id: true, subject: true, crmContactId: true },
    take: SOURCE_CAP,
  });
  if (!convos.length) return [];
  const byId = new Map(convos.map((c: any) => [c.id, c]));
  const msgs = await db.inboxMessage.findMany({
    where: { workspaceId, conversationId: { in: convos.map((c: any) => c.id) } },
    orderBy: { createdAt: 'desc' },
    take: SOURCE_CAP,
  });
  return msgs.map((m: any) => {
    const convo = byId.get(m.conversationId);
    const inbound = m.senderType === 'contact' || m.senderType === 'visitor' || m.senderType === 'customer';
    return {
      id: `inbox-message:${m.id}`,
      kind: m.private ? 'note' : 'message',
      occurredAt: iso(m.createdAt),
      title: m.private
        ? 'Internal note (inbox)'
        : `${inbound ? 'Received message' : 'Sent message'}${convo?.subject ? `: ${convo.subject}` : ''}`,
      body: m.content ?? null,
      actor: inbound ? 'Contact' : null,
      source: 'inbox',
      href: '/conversations',
      _meta: { _contactId: convo?.crmContactId },
    };
  });
}

// Slice D: appointments link to contact, deal, and/or company, so the
// timeline queries by whichever canonical relation the page is about.
async function appointmentItems(where: any): Promise<RawItem[]> {
  const rows = await db.appointment.findMany({
    where,
    orderBy: { startTime: 'desc' },
    take: SOURCE_CAP,
    include: { deal: { select: { id: true, title: true } }, company: { select: { id: true, name: true } } },
  });
  return rows.map((a: any) => ({
    id: `appointment:${a.id}`,
    kind: 'appointment',
    occurredAt: iso(a.startTime),
    title: `Appointment: ${a.title} (${a.status})`,
    body: [a.description || a.location || null, a.deal?.title ? `Opportunity: ${a.deal.title}` : null, a.company?.name ? `Company: ${a.company.name}` : null].filter(Boolean).join(' · ') || null,
    actor: null,
    source: 'appointment',
    href: '/business/calendar',
    _meta: { _contactId: a.contactId },
  }));
}

async function documentItems(where: any): Promise<RawItem[]> {
  const rows = await db.crmDocument.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: SOURCE_CAP,
    select: { id: true, title: true, contactId: true, companyId: true, dealId: true, createdAt: true, updatedAt: true },
  });
  return rows.map((d: any) => ({
    id: `document:${d.id}`,
    kind: 'document',
    occurredAt: iso(d.createdAt),
    title: `Document: ${d.title}`,
    body: null,
    actor: null,
    source: 'document',
    href: '/crm/documents',
    _refId: d.id,
  }));
}

async function dealItems(deals: any[]): Promise<RawItem[]> {
  return deals.map((d: any) => ({
    id: `deal:${d.id}`,
    kind: 'opportunity',
    occurredAt: iso(d.createdAt),
    title: `Opportunity created: ${d.title}`,
    body: [
      d.pipelineStage?.name ? `Stage: ${d.pipelineStage.name}` : null,
      d.amount ? `Value: $${Number(d.amount).toLocaleString()}` : null,
      d.status ? `Status: ${d.status}` : null,
    ].filter(Boolean).join(' · ') || null,
    actor: null,
    source: 'deal',
    href: `/crm/opportunities/${d.id}`,
    _meta: { _type: 'created', _dealId: d.id, _title: d.title },
    _refId: d.id,
  }));
}

async function taskItems(where: any): Promise<RawItem[]> {
  const rows = await db.task.findMany({ where, orderBy: { createdAt: 'desc' }, take: SOURCE_CAP });
  return rows.map((t: any) => ({
    id: `task:${t.id}`,
    kind: 'task',
    occurredAt: iso(t.createdAt),
    title: `Task: ${t.title} (${t.status})`,
    body: [
      t.description || null,
      t.dueDate ? `Due ${iso(t.dueDate).slice(0, 10)}` : null,
    ].filter(Boolean).join(' · ') || null,
    actor: null,
    source: 'task',
    href: t.dealId
      ? `/crm/opportunities/${t.dealId}`
      : t.contactId
        ? `/crm/contacts/${t.contactId}`
        : t.companyId
          ? `/crm/companies/${t.companyId}`
          : '/crm/tasks',
    _refId: t.id,
  }));
}

async function enrollmentItems(contactIds: string[], workspaceId: string): Promise<RawItem[]> {
  if (!contactIds.length) return [];
  const rows = await db.automationEnrollment.findMany({
    where: { workspaceId, contactId: { in: contactIds } },
    include: { automation: { select: { name: true } } },
    orderBy: { enrolledAt: 'desc' },
    take: SOURCE_CAP,
  });
  const items: RawItem[] = [];
  for (const e of rows as any[]) {
    items.push({
      id: `enrollment:${e.id}:enrolled`,
      kind: 'automation',
      occurredAt: iso(e.enrolledAt),
      title: `Enrolled in automation: ${e.automation?.name || 'Automation'}`,
      body: e.lastError ? `Last error: ${e.lastError}` : null,
      actor: null,
      source: 'automation_enrollment',
      href: '/automations',
      _meta: { _contactId: e.contactId },
    });
    if (e.exitedAt) {
      items.push({
        id: `enrollment:${e.id}:exited`,
        kind: 'automation',
        occurredAt: iso(e.exitedAt),
        title: `Exited automation: ${e.automation?.name || 'Automation'}${e.exitReason ? ` (${String(e.exitReason).toLowerCase()})` : ''}`,
        body: null,
        actor: null,
        source: 'automation_enrollment',
        href: '/automations',
        _meta: { _contactId: e.contactId },
      });
    }
  }
  return items;
}

const EMAIL_EVENT_TITLES: Record<string, string> = {
  SENT: 'Email sent',
  DELIVERED: 'Email delivered',
  DELIVERY_DELAYED: 'Email delivery delayed',
  OPENED: 'Email opened',
  CLICKED: 'Email link clicked',
  BOUNCED: 'Email bounced',
  COMPLAINED: 'Email marked as spam',
  UNSUBSCRIBED: 'Unsubscribed from email',
  REPLIED: 'Replied to email',
};

async function emailEventItems(contactIds: string[], workspaceId: string): Promise<RawItem[]> {
  if (!contactIds.length) return [];
  const rows = await db.emailEvent.findMany({
    where: { workspaceId, contactId: { in: contactIds } },
    orderBy: { occurredAt: 'desc' },
    take: SOURCE_CAP,
  });
  return rows.map((e: any) => {
    const meta = parseMeta(e.metadata);
    return {
      id: `email-event:${e.id}`,
      kind: 'email',
      occurredAt: iso(e.occurredAt),
      title: `${EMAIL_EVENT_TITLES[e.eventType] || `Email ${String(e.eventType).toLowerCase()}`}${meta.subject ? `: ${meta.subject}` : ''}`,
      body: e.linkUrl || null,
      actor: ['OPENED', 'CLICKED', 'REPLIED', 'UNSUBSCRIBED', 'COMPLAINED'].includes(e.eventType) ? 'Contact' : null,
      source: 'email_event',
      href: e.campaignId ? `/email-marketing/campaigns/${e.campaignId}` : null,
      _meta: { ...meta, _type: e.eventType, _campaignId: e.campaignId, _enrollmentId: e.automationEnrollmentId, _contactId: e.contactId },
      _refId: e.campaignId || undefined,
    };
  });
}

async function campaignRecipientItems(contactIds: string[]): Promise<RawItem[]> {
  if (!contactIds.length) return [];
  const rows = await db.campaignRecipient.findMany({
    where: { contactId: { in: contactIds } },
    include: { campaign: { select: { id: true, name: true, subject: true, workspaceId: true } } },
    orderBy: { sentAt: 'desc' },
    take: SOURCE_CAP,
  });
  const items: RawItem[] = [];
  const stamps: Array<[string, string]> = [
    ['sentAt', 'Campaign email sent'],
    ['openedAt', 'Campaign email opened'],
    ['clickedAt', 'Campaign email link clicked'],
    ['repliedAt', 'Replied to campaign email'],
    ['unsubscribedAt', 'Unsubscribed from campaign email'],
  ];
  for (const r of rows as any[]) {
    for (const [field, label] of stamps) {
      if (!r[field]) continue;
      items.push({
        id: `campaign-recipient:${r.id}:${field}`,
        kind: 'campaign',
        occurredAt: iso(r[field]),
        title: `${label}: ${r.campaign?.subject || r.campaign?.name || 'Campaign'}`,
        body: r.campaign?.name || null,
        actor: field === 'sentAt' ? null : 'Contact',
        source: 'campaign_recipient',
        href: r.campaign?.id ? `/email-marketing/campaigns/${r.campaign.id}` : null,
        _meta: { _type: field, _campaignId: r.campaignId, _contactId: r.contactId },
        _refId: r.campaignId,
      });
    }
  }
  return items;
}

async function feedbackItems(where: any): Promise<RawItem[]> {
  const rows = await db.feedbackItem.findMany({ where, orderBy: { createdAt: 'desc' }, take: SOURCE_CAP });
  return rows.map((f: any) => ({
    id: `feedback:${f.id}`,
    kind: 'feedback',
    occurredAt: iso(f.createdAt),
    title: `Feedback (${f.kind}, ${f.status})${f.source === 'discord' ? ' via Discord' : ''}`,
    body: f.body ?? null,
    actor: null,
    source: 'feedback',
    href: f.contactId ? `/crm/contacts/${f.contactId}` : f.companyId ? `/crm/companies/${f.companyId}` : null,
  }));
}

async function captureItems(contactIds: string[], workspaceId: string): Promise<RawItem[]> {
  if (!contactIds.length) return [];
  const rows = await db.captureEvent.findMany({
    where: { workspaceId, contactId: { in: contactIds } },
    include: { captureSource: { select: { label: true } } },
    orderBy: { createdAt: 'desc' },
    take: SOURCE_CAP,
  });
  return rows.map((c: any) => ({
    id: `capture:${c.id}`,
    kind: 'capture',
    occurredAt: iso(c.createdAt),
    title: `Captured via ${c.kind}${c.captureSource?.label ? `: ${c.captureSource.label}` : ''} (${c.status})`,
    body: c.referrer || null,
    actor: 'Contact',
    source: 'capture_event',
    href: c.contactId ? `/crm/contacts/${c.contactId}` : null,
    _meta: { _contactId: c.contactId },
  }));
}

// ── Dedupe ────────────────────────────────────────────────────────────────────

function dedupe(items: RawItem[]): RawItem[] {
  const contactEvents = items.filter((i) => i.source === 'contact_event');
  const emailContactEvents = contactEvents.filter((i) => i.kind === 'email');
  const emailEvents = items.filter((i) => i.source === 'email_event');
  const dealCreatedLogs = items.filter((i) => i.source === 'opportunity_log' && i._meta?._type === 'created');
  const taskIds = new Set(items.filter((i) => i.source === 'task').map((i) => i._refId));
  const dealTitles = items.filter((i) => i.source === 'deal').map((i) => String(i._meta?._title || ''));

  return items.filter((item) => {
    // Assistant task twin: ContactEvent(task, metadata.taskId) vs the Task row.
    if (item.source === 'contact_event' && item._meta?.taskId && taskIds.has(item._meta.taskId)) return false;

    // Deal-created twin: ContactEvent(deal_created) vs deal/log rows.
    if (item.source === 'contact_event' && item._meta?._type === 'deal_created') {
      const body = item.body || '';
      if (dealTitles.some((t) => t && body.includes(t))) return false;
      if (dealCreatedLogs.some((l) => within(l.occurredAt, item.occurredAt))) return false;
    }

    // Synthetic deal-created vs OpportunityActivityLog(created) for same deal.
    if (item.source === 'deal' && dealCreatedLogs.some((l) => l._refId === item._refId)) return false;

    // EmailEvent(SENT) twin of a ContactEvent(email) from the same send.
    if (item.source === 'email_event' && item._meta?._type === 'SENT') {
      const twin = emailContactEvents.some((ce) => {
        if (ce._meta?._contactId !== item._meta?._contactId) return false;
        if (!within(ce.occurredAt, item.occurredAt)) return false;
        if (item._meta?._campaignId && ce._meta?.campaignId === item._meta._campaignId) return true;
        if (item._meta?.automationId && ce._meta?.automationId === item._meta.automationId) return true;
        const subject = item._meta?.subject;
        if (subject && (ce.title.includes(subject) || ce._meta?.subject === subject)) return true;
        return false;
      });
      if (twin) return false;
    }

    // CampaignRecipient stamps twin EmailEvent / ContactEvent for the campaign.
    if (item.source === 'campaign_recipient') {
      const campaignId = item._meta?._campaignId;
      const field = item._meta?._type;
      if (field === 'sentAt') {
        if (emailContactEvents.some((ce) => ce._meta?.campaignId === campaignId && within(ce.occurredAt, item.occurredAt))) return false;
        if (emailEvents.some((ee) => ee._meta?._type === 'SENT' && ee._meta?._campaignId === campaignId && within(ee.occurredAt, item.occurredAt))) return false;
      } else {
        const typeMap: Record<string, string> = { openedAt: 'OPENED', clickedAt: 'CLICKED', repliedAt: 'REPLIED', unsubscribedAt: 'UNSUBSCRIBED' };
        if (emailEvents.some((ee) => ee._meta?._type === typeMap[field] && ee._meta?._campaignId === campaignId && within(ee.occurredAt, item.occurredAt))) return false;
      }
    }
    return true;
  });
}

// ── Public timelines ──────────────────────────────────────────────────────────

export async function getContactTimeline(contactId: string, workspaceId: string, opts: TimelineOptions = {}): Promise<TimelinePage | null> {
  const contact = await db.contact.findFirst({ where: { id: contactId, workspaceId }, select: { id: true } });
  if (!contact) return null;
  const deals = await db.deal.findMany({
    where: { workspaceId, contactId },
    include: { pipelineStage: { select: { name: true } } },
    orderBy: { createdAt: 'desc' },
    take: SOURCE_CAP,
  });
  const dealIds = deals.map((d: any) => d.id);
  const groups = await Promise.all([
    contactEventItems([contactId]),
    opportunityLogItems(dealIds, workspaceId),
    activityItems({ workspaceId, OR: [{ contactId }, ...(dealIds.length ? [{ dealId: { in: dealIds } }] : [])] }),
    conversationItems([contactId], workspaceId),
    inboxItems([contactId], workspaceId),
    appointmentItems({ workspaceId, OR: [{ contactId }, ...(dealIds.length ? [{ dealId: { in: dealIds } }] : [])] }),
    documentItems({ workspaceId, OR: [{ contactId }, ...(dealIds.length ? [{ dealId: { in: dealIds } }] : [])] }),
    dealItems(deals),
    taskItems({ workspaceId, OR: [{ contactId }, ...(dealIds.length ? [{ dealId: { in: dealIds } }] : [])] }),
    enrollmentItems([contactId], workspaceId),
    emailEventItems([contactId], workspaceId),
    campaignRecipientItems([contactId]),
    feedbackItems({ workspaceId, contactId }),
    captureItems([contactId], workspaceId),
  ]);
  return paginate(dedupe(groups.flat()), opts);
}

export async function getCompanyTimeline(companyId: string, workspaceId: string, opts: TimelineOptions = {}): Promise<TimelinePage | null> {
  const company = await db.company.findFirst({ where: { id: companyId, workspaceId }, select: { id: true } });
  if (!company) return null;
  const [contacts, deals] = await Promise.all([
    db.contact.findMany({ where: { workspaceId, companyId }, select: { id: true }, take: SOURCE_CAP }),
    db.deal.findMany({
      where: { workspaceId, companyId },
      include: { pipelineStage: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: SOURCE_CAP,
    }),
  ]);
  const contactIds = contacts.map((c: any) => c.id);
  const dealIds = deals.map((d: any) => d.id);
  const groups = await Promise.all([
    companyEventItems(companyId),
    contactEventItems(contactIds),
    opportunityLogItems(dealIds, workspaceId),
    activityItems({
      workspaceId,
      OR: [
        { companyId },
        ...(contactIds.length ? [{ contactId: { in: contactIds } }] : []),
        ...(dealIds.length ? [{ dealId: { in: dealIds } }] : []),
      ],
    }),
    conversationItems(contactIds, workspaceId),
    inboxItems(contactIds, workspaceId),
    appointmentItems({
      workspaceId,
      OR: [
        { companyId },
        ...(contactIds.length ? [{ contactId: { in: contactIds } }] : []),
        ...(dealIds.length ? [{ dealId: { in: dealIds } }] : []),
      ],
    }),
    documentItems({
      workspaceId,
      OR: [
        { companyId },
        ...(contactIds.length ? [{ contactId: { in: contactIds } }] : []),
        ...(dealIds.length ? [{ dealId: { in: dealIds } }] : []),
      ],
    }),
    dealItems(deals),
    taskItems({
      workspaceId,
      OR: [
        { companyId },
        ...(contactIds.length ? [{ contactId: { in: contactIds } }] : []),
        ...(dealIds.length ? [{ dealId: { in: dealIds } }] : []),
      ],
    }),
    enrollmentItems(contactIds, workspaceId),
    emailEventItems(contactIds, workspaceId),
    campaignRecipientItems(contactIds),
    feedbackItems({ workspaceId, OR: [{ companyId }, ...(contactIds.length ? [{ contactId: { in: contactIds } }] : [])] }),
    captureItems(contactIds, workspaceId),
  ]);
  return paginate(dedupe(groups.flat()), opts);
}

export async function getOpportunityTimeline(dealId: string, workspaceId: string, opts: TimelineOptions = {}): Promise<TimelinePage | null> {
  const deal = await db.deal.findFirst({
    where: { id: dealId, workspaceId },
    include: { pipelineStage: { select: { name: true } } },
  });
  if (!deal) return null;
  const contactIds = deal.contactId ? [deal.contactId] : [];
  const groups = await Promise.all([
    opportunityLogItems([dealId], workspaceId),
    activityItems({ workspaceId, dealId }),
    taskItems({ workspaceId, dealId }),
    dealItems([deal]),
    // The linked contact's journey is part of the opportunity story.
    contactEventItems(contactIds),
    conversationItems(contactIds, workspaceId),
    inboxItems(contactIds, workspaceId),
    appointmentItems({ workspaceId, OR: [{ dealId }, ...(contactIds.length ? [{ contactId: { in: contactIds } }] : [])] }),
    documentItems({ workspaceId, dealId }),
    enrollmentItems(contactIds, workspaceId),
    emailEventItems(contactIds, workspaceId),
    campaignRecipientItems(contactIds),
    captureItems(contactIds, workspaceId),
  ]);
  return paginate(dedupe(groups.flat()), opts);
}
