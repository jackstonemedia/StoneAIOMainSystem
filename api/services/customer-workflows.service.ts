/**
 * Customer workflows — Unified Phase 5 (gap-only).
 *
 * The service-business money/work loop that did not exist: estimate
 * (from a deal's line items) → Gmail send → public approval link →
 * job lifecycle → customer invoice → paid/overdue → receipt.
 *
 * Reuse, not rebuild: deals/line items (opportunities.service),
 * CrmDocument (each estimate/invoice gets a canonical document),
 * OpportunityActivityLog + ContactEvent (timeline sources),
 * notify() (Slice F), emitTrigger outbox (Slice E), Gmail send +
 * DND guard (Slice C), hashed public tokens (access-link pattern).
 *
 * Customer invoicing is distinct from the Stone subscription:
 * Stripe customer/invoice ids here belong to the workspace's
 * customer, never Workspace.stripeCustomerId. PAYMENT ROUTING
 * (2026-12-23): customer money settles on the workspace's OWN Stripe
 * Connect account (direct charges, { stripeAccount } on every call)
 * and pays out to the business. Until Connect onboarding is complete
 * (charges + payouts enabled) NO Stripe invoice is created anywhere —
 * the invoice sends via Gmail with a public status page, no pay link,
 * and an honest warning. There is no platform-account fallback:
 * Stone must never be merchant of record for a tenant's revenue.
 * Without a connected Gmail, sends fail honestly (422), record draft.
 *
 * Sales decoupling (2026-12-23, Step 5A/5B-list): no record needs a
 * deal. Estimates/invoices/jobs create from a contact, a company, a
 * deal, an estimate/job, or standalone with line items; every supplied
 * association id is workspace-validated (cross-workspace = 404).
 * List APIs accept search/status/sort/direction/page/limit and return
 * an envelope {items,total,page,limit,totalPages,totals} — except the
 * legacy deal-panel call (only dealId/contactId, +status for jobs),
 * which keeps returning the plain array it always has.
 */
import crypto from 'crypto';
import { db } from '../../infrastructure/database/client.js';
import { emitTrigger } from './trigger-emitter.service.js';
import { notify } from './notifications/producers.service.js';
import { sendGmailMessage } from './channels/gmail.service.js';
import { assertEmailRecipientNotDnd, ContactDndError } from './contact-guard.service.js';
import { getWorkspaceConfig } from './workspace-config.service.js';
import {
  getPlatformStripe,
  getPaymentRouting,
  applicationFeeCents,
  type PaymentRouting,
} from './billing/connect.js';

// Prisma client in this VM predates these models; rows are plain records.
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const prisma = db as unknown as Record<string, Row>;

export class CustomerWorkflowError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const notFound = (what: string) =>
  new CustomerWorkflowError(404, 'NOT_FOUND', `${what} not found in this workspace.`);

export interface LineItemInput {
  name: string;
  description?: string | null;
  quantity?: number;
  unitPriceCents?: number;
  /** Dollars, accepted for deal-line-item parity; cents win when both set. */
  unitPrice?: number;
}

export interface LineItemSnapshot {
  name: string;
  description: string | null;
  quantity: number;
  unitPriceCents: number;
  subtotalCents: number;
}

export function snapshotLineItems(items: LineItemInput[]): LineItemSnapshot[] {
  return items.map((i) => {
    const quantity = i.quantity ?? 1;
    const unitPriceCents =
      i.unitPriceCents ?? Math.round((i.unitPrice ?? 0) * 100);
    return {
      name: i.name,
      description: i.description ?? null,
      quantity,
      unitPriceCents,
      subtotalCents: Math.round(quantity * unitPriceCents),
    };
  });
}

export function totalsFor(items: LineItemSnapshot[], taxRateBps = 0) {
  const subtotalCents = items.reduce((sum, i) => sum + i.subtotalCents, 0);
  const taxCents = Math.round((subtotalCents * taxRateBps) / 10_000);
  return { subtotalCents, taxCents, totalCents: subtotalCents + taxCents };
}

export function formatMoney(cents: number, currency = 'USD'): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100);
  } catch {
    return `${currency} ${(cents / 100).toFixed(2)}`;
  }
}

function publicBaseUrl(): string {
  return (process.env.PUBLIC_APP_URL || process.env.VITE_APP_URL || 'http://localhost:5173').replace(/\/+$/, '');
}

function newPublicToken(): { raw: string; hash: string } {
  const raw = `cw_${crypto.randomBytes(32).toString('base64url')}`;
  return { raw, hash: crypto.createHash('sha256').update(raw).digest('hex') };
}

export function hashPublicToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

/** Customer display names from joined relations (list columns). */
function customerNames(row: Row) {
  const contactName = row.contact
    ? `${row.contact.firstName ?? ''} ${row.contact.lastName ?? ''}`.trim() || null
    : null;
  const companyName = row.company?.name ?? null;
  return {
    contactName,
    companyName,
    customerName: contactName || companyName || null,
    dealTitle: row.deal?.title ?? null,
  };
}

/** Strip token hashes + raw relation rows; derive overdue/expired. */
export function presentEstimate(row: Row, now = new Date()): Row {
  if (!row) return row;
  const { publicTokenHash: _h, contact: _c, company: _co, deal: _d, ...rest } = row;
  const expired =
    rest.status === 'sent' && rest.expiresAt && new Date(rest.expiresAt) < now;
  return {
    ...rest,
    ...customerNames(row),
    lineItems: safeParse(rest.lineItemsJson, []),
    displayStatus: expired ? 'expired' : rest.status,
  };
}

export function presentInvoice(row: Row, now = new Date(), routing?: PaymentRouting): Row {
  if (!row) return row;
  const { publicTokenHash: _h, contact: _c, company: _co, deal: _d, ...rest } = row;
  const overdue =
    rest.status === 'sent' && rest.dueDate && new Date(rest.dueDate) < now;
  // A pay link is only ever surfaced for an invoice that lives on the
  // workspace's connected account. Legacy platform-account invoices
  // (stripeInvoiceId without stripeAccountId) have theirs suppressed.
  const payLinkSafe = Boolean(rest.stripeAccountId && rest.hostedInvoiceUrl);
  return {
    ...rest,
    ...customerNames(row),
    hostedInvoiceUrl: payLinkSafe ? rest.hostedInvoiceUrl : null,
    invoicePdfUrl: payLinkSafe ? (rest.invoicePdfUrl ?? null) : null,
    lineItems: safeParse(rest.lineItemsJson, []),
    displayStatus: overdue ? 'overdue' : rest.status,
    paymentConfigured: routing?.paymentConfigured ?? false,
    paymentRouting: routing?.state ?? null,
  };
}

export function presentJob(row: Row): Row {
  if (!row) return row;
  const { contact: _c, company: _co, deal: _d, ...rest } = row;
  return { ...rest, ...customerNames(row), assigneeIds: safeParse(row.assigneeIdsJson, []) };
}

function safeParse<T>(json: unknown, fallback: T): T {
  if (typeof json !== 'string') return fallback;
  try { return JSON.parse(json); } catch { return fallback; }
}

// ── Shared helpers ───────────────────────────────────────────────────────────

async function getDeal(workspaceId: string, dealId: string) {
  const deal = await prisma.deal.findFirst({
    where: { id: dealId, workspaceId },
    include: { contact: true, company: true, lineItems: { orderBy: { createdAt: 'asc' } } },
  });
  if (!deal) throw notFound('Deal');
  return deal;
}

async function validateOptional(
  model: string,
  workspaceId: string,
  id: string | null | undefined,
  what: string,
) {
  if (!id) return null;
  const row = await prisma[model].findFirst({ where: { id, workspaceId } });
  if (!row) throw notFound(what);
  return row;
}

async function validateAssignees(workspaceId: string, assigneeIds: string[]) {
  if (!assigneeIds.length) return;
  const ws = await prisma.workspace.findUnique({ where: { id: workspaceId } });
  const members = await prisma.workspaceMember.findMany({ where: { workspaceId } });
  const allowed = new Set<string>([
    ...(ws?.ownerId ? [ws.ownerId] : []),
    ...members.map((m: Row) => m.userId),
  ]);
  const bad = assigneeIds.filter((id) => !allowed.has(id));
  if (bad.length) {
    throw new CustomerWorkflowError(400, 'INVALID_ASSIGNEE', 'An assignee is not a member of this workspace.');
  }
}


/**
 * Resolve the customer for a create-from-anywhere call. Explicit
 * contact/company win over deal-derived ones; a contact's company
 * fills an unset company. Every resulting id is workspace-validated,
 * so a cross-workspace association 404s instead of leaking.
 */
