/**
 * Customer context pane (Inbox rebuild) — stacked sections, no tabs:
 * Customer (link/create/edit/tags/DND), Next actions (task / estimate /
 * invoice / book, created in place), Open work (deals, jobs, tasks,
 * appointments), Money (estimates awaiting, invoices unpaid/overdue,
 * last paid), Notes/activity. Every row is real API data; empty is a
 * quiet line. Estimate/invoice creation makes a draft first — sending
 * is a separate explicit press on the visible record, never automatic.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, CheckSquare, ChevronDown, ExternalLink, FileText, Receipt, ShieldAlert, X } from 'lucide-react';
import { Button, Field, SelectField, Tag, TextAreaField, TextField, useToast } from '../../../components/shared';
import { apiFetch } from '../../../lib/apiClient';
import { crmApi } from '../../../lib/api/crm';
import { InitialsDisc, money } from './inboxShared';
import type { UnifiedThread } from '../../../lib/api/unified-inbox';

async function jsonOrThrow(res: Response) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}
const getJson = (url: string) => apiFetch(url).then(jsonOrThrow);
const postJson = (url: string, body: unknown) =>
  apiFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(jsonOrThrow);

function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <section className="border-b border-[var(--border)] px-4 py-3">
      <div className="flex items-center gap-2">
        <h3 className="flex-1 text-body font-semibold text-[var(--text-main)]">{title}</h3>
        {action}
        <Button
          variant="quiet"
          iconOnly
          aria-expanded={open}
          aria-label={`${open ? 'Collapse' : 'Expand'} ${title}`}
          onClick={() => setOpen((v) => !v)}
          icon={<ChevronDown className={`w-4 h-4 transition-transform duration-100 ${open ? '' : '-rotate-90'}`} aria-hidden />}
        />
      </div>
      {open && <div className="mt-2">{children}</div>}
    </section>
  );
}

function Row({ to, title, meta, right }: { to?: string; title: string; meta?: string; right?: string }) {
  const inner = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body text-[var(--text-main)]">{title}</span>
        {meta && <span className="block truncate text-caption text-[var(--text-muted)]">{meta}</span>}
      </span>
      {right && <span className="shrink-0 text-body font-medium text-[var(--text-main)] tabular-nums">{right}</span>}
    </>
  );
  const cls = 'flex items-center gap-2 rounded-[var(--radius-control)] px-2 py-1.5 -mx-2';
  return to ? (
    <Link to={to} className={`${cls} hover:bg-[var(--surface-hover)] focus-visible:outline-2 focus-visible:outline-[var(--ds-focus-ring)]`}>
      {inner}
    </Link>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

const quiet = 'text-body text-[var(--text-muted)]';

/** Honest section states: skeleton while loading, error + retry on
 * failure — never a false "nothing here" while data is in flight. */
function SectionState({ loading, error, onRetry, label }: {
  loading: boolean; error: boolean; onRetry: () => void; label: string;
}) {
  if (loading) {
    return (
      <div aria-hidden className="space-y-1.5 py-1">
        <div className="skeleton h-3.5 w-3/4 rounded" />
        <div className="skeleton h-3.5 w-1/2 rounded" />
        <p className="sr-only">Loading {label}</p>
      </div>
    );
  }
  if (error) {
    return (
      <div className="flex items-center gap-2 py-1">
        <p className={quiet}>{label} could not load.</p>
        <Button onClick={onRetry}>Retry</Button>
      </div>
    );
  }
  return null;
}

export type ContextAction = 'task' | 'estimate' | 'invoice' | 'book' | null;

