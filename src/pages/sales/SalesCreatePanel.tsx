import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from '../../components/shared/icons';
import {
  Button,
  Field,
  SelectField,
  SidePanel,
  TextAreaField,
  TextField,
  useToast,
} from '../../components/shared';
import { apiFetch } from '../../lib/apiClient';
import {
  KIND_META,
  money,
  salesJson,
  salesRequest,
  type SalesKind,
  type SalesRecord,
} from './salesShared';

/**
 * One create/edit panel for Estimates, Jobs, and Invoices — used by the
 * Sales lists and by create-from-anywhere entry points (global create,
 * contact/company/deal pages prefill the customer). Estimates/invoices
 * get the line-item editor + tax + date; jobs get schedule + notes.
 * Drafts edit in place; sent records are locked by the API (409) and
 * the list page only offers Edit on drafts.
 */

interface DraftLine {
  name: string;
  quantity: string;
  unitPrice: string;
}

const toDateInput = (value?: string | null) => (value ? value.slice(0, 10) : '');
const toDateTimeInput = (value?: string | null) => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export interface SalesCreatePrefill {
  contactId?: string | null;
  companyId?: string | null;
  dealId?: string | null;
}

export function SalesCreatePanel({
  kind,
  open,
  onClose,
  editing,
  prefill,
  onSaved,
}: {
  kind: SalesKind;
  open: boolean;
  onClose: () => void;
  editing?: SalesRecord | null;
  prefill?: SalesCreatePrefill;
  onSaved?: (record: SalesRecord) => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const meta = KIND_META[kind];
  const isJob = kind === 'jobs';

  const [title, setTitle] = useState(editing?.title ?? '');
  const [customer, setCustomer] = useState(
    editing?.contactId
      ? `contact:${editing.contactId}`
      : editing?.companyId
        ? `company:${editing.companyId}`
        : prefill?.contactId
          ? `contact:${prefill.contactId}`
          : prefill?.companyId
            ? `company:${prefill.companyId}`
            : '',
  );
  const [notes, setNotes] = useState(editing?.notes ?? '');
  const [taxPct, setTaxPct] = useState(editing?.taxRateBps ? String(editing.taxRateBps / 100) : '0');
  const [date, setDate] = useState(
    toDateInput(kind === 'estimates' ? editing?.expiresAt : editing?.dueDate),
  );
  const [scheduledStart, setScheduledStart] = useState(toDateTimeInput(editing?.scheduledStart));
  const [scheduledEnd, setScheduledEnd] = useState(toDateTimeInput(editing?.scheduledEnd));
  const [lines, setLines] = useState<DraftLine[]>(
    editing?.lineItems?.length
      ? editing.lineItems.map((l) => ({
          name: l.name,
          quantity: String(l.quantity),
          unitPrice: (l.unitPriceCents / 100).toFixed(2),
        }))
      : [{ name: '', quantity: '1', unitPrice: '' }],
  );
  const [error, setError] = useState<string | null>(null);

  const contacts = useQuery({
    queryKey: ['sales-picker-contacts'],
    enabled: open,
    queryFn: async () => {
      const data = await salesJson(await apiFetch('/api/crm/contacts?limit=100'));
      const rows = Array.isArray(data) ? data : (data.contacts ?? []);
      return rows as Array<{ id: string; firstName?: string; lastName?: string; email?: string }>;
    },
  });
  const companies = useQuery({
    queryKey: ['sales-picker-companies'],
    enabled: open,
    queryFn: async () => {
      const data = await salesJson(await apiFetch('/api/crm/companies'));
      return (Array.isArray(data) ? data : []) as Array<{ id: string; name: string }>;
    },
  });

  const totals = useMemo(() => {
    const subtotalCents = lines.reduce((sum, l) => {
      const qty = Number(l.quantity) || 0;
      const price = Math.round((Number(l.unitPrice) || 0) * 100);
      return sum + Math.round(qty * price);
    }, 0);
    const taxRateBps = Math.round((Number(taxPct) || 0) * 100);
    const taxCents = Math.round((subtotalCents * taxRateBps) / 10_000);
    return { subtotalCents, taxCents, totalCents: subtotalCents + taxCents, taxRateBps };
  }, [lines, taxPct]);

  const save = useMutation({
    mutationFn: async () => {
      const [customerKind, customerId] = customer ? customer.split(/:(.+)/).filter(Boolean) : [];
      const contactId = customerKind === 'contact' ? customerId : null;
      const companyId = customerKind === 'company' ? customerId : null;
      if (isJob) {
        if (!title.trim()) throw new Error('Give the job a title.');
        const body = {
          title: title.trim(),
          contactId,
          companyId,
          notes: notes.trim() || null,
          scheduledStart: scheduledStart ? new Date(scheduledStart).toISOString() : null,
          scheduledEnd: scheduledEnd ? new Date(scheduledEnd).toISOString() : null,
          ...(editing ? {} : { dealId: prefill?.dealId ?? null }),
        };
        return editing
          ? salesRequest(`/api/customer-workflows/jobs/${editing.id}`, { method: 'PATCH', body: JSON.stringify(body) })
          : salesRequest('/api/customer-workflows/jobs', { method: 'POST', body: JSON.stringify(body) });
      }
      const lineItems = lines
        .filter((l) => l.name.trim())
        .map((l) => ({
          name: l.name.trim(),
          quantity: Number(l.quantity) || 1,
          unitPriceCents: Math.round((Number(l.unitPrice) || 0) * 100),
        }));
      if (!lineItems.length) throw new Error('Add at least one line item with a name.');
      if (lineItems.some((l) => l.quantity <= 0)) throw new Error('Line item quantities must be above zero.');
      const body = {
        title: title.trim() || undefined,
        contactId,
        companyId,
        notes: notes.trim() || null,
        taxRateBps: totals.taxRateBps,
        lineItems,
        ...(kind === 'estimates'
          ? { expiresAt: date ? new Date(`${date}T23:59:59`).toISOString() : null }
          : { dueDate: date ? new Date(`${date}T23:59:59`).toISOString() : null }),
        ...(editing ? {} : { dealId: prefill?.dealId ?? null }),
      };
      return editing
        ? salesRequest(`/api/customer-workflows/${kind}/${editing.id}`, { method: 'PATCH', body: JSON.stringify(body) })
        : salesRequest(`/api/customer-workflows/${kind}`, { method: 'POST', body: JSON.stringify(body) });
    },
    onSuccess: (record: SalesRecord) => {
      setError(null);
      qc.invalidateQueries({ queryKey: ['sales'] });
      qc.invalidateQueries({ queryKey: ['customer-workflows'] });
      toast('success', editing ? `${meta.singular[0].toUpperCase()}${meta.singular.slice(1)} updated` : `Draft ${meta.singular} created`);
      onSaved?.(record);
      onClose();
    },
    onError: (e: Error) => setError(e.message),
  });

  const customerOptionsMissing =
    customer &&
    !(contacts.data ?? []).some((c) => `contact:${c.id}` === customer) &&
    !(companies.data ?? []).some((c) => `company:${c.id}` === customer);

  return (
    <SidePanel
      open={open}
      title={editing ? `Edit ${meta.singular}` : `New ${meta.singular}`}
      onClose={onClose}
      width={460}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
            {editing ? 'Save changes' : `Create ${meta.singular}`}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <p className="text-body text-[var(--ds-danger)]">{error}</p>}
        <Field label="Title">
          <TextField
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={isJob ? 'e.g. Install — Cooper Plumbing' : `e.g. ${meta.singular[0].toUpperCase()}${meta.singular.slice(1)} — Cooper Plumbing`}
          />
        </Field>
        <Field label="Customer" hint="A contact is needed before sending — estimates and invoices are emailed to them.">
          <SelectField value={customer} onChange={(e) => setCustomer(e.target.value)} aria-label="Customer">
            <option value="">No customer yet</option>
            {customerOptionsMissing && <option value={customer}>Selected customer</option>}
            {(contacts.data ?? []).map((c) => (
              <option key={c.id} value={`contact:${c.id}`}>
                {`${c.firstName ?? ''} ${c.lastName ?? ''}`.trim() || c.email || 'Contact'}
              </option>
            ))}
            {(companies.data ?? []).map((c) => (
              <option key={c.id} value={`company:${c.id}`}>{c.name} (company)</option>
            ))}
          </SelectField>
        </Field>
        {prefill?.dealId && !editing && (
          <p className="text-caption text-[var(--text-muted)]">Linked to the deal you started from.</p>
        )}

        {isJob ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Scheduled start">
                <TextField type="datetime-local" value={scheduledStart} onChange={(e) => setScheduledStart(e.target.value)} />
              </Field>
              <Field label="Scheduled end">
                <TextField type="datetime-local" value={scheduledEnd} onChange={(e) => setScheduledEnd(e.target.value)} />
              </Field>
            </div>
          </>
        ) : (
          <>
            <div>
              <p className="mb-1.5 text-caption font-medium text-[var(--text-muted)]">Line items</p>
              <div className="space-y-2">
                {lines.map((line, i) => (
                  <div key={i} className="flex items-end gap-2">
                    <Field label={i === 0 ? 'Item' : undefined} className="flex-1 min-w-0">
                      <TextField
                        value={line.name}
                        aria-label={`Line item ${i + 1} name`}
                        placeholder="Service or item"
                        onChange={(e) => setLines(lines.map((l, j) => (j === i ? { ...l, name: e.target.value } : l)))}
                      />
                    </Field>
                    <Field label={i === 0 ? 'Qty' : undefined} className="w-16 shrink-0">
                      <TextField
                        type="number"
                        min="0"
                        step="any"
                        value={line.quantity}
                        aria-label={`Line item ${i + 1} quantity`}
                        onChange={(e) => setLines(lines.map((l, j) => (j === i ? { ...l, quantity: e.target.value } : l)))}
                      />
                    </Field>
                    <Field label={i === 0 ? 'Unit price' : undefined} className="w-24 shrink-0">
                      <TextField
                        type="number"
                        min="0"
                        step="0.01"
                        value={line.unitPrice}
                        aria-label={`Line item ${i + 1} unit price`}
                        placeholder="0.00"
                        onChange={(e) => setLines(lines.map((l, j) => (j === i ? { ...l, unitPrice: e.target.value } : l)))}
                      />
                    </Field>
                    <Button
                      variant="quiet"
                      iconOnly
                      aria-label={`Remove line item ${i + 1}`}
                      disabled={lines.length === 1}
                      icon={<Trash2 className="w-4 h-4" aria-hidden />}
                      onClick={() => setLines(lines.filter((_, j) => j !== i))}
                    />
                  </div>
                ))}
              </div>
              <div className="mt-2">
                <Button
                  variant="quiet"
                  icon={<Plus className="w-4 h-4" aria-hidden />}
                  onClick={() => setLines([...lines, { name: '', quantity: '1', unitPrice: '' }])}
                >
                  Add line item
                </Button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Tax %">
                <TextField type="number" min="0" max="100" step="0.01" value={taxPct} onChange={(e) => setTaxPct(e.target.value)} />
              </Field>
              <Field label={kind === 'estimates' ? 'Expires' : 'Due date'}>
                <TextField type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </Field>
            </div>
            <div className="space-y-1 text-body text-[var(--text-muted)] tabular-nums">
              <p className="flex justify-between"><span>Subtotal</span><span>{money(totals.subtotalCents, editing?.currency)}</span></p>
              <p className="flex justify-between"><span>Tax</span><span>{money(totals.taxCents, editing?.currency)}</span></p>
              <p className="flex justify-between font-semibold text-[var(--text-main)]"><span>Total</span><span>{money(totals.totalCents, editing?.currency)}</span></p>
            </div>
          </>
        )}

        <Field label="Notes">
          <TextAreaField value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} placeholder="Shown on the record" />
        </Field>
      </div>
    </SidePanel>
  );
}