async function resolveCustomer(
  workspaceId: string,
  input: { deal?: Row | null; contactId?: string | null; companyId?: string | null },
) {
  const contactId = input.contactId ?? input.deal?.contactId ?? null;
  const contact = contactId
    ? await validateOptional('contact', workspaceId, contactId, 'Contact')
    : null;
  const companyId = input.companyId ?? input.deal?.companyId ?? contact?.companyId ?? null;
  const company = companyId
    ? await validateOptional('company', workspaceId, companyId, 'Company')
    : null;
  return { contact, company, contactId, companyId };
}

function customerLabel(contact: Row | null, company: Row | null): string | null {
  if (contact) return `${contact.firstName ?? ''} ${contact.lastName ?? ''}`.trim() || null;
  return company?.name ?? null;
}

/** Explicit currency > source currency > workspace default > USD. */
async function resolveCurrency(
  workspaceId: string,
  explicit?: string | null,
  source?: string | null,
): Promise<string> {
  if (explicit) {
    const code = explicit.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(code)) {
      throw new CustomerWorkflowError(400, 'INVALID_CURRENCY', 'Currency must be a 3-letter code like USD.');
    }
    return code;
  }
  if (source) return source;
  const config = await getWorkspaceConfig(workspaceId).catch(() => null);
  return config?.currency || 'USD';
}

// ── Sales list engine (search/filter/sort/totals/pagination) ────────────────

export interface SalesListQuery {
  dealId?: string;
  contactId?: string;
  companyId?: string;
  estimateId?: string;
  jobId?: string;
  status?: string;
  search?: string;
  sort?: string;
  direction?: string;
  page?: number | string;
  limit?: number | string;
  envelope?: boolean | string;
}

export interface SalesListEnvelope {
  items: Row[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  totals: Row;
}

const LIST_INCLUDE = { contact: true, company: true, deal: true };
const ENVELOPE_KEYS = ['companyId', 'estimateId', 'jobId', 'search', 'sort', 'direction', 'page', 'limit', 'envelope'] as const;

function invalidQuery(message: string) {
  return new CustomerWorkflowError(400, 'INVALID_QUERY', message);
}

function parseListQuery(
  filter: SalesListQuery,
  spec: { statuses: string[]; sorts: string[]; statusIsLegacy?: boolean },
) {
  const envelope =
    filter.envelope === true || filter.envelope === '1' || filter.envelope === 'true' ||
    ENVELOPE_KEYS.some((k) => filter[k] !== undefined && filter[k] !== '') ||
    (filter.status !== undefined && filter.status !== '' && !spec.statusIsLegacy);
  if (filter.status && !spec.statuses.includes(filter.status)) {
    throw invalidQuery(`status must be one of: ${spec.statuses.join(', ')}.`);
  }
  const sort = filter.sort || 'createdAt';
  if (!spec.sorts.includes(sort)) {
    throw invalidQuery(`sort must be one of: ${spec.sorts.join(', ')}.`);
  }
  const direction = filter.direction || (sort === 'createdAt' ? 'desc' : 'asc');
  if (direction !== 'asc' && direction !== 'desc') {
    throw invalidQuery('direction must be asc or desc.');
  }
  const page = filter.page === undefined ? 1 : Number(filter.page);
  const limit = filter.limit === undefined ? 50 : Number(filter.limit);
  if (!Number.isInteger(page) || page < 1) throw invalidQuery('page must be a positive integer.');
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    throw invalidQuery('limit must be an integer between 1 and 200.');
  }
  return {
    envelope,
    sort,
    direction: direction as 'asc' | 'desc',
    page,
    limit,
    status: filter.status || undefined,
    search: filter.search?.trim().toLowerCase() || undefined,
  };
}

function sortValue(row: Row, key: string): number | string | null {
  const v = row[key];
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'string' && /At$|Date$|Start$|End$/.test(key)) {
    const t = Date.parse(v);
    return Number.isNaN(t) ? v : t;
  }
  return v as number | string;
}

/** Filter (derived status + search), sort, paginate presented rows. */
function applyListQuery(
  presented: Row[],
  q: ReturnType<typeof parseListQuery>,
  totalsForRows: (rows: Row[]) => Row,
): Row[] | SalesListEnvelope {
  let rows = presented;
  // Status filters match the DISPLAY status: an expired estimate is
  // under 'expired', not 'sent'; an overdue invoice under 'overdue'.
  if (q.status) rows = rows.filter((r) => (r.displayStatus ?? r.status) === q.status);
  if (q.search) {
    rows = rows.filter((r) =>
      [r.title, r.customerName, r.contactName, r.companyName, r.dealTitle, r.contactEmail]
        .some((v) => typeof v === 'string' && v.toLowerCase().includes(q.search as string)),
    );
  }
  const dir = q.direction === 'desc' ? -1 : 1;
  rows = [...rows].sort((a, b) => {
    const av = sortValue(a, q.sort);
    const bv = sortValue(b, q.sort);
    if (av === null && bv !== null) return 1; // nulls last either direction
    if (bv === null && av !== null) return -1;
    if (av !== null && bv !== null && av !== bv) {
      return (typeof av === 'string' ? av.localeCompare(String(bv)) : Number(av) - Number(bv)) * dir;
    }
    const byCreated = Number(sortValue(b, 'createdAt') ?? 0) - Number(sortValue(a, 'createdAt') ?? 0);
    return byCreated !== 0 ? byCreated : String(a.id).localeCompare(String(b.id));
  });
  if (!q.envelope) return rows;
  const total = rows.length;
  const start = (q.page - 1) * q.limit;
  return {
    items: rows.slice(start, start + q.limit),
    total,
    page: q.page,
    limit: q.limit,
    totalPages: Math.max(1, Math.ceil(total / q.limit)),
    totals: totalsForRows(rows),
  };
}

/** contactEmail rides along only so search can match it; never returned. */
function stripSearchFields(result: Row[] | SalesListEnvelope): Row[] | SalesListEnvelope {
  const rows = Array.isArray(result) ? result : result.items;
  for (const r of rows) delete r.contactEmail;
  return result;
}

function associationWhere(
  workspaceId: string,
  filter: SalesListQuery,
  extra: Array<'estimateId' | 'jobId'> = [],
) {
  return {
    workspaceId,
    ...(filter.dealId ? { dealId: filter.dealId } : {}),
    ...(filter.contactId ? { contactId: filter.contactId } : {}),
    ...(filter.companyId ? { companyId: filter.companyId } : {}),
    ...(extra.includes('estimateId') && filter.estimateId ? { estimateId: filter.estimateId } : {}),
    ...(extra.includes('jobId') && filter.jobId ? { jobId: filter.jobId } : {}),
  };
}

/** Timeline/history: deal activity log + contact event (existing sources). */
async function recordHistory(input: {
  workspaceId: string;
  dealId?: string | null;
  contactId?: string | null;
  type: string;
  title: string;
  description?: string;
  userId?: string | null;
  metadata?: Record<string, unknown>;
}) {
  try {
    if (input.dealId) {
      await prisma.opportunityActivityLog.create({
        data: {
          workspaceId: input.workspaceId,
          dealId: input.dealId,
          type: input.type,
          title: input.title,
          description: input.description ?? null,
          userId: input.userId ?? null,
          metadataJson: input.metadata ? JSON.stringify(input.metadata) : null,
        },
      });
    }
    if (input.contactId) {
      await prisma.contactEvent.create({
        data: {
          contactId: input.contactId,
          type: input.type,
          title: input.title,
          content: input.description ?? null,
          metadataJson: input.metadata ? JSON.stringify(input.metadata) : null,
        },
      });
    }
  } catch (err) {
    console.error('[CustomerWorkflows] history write failed (non-fatal):', err);
  }
}

function documentBody(title: string, items: LineItemSnapshot[], totalCents: number, currency: string, notes?: string | null) {
  const lines = items.map(
    (i) => `- ${i.name} × ${i.quantity} @ ${formatMoney(i.unitPriceCents, currency)} = ${formatMoney(i.subtotalCents, currency)}`,
  );
  return [title, '', ...lines, '', `Total: ${formatMoney(totalCents, currency)}`, ...(notes ? ['', notes] : [])].join('\n');
}

async function createCanonicalDocument(input: {
  workspaceId: string;
  contactId?: string | null;
  companyId?: string | null;
  dealId?: string | null;
  title: string;
  content: string;
  createdBy?: string | null;
}) {
  const doc = await prisma.crmDocument.create({
    data: {
      workspaceId: input.workspaceId,
      contactId: input.contactId ?? null,
      companyId: input.companyId ?? null,
      dealId: input.dealId ?? null,
      title: input.title,
      content: input.content,
      createdBy: input.createdBy ?? null,
    },
  });
  return doc.id as string;
}

