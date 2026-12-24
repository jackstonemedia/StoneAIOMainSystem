/**
 * Customer workflows routes — Unified Phase 5.
 * Authed: /api/customer-workflows/* (mounted after resolveWorkspace).
 * Public: /api/public/customer-workflows/* (token links, mounted
 * before resolveWorkspace; the token is the only credential and is
 * sha256-hashed at rest).
 *
 * Sales decoupling (2026-12-23): creates need no deal — contactId /
 * companyId / dealId / estimateId / jobId are all optional (validated
 * workspace-scoped in the service). Lists accept search, status,
 * sort, direction, page, limit, companyId (+estimateId/jobId where
 * relevant) and then return {items,total,page,limit,totalPages,
 * totals}; the legacy deal-panel call (dealId/contactId only, +status
 * for jobs) still returns a plain array. Invalid query values 400.
 */
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import * as svc from '../services/customer-workflows.service.js';
import { CustomerWorkflowError } from '../services/customer-workflows.service.js';
import { exportInvoices, parseInvoiceExportQuery } from '../services/invoice-export.service.js';
import { requireRole } from '../middleware/requireRole.js';

const lineItem = z.object({
  name: z.string().min(1).max(300),
  description: z.string().max(1000).nullish(),
  quantity: z.number().positive().max(100_000).optional(),
  unitPriceCents: z.number().int().min(0).max(100_000_000).optional(),
  unitPrice: z.number().min(0).max(1_000_000).optional(),
});

const createEstimateSchema = {
  body: z.object({
    dealId: z.string().min(1).nullish(),
    contactId: z.string().min(1).nullish(),
    companyId: z.string().min(1).nullish(),
    title: z.string().max(300).optional(),
    notes: z.string().max(5000).nullish(),
    taxRateBps: z.number().int().min(0).max(10_000).optional(),
    currency: z.string().length(3).nullish(),
    expiresAt: z.string().datetime().nullish(),
    lineItems: z.array(lineItem).min(1).max(100).optional(),
    amountCents: z.number().int().positive().max(100_000_000).optional(),
  }),
};

const createJobSchema = {
  body: z.object({
    title: z.string().min(1).max(300),
    dealId: z.string().nullish(),
    contactId: z.string().nullish(),
    companyId: z.string().nullish(),
    estimateId: z.string().nullish(),
    appointmentId: z.string().nullish(),
    scheduledStart: z.string().datetime().nullish(),
    scheduledEnd: z.string().datetime().nullish(),
    assigneeIds: z.array(z.string()).max(50).optional(),
    notes: z.string().max(5000).nullish(),
  }),
};

const updateJobSchema = {
  body: z.object({
    status: z.enum(['scheduled', 'in_progress', 'completed', 'cancelled']),
    completionNotes: z.string().max(5000).nullish(),
    assigneeIds: z.array(z.string()).max(50).optional(),
    appointmentId: z.string().nullish(),
    scheduledStart: z.string().datetime().nullish(),
    scheduledEnd: z.string().datetime().nullish(),
  }),
};

const createJobTaskSchema = {
  body: z.object({
    title: z.string().min(1).max(300),
    description: z.string().max(5000).nullish(),
    dueDate: z.string().datetime().nullish(),
    assigneeId: z.string().nullish(),
    priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
  }),
};

const createInvoiceSchema = {
  body: z.object({
    dealId: z.string().nullish(),
    contactId: z.string().min(1).nullish(),
    companyId: z.string().min(1).nullish(),
    estimateId: z.string().nullish(),
    jobId: z.string().nullish(),
    title: z.string().max(300).optional(),
    notes: z.string().max(5000).nullish(),
    taxRateBps: z.number().int().min(0).max(10_000).optional(),
    currency: z.string().length(3).nullish(),
    dueDate: z.string().datetime().nullish(),
    lineItems: z.array(lineItem).min(1).max(100).optional(),
    amountCents: z.number().int().positive().max(100_000_000).optional(),
  }),
};


