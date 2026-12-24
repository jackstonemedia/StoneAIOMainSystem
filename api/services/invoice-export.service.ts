/**
 * Invoice export — Step 6.2a (export before QuickBooks/Xero sync).
 *
 * One workspace-scoped CSV export of CustomerInvoice rows in three
 * layouts:
 *  - summary (default): one row per invoice, accountant-friendly, with a
 *    TOTAL row. This is the reconciliation source of truth.
 *  - quickbooks: one row per line item using the QuickBooks Online
 *    invoice-import headings (InvoiceNo, Customer, InvoiceDate, DueDate,
 *    Terms, Memo, Item(Product/Service), ItemDescription, ItemQuantity,
 *    ItemRate, ItemAmount, ItemTaxCode, ItemTaxAmount, Currency).
 *  - xero: one row per line item using the Xero customer-invoice import
 *    template headings (*ContactName, EmailAddress, *InvoiceNumber,
 *    Reference, *InvoiceDate, *DueDate, *Description, *Quantity,
 *    *UnitAmount, *AccountCode, *TaxType, TaxAmount, Currency).
 *
 * Honest limits (also in docs/invoice-export.md):
 *  - Stone invoices have no human invoice number; the accounting layouts
 *    derive a deterministic one (INV-<first 8 id chars, uppercased>) so
 *    re-exporting the same invoice yields the same number and the
 *    accounting tool can reject duplicates instead of double-booking.
 *  - Tax codes/names belong to the customer's QuickBooks/Xero file and
 *    are unknowable here: ItemTaxCode is blank, *TaxType is blank unless
 *    the caller passes taxType, and the per-line tax amount is allocated
 *    pro-rata so the file still carries the exact tax total. Verify the
 *    imported total against the summary export before relying on it.
 *  - Paid invoices import as unpaid in QuickBooks/Xero (this file has no
 *    payment records). Void/draft invoices are excluded from the
 *    accounting layouts unless explicitly requested via status=, because
 *    importing them would create live receivables that do not exist.
 *  - No sync, no external ids are written back. Export only.
 */
import { db } from '../../infrastructure/database/client.js';
import { CustomerWorkflowError } from './customer-workflows.service.js';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const prisma = db as unknown as Record<string, Row>;

export type InvoiceExportFormat = 'summary' | 'quickbooks' | 'xero';

export interface InvoiceExportFilters {
  format: InvoiceExportFormat;
  /** Display statuses: draft|sent|paid|void|failed|overdue. */
  statuses?: string[];
  /** Inclusive createdAt bounds. */
  from?: Date;
  to?: Date;
  dealId?: string;
  contactId?: string;
  /** Xero revenue account code (default 200, standard-chart Sales). */
  accountCode?: string;
  /** Xero tax-rate display name, exactly as in the Xero file. */
  taxType?: string;
  /** Date layout for accounting formats: us MM/DD/YYYY, eu DD/MM/YYYY, iso YYYY-MM-DD. */
  dateFormat?: 'us' | 'eu' | 'iso';
}

export interface InvoiceExportResult {
  csv: string;
  filename: string;
  invoiceCount: number;
  rowCount: number;
  totals: {
    currency: string;
    subtotalCents: number;
    taxCents: number;
    totalCents: number;
    amountPaidCents: number;
    balanceDueCents: number;
  };
}

const ALL_STATUSES = ['draft', 'sent', 'paid', 'void', 'failed', 'overdue'];
/** Issued invoices only — the safe default for accounting imports. */
const ACCOUNTING_DEFAULT_STATUSES = ['sent', 'paid', 'failed', 'overdue'];
const MAX_INVOICES = 10_000;

