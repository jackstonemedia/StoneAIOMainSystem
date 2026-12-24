/**
 * Invoice export — Step 6.2a.
 * Fake db honours workspaceId/status/date where clauses, so a dropped
 * scope filter leaks the other workspace's invoice and fails.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

const state = vi.hoisted(() => ({
  invoices: [] as any[],
  members: [] as any[],
}));

function matchWhere(row: any, where: any): boolean {
  if (!where) return true;
  for (const [k, v] of Object.entries<any>(where)) {
    if (k === 'OR') {
      if (!v.some((w: any) => matchWhere(row, w))) return false;
    } else if (v && typeof v === 'object' && !(v instanceof Date)) {
      if ('in' in v && !v.in.includes(row[k])) return false;
      if ('gte' in v && !(new Date(row[k]) >= new Date(v.gte))) return false;
      if ('lte' in v && !(new Date(row[k]) <= new Date(v.lte))) return false;
      if ('lt' in v && !(row[k] && new Date(row[k]) < new Date(v.lt))) return false;
    } else if (row[k] !== v) return false;
  }
  return true;
}

vi.mock('../../infrastructure/database/client.js', () => ({
  db: {
    customerInvoice: {
      findMany: vi.fn(async ({ where, orderBy, take }: any = {}) => {
        let rows = state.invoices.filter((r) => matchWhere(r, where));
        if (orderBy?.createdAt) {
          rows = [...rows].sort((a, b) =>
            orderBy.createdAt === 'asc'
              ? +new Date(a.createdAt) - +new Date(b.createdAt)
              : +new Date(b.createdAt) - +new Date(a.createdAt));
        }
        return take ? rows.slice(0, take) : rows;
      }),
    },
    workspaceMember: {
      findFirst: vi.fn(async ({ where }: any) =>
        state.members.find((m) => m.workspaceId === where.workspaceId && m.userId === where.userId) ?? null),
    },
    workspace: {
      findUnique: vi.fn(async ({ where }: any) => ({ id: where.id, ownerId: 'owner_1' })),
    },
  },
}));
vi.mock('../services/trigger-emitter.service.js', () => ({ emitTrigger: vi.fn(async () => {}) }));
vi.mock('../services/notifications/producers.service.js', () => ({ notify: vi.fn(async () => {}) }));
vi.mock('../services/channels/gmail.service.js', () => ({ sendGmailMessage: vi.fn(async () => ({})) }));

import router from '../routes/customer-workflows.routes.js';
import {
  buildInvoiceExportCsv,
  parseInvoiceExportQuery,
  csvCell,
  centsToDecimal,
  invoiceNumberFor,
} from '../services/invoice-export.service.js';

function app(role: string | null) {
  const a = express();
  a.use(express.json());
  a.use((req: any, _res, next) => {
    req.workspaceId = 'ws_1';
    req.userId = role === 'owner' ? 'owner_1' : 'user_1';
    if (role) req.userRole = role;
    next();
  });
  a.use('/api/customer-workflows', router);
  return a;
}

const baseInvoice = {
  workspaceId: 'ws_1',
  dealId: 'deal_1',
  contactId: 'ct_1',
  companyId: null,
  estimateId: null,
  jobId: null,
  title: 'Roof repair',
  currency: 'USD',
  taxRateBps: 1000,
  notes: null,
  dueDate: new Date('2026-12-20T00:00:00Z'),
  stripeInvoiceId: null,
  stripeCustomerId: null,
  sentAt: new Date('2026-12-10T00:00:00Z'),
  paidAt: null,
  createdAt: new Date('2026-12-09T00:00:00Z'),
  contact: { firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com' },
  company: null,
  lineItemsJson: JSON.stringify([
    { name: 'Labor', description: 'Two hours', quantity: 2, unitPriceCents: 5000, subtotalCents: 10000 },
    { name: 'Parts', description: null, quantity: 1, unitPriceCents: 3333, subtotalCents: 3333 },
  ]),
  subtotalCents: 13333,
  taxCents: 1333,
  totalCents: 14666,
  amountPaidCents: 0,
};

beforeEach(() => {
  state.members = [{ workspaceId: 'ws_1', userId: 'user_1', role: 'member' }];
  state.invoices = [
    { ...baseInvoice, id: 'aaaa1111-2222-3333-4444-555555555555', status: 'sent' },
    {
      ...baseInvoice, id: 'bbbb1111-2222-3333-4444-555555555555', status: 'paid',
      amountPaidCents: 14666, paidAt: new Date('2026-12-15T00:00:00Z'),
      createdAt: new Date('2026-12-11T00:00:00Z'),
    },
    { ...baseInvoice, id: 'cccc1111-2222-3333-4444-555555555555', status: 'void', createdAt: new Date('2026-12-12T00:00:00Z') },
    { ...baseInvoice, id: 'dddd1111-2222-3333-4444-555555555555', status: 'draft', createdAt: new Date('2026-12-13T00:00:00Z') },
    // Other workspace — must never appear.
    { ...baseInvoice, id: 'eeee1111-2222-3333-4444-555555555555', workspaceId: 'ws_other', status: 'sent' },
  ];
});

describe('invoice export API', () => {
  it('summary: workspace-scoped, totals row reconciles, download headers set', async () => {
    const res = await request(app('admin')).get('/api/customer-workflows/invoices/export');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toMatch(/invoices-summary-\d{4}-\d{2}-\d{2}\.csv/);
    expect(res.headers['x-invoice-count']).toBe('4');
    expect(res.text).not.toContain('eeee1111');
    const lines = res.text.trim().split('\r\n');
    expect(lines[0]).toContain('Invoice ID,Invoice Number,Title,Customer');
    expect(lines).toHaveLength(6); // header + 4 invoices + TOTAL
    const total = lines[5].split(',');
    expect(total[0]).toBe('TOTAL');
    expect(total[13]).toBe('533.32'); // subtotal 4 × 133.33
    expect(total[16]).toBe('586.64'); // total 4 × 146.66
    expect(total[17]).toBe('146.66'); // amount paid (one paid invoice)
    // Balance: sent 146.66 + paid 0 + void 0 + draft 146.66
    expect(total[18]).toBe('293.32');
    expect(res.headers['x-invoice-total-cents']).toBe('58664');
  });

  it('member role is refused (bulk financial export is admin/owner)', async () => {
    const res = await request(app('member')).get('/api/customer-workflows/invoices/export');
    expect(res.status).toBe(403);
    const owner = await request(app('owner')).get('/api/customer-workflows/invoices/export');
    expect(owner.status).toBe(200);
  });

  it('status + date filters, incl. derived overdue', async () => {
    const paid = await request(app('admin')).get('/api/customer-workflows/invoices/export?status=paid');
    expect(paid.headers['x-invoice-count']).toBe('1');
    expect(paid.text).toContain('bbbb1111');

    const ranged = await request(app('admin'))
      .get('/api/customer-workflows/invoices/export?from=2026-12-11&to=2026-12-12');
    expect(ranged.headers['x-invoice-count']).toBe('2');

    // The sent invoice was due 2026-12-20; "now" in this suite is after
    // that only if the clock says so — assert via the builder instead
    // (deterministic), and via status=sent here.
    const sent = await request(app('admin')).get('/api/customer-workflows/invoices/export?status=sent');
    expect(sent.headers['x-invoice-count']).toBe('1');
  });

  it('rejects bad format/status/date input with 400, not a silent export', async () => {
    for (const q of ['format=pdf', 'status=bogus', 'from=nope', 'from=2026-12-12&to=2026-12-11', 'dateFormat=xx']) {
      const res = await request(app('admin')).get(`/api/customer-workflows/invoices/export?${q}`);
      expect(res.status, q).toBe(400);
    }
  });

  it('quickbooks: line rows, issued-only by default, tax allocation sums exact', async () => {
    const res = await request(app('admin')).get('/api/customer-workflows/invoices/export?format=quickbooks');
    expect(res.status).toBe(200);
    const lines = res.text.trim().split('\r\n');
    expect(lines[0]).toBe(
      'InvoiceNo,Customer,InvoiceDate,DueDate,Terms,Memo,Item(Product/Service),ItemDescription,ItemQuantity,ItemRate,ItemAmount,ItemTaxCode,ItemTaxAmount,Currency',
    );
    // sent + paid only (void/draft excluded), 2 lines each.
    expect(lines).toHaveLength(5);
    expect(res.text).toContain('INV-AAAA1111,Ada Lovelace,12/10/2026,12/20/2026,,Roof repair,Labor,Two hours,2,50.00,100.00,,10.00,USD');
    expect(res.text).toContain('INV-AAAA1111,Ada Lovelace,12/10/2026,12/20/2026,,Roof repair,Parts,,1,33.33,33.33,,3.33,USD');
    expect(res.text).not.toContain('INV-CCCC1111');
    expect(res.text).not.toContain('INV-DDDD1111');

    const explicit = await request(app('admin'))
      .get('/api/customer-workflows/invoices/export?format=quickbooks&status=void');
    expect(explicit.text).toContain('INV-CCCC1111');
  });

  it('xero: template headings, accountCode/taxType/dateFormat honoured', async () => {
    const res = await request(app('admin'))
      .get('/api/customer-workflows/invoices/export?format=xero&accountCode=210&taxType=Tax%20on%20Sales&dateFormat=iso&status=sent');
    expect(res.status).toBe(200);
    const lines = res.text.trim().split('\r\n');
    expect(lines[0]).toBe(
      '*ContactName,EmailAddress,*InvoiceNumber,Reference,*InvoiceDate,*DueDate,*Description,*Quantity,*UnitAmount,*AccountCode,*TaxType,TaxAmount,Currency',
    );
    expect(lines[1]).toBe(
      'Ada Lovelace,ada@example.com,INV-AAAA1111,Roof repair,2026-12-10,2026-12-20,Labor — Two hours,2,50.00,210,Tax on Sales,10.00,USD',
    );
  });

  it('empty export is a header-only CSV, not an error', async () => {
    const res = await request(app('admin')).get('/api/customer-workflows/invoices/export?status=failed');
    expect(res.status).toBe(200);
    expect(res.headers['x-invoice-count']).toBe('0');
    expect(res.text.trim().split('\r\n')).toHaveLength(1);
  });
});

describe('invoice export builder (pure)', () => {
  it('overdue is derived for display; void balance is zero', () => {
    const rows = [
      { ...baseInvoice, id: 'aaaa1111-x', status: 'sent' },
      { ...baseInvoice, id: 'cccc1111-x', status: 'void' },
    ];
    const csv = buildInvoiceExportCsv(rows, { format: 'summary' }, new Date('2026-12-23T00:00:00Z'));
    expect(csv).toContain(',sent,overdue,');
    const voidLine = csv.split('\r\n').find((l) => l.includes('cccc1111'))!;
    expect(voidLine.split(',')[18]).toBe('0.00');
  });

  it('CSV injection and quoting are neutralized; numbers stay numeric', () => {
    expect(csvCell('=2+5')).toBe("'=2+5");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell('-12.30')).toBe('-12.30');
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    const rows = [{ ...baseInvoice, id: 'aaaa1111-x', status: 'sent', title: '=HYPERLINK("x")' }];
    expect(buildInvoiceExportCsv(rows, { format: 'summary' })).toContain(`"'=HYPERLINK(""x"")"`);
  });

  it('cents and invoice numbers are exact/deterministic', () => {
    expect(centsToDecimal(5)).toBe('0.05');
    expect(centsToDecimal(-12345)).toBe('-123.45');
    expect(centsToDecimal(100000)).toBe('1000.00');
    expect(invoiceNumberFor({ id: 'aaaa1111-2222' })).toBe('INV-AAAA1111');
  });

  it('query parser: date-only to means end of day', () => {
    const f = parseInvoiceExportQuery({ from: '2026-12-01', to: '2026-12-31', status: 'paid, overdue' });
    expect(f.from?.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(f.to?.toISOString()).toBe('2026-12-31T23:59:59.999Z');
    expect(f.statuses).toEqual(['paid', 'overdue']);
  });
});