export default function InboxContextPanel({
  thread,
  onLinkContact,
  onClose,
  actionRequest,
}: {
  thread: UnifiedThread;
  onLinkContact: (contactId: string | null) => Promise<void>;
  onClose?: () => void;
  /** External signal (thread menu) to open a create form. */
  actionRequest?: { action: Exclude<ContextAction, null>; nonce: number } | null;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { toast } = useToast();
  const contactId = thread.contactId ?? undefined;
  const [action, setAction] = useState<ContextAction>(null);
  const [editing, setEditing] = useState(false);
  const [tagInput, setTagInput] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => {
    if (actionRequest) setAction(actionRequest.action);
  }, [actionRequest]);

  const contactQ = useQuery({
    queryKey: ['crm-contact', contactId],
    queryFn: () => crmApi.getContact(contactId!),
    enabled: !!contactId,
    staleTime: 30_000,
  });
  const contact: any = contactQ.data;
  const tags: string[] = contact?.tags ?? thread.tags ?? [];

  const dealsQ = useQuery({
    queryKey: ['inbox-context', 'deals', contactId],
    queryFn: () => getJson(`/api/opportunities?contactId=${contactId}`),
    enabled: !!contactId,
  });
  const tasksQ = useQuery({
    queryKey: ['inbox-context', 'tasks', contactId],
    queryFn: () => getJson(`/api/crm/tasks?contactId=${contactId}`),
    enabled: !!contactId,
  });
  const apptsQ = useQuery({
    queryKey: ['inbox-context', 'appointments', contactId],
    queryFn: () => getJson(`/api/business/appointments?contactId=${contactId}`),
    enabled: !!contactId,
  });
  const estimatesQ = useQuery({
    queryKey: ['inbox-context', 'estimates', contactId],
    queryFn: () => getJson(`/api/customer-workflows/estimates?contactId=${contactId}`),
    enabled: !!contactId,
  });
  const invoicesQ = useQuery({
    queryKey: ['inbox-context', 'invoices', contactId],
    queryFn: () => getJson(`/api/customer-workflows/invoices?contactId=${contactId}`),
    enabled: !!contactId,
  });
  const jobsQ = useQuery({
    queryKey: ['inbox-context', 'jobs', contactId],
    queryFn: () => getJson(`/api/customer-workflows/jobs?contactId=${contactId}`),
    enabled: !!contactId,
  });
  const eventsQ = useQuery({
    queryKey: ['contact-events', contactId],
    queryFn: () => getJson(`/api/crm/contacts/${contactId}/events`),
    enabled: !!contactId,
  });

  const deals: any[] = dealsQ.data?.opportunities ?? (Array.isArray(dealsQ.data) ? dealsQ.data : []);
  const openDeals = deals.filter((d) => d.status === 'open');
  const tasks: any[] = Array.isArray(tasksQ.data) ? tasksQ.data : [];
  const openTasks = tasks.filter((t) => t.status !== 'completed');
  const appts: any[] = Array.isArray(apptsQ.data) ? apptsQ.data : [];
  const upcoming = appts
    .filter((a) => new Date(a.startTime).getTime() >= Date.now() && a.status !== 'cancelled')
    .sort((a, b) => +new Date(a.startTime) - +new Date(b.startTime));
  const estimates: any[] = Array.isArray(estimatesQ.data) ? estimatesQ.data : estimatesQ.data?.items ?? [];
  const invoices: any[] = Array.isArray(invoicesQ.data) ? invoicesQ.data : invoicesQ.data?.items ?? [];
  const jobs: any[] = Array.isArray(jobsQ.data) ? jobsQ.data : jobsQ.data?.items ?? [];
  const openJobs = jobs.filter((j) => j.status === 'scheduled' || j.status === 'in_progress');
  const awaitingEstimates = estimates.filter((e) => e.status === 'sent');
  const unpaidInvoices = invoices.filter((i) => i.status === 'sent' || i.displayStatus === 'overdue');
  const lastPaid = invoices
    .filter((i) => i.status === 'paid')
    .sort((a, b) => +new Date(b.paidAt ?? 0) - +new Date(a.paidAt ?? 0))[0];
  const events: any[] = Array.isArray(eventsQ.data) ? eventsQ.data : [];

  const invalidateContext = () => {
    qc.invalidateQueries({ queryKey: ['inbox-context'] });
    qc.invalidateQueries({ queryKey: ['crm-contact', contactId] });
    qc.invalidateQueries({ queryKey: ['contact-events', contactId] });
  };
  const fail = (title: string) => (e: any) =>
    toast('error', title, e?.response?.data?.error || e?.message || 'Something went wrong.');

  const updateContact = useMutation({
    mutationFn: (data: any) => crmApi.updateContact(contactId!, data),
    onSuccess: () => { invalidateContext(); toast('success', 'Customer updated'); },
    onError: fail('Update failed'),
  });
  const addNote = useMutation({
    mutationFn: () =>
      postJson(`/api/crm/contacts/${contactId}/events`, { type: 'internal_comment', title: 'Internal Note', content: note.trim() }),
    onSuccess: () => { setNote(''); invalidateContext(); toast('success', 'Note saved'); },
    onError: fail('Note failed'),
  });

  const displayName = contact
    ? `${contact.firstName ?? ''} ${contact.lastName ?? ''}`.trim() || contact.email || thread.contactLabel
    : thread.contactLabel;

  return (
    <div className="ds-scroll flex h-full min-h-0 flex-col overflow-y-auto bg-[var(--bg)]" aria-label="Customer context">
      {/* Customer */}
      <section className="border-b border-[var(--border)] px-4 py-3">
        <div className="flex items-start gap-3">
          <InitialsDisc label={displayName} avatarUrl={thread.contactAvatarUrl} size={36} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-body-lg font-semibold text-[var(--text-main)]">{displayName}</p>
            <p className="truncate text-caption text-[var(--text-muted)]">
              {[contact?.title, contact?.company?.name].filter(Boolean).join(' · ') || thread.channelLabel}
            </p>
          </div>
          {onClose && (
            <Button variant="quiet" iconOnly aria-label="Close customer panel" onClick={onClose} icon={<X className="w-4 h-4" aria-hidden />} />
          )}
        </div>

        {contactId && contactQ.isLoading && !contact && (
          <div aria-hidden className="mt-2 space-y-1.5">
            <div className="skeleton h-3.5 w-2/3 rounded" />
            <div className="skeleton h-3.5 w-1/3 rounded" />
          </div>
        )}
        {contactId && contactQ.isError && !contact && (
          <div className="mt-2 flex items-center gap-2">
            <p className={quiet}>Customer details could not load.</p>
            <Button onClick={() => contactQ.refetch()}>Retry</Button>
          </div>
        )}
        {contactId ? (
          <>
            <div className="mt-2 space-y-0.5 text-body">
              {(contact?.email || thread.contactEmail) && (
                <p className="truncate text-[var(--text-muted)]">{contact?.email || thread.contactEmail}</p>
              )}
              {contact?.phone && <p className="truncate text-[var(--text-muted)]">{contact.phone}</p>}
              {contact?.location && <p className="truncate text-[var(--text-muted)]">{contact.location}</p>}
            </div>
            {contact?.dndEnabled && (
              <p role="alert" className="mt-2 flex items-start gap-1.5 rounded-[var(--radius-control)] bg-[var(--ds-danger-bg)] px-2.5 py-2 text-body text-[var(--text-main)]">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                Do Not Contact is on — email replies are blocked.
              </p>
            )}
            {contact?.suppression && (
              <p role="alert" className="mt-2 flex items-start gap-1.5 rounded-[var(--radius-control)] bg-[var(--ds-warning-bg)] px-2.5 py-2 text-body text-[var(--text-main)]">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                Suppressed for marketing ({contact.suppression.reason}). A direct reply still sends.
              </p>
            )}
            <div className="mt-3 flex flex-wrap gap-1.5">
              {tags.map((t) => (
                <Tag key={t} onRemove={() => updateContact.mutate({ tags: tags.filter((x) => x !== t) })} removeLabel={`Remove tag ${t}`}>
                  {t}
                </Tag>
              ))}
            </div>
            <div className="mt-2 flex gap-2">
              <TextField
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && tagInput.trim() && !tags.includes(tagInput.trim())) {
                    updateContact.mutate({ tags: [...tags, tagInput.trim()] });
                    setTagInput('');
                  }
                }}
                placeholder="Add tag, press Enter"
                aria-label="Add tag"
                className="flex-1"
              />
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="primary" icon={<ExternalLink className="w-4 h-4" aria-hidden />} onClick={() => navigate(`/crm/contacts/${contactId}`)}>
                View contact
              </Button>
              <Button onClick={() => setEditing((v) => !v)}>{editing ? 'Close edit' : 'Edit'}</Button>
              <Button
                onClick={async () => {
                  try { await onLinkContact(null); toast('success', 'Customer unlinked'); }
                  catch (e: any) { fail('Unlink failed')(e); }
                }}
              >
                Unlink
              </Button>
            </div>
            {editing && contact && (
              <EditContactForm
                contact={contact}
                saving={updateContact.isPending}
                onSave={(data) => updateContact.mutate(data, { onSuccess: () => setEditing(false) })}
              />
            )}
          </>
        ) : (
          <LinkContact thread={thread} onLinkContact={onLinkContact} />
        )}
      </section>

      {contactId && (
        <>
          {/* Next actions */}
          <Section title="Next actions">
            <div className="grid grid-cols-2 gap-2">
              <Button icon={<CheckSquare className="w-4 h-4" aria-hidden />} onClick={() => setAction(action === 'task' ? null : 'task')}>Task</Button>
              <Button icon={<FileText className="w-4 h-4" aria-hidden />} onClick={() => setAction(action === 'estimate' ? null : 'estimate')}>Estimate</Button>
              <Button icon={<Receipt className="w-4 h-4" aria-hidden />} onClick={() => setAction(action === 'invoice' ? null : 'invoice')}>Invoice</Button>
              <Button icon={<CalendarPlus className="w-4 h-4" aria-hidden />} onClick={() => setAction(action === 'book' ? null : 'book')}>Book</Button>
            </div>
            {action && (
              <CreateActionForm
                key={action}
                action={action}
                contactId={contactId}
                contactName={displayName}
                subject={thread.subject}
                onDone={() => { setAction(null); invalidateContext(); }}
                onCancel={() => setAction(null)}
              />
            )}
          </Section>

          {/* Open work */}
          <Section title="Open work">
            <SectionState
              loading={dealsQ.isLoading || tasksQ.isLoading || apptsQ.isLoading || jobsQ.isLoading}
              error={dealsQ.isError && tasksQ.isError && apptsQ.isError && jobsQ.isError}
              onRetry={() => { dealsQ.refetch(); tasksQ.refetch(); apptsQ.refetch(); jobsQ.refetch(); }}
              label="Open work"
            />
            {openDeals.slice(0, 3).map((d) => (
              <Row
                key={d.id}
                to={`/crm/opportunities/${d.id}`}
                title={d.title}
                meta={d.pipelineStage?.name || d.stage || 'Deal'}
                right={d.amount != null ? `$${Number(d.amount).toLocaleString()}` : undefined}
              />
            ))}
            {openJobs.slice(0, 3).map((j) => (
              <Row
                key={j.id}
                title={j.title}
                meta={`Job · ${String(j.status).replace('_', ' ')}${j.scheduledStart ? ` · ${new Date(j.scheduledStart).toLocaleDateString()}` : ''}`}
              />
            ))}
            {upcoming.slice(0, 2).map((a) => (
              <Row
                key={a.id}
                title={a.title}
                meta={`Appointment · ${new Date(a.startTime).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`}
              />
            ))}
            {openTasks.slice(0, 3).map((t) => (
              <Row
                key={t.id}
                title={t.title}
                meta={`Task${t.dueDate ? ` · due ${new Date(t.dueDate).toLocaleDateString()}${new Date(t.dueDate).getTime() < Date.now() ? ' · overdue' : ''}` : ''}`}
              />
            ))}
            {openDeals.length + openJobs.length + upcoming.length + openTasks.length === 0
              && !dealsQ.isLoading && !tasksQ.isLoading && !apptsQ.isLoading && !jobsQ.isLoading && (
              <p className={quiet}>No open deals, jobs, appointments, or tasks.</p>
            )}
          </Section>

          {/* Money */}
          <Section title="Money">
            <SectionState
              loading={estimatesQ.isLoading || invoicesQ.isLoading}
              error={estimatesQ.isError && invoicesQ.isError}
              onRetry={() => { estimatesQ.refetch(); invoicesQ.refetch(); }}
              label="Money records"
            />
            {awaitingEstimates.slice(0, 3).map((e) => (
              <Row key={e.id} title={e.title || 'Estimate'} meta="Estimate awaiting decision" right={money(e.totalCents ?? 0, e.currency || 'USD')} />
            ))}
            {unpaidInvoices.slice(0, 3).map((i) => (
              <Row
                key={i.id}
                title={i.title || 'Invoice'}
                meta={`Invoice ${i.displayStatus || i.status}${i.dueDate ? ` · due ${new Date(i.dueDate).toLocaleDateString()}` : ''}`}
                right={money(i.totalCents ?? 0, i.currency || 'USD')}
              />
            ))}
            {lastPaid && (
              <Row
                title={lastPaid.title || 'Invoice'}
                meta={`Last paid${lastPaid.paidAt ? ` · ${new Date(lastPaid.paidAt).toLocaleDateString()}` : ''}`}
                right={money(lastPaid.totalCents ?? 0, lastPaid.currency || 'USD')}
              />
            )}
            {awaitingEstimates.length + unpaidInvoices.length === 0 && !lastPaid
              && !estimatesQ.isLoading && !invoicesQ.isLoading
              && !(estimatesQ.isError && invoicesQ.isError) && (
              <p className={quiet}>No estimates or invoices yet.</p>
            )}
          </Section>

          {/* Notes / activity */}
          <Section title="Notes">
            <Field label="Internal note">
              <TextAreaField
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                placeholder="Visible to your team only"
              />
            </Field>
            <div className="mt-2 flex justify-end">
              <Button variant="primary" disabled={!note.trim()} loading={addNote.isPending} onClick={() => addNote.mutate()}>
                Save note
              </Button>
            </div>
            <div className="mt-2 space-y-2">
              <SectionState loading={eventsQ.isLoading} error={eventsQ.isError} onRetry={() => eventsQ.refetch()} label="Notes" />
              {events.slice(0, 5).map((ev) => (
                <div key={ev.id}>
                  <p className="text-body font-medium text-[var(--text-main)]">{ev.title || 'Note'}</p>
                  {ev.content && <p className="whitespace-pre-wrap text-body text-[var(--text-muted)]">{String(ev.content).replace(/<[^>]*>/g, '')}</p>}
                  <p className="text-caption text-[var(--text-muted)]">
                    {ev.createdAt ? new Date(ev.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''}
                  </p>
                </div>
              ))}
              {events.length === 0 && !eventsQ.isLoading && !eventsQ.isError && <p className={quiet}>No notes yet.</p>}
            </div>
          </Section>
        </>
      )}
    </div>
  );
}

