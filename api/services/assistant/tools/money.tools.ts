/**
 * Money tools for the Stone AI Assistant (Step 5.7) — Estimates, Jobs,
 * Invoices. Same services as the HTTP routes; no parallel logic.
 *
 * Safety shape (deliberate):
 *  - Reads are viewer-level (a read-only teammate can ask "who owes me
 *    money?") and always workspace-scoped through the service layer.
 *  - Creates produce DRAFTS only and carry requiresExplicitApproval, so
 *    the mode gate queues them for exact approval in every mode —
 *    including Full autonomy. The approval card shows the exact args
 *    (customer ids, line items/amount, due date).
 *  - There is intentionally NO send / mark-paid / void / charge tool.
 *    Sending money documents stays a human action in Sales until Jack
 *    approves assistant sends; the draft result says so plainly.
 */
import { db } from '../../../../infrastructure/database/client.js';
import * as money from '../../customer-workflows.service.js';
import { formatMoney, presentEstimate, presentInvoice, presentJob } from '../../customer-workflows.service.js';
import type { ToolDefinition } from './types.js';

const lineItemsParam = {
  type: 'array',
  description:
    'Line items: [{name, quantity?, unitPriceCents? (preferred, exact cents) or unitPrice? (dollars), description?}]. ' +
    'Alternatively pass amountCents for a single-line total.',
  items: { type: 'object' },
};

function summarizeEstimate(row: any) {
  return {
    id: row.id,
    title: row.title,
    status: row.displayStatus ?? row.status,
    customer: row.customerName ?? null,
    contactId: row.contactId ?? null,
    companyId: row.companyId ?? null,
    dealId: row.dealId ?? null,
    total: formatMoney(row.totalCents ?? 0, row.currency || 'USD'),
    totalCents: row.totalCents ?? 0,
    currency: row.currency || 'USD',
    expiresAt: row.expiresAt ?? null,
    createdAt: row.createdAt ?? null,
  };
}

function summarizeInvoice(row: any) {
  const balanceCents = Math.max(0, (row.totalCents ?? 0) - (row.amountPaidCents ?? 0));
  return {
    id: row.id,
    title: row.title,
    status: row.displayStatus ?? row.status,
    customer: row.customerName ?? null,
    contactId: row.contactId ?? null,
    companyId: row.companyId ?? null,
    dealId: row.dealId ?? null,
    total: formatMoney(row.totalCents ?? 0, row.currency || 'USD'),
    totalCents: row.totalCents ?? 0,
    amountPaidCents: row.amountPaidCents ?? 0,
    balanceDue: formatMoney(balanceCents, row.currency || 'USD'),
    balanceDueCents: balanceCents,
    currency: row.currency || 'USD',
    dueDate: row.dueDate ?? null,
    createdAt: row.createdAt ?? null,
    // Never surface pay links through the assistant; payment state only.
    paymentConfigured: row.paymentConfigured ?? false,
  };
}

function summarizeJob(row: any) {
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    customer: row.customerName ?? null,
    contactId: row.contactId ?? null,
    companyId: row.companyId ?? null,
    dealId: row.dealId ?? null,
    estimateId: row.estimateId ?? null,
    scheduledStart: row.scheduledStart ?? null,
    scheduledEnd: row.scheduledEnd ?? null,
    createdAt: row.createdAt ?? null,
  };
}

const listParams = (statuses: string) => ({
  type: 'object',
  properties: {
    status: { type: 'string', description: `Optional status filter (${statuses}).` },
    search: { type: 'string', description: 'Optional search over title/customer.' },
    contactId: { type: 'string', description: 'Optional: only records for this contact.' },
    companyId: { type: 'string', description: 'Optional: only records for this company.' },
    limit: { type: 'number', description: 'Max results (default 20, max 50).' },
  },
});

function listArgs(args: any) {
  return {
    status: args?.status,
    search: args?.search,
    contactId: args?.contactId,
    companyId: args?.companyId,
    envelope: 'true',
    page: '1',
    limit: String(Math.min(Math.max(Number(args?.limit) || 20, 1), 50)),
  };
}

