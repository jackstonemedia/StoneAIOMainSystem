/**
 * Contact profile (clean redesign, branch agent/contact-profile-clean —
 * NOT merged, awaiting Jack's verdict from screenshots).
 *
 * Layout: identity strip (name/company/tags/status/DND + uniform actions)
 * and a real-data money/next-step strip under the 52px legacy header;
 * left rail = label/value property rows grouped About / Contact /
 * Business / Custom with inline click-to-edit (empty fields hidden until
 * "Show all fields"); center = composer (note / email / task) pinned
 * over one chronological timeline with kind filters (CrmTimeline);
 * right icon rail keeps the management panels that cannot fold into a
 * timeline (notes search/color, opportunities, tasks, appointments,
 * documents). No AI summary: no contact-summary endpoint exists, so
 * none is faked. Money strip reads the same per-contact estimate /
 * invoice / task endpoints the Inbox context panel uses; a datum with
 * no real value is omitted, never invented.
 */
import { useRef, useState, type ReactNode } from 'react';
import {
  ChevronLeft, Plus, Phone, CheckCircle2, Mail, Copy, Check,
  ChevronDown, Lock, FileText, RefreshCw, CheckSquare, Briefcase,
  X, Calendar, Search, Tag, FolderOpen,
} from '../../components/shared/icons';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import ContactAppointmentsTab from '../../components/crm/ContactAppointmentsTab';
import ContactDealsTab from '../../components/crm/ContactDealsTab';
import ContactTasksTab from '../../components/crm/ContactTasksTab';
import ContactDocumentsTab from '../../components/crm/ContactDocumentsTab';
import CrmTimeline from '../../components/crm/CrmTimeline';
import CustomFieldValues from '../../components/crm/CustomFieldValues';
import { useToast } from '../../components/ui/Toast';
import { apiFetch } from '../../lib/apiClient';
import { NotionEditor } from '../../components/editor/NotionEditor';
import LeadScoreRing from '../../components/crm/LeadScoreRing';
import { Button, PageFrame, Tag as TagPill } from '../../components/shared';

const money = (cents: number, currency = 'USD') =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: cents % 100 === 0 ? 0 : 2 }).format(cents / 100);

const fmtDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : null;

/** Collapsible rail section, flush divider, sentence-case header. */
function Section({ title, children, defaultOpen = true }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="border-b border-border/60 px-4 py-3">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-1 text-left"
      >
        <span className="flex-1 text-[13px] font-semibold text-text-main">{title}</span>
        <ChevronDown className={`w-4 h-4 text-text-muted transition-transform duration-100 ${open ? '' : '-rotate-90'}`} aria-hidden />
      </button>
      {open && <div className="mt-1.5">{children}</div>}
    </section>
  );
}

/**
 * One property row: muted label left, value right, click value to edit
 * inline (Enter/blur saves, Esc cancels). No bordered input box at rest.
 */
function PropRow({
  label, value, display, type = 'text', copyable, onSave,
}: {
  label: string;
  value: string;
  display?: string;
  type?: 'text' | 'date';
  copyable?: boolean;
  onSave: (next: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [copied, setCopied] = useState(false);
  const commit = () => {
    setEditing(false);
    if (draft !== value) onSave(draft.trim());
  };
  return (
    <div className="group flex items-center gap-3 py-[5px]">
      <span className="w-[104px] shrink-0 text-[12px] text-text-muted">{label}</span>
      {editing ? (
        <input
          autoFocus
          type={type}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
            if (e.key === 'Escape') { setDraft(value); setEditing(false); }
          }}
          aria-label={label}
          className="min-w-0 flex-1 rounded-[var(--radius-control)] bg-surface px-2 py-1 text-[13px] font-medium text-text-main outline-none ring-1 ring-[var(--ds-accent)]"
        />
      ) : (
        <>
          <button
            type="button"
            title={`Edit ${label.toLowerCase()}`}
            onClick={() => { setDraft(value); setEditing(true); }}
            className="min-w-0 flex-1 truncate rounded-[var(--radius-control)] px-2 py-1 -ml-2 text-left text-[13px] font-medium text-text-main hover:bg-surface-hover/60 focus-visible:outline-2 focus-visible:outline-[var(--ds-focus-ring)]"
          >
            {display ?? value ?? ''}
            {!(display ?? value) && <span className="font-normal text-text-muted/60">Add</span>}
          </button>
          {copyable && value && (
            <button
              type="button"
              aria-label={`Copy ${label.toLowerCase()}`}
              onClick={() => {
                navigator.clipboard?.writeText(value).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1400);
                }).catch(() => {});
              }}
              className="shrink-0 text-text-muted opacity-0 transition-opacity hover:text-text-main group-hover:opacity-100 focus-visible:opacity-100"
            >
              {copied ? <Check className="w-3.5 h-3.5" aria-hidden /> : <Copy className="w-3.5 h-3.5" aria-hidden />}
            </button>
          )}
        </>
      )}
    </div>
  );
}

type RightTab = 'notes' | 'deals' | 'tasks' | 'appointments' | 'documents';
type ComposerMode = 'note' | 'email' | 'task';