function EditContactForm({ contact, saving, onSave }: { contact: any; saving: boolean; onSave: (data: any) => void }) {
  const [form, setForm] = useState({
    firstName: contact.firstName ?? '',
    lastName: contact.lastName ?? '',
    email: contact.email ?? '',
    phone: contact.phone ?? '',
    title: contact.title ?? '',
    location: contact.location ?? '',
    source: contact.source ?? '',
    status: contact.status ?? '',
  });
  const set = (k: string) => (e: any) => setForm({ ...form, [k]: e.target.value });
  return (
    <div className="mt-3 space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <Field label="First name"><TextField value={form.firstName} onChange={set('firstName')} /></Field>
        <Field label="Last name"><TextField value={form.lastName} onChange={set('lastName')} /></Field>
      </div>
      <Field label="Email"><TextField type="email" value={form.email} onChange={set('email')} /></Field>
      <Field label="Phone"><TextField value={form.phone} onChange={set('phone')} /></Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Title"><TextField value={form.title} onChange={set('title')} /></Field>
        <Field label="Location"><TextField value={form.location} onChange={set('location')} /></Field>
        <Field label="Source"><TextField value={form.source} onChange={set('source')} /></Field>
        <Field label="Status"><TextField value={form.status} onChange={set('status')} /></Field>
      </div>
      <div className="flex justify-end">
        <Button
          variant="primary"
          loading={saving}
          onClick={() =>
            onSave({
              firstName: form.firstName,
              lastName: form.lastName,
              email: form.email || null,
              phone: form.phone || null,
              title: form.title || null,
              location: form.location || null,
              source: form.source || null,
              status: form.status || null,
            })
          }
        >
          Save customer
        </Button>
      </div>
    </div>
  );
}

