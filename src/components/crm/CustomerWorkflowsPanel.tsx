/**
 * CustomerWorkflowsPanel — Unified Phase 5.
 * Estimates / jobs / customer invoices for one deal, on the deal page.
 * Create from the deal's line items, send via Gmail (approval / pay
 * link), advance the job, mark paid. Errors are shown verbatim —
 * no Gmail / no Stripe / DND states are honest, never faked.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardList, Receipt, Wrench, Send, Plus, Check, Loader2, Download } from '../shared/icons';
import { apiFetch } from '../../lib/apiClient';
import { SalesQuickActions } from '../../pages/sales/SalesQuickActions';

interface LineItem { name: string; quantity: number; unitPriceCents: number; subtotalCents: number }
interface Estimate {
  id: string; title: string; status: string; displayStatus: string;
  totalCents: number; currency: string; lineItems: LineItem[]; sentAt?: string | null;
}
interface Job {
  id: string; title: string; status: string; scheduledStart?: string | null;
  completedAt?: string | null; tasks?: Array<{ id: string; title: string; status: string }>;
  appointment?: { id: string; title: string; startTime: string } | null;
}
interface Invoice {
  id: string; title: string; status: string; displayStatus: string;
  totalCents: number; currency: string; dueDate?: string | null; paidAt?: string | null;
  hostedInvoiceUrl?: string | null; paymentConfigured?: boolean;
  paymentRouting?: 'not_configured' | 'not_connected' | 'onboarding_incomplete' | 'ready' | null;
}

const money = (cents: number, currency = 'USD') =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100);

async function jsonOrThrow(res: Response) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

const STATUS_STYLES: Record<string, string> = {
  draft: 'text-text-muted border-border',
  sent: 'text-[var(--text-main)] border-[var(--ds-accent-soft)]',
  approved: 'text-[var(--ds-success)] border-transparent',
  paid: 'text-[var(--ds-success)] border-transparent',
  completed: 'text-[var(--ds-success)] border-transparent',
  declined: 'text-[var(--ds-danger)] border-transparent',
  overdue: 'text-[var(--ds-danger)] border-transparent',
  failed: 'text-[var(--ds-danger)] border-transparent',
  expired: 'text-[var(--ds-warning)] border-transparent',
  scheduled: 'text-[var(--text-main)] border-[var(--ds-accent-soft)]',
  in_progress: 'text-[var(--ds-warning)] border-transparent',
  cancelled: 'text-text-muted border-border',
  void: 'text-text-muted border-border',
};

function StatusPill({ status }: { status: string }) {
  return (
    <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase tracking-wide ${STATUS_STYLES[status] || STATUS_STYLES.draft}`}>
      {status.replace('_', ' ')}
    </span>
  );
}

export default function CustomerWorkflowsPanel({ dealId, dealTitle }: { dealId: string; dealTitle: string }) {
  const qc = useQueryClient();
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const estimates = useQuery<Estimate[]>({
    queryKey: ['customer-workflows', 'estimates', dealId],
    queryFn: async () => jsonOrThrow(await apiFetch(`/api/customer-workflows/estimates?dealId=${dealId}`)),
  });
  const jobs = useQuery<Job[]>({
    queryKey: ['customer-workflows', 'jobs', dealId],
    queryFn: async () => jsonOrThrow(await apiFetch(`/api/customer-workflows/jobs?dealId=${dealId}`)),
  });
  const invoices = useQuery<Invoice[]>({
    queryKey: ['customer-workflows', 'invoices', dealId],
    queryFn: async () => jsonOrThrow(await apiFetch(`/api/customer-workflows/invoices?dealId=${dealId}`)),
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['customer-workflows'] });
    qc.invalidateQueries({ queryKey: ['opportunity', dealId] });
  };

  const act = useMutation({
    mutationFn: async (input: { url: string; method?: string; body?: unknown; done: string }) => {
      const data = await jsonOrThrow(await apiFetch(input.url, {
        method: input.method || 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: input.body ? JSON.stringify(input.body) : undefined,
      }));
      return { data, done: input.done };
    },
    onSuccess: ({ data, done }) => {
      setError(null);
      setNotice(data.warning ? `${done} ${data.warning}` : done);
      invalidate();
    },
    onError: (e: Error) => { setNotice(null); setError(e.message); },
  });

  // Invoice CSV export for this deal (summary layout; the API also serves
  // workspace-wide quickbooks/xero layouts — docs/invoice-export.md).
  // Admin/owner only server-side; a 403 surfaces here verbatim.
  const [exporting, setExporting] = useState(false);
  const exportInvoicesCsv = async () => {
    setExporting(true);
    try {
      const res = await apiFetch(`/api/customer-workflows/invoices/export?dealId=${encodeURIComponent(dealId)}`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Export failed (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `invoices-summary-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      setError(null);
      setNotice('Invoice CSV downloaded.');
    } catch (e) {
      setNotice(null);
      setError(e instanceof Error ? e.message : 'Export failed.');
    } finally {
      setExporting(false);
    }
  };

  const busy = act.isPending;
  const btn = 'inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-surface border border-border text-[11px] font-semibold text-text-main hover:border-[var(--primary)] disabled:opacity-50 transition-colors';

  return (
    <div className="space-y-4 pt-5 border-t border-border/50 mt-6">
      <div className="flex items-center gap-2 text-[var(--text-main)]">
        <Wrench className="w-3.5 h-3.5" />
        <span className="text-[13px] font-bold">Estimate, Job &amp; Invoice</span>
        {busy && <Loader2 className="w-3.5 h-3.5 animate-spin text-text-muted" />}
      </div>
      <SalesQuickActions dealId={dealId} />
      {notice && <p className="text-[11px] text-[var(--ds-success)] bg-[var(--ds-success-bg)] border border-transparent rounded-lg px-3 py-2">{notice}</p>}
      {error && <p className="text-[11px] text-[var(--ds-danger)] bg-[var(--ds-danger-bg)] border border-transparent rounded-lg px-3 py-2">{error}</p>}

      {/* Estimates */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wide text-text-muted inline-flex items-center gap-1.5">
            <ClipboardList className="w-3.5 h-3.5" /> Estimates
          </span>
          <button type="button" disabled={busy} className={btn}
            onClick={() => act.mutate({ url: '/api/customer-workflows/estimates', body: { dealId }, done: 'Estimate created from this deal’s line items.' })}>
            <Plus className="w-3 h-3" /> New estimate
          </button>
        </div>
        {(estimates.data || []).map((e) => (
          <div key={e.id} className="p-3 rounded-lg bg-surface border border-border/70 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-text-main truncate">{e.title}</span>
              <StatusPill status={e.displayStatus} />
            </div>
            <div className="text-[11px] text-text-muted">
              {e.lineItems.length} line item{e.lineItems.length === 1 ? '' : 's'} · {money(e.totalCents, e.currency)}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(e.status === 'draft' || e.status === 'sent') && (
                <button type="button" disabled={busy} className={btn}
                  onClick={() => act.mutate({ url: `/api/customer-workflows/estimates/${e.id}/send`, done: 'Estimate emailed via Gmail with an approval link.' })}>
                  <Send className="w-3 h-3" /> {e.status === 'sent' ? 'Resend' : 'Send for approval'}
                </button>
              )}
              {e.status === 'approved' && (
                <button type="button" disabled={busy} className={btn}
                  onClick={() => act.mutate({ url: '/api/customer-workflows/invoices', body: { estimateId: e.id }, done: 'Invoice created from the approved estimate.' })}>
                  <Receipt className="w-3 h-3" /> Create invoice
                </button>
              )}
            </div>
          </div>
        ))}
        {estimates.isSuccess && estimates.data.length === 0 && (
          <p className="text-[11px] text-text-muted italic">No estimates yet. A new estimate copies this deal’s line items.</p>
        )}
        {estimates.isError && <p className="text-[11px] text-[var(--ds-danger)]">Could not load estimates.</p>}
      </div>

      {/* Jobs */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wide text-text-muted inline-flex items-center gap-1.5">
            <Wrench className="w-3.5 h-3.5" /> Jobs
          </span>
          <button type="button" disabled={busy} className={btn}
            onClick={() => act.mutate({ url: '/api/customer-workflows/jobs', body: { title: dealTitle, dealId }, done: 'Job scheduled for this deal.' })}>
            <Plus className="w-3 h-3" /> New job
          </button>
        </div>
        {(jobs.data || []).map((j) => (
          <div key={j.id} className="p-3 rounded-lg bg-surface border border-border/70 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-text-main truncate">{j.title}</span>
              <StatusPill status={j.status} />
            </div>
            <div className="text-[11px] text-text-muted">
              {j.appointment ? `Appointment: ${j.appointment.title} · ` : ''}
              {j.tasks?.length ? `${j.tasks.filter((t) => t.status === 'completed').length}/${j.tasks.length} tasks done` : 'No tasks yet'}
              {j.completedAt ? ` · Completed ${new Date(j.completedAt).toLocaleDateString()}` : ''}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {j.status === 'scheduled' && (
                <button type="button" disabled={busy} className={btn}
                  onClick={() => act.mutate({ url: `/api/customer-workflows/jobs/${j.id}/status`, method: 'PATCH', body: { status: 'in_progress' }, done: 'Job started.' })}>
                  Start job
                </button>
              )}
              {(j.status === 'scheduled' || j.status === 'in_progress') && (
                <>
                  <button type="button" disabled={busy} className={btn}
                    onClick={() => act.mutate({ url: `/api/customer-workflows/jobs/${j.id}/status`, method: 'PATCH', body: { status: 'completed' }, done: 'Job completed.' })}>
                    <Check className="w-3 h-3" /> Complete
                  </button>
                  <button type="button" disabled={busy} className={btn}
                    onClick={() => act.mutate({ url: `/api/customer-workflows/jobs/${j.id}/tasks`, body: { title: `Follow up: ${j.title}` }, done: 'Task added to the job.' })}>
                    <Plus className="w-3 h-3" /> Add task
                  </button>
                  <button type="button" disabled={busy} className={btn}
                    onClick={() => act.mutate({ url: '/api/customer-workflows/invoices', body: { jobId: j.id }, done: 'Invoice created for this job.' })}>
                    <Receipt className="w-3 h-3" /> Invoice job
                  </button>
                </>
              )}
            </div>
          </div>
        ))}
        {jobs.isSuccess && jobs.data.length === 0 && (
          <p className="text-[11px] text-text-muted italic">No jobs yet. Approving an estimate creates one automatically.</p>
        )}
        {jobs.isError && <p className="text-[11px] text-[var(--ds-danger)]">Could not load jobs.</p>}
      </div>

      {/* Invoices */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wide text-text-muted inline-flex items-center gap-1.5">
            <Receipt className="w-3.5 h-3.5" /> Customer invoices
          </span>
          <span className="inline-flex gap-1.5">
            <button type="button" disabled={exporting} className={btn} onClick={exportInvoicesCsv}>
              <Download className="w-3 h-3" /> Export CSV
            </button>
            <button type="button" disabled={busy} className={btn}
              onClick={() => act.mutate({ url: '/api/customer-workflows/invoices', body: { dealId }, done: 'Invoice created from this deal’s line items.' })}>
              <Plus className="w-3 h-3" /> New invoice
            </button>
          </span>
        </div>
        {(invoices.data || []).map((inv) => (
          <div key={inv.id} className="p-3 rounded-lg bg-surface border border-border/70 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-text-main truncate">{inv.title}</span>
              <StatusPill status={inv.displayStatus} />
            </div>
            <div className="text-[11px] text-text-muted">
              {money(inv.totalCents, inv.currency)}
              {inv.dueDate && inv.status !== 'paid' ? ` · Due ${new Date(inv.dueDate).toLocaleDateString()}` : ''}
              {inv.paidAt ? ` · Paid ${new Date(inv.paidAt).toLocaleDateString()}` : ''}
              {inv.paymentConfigured === false && inv.status !== 'paid' && inv.status !== 'void'
                      ? inv.paymentRouting === 'not_connected'
                        ? ' · No pay link — connect Stripe payouts in Settings → Integrations'
                        : inv.paymentRouting === 'onboarding_incomplete'
                          ? ' · No pay link — finish Stripe payout setup in Settings → Integrations'
                          : ' · Online payment not configured'
                      : ''}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(inv.status === 'draft' || inv.status === 'sent' || inv.status === 'failed') && (
                <>
                  <button type="button" disabled={busy} className={btn}
                    onClick={() => act.mutate({ url: `/api/customer-workflows/invoices/${inv.id}/send`, done: 'Invoice emailed via Gmail.' })}>
                    <Send className="w-3 h-3" /> {inv.status === 'draft' ? 'Send invoice' : 'Resend'}
                  </button>
                  <button type="button" disabled={busy} className={btn}
                    onClick={() => act.mutate({ url: `/api/customer-workflows/invoices/${inv.id}/mark-paid`, done: 'Invoice marked paid; receipt emailed if Gmail is connected.' })}>
                    <Check className="w-3 h-3" /> Mark paid
                  </button>
                </>
              )}
              {inv.hostedInvoiceUrl && inv.status !== 'paid' && (
                <a href={inv.hostedInvoiceUrl} target="_blank" rel="noreferrer" className={btn}>Stripe pay page</a>
              )}
            </div>
          </div>
        ))}
        {invoices.isSuccess && invoices.data.length === 0 && (
          <p className="text-[11px] text-text-muted italic">No customer invoices yet.</p>
        )}
        {invoices.isError && <p className="text-[11px] text-[var(--ds-danger)]">Could not load invoices.</p>}
      </div>
    </div>
  );
}