export default function ContactDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { toast } = useToast();

  const [composerMode, setComposerMode] = useState<ComposerMode>('note');
  const [emailSubject, setEmailSubject] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDue, setTaskDue] = useState('');
  const [scheduleRequestKey, setScheduleRequestKey] = useState(0);
  const [commsText, setCommsText] = useState('');
  const composerRef = useRef<HTMLDivElement>(null);

  const [showAllFields, setShowAllFields] = useState(false);
  const [rightTab, setRightTab] = useState<RightTab>('notes');
  const [isRightPanelOpen, setIsRightPanelOpen] = useState(false);
  const [newNote, setNewNote] = useState('');
  const [isCreatingNote, setIsCreatingNote] = useState(false);
  const [selectedColor, setSelectedColor] = useState('#fef3c7');
  const [noteSearch, setNoteSearch] = useState('');
  const [noteSort, setNoteSort] = useState<'desc' | 'asc'>('desc');
  const [isAddingTag, setIsAddingTag] = useState(false);
  const [newTagText, setNewTagText] = useState('');

  // /api/crm/tags returns {id, name, color} objects — normalize to names.
  // (The old page typed these as strings and crashed rendering them.)
  const { data: workspaceTags = [] } = useQuery<string[]>({
    queryKey: ['workspace-tags'],
    queryFn: async () => {
      const r = await apiFetch('/api/crm/tags');
      if (!r.ok) return [];
      const rows = await r.json().catch(() => []);
      return (Array.isArray(rows) ? rows : []).map((t: any) => (typeof t === 'string' ? t : t?.name)).filter(Boolean);
    },
  });
  const { data: members = [] } = useQuery<any[]>({
    queryKey: ['settings', 'team'],
    queryFn: () => apiFetch('/api/settings/team').then((r) => (r.ok ? r.json() : [])),
  });

  // Detail endpoint is the source of truth (see git history: the old page
  // loaded from the paginated list and saving wiped unseen fields).
  const { data: contactDetail, isLoading: contactLoading, error: contactError } = useQuery<any>({
    queryKey: ['contact', id],
    queryFn: async () => {
      const r = await apiFetch(`/api/crm/contacts/${id}`);
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`Contact failed to load (${r.status})`);
      return r.json();
    },
    enabled: Boolean(id),
  });
  const contact = contactDetail
    ? {
        ...contactDetail,
        jobTitle: contactDetail.title ?? '',
        tags: contactDetail.tags ?? (() => { try { return JSON.parse(contactDetail.tagsJson || '[]'); } catch { return []; } })(),
      }
    : null;

  const { data: events = [] } = useQuery<any[]>({
    queryKey: ['contact-events', id],
    queryFn: () => apiFetch(`/api/crm/contacts/${id}/events`).then((r) => (r.ok ? r.json() : [])),
  });

  // Money / next-step strip — real per-contact endpoints (same ones the
  // Inbox context panel reads). Missing data omits the item.
  const estimatesQ = useQuery<any>({
    queryKey: ['contact-money', 'estimates', id],
    queryFn: () => apiFetch(`/api/customer-workflows/estimates?contactId=${id}`).then((r) => (r.ok ? r.json() : [])),
    enabled: Boolean(id),
  });
  const invoicesQ = useQuery<any>({
    queryKey: ['contact-money', 'invoices', id],
    queryFn: () => apiFetch(`/api/customer-workflows/invoices?contactId=${id}`).then((r) => (r.ok ? r.json() : [])),
    enabled: Boolean(id),
  });
  const tasksQ = useQuery<any[]>({
    queryKey: ['tasks', id],
    queryFn: () => apiFetch(`/api/crm/tasks?contactId=${id}`).then((r) => (r.ok ? r.json() : [])),
    enabled: Boolean(id),
  });

  const invalidateActivity = () => {
    qc.invalidateQueries({ queryKey: ['contact-events', id] });
    qc.invalidateQueries({ queryKey: ['contact', id, 'timeline'] });
  };

  const addEvent = useMutation({
    mutationFn: async ({ type, content, metadata }: { type: string; content: string; metadata?: any }) => {
      const res = await apiFetch(`/api/crm/contacts/${id}/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type,
          title: type === 'note' ? 'Left a Note'
            : type === 'internal_comment' ? 'Added Internal Comment'
            : type === 'email' ? `Emailed ${contact.email || 'Contact'}`
            : `Logged ${type}`,
          content,
          metadata,
        }),
      });
      if (!res.ok) throw new Error();
      return res.json();
    },
    onSuccess: () => {
      invalidateActivity();
      setCommsText('');
      toast('success', 'Activity logged successfully');
    },
    onError: () => toast('error', 'Failed to log activity'),
  });

  // Real Gmail send through the conversations service; no connected
  // Gmail is an honest server error and nothing is logged as sent.
  const sendEmail = useMutation({
    mutationFn: async () => {
      const plain = commsText
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p>/gi, '\n\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/g, ' ')
        .trim();
      const res = await apiFetch('/api/business/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contactId: id,
          channel: 'email',
          subject: emailSubject.trim() || '(no subject)',
          body: plain,
          to: contact.email,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Email failed (${res.status})`);
      return data;
    },
    onSuccess: async () => {
      try {
        await apiFetch(`/api/crm/contacts/${id}/events`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'email',
            title: `Emailed ${contact.email}`,
            content: commsText,
            metadata: { subject: emailSubject.trim() || '(no subject)' },
          }),
        });
      } catch { /* email sent; activity record is best-effort */ }
      invalidateActivity();
      setCommsText('');
      setEmailSubject('');
      toast('success', 'Email sent', `Sent to ${contact.email} via Gmail`);
    },
    onError: (err: any) => toast('error', 'Email not sent', err?.message || 'Could not send email'),
  });

  const createTask = useMutation({
    mutationFn: async () => {
      const res = await apiFetch('/api/crm/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: taskTitle.trim(),
          contactId: id,
          dueDate: taskDue ? new Date(taskDue).toISOString() : null,
          priority: 'medium',
          type: 'follow_up',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Task failed (${res.status})`);
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tasks', id] });
      invalidateActivity();
      setTaskTitle('');
      setTaskDue('');
      toast('success', 'Task created');
    },
    onError: (err: any) => toast('error', 'Task not created', err?.message || 'Could not create task'),
  });

  const handleSend = () => {
    if (composerMode === 'task') {
      if (taskTitle.trim()) createTask.mutate();
      return;
    }
    if (!commsText.replace(/<[^>]+>/g, '').trim()) return;
    if (composerMode === 'email') {
      if (!contact.email) {
        toast('error', 'Email not sent', 'This contact has no email address.');
        return;
      }
      if (contact.dndEnabled) {
        toast('error', 'Email not sent', 'Do Not Contact is on for this contact.');
        return;
      }
      sendEmail.mutate();
      return;
    }
    addEvent.mutate({ type: 'note', content: commsText });
  };

  const updateContact = useMutation({
    mutationFn: async (data: any) => {
      const res = await apiFetch(`/api/crm/contacts/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error();
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contacts'] });
      qc.invalidateQueries({ queryKey: ['contact', id] });
    },
    onError: () => toast('error', 'Failed to update contact'),
  });

  const saveField = (patch: Record<string, any>) =>
    updateContact.mutate(patch, { onSuccess: () => toast('success', 'Contact updated') });

  const handleAddTag = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && newTagText.trim()) {
      const currentTags = contact.tags || [];
      if (!currentTags.includes(newTagText.trim())) {
        updateContact.mutate({ tagsJson: JSON.stringify([...currentTags, newTagText.trim()]) });
      }
      setNewTagText('');
      setIsAddingTag(false);
    } else if (e.key === 'Escape') {
      setNewTagText('');
      setIsAddingTag(false);
    }
  };
  const addTag = (tag: string) => {
    const currentTags = contact.tags || [];
    if (tag.trim() && !currentTags.includes(tag.trim())) {
      updateContact.mutate({ tagsJson: JSON.stringify([...currentTags, tag.trim()]) });
    }
    setNewTagText('');
    setIsAddingTag(false);
  };
  const handleRemoveTag = (tagToRemove: string) => {
    const currentTags = contact.tags || [];
    updateContact.mutate({ tagsJson: JSON.stringify(currentTags.filter((t: string) => t !== tagToRemove)) });
  };

  if (!contactLoading && !contactError && !contact) return (
    <div className="flex flex-col items-center justify-center h-full w-full bg-bg space-y-3 p-12 text-center">
      <h2 className="text-[18px] font-bold text-text-main">Contact not found</h2>
      <p className="text-[13px] text-text-muted">This contact does not exist in your workspace, or was deleted.</p>
      <Link to="/crm/contacts" className="px-4 py-2 bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] text-[12px] font-semibold rounded-[var(--radius-control)]">
        Back to Contacts
      </Link>
    </div>
  );

  if (contactError) return (
    <div className="flex flex-col items-center justify-center h-full w-full bg-bg space-y-3 p-12 text-center">
      <h2 className="text-[18px] font-bold text-text-main">Contact failed to load</h2>
      <p className="text-[13px] text-[var(--ds-danger)]">{(contactError as Error).message}</p>
      <Link to="/crm/contacts" className="px-4 py-2 bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] text-[12px] font-semibold rounded-[var(--radius-control)]">
        Back to Contacts
      </Link>
    </div>
  );

  if (!contact) return (
    <div className="flex flex-col h-full w-full bg-bg" aria-busy="true">
      <div className="h-[52px] shrink-0 flex items-center gap-3 px-4 bg-[var(--sidebar-bg)] border-b border-[var(--border)]">
        <div className="skeleton h-4 w-36 rounded" />
        <div className="skeleton h-3 w-24 rounded" />
      </div>
      <div className="flex-1 flex w-full min-h-0">
        <div className="hidden lg:block w-[320px] shrink-0 border-r border-border p-4 space-y-4">
          {[1, 2, 3].map((s) => (
            <div key={s} className="space-y-2.5">
              <div className="skeleton h-3 w-20 rounded" />
              {[1, 2, 3].map((f) => <div key={f} className="skeleton h-4 w-full rounded" />)}
            </div>
          ))}
        </div>
        <div className="flex-1 p-6 space-y-4">
          <div className="skeleton h-24 w-full rounded-[8px]" />
          {[1, 2, 3].map((e) => (
            <div key={e} className="flex gap-3 pt-2">
              <div className="skeleton w-8 h-8 rounded-full shrink-0" />
              <div className="space-y-2 flex-1">
                <div className="skeleton h-3 w-48 rounded" />
                <div className="skeleton h-3 w-64 rounded" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  const openRight = (tab: RightTab) => { setRightTab(tab); setIsRightPanelOpen(true); };
  const focusComposer = (mode: ComposerMode) => {
    setComposerMode(mode);
    composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // --- Money / next-step facts (real data only; omit what doesn't exist)
  const estimates: any[] = Array.isArray(estimatesQ.data) ? estimatesQ.data : estimatesQ.data?.items ?? [];
  const invoices: any[] = Array.isArray(invoicesQ.data) ? invoicesQ.data : invoicesQ.data?.items ?? [];
  const awaiting = estimates.filter((e) => e.status === 'sent');
  const unpaid = invoices.filter((i) => i.status === 'sent' || i.displayStatus === 'overdue');
  const paid = invoices.filter((i) => i.status === 'paid');
  const currency = (unpaid[0] ?? awaiting[0] ?? paid[0])?.currency || 'USD';
  const sum = (rows: any[]) => rows.reduce((acc, r) => acc + (r.totalCents ?? 0), 0);
  const openTasks = (Array.isArray(tasksQ.data) ? tasksQ.data : [])
    .filter((t: any) => t.status !== 'completed')
    .sort((a: any, b: any) => +new Date(a.dueDate ?? '2999-01-01') - +new Date(b.dueDate ?? '2999-01-01'));
  const nextTask = openTasks[0];

  const stripItems: Array<{ label: string; value: string; danger?: boolean }> = [];
  if (awaiting.length) stripItems.push({ label: awaiting.length === 1 ? 'Estimate awaiting' : `${awaiting.length} estimates awaiting`, value: money(sum(awaiting), currency) });
  if (unpaid.length) stripItems.push({ label: unpaid.length === 1 ? 'Invoice unpaid' : `${unpaid.length} invoices unpaid`, value: money(sum(unpaid), currency), danger: unpaid.some((i) => i.displayStatus === 'overdue') });
  if (paid.length) stripItems.push({ label: 'Lifetime paid', value: money(sum(paid), currency) });
  if (contact.lastContactedAt) stripItems.push({ label: 'Last contacted', value: fmtDate(contact.lastContactedAt)! });
  if (nextTask) stripItems.push({ label: 'Next task', value: `${nextTask.title}${nextTask.dueDate ? ` · ${fmtDate(nextTask.dueDate)}` : ''}` });

  const website = (() => {
    try { return JSON.parse(contact.socialProfilesJson || '{}').website || ''; } catch { return ''; }
  })();
  const ownerId = contact.ownerId ?? contact.assignedUserId ?? '';
  const ownerName = members.find((m: any) => m.userId === ownerId)?.displayName || '';

  type Field = { label: string; value: string; display?: string; type?: 'text' | 'date'; copyable?: boolean; save: (v: string) => void };
  const aboutFields: Field[] = [
    { label: 'First name', value: contact.firstName || '', save: (v) => saveField({ firstName: v }) },
    { label: 'Last name', value: contact.lastName || '', save: (v) => saveField({ lastName: v }) },
    {
      label: 'Date of birth', type: 'date',
      value: contact.dateOfBirth ? new Date(contact.dateOfBirth).toISOString().split('T')[0] : '',
      display: fmtDate(contact.dateOfBirth) ?? '',
      save: (v) => saveField({ dateOfBirth: v ? new Date(v).toISOString() : null }),
    },
    { label: 'Type', value: contact.status || '', save: (v) => saveField({ status: v || null }) },
    { label: 'Source', value: contact.source || '', save: (v) => saveField({ source: v || null }) },
  ];
  const contactFields: Field[] = [
    { label: 'Email', value: contact.email || '', copyable: true, save: (v) => saveField({ email: v || null }) },
    { label: 'Phone', value: contact.phone || '', copyable: true, save: (v) => saveField({ phone: v || null }) },
    { label: 'Location', value: contact.location || '', save: (v) => saveField({ location: v || null }) },
    {
      label: 'Website', value: website,
      save: (v) => {
        let profiles: Record<string, any> = {};
        try { profiles = JSON.parse(contact.socialProfilesJson || '{}'); } catch { profiles = {}; }
        saveField({ socialProfilesJson: JSON.stringify({ ...profiles, website: v || undefined }) });
      },
    },
  ];
  const businessFields: Field[] = [
    { label: 'Business', value: contact.businessName || '', save: (v) => saveField({ businessName: v }) },
    { label: 'Job title', value: contact.jobTitle || '', save: (v) => saveField({ title: v || null }) },
  ];
  const visible = (fields: Field[]) => fields.filter((f) => showAllFields || f.value);
  const hiddenCount = [...aboutFields, ...contactFields, ...businessFields].filter((f) => !f.value).length
    + (ownerId ? 0 : 1);

  const initials = `${contact.firstName?.[0] ?? ''}${contact.lastName?.[0] ?? ''}`.toUpperCase() || '?';

  return (
    <PageFrame legacyHeader
      title={contact.name}
      totals={[contact.jobTitle, contact.businessName].filter(Boolean).join(' at ') || undefined}
      mainAction={
        <Button variant="primary" icon={<Mail className="w-4 h-4" aria-hidden />} onClick={() => focusComposer('email')}>
          <span className="hidden sm:inline">Send Email</span>
          <span className="sm:hidden">Email</span>
        </Button>
      }
      menuGroups={[
        {
          label: 'View',
          items: [
            { id: 'notes', label: 'Notes', checked: rightTab === 'notes' && isRightPanelOpen, onSelect: () => openRight('notes') },
            { id: 'deals', label: 'Opportunities', checked: rightTab === 'deals' && isRightPanelOpen, onSelect: () => openRight('deals') },
            { id: 'tasks', label: 'Tasks', checked: rightTab === 'tasks' && isRightPanelOpen, onSelect: () => openRight('tasks') },
            { id: 'appointments', label: 'Appointments', checked: rightTab === 'appointments' && isRightPanelOpen, onSelect: () => openRight('appointments') },
            { id: 'documents', label: 'Documents', checked: rightTab === 'documents' && isRightPanelOpen, onSelect: () => openRight('documents') },
          ],
        },
        {
          label: 'Data',
          items: [
            { id: 'schedule', label: 'Schedule Meeting', onSelect: () => { openRight('appointments'); setScheduleRequestKey((k) => k + 1); } },
            { id: 'back', label: 'Back to Contacts', onSelect: () => navigate('/crm/contacts') },
          ],
        },
      ]}
    >
      {/* Identity strip: who + tags + status + uniform actions */}
      <div className="shrink-0 border-b border-border bg-bg px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Link to="/crm/contacts" className="flex items-center text-[12px] font-semibold text-text-muted hover:text-text-main transition-colors">
            <ChevronLeft className="w-3.5 h-3.5 mr-0.5" aria-hidden /> Contacts
          </Link>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface text-[12px] font-semibold text-text-main" aria-hidden>
            {initials}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[14px] font-semibold leading-5 text-text-main">{contact.name}</span>
            <span className="block truncate text-[12px] leading-4 text-text-muted">
              {[contact.jobTitle, contact.businessName, contact.status].filter(Boolean).join(' · ') || 'Contact'}
            </span>
          </span>

          <span className="flex flex-wrap items-center gap-1.5">
            {(contact.tags || []).map((t: string) => (
              <TagPill key={t} onRemove={() => handleRemoveTag(t)} removeLabel={`Remove tag ${t}`}>{t}</TagPill>
            ))}
            {isAddingTag ? (
              <span className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newTagText}
                  onChange={(e) => setNewTagText(e.target.value)}
                  onKeyDown={handleAddTag}
                  placeholder="Tag, then Enter"
                  autoFocus
                  aria-label="New tag"
                  className="w-32 rounded-[var(--radius-control)] bg-surface px-2 py-1 text-[12px] font-medium text-text-main outline-none ring-1 ring-[var(--ds-accent)] placeholder:text-text-muted/60"
                />
                <button type="button" onClick={() => addTag(newTagText)} className="text-[12px] font-semibold text-text-main hover:underline">Add</button>
                <button type="button" aria-label="Cancel adding tag" onClick={() => { setNewTagText(''); setIsAddingTag(false); }} className="text-text-muted hover:text-text-main">
                  <X className="w-4 h-4" aria-hidden />
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setIsAddingTag(true)}
                className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold text-text-muted hover:bg-surface-hover hover:text-text-main transition-colors"
              >
                <Plus className="w-3 h-3" aria-hidden /> Tag
              </button>
            )}
            {contact.dndEnabled && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--ds-danger-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ds-danger)]">
                <Lock className="w-3 h-3" aria-hidden /> Do not contact
              </span>
            )}
            {contact.suppression && (
              <span className="inline-flex items-center rounded-full bg-[var(--ds-warning-bg,var(--surface-hover))] px-2 py-0.5 text-[11px] font-semibold text-[var(--ds-warning)]">
                Email suppressed
              </span>
            )}
          </span>

          <span className="ml-auto flex flex-wrap items-center gap-2">
            <Button icon={<Mail className="w-4 h-4" aria-hidden />} onClick={() => focusComposer('email')}>Email</Button>
            {contact.phone && (
              <a
                href={`tel:${contact.phone}`}
                className="inline-flex h-[var(--ds-control-h)] items-center gap-1.5 rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] px-3 text-[13px] font-medium text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] transition-colors"
              >
                <Phone className="w-4 h-4" aria-hidden /> Call
              </a>
            )}
            <Button icon={<Calendar className="w-4 h-4" aria-hidden />} onClick={() => { openRight('appointments'); setScheduleRequestKey((k) => k + 1); }}>Book</Button>
            <Link
              to={`/sales/estimates?new=1&contactId=${id}`}
              className="inline-flex h-[var(--ds-control-h)] items-center gap-1.5 rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] px-3 text-[13px] font-medium text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] transition-colors"
            >
              <Plus className="w-4 h-4" aria-hidden /> Estimate
            </Link>
          </span>
        </div>
        {isAddingTag && workspaceTags.filter((t: string) => !(contact.tags || []).includes(t)).length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 pl-1">
            <span className="text-[11px] text-text-muted">Existing:</span>
            {workspaceTags.filter((t: string) => !(contact.tags || []).includes(t)).slice(0, 10).map((t: string) => (
              <button key={t} type="button" onClick={() => addTag(t)} className="rounded-full bg-surface-hover px-2 py-0.5 text-[11px] text-text-muted hover:text-text-main transition-colors">
                + {t}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Money / next-step strip — real values only, omitted when absent */}
      {stripItems.length > 0 && (
        <div className="shrink-0 border-b border-border/60 bg-bg px-4 py-2">
          <dl className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
            {stripItems.map((item) => (
              <div key={item.label} className="flex items-baseline gap-2">
                <dt className="text-[11px] font-medium text-text-muted">{item.label}</dt>
                <dd className={`text-[13px] font-semibold tabular-nums ${item.danger ? 'text-[var(--ds-danger)]' : 'text-text-main'}`}>{item.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      <div className="flex-1 flex w-full bg-bg min-h-0 overflow-y-auto lg:overflow-hidden">
        <div className="flex-1 flex flex-col lg:flex-row w-full bg-bg lg:overflow-hidden min-h-0">

          {/* Left rail: properties as rows */}
          <div className="w-full lg:w-[320px] flex flex-col shrink-0 lg:border-r border-border lg:overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
            <Section title="About">
              {visible(aboutFields).map((f) => (
                <PropRow key={f.label} label={f.label} value={f.value} display={f.display} type={f.type} onSave={f.save} />
              ))}
              {(showAllFields || ownerId) && (
                <div className="flex items-center gap-3 py-[5px]">
                  <span className="w-[104px] shrink-0 text-[12px] text-text-muted">Owner</span>
                  <span className="relative min-w-0 flex-1">
                    <select
                      aria-label="Contact owner"
                      value={ownerId}
                      onChange={(e) => saveField({ ownerId: e.target.value || null, assignedUserId: e.target.value || null })}
                      className="w-full cursor-pointer appearance-none truncate rounded-[var(--radius-control)] bg-transparent px-2 py-1 -ml-2 text-[13px] font-medium text-text-main outline-none hover:bg-surface-hover/60 focus-visible:outline-2 focus-visible:outline-[var(--ds-focus-ring)]"
                    >
                      <option value="">Unassigned</option>
                      {members.map((m: any) => (
                        <option key={m.userId} value={m.userId}>{m.displayName || m.userId}{m.role === 'admin' ? ' (Admin)' : ''}</option>
                      ))}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-1 top-1/2 w-3.5 h-3.5 -translate-y-1/2 text-text-muted" aria-hidden />
                  </span>
                  {ownerName && <span className="sr-only">{ownerName}</span>}
                </div>
              )}
              <div className="flex items-center gap-3 py-[5px]">
                <span className="w-[104px] shrink-0 text-[12px] text-text-muted">Lead score</span>
                <span className="flex items-center gap-2 px-2 -ml-2">
                  <LeadScoreRing score={contactDetail?.leadScore ?? contact.leadScore ?? 0} size={26} strokeWidth={3} />
                  <span className="text-[13px] font-medium text-text-main">
                    {(contactDetail?.leadScore ?? contact.leadScore ?? 0) === 0
                      ? 'No signals yet'
                      : `${contactDetail?.leadScore ?? contact.leadScore}${contactDetail?.scoreBand ? ` · ${contactDetail.scoreBand}` : ''}`}
                  </span>
                </span>
              </div>
            </Section>

            <Section title="Contact">
              {visible(contactFields).map((f) => (
                <PropRow key={f.label} label={f.label} value={f.value} copyable={f.copyable} onSave={f.save} />
              ))}
              {visible(contactFields).length === 0 && (
                <p className="py-1 text-[12px] text-text-muted">No contact details yet.</p>
              )}
            </Section>

            <Section title="Business">
              {visible(businessFields).map((f) => (
                <PropRow key={f.label} label={f.label} value={f.value} onSave={f.save} />
              ))}
              <div className="flex items-center gap-3 py-[5px]">
                <span className="w-[104px] shrink-0 text-[12px] text-text-muted">Do not contact</span>
                <span className="flex items-center gap-2 px-2 -ml-2">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(contact.dndEnabled)}
                    aria-label="Do not contact"
                    onClick={() => updateContact.mutate({ dndEnabled: !contact.dndEnabled })}
                    className={`relative h-5 w-10 shrink-0 rounded-full transition-colors ${contact.dndEnabled ? 'bg-[var(--ds-danger-bg)]' : 'bg-border'}`}
                  >
                    <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-[var(--surface)] shadow-sm transition-all ${contact.dndEnabled ? 'left-5' : 'left-0.5'}`} />
                  </button>
                  <span className={`text-[12px] font-medium ${contact.dndEnabled ? 'text-[var(--ds-danger)]' : 'text-text-muted'}`}>
                    {contact.dndEnabled ? 'On — 1:1 email blocked' : 'Off'}
                  </span>
                </span>
              </div>
              <div className="flex items-center gap-3 py-[5px]">
                <span className="w-[104px] shrink-0 text-[12px] text-text-muted">Suppression</span>
                <span className="px-2 -ml-2 text-[12px] text-text-muted">
                  {contact.suppression
                    ? `${contact.suppression.reason} · campaigns won't email this address`
                    : 'Not suppressed'}{' '}
                  <Link to="/email-marketing/suppression" className="font-semibold text-text-main hover:underline">List</Link>
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <Link to={`/sales/jobs?new=1&contactId=${id}`} className="inline-flex h-[var(--ds-control-h)] items-center gap-1 rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] px-3 text-[13px] font-medium text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] transition-colors">
                  <Plus className="w-4 h-4" aria-hidden /> Job
                </Link>
                <Link to={`/sales/invoices?new=1&contactId=${id}`} className="inline-flex h-[var(--ds-control-h)] items-center gap-1 rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] px-3 text-[13px] font-medium text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] transition-colors">
                  <Plus className="w-4 h-4" aria-hidden /> Invoice
                </Link>
              </div>
            </Section>

            <Section title="Custom" defaultOpen={false}>
              {id && (
                <CustomFieldValues
                  entityType="contact"
                  entityId={id}
                  valuesJson={contact.customFieldsJson}
                  savePath={`/api/crm/contacts/${id}`}
                  invalidateKeys={[['contact', id], ['contacts']]}
                />
              )}
            </Section>

            {hiddenCount > 0 && (
              <div className="px-4 py-3">
                <button
                  type="button"
                  onClick={() => setShowAllFields((v) => !v)}
                  className="text-[12px] font-semibold text-text-muted hover:text-text-main transition-colors"
                >
                  {showAllFields ? 'Show fewer fields' : `Show all fields (${hiddenCount} empty)`}
                </button>
              </div>
            )}
          </div>

          {/* Center: composer pinned over one timeline */}
          <div className="flex-1 flex flex-col bg-bg lg:border-r border-border relative min-w-0 min-h-[560px] lg:min-h-0">
            <div ref={composerRef} className="shrink-0 border-b border-border px-4 pt-3 pb-3">
              <div className="flex items-center gap-5" role="tablist" aria-label="Composer">
                {([
                  { id: 'note', label: 'Note' },
                  { id: 'email', label: 'Email' },
                  { id: 'task', label: 'Task' },
                ] as const).map((t) => (
                  <button
                    key={t.id}
                    role="tab"
                    aria-selected={composerMode === t.id}
                    onClick={() => setComposerMode(t.id)}
                    className={`-mb-px border-b-2 pb-2 text-[13px] font-semibold transition-colors ${composerMode === t.id ? 'border-[var(--ds-accent)] text-text-main' : 'border-transparent text-text-muted hover:text-text-main'}`}
                  >
                    {t.label}
                  </button>
                ))}
                <span className="ml-auto pb-2">
                  <Button
                    variant="primary"
                    onClick={handleSend}
                    disabled={
                      addEvent.isPending || sendEmail.isPending || createTask.isPending
                      || (composerMode === 'task' ? !taskTitle.trim() : !commsText.replace(/<[^>]+>/g, '').trim())
                    }
                    icon={(addEvent.isPending || sendEmail.isPending || createTask.isPending)
                      ? <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden /> : undefined}
                  >
                    {composerMode === 'email' ? 'Send Email' : composerMode === 'task' ? 'Create Task' : 'Save Note'}
                  </Button>
                </span>
              </div>

              {composerMode === 'email' && (
                <div className="mt-2 flex items-center gap-3 border-b border-border/50 pb-2">
                  <span className="shrink-0 text-[13px] font-semibold text-text-muted">Subject:</span>
                  <input
                    type="text"
                    value={emailSubject}
                    onChange={(e) => setEmailSubject(e.target.value)}
                    placeholder={`Subject — to ${contact.email || 'no email on file'}`}
                    aria-label="Email subject"
                    className="min-w-0 flex-1 bg-transparent text-[13px] font-medium text-text-main outline-none placeholder:text-text-muted/60"
                  />
                </div>
              )}

              {composerMode === 'task' ? (
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <input
                    type="text"
                    value={taskTitle}
                    onChange={(e) => setTaskTitle(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') handleSend(); }}
                    placeholder={`Follow up with ${contact.firstName || 'contact'}…`}
                    aria-label="Task title"
                    className="min-w-[220px] flex-1 rounded-[var(--radius-control)] bg-surface px-3 py-2 text-[13px] font-medium text-text-main outline-none ring-1 ring-border/60 focus:ring-[var(--ds-accent)] placeholder:text-text-muted/60"
                  />
                  <label className="flex items-center gap-2 text-[12px] text-text-muted">
                    Due
                    <input
                      type="date"
                      value={taskDue}
                      onChange={(e) => setTaskDue(e.target.value)}
                      aria-label="Task due date"
                      className="rounded-[var(--radius-control)] bg-surface px-2 py-1.5 text-[13px] text-text-main outline-none ring-1 ring-border/60 focus:ring-[var(--ds-accent)]"
                    />
                  </label>
                </div>
              ) : (
                <div className="mt-1">
                  <NotionEditor
                    content={commsText}
                    onChange={(html) => setCommsText(html)}
                    minHeight="min-h-[72px]"
                    placeholder={composerMode === 'note'
                      ? 'Add a note about this contact…'
                      : 'Write an email — sends via your connected Gmail…'}
                  />
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none] px-4 py-4">
              {id && <CrmTimeline endpoint={`/api/crm/contacts/${id}/timeline`} queryKey={['contact', id]} />}
            </div>
          </div>

          {/* Right: management panels that can't fold into the timeline */}
          <div className="flex flex-col lg:flex-row lg:h-full shrink-0 bg-surface">
            {isRightPanelOpen && (
              <div className="w-full lg:w-[360px] flex flex-col shrink-0 overflow-hidden lg:border-r border-border/50 max-h-[75vh] lg:max-h-none">
                <div className="flex items-center justify-between px-4 py-3 border-b border-border/50 shrink-0">
                  <span className="text-[14px] font-semibold text-text-main">
                    {rightTab === 'notes' && isCreatingNote ? 'Add note'
                      : rightTab === 'deals' ? 'Opportunities'
                      : rightTab === 'tasks' ? 'Tasks'
                      : rightTab === 'appointments' ? 'Appointments'
                      : rightTab === 'documents' ? 'Documents' : 'Notes'}
                  </span>
                  <span className="flex items-center gap-3">
                    {rightTab === 'notes' && !isCreatingNote && (
                      <button onClick={() => setIsCreatingNote(true)} className="flex items-center gap-1 text-[12px] font-semibold text-text-muted hover:text-text-main transition-colors">
                        <Plus className="w-3.5 h-3.5" aria-hidden /> Add
                      </button>
                    )}
                    <button onClick={() => setIsRightPanelOpen(false)} aria-label="Close panel" className="text-text-muted hover:text-text-main transition-colors">
                      <X className="w-4 h-4" aria-hidden />
                    </button>
                  </span>
                </div>

                <div className="flex-1 overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
                  <div className="p-4 flex flex-col h-full">
                    {rightTab === 'notes' && (
                      <div className="space-y-4 flex flex-col h-full pb-4">
                        {isCreatingNote ? (
                          <div className="flex flex-col space-y-4">
                            <div className="space-y-1.5">
                              <label className="text-[13px] font-semibold text-text-main">Description <span className="text-[var(--ds-danger)]">*</span></label>
                              <div className="border border-border/50 rounded-[8px] overflow-hidden bg-bg">
                                <NotionEditor content={newNote} onChange={(html) => setNewNote(html)} minHeight="min-h-[150px]" placeholder="Add a note" />
                              </div>
                            </div>
                            <div className="space-y-2">
                              <label className="text-[13px] font-semibold text-text-main">Color</label>
                              <div className="flex flex-wrap gap-2">
                                {['#fef3c7', '#dcfce7', '#dbeafe', '#f3f4f6', '#ccfbf1', '#fae8ff', '#ffedd5', '#ffe4e6', '#f3e8ff', '#cffafe'].map((c) => (
                                  <button
                                    key={c}
                                    onClick={() => setSelectedColor(c)}
                                    aria-label={`Note color ${c}`}
                                    className={`w-8 h-8 rounded flex items-center justify-center transition-colors ${selectedColor === c ? 'border-2 border-[var(--ds-accent)]' : 'border border-transparent hover:brightness-95'}`}
                                    style={{ backgroundColor: c }}
                                  >
                                    {selectedColor === c && <CheckCircle2 className="w-4 h-4" aria-hidden />}
                                  </button>
                                ))}
                              </div>
                            </div>
                            <div className="flex items-center justify-end gap-2 pt-1">
                              <Button onClick={() => setIsCreatingNote(false)}>Cancel</Button>
                              <Button
                                variant="primary"
                                disabled={addEvent.isPending || !newNote.trim()}
                                onClick={() => {
                                  if (!newNote.trim()) return;
                                  addEvent.mutate({ type: 'note', content: newNote, metadata: { color: selectedColor } });
                                  setNewNote('');
                                  setIsCreatingNote(false);
                                }}
                              >
                                Save
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="shrink-0 flex items-center gap-2">
                              <div className="relative flex-1">
                                <Search className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2" aria-hidden />
                                <input
                                  type="text"
                                  placeholder="Search notes"
                                  value={noteSearch}
                                  onChange={(e) => setNoteSearch(e.target.value)}
                                  aria-label="Search notes"
                                  className="w-full bg-surface border border-border/50 rounded-[var(--radius-control)] pl-9 pr-3 py-1.5 text-[13px] text-text-main placeholder:text-text-muted focus:outline-none focus:border-[var(--ds-accent)]"
                                />
                              </div>
                              <button
                                onClick={() => setNoteSort((s) => (s === 'desc' ? 'asc' : 'desc'))}
                                aria-label="Toggle note sort order"
                                className={`w-8 h-8 flex items-center justify-center border border-border/50 rounded-[var(--radius-control)] transition-colors ${noteSort === 'asc' ? 'bg-surface-hover text-text-main' : 'bg-surface text-text-muted hover:text-text-main'}`}
                              >
                                <svg className={`w-4 h-4 transition-transform ${noteSort === 'asc' ? 'rotate-180' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" /></svg>
                              </button>
                            </div>
                            <div className="flex-1 space-y-3 pt-1">
                              {events
                                .filter((e: any) => e.type === 'note' && (e.content || '').toLowerCase().includes(noteSearch.toLowerCase()))
                                .sort((a: any, b: any) => noteSort === 'desc'
                                  ? new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
                                  : new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
                                .map((note: any) => {
                                  const color = note.metadata?.color || (() => { try { return JSON.parse(note.metadataJson || '{}').color; } catch { return undefined; } })();
                                  return (
                                    <div key={note.id} className="p-3.5 rounded-[8px] flex flex-col gap-2" style={{ backgroundColor: color || 'var(--surface)', border: '1px solid var(--border)' }}>
                                      <div
                                        className={`text-[13.5px] prose prose-p:my-0 font-medium leading-snug [--tw-prose-body:var(--text-main)] [--tw-prose-headings:var(--text-main)] [--tw-prose-bold:var(--text-main)] ${color ? 'text-[var(--ds-button-text)] [&_*]:!text-[var(--ds-button-text)]' : 'text-text-main'}`}
                                        dangerouslySetInnerHTML={{ __html: note.content }}
                                      />
                                      <div className={`text-[12px] font-medium ${color ? 'text-[var(--ds-button-text)] opacity-60' : 'text-text-muted'}`}>
                                        {new Date(note.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}, {new Date(note.createdAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                                      </div>
                                    </div>
                                  );
                                })}
                              {events.filter((e: any) => e.type === 'note').length === 0 && (
                                <div className="text-center py-8 text-text-muted">
                                  <FileText className="w-8 h-8 mx-auto mb-2 opacity-40" aria-hidden />
                                  <p className="text-[13px]">No notes yet</p>
                                </div>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    )}
                    {rightTab === 'deals' && id && <div className="h-full"><ContactDealsTab contactId={id} /></div>}
                    {rightTab === 'tasks' && id && <div className="h-full"><ContactTasksTab contactId={id} /></div>}
                    {rightTab === 'appointments' && id && (
                      <div className="h-full">
                        <ContactAppointmentsTab contactId={id} createRequestKey={scheduleRequestKey} contactName={contact.name} />
                      </div>
                    )}
                    {rightTab === 'documents' && id && <div className="h-full"><ContactDocumentsTab contactId={id} /></div>}
                  </div>
                </div>
              </div>
            )}

            <div className="w-full lg:w-[52px] flex flex-row lg:flex-col items-center justify-center lg:justify-start py-2 lg:py-3 gap-1.5 shrink-0 order-first lg:order-none lg:border-l border-border">
              {([
                { id: 'notes', icon: FileText, label: 'Notes' },
                { id: 'deals', icon: Briefcase, label: 'Opportunities' },
                { id: 'tasks', icon: CheckSquare, label: 'Tasks' },
                { id: 'appointments', icon: Calendar, label: 'Appointments' },
                { id: 'documents', icon: FolderOpen, label: 'Documents' },
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => {
                    if (rightTab === tab.id && isRightPanelOpen) setIsRightPanelOpen(false);
                    else openRight(tab.id);
                  }}
                  title={tab.label}
                  aria-label={tab.label}
                  aria-pressed={rightTab === tab.id && isRightPanelOpen}
                  className={`w-10 h-10 rounded-[8px] flex items-center justify-center transition-colors ${rightTab === tab.id && isRightPanelOpen ? 'bg-surface-hover text-text-main' : 'text-text-muted hover:text-text-main hover:bg-surface-hover/60'}`}
                >
                  <tab.icon className="w-[18px] h-[18px]" aria-hidden />
                </button>
              ))}
              <span className="hidden lg:block mt-auto px-1 text-center text-[10px] leading-tight text-text-muted">
                <Tag className="mx-auto mb-0.5 w-3.5 h-3.5" aria-hidden />
                {(contact.tags || []).length} tags
              </span>
            </div>
          </div>

        </div>
      </div>
    </PageFrame>
  );
}
