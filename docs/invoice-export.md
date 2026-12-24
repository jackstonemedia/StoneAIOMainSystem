# Invoice export (Step 6.2a)

Workspace-scoped CSV export of customer invoices. This is an **export**,
not a QuickBooks/Xero sync: nothing is pushed to an accounting system, no
external ids are written back, and re-importing the same file into
QuickBooks/Xero can double-book if the tool does not reject the invoice
numbers as duplicates. Sync (6.2b) is separate, later work.

## Endpoint

```
GET /api/customer-workflows/invoices/export
```

- Auth: signed-in workspace member with role **admin or owner**
  (`requireRole('admin','owner')`); members get 403. The export is
  always scoped to the caller's workspace.
- Response: `text/csv` attachment, `Cache-Control: no-store`, plus
  `X-Invoice-Count`, `X-Invoice-Total-Cents`,
  `X-Invoice-Balance-Due-Cents` headers for reconciliation without
  opening the file.
- Cap: 10,000 invoices per export; larger matches return 413 with a
  message to narrow by date/status and export in parts.
- UI: **Export CSV** button on the deal page's Customer invoices panel
  (summary layout, that deal only). Workspace-wide and accounting
  layouts are API-only for now — there is no standalone Sales/Invoices
  page to hang them on yet.

### Query parameters

| Param | Values | Notes |
| --- | --- | --- |
| `format` | `summary` (default), `quickbooks`, `xero` | Layout, below. |
| `status` | comma list of `draft,sent,paid,void,failed,overdue` | `overdue` is derived (sent + past due). Default: all statuses for summary; **issued only** (`sent,paid,failed,overdue`) for quickbooks/xero so void/draft invoices do not become live receivables on import. Pass `status=` explicitly to override. |
| `from`, `to` | `YYYY-MM-DD` or ISO datetime | Inclusive bounds on invoice **created** date. Date-only `to` means end of that UTC day. |
| `dealId`, `contactId` | id | Narrow to one deal/contact. |
| `accountCode` | e.g. `200` | Xero revenue account code; default `200` (Sales in Xero's standard chart). Must exist in the Xero file. |
| `taxType` | display name | Xero tax-rate name exactly as it appears in the Xero file (e.g. `Tax on Sales`). Blank if omitted. |
| `dateFormat` | `us`, `eu`, `iso` | Accounting-layout dates. Defaults: quickbooks `us` (MM/DD/YYYY, QuickBooks sample format), xero `eu` (DD/MM/YYYY, Xero Central template format). US Xero organisations should pass `dateFormat=us`. Summary dates are always ISO. |

Invalid values return 400 with a reason — never a silently different
export.

## Layouts

### summary (one row per invoice + TOTAL row)

`Invoice ID, Invoice Number, Title, Customer, Customer Email, Company,
Status, Display Status, Currency, Issue Date, Created Date, Due Date,
Paid Date, Subtotal, Tax Rate %, Tax, Total, Amount Paid, Balance Due,
Stripe Invoice ID, Stripe Customer ID, Deal ID, Estimate ID, Job ID,
Notes`

- Money is decimal (dollars), derived exactly from integer cents.
- Issue Date is `sentAt`, falling back to created date for unsent
  invoices. Balance Due is total − amount paid, and **0 for void**.
- The final `TOTAL` row sums subtotal/tax/total/paid/balance. If the
  export mixes currencies the TOTAL currency cell reads `MIXED` — the
  sums are then not a meaningful single-currency number; filter or
  split before relying on them.
- This layout is the reconciliation source of truth for the other two.

### quickbooks (one row per line item)

`InvoiceNo, Customer, InvoiceDate, DueDate, Terms, Memo,
Item(Product/Service), ItemDescription, ItemQuantity, ItemRate,
ItemAmount, ItemTaxCode, ItemTaxAmount, Currency`

Headings follow the QuickBooks Online invoice-import sample
(Settings → Import data → Invoices; map any unrecognised column, e.g.
Currency, to "don't import"). Rows sharing an `InvoiceNo` form one
invoice. QuickBooks accepts at most 100 invoices / 1,000 rows per
upload — split large exports by date range.

### xero (one row per line item)

`*ContactName, EmailAddress, *InvoiceNumber, Reference, *InvoiceDate,
*DueDate, *Description, *Quantity, *UnitAmount, *AccountCode, *TaxType,
TaxAmount, Currency`

Headings follow the Xero customer-invoice import template (Sales →
Invoices → Import). Xero recommends ≤500 line items per file. Amounts
are **tax-exclusive** — choose that option during import.

## Honest limits

- **Invoice numbers are derived.** Stone invoices have no human number
  yet, so accounting layouts use `INV-<first 8 id characters>` (also in
  the summary's Invoice Number column). Deterministic: re-exporting the
  same invoice gives the same number, so QuickBooks/Xero duplicate
  checks can catch a double import.
- **Tax codes belong to the accounting file.** `ItemTaxCode` is blank
  and `*TaxType` is blank unless `taxType=` is passed, because the
  correct code/name only exists in the customer's QuickBooks/Xero file.
  Per-line tax amounts are allocated pro-rata (last line takes the
  remainder) so they sum exactly to the invoice tax, but if the import
  ignores the amount and applies no tax rate, imported totals will be
  subtotal-only. **Verify the imported total against the summary
  export** for the same filters before relying on it.
- **Paid invoices import as unpaid.** The file carries no payment
  records; mark them paid in QuickBooks/Xero or exclude them with
  `status=sent,overdue`.
- **Customer matching is by name.** `Customer` / `*ContactName` is the
  company name if present, else the contact's name, else their email.
  A spelling that differs from the accounting file creates a new
  customer there.
- Cells that would execute as spreadsheet formulas (`=`, `+`, `-`, `@`
  prefixes in text) are neutralized with a leading apostrophe.
- An invoice with no stored line items exports as a single line for its
  subtotal, so totals still reconcile.