export function parseInvoiceExportQuery(query: Record<string, unknown>): InvoiceExportFilters {
  const str = (key: string) => (typeof query[key] === 'string' && query[key] ? (query[key] as string) : undefined);

  const formatRaw = str('format') ?? 'summary';
  if (!['summary', 'quickbooks', 'xero'].includes(formatRaw)) {
    throw new CustomerWorkflowError(400, 'INVALID_FORMAT', 'format must be summary, quickbooks, or xero.');
  }
  const format = formatRaw as InvoiceExportFormat;

  let statuses: string[] | undefined;
  const statusRaw = str('status');
  if (statusRaw) {
    statuses = statusRaw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    const bad = statuses.filter((s) => !ALL_STATUSES.includes(s));
    if (bad.length || !statuses.length) {
      throw new CustomerWorkflowError(400, 'INVALID_STATUS', `status must be a comma-separated list of: ${ALL_STATUSES.join(', ')}.`);
    }
  }

  const parseDate = (key: 'from' | 'to'): Date | undefined => {
    const raw = str(key);
    if (!raw) return undefined;
    // Date-only means the whole UTC day: from = start, to = end.
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      const d = new Date(`${raw}T${key === 'to' ? '23:59:59.999' : '00:00:00.000'}Z`);
      if (Number.isNaN(d.getTime())) throw new CustomerWorkflowError(400, 'INVALID_DATE', `${key} is not a valid date.`);
      return d;
    }
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) {
      throw new CustomerWorkflowError(400, 'INVALID_DATE', `${key} must be an ISO date (YYYY-MM-DD) or datetime.`);
    }
    return d;
  };
  const from = parseDate('from');
  const to = parseDate('to');
  if (from && to && from > to) {
    throw new CustomerWorkflowError(400, 'INVALID_DATE_RANGE', 'from must be on or before to.');
  }

  const dateFormatRaw = str('dateFormat');
  if (dateFormatRaw && !['us', 'eu', 'iso'].includes(dateFormatRaw)) {
    throw new CustomerWorkflowError(400, 'INVALID_DATE_FORMAT', 'dateFormat must be us, eu, or iso.');
  }

  const accountCode = str('accountCode');
  if (accountCode && !/^[A-Za-z0-9-]{1,20}$/.test(accountCode)) {
    throw new CustomerWorkflowError(400, 'INVALID_ACCOUNT_CODE', 'accountCode must be a short account code.');
  }
  const taxType = str('taxType');
  if (taxType && taxType.length > 100) {
    throw new CustomerWorkflowError(400, 'INVALID_TAX_TYPE', 'taxType is too long.');
  }

  return {
    format,
    statuses,
    from,
    to,
    dealId: str('dealId'),
    contactId: str('contactId'),
    accountCode,
    taxType,
    dateFormat: dateFormatRaw as InvoiceExportFilters['dateFormat'],
  };
}

// ── CSV primitives ───────────────────────────────────────────────────────────

/** Spreadsheet formula-injection guard + RFC 4180 quoting. */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let s = String(value);
  // A leading =, +, -, @ (or tab/CR before them) executes as a formula
  // when an accountant opens the file. Neutralize text cells; plain
  // numbers (including negatives) stay numeric.
  if (/^[\t\r]*[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s.trim())) {
    s = `'${s}`;
  }
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function csvRow(cells: unknown[]): string {
  return cells.map(csvCell).join(',');
}