async function lineItemsForDeal(deal: Row, custom?: LineItemInput[]): Promise<LineItemSnapshot[]> {
  if (custom?.length) return snapshotLineItems(custom);
  if (deal.lineItems?.length) {
    return snapshotLineItems(
      deal.lineItems.map((i: Row) => ({
        name: i.name,
        description: i.description,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
      })),
    );
  }
  if (deal.amount > 0) {
    return snapshotLineItems([{ name: deal.title, quantity: 1, unitPrice: deal.amount }]);
  }
  throw new CustomerWorkflowError(
    400,
    'NO_LINE_ITEMS',
    'This deal has no line items and no amount. Add line items to the deal (or pass lineItems) first.',
  );
}

async function gmailConnectionOrThrow(workspaceId: string) {
  const conn = await prisma.channelConnection.findFirst({
    where: { workspaceId, provider: 'gmail', isActive: true },
  });
  if (!conn) {
    throw new CustomerWorkflowError(
      422,
      'GMAIL_NOT_CONNECTED',
      'Connect Gmail in Settings before sending. Nothing was sent and the record is still a draft.',
    );
  }
  return conn;
}

async function sendCustomerEmail(input: {
  workspaceId: string;
  contact: Row;
  subject: string;
  body: string;
}) {
  const email = input.contact?.email;
  if (!email) {
    throw new CustomerWorkflowError(
      400,
      'NO_CONTACT_EMAIL',
      'Link a contact with an email address before sending.',
    );
  }
  try {
    await assertEmailRecipientNotDnd(input.workspaceId, { contact: input.contact, email });
  } catch (err) {
    if (err instanceof ContactDndError) {
      throw new CustomerWorkflowError(422, err.code, err.message);
    }
    throw err;
  }
  const conn = await gmailConnectionOrThrow(input.workspaceId);
  const config = await getWorkspaceConfig(input.workspaceId).catch(() => null);
  return sendGmailMessage(conn.id, email, input.subject, input.body, undefined, undefined, config?.senderName ?? undefined);
}

function lineItemsText(items: LineItemSnapshot[], currency: string): string {
  return items
    .map((i) => `• ${i.name} × ${i.quantity} — ${formatMoney(i.subtotalCents, currency)}`)
    .join('\n');
}

// ── Estimates ────────────────────────────────────────────────────────────────

export async function createEstimate(
  workspaceId: string,
  userId: string,
  input: {
    dealId?: string | null;
    contactId?: string | null;
    companyId?: string | null;
    title?: string;
    notes?: string | null;
    taxRateBps?: number;
    currency?: string | null;
    expiresAt?: string | null;
    lineItems?: LineItemInput[];
    amountCents?: number;
  },
) {
  const deal = input.dealId ? await getDeal(workspaceId, input.dealId) : null;
  const { contact, company, contactId, companyId } = await resolveCustomer(workspaceId, {
    deal, contactId: input.contactId, companyId: input.companyId,
  });
  let items: LineItemSnapshot[];
  if (input.lineItems?.length) items = snapshotLineItems(input.lineItems);
  else if (input.amountCents) {
    items = snapshotLineItems([{ name: input.title?.trim() || deal?.title || 'Services', unitPriceCents: input.amountCents }]);
  } else if (deal) items = await lineItemsForDeal(deal);
  else {
    throw new CustomerWorkflowError(
      400, 'NO_LINE_ITEMS',
      'Add line items (or amountCents) — an estimate without a deal has nothing to copy amounts from.',
    );
  }
  const taxRateBps = input.taxRateBps ?? 0;
  const totals = totalsFor(items, taxRateBps);
  const label = deal?.title || customerLabel(contact, company);
  const title = input.title?.trim() || (label ? `Estimate — ${label}` : 'Estimate');
  const currency = await resolveCurrency(workspaceId, input.currency, deal?.currency);
  const documentId = await createCanonicalDocument({
    workspaceId, contactId, companyId, dealId: deal?.id ?? null,
    title,
    content: documentBody(title, items, totals.totalCents, currency, input.notes),
    createdBy: userId,
  });
  const row = await prisma.estimate.create({
    data: {
      workspaceId,
      dealId: deal?.id ?? null,
      contactId,
      companyId,
      documentId,
      title,
      status: 'draft',
      currency,
      lineItemsJson: JSON.stringify(items),
      ...totals,
      taxRateBps,
      notes: input.notes ?? null,
      expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
      createdBy: userId,
    },
  });
  await recordHistory({
    workspaceId, dealId: deal?.id ?? null, contactId,
    type: 'estimate', title: `Estimate created: ${title}`,
    description: `Total ${formatMoney(totals.totalCents, currency)} (draft)`,
    userId, metadata: { estimateId: row.id },
  });
  return presentEstimate({ ...row, contact, company, deal });
}

export async function listEstimates(
  workspaceId: string,
  filter: SalesListQuery = {},
): Promise<Row[] | SalesListEnvelope> {
  const q = parseListQuery(filter, {
    statuses: ['draft', 'sent', 'approved', 'declined', 'expired'],
    sorts: ['createdAt', 'updatedAt', 'totalCents', 'expiresAt', 'title'],
  });
  const rows = await prisma.estimate.findMany({
    where: associationWhere(workspaceId, filter),
    include: LIST_INCLUDE,
    orderBy: { createdAt: 'desc' },
  });
  const now = new Date();
  const presented = rows.map((r: Row) => ({
    ...presentEstimate(r, now),
    contactEmail: r.contact?.email ?? null,
  }));
  return stripSearchFields(applyListQuery(presented, q, (filtered) => ({
    count: filtered.length,
    totalCents: filtered.reduce((sum, r) => sum + (r.totalCents || 0), 0),
    awaitingCents: filtered
      .filter((r) => r.displayStatus === 'sent')
      .reduce((sum, r) => sum + (r.totalCents || 0), 0),
    awaitingCount: filtered.filter((r) => r.displayStatus === 'sent').length,
    approvedCents: filtered
      .filter((r) => r.status === 'approved')
      .reduce((sum, r) => sum + (r.totalCents || 0), 0),
    currencies: [...new Set(filtered.map((r) => r.currency || 'USD'))],
  })));
}

async function getEstimate(workspaceId: string, id: string) {
  const row = await prisma.estimate.findFirst({
    where: { id, workspaceId },
    include: { contact: true, company: true, deal: true },
  });
  if (!row) throw notFound('Estimate');
  return row;
}

/** Draft-only edit (Sales screens): sent/decided estimates are locked. */
export async function updateEstimate(
  workspaceId: string,
  userId: string,
  id: string,
  input: {
    contactId?: string | null; companyId?: string | null; title?: string;
    notes?: string | null; taxRateBps?: number; expiresAt?: string | null;
    lineItems?: LineItemInput[];
  },
) {
  const estimate = await getEstimate(workspaceId, id);
  if (estimate.status !== 'draft') {
    throw new CustomerWorkflowError(409, 'NOT_DRAFT', 'Only a draft estimate can be edited. Duplicate it to make changes.');
  }
  const { contact, company, contactId, companyId } = await resolveCustomer(workspaceId, {
    contactId: input.contactId !== undefined ? input.contactId : estimate.contactId,
    companyId: input.companyId !== undefined ? input.companyId : estimate.companyId,
  });
  const items = input.lineItems?.length
    ? snapshotLineItems(input.lineItems)
    : (safeParse(estimate.lineItemsJson, []) as LineItemSnapshot[]);
  if (!items.length) throw new CustomerWorkflowError(400, 'NO_LINE_ITEMS', 'Add at least one line item.');
  const taxRateBps = input.taxRateBps ?? estimate.taxRateBps ?? 0;
  const totals = totalsFor(items, taxRateBps);
  const title = input.title?.trim() || estimate.title;
  const row = await prisma.estimate.update({
    where: { id: estimate.id },
    data: {
      contactId, companyId, title,
      notes: input.notes !== undefined ? input.notes : estimate.notes,
      expiresAt: input.expiresAt !== undefined ? (input.expiresAt ? new Date(input.expiresAt) : null) : estimate.expiresAt,
      lineItemsJson: JSON.stringify(items), ...totals, taxRateBps,
    },
    include: LIST_INCLUDE,
  });
  await recordHistory({
    workspaceId, dealId: row.dealId, contactId: row.contactId, type: 'estimate',
    title: `Estimate updated: ${title}`,
    description: `Total ${formatMoney(totals.totalCents, row.currency)} (draft)`,
    userId, metadata: { estimateId: row.id },
  });
  return presentEstimate({ ...row, contact, company });
}

