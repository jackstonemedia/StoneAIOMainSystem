# Unified Phase 5 — Essential customer workflows (gap-only, Blueprint)

Base: main `4b49a4e`. Branch `agent/unified-phase5`.
Locked: no SMS, Gmail-only, Stripe customer invoicing distinct from the
Stone subscription, Graphite themes, full-bleed.

## Goal
A service business can run the money/work loop inside Stone AIO:
deal → estimate (line items) → customer approves via public link →
job (scheduled → in progress → completed, linked contact/deal/
appointment/assignees/tasks) → customer invoice → paid/overdue →
receipt. Only genuine gaps are built; what exists is reused.

## Verified existing (do not rebuild)
- Deals + `OpportunityLineItem` CRUD (`opportunities.service.ts:1044+`),
  pipeline/stages, won/lost, activity log, unified timeline
  (`crm-timeline.service.ts`: contact/deal/company; kinds incl.
  document/appointment/task/opportunity).
- `CrmDocument` text documents with contact/company/deal FKs (Slice D),
  mounted documents tab, timeline document kind. No binary storage.
- Appointments (contact/deal/company FKs, Slice D), Tasks
  (contact/company/deal/appointment FKs, assigneeId, unified views Slice C).
- Gmail send (`sendGmailMessage`), DND guard
  (`assertEmailRecipientNotDnd`), notifications `notify()` (Slice F),
  trigger outbox `emitTrigger` (Slice E), hashed public tokens
  (access links: sha256 at rest, raw shown once).
- Stripe subscription billing + webhook signature/idempotency; a CRM
  invoice endpoint `POST /api/stripe/create-payment-intent` exists but
  is fire-and-forget (see gaps). Baseline targeted tests green:
  crm-documents 12/12, opportunity-events 5/5.

## Genuine gaps (measured in code)
1. **No estimate/proposal at all** — no model, route, or UI (grep:
   only AI "proposal" text + a pipeline stage named Proposal).
2. **No job record/lifecycle** — appointments/tasks/deals exist but
   nothing represents the work itself or its completion.
3. **Customer invoicing has no local record**: the Stripe endpoint
   creates+emails a Stripe invoice from a manual amount (ignores line
   items), stores nothing, so no status/overdue/receipt/list in-app;
   no-key returns 500 (not the honest 503 used elsewhere); the only
   UI (`InvoiceModal.tsx`) is orphaned (zero importers).
4. **Webhook misattribution**: `invoice.paid` resolves the workspace
   by `stripeCustomerId` — that is the workspace's own *subscription*
   customer, not the CRM customer — so `payment.received` never fires
   for CRM invoices; `invoice.payment_failed` would mark the Stone
   subscription past_due for a customer's failed invoice. Paying a
   CRM invoice also force-moves the deal to a won stage.
5. Timeline has no estimate/invoice/job kinds; trigger catalog has no
   estimate/job events (`payment.received` exists but unreachable
   for CRM invoices per #4).

## Build (smallest coherent)
- Schema (additive, idempotent migration): `Estimate`,
  `CustomerInvoice`, `ServiceJob` (+ `Task.jobId`). Money in integer
  cents; line items snapshotted as JSON from the deal's
  `OpportunityLineItem`s (fallback: one line from deal amount; custom
  lines allowed). Public tokens hashed (sha256), raw only in the
  emailed link / send response; token regenerated on each send.
  Each estimate/invoice also creates a canonical `CrmDocument`
  (contact/company/deal linked) so documents/timeline/search reuse
  holds. Status history via `OpportunityActivityLog` + `ContactEvent`
  (existing timeline sources) + new timeline kinds.
- Service `api/services/customer-workflows.service.ts` +
  routes `api/routes/customer-workflows.routes.ts`:
  authed `/api/customer-workflows/*` (workspace-scoped, Zod),
  public `/api/public/customer-workflows/{estimate,invoice}/:token`
  (view + approve/decline; invoice view = status/receipt + Stripe
  hosted pay link when present).
  - Estimate: create from deal → send via Gmail (DND-guarded; no
    Gmail = honest 422, stays draft) → public approve/decline
    (idempotent same-decision, 409 opposite, expiry honoured).
    Approval auto-creates a scheduled `ServiceJob` for the deal.
  - Job: create (deal/contact/company/appointment/assignees
    workspace-validated), status transitions
    scheduled→in_progress→completed/cancelled, completion notes,
    linked tasks create/list (`Task.jobId`).
  - Invoice: create from deal or approved estimate; send via Gmail
    with public status link; when `STRIPE_SECRET_KEY` is set also
    create Stripe customer (workspace-metadata matched, never reuse
    another workspace's customer) + per-line invoice items + hosted
    invoice, metadata `{customerInvoiceId, workspaceId, dealId}`;
    when not set, send still works and the response/UI say online
    payment is not configured (`paymentConfigured:false`) — no fake
    pay link. Overdue derived on read (sent + past due). Manual
    mark-paid (cash/offline) + receipt email via Gmail best-effort.
  - Legacy `POST /api/stripe/create-payment-intent` rerouted onto
    the new record+send (compat response), honest 503 when Stripe
    is required-but-absent is replaced by the Gmail send path;
    orphaned `InvoiceModal.tsx` deleted (panel supersedes it).
  - Webhook: `invoice.paid`/`payment_failed` first resolve a
    `CustomerInvoice` by metadata id / stripeInvoiceId → update
    status/paidAt, emit `payment.received`/`payment.failed` for the
    invoice's workspace, notify, timeline, Gmail receipt
    (best-effort). Subscription handling unchanged for Stone's own
    invoices; customer invoices never touch plan/past_due/deal stage.
- Events added to the catalog WITH emit sites (Slice B honesty):
  `estimate.sent`, `estimate.approved`, `estimate.declined`,
  `invoice.sent`, `job.created`, `job.completed`
  (`payment.received` reused for invoice paid).
- UI: `CustomerWorkflowsPanel` on OpportunityDetail (estimates /
  invoices / jobs for the deal: create, send, status, job advance/
  complete, mark paid) in existing theme tokens; public
  `/estimate/:token` + `/invoice/:token` pages (approve/decline,
  pay/receipt) outside the app shell, Graphite styling.

## Acceptance
- Workspace isolation: cross-workspace deal/contact/appointment/
  assignee/estimate/invoice/job ids 404; public token reveals only
  its own record; token hash never returned.
- DND contact: send refused, nothing sent, status unchanged.
- No Gmail: honest error, draft preserved. No Stripe key: invoice
  sends via Gmail, `paymentConfigured:false`, no hosted URL invented.
- Approval idempotent; decline after approve 409; expired 410.
- Webhook paid → invoice paid + `payment.received` + receipt attempt;
  subscription invoices unaffected (existing billing tests green).
- Typecheck (root+server), build, targeted + full suite, screenshots
  (Graphite) of panel + public approval page.
- Software Map §12.72, roadmap/matrix/audit updated.

## Out of scope
Tax engine (single optional tax rate only), partial payments,
recurring customer invoices, PDF generation (Stripe hosted/PDF link
when configured; public page otherwise), binary document storage,
SMS (locked out), customer landing/funnels (parked).
