import { useState, useMemo, useRef, useEffect } from 'react';
import {
  Plus, Filter, Edit2, Trash2, Check, Clock, X, Phone, Mail, Video, Users,
  FileText, Zap, Building, Download, Settings, ArrowUpDown, Eye, EyeOff,
} from 'lucide-react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../../lib/apiClient';
import { SlideOverPanel } from '../../components/ui/SlideOverPanel';
import { ConfirmDelete } from '../../components/ui/ConfirmDelete';
import { useToast } from '../../components/ui/Toast';
import {
  PageFrame, Button, SearchInput, DataTable, Tag, EmptyState, ErrorState, SkeletonRows,
  Field, TextField, TextAreaField, SelectField,
  type MenuGroup, type TableColumn,
} from '../../components/shared';
import { useUser } from '@clerk/react';
import {
  matchesTaskView, taskViewCounts, matchesTaskScope, matchesAssigneeFilter,
  isOverdueTask, type TaskView, type TaskScope,
} from '../../lib/taskFilters';

/**
 * Tasks on the shared design system inside PageFrame: the TaskView tabs
 * (All / Overdue / Due Today / Upcoming / Completed) are true in-page
 * views, so they are PageFrame tabs (they move into Menu > View when the
 * frame is narrow); count sits left beside them; no AI button. Search,
 * + New Task, and Menu (Filter and sort incl. scope/assignee, Data >
 * Export, Setup > Manage fields) in the top bar; no bottom bar —
 * infinite scroll grows the rendered slice and select-all covers every
 * filtered task.
 */

// ─── Types ───────────────────────────────────────────────────────────────────