export async function deleteEstimate(workspaceId: string, id: string) {
  const estimate = await getEstimate(workspaceId, id);
  if (estimate.status !== 'draft') {
    throw new CustomerWorkflowError(409, 'NOT_DRAFT', 'Only a draft estimate can be deleted.');
  }
  await prisma.estimate.delete({ where: { id: estimate.id } });
  return { deleted: true, id: estimate.id };
}

export async function sendEstimate(workspaceId: string, userId: string, id: string) {
  const estimate = await getEstimate(workspaceId, id);
  if (estimate.status === 'approved' || estimate.status === 'declined') {
    throw new CustomerWorkflowError(409, 'ALREADY_DECIDED', `This estimate was already ${estimate.status}; create a new estimate to send again.`);
  }
  const token = newPublicToken();
  const link = `${publicBaseUrl()}/estimate/${token.raw}`;
  const config = await getWorkspaceConfig(workspaceId).catch(() => null);
  const business = config?.businessName || 'Stone AIO';
  const items = safeParse(estimate.lineItemsJson, []) as LineItemSnapshot[];
  await sendCustomerEmail({
    workspaceId,
    contact: estimate.contact,
    subject: `${estimate.title} from ${business}`,
    body: [
      `Hi ${estimate.contact?.firstName || 'there'},`,
      '',
      `Here is your estimate from ${business}:`,
      '',
      lineItemsText(items, estimate.currency),
      '',
      `Total: ${formatMoney(estimate.totalCents, estimate.currency)}`,
      ...(estimate.notes ? ['', estimate.notes] : []),
      '',
      `Review and approve or decline here: ${link}`,
      ...(estimate.expiresAt ? [`This estimate expires ${new Date(estimate.expiresAt).toLocaleDateString('en-US')}.`] : []),
    ].join('\n'),
  });
  const row = await prisma.estimate.update({
    where: { id: estimate.id },
    data: { status: 'sent', sentAt: new Date(), publicTokenHash: token.hash },
  });
  await recordHistory({
    workspaceId, dealId: estimate.dealId, contactId: estimate.contactId,
    type: 'estimate', title: `Estimate sent: ${estimate.title}`,
    description: `Sent via Gmail for approval. Total ${formatMoney(estimate.totalCents, estimate.currency)}.`,
    userId, metadata: { estimateId: estimate.id },
  });
  await emitTrigger(workspaceId, 'estimate.sent', { estimateId: estimate.id, dealId: estimate.dealId, contactId: estimate.contactId, totalCents: estimate.totalCents, currency: estimate.currency });
  return { estimate: presentEstimate(row), approvalLink: link };
}

export async function getPublicEstimate(rawToken: string) {
  if (!rawToken || rawToken.length < 16 || rawToken.length > 200) throw notFound('Estimate link');
  const row = await prisma.estimate.findFirst({
    where: { publicTokenHash: hashPublicToken(rawToken) },
    include: { contact: true },
  });
  if (!row) throw notFound('Estimate link');
  const ws = await prisma.workspace.findUnique({ where: { id: row.workspaceId } });
  const presented = presentEstimate(row);
  return {
    id: presented.id,
    title: presented.title,
    status: presented.displayStatus,
    currency: presented.currency,
    lineItems: presented.lineItems,
    subtotalCents: presented.subtotalCents,
    taxCents: presented.taxCents,
    totalCents: presented.totalCents,
    notes: presented.notes,
    expiresAt: presented.expiresAt,
    decidedAt: presented.decidedAt,
    businessName: ws?.name ?? null,
    contactName: row.contact ? `${row.contact.firstName} ${row.contact.lastName}`.trim() : null,
  };
}

export async function decidePublicEstimate(
  rawToken: string,
  decision: 'approved' | 'declined',
  input: { name?: string; note?: string },
) {
  if (!rawToken || rawToken.length < 16 || rawToken.length > 200) throw notFound('Estimate link');
  const estimate = await prisma.estimate.findFirst({
    where: { publicTokenHash: hashPublicToken(rawToken) },
    include: { deal: true },
  });
  if (!estimate) throw notFound('Estimate link');
  if (estimate.status === decision) {
    return { estimate: await getPublicEstimate(rawToken), alreadyDecided: true };
  }
  if (estimate.status === 'approved' || estimate.status === 'declined') {
    throw new CustomerWorkflowError(409, 'ALREADY_DECIDED', `This estimate was already ${estimate.status}. Contact the business if something changed.`);
  }
  if (estimate.status !== 'sent') {
    throw new CustomerWorkflowError(409, 'NOT_SENT', 'This estimate has not been sent for approval yet.');
  }
  if (estimate.expiresAt && new Date(estimate.expiresAt) < new Date()) {
    throw new CustomerWorkflowError(410, 'ESTIMATE_EXPIRED', 'This estimate has expired. Contact the business for an updated one.');
  }
  await prisma.estimate.update({
    where: { id: estimate.id },
    data: {
      status: decision,
      decidedAt: new Date(),
      decisionName: input.name?.trim() || null,
      decisionNote: input.note?.trim() || null,
    },
  });
  await recordHistory({
    workspaceId: estimate.workspaceId, dealId: estimate.dealId, contactId: estimate.contactId,
    type: 'estimate',
    title: `Estimate ${decision}: ${estimate.title}`,
    description: `${input.name?.trim() || 'Customer'} ${decision} the estimate (${formatMoney(estimate.totalCents, estimate.currency)}).${input.note ? ` Note: ${input.note}` : ''}`,
    metadata: { estimateId: estimate.id },
  });
  await notify(estimate.workspaceId, {
    type: 'estimate_decision',
    title: `Estimate ${decision}: ${estimate.title}`,
    body: `${formatMoney(estimate.totalCents, estimate.currency)} — ${input.name?.trim() || 'customer'} ${decision} it.`,
    link: estimate.dealId ? `/crm/opportunities/${estimate.dealId}` : '/crm/opportunities',
    dedupeKey: `estimate_decision:${estimate.id}`,
  });
  if (decision === 'approved') {
    await emitTrigger(estimate.workspaceId, 'estimate.approved', { estimateId: estimate.id, dealId: estimate.dealId, contactId: estimate.contactId, totalCents: estimate.totalCents, currency: estimate.currency });
    // Approved work becomes a scheduled job so it cannot fall through
    // the cracks between sale and delivery.
    const existingJob = await prisma.serviceJob.findFirst({
      where: { workspaceId: estimate.workspaceId, estimateId: estimate.id },
    });
    if (!existingJob) {
      await createJob(estimate.workspaceId, 'system', {
        title: estimate.deal?.title || estimate.title,
        dealId: estimate.dealId,
        contactId: estimate.contactId,
        companyId: estimate.companyId,
        estimateId: estimate.id,
        notes: `Created automatically when the estimate was approved.`,
      });
    }
  } else {
    await emitTrigger(estimate.workspaceId, 'estimate.declined', { estimateId: estimate.id, dealId: estimate.dealId, contactId: estimate.contactId, totalCents: estimate.totalCents, currency: estimate.currency });
  }
  return { estimate: await getPublicEstimate(rawToken), alreadyDecided: false };
}

// ── Jobs ─────────────────────────────────────────────────────────────────────

const JOB_TRANSITIONS: Record<string, string[]> = {
  scheduled: ['in_progress', 'completed', 'cancelled'],
  in_progress: ['completed', 'cancelled'],
  completed: [],
  cancelled: ['scheduled'],
};

export async function createJob(
  workspaceId: string,
  userId: string,
  input: {
    title: string;
    dealId?: string | null;
    contactId?: string | null;
    companyId?: string | null;
    estimateId?: string | null;
    appointmentId?: string | null;
    scheduledStart?: string | null;
    scheduledEnd?: string | null;
    assigneeIds?: string[];
    notes?: string | null;
  },
) {
  const deal = input.dealId ? await getDeal(workspaceId, input.dealId) : null;
  const { contact, company, contactId, companyId } = await resolveCustomer(workspaceId, {
    deal, contactId: input.contactId, companyId: input.companyId,
  });
  await validateOptional('estimate', workspaceId, input.estimateId, 'Estimate');
  await validateOptional('appointment', workspaceId, input.appointmentId, 'Appointment');
  const assigneeIds = input.assigneeIds ?? [];
  await validateAssignees(workspaceId, assigneeIds);
  const row = await prisma.serviceJob.create({
    data: {
      workspaceId,
      dealId: deal?.id ?? null,
      contactId,
      companyId,
      estimateId: input.estimateId ?? null,
      appointmentId: input.appointmentId ?? null,
      title: input.title,
      status: 'scheduled',
      scheduledStart: input.scheduledStart ? new Date(input.scheduledStart) : null,
      scheduledEnd: input.scheduledEnd ? new Date(input.scheduledEnd) : null,
      assigneeIdsJson: JSON.stringify(assigneeIds),
      notes: input.notes ?? null,
      createdBy: userId,
    },
  });
  await recordHistory({
    workspaceId, dealId: row.dealId, contactId: row.contactId,
    type: 'job', title: `Job scheduled: ${row.title}`,
    userId, metadata: { jobId: row.id },
  });
  await emitTrigger(workspaceId, 'job.created', { jobId: row.id, dealId: row.dealId, contactId: row.contactId, title: row.title });
  return presentJob({ ...row, contact, company, deal });
}