function LinkContact({ thread, onLinkContact }: { thread: UnifiedThread; onLinkContact: (id: string | null) => Promise<void> }) {
  const { toast } = useToast();
  const [search, setSearch] = useState('');
  const label = thread.contactLabel && !thread.contactLabel.includes('@') ? thread.contactLabel : '';
  const [first, ...rest] = label.split(' ');
  const [form, setForm] = useState({ firstName: first || '', lastName: rest.join(' '), email: thread.contactEmail || '' });
  const resultsQ = useQuery({
    queryKey: ['link-contact-search', search],
    queryFn: () => getJson(`/api/crm/contacts?search=${encodeURIComponent(search)}&limit=8`),
    enabled: search.trim().length >= 2,
  });
  const results: any[] = resultsQ.data?.contacts ?? (Array.isArray(resultsQ.data) ? resultsQ.data : []);
  const link = useMutation({
    mutationFn: (id: string) => onLinkContact(id),
    onSuccess: () => toast('success', 'Customer linked'),
    onError: (e: any) => toast('error', 'Link failed', e?.message),
  });
  const create = useMutation({
    mutationFn: async () => {
      const created: any = await crmApi.createContact({
        firstName: form.firstName.trim() || 'Unknown',
        lastName: form.lastName.trim(),
        email: form.email.trim() || null,
        source: 'Inbox',
      } as any);
      if (!created?.id) throw new Error('Contact was not created');
      await onLinkContact(created.id);
    },
    onSuccess: () => toast('success', 'Customer created and linked'),
    onError: (e: any) => toast('error', 'Create failed', e?.response?.data?.error || e?.message),
  });
  return (
    <div className="mt-3 space-y-3">
      <p className={quiet}>No customer linked yet. Link one to see deals, jobs, money, and notes here.</p>
      <Field label="Link existing customer">
        <TextField value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or email" />
      </Field>
      {results.map((c) => (
        <Button key={c.id} className="w-full justify-start" disabled={link.isPending} onClick={() => link.mutate(c.id)}>
          {`${c.firstName ?? ''} ${c.lastName ?? ''}`.trim() || c.email}
          {c.email ? ` · ${c.email}` : ''}
          {c.dndEnabled ? ' · Do Not Contact' : ''}
        </Button>
      ))}
      {search.trim().length >= 2 && resultsQ.isLoading && <p className={quiet}>Searching…</p>}
      {search.trim().length >= 2 && resultsQ.isError && <p className={quiet}>Search failed. Try again.</p>}
      {search.trim().length >= 2 && results.length === 0 && !resultsQ.isLoading && !resultsQ.isError && (
        <p className={quiet}>No contacts match that search.</p>
      )}
      <div className="space-y-2 border-t border-[var(--border)] pt-3">
        <p className="text-body font-semibold text-[var(--text-main)]">Or create a customer</p>
        <div className="grid grid-cols-2 gap-2">
          <Field label="First name"><TextField value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} /></Field>
          <Field label="Last name"><TextField value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} /></Field>
        </div>
        <Field label="Email"><TextField type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
        <Button
          variant="primary"
          className="w-full"
          disabled={!form.firstName.trim() && !form.email.trim()}
          loading={create.isPending}
          onClick={() => create.mutate()}
        >
          Create and link
        </Button>
      </div>
    </div>
  );
}