const updateEstimateSchema = {
  body: z.object({
    contactId: z.string().min(1).nullish(),
    companyId: z.string().min(1).nullish(),
    title: z.string().min(1).max(300).optional(),
    notes: z.string().max(5000).nullish(),
    taxRateBps: z.number().int().min(0).max(10_000).optional(),
    expiresAt: z.string().datetime().nullish(),
    lineItems: z.array(lineItem).min(1).max(100).optional(),
  }),
};
const updateInvoiceSchema = {
  body: z.object({
    contactId: z.string().min(1).nullish(),
    companyId: z.string().min(1).nullish(),
    title: z.string().min(1).max(300).optional(),
    notes: z.string().max(5000).nullish(),
    taxRateBps: z.number().int().min(0).max(10_000).optional(),
    dueDate: z.string().datetime().nullish(),
    lineItems: z.array(lineItem).min(1).max(100).optional(),
  }),
};
const updateJobDetailsSchema = {
  body: z.object({
    title: z.string().min(1).max(300).optional(),
    contactId: z.string().min(1).nullish(),
    companyId: z.string().min(1).nullish(),
    scheduledStart: z.string().datetime().nullish(),
    scheduledEnd: z.string().datetime().nullish(),
    notes: z.string().max(5000).nullish(),
  }),
};

const decisionSchema = {
  body: z.object({
    name: z.string().max(200).optional(),
    note: z.string().max(2000).optional(),
  }),
};

function sendErr(res: Response, e: unknown) {
  if (e instanceof CustomerWorkflowError) {
    return res.status(e.status).json({ error: e.message, code: e.code });
  }
  console.error('[CustomerWorkflows API]', e);
  return res.status(500).json({ error: e instanceof Error ? e.message : 'Something went wrong.' });
}

const ws = (req: Request) => (req as unknown as { workspaceId: string }).workspaceId;
const user = (req: Request) => (req as unknown as { userId?: string }).userId || 'system';
const q = (req: Request, key: string) =>
  typeof req.query[key] === 'string' ? (req.query[key] as string) : undefined;

/** Sales list query: only known keys reach the service. */
const listQuery = (req: Request) => ({
  dealId: q(req, 'dealId'),
  contactId: q(req, 'contactId'),
  companyId: q(req, 'companyId'),
  estimateId: q(req, 'estimateId'),
  jobId: q(req, 'jobId'),
  status: q(req, 'status'),
  search: q(req, 'search'),
  sort: q(req, 'sort'),
  direction: q(req, 'direction'),
  page: q(req, 'page'),
  limit: q(req, 'limit'),
  envelope: q(req, 'envelope'),
});

const router = Router();

router.get('/estimates', async (req, res) => {
  try { res.json(await svc.listEstimates(ws(req), listQuery(req))); }
  catch (e) { sendErr(res, e); }
});
router.post('/estimates', validate(createEstimateSchema), async (req, res) => {
  try { res.status(201).json(await svc.createEstimate(ws(req), user(req), req.body)); }
  catch (e) { sendErr(res, e); }
});
router.patch('/estimates/:id', validate(updateEstimateSchema), async (req, res) => {
  try { res.json(await svc.updateEstimate(ws(req), user(req), req.params.id, req.body)); }
  catch (e) { sendErr(res, e); }
});
router.delete('/estimates/:id', async (req, res) => {
  try { res.json(await svc.deleteEstimate(ws(req), req.params.id)); }
  catch (e) { sendErr(res, e); }
});
router.post('/estimates/:id/send', async (req, res) => {
  try { res.json(await svc.sendEstimate(ws(req), user(req), req.params.id)); }
  catch (e) { sendErr(res, e); }
});

router.get('/jobs', async (req, res) => {
  try { res.json(await svc.listJobs(ws(req), listQuery(req))); }
  catch (e) { sendErr(res, e); }
});
router.post('/jobs', validate(createJobSchema), async (req, res) => {
  try { res.status(201).json(await svc.createJob(ws(req), user(req), req.body)); }
  catch (e) { sendErr(res, e); }
});
router.patch('/jobs/:id', validate(updateJobDetailsSchema), async (req, res) => {
  try { res.json(await svc.updateJob(ws(req), user(req), req.params.id, req.body)); }
  catch (e) { sendErr(res, e); }
});
router.patch('/jobs/:id/status', validate(updateJobSchema), async (req, res) => {
  try { res.json(await svc.updateJobStatus(ws(req), user(req), req.params.id, req.body)); }
  catch (e) { sendErr(res, e); }
});
router.post('/jobs/:id/tasks', validate(createJobTaskSchema), async (req, res) => {
  try { res.status(201).json(await svc.createJobTask(ws(req), user(req), req.params.id, req.body)); }
  catch (e) { sendErr(res, e); }
});