export async function listJobs(
  workspaceId: string,
  filter: SalesListQuery = {},
): Promise<Row[] | SalesListEnvelope> {
  const q = parseListQuery(filter, {
    statuses: ['scheduled', 'in_progress', 'completed', 'cancelled'],
    sorts: ['createdAt', 'updatedAt', 'scheduledStart', 'title'],
    statusIsLegacy: true,
  });
  const rows = await prisma.serviceJob.findMany({
    where: associationWhere(workspaceId, filter, ['estimateId']),
    include: LIST_INCLUDE,
    orderBy: { createdAt: 'desc' },
  });
  const presented = rows.map((r: Row) => ({
    ...presentJob(r),
    contactEmail: r.contact?.email ?? null,
  }));
  const result = applyListQuery(presented, q, (filtered) => ({
    count: filtered.length,
    byStatus: Object.fromEntries(
      ['scheduled', 'in_progress', 'completed', 'cancelled'].map((st) => [
        st, filtered.filter((r) => r.status === st).length,
      ]),
    ),
  }));
  // Tasks/appointment join only for the rows actually returned.
  const pageRows = Array.isArray(result) ? result : result.items;
  for (const row of pageRows) {
    row.tasks = await prisma.task.findMany({
      where: { workspaceId, jobId: row.id },
      orderBy: { createdAt: 'asc' },
    });
    row.appointment = row.appointmentId
      ? await prisma.appointment.findFirst({ where: { id: row.appointmentId, workspaceId } })
      : null;
  }
  return stripSearchFields(result);
}

async function getJob(workspaceId: string, id: string) {
  const row = await prisma.serviceJob.findFirst({ where: { id, workspaceId } });
  if (!row) throw notFound('Job');
  return row;
}

export async function updateJobStatus(
  workspaceId: string,
  userId: string,
  id: string,
  input: { status: string; completionNotes?: string | null; assigneeIds?: string[]; appointmentId?: string | null; scheduledStart?: string | null; scheduledEnd?: string | null },
) {
  const job = await getJob(workspaceId, id);
  const previousStatus = job.status;
  const allowed = JOB_TRANSITIONS[job.status] ?? [];
  if (input.status !== job.status && !allowed.includes(input.status)) {
    throw new CustomerWorkflowError(409, 'INVALID_TRANSITION', `A ${job.status} job cannot move to ${input.status}.`);
  }
  if (input.assigneeIds) await validateAssignees(workspaceId, input.assigneeIds);
  if (input.appointmentId) await validateOptional('appointment', workspaceId, input.appointmentId, 'Appointment');
  const row = await prisma.serviceJob.update({
    where: { id: job.id },
    data: {
      status: input.status,
      ...(input.status === 'completed'
        ? { completedAt: new Date(), completionNotes: input.completionNotes ?? job.completionNotes ?? null }
        : {}),
      ...(input.assigneeIds ? { assigneeIdsJson: JSON.stringify(input.assigneeIds) } : {}),
      ...(input.appointmentId !== undefined ? { appointmentId: input.appointmentId } : {}),
      ...(input.scheduledStart !== undefined ? { scheduledStart: input.scheduledStart ? new Date(input.scheduledStart) : null } : {}),
      ...(input.scheduledEnd !== undefined ? { scheduledEnd: input.scheduledEnd ? new Date(input.scheduledEnd) : null } : {}),
    },
  });
  await recordHistory({
    workspaceId, dealId: job.dealId, contactId: job.contactId,
    type: 'job',
    title: input.status === 'completed' ? `Job completed: ${job.title}` : `Job ${input.status.replace('_', ' ')}: ${job.title}`,
    description: input.completionNotes ?? undefined,
    userId, metadata: { jobId: job.id },
  });
  if (input.status === 'completed' && previousStatus !== 'completed') {
    await notify(workspaceId, {
      type: 'job_completed',
      title: `Job completed: ${job.title}`,
      body: input.completionNotes ?? undefined,
      link: job.dealId ? `/crm/opportunities/${job.dealId}` : '/crm/tasks',
      dedupeKey: `job_completed:${job.id}`,
    });
    await emitTrigger(workspaceId, 'job.completed', { jobId: job.id, dealId: job.dealId, contactId: job.contactId, title: job.title });
  }
  return presentJob(row);
}

/** General job edit (Sales screens); status moves stay on updateJobStatus. */
export async function updateJob(
  workspaceId: string,
  userId: string,
  id: string,
  input: {
    title?: string; contactId?: string | null; companyId?: string | null;
    scheduledStart?: string | null; scheduledEnd?: string | null; notes?: string | null;
  },
) {
  const job = await getJob(workspaceId, id);
  const { contact, company, contactId, companyId } = await resolveCustomer(workspaceId, {
    contactId: input.contactId !== undefined ? input.contactId : job.contactId,
    companyId: input.companyId !== undefined ? input.companyId : job.companyId,
  });
  const row = await prisma.serviceJob.update({
    where: { id: job.id },
    data: {
      contactId, companyId,
      title: input.title?.trim() || job.title,
      scheduledStart: input.scheduledStart !== undefined ? (input.scheduledStart ? new Date(input.scheduledStart) : null) : job.scheduledStart,
      scheduledEnd: input.scheduledEnd !== undefined ? (input.scheduledEnd ? new Date(input.scheduledEnd) : null) : job.scheduledEnd,
      notes: input.notes !== undefined ? input.notes : job.notes,
    },
    include: LIST_INCLUDE,
  });
  await recordHistory({
    workspaceId, dealId: row.dealId, contactId: row.contactId, type: 'job',
    title: `Job updated: ${row.title}`, userId, metadata: { jobId: row.id },
  });
  return presentJob({ ...row, contact, company });
}

export async function createJobTask(
  workspaceId: string,
  userId: string,
  jobId: string,
  input: { title: string; description?: string | null; dueDate?: string | null; assigneeId?: string | null; priority?: string },
) {
  const job = await getJob(workspaceId, jobId);
  if (input.assigneeId) await validateAssignees(workspaceId, [input.assigneeId]);
  const task = await prisma.task.create({
    data: {
      workspaceId,
      jobId: job.id,
      dealId: job.dealId ?? null,
      contactId: job.contactId ?? null,
      companyId: job.companyId ?? null,
      appointmentId: job.appointmentId ?? null,
      title: input.title,
      description: input.description ?? null,
      dueDate: input.dueDate ? new Date(input.dueDate) : null,
      assigneeId: input.assigneeId ?? null,
      priority: input.priority ?? 'medium',
      status: 'pending',
    },
  });
  await emitTrigger(workspaceId, 'task.created', { taskId: task.id, jobId: job.id, dealId: job.dealId, contactId: job.contactId, title: task.title });
  return task;
}

// ── Customer invoices ────────────────────────────────────────────────────────