export const moneyTools: ToolDefinition[] = [
  {
    name: 'list_estimates',
    description: 'List estimates in the current workspace (status, customer, total, expiry). Read-only.',
    risk: 'read',
    minimumRole: 'viewer',
    parameters: listParams('draft|sent|approved|declined|expired'),
    execute: async (args, ctx) => {
      const result: any = await money.listEstimates(ctx.workspaceId, listArgs(args));
      const items = Array.isArray(result) ? result : result.items ?? [];
      return { estimates: items.map(summarizeEstimate), total: result.total ?? items.length, totals: result.totals ?? null };
    },
  },
  {
    name: 'list_invoices',
    description: 'List customer invoices in the current workspace (status incl. overdue, customer, total, balance due, due date). Read-only.',
    risk: 'read',
    minimumRole: 'viewer',
    parameters: listParams('draft|sent|paid|void|overdue'),
    execute: async (args, ctx) => {
      const result: any = await money.listInvoices(ctx.workspaceId, listArgs(args));
      const items = Array.isArray(result) ? result : result.items ?? [];
      return { invoices: items.map(summarizeInvoice), total: result.total ?? items.length, totals: result.totals ?? null };
    },
  },
  {
    name: 'list_jobs',
    description: 'List service jobs in the current workspace (status, customer, schedule). Read-only.',
    risk: 'read',
    minimumRole: 'viewer',
    parameters: listParams('scheduled|in_progress|completed|cancelled'),
    execute: async (args, ctx) => {
      const result: any = await money.listJobs(ctx.workspaceId, listArgs(args));
      const items = Array.isArray(result) ? result : result.items ?? [];
      return { jobs: items.map(summarizeJob), total: result.total ?? items.length };
    },
  },
  {
    name: 'get_estimate',
    description: 'Get one estimate by id, with line items. Workspace-scoped: ids from another workspace are not found.',
    risk: 'read',
    minimumRole: 'viewer',
    parameters: {
      type: 'object',
      properties: { estimateId: { type: 'string', description: 'The estimate id.' } },
      required: ['estimateId'],
    },
    execute: async (args, ctx) => {
      const row = await (db as any).estimate.findFirst({
        where: { id: args.estimateId, workspaceId: ctx.workspaceId },
        include: { contact: true, company: true, deal: true },
      });
      if (!row) throw new Error(`Estimate ${args.estimateId} not found in this workspace.`);
      const presented = presentEstimate(row);
      return { ...summarizeEstimate(presented), lineItems: presented.lineItems, notes: presented.notes ?? null };
    },
  },
  {
    name: 'get_invoice',
    description: 'Get one customer invoice by id, with line items and balance due. Workspace-scoped.',
    risk: 'read',
    minimumRole: 'viewer',
    parameters: {
      type: 'object',
      properties: { invoiceId: { type: 'string', description: 'The invoice id.' } },
      required: ['invoiceId'],
    },
    execute: async (args, ctx) => {
      const row = await (db as any).customerInvoice.findFirst({
        where: { id: args.invoiceId, workspaceId: ctx.workspaceId },
        include: { contact: true, company: true, deal: true },
      });
      if (!row) throw new Error(`Invoice ${args.invoiceId} not found in this workspace.`);
      const presented = presentInvoice(row);
      return { ...summarizeInvoice(presented), lineItems: presented.lineItems, notes: presented.notes ?? null };
    },
  },
  {
    name: 'get_job',
    description: 'Get one service job by id. Workspace-scoped.',
    risk: 'read',
    minimumRole: 'viewer',
    parameters: {
      type: 'object',
      properties: { jobId: { type: 'string', description: 'The job id.' } },
      required: ['jobId'],
    },
    execute: async (args, ctx) => {
      const row = await (db as any).serviceJob.findFirst({
        where: { id: args.jobId, workspaceId: ctx.workspaceId },
        include: { contact: true, company: true, deal: true },
      });
      if (!row) throw new Error(`Job ${args.jobId} not found in this workspace.`);
      const presented = presentJob(row);
      return { ...summarizeJob(presented), notes: presented.notes ?? null, assigneeIds: presented.assigneeIds ?? [] };
    },
  },
  {
    name: 'sales_summary',
    description:
      'Money summary for the workspace: outstanding + overdue invoice balances with the customers who owe, ' +
      'estimates awaiting a decision, paid in the last 30 days, open jobs. Real aggregates only. Read-only.',
    risk: 'read',
    minimumRole: 'viewer',
    parameters: { type: 'object', properties: {} },
    execute: async (_args, ctx) => {
      const now = new Date();
      const [invoices, estimates, jobs] = await Promise.all([
        (db as any).customerInvoice.findMany({
          where: { workspaceId: ctx.workspaceId },
          include: { contact: true, company: true },
          orderBy: { dueDate: 'asc' },
        }),
        (db as any).estimate.findMany({
          where: { workspaceId: ctx.workspaceId, status: 'sent' },
          include: { contact: true, company: true },
        }),
        (db as any).serviceJob.findMany({
          where: { workspaceId: ctx.workspaceId, status: { in: ['scheduled', 'in_progress'] } },
        }),
      ]);
      const presented = invoices.map((r: any) => summarizeInvoice(presentInvoice(r, now)));
      const outstanding = presented.filter((i: any) => i.status === 'sent' || i.status === 'overdue');
      const overdue = presented.filter((i: any) => i.status === 'overdue');
      const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      const paid30 = invoices.filter(
        (r: any) => r.status === 'paid' && r.paidAt && new Date(r.paidAt) >= thirtyDaysAgo,
      );
      const sum = (rows: any[], key: string) => rows.reduce((s, r) => s + (r[key] || 0), 0);
      return {
        currencyNote: 'Totals sum each record in its own currency; check per-invoice currency when mixed.',
        outstandingCount: outstanding.length,
        outstandingCents: sum(outstanding, 'balanceDueCents'),
        overdueCount: overdue.length,
        overdueCents: sum(overdue, 'balanceDueCents'),
        whoOwes: outstanding.slice(0, 20).map((i: any) => ({
          invoiceId: i.id, customer: i.customer, balanceDue: i.balanceDue,
          status: i.status, dueDate: i.dueDate,
        })),
        estimatesAwaitingDecision: estimates.length,
        estimatesAwaitingCents: sum(estimates, 'totalCents'),
        paidLast30DaysCount: paid30.length,
        paidLast30DaysCents: sum(paid30, 'amountPaidCents'),
        openJobs: jobs.length,
      };
    },
  },
  {
    name: 'create_estimate_draft',
    description:
      'Create a DRAFT estimate (never sent). Requires the user\'s exact approval before it runs. ' +
      'Give contactId/companyId/dealId (any one, optional) plus lineItems or amountCents. ' +
      'After creation the user reviews and sends it from Sales.',
    risk: 'write',
    minimumRole: 'member',
    requiresExplicitApproval: true,
    parameters: {
      type: 'object',
      properties: {
        contactId: { type: 'string', description: 'Customer contact id (optional).' },
        companyId: { type: 'string', description: 'Customer company id (optional).' },
        dealId: { type: 'string', description: 'Deal to link/copy line items from (optional).' },
        title: { type: 'string', description: 'Estimate title.' },
        notes: { type: 'string', description: 'Notes shown on the estimate.' },
        taxRateBps: { type: 'number', description: 'Tax rate in basis points (825 = 8.25%). Default 0.' },
        currency: { type: 'string', description: '3-letter currency (default: workspace currency).' },
        expiresAt: { type: 'string', description: 'Expiry date (ISO 8601).' },
        amountCents: { type: 'number', description: 'Single-line total in cents (instead of lineItems).' },
        lineItems: lineItemsParam,
      },
    },
    execute: async (args, ctx) => {
      const row: any = await money.createEstimate(ctx.workspaceId, ctx.userId, {
        dealId: args.dealId ?? null,
        contactId: args.contactId ?? null,
        companyId: args.companyId ?? null,
        title: args.title,
        notes: args.notes ?? null,
        taxRateBps: args.taxRateBps,
        currency: args.currency ?? null,
        expiresAt: args.expiresAt ?? null,
        lineItems: args.lineItems,
        amountCents: args.amountCents,
      });
      return {
        ...summarizeEstimate(row),
        draft: true,
        sent: false,
        nextStep: 'Draft created — not sent. Review and send it from Sales → Estimates.',
      };
    },
  },
  {
    name: 'create_invoice_draft',
    description:
      'Create a DRAFT customer invoice (never sent, never charged). Requires the user\'s exact approval before it runs. ' +
      'Give contactId/companyId/dealId/estimateId/jobId (any, optional) plus lineItems or amountCents. ' +
      'After creation the user reviews and sends it from Sales.',
    risk: 'write',
    minimumRole: 'member',
    requiresExplicitApproval: true,
    parameters: {
      type: 'object',
      properties: {
        contactId: { type: 'string', description: 'Customer contact id (optional).' },
        companyId: { type: 'string', description: 'Customer company id (optional).' },
        dealId: { type: 'string', description: 'Deal to link/copy line items from (optional).' },
        estimateId: { type: 'string', description: 'Estimate to invoice from (optional).' },
        jobId: { type: 'string', description: 'Job to invoice from (optional).' },
        title: { type: 'string', description: 'Invoice title.' },
        notes: { type: 'string', description: 'Notes shown on the invoice.' },
        taxRateBps: { type: 'number', description: 'Tax rate in basis points (825 = 8.25%). Default 0.' },
        currency: { type: 'string', description: '3-letter currency (default: workspace currency).' },
        dueDate: { type: 'string', description: 'Due date (ISO 8601). Default: 7 days.' },
        amountCents: { type: 'number', description: 'Single-line total in cents (instead of lineItems).' },
        lineItems: lineItemsParam,
      },
    },
    execute: async (args, ctx) => {
      const row: any = await money.createInvoice(ctx.workspaceId, ctx.userId, {
        dealId: args.dealId ?? null,
        contactId: args.contactId ?? null,
        companyId: args.companyId ?? null,
        estimateId: args.estimateId ?? null,
        jobId: args.jobId ?? null,
        title: args.title,
        notes: args.notes ?? null,
        taxRateBps: args.taxRateBps,
        currency: args.currency ?? null,
        dueDate: args.dueDate ?? null,
        lineItems: args.lineItems,
        amountCents: args.amountCents,
      });
      return {
        ...summarizeInvoice(row),
        draft: true,
        sent: false,
        charged: false,
        nextStep: row.paymentConfigured
          ? 'Draft created — not sent and nobody was charged. Review and send it from Sales → Invoices; the pay link goes to your connected Stripe account.'
          : 'Draft created — not sent and nobody was charged. Stripe Connect is not ready, so sending will not include an online pay link until it is connected. Review and send from Sales → Invoices.',
      };
    },
  },
  {
    name: 'create_job',
    description:
      'Create a service job. Requires the user\'s exact approval before it runs. ' +
      'Optionally link contactId/companyId/dealId/estimateId and a schedule.',
    risk: 'write',
    minimumRole: 'member',
    requiresExplicitApproval: true,
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Job title.' },
        contactId: { type: 'string', description: 'Customer contact id (optional).' },
        companyId: { type: 'string', description: 'Customer company id (optional).' },
        dealId: { type: 'string', description: 'Deal to link (optional).' },
        estimateId: { type: 'string', description: 'Estimate this job came from (optional).' },
        scheduledStart: { type: 'string', description: 'Scheduled start (ISO 8601).' },
        scheduledEnd: { type: 'string', description: 'Scheduled end (ISO 8601).' },
        notes: { type: 'string', description: 'Job notes.' },
      },
      required: ['title'],
    },
    execute: async (args, ctx) => {
      const row: any = await money.createJob(ctx.workspaceId, ctx.userId, {
        title: args.title,
        dealId: args.dealId ?? null,
        contactId: args.contactId ?? null,
        companyId: args.companyId ?? null,
        estimateId: args.estimateId ?? null,
        scheduledStart: args.scheduledStart ?? null,
        scheduledEnd: args.scheduledEnd ?? null,
        notes: args.notes ?? null,
      });
      return { ...summarizeJob(row), nextStep: 'Job created. See it in Sales → Jobs.' };
    },
  },
];