// Invoice CSV export (Step 6.2a): summary / quickbooks / xero layouts,
// workspace-scoped, admin/owner only (bulk financial data leaves the
// workspace). Filters: format, status (comma list, incl. derived
// overdue), from/to (created date, inclusive), dealId, contactId,
// accountCode + taxType (Xero), dateFormat (us|eu|iso). See
// docs/invoice-export.md. Registered before /invoices/:id/* so
// "export" is never read as an invoice id.
router.get('/invoices/export', requireRole('admin', 'owner'), async (req, res) => {
  try {
    const filters = parseInvoiceExportQuery(req.query as Record<string, unknown>);
    const result = await exportInvoices(ws(req), filters);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Invoice-Count', String(result.invoiceCount));
    res.setHeader('X-Invoice-Total-Cents', String(result.totals.totalCents));
    res.setHeader('X-Invoice-Balance-Due-Cents', String(result.totals.balanceDueCents));
    res.send(result.csv);
  } catch (e) { sendErr(res, e); }
});
router.get('/invoices', async (req, res) => {
  try { res.json(await svc.listInvoices(ws(req), listQuery(req))); }
  catch (e) { sendErr(res, e); }
});
router.post('/invoices', validate(createInvoiceSchema), async (req, res) => {
  try { res.status(201).json(await svc.createInvoice(ws(req), user(req), req.body)); }
  catch (e) { sendErr(res, e); }
});
router.patch('/invoices/:id', validate(updateInvoiceSchema), async (req, res) => {
  try { res.json(await svc.updateInvoice(ws(req), user(req), req.params.id, req.body)); }
  catch (e) { sendErr(res, e); }
});
router.delete('/invoices/:id', async (req, res) => {
  try { res.json(await svc.deleteInvoice(ws(req), req.params.id)); }
  catch (e) { sendErr(res, e); }
});
router.post('/invoices/:id/send', async (req, res) => {
  try { res.json(await svc.sendInvoice(ws(req), user(req), req.params.id)); }
  catch (e) { sendErr(res, e); }
});
// Mark-paid/void change the money record itself — admin/owner only
// (members may create and send; Step 5.5 matrix).
router.post('/invoices/:id/mark-paid', requireRole('admin'), async (req, res) => {
  try { res.json(await svc.markInvoicePaid(ws(req), user(req), req.params.id)); }
  catch (e) { sendErr(res, e); }
});
router.post('/invoices/:id/void', requireRole('admin'), async (req, res) => {
  try { res.json(await svc.voidInvoice(ws(req), user(req), req.params.id)); }
  catch (e) { sendErr(res, e); }
});

export default router;

// ── Public token links (no auth; token is the credential) ────────────────────
export const publicCustomerWorkflowsRouter = Router();

publicCustomerWorkflowsRouter.get('/estimate/:token', async (req, res) => {
  try { res.json(await svc.getPublicEstimate(req.params.token)); }
  catch (e) { sendErr(res, e); }
});
publicCustomerWorkflowsRouter.post('/estimate/:token/approve', validate(decisionSchema), async (req, res) => {
  try { res.json(await svc.decidePublicEstimate(req.params.token, 'approved', req.body ?? {})); }
  catch (e) { sendErr(res, e); }
});
publicCustomerWorkflowsRouter.post('/estimate/:token/decline', validate(decisionSchema), async (req, res) => {
  try { res.json(await svc.decidePublicEstimate(req.params.token, 'declined', req.body ?? {})); }
  catch (e) { sendErr(res, e); }
});
publicCustomerWorkflowsRouter.get('/invoice/:token', async (req, res) => {
  try { res.json(await svc.getPublicInvoice(req.params.token)); }
  catch (e) { sendErr(res, e); }
});