export async function createInvoice(
  workspaceId: string,
  userId: string,
  input: {
    dealId?: string | null;
    contactId?: string | null;
    companyId?: string | null;
    estimateId?: string | null;
    jobId?: string | null;
    title?: string;
    notes?: string | null;
    taxRateBps?: number;
    currency?: string | null;
    dueDate?: string | null;
    lineItems?: LineItemInput[];
    amountCents?: number;
  },
) {
  // Every supplied source/association is workspace-validated; none is
  // required. A deal is derived from the estimate/job only when that
  // record actually has one (estimates/jobs may be deal-less).
  const estimate = input.estimateId ? await getEstimate(workspaceId, input.estimateId) : null;
  const job = input.jobId ? await getJob(workspaceId, input.jobId) : null;
  const deal = input.dealId
    ? await getDeal(workspaceId, input.dealId)
    : estimate?.dealId
      ? await getDeal(workspaceId, estimate.dealId)
      : job?.dealId
        ? await getDeal(workspaceId, job.dealId)
        : null;
  const { contact, company, contactId, companyId } = await resolveCustomer(workspaceId, {
    deal,
    contactId: input.contactId ?? job?.contactId ?? estimate?.contactId ?? null,
    companyId: input.companyId ?? job?.companyId ?? estimate?.companyId ?? null,
  });

  let items: LineItemSnapshot[];
  if (input.lineItems?.length) items = snapshotLineItems(input.lineItems);
  else if (input.amountCents) {
    items = snapshotLineItems([{ name: input.title?.trim() || deal?.title || job?.title || 'Services', unitPriceCents: input.amountCents }]);
  } else if (estimate) items = safeParse(estimate.lineItemsJson, []);
  else if (deal) items = await lineItemsForDeal(deal);
  else {
    throw new CustomerWorkflowError(
      400, 'NO_LINE_ITEMS',
      'Add line items (or amountCents) — an invoice without a deal, estimate, or job has nothing to copy amounts from.',
    );
  }
  if (!items.length) {
    throw new CustomerWorkflowError(400, 'NO_LINE_ITEMS', 'This invoice has no line items; pass lineItems or amountCents.');
  }

  const taxRateBps = input.taxRateBps ?? estimate?.taxRateBps ?? 0;
  const totals = totalsFor(items, taxRateBps);
  const label = deal?.title || job?.title || customerLabel(contact, company);
  const title = input.title?.trim() || (label ? `Invoice — ${label}` : 'Invoice');
  const currency = await resolveCurrency(workspaceId, input.currency, estimate?.currency || deal?.currency);
  const documentId = await createCanonicalDocument({
    workspaceId, contactId, companyId, dealId: deal?.id ?? null,
    title, content: documentBody(title, items, totals.totalCents, currency, input.notes),
    createdBy: userId,
  });
  const row = await prisma.customerInvoice.create({
    data: {
      workspaceId,
      dealId: deal?.id ?? null,
      contactId,
      companyId,
      estimateId: estimate?.id ?? null,
      jobId: job?.id ?? null,
      documentId,
      title,
      status: 'draft',
      currency,
      lineItemsJson: JSON.stringify(items),
      ...totals,
      taxRateBps,
      notes: input.notes ?? null,
      dueDate: input.dueDate ? new Date(input.dueDate) : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      createdBy: userId,
    },
  });
  await recordHistory({
    workspaceId, dealId: row.dealId, contactId,
    type: 'invoice', title: `Invoice created: ${title}`,
    description: `Total ${formatMoney(totals.totalCents, currency)} (draft)`,
    userId, metadata: { customerInvoiceId: row.id },
  });
  return presentInvoice(
    { ...row, contact, company, deal },
    new Date(),
    await getPaymentRouting(workspaceId),
  );
}

export async function listInvoices(
  workspaceId: string,
  filter: SalesListQuery = {},
): Promise<Row[] | SalesListEnvelope> {
  const q = parseListQuery(filter, {
    statuses: ['draft', 'sent', 'paid', 'void', 'failed', 'overdue'],
    sorts: ['createdAt', 'updatedAt', 'totalCents', 'dueDate', 'title'],
  });
  const rows = await prisma.customerInvoice.findMany({
    where: associationWhere(workspaceId, filter, ['estimateId', 'jobId']),
    include: LIST_INCLUDE,
    orderBy: { createdAt: 'desc' },
  });
  const routing = await getPaymentRouting(workspaceId);
  const now = new Date();
  const presented = rows.map((r: Row) => ({
    ...presentInvoice(r, now, routing),
    contactEmail: r.contact?.email ?? null,
  }));
  return stripSearchFields(applyListQuery(presented, q, (filtered) => {
    const outstanding = filtered.filter((r) => r.status === 'sent' || r.status === 'failed');
    const overdue = filtered.filter((r) => r.displayStatus === 'overdue');
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    return {
      count: filtered.length,
      totalCents: filtered.reduce((sum, r) => sum + (r.totalCents || 0), 0),
      outstandingCents: outstanding.reduce(
        (sum, r) => sum + Math.max(0, (r.totalCents || 0) - (r.amountPaidCents || 0)), 0,
      ),
      outstandingCount: outstanding.length,
      overdueCents: overdue.reduce(
        (sum, r) => sum + Math.max(0, (r.totalCents || 0) - (r.amountPaidCents || 0)), 0,
      ),
      overdueCount: overdue.length,
      paidCents: filtered
        .filter((r) => r.status === 'paid')
        .reduce((sum, r) => sum + (r.amountPaidCents || r.totalCents || 0), 0),
      paidThisMonthCents: filtered
        .filter((r) => r.status === 'paid' && r.paidAt && new Date(r.paidAt) >= monthStart)
        .reduce((sum, r) => sum + (r.amountPaidCents || r.totalCents || 0), 0),
      currencies: [...new Set(filtered.map((r) => r.currency || 'USD'))],
    };
  }));
}

async function getInvoice(workspaceId: string, id: string) {
  const row = await prisma.customerInvoice.findFirst({
    where: { id, workspaceId },
    include: { contact: true, company: true, deal: true },
  });
  if (!row) throw notFound('Invoice');
  return row;
}

/**
 * Create the Stripe side of a customer invoice ON THE WORKSPACE'S
 * CONNECTED ACCOUNT (direct charge). Every call carries
 * { stripeAccount } — without it the money would settle on Stone's
 * platform account. Caller must have verified routing.state==='ready';
 * this function refuses otherwise, so there is no code path that
 * creates a customer invoice on the platform account.
 * The Stripe customer is matched by workspace metadata within the
 * connected account — an email match for another workspace is never
 * reused.
 */
async function createStripeInvoice(workspaceId: string, invoice: Row, contact: Row, routing: PaymentRouting) {
  if (routing.state !== 'ready' || !routing.stripeAccountId) return null;
  const stripe = getPlatformStripe();
  if (!stripe) return null;
  const stripeAccount = routing.stripeAccountId;
  const opts = { stripeAccount };
  const existing = await stripe.customers.list({ email: contact.email, limit: 10 }, opts);
  const customer =
    existing.data.find((c) => c.metadata?.workspaceId === workspaceId) ??
    (await stripe.customers.create({
      email: contact.email,
      name: `${contact.firstName} ${contact.lastName}`.trim(),
      metadata: { workspaceId, contactId: contact.id },
    }, opts));
  const items = safeParse(invoice.lineItemsJson, []) as LineItemSnapshot[];
  for (const item of items) {
    await stripe.invoiceItems.create({
      customer: customer.id,
      amount: item.subtotalCents,
      currency: invoice.currency.toLowerCase(),
      description: item.quantity !== 1 ? `${item.name} × ${item.quantity}` : item.name,
    }, opts);
  }
  if (invoice.taxCents > 0) {
    await stripe.invoiceItems.create({
      customer: customer.id,
      amount: invoice.taxCents,
      currency: invoice.currency.toLowerCase(),
      description: 'Tax',
    }, opts);
  }
  const daysUntilDue = invoice.dueDate
    ? Math.max(0, Math.ceil((new Date(invoice.dueDate).getTime() - Date.now()) / 86_400_000))
    : 7;
  const fee = applicationFeeCents(invoice.totalCents);
  const stripeInvoice = await stripe.invoices.create({
    customer: customer.id,
    collection_method: 'send_invoice',
    days_until_due: daysUntilDue,
    ...(fee > 0 ? { application_fee_amount: fee } : {}),
    metadata: {
      customerInvoiceId: invoice.id,
      workspaceId,
      dealId: invoice.dealId || '',
    },
  }, opts);
  const sent = await stripe.invoices.sendInvoice(stripeInvoice.id, {}, opts);
  return {
    stripeInvoiceId: sent.id,
    stripeCustomerId: customer.id,
    stripeAccountId: stripeAccount,
    hostedInvoiceUrl: sent.hosted_invoice_url ?? null,
    invoicePdfUrl: sent.invoice_pdf ?? null,
  };
}