function CreateActionForm({
  action,
  contactId,
  contactName,
  subject,
  onDone,
  onCancel,
}: {
  action: Exclude<ContextAction, null>;
  contactId: string;
  contactName: string;
  subject: string | null;
  onDone: () => void;
  onCancel: () => void;
}) {
  const { toast } = useToast();
  const [title, setTitle] = useState(
    action === 'book' ? `Meeting with ${contactName}` : subject || '',
  );
  const [itemName, setItemName] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [time, setTime] = useState('10:00');
  const [duration, setDuration] = useState('30');
  const [priority, setPriority] = useState('medium');
  const [created, setCreated] = useState<{ id: string; label: string } | null>(null);

  const create = useMutation({
    mutationFn: async () => {
      if (action === 'task') {
        return postJson('/api/crm/tasks', {
          title: title.trim(),
          contactId,
          priority,
          dueDate: date ? new Date(`${date}T${time || '09:00'}`).toISOString() : null,
        });
      }
      if (action === 'book') {
        const start = new Date(`${date}T${time}`);
        const end = new Date(start.getTime() + Number(duration || 30) * 60_000);
        return postJson('/api/business/appointments', {
          title: title.trim(),
          type: 'meeting',
          contactId,
          startTime: start.toISOString(),
          endTime: end.toISOString(),
          status: 'scheduled',
        });
      }
      const cents = Math.round(Number(amount) * 100);
      const body = {
        contactId,
        title: title.trim() || undefined,
        lineItems: [{ name: itemName.trim() || title.trim() || 'Service', quantity: 1, unitPriceCents: cents }],
      };
      return postJson(`/api/customer-workflows/${action === 'estimate' ? 'estimates' : 'invoices'}`, body);
    },
    onSuccess: (data: any) => {
      if (action === 'estimate' || action === 'invoice') {
        setCreated({ id: data.id, label: `${action === 'estimate' ? 'Estimate' : 'Invoice'} draft created — review it, then send.` });
        toast('success', action === 'estimate' ? 'Estimate draft created' : 'Invoice draft created');
      } else {
        toast('success', action === 'task' ? 'Task created' : 'Appointment booked');
        onDone();
      }
    },
    onError: (e: any) => toast('error', 'Create failed', e?.message),
  });

  const send = useMutation({
    mutationFn: () =>
      postJson(`/api/customer-workflows/${action === 'estimate' ? 'estimates' : 'invoices'}/${created!.id}/send`, {}),
    onSuccess: () => {
      toast('success', action === 'estimate' ? 'Estimate sent for approval' : 'Invoice sent');
      onDone();
    },
    onError: (e: any) => toast('error', 'Send failed', e?.message),
  });

  const moneyValid = action === 'task' || action === 'book' || (Number(amount) > 0 && (itemName.trim() || title.trim()));
  const valid = title.trim() && moneyValid && (action !== 'book' || (date && time));

  if (created) {
    return (
      <div className="mt-3 space-y-2 rounded-[var(--radius-panel)] bg-[var(--surface)] p-3">
        <p className="text-body text-[var(--text-main)]">{created.label}</p>
        <p className="text-body text-[var(--text-muted)]">
          {title || itemName} · {money(Math.round(Number(amount) * 100))} · to {contactName}
        </p>
        <div className="flex gap-2">
          <Button variant="primary" loading={send.isPending} onClick={() => send.mutate()}>
            Send {action}
          </Button>
          <Button onClick={onDone}>Keep as draft</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-3 space-y-2 rounded-[var(--radius-panel)] bg-[var(--surface)] p-3">
      <p className="text-body font-semibold text-[var(--text-main)]">
        {action === 'task' ? 'New task' : action === 'book' ? 'Book appointment' : action === 'estimate' ? 'New estimate' : 'New invoice'}
      </p>
      <Field label="Title">
        <TextField value={title} onChange={(e) => setTitle(e.target.value)} placeholder={action === 'task' ? 'Follow up…' : 'Title'} />
      </Field>
      {(action === 'estimate' || action === 'invoice') && (
        <>
          <Field label="Line item">
            <TextField value={itemName} onChange={(e) => setItemName(e.target.value)} placeholder="What is this for?" />
          </Field>
          <Field label="Amount (USD)">
            <TextField type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
          </Field>
        </>
      )}
      {(action === 'task' || action === 'book') && (
        <div className="grid grid-cols-2 gap-2">
          <Field label={action === 'task' ? 'Due date' : 'Date'}>
            <TextField type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Time">
            <TextField type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </Field>
        </div>
      )}
      {action === 'task' && (
        <Field label="Priority">
          <SelectField value={priority} onChange={(e) => setPriority(e.target.value)}>
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </SelectField>
        </Field>
      )}
      {action === 'book' && (
        <Field label="Duration">
          <SelectField value={duration} onChange={(e) => setDuration(e.target.value)}>
            <option value="15">15 minutes</option>
            <option value="30">30 minutes</option>
            <option value="60">1 hour</option>
            <option value="120">2 hours</option>
          </SelectField>
        </Field>
      )}
      <div className="flex justify-end gap-2">
        <Button onClick={onCancel}>Cancel</Button>
        <Button variant="primary" disabled={!valid} loading={create.isPending} onClick={() => create.mutate()}>
          {action === 'book' ? 'Book' : action === 'task' ? 'Create task' : `Create ${action} draft`}
        </Button>
      </div>
    </div>
  );
}