interface Task {
  id: string;
  title: string;
  description?: string;
  assignee?: { id?: string; name: string; color?: string };
  assigneeId?: string | null;
  dealId?: string | null;
  deal?: { id: string; title: string; status?: string } | null;
  contactId?: string;
  contact?: { id: string; firstName?: string; lastName?: string; name?: string };
  companyId?: string;
  company?: { id: string; name: string };
  dueDate?: string;
  dueTime?: string;
  priority: 'low' | 'medium' | 'high' | string;
  status: 'pending' | 'completed' | string;
  type?: string;
  createdAt?: string;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const ALL_COLUMNS = ['Status', 'Task Title', 'Contact', 'Company', 'Deal', 'Assignee', 'Due Date', 'Priority', 'Type'] as const;
type ColumnName = (typeof ALL_COLUMNS)[number];

const TASK_TYPES = [
  { value: 'follow_up', label: 'Follow Up', icon: FileText },
  { value: 'call',      label: 'Call',       icon: Phone },
  { value: 'email',     label: 'Email',      icon: Mail },
  { value: 'meeting',   label: 'Meeting',    icon: Video },
  { value: 'demo',      label: 'Demo',       icon: Users },
  { value: 'task',      label: 'Task',       icon: Zap },
] as const;

const TASK_VIEWS: [TaskView, string][] = [
  ['all', 'All Tasks'],
  ['overdue', 'Overdue'],
  ['today', 'Due Today'],
  ['upcoming', 'Upcoming'],
  ['completed', 'Completed'],
];

const SORT_OPTIONS = [
  { label: 'Due Date: Earliest First', field: 'dueDate', dir: 'asc' },
  { label: 'Due Date: Latest First',  field: 'dueDate', dir: 'desc' },
  { label: 'Title (A–Z)',             field: 'title',   dir: 'asc' },
  { label: 'Title (Z–A)',             field: 'title',   dir: 'desc' },
  { label: 'Priority (High → Low)',   field: 'priority', dir: 'desc' },
] as const;

const EMPTY_FORM = {
  title: '',
  description: '',
  dueDate: '',
  dueTime: '',
  priority: 'medium',
  type: 'follow_up',
  contactId: '',
  companyId: '',
  dealId: '',
  assigneeId: '',
};

const PAGE_STEP = 50;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function contactDisplayName(c: any) {
  return `${c.firstName || ''} ${c.lastName || ''}`.trim() || c.email || c.id;
}

function csvCell(value: unknown) {
  return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function CrmTasks() {
  const qc = useQueryClient();
  const { toast } = useToast();

  // ── Tabs & filters ────────────────────────────────────────────────────────
  const [activeTab, setActiveTab] = useState<TaskView>('all');
  const [scope, setScope] = useState<TaskScope>('team');
  const [assigneeFilter, setAssigneeFilter] = useState('');
  // Current user for the My tasks scope (dev bypass mounts no Clerk).
  let currentUserId: string | null = null;
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    currentUserId = useUser().user?.id ?? null;
  } catch { /* dev auth bypass */ }
  const [panelOpen, setPanelOpen] = useState<'new_task' | 'edit_task' | 'filter' | 'manage' | null>(null);
  const [searchQuery, setSearchQuery] = useState(() => new URLSearchParams(window.location.search).get('q') ?? '');
  const [sortConfig, setSortConfig] = useState<{ field: string; dir: 'asc' | 'desc' } | null>(null);
  const [filters, setFilters] = useState<{ field: string; operator: string; value: string }[]>([]);

  // ── Infinite scroll (growing slice, no bottom pagination) ────────────────
  const [visibleCount, setVisibleCount] = useState(PAGE_STEP);
  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setVisibleCount(PAGE_STEP);
  }, [activeTab, searchQuery, filters, sortConfig, scope, assigneeFilter]);

  // ── Column visibility ─────────────────────────────────────────────────────
  const [visibleCols, setVisibleCols] = useState<Set<ColumnName>>(
    new Set(['Status', 'Task Title', 'Contact', 'Deal', 'Assignee', 'Due Date', 'Priority'])
  );

  // ── Row selection ─────────────────────────────────────────────────────────
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // ── Delete confirmation ───────────────────────────────────────────────────
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; title: string } | null>(null);

  // ── Edit task ─────────────────────────────────────────────────────────────
  const [editingTask, setEditingTask] = useState<Task | null>(null);

  // ── Create / Edit form state ──────────────────────────────────────────────
  const [form, setForm] = useState({ ...EMPTY_FORM });

  // Searchable contact combobox
  const [contactSearch, setContactSearch] = useState('');
  const [contactDropOpen, setContactDropOpen] = useState(false);
  const contactRef = useRef<HTMLDivElement>(null);

  // Close contact dropdown on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (contactRef.current && !contactRef.current.contains(e.target as Node)) {
        setContactDropOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // ── Queries ───────────────────────────────────────────────────────────────
  const { data: rawTasks = [], isLoading, isError: tasksError, error: tasksErrorObj, refetch: refetchTasks } = useQuery<Task[]>({
    queryKey: ['tasks'],
    queryFn: async () => {
      const r = await apiFetch('/api/crm/tasks');
      if (!r.ok) throw new Error('Request failed');
      return r.json();
    },
  });

  const { data: contacts = [] } = useQuery<any[]>({
    queryKey: ['contacts'],
    queryFn: () =>
      apiFetch('/api/crm/contacts').then(r =>
        r.ok ? r.json().then((d: any) => d.contacts || d || []) : []
      ),
  });

  const { data: companies = [] } = useQuery<any[]>({
    queryKey: ['companies'],
    queryFn: () => apiFetch('/api/crm/companies').then(r => (r.ok ? r.json() : [])),
  });

  // Real workspace members for the assignee picker/filter.
  const { data: members = [] } = useQuery<any[]>({
    queryKey: ['settings', 'team'],
    queryFn: () => apiFetch('/api/settings/team').then(r => (r.ok ? r.json() : [])),
  });
  // Never surface a raw user id in the UI/export (enterprise honesty:
  // unknown member reads as a person, not a database key).
  const memberName = (userId?: string | null) =>
    members.find((m: any) => m.userId === userId)?.displayName ||
    (userId && userId === currentUserId ? 'You' : userId ? 'Team member' : 'Unassigned');

  // Deals for the deal picker (Task.dealId existed; the form never offered it).
  const { data: deals = [] } = useQuery<any[]>({
    queryKey: ['task-deal-options'],
    queryFn: () =>
      apiFetch('/api/opportunities?limit=100').then(r =>
        r.ok ? r.json().then((d: any) => d.opportunities || d || []) : []
      ),
  });

  // ── Mutations ─────────────────────────────────────────────────────────────
  const createTask = useMutation({
    mutationFn: async (data: any) => {
      const r = await apiFetch('/api/crm/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (!r.ok) {
        const text = await r.text();
        let msg = 'Failed to create task';
        try { msg = JSON.parse(text).error || msg; } catch { /* ignore — best-effort */ }
        throw new Error(msg);
      }
      return r.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tasks'] });
      setForm({ ...EMPTY_FORM });
      setContactSearch('');
      setPanelOpen(null);
      toast('success', 'Task created successfully');
    },
    onError: (err: any) => toast('error', err.message || 'Failed to create task'),
  });

  const updateTask = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: any }) => {
      const r = await apiFetch(`/api/crm/tasks/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (!r.ok) throw new Error('Failed to update task');
      return r.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tasks'] });
      setEditingTask(null);
      setForm({ ...EMPTY_FORM });
      setContactSearch('');
      setPanelOpen(null);
      toast('success', 'Task updated');
    },
    onError: (err: any) => toast('error', err.message || 'Failed to update task'),
  });

  const deleteTask = useMutation({
    mutationFn: async (id: string) => {
      const r = await apiFetch(`/api/crm/tasks/${id}`, { method: 'DELETE' });
      if (!r.ok) throw new Error('Failed to delete task');
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tasks'] });
      setDeleteTarget(null);
      setSelected(new Set());
      toast('success', 'Task deleted');
    },
    onError: (err: any) => toast('error', err.message || 'Failed to delete task'),
  });

  const bulkDeleteTasks = useMutation({
    mutationFn: async (ids: string[]) => {
      await Promise.all(
        ids.map(id =>
          apiFetch(`/api/crm/tasks/${id}`, { method: 'DELETE' }).then(r => {
            if (!r.ok) throw new Error(`Delete ${id} failed`);
          })
        )
      );
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tasks'] });
      setSelected(new Set());
      toast('success', 'Tasks deleted');
    },
    onError: (err: any) => toast('error', err.message || 'Bulk delete failed'),
  });

  const bulkComplete = useMutation({
    mutationFn: async (ids: string[]) => {
      await Promise.all(
        ids.map(id =>
          apiFetch(`/api/crm/tasks/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'completed' }),
          })
        )
      );
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tasks'] });
      setSelected(new Set());
      toast('success', 'Tasks marked complete');
    },
  });

  const toggleStatus = (task: Task) => {
    const nextStatus = task.status === 'completed' ? 'pending' : 'completed';
    updateTask.mutate({ id: task.id, data: { status: nextStatus } });
  };

  // ── Open edit panel ───────────────────────────────────────────────────────
  const openEdit = (task: Task) => {
    setEditingTask(task);
    const contactObj = contacts.find((c: any) => c.id === task.contactId);
    setContactSearch(contactObj ? contactDisplayName(contactObj) : '');
    setForm({
      title: task.title,
      description: task.description || '',
      dueDate: task.dueDate ? task.dueDate.slice(0, 10) : '',
      dueTime: task.dueTime || '',
      priority: task.priority || 'medium',
      type: task.type || 'follow_up',
      contactId: task.contactId || '',
      companyId: task.companyId || '',
      dealId: task.dealId || '',
      assigneeId: task.assigneeId || '',
    });
    setPanelOpen('edit_task');
  };

  // ── Open create panel ─────────────────────────────────────────────────────
  const openCreate = () => {
    setEditingTask(null);
    setForm({ ...EMPTY_FORM });
    setContactSearch('');
    setPanelOpen('new_task');
  };

  const closeFormPanel = () => {
    setPanelOpen(null);
    setEditingTask(null);
    setForm({ ...EMPTY_FORM });
    setContactSearch('');
  };

  // ── Submit form ───────────────────────────────────────────────────────────
  const submitForm = () => {
    const payload = {
      title: form.title.trim(),
      description: form.description || undefined,
      dueDate: form.dueDate ? new Date(form.dueDate).toISOString() : undefined,
      dueTime: form.dueTime || undefined,
      priority: form.priority,
      type: form.type,
      contactId: form.contactId || undefined,
      companyId: form.companyId || undefined,
      dealId: form.dealId || null,
      assigneeId: form.assigneeId || null,
    };
    if (editingTask) {
      updateTask.mutate({ id: editingTask.id, data: payload });
    } else {
      createTask.mutate(payload);
    }
  };

  // ── Filtered & processed tasks ────────────────────────────────────────────
  // One shared definition (lib/taskFilters): overdue tasks stay visible
  // in Due Today and Upcoming instead of vanishing, and counts are
  // computed over the same scoped set the list shows.
  const scopedTasks = useMemo(
    () => rawTasks.filter(t => matchesTaskScope(t, scope, currentUserId) && matchesAssigneeFilter(t, assigneeFilter)),
    [rawTasks, scope, currentUserId, assigneeFilter],
  );

  const processedTasks = useMemo(() => {
    let result = scopedTasks.filter(t => matchesTaskView(t, activeTab));

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(t => {
        const title = (t.title || '').toLowerCase();
        const desc = (t.description || '').toLowerCase();
        const contact = `${t.contact?.firstName || ''} ${t.contact?.lastName || ''} ${t.contact?.name || ''}`.toLowerCase();
        const deal = (t.deal?.title || '').toLowerCase();
        return title.includes(q) || desc.includes(q) || contact.includes(q) || deal.includes(q);
      });
    }

    for (const f of filters) {
      if (!f.value && f.operator !== 'not_empty') continue;
      result = result.filter(t => {
        const val = String((t as any)[f.field] || '').toLowerCase();
        const target = f.value.toLowerCase().trim();
        if (f.operator === 'contains') return val.includes(target);
        if (f.operator === 'equals') return val === target;
        if (f.operator === 'not_empty') return val.trim().length > 0;
        return true;
      });
    }

    if (sortConfig) {
      result = [...result].sort((a, b) => {
        if (sortConfig.field === 'dueDate') {
          const tA = a.dueDate ? new Date(a.dueDate).getTime() : 0;
          const tB = b.dueDate ? new Date(b.dueDate).getTime() : 0;
          return sortConfig.dir === 'asc' ? tA - tB : tB - tA;
        }
        const strA = String((a as any)[sortConfig.field] || '').toLowerCase();
        const strB = String((b as any)[sortConfig.field] || '').toLowerCase();
        return sortConfig.dir === 'asc' ? strA.localeCompare(strB) : strB.localeCompare(strA);
      });
    } else if (activeTab === 'overdue' || activeTab === 'today' || activeTab === 'upcoming') {
      // Work queues read earliest-due first, so overdue leads.
      result = [...result].sort((a, b) =>
        (a.dueDate ? new Date(a.dueDate).getTime() : Infinity) -
        (b.dueDate ? new Date(b.dueDate).getTime() : Infinity));
    }

    return result;
  }, [scopedTasks, activeTab, searchQuery, filters, sortConfig]);

  // Tab counts — same scoped set, same definitions as the list.
  const tabCounts = useMemo(() => taskViewCounts(scopedTasks), [scopedTasks]);

  const visibleTasks = processedTasks.slice(0, visibleCount);
  const hasMore = visibleCount < processedTasks.length;

  // Grow the rendered slice as the sentinel scrolls into view.
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount(c => (c < processedTasks.length ? c + PAGE_STEP : c));
        }
      },
      { rootMargin: '400px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [processedTasks.length, visibleCount]);

  // ── Selection helpers (select-all = every filtered task) ──────────────────
  const allFilteredSelected =
    processedTasks.length > 0 && processedTasks.every(t => selected.has(t.id));
  const selectAllState: 'all' | 'some' | 'none' =
    allFilteredSelected ? 'all' : selected.size > 0 ? 'some' : 'none';
  const toggleSelectAll = () => {
    setSelected(prev => {
      const next = new Set(prev);
      if (allFilteredSelected) processedTasks.forEach(t => next.delete(t.id));
      else processedTasks.forEach(t => next.add(t.id));
      return next;
    });
  };
  const toggleRow = (id: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Filtered contact list for searchable combobox
  const filteredContacts = useMemo(() => {
    const q = contactSearch.toLowerCase();
    return contacts.filter((c: any) => contactDisplayName(c).toLowerCase().includes(q));
  }, [contacts, contactSearch]);

  // ── Export (selected tasks if any, else every filtered task) ─────────────
  const exportCSV = () => {
    const rows = selected.size > 0
      ? processedTasks.filter(t => selected.has(t.id))
      : processedTasks;
    const headers = ['Title', 'Status', 'Priority', 'Type', 'Due Date', 'Due Time', 'Contact', 'Company', 'Deal', 'Assignee', 'Description'];
    const lines = rows.map(t => [
      t.title,
      t.status,
      t.priority,
      TASK_TYPES.find(x => x.value === t.type)?.label ?? t.type ?? '',
      t.dueDate ? new Date(t.dueDate).toLocaleDateString() : '',
      t.dueTime ?? '',
      t.contact ? `${t.contact.firstName || ''} ${t.contact.lastName || ''} ${t.contact.name || ''}`.trim() : '',
      t.company?.name ?? '',
      t.deal?.title ?? '',
      t.assigneeId ? memberName(t.assigneeId) : '',
      t.description ?? '',
    ].map(csvCell).join(','));
    const blob = new Blob([[headers.map(csvCell).join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `stone_crm_tasks_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast('success', 'Export Complete', `Exported ${rows.length} tasks to CSV`);
  };

  const menuGroups: MenuGroup[] = [
    {
      label: 'Filter and sort',
      items: [
        {
          id: 'filters',
          label: 'Advanced filters',
          icon: <Filter className="w-4 h-4" aria-hidden />,
          hint: filters.length > 0 ? `${filters.length} on` : undefined,
          onSelect: () => setPanelOpen('filter'),
        },
        ...SORT_OPTIONS.map(opt => ({
          id: `sort-${opt.field}-${opt.dir}`,
          label: opt.label,
          icon: <ArrowUpDown className="w-4 h-4" aria-hidden />,
          checked: sortConfig?.field === opt.field && sortConfig.dir === opt.dir,
          onSelect: () => setSortConfig({ field: opt.field, dir: opt.dir }),
        })),
        ...(sortConfig
          ? [{ id: 'sort-clear', label: 'Clear sort', onSelect: () => setSortConfig(null) }]
          : []),
        {
          id: 'scope-mine',
          label: 'My tasks',
          checked: scope === 'mine',
          onSelect: () => setScope('mine'),
        },
        {
          id: 'scope-team',
          label: 'Team tasks',
          checked: scope === 'team',
          onSelect: () => setScope('team'),
        },
        {
          id: 'assignee-all',
          label: 'Assignee: All',
          checked: assigneeFilter === '',
          onSelect: () => setAssigneeFilter(''),
        },
        {
          id: 'assignee-unassigned',
          label: 'Assignee: Unassigned',
          checked: assigneeFilter === 'unassigned',
          onSelect: () => setAssigneeFilter('unassigned'),
        },
        ...members.map((m: any) => ({
          id: `assignee-${m.userId}`,
          label: `Assignee: ${m.displayName || m.userId}`,
          checked: assigneeFilter === m.userId,
          onSelect: () => setAssigneeFilter(m.userId),
        })),
      ],
    },
    {
      label: 'Data',
      items: [
        {
          id: 'export',
          label: 'Export CSV',
          icon: <Download className="w-4 h-4" aria-hidden />,
          hint: selected.size > 0 ? `${selected.size} selected` : undefined,
          disabled: processedTasks.length === 0,
          onSelect: exportCSV,
        },
      ],
    },
    {
      label: 'Setup',
      items: [
        {
          id: 'fields',
          label: 'Manage fields',
          icon: <Settings className="w-4 h-4" aria-hidden />,
          onSelect: () => setPanelOpen('manage'),
        },
      ],
    },
  ];

  // ── Shared form panel body ────────────────────────────────────────────────
  const renderFormBody = () => (
    <div className="space-y-4 pb-6">
      <Field label="Task Title *">
        <TextField
          type="text"
          placeholder="e.g. Follow up on proposal pricing"
          value={form.title}
          onChange={e => setForm({ ...form, title: e.target.value })}
        />
      </Field>

      <div className="grid grid-cols-2 gap-3.5">
        <Field label="Due Date">
          <TextField
            type="date"
            value={form.dueDate}
            onChange={e => setForm({ ...form, dueDate: e.target.value })}
          />
        </Field>
        <Field label="Priority">
          <SelectField
            value={form.priority}
            onChange={e => setForm({ ...form, priority: e.target.value })}
          >
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </SelectField>
        </Field>
      </div>

      <Field label="Task Type">
        <div className="grid grid-cols-3 gap-2">
          {TASK_TYPES.map(({ value, label, icon: Icon }) => (
            <Button
              key={value}
              variant={form.type === value ? 'primary' : 'secondary'}
              aria-pressed={form.type === value}
              icon={<Icon className="w-3.5 h-3.5" aria-hidden />}
              onClick={() => setForm({ ...form, type: value })}
              className="justify-start"
            >
              {label}
            </Button>
          ))}
        </div>
      </Field>

      {/* Associated Contact — searchable combobox */}
      <div ref={contactRef}>
        <Field label="Associated Contact">
          <div className="relative">
            <TextField
              type="text"
              placeholder="Search contacts..."
              value={contactSearch}
              onFocus={() => setContactDropOpen(true)}
              onChange={e => {
                setContactSearch(e.target.value);
                setForm({ ...form, contactId: '' });
                setContactDropOpen(true);
              }}
              className={form.contactId ? 'pr-9' : undefined}
            />
            {form.contactId && (
              <Button
                variant="quiet"
                iconOnly
                aria-label="Clear contact"
                icon={<X className="w-3.5 h-3.5" aria-hidden />}
                onClick={() => { setForm({ ...form, contactId: '' }); setContactSearch(''); }}
                className="absolute right-1 top-1/2 -translate-y-1/2 h-7 w-7"
              />
            )}
            {contactDropOpen && filteredContacts.length > 0 && (
              <ul className="absolute z-50 left-0 right-0 top-full mt-1 bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] shadow-[var(--shadow-luxury)] max-h-48 overflow-y-auto py-1">
                <li>
                  <Button
                    variant="quiet"
                    onClick={() => { setForm({ ...form, contactId: '' }); setContactSearch(''); setContactDropOpen(false); }}
                    className="w-full justify-start text-[var(--text-muted)]"
                  >
                    — No Contact —
                  </Button>
                </li>
                {filteredContacts.map((c: any) => (
                  <li key={c.id}>
                    <Button
                      variant="quiet"
                      onClick={() => {
                        setForm({ ...form, contactId: c.id });
                        setContactSearch(contactDisplayName(c));
                        setContactDropOpen(false);
                      }}
                      className="w-full justify-start"
                    >
                      <span className="truncate">
                        {contactDisplayName(c)}
                        {c.email && <span className="text-[var(--text-muted)]"> ({c.email})</span>}
                      </span>
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Field>
      </div>

      <Field label="Associated Company">
        <SelectField
          value={form.companyId}
          onChange={e => setForm({ ...form, companyId: e.target.value })}
        >
          <option value="">— No Company —</option>
          {companies.map((c: any) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </SelectField>
      </Field>

      {/* Associated Deal — Task.dealId existed; the form never offered it */}
      <Field label="Associated Deal">
        <SelectField
          value={form.dealId}
          onChange={e => setForm({ ...form, dealId: e.target.value })}
        >
          <option value="">— No Deal —</option>
          {deals.map((d: any) => (
            <option key={d.id} value={d.id}>{d.title}{d.status && d.status !== 'open' ? ` (${d.status})` : ''}</option>
          ))}
        </SelectField>
      </Field>

      {/* Assignee — real workspace members */}
      <Field label="Assignee">
        <SelectField
          value={form.assigneeId}
          onChange={e => setForm({ ...form, assigneeId: e.target.value })}
        >
          <option value="">— Unassigned —</option>
          {members.map((m: any) => (
            <option key={m.userId} value={m.userId}>{m.displayName || m.userId}</option>
          ))}
        </SelectField>
      </Field>

      <Field label="Task Details">
        <TextAreaField
          placeholder="Additional context or notes..."
          value={form.description}
          onChange={e => setForm({ ...form, description: e.target.value })}
          className="min-h-[90px]"
        />
      </Field>
    </div>
  );

  const isPending = createTask.isPending || updateTask.isPending;
  const isEdit = panelOpen === 'edit_task';

  // ── Table columns (Manage fields toggles visibility) ──────────────────────
  const mutedDash = <span className="text-caption text-[var(--text-muted)]">—</span>;
  const columnDefs: Record<ColumnName, TableColumn<Task>> = {
    Status: {
      key: 'status',
      label: 'Status',
      render: (t) => {
        const isDone = t.status === 'completed';
        return (
          <span className="flex items-center gap-2">
            <Button
              iconOnly
              aria-label={isDone ? `Mark "${t.title}" as pending` : `Mark "${t.title}" as complete`}
              aria-pressed={isDone}
              onClick={(e) => { e.stopPropagation(); toggleStatus(t); }}
              icon={<Check className="w-3 h-3" strokeWidth={3} aria-hidden />}
              className={`w-5 h-5 min-w-5 rounded-full border ${
                isDone
                  ? 'bg-[var(--ds-success-bg)] border-transparent text-[var(--ds-success)] hover:bg-[var(--ds-success-bg)]'
                  : 'bg-transparent border-[var(--border)] text-transparent hover:bg-transparent hover:border-[var(--text-muted)]'
              }`}
            />
            <Tag tone={isDone ? 'success' : 'muted'}>{isDone ? 'Completed' : 'Pending'}</Tag>
          </span>
        );
      },
    },
    'Task Title': {
      key: 'title',
      label: 'Task Title',
      sortable: true,
      sortDirection: sortConfig?.field === 'title' ? sortConfig.dir : null,
      onSort: () => setSortConfig(prev =>
        prev?.field === 'title' && prev.dir === 'asc'
          ? { field: 'title', dir: 'desc' }
          : { field: 'title', dir: 'asc' }),
      render: (t) => (
        <span className="block min-w-0">
          <span className={`block truncate font-medium ${t.status === 'completed' ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-main)]'}`}>
            {t.title}
          </span>
          {t.description && (
            <span className="block text-caption text-[var(--text-muted)] truncate max-w-sm mt-0.5">
              {t.description}
            </span>
          )}
        </span>
      ),
    },
    Contact: {
      key: 'contact',
      label: 'Contact',
      hideBelow: 'sm',
      render: (t) => {
        const contactName = t.contact
          ? `${t.contact.firstName || ''} ${t.contact.lastName || ''} ${t.contact.name || ''}`.trim()
          : '';
        return contactName ? (
          <span className="flex items-center gap-2 min-w-0">
            <span className="w-6 h-6 rounded-full bg-[var(--ds-selected)] text-[var(--text-main)] font-semibold text-caption flex items-center justify-center shrink-0">
              {contactName[0]?.toUpperCase()}
            </span>
            <span className="truncate max-w-[140px]">{contactName}</span>
          </span>
        ) : mutedDash;
      },
    },
    Company: {
      key: 'company',
      label: 'Company',
      hideBelow: 'lg',
      render: (t) => t.company ? (
        <span className="flex items-center gap-1.5 min-w-0">
          <Building className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" aria-hidden />
          <span className="truncate max-w-[120px]">{t.company.name}</span>
        </span>
      ) : mutedDash,
    },
    Deal: {
      key: 'deal',
      label: 'Deal',
      hideBelow: 'md',
      render: (t) => t.deal
        ? <span className="truncate max-w-[160px] block">{t.deal.title}</span>
        : mutedDash,
    },
    Assignee: {
      key: 'assignee',
      label: 'Assignee',
      hideBelow: 'lg',
      render: (t) => t.assigneeId
        ? <span className="truncate max-w-[140px] block">{memberName(t.assigneeId)}</span>
        : <span className="text-caption text-[var(--text-muted)]">Unassigned</span>,
    },
    'Due Date': {
      key: 'dueDate',
      label: 'Due Date',
      sortable: true,
      sortDirection: sortConfig?.field === 'dueDate' ? sortConfig.dir : null,
      onSort: () => setSortConfig(prev =>
        prev?.field === 'dueDate' && prev.dir === 'asc'
          ? { field: 'dueDate', dir: 'desc' }
          : { field: 'dueDate', dir: 'asc' }),
      render: (t) => t.dueDate ? (
        <span className="flex items-center gap-1.5 whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" aria-hidden />
          <span className={isOverdueTask(t) ? 'text-[var(--ds-danger)] font-semibold' : 'text-[var(--text-muted)]'}>
            {new Date(t.dueDate).toLocaleDateString()}
          </span>
          {t.dueTime && <span className="text-caption text-[var(--text-muted)]">({t.dueTime})</span>}
          {isOverdueTask(t) && <Tag tone="danger">Overdue</Tag>}
        </span>
      ) : mutedDash,
    },
    Priority: {
      key: 'priority',
      label: 'Priority',
      render: (t) => (
        <Tag tone={t.priority === 'high' ? 'danger' : t.priority === 'low' ? 'muted' : 'warning'}>
          {(t.priority || 'medium').replace(/^./, c => c.toUpperCase())}
        </Tag>
      ),
    },
    Type: {
      key: 'type',
      label: 'Type',
      hideBelow: 'lg',
      render: (t) => {
        const typeDef = TASK_TYPES.find(x => x.value === t.type);
        const Icon = typeDef?.icon ?? FileText;
        return (
          <span className="flex items-center gap-1.5 text-[var(--text-muted)] whitespace-nowrap">
            <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden />
            <span>{typeDef?.label ?? (t.type || 'Follow Up')}</span>
          </span>
        );
      },
    },
  };

  const columns: TableColumn<Task>[] = [
    ...ALL_COLUMNS.filter(col => visibleCols.has(col)).map(col => columnDefs[col]),
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (t) => (
        <span className="flex items-center justify-end gap-1">
          <Button
            variant="quiet"
            iconOnly
            aria-label={`Edit task "${t.title}"`}
            title="Edit task"
            icon={<Edit2 className="w-3.5 h-3.5" aria-hidden />}
            onClick={(e) => { e.stopPropagation(); openEdit(t); }}
          />
          <Button
            variant="quiet"
            iconOnly
            aria-label={`Delete task "${t.title}"`}
            title="Delete task"
            icon={<Trash2 className="w-3.5 h-3.5" aria-hidden />}
            onClick={(e) => { e.stopPropagation(); setDeleteTarget({ id: t.id, title: t.title }); }}
          />
        </span>
      ),
    },
  ];

  const banner = selected.size > 0 ? (
    <div className="flex items-center gap-2 px-3 sm:px-4 py-2 border-b border-[var(--border)] bg-[var(--surface)] flex-wrap shrink-0">
      <span className="text-body font-semibold text-[var(--text-main)] tabular-nums">
        {selected.size.toLocaleString()} selected
      </span>
      {allFilteredSelected && (
        <span className="text-caption text-[var(--text-muted)]">All matching tasks selected</span>
      )}
      <Button variant="quiet" onClick={() => setSelected(new Set())}>
        Clear
      </Button>
      <span className="flex-1" />
      <Button
        variant="secondary"
        icon={<Check className="w-4 h-4" aria-hidden />}
        loading={bulkComplete.isPending}
        onClick={() => bulkComplete.mutate(Array.from(selected))}
      >
        Mark Complete
      </Button>
      <Button
        variant="danger"
        icon={<Trash2 className="w-4 h-4" aria-hidden />}
        loading={bulkDeleteTasks.isPending}
        onClick={() => bulkDeleteTasks.mutate(Array.from(selected))}
      >
        Delete
      </Button>
    </div>
  ) : undefined;

  // ─── Render ────────────────────────────────────────────────────────────────
  return (
    <PageFrame
      tabs={TASK_VIEWS.map(([id, label]) => ({ id, label: `${label} (${tabCounts[id].toLocaleString()})` }))}
      activeTab={activeTab}
      onTabChange={(id) => setActiveTab(id as TaskView)}
      narrowBelow={1150}
      count={
        <>
          {processedTasks.length.toLocaleString()}
          <span className="hidden sm:inline"> task{processedTasks.length === 1 ? '' : 's'}</span>
        </>
      }
      search={
        <SearchInput
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder="Search"
          ariaLabel="Search Tasks"
          className="w-[96px] sm:w-[220px]"
        />
      }
      mainAction={
        <Button variant="primary" icon={<Plus className="w-4 h-4" aria-hidden />} onClick={openCreate}>
          <span className="hidden sm:inline">New Task</span>
          <span className="sm:hidden">New</span>
        </Button>
      }
      menuGroups={menuGroups}
      banner={banner}
    >
      {isLoading ? (
        <SkeletonRows />
      ) : tasksError ? (
        <ErrorState
          title="Couldn't load tasks"
          description={tasksErrorObj instanceof Error ? tasksErrorObj.message : 'Request failed. Your tasks are unchanged.'}
          onRetry={() => refetchTasks()}
        />
      ) : processedTasks.length === 0 ? (
        searchQuery ? (
          <EmptyState
            title="No tasks match your search."
            action={
              <Button variant="secondary" onClick={() => setSearchQuery('')}>
                Clear search
              </Button>
            }
          />
        ) : filters.length > 0 ? (
          <EmptyState
            title="No tasks match your filters."
            action={
              <Button variant="secondary" onClick={() => setFilters([])}>
                Clear filters
              </Button>
            }
          />
        ) : (
          <EmptyState
            title="No tasks found"
            description="Create actionable follow-ups, calls, or milestones for your CRM."
            action={
              <Button variant="primary" icon={<Plus className="w-4 h-4" aria-hidden />} onClick={openCreate}>
                New Task
              </Button>
            }
          />
        )
      ) : (
        <DataTable
          ariaLabel="Tasks"
          columns={columns}
          rows={visibleTasks}
          rowKey={(t) => t.id}
          selectedIds={selected}
          onToggleRow={toggleRow}
          onToggleAll={toggleSelectAll}
          selectAllState={selectAllState}
          onRowClick={openEdit}
          rowContextMenu={(t) => [
            { id: 'edit', label: 'Edit task', hint: 'Enter', onSelect: () => openEdit(t) },
            { id: 'delete', label: 'Delete task', danger: true, onSelect: () => setDeleteTarget({ id: t.id, title: t.title }) },
          ]}
          footer={
            <div ref={sentinelRef} className="py-3 flex items-center justify-center text-caption text-[var(--text-muted)]">
              <span className="tabular-nums">
                {hasMore
                  ? `Showing ${visibleTasks.length.toLocaleString()} of ${processedTasks.length.toLocaleString()}`
                  : processedTasks.length > PAGE_STEP
                    ? `Showing all ${processedTasks.length.toLocaleString()} tasks`
                    : null}
              </span>
            </div>
          }
        />
      )}

      {/* ── SlideOver Panels ── */}
      {(panelOpen === 'new_task' || panelOpen === 'edit_task') && (
        <SlideOverPanel
          isOpen={true}
          onClose={closeFormPanel}
          title={isEdit ? 'Edit Task' : 'Create New Task'}
          width="w-[460px] sm:w-[500px]"
          footer={
            <div className="flex items-center gap-2">
              <Button variant="secondary" onClick={closeFormPanel}>
                Cancel
              </Button>
              <Button
                variant="primary"
                disabled={!form.title.trim()}
                loading={isPending}
                onClick={submitForm}
              >
                {isPending ? (isEdit ? 'Saving...' : 'Creating...') : (isEdit ? 'Save Task' : 'Create Task')}
              </Button>
            </div>
          }
        >
          {renderFormBody()}
        </SlideOverPanel>
      )}

      {/* Filter Panel */}
      {panelOpen === 'filter' && (
        <SlideOverPanel
          isOpen={true}
          onClose={() => setPanelOpen(null)}
          title="Advanced Task Filters"
          width="w-[420px]"
          footer={
            <Button variant="primary" onClick={() => setPanelOpen(null)}>
              Done
            </Button>
          }
        >
          <div className="space-y-4">
            <p className="text-caption text-[var(--text-muted)]">Filters apply live as you edit them.</p>
            {filters.map((f, i) => (
              <div key={i} className="flex items-center gap-2">
                <SelectField
                  aria-label="Filter field"
                  value={f.field}
                  onChange={e => setFilters(prev => prev.map((x, idx) => (idx === i ? { ...x, field: e.target.value } : x)))}
                >
                  <option value="title">Title</option>
                  <option value="priority">Priority</option>
                  <option value="status">Status</option>
                  <option value="type">Type</option>
                </SelectField>
                <SelectField
                  aria-label="Filter operator"
                  value={f.operator}
                  onChange={e => setFilters(prev => prev.map((x, idx) => (idx === i ? { ...x, operator: e.target.value } : x)))}
                >
                  <option value="contains">Contains</option>
                  <option value="equals">Equals</option>
                  <option value="not_empty">Not Empty</option>
                </SelectField>
                {f.operator !== 'not_empty' && (
                  <TextField
                    type="text"
                    placeholder="Value..."
                    aria-label="Filter value"
                    value={f.value}
                    onChange={e => setFilters(prev => prev.map((x, idx) => (idx === i ? { ...x, value: e.target.value } : x)))}
                    className="min-w-0"
                  />
                )}
                <Button
                  variant="quiet"
                  iconOnly
                  aria-label="Remove filter rule"
                  icon={<X className="w-4 h-4" aria-hidden />}
                  onClick={() => setFilters(prev => prev.filter((_, idx) => idx !== i))}
                />
              </div>
            ))}
            <Button
              variant="secondary"
              icon={<Plus className="w-3.5 h-3.5" aria-hidden />}
              onClick={() => setFilters(prev => [...prev, { field: 'title', operator: 'contains', value: '' }])}
              className="w-full"
            >
              Add filter rule
            </Button>
            {filters.length > 0 && (
              <Button
                variant="quiet"
                onClick={() => setFilters([])}
                className="w-full text-[var(--ds-danger)]"
              >
                Clear all filters
              </Button>
            )}
          </div>
        </SlideOverPanel>
      )}

      {/* Manage Columns Panel */}
      {panelOpen === 'manage' && (
        <SlideOverPanel
          isOpen={true}
          onClose={() => setPanelOpen(null)}
          title="Manage fields"
          width="w-[340px]"
          footer={
            <Button variant="primary" onClick={() => setPanelOpen(null)}>
              Done
            </Button>
          }
        >
          <div className="space-y-1">
            <p className="text-caption text-[var(--text-muted)] mb-3">
              Toggle which columns are visible in the task table.
            </p>
            {ALL_COLUMNS.map(col => (
              <Button
                key={col}
                variant="quiet"
                aria-pressed={visibleCols.has(col)}
                onClick={() =>
                  setVisibleCols(prev => {
                    const next = new Set(prev);
                    if (next.has(col)) next.delete(col);
                    else next.add(col);
                    return next;
                  })
                }
                className="w-full justify-between px-2.5"
              >
                <span>{col}</span>
                {visibleCols.has(col) ? (
                  <Eye className="w-4 h-4" aria-hidden />
                ) : (
                  <EyeOff className="w-4 h-4 text-[var(--text-muted)]" aria-hidden />
                )}
              </Button>
            ))}
          </div>
        </SlideOverPanel>
      )}

      {/* ── Confirm Delete Dialog ── */}
      <ConfirmDelete
        isOpen={!!deleteTarget}
        title={`Delete "${deleteTarget?.title ?? 'task'}"`}
        message="This task will be permanently deleted. This action cannot be undone."
        isLoading={deleteTask.isPending}
        onConfirm={() => deleteTarget && deleteTask.mutate(deleteTarget.id)}
        onClose={() => setDeleteTarget(null)}
      />
    </PageFrame>
  );
}