/** Draft-only edit (Sales screens): sent/paid/void invoices are locked. */
export async function updateInvoice(
  workspaceId: string,
  userId: string,
  id: string,
  input: {
    contactId?: string | null; companyId?: string | null; title?: string;
    notes?: string | null; taxRateBps?: number; dueDate?: string | null;
    lineItems?: LineItemInput[];
  },
) {
  const invoice = await getInvoice(workspaceId, id);
  if (invoice.status !== 'draft') {
    throw new CustomerWorkflowError(409, 'NOT_DRAFT', 'Only a draft invoice can be edited. Duplicate it or void it instead.');
  }
  const { contact, company, contactId, companyId } = await resolveCustomer(workspaceId, {
    contactId: input.contactId !== undefined ? input.contactId : invoice.contactId,
    companyId: input.companyId !== undefined ? input.companyId : invoice.companyId,
  });
  const items = input.lineItems?.length
    ? snapshotLineItems(input.lineItems)
    : (safeParse(invoice.lineItemsJson, []) as LineItemSnapshot[]);
  if (!items.length) throw new CustomerWorkflowError(400, 'NO_LINE_ITEMS', 'Add at least one line item.');
  const taxRateBps = input.taxRateBps ?? invoice.taxRateBps ?? 0;
  const totals = totalsFor(items, taxRateBps);
  const title = input.title?.trim() || invoice.title;
  const row = await prisma.customerInvoice.update({
    where: { id: invoice.id },
    data: {
      contactId, companyId, title,
      notes: input.notes !== undefined ? input.notes : invoice.notes,
      dueDate: input.dueDate !== undefined ? (input.dueDate ? new Date(input.dueDate) : null) : invoice.dueDate,
      lineItemsJson: JSON.stringify(items), ...totals, taxRateBps,
    },
    include: LIST_INCLUDE,
  });
  await recordHistory({
    workspaceId, dealId: row.dealId, contactId: row.contactId, type: 'invoice',
    title: `Invoice updated: ${title}`,
    description: `Total ${formatMoney(totals.totalCents, row.currency)} (draft)`,
    userId, metadata: { invoiceId: row.id },
  });
  return presentInvoice({ ...row, contact, company }, new Date(), await getPaymentRouting(workspaceId));
}

export async function deleteInvoice(workspaceId: string, id: string) {
  const invoice = await getInvoice(workspaceId, id);
  if (invoice.status !== 'draft') {
    throw new CustomerWorkflowError(409, 'NOT_DRAFT', 'Only a draft invoice can be deleted. Void it instead.');
  }
  await prisma.customerInvoice.delete({ where: { id: invoice.id } });
  return { deleted: true, id: invoice.id };
}

export async function sendInvoice(workspaceId: string, userId: string, id: string) {
  const invoice = await getInvoice(workspaceId, id);
  if (invoice.status === 'paid') {
    throw new CustomerWorkflowError(409, 'ALREADY_PAID', 'This invoice is already paid.');
  }
  if (invoice.status === 'void') {
    throw new CustomerWorkflowError(409, 'INVOICE_VOID', 'This invoice is void; create a new one.');
  }
  if (!invoice.contact?.email) {
    throw new CustomerWorkflowError(400, 'NO_CONTACT_EMAIL', 'Link a contact with an email address before sending.');
  }
  // Fail before creating anything in Stripe if Gmail/DND will refuse.
  try {
    await assertEmailRecipientNotDnd(workspaceId, { contact: invoice.contact, email: invoice.contact.email });
  } catch (err) {
    if (err instanceof ContactDndError) throw new CustomerWorkflowError(422, err.code, err.message);
    throw err;
  }
  await gmailConnectionOrThrow(workspaceId);

  const routing = await getPaymentRouting(workspaceId);
  // Reuse an existing Stripe invoice only if it lives on this
  // workspace's connected account. A legacy platform-account invoice
  // (or one from a previous connected account) is never re-sent: when
  // routing is ready a fresh invoice is created on the connected
  // account; when it is not, the invoice goes out with no pay link.
  const existingOnConnectedAccount =
    Boolean(invoice.stripeInvoiceId) &&
    routing.state === 'ready' &&
    invoice.stripeAccountId === routing.stripeAccountId;
  let stripeFields: Awaited<ReturnType<typeof createStripeInvoice>> = null;
  if (routing.state === 'ready' && !existingOnConnectedAccount) {
    stripeFields = await createStripeInvoice(workspaceId, invoice, invoice.contact, routing);
  }
  const token = newPublicToken();
  const link = `${publicBaseUrl()}/invoice/${token.raw}`;
  const config = await getWorkspaceConfig(workspaceId).catch(() => null);
  const business = config?.businessName || 'Stone AIO';
  const items = safeParse(invoice.lineItemsJson, []) as LineItemSnapshot[];
  const hostedUrl = stripeFields?.hostedInvoiceUrl ??
    (existingOnConnectedAccount ? invoice.hostedInvoiceUrl ?? null : null);
  await sendCustomerEmail({
    workspaceId,
    contact: invoice.contact,
    subject: `${invoice.title} from ${business} — ${formatMoney(invoice.totalCents, invoice.currency)} due`,
    body: [
      `Hi ${invoice.contact.firstName || 'there'},`,
      '',
      `Here is your invoice from ${business}:`,
      '',
      lineItemsText(items, invoice.currency),
      '',
      `Total due: ${formatMoney(invoice.totalCents, invoice.currency)}`,
      ...(invoice.dueDate ? [`Due: ${new Date(invoice.dueDate).toLocaleDateString('en-US')}`] : []),
      ...(invoice.notes ? ['', invoice.notes] : []),
      '',
      ...(hostedUrl
        ? [`Pay online: ${hostedUrl}`]
        : ['Online payment is not set up yet — please contact us to arrange payment.']),
      `View your invoice: ${link}`,
    ].join('\n'),
  });
  const row = await prisma.customerInvoice.update({
    where: { id: invoice.id },
    data: {
      status: 'sent',
      sentAt: new Date(),
      publicTokenHash: token.hash,
      ...(stripeFields ?? {}),
      // Sending without a pay link must not leave a stale legacy
      // platform pay link attached to the record.
      ...(!hostedUrl && !stripeFields
        ? { hostedInvoiceUrl: null, invoicePdfUrl: null }
        : {}),
    },
  });
  await recordHistory({
    workspaceId, dealId: invoice.dealId, contactId: invoice.contactId,
    type: 'invoice', title: `Invoice sent: ${invoice.title}`,
    description: `Sent via Gmail. Total ${formatMoney(invoice.totalCents, invoice.currency)}${hostedUrl ? ' with Stripe pay link' : ' (online payment not configured)'}.`,
    userId, metadata: { customerInvoiceId: invoice.id },
  });
  await emitTrigger(workspaceId, 'invoice.sent', { customerInvoiceId: invoice.id, dealId: invoice.dealId, contactId: invoice.contactId, totalCents: invoice.totalCents, currency: invoice.currency });
  return {
    invoice: presentInvoice(row, new Date(), routing),
    invoiceLink: link,
    paymentConfigured: routing.paymentConfigured,
    paymentRouting: routing.state,
    ...(hostedUrl ? {} : { warning: routing.message }),
  };
}

export async function getPublicInvoice(rawToken: string) {
  if (!rawToken || rawToken.length < 16 || rawToken.length > 200) throw notFound('Invoice link');
  const row = await prisma.customerInvoice.findFirst({
    where: { publicTokenHash: hashPublicToken(rawToken) },
    include: { contact: true },
  });
  if (!row) throw notFound('Invoice link');
  const ws = await prisma.workspace.findUnique({ where: { id: row.workspaceId } });
  const presented = presentInvoice(row);
  return {
    id: presented.id,
    title: presented.title,
    status: presented.displayStatus,
    currency: presented.currency,
    lineItems: presented.lineItems,
    subtotalCents: presented.subtotalCents,
    taxCents: presented.taxCents,
    totalCents: presented.totalCents,
    amountPaidCents: presented.amountPaidCents,
    notes: presented.notes,
    dueDate: presented.dueDate,
    paidAt: presented.paidAt,
    hostedInvoiceUrl: presented.status === 'paid' ? null : (presented.hostedInvoiceUrl ?? null), // presentInvoice already suppresses non-connected-account links
    invoicePdfUrl: presented.invoicePdfUrl ?? null,
    businessName: ws?.name ?? null,
    contactName: row.contact ? `${row.contact.firstName} ${row.contact.lastName}`.trim() : null,
  };
}

async function sendReceiptEmail(invoice: Row) {
  try {
    const contact = invoice.contact ??
      (invoice.contactId
        ? await prisma.contact.findFirst({ where: { id: invoice.contactId, workspaceId: invoice.workspaceId } })
        : null);
    if (!contact?.email) return false;
    const config = await getWorkspaceConfig(invoice.workspaceId).catch(() => null);
    const business = config?.businessName || 'Stone AIO';
    await sendCustomerEmail({
      workspaceId: invoice.workspaceId,
      contact,
      subject: `Receipt — ${invoice.title} paid`,
      body: [
        `Hi ${contact.firstName || 'there'},`,
        '',
        `Thanks — we received your payment of ${formatMoney(invoice.amountPaidCents || invoice.totalCents, invoice.currency)} for ${invoice.title}.`,
        ...(invoice.paidAt ? [`Paid: ${new Date(invoice.paidAt).toLocaleDateString('en-US')}`] : []),
        '',
        `— ${business}`,
      ].join('\n'),
    });
    await prisma.customerInvoice.update({
      where: { id: invoice.id },
      data: { receiptSentAt: new Date() },
    });
    return true;
  } catch (err) {
    console.warn('[CustomerWorkflows] receipt email failed (non-fatal):', (err as Error)?.message || err);
    return false;
  }
}

