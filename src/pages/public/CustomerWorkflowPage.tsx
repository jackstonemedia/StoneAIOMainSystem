/**
 * Public estimate approval / invoice status page — Unified Phase 5.
 * /estimate/:token (approve/decline) and /invoice/:token (pay link /
 * receipt). No account needed; the hashed token link is the credential
 * and reveals only that one record.
 */
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Check, X, Loader2, Receipt, ClipboardList } from '../../components/shared/icons';
import { Button, TextAreaField, TextField } from '../../components/shared';
import { publicBtnClass } from './publicUi';

interface LineItem { name: string; description?: string | null; quantity: number; unitPriceCents: number; subtotalCents: number }
interface PublicRecord {
  title: string;
  status: string;
  currency: string;
  lineItems: LineItem[];
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  amountPaidCents?: number;
  notes?: string | null;
  expiresAt?: string | null;
  dueDate?: string | null;
  paidAt?: string | null;
  hostedInvoiceUrl?: string | null;
  businessName?: string | null;
  contactName?: string | null;
}

const money = (cents: number, currency = 'USD') =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100);

export default function CustomerWorkflowPage({ kind }: { kind: 'estimate' | 'invoice' }) {
  const { token } = useParams<{ token: string }>();
  const [record, setRecord] = useState<PublicRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/public/customer-workflows/${kind}/${token}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'This link is not valid.');
        if (!cancelled) setRecord(data);
      })
      .catch((e) => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [kind, token]);

  const decide = async (decision: 'approve' | 'decline') => {
    setBusy(true);
    setDecisionError(null);
    try {
      const res = await fetch(`/api/public/customer-workflows/estimate/${token}/${decision}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name || undefined, note: note || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
      setRecord(data.estimate);
    } catch (e) {
      setDecisionError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text-main)] flex items-start sm:items-center justify-center px-4 py-8 sm:py-10">
      <div className="w-full max-w-xl rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8 shadow-[var(--shadow-card)]">
        {!record && !error && (
          <div className="flex items-center gap-2 text-[var(--text-muted)] text-body-lg py-10 justify-center">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading…
          </div>
        )}
        {error && (
          <div className="py-8 text-center space-y-2">
            <p className="text-title font-semibold">This link isn’t available</p>
            <p className="text-body-lg text-[var(--text-muted)]">{error}</p>
          </div>
        )}
        {record && (
          <div className="space-y-5">
            <div className="space-y-1">
              <p className="text-caption font-semibold uppercase tracking-widest text-[var(--text-muted)] inline-flex items-center gap-1.5">
                {kind === 'estimate' ? <ClipboardList className="w-3.5 h-3.5" /> : <Receipt className="w-3.5 h-3.5" />}
                {kind === 'estimate' ? 'Estimate' : 'Invoice'}
                {record.businessName ? ` · ${record.businessName}` : ''}
              </p>
              <h1 className="text-page font-semibold leading-tight">{record.title}</h1>
              {record.contactName && <p className="text-body-lg text-[var(--text-muted)]">Prepared for {record.contactName}</p>}
            </div>

            <div className="rounded-[var(--radius-panel)] border border-[var(--border)] divide-y divide-[var(--border)]">
              {record.lineItems.length === 0 && (
                <p className="px-4 py-3 text-body-lg text-[var(--text-muted)]">No line items on this {kind}.</p>
              )}
              {record.lineItems.map((item, i) => (
                <div key={i} className="flex items-start justify-between gap-4 px-4 py-3">
                  <div>
                    <p className="text-body-lg font-medium">{item.name}</p>
                    <p className="text-body text-[var(--text-muted)]">
                      {item.quantity} × {money(item.unitPriceCents, record.currency)}
                      {item.description ? ` · ${item.description}` : ''}
                    </p>
                  </div>
                  <p className="text-body-lg font-medium shrink-0">{money(item.subtotalCents, record.currency)}</p>
                </div>
              ))}
              {record.taxCents > 0 && (
                <>
                  <div className="flex items-center justify-between px-4 py-3 text-body-lg text-[var(--text-muted)]">
                    <span>Subtotal</span><span>{money(record.subtotalCents, record.currency)}</span>
                  </div>
                  <div className="flex items-center justify-between px-4 py-3 text-body-lg text-[var(--text-muted)]">
                    <span>Tax</span><span>{money(record.taxCents, record.currency)}</span>
                  </div>
                </>
              )}
              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-body-lg font-semibold">Total</span>
                <span className="text-title font-semibold">{money(record.totalCents, record.currency)}</span>
              </div>
            </div>

            {record.notes && <p className="text-body-lg text-[var(--text-muted)] leading-relaxed whitespace-pre-wrap">{record.notes}</p>}

            {kind === 'estimate' && record.status === 'sent' && (
              <div className="space-y-3">
                {record.expiresAt && (
                  <p className="text-body text-[var(--text-muted)]">Expires {new Date(record.expiresAt).toLocaleDateString()}.</p>
                )}
                <TextField
                  value={name} onChange={(e) => setName(e.target.value)}
                  placeholder="Your name"
                  aria-label="Your name"
                  autoComplete="name"
                  className="h-11 px-3.5 text-body-lg"
                />
                <TextAreaField
                  value={note} onChange={(e) => setNote(e.target.value)}
                  placeholder="Note (optional)"
                  aria-label="Note (optional)"
                  rows={3}
                  className="px-3.5 py-2.5 text-body-lg"
                />
                {decisionError && <p role="alert" className="text-body text-[var(--ds-danger)]">{decisionError}</p>}
                <div className="flex gap-2">
                  <Button variant="primary" disabled={busy} onClick={() => decide('approve')}
                    className="flex-1 h-11 px-4 text-body-lg">
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Approve estimate
                  </Button>
                  <Button variant="secondary" disabled={busy} onClick={() => decide('decline')}
                    className="h-11 px-4 text-body-lg">
                    <X className="w-4 h-4" /> Decline
                  </Button>
                </div>
              </div>
            )}
            {kind === 'estimate' && record.status === 'approved' && (
              <p className="text-body-lg leading-relaxed text-[var(--ds-success)] bg-[var(--ds-success-bg)] rounded-[var(--radius-control)] px-4 py-3">
                Approved — thank you. {record.businessName || 'The business'} will be in touch to schedule the work.
              </p>
            )}
            {kind === 'estimate' && record.status === 'declined' && (
              <p className="text-body-lg leading-relaxed text-[var(--text-muted)] bg-[var(--bg)] border border-[var(--border)] rounded-[var(--radius-control)] px-4 py-3">
                This estimate was declined. Contact {record.businessName || 'the business'} if anything changed.
              </p>
            )}
            {kind === 'estimate' && record.status === 'expired' && (
              <p className="text-body-lg leading-relaxed text-[var(--ds-warning)] bg-[var(--ds-warning-bg)] rounded-[var(--radius-control)] px-4 py-3">
                This estimate has expired. Contact {record.businessName || 'the business'} for an updated one.
              </p>
            )}

            {kind === 'invoice' && record.status === 'paid' && (
              <p className="text-body-lg leading-relaxed text-[var(--ds-success)] bg-[var(--ds-success-bg)] rounded-[var(--radius-control)] px-4 py-3">
                Paid{record.paidAt ? ` on ${new Date(record.paidAt).toLocaleDateString()}` : ''} —{' '}
                {money(record.amountPaidCents || record.totalCents, record.currency)} received. Thank you!
              </p>
            )}
            {kind === 'invoice' && record.status !== 'paid' && (
              <div className="space-y-3">
                {(record.amountPaidCents ?? 0) > 0 && (
                  <p className="text-body text-[var(--text-muted)]">
                    {money(record.amountPaidCents ?? 0, record.currency)} paid so far ·{' '}
                    {money(Math.max(record.totalCents - (record.amountPaidCents ?? 0), 0), record.currency)} remaining.
                  </p>
                )}
                {record.dueDate && (
                  <p className={`text-body ${record.status === 'overdue' ? 'text-[var(--ds-danger)] font-semibold' : 'text-[var(--text-muted)]'}`}>
                    {record.status === 'overdue' ? 'Overdue — was due ' : 'Due '}
                    {new Date(record.dueDate).toLocaleDateString()}.
                  </p>
                )}
                {record.hostedInvoiceUrl ? (
                  <a href={record.hostedInvoiceUrl}
                    className={`${publicBtnClass} w-full`}>
                    Pay {money(record.totalCents, record.currency)} online
                  </a>
                ) : (
                  <p className="text-body text-[var(--text-muted)] leading-relaxed">
                    Online payment isn’t set up for this invoice — please contact {record.businessName || 'the business'} to arrange payment.
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