/** Integer cents → decimal string, exact (no float division drift). */
export function centsToDecimal(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(Math.round(cents));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

function isoDate(d: unknown): string {
  if (!d) return '';
  const date = new Date(d as string);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

function formatAccountingDate(d: unknown, fmt: 'us' | 'eu' | 'iso'): string {
  const iso = isoDate(d);
  if (!iso || fmt === 'iso') return iso;
  const [y, m, day] = iso.split('-');
  return fmt === 'us' ? `${m}/${day}/${y}` : `${day}/${m}/${y}`;
}

export function invoiceNumberFor(row: Row): string {
  return `INV-${String(row.id).replace(/-/g, '').slice(0, 8).toUpperCase()}`;
}

function customerName(row: Row): string {
  const contact = row.contact;
  const person = contact ? `${contact.firstName ?? ''} ${contact.lastName ?? ''}`.trim() : '';
  return row.company?.name || person || contact?.email || 'Customer';
}

function displayStatus(row: Row, now: Date): string {
  return row.status === 'sent' && row.dueDate && new Date(row.dueDate) < now ? 'overdue' : row.status;
}

function balanceDueCents(row: Row): number {
  if (row.status === 'void') return 0;
  return Math.max(0, (row.totalCents ?? 0) - (row.amountPaidCents ?? 0));
}

interface ExportLine { name: string; description: string | null; quantity: number; unitPriceCents: number; subtotalCents: number }

function lineItemsOf(row: Row): ExportLine[] {
  let items: ExportLine[] = [];
  try {
    const parsed = JSON.parse(row.lineItemsJson || '[]');
    if (Array.isArray(parsed)) items = parsed;
  } catch { /* fall through to the single-line fallback */ }
  if (!items.length) {
    // An invoice with no stored lines still exports as one line for its
    // subtotal, so accounting totals reconcile instead of dropping it.
    return [{ name: row.title || 'Services', description: null, quantity: 1, unitPriceCents: row.subtotalCents ?? 0, subtotalCents: row.subtotalCents ?? 0 }];
  }
  return items;
}

/** Allocate invoice tax across lines pro-rata; last line takes the remainder so the sum is exact. */
function allocateTax(row: Row, items: ExportLine[]): number[] {
  const tax = row.taxCents ?? 0;
  const subtotal = row.subtotalCents ?? 0;
  if (!tax || !subtotal) return items.map(() => 0);
  let allocated = 0;
  return items.map((item, i) => {
    if (i === items.length - 1) return tax - allocated;
    const share = Math.round((tax * item.subtotalCents) / subtotal);
    allocated += share;
    return share;
  });
}

function totalsOf(rows: Row[]) {
  const sum = (key: string) => rows.reduce((acc, r) => acc + (r[key] ?? 0), 0);
  const currencies = [...new Set(rows.map((r) => r.currency || 'USD'))];
  return {
    // Mixed-currency exports cannot be summed into one honest number;
    // label them MIXED instead of pretending the total is one currency.
    currency: currencies.length === 1 ? currencies[0] : currencies.length ? 'MIXED' : 'USD',
    subtotalCents: sum('subtotalCents'),
    taxCents: sum('taxCents'),
    totalCents: sum('totalCents'),
    amountPaidCents: sum('amountPaidCents'),
    balanceDueCents: rows.reduce((acc, r) => acc + balanceDueCents(r), 0),
  };
}

// ── Layouts ──────────────────────────────────────────────────────────────────

export const SUMMARY_COLUMNS = [
  'Invoice ID', 'Invoice Number', 'Title', 'Customer', 'Customer Email', 'Company',
  'Status', 'Display Status', 'Currency', 'Issue Date', 'Created Date', 'Due Date',
  'Paid Date', 'Subtotal', 'Tax Rate %', 'Tax', 'Total', 'Amount Paid', 'Balance Due',
  'Stripe Invoice ID', 'Stripe Customer ID', 'Deal ID', 'Estimate ID', 'Job ID', 'Notes',
];

function buildSummary(rows: Row[], now: Date): string[] {
  const lines = [csvRow(SUMMARY_COLUMNS)];
  for (const row of rows) {
    lines.push(csvRow([
      row.id,
      invoiceNumberFor(row),
      row.title,
      customerName(row),
      row.contact?.email ?? '',
      row.company?.name ?? '',
      row.status,
      displayStatus(row, now),
      row.currency || 'USD',
      isoDate(row.sentAt || row.createdAt),
      isoDate(row.createdAt),
      isoDate(row.dueDate),
      isoDate(row.paidAt),
      centsToDecimal(row.subtotalCents ?? 0),
      ((row.taxRateBps ?? 0) / 100).toFixed(2),
      centsToDecimal(row.taxCents ?? 0),
      centsToDecimal(row.totalCents ?? 0),
      centsToDecimal(row.amountPaidCents ?? 0),
      centsToDecimal(balanceDueCents(row)),
      row.stripeInvoiceId ?? '',
      row.stripeCustomerId ?? '',
      row.dealId ?? '',
      row.estimateId ?? '',
      row.jobId ?? '',
      row.notes ?? '',
    ]));
  }
  if (rows.length) {
    const t = totalsOf(rows);
    const totalRow: unknown[] = new Array(SUMMARY_COLUMNS.length).fill('');
    totalRow[0] = 'TOTAL';
    totalRow[2] = `${rows.length} invoice${rows.length === 1 ? '' : 's'}`;
    totalRow[8] = t.currency;
    totalRow[13] = centsToDecimal(t.subtotalCents);
    totalRow[15] = centsToDecimal(t.taxCents);
    totalRow[16] = centsToDecimal(t.totalCents);
    totalRow[17] = centsToDecimal(t.amountPaidCents);
    totalRow[18] = centsToDecimal(t.balanceDueCents);
    lines.push(csvRow(totalRow));
  }
  return lines;
}

export const QUICKBOOKS_COLUMNS = [
  'InvoiceNo', 'Customer', 'InvoiceDate', 'DueDate', 'Terms', 'Memo',
  'Item(Product/Service)', 'ItemDescription', 'ItemQuantity', 'ItemRate',
  'ItemAmount', 'ItemTaxCode', 'ItemTaxAmount', 'Currency',
];

function buildQuickBooks(rows: Row[], filters: InvoiceExportFilters): string[] {
  const fmt = filters.dateFormat ?? 'us';
  const lines = [csvRow(QUICKBOOKS_COLUMNS)];
  for (const row of rows) {
    const items = lineItemsOf(row);
    const taxShares = allocateTax(row, items);
    items.forEach((item, i) => {
      lines.push(csvRow([
        invoiceNumberFor(row),
        customerName(row),
        formatAccountingDate(row.sentAt || row.createdAt, fmt),
        formatAccountingDate(row.dueDate || row.sentAt || row.createdAt, fmt),
        '',
        row.title ?? '',
        item.name,
        item.description ?? '',
        item.quantity,
        centsToDecimal(item.unitPriceCents),
        centsToDecimal(item.subtotalCents),
        '',
        centsToDecimal(taxShares[i]),
        row.currency || 'USD',
      ]));
    });
  }
  return lines;
}

export const XERO_COLUMNS = [
  '*ContactName', 'EmailAddress', '*InvoiceNumber', 'Reference', '*InvoiceDate',
  '*DueDate', '*Description', '*Quantity', '*UnitAmount', '*AccountCode',
  '*TaxType', 'TaxAmount', 'Currency',
];

function buildXero(rows: Row[], filters: InvoiceExportFilters): string[] {
  const fmt = filters.dateFormat ?? 'eu';
  const lines = [csvRow(XERO_COLUMNS)];
  for (const row of rows) {
    const items = lineItemsOf(row);
    const taxShares = allocateTax(row, items);
    items.forEach((item, i) => {
      lines.push(csvRow([
        customerName(row),
        row.contact?.email ?? '',
        invoiceNumberFor(row),
        row.title ?? '',
        formatAccountingDate(row.sentAt || row.createdAt, fmt),
        formatAccountingDate(row.dueDate || row.sentAt || row.createdAt, fmt),
        item.description ? `${item.name} — ${item.description}` : item.name,
        item.quantity,
        centsToDecimal(item.unitPriceCents),
        filters.accountCode ?? '200',
        filters.taxType ?? '',
        centsToDecimal(taxShares[i]),
        row.currency || 'USD',
      ]));
    });
  }
  return lines;
}

/** Pure builder (golden-file testable without a database). */
export function buildInvoiceExportCsv(rows: Row[], filters: InvoiceExportFilters, now = new Date()): string {
  const lines =
    filters.format === 'quickbooks' ? buildQuickBooks(rows, filters)
    : filters.format === 'xero' ? buildXero(rows, filters)
    : buildSummary(rows, now);
  return `${lines.join('\r\n')}\r\n`;
}

// ── Query ────────────────────────────────────────────────────────────────────

export async function exportInvoices(workspaceId: string, filters: InvoiceExportFilters): Promise<InvoiceExportResult> {
  const now = new Date();
  const statuses = filters.statuses
    ?? (filters.format === 'summary' ? undefined : ACCOUNTING_DEFAULT_STATUSES);

  // 'overdue' is derived (sent + past due), so it becomes its own clause
  // OR-ed with the stored statuses instead of a stored-status match.
  const stored = statuses?.filter((s) => s !== 'overdue');
  const wantOverdue = statuses?.includes('overdue') ?? false;
  const statusWhere: Row = !statuses
    ? {}
    : {
        OR: [
          ...(stored?.length ? [{ status: { in: stored } }] : []),
          ...(wantOverdue ? [{ status: 'sent', dueDate: { lt: now } }] : []),
        ],
      };

  const rows: Row[] = await prisma.customerInvoice.findMany({
    where: {
      workspaceId,
      ...statusWhere,
      ...(filters.from || filters.to
        ? { createdAt: { ...(filters.from ? { gte: filters.from } : {}), ...(filters.to ? { lte: filters.to } : {}) } }
        : {}),
      ...(filters.dealId ? { dealId: filters.dealId } : {}),
      ...(filters.contactId ? { contactId: filters.contactId } : {}),
    },
    include: { contact: true, company: true },
    orderBy: { createdAt: 'asc' },
    take: MAX_INVOICES + 1,
  });
  if (rows.length > MAX_INVOICES) {
    throw new CustomerWorkflowError(
      413,
      'EXPORT_TOO_LARGE',
      `This export matches more than ${MAX_INVOICES} invoices. Narrow it with from/to or status and export in parts.`,
    );
  }

  const csv = buildInvoiceExportCsv(rows, filters, now);
  const stamp = now.toISOString().slice(0, 10);
  return {
    csv,
    filename: `invoices-${filters.format}-${stamp}.csv`,
    invoiceCount: rows.length,
    rowCount: csv.split('\r\n').filter(Boolean).length - 1,
    totals: totalsOf(rows),
  };
}