/** Manual mark-paid for cash/offline payment. */
export async function markInvoicePaid(workspaceId: string, userId: string, id: string) {
  const invoice = await getInvoice(workspaceId, id);
  if (invoice.status === 'paid') return { invoice: presentInvoice(invoice, new Date(), await getPaymentRouting(workspaceId)), alreadyPaid: true };
  if (invoice.status === 'void') {
    throw new CustomerWorkflowError(409, 'INVOICE_VOID', 'A void invoice cannot be marked paid.');
  }
  const row = await prisma.customerInvoice.update({
    where: { id: invoice.id },
    data: { status: 'paid', paidAt: new Date(), amountPaidCents: invoice.totalCents },
  });
  await recordHistory({
    workspaceId, dealId: invoice.dealId, contactId: invoice.contactId,
    type: 'invoice', title: `Invoice paid: ${invoice.title}`,
    description: `${formatMoney(invoice.totalCents, invoice.currency)} marked paid manually.`,
    userId, metadata: { customerInvoiceId: invoice.id },
  });
  await emitTrigger(workspaceId, 'payment.received', { customerInvoiceId: invoice.id, invoiceId: invoice.stripeInvoiceId || invoice.id, dealId: invoice.dealId, contactId: invoice.contactId, amount: invoice.totalCents / 100, currency: invoice.currency, occurrenceId: `customer-invoice:${invoice.id}` });
  const receiptSent = await sendReceiptEmail({ ...row, contact: invoice.contact });
  return { invoice: presentInvoice(row, new Date(), await getPaymentRouting(workspaceId)), alreadyPaid: false, receiptSent };
}

export async function voidInvoice(workspaceId: string, userId: string, id: string) {
  const invoice = await getInvoice(workspaceId, id);
  if (invoice.status === 'paid') {
    throw new CustomerWorkflowError(409, 'ALREADY_PAID', 'A paid invoice cannot be voided.');
  }
  const row = await prisma.customerInvoice.update({
    where: { id: invoice.id },
    data: { status: 'void' },
  });
  await recordHistory({
    workspaceId, dealId: invoice.dealId, contactId: invoice.contactId,
    type: 'invoice', title: `Invoice voided: ${invoice.title}`,
    userId, metadata: { customerInvoiceId: invoice.id },
  });
  return presentInvoice(row, new Date(), await getPaymentRouting(workspaceId));
}

/**
 * Stripe webhook entry for customer invoices. Returns true when the
 * Stripe invoice belongs to a CustomerInvoice (so the subscription
 * handler must not treat it as Stone's own billing). Idempotent:
 * a repeat paid event changes nothing and emits nothing new.
 */
export async function handleCustomerInvoiceStripeEvent(
  eventType: 'invoice.paid' | 'invoice.payment_failed',
  stripeInvoice: { id: string; amount_paid?: number; amount_due?: number; currency?: string; metadata?: Record<string, string> | null; hosted_invoice_url?: string | null; invoice_pdf?: string | null },
  eventAccountId?: string | null,
): Promise<boolean> {
  // Delegate absent (unmigrated client) must never break Stone's own
  // subscription webhook handling.
  if (!prisma.customerInvoice?.findFirst) return false;
  const metadataId = stripeInvoice.metadata?.customerInvoiceId;
  let invoice: Row | null = null;
  if (metadataId) {
    invoice = await prisma.customerInvoice.findFirst({
      where: { id: metadataId },
      include: { contact: true },
    }).catch(() => null);
    // Metadata naming another workspace's invoice is never honoured.
    if (invoice && stripeInvoice.metadata?.workspaceId && invoice.workspaceId !== stripeInvoice.metadata.workspaceId) {
      invoice = null;
    }
  }
  if (!invoice && stripeInvoice.id) {
    invoice = await prisma.customerInvoice.findFirst({
      where: { stripeInvoiceId: stripeInvoice.id },
      include: { contact: true },
    }).catch(() => null);
  }
  if (!invoice) {
    // A Connect event (event.account set) for an unknown invoice is
    // still never Stone subscription billing — claim it so the caller
    // does not fall through to subscription handling.
    return Boolean(eventAccountId);
  }
  // Connect events must come from the connected account the invoice
  // lives on. A paid event from any other account (or a platform event
  // for a connected-account invoice) never marks it paid.
  if ((eventAccountId ?? null) !== (invoice.stripeAccountId ?? null)) {
    console.warn(
      `[CustomerWorkflows] ignoring ${eventType} for invoice ${invoice.id}: event account ${eventAccountId ?? 'platform'} != invoice account ${invoice.stripeAccountId ?? 'platform'}`,
    );
    return true;
  }

  if (eventType === 'invoice.paid') {
    if (invoice.status === 'paid') return true;
    const amountPaidCents = stripeInvoice.amount_paid ?? invoice.totalCents;
    const row = await prisma.customerInvoice.update({
      where: { id: invoice.id },
      data: {
        status: 'paid',
        paidAt: new Date(),
        amountPaidCents,
        stripeInvoiceId: stripeInvoice.id,
        hostedInvoiceUrl: stripeInvoice.hosted_invoice_url ?? invoice.hostedInvoiceUrl ?? null,
        invoicePdfUrl: stripeInvoice.invoice_pdf ?? invoice.invoicePdfUrl ?? null,
      },
    });
    await recordHistory({
      workspaceId: invoice.workspaceId, dealId: invoice.dealId, contactId: invoice.contactId,
      type: 'invoice', title: `Invoice paid: ${invoice.title}`,
      description: `Stripe payment of ${formatMoney(amountPaidCents, invoice.currency)} received.`,
      metadata: { customerInvoiceId: invoice.id, stripeInvoiceId: stripeInvoice.id },
    });
    await notify(invoice.workspaceId, {
      type: 'invoice_paid',
      title: `Invoice paid: ${invoice.title}`,
      body: `${formatMoney(amountPaidCents, invoice.currency)} received via Stripe.`,
      link: invoice.dealId ? `/crm/opportunities/${invoice.dealId}` : '/crm/opportunities',
      dedupeKey: `invoice_paid:${invoice.id}`,
    });
    await emitTrigger(invoice.workspaceId, 'payment.received', { customerInvoiceId: invoice.id, invoiceId: stripeInvoice.id, dealId: invoice.dealId, contactId: invoice.contactId, amount: amountPaidCents / 100, currency: stripeInvoice.currency || invoice.currency, occurrenceId: `customer-invoice:${invoice.id}` });
    await sendReceiptEmail({ ...row, contact: invoice.contact });
    return true;
  }

  // payment_failed: record on the customer invoice only — never the
  // workspace's Stone subscription status.
  if (invoice.status !== 'paid') {
    await prisma.customerInvoice.update({
      where: { id: invoice.id },
      data: { status: 'failed', stripeInvoiceId: stripeInvoice.id },
    });
    await recordHistory({
      workspaceId: invoice.workspaceId, dealId: invoice.dealId, contactId: invoice.contactId,
      type: 'invoice', title: `Invoice payment failed: ${invoice.title}`,
      description: `Stripe could not collect ${formatMoney(stripeInvoice.amount_due ?? invoice.totalCents, invoice.currency)}.`,
      metadata: { customerInvoiceId: invoice.id, stripeInvoiceId: stripeInvoice.id },
    });
    await notify(invoice.workspaceId, {
      type: 'invoice_payment_failed',
      title: `Invoice payment failed: ${invoice.title}`,
      body: 'The customer payment did not go through. The invoice can be resent from the deal.',
      link: invoice.dealId ? `/crm/opportunities/${invoice.dealId}` : '/crm/opportunities',
      dedupeKey: `invoice_payment_failed:${invoice.id}:${stripeInvoice.id}`,
    });
    await emitTrigger(invoice.workspaceId, 'payment.failed', { customerInvoiceId: invoice.id, invoiceId: stripeInvoice.id, dealId: invoice.dealId, contactId: invoice.contactId, amount: (stripeInvoice.amount_due ?? invoice.totalCents) / 100, currency: stripeInvoice.currency || invoice.currency });
  }
  return true;
}
