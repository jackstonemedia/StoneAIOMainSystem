/**
 * Public estimate approval / invoice status page — Unified Phase 5.
 * /estimate/:token (approve/decline) and /invoice/:token (pay link /
 * receipt). No account needed; the hashed token link is the credential
 * and reveals only that one record.
 */
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Check, X, Loader2, Receipt, ClipboardList } from 'lucide-react';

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
    <div className="min-h-screen bg-bg text-text-main flex items-start justify-center px-4 py-10">
      <div className="w-full max-w-xl rounded-2xl border border-border bg-surface p-6 sm:p-8 shadow-xl">
        {!record && !error && (
          <div className="flex items-center gap-2 text-text-muted text-sm py-10 justify-center">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading…
          </div>
        )}
        {error && (
          <div className="py-8 text-center space-y-2">
            <p className="text-[15px] font-bold">This link isn’t available</p>
            <p className="text-[13px] text-text-muted">{error}</p>
          </div>
        )}
        {record && (
          <div className="space-y-5">
            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-widest text-text-muted inline-flex items-center gap-1.5">
                {kind === 'estimate' ? <ClipboardList className="w-3.5 h-3.5" /> : <Receipt className="w-3.5 h-3.5" />}
                {kind === 'estimate' ? 'Estimate' : 'Invoice'}
                {record.businessName ? ` · ${record.businessName}` : ''}
              </p>
              <h1 className="text-[20px] font-bold leading-tight">{record.title}</h1>
              {record.contactName && <p className="text-[13px] text-text-muted">Prepared for {record.contactName}</p>}
            </div>

            <div className="rounded-xl border border-border/70 divide-y divide-border/50">
              {record.lineItems.map((item, i) => (
                <div key={i} className="flex items-start justify-between gap-4 px-4 py-3">
                  <div>
                    <p className="text-[13px] font-semibold">{item.name}</p>
                    <p className="text-[11px] text-text-muted">
                      {item.quantity} × {money(item.unitPriceCents, record.currency)}
                      {item.description ? ` · ${item.description}` : ''}
                    </p>
                  </div>
                  <p className="text-[13px] font-semibold">{money(item.subtotalCents, record.currency)}</p>
                </div>
              ))}
              {record.taxCents > 0 && (
                <div className="flex items-center justify-between px-4 py-3 text-[13px] text-text-muted">
                  <span>Tax</span><span>{money(record.taxCents, record.currency)}</span>
                </div>
              )}
              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-[13px] font-bold">Total</span>
                <span className="text-[16px] font-bold">{money(record.totalCents, record.currency)}</span>
              </div>
            </div>

            {record.notes && <p className="text-[13px] text-text-muted whitespace-pre-wrap">{record.notes}</p>}

            {kind === 'estimate' && record.status === 'sent' && (
              <div className="space-y-3">
                {record.expiresAt && (
                  <p className="text-[12px] text-text-muted">Expires {new Date(record.expiresAt).toLocaleDateString()}.</p>
                )}
                <input
                  value={name} onChange={(e) => setName(e.target.value)}
                  placeholder="Your name"
                  className="w-full bg-bg border border-border rounded-lg px-3 py-2 text-[13px] outline-none focus:border-primary"
                />
                <textarea
                  value={note} onChange={(e) => setNote(e.target.value)}
                  placeholder="Note (optional)"
                  rows={2}
                  className="w-full bg-bg border border-border rounded-lg px-3 py-2 text-[13px] outline-none focus:border-primary resize-none"
                />
                {decisionError && <p className="text-[12px] text-red-300">{decisionError}</p>}
                <div className="flex gap-2">
                  <button type="button" disabled={busy} onClick={() => decide('approve')}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-primary text-bg text-[13px] font-bold disabled:opacity-50">
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Approve estimate
                  </button>
                  <button type="button" disabled={busy} onClick={() => decide('decline')}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg border border-border text-[13px] font-semibold disabled:opacity-50">
                    <X className="w-4 h-4" /> Decline
                  </button>
                </div>
              </div>
            )}
            {kind === 'estimate' && record.status === 'approved' && (
              <p className="text-[13px] text-emerald-300 bg-emerald-400/10 border border-emerald-400/30 rounded-lg px-4 py-3">
                Approved — thank you. {record.businessName || 'The business'} will be in touch to schedule the work.
              </p>
            )}
            {kind === 'estimate' && record.status === 'declined' && (
              <p className="text-[13px] text-text-muted bg-bg border border-border rounded-lg px-4 py-3">
                This estimate was declined. Contact {record.businessName || 'the business'} if anything changed.
              </p>
            )}
            {kind === 'estimate' && record.status === 'expired' && (
              <p className="text-[13px] text-amber-300 bg-amber-400/10 border border-amber-400/30 rounded-lg px-4 py-3">
                This estimate has expired. Contact {record.businessName || 'the business'} for an updated one.
              </p>
            )}

            {kind === 'invoice' && record.status === 'paid' && (
              <p className="text-[13px] text-emerald-300 bg-emerald-400/10 border border-emerald-400/30 rounded-lg px-4 py-3">
                Paid{record.paidAt ? ` on ${new Date(record.paidAt).toLocaleDateString()}` : ''} —{' '}
                {money(record.amountPaidCents || record.totalCents, record.currency)} received. Thank you!
              </p>
            )}
            {kind === 'invoice' && record.status !== 'paid' && (
              <div className="space-y-3">
                {record.dueDate && (
                  <p className={`text-[12px] ${record.status === 'overdue' ? 'text-red-300 font-semibold' : 'text-text-muted'}`}>
                    {record.status === 'overdue' ? 'Overdue — was due ' : 'Due '}
                    {new Date(record.dueDate).toLocaleDateString()}.
                  </p>
                )}
                {record.hostedInvoiceUrl ? (
                  <a href={record.hostedInvoiceUrl}
                    className="flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-primary text-bg text-[13px] font-bold">
                    Pay {money(record.totalCents, record.currency)} online
                  </a>
                ) : (
                  <p className="text-[12px] text-text-muted">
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
