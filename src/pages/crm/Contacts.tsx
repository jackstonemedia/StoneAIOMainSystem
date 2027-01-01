import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Check,
  Download,
  Eye,
  EyeOff,
  Filter,
  Mail,
  Plus,
  Search,
  Settings,
  Tag as TagIcon,
  Trash2,
  Upload,
  Users,
  X,
} from '../../components/shared/icons';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Field,
  PageFrame,
  Radio,
  SearchInput,
  SelectField,
  SkeletonRows,
  Spinner,
  Tag,
  TagColorPicker,
  TextField,
  useToast,
  type MenuGroup,
  type TableColumn,
} from '../../components/shared';
import { NewContactSlideOver } from './components/NewContactSlideOver';
import { ImportContactsModal } from './components/ImportContactsModal';
import { apiFetch } from '../../lib/apiClient';
import { getTagColor } from '../../lib/tagColors';
import { saveTagColor } from '../../lib/saveTagColor';
import { CreateDialog } from '../../components/ui/CreateDialog';

/**
 * Contacts — Outline Step 2.6 proof page. Built only from the shared
 * design system inside the shared PageFrame: count only left (AI robot
 * button removed for now, Jack 2026-12-23), Search / Add Contact / Menu
 * right, no bottom bar, infinite scroll, select-all
 * covers every matching contact. No smart-list tabs here — Smart Lists
 * has its own page (Jack correction 2026-12-23); a ?smartList= link from
 * that page still opens Contacts filtered to that list. Jack reviews
 * this before any other page migrates (Step 3).
 */

interface Contact {
  id: string;
  name: string;
  phone: string;
  email: string;
  businessName: string;
  createdAt: string;
  updatedAt: string;
  tags: string[];
  color: string;
}

interface DuplicateGroup {
  key: string;
  matchOn: 'email' | 'phone';
  matchedValue: string;
  contacts: { id: string; name: string; email: string | null; phone: string | null; createdAt: string }[];
}

const ALL_COLUMNS = ['Contact name', 'Phone', 'Email', 'Business name', 'Created', 'Last activity', 'Tags'];
const PAGE_SIZE = 50;

type Panel = 'filter' | 'manage' | 'new_contact' | 'duplicates' | 'bulk_tags' | null;
type SortField = 'name' | 'createdAt' | 'updatedAt';

const formatDate = (iso: string) =>
  new Date(iso).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

export default function Contacts() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [activeListId, setActiveListId] = useState<string>(
    () => searchParams.get('smartList') || searchParams.get('list') || 'all',
  );
  const [filters, setFilters] = useState<{ id: string; field: string; operator: string; value: string }[]>([]);
  const [filterMatchMode, setFilterMatchMode] = useState<'all' | 'any'>('all');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [smartListNameInput, setSmartListNameInput] = useState('');
  const [editingCell, setEditingCell] = useState<{ id: string; field: string } | null>(null);
  const [pendingEdits, setPendingEdits] = useState<Record<string, Partial<Contact>>>({});
  const [contactError, setContactError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectingAll, setSelectingAll] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [visibleCols, setVisibleCols] = useState<Set<string>>(new Set(ALL_COLUMNS));
  const [sortConfig, setSortConfig] = useState<{ field: SortField; direction: 'asc' | 'desc' } | null>(null);
  const [panelOpen, setPanelOpen] = useState<Panel>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [newContact, setNewContact] = useState<any>({
    firstName: '', lastName: '', email: '', phone: '', businessName: '', title: '',
    status: 'Lead', about: '', source: '', color: '#7dd3fc', tags: [], notes: '',
  });
  const [newContactTagInput, setNewContactTagInput] = useState('');
  const [bulkTagInput, setBulkTagInput] = useState('');
  const [bulkTagColor, setBulkTagColor] = useState<string | null>(null);

  // Duplicate scan state
  const [scanGroups, setScanGroups] = useState<DuplicateGroup[]>([]);
  const [scanStatus, setScanStatus] = useState<'idle' | 'loading' | 'error' | 'done'>('idle');
  const [scanError, setScanError] = useState<string | null>(null);
  const [mergeKeep, setMergeKeep] = useState<Record<string, string>>({});
  const [mergingGroup, setMergingGroup] = useState<string | null>(null);

  // Debounce search so typing doesn't fire a request per keystroke.
  useEffect(() => {
    const t = setTimeout(() => setSearchQuery(searchInput.trim()), 250);
    return () => clearTimeout(t);
  }, [searchInput]);


  const buildQuery = (extra: Record<string, string>) => {
    const q = new URLSearchParams(extra);
    if (searchQuery) q.append('search', searchQuery);
    if (filters.length > 0 && activeListId === 'all') {
      q.append('filtersJson', JSON.stringify({ matchMode: filterMatchMode, rules: filters }));
    }
    if (sortConfig) {
      q.append('sort', sortConfig.field);
      q.append('direction', sortConfig.direction);
    }
    return q;
  };

  const fetchPage = async (page: number) => {
    const q = buildQuery({ page: String(page), limit: String(PAGE_SIZE) });
    const url =
      activeListId !== 'all'
        ? `/api/crm/smart-lists/${activeListId}/contacts?${q.toString()}`
        : `/api/crm/contacts?${q.toString()}`;
    const r = await apiFetch(url);
    if (!r.ok) return { contacts: [] as Contact[], total: 0, page, limit: PAGE_SIZE };
    const data = await r.json();
    if (Array.isArray(data)) return { contacts: data as Contact[], total: data.length, page: 1, limit: PAGE_SIZE };
    return {
      contacts: (data.contacts || []) as Contact[],
      total: typeof data.total === 'number' ? data.total : data.contacts?.length || 0,
      page: data.page || page,
      limit: data.limit || PAGE_SIZE,
    };
  };

  const {
    data: pagesData,
    isLoading,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: ['contacts', { activeListId, filters, filterMatchMode, searchQuery, sortConfig }],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => fetchPage(pageParam),
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((n, p) => n + p.contacts.length, 0);
      return loaded < lastPage.total ? allPages.length + 1 : undefined;
    },
  });

  const contacts = useMemo(() => pagesData?.pages.flatMap((p) => p.contacts) ?? [], [pagesData]);
  const totalContacts = pagesData?.pages[0]?.total ?? 0;

  // Infinite scroll sentinel
  const sentinelRef = useRef<HTMLDivElement>(null);
  const cancelledEditRef = useRef<string | null>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && hasNextPage && !isFetchingNextPage) fetchNextPage();
      },
      { rootMargin: '400px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const invalidateContacts = () => qc.invalidateQueries({ queryKey: ['contacts'] });

  const createContact = useMutation({
    mutationFn: async (data: any) => {
      const r = await apiFetch('/api/crm/contacts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (!r.ok) {
        const text = await r.text();
        let msg = `HTTP ${r.status}`;
        try { msg = JSON.parse(text).error || msg; } catch { msg = text || msg; }
        throw new Error(msg);
      }
      return r.json();
    },
    onSuccess: invalidateContacts,
  });

  const createSmartList = useMutation({
    mutationFn: async (data: any) => {
      const res = await apiFetch('/api/crm/smart-lists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
    onSuccess: (created: any) => {
      qc.invalidateQueries({ queryKey: ['smart-lists'] });
      qc.invalidateQueries({ queryKey: ['smartlists'] });
      setSmartListNameInput('');
      setPanelOpen(null);
      navigate('/crm/smart-lists');
      toast('success', 'Smart List Created!', `Created smart list "${created?.name || ''}"`);
    },
  });


  const bulkAction = useMutation({
    mutationFn: async ({ action, contactIds, payload }: { action: string; contactIds: string[]; payload?: any }) => {
      const res = await apiFetch('/api/crm/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, contactIds, payload }),
      });
      if (!res.ok) throw new Error('Failed bulk action');
      return res.json();
    },
    onSuccess: (data: any, variables: any) => {
      invalidateContacts();
      setSelected(new Set());
      setPanelOpen(null);
      const requested = variables.contactIds.length;
      const affected = typeof data?.affected === 'number' ? data.affected : requested;
      const failed = Array.isArray(data?.failedIds) ? data.failedIds.length : requested - affected;
      if (variables.action === 'delete') return; // handleConfirmDelete toasts the delete result
      if (failed > 0) {
        toast('warning', 'Bulk action partially completed', `${affected} of ${requested} contacts updated; ${failed} failed.`);
      } else {
        toast('success', 'Bulk action completed', `${affected} of ${requested} contacts updated.`);
      }
    },
  });

  const updateContact = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<Contact> }) => {
      const res = await apiFetch(`/api/crm/contacts/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error('Failed to update contact');
      return res.json();
    },
    onSuccess: invalidateContacts,
    onError: () => toast('error', 'Failed to save changes'),
  });

  const switchList = (id: string) => {
    setActiveListId(id);
    setSelected(new Set());
    setSearchParams(id === 'all' ? {} : { smartList: id }, { replace: true });
  };

  const handleSaveEdits = async () => {
    for (const [id, data] of Object.entries(pendingEdits)) {
      await updateContact.mutateAsync({ id, data });
    }
    setPendingEdits({});
    setEditingCell(null);
    toast('success', 'Changes saved successfully');
  };

  const handleBulkEmail = async () => {
    const contactIds = Array.from(selected);
    try {
      const res = await apiFetch('/api/crm/bulk-email', {
        method: 'POST',
        body: JSON.stringify({ contactIds }),
      });
      const data = await res.json();
      toast('success', 'Campaign draft created', `${data.recipientCount} recipient${data.recipientCount === 1 ? '' : 's'} — opening the editor to finish it.`);
      navigate(`/email-marketing/campaigns/${data.campaignId}`);
    } catch (err: any) {
      toast('error', 'Could not create the campaign draft', err?.message || 'Request failed');
    }
  };

  // Bulk delete goes through /bulk and the toast waits for the real result.
  const handleConfirmDelete = async () => {
    const contactIds = Array.from(selected);
    try {
      const data = await bulkAction.mutateAsync({ action: 'delete', contactIds });
      const affected = typeof data?.affected === 'number' ? data.affected : 0;
      const failed = Array.isArray(data?.failedIds) ? data.failedIds.length : contactIds.length - affected;
      if (failed > 0) {
        toast('warning', 'Contacts partially deleted', `Removed ${affected} of ${contactIds.length} contacts; ${failed} could not be deleted.`);
      } else {
        toast('success', 'Contacts deleted', `Removed ${affected} contact${affected === 1 ? '' : 's'} from your workspace.`);
      }
    } catch (err: any) {
      toast('error', 'Could not delete contacts', err?.message || 'Request failed');
    } finally {
      setDeleteConfirmOpen(false);
    }
  };

  // Duplicate scan — server-side, workspace-wide.
  const runDuplicateScan = async () => {
    setScanStatus('loading');
    setScanError(null);
    try {
      const res = await apiFetch('/api/crm/contacts/duplicates');
      if (!res.ok) throw new Error('Scan failed');
      const data = await res.json();
      const groups: DuplicateGroup[] = Array.isArray(data) ? data : [];
      setScanGroups(groups);
      const keep: Record<string, string> = {};
      for (const g of groups) {
        const earliest = [...g.contacts].sort(
          (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
        )[0];
        if (earliest) keep[g.key] = earliest.id;
      }
      setMergeKeep(keep);
      setScanStatus('done');
    } catch (err: any) {
      setScanError(err?.message || 'Scan failed');
      setScanStatus('error');
    }
  };

  const handleMergeGroup = async (group: DuplicateGroup) => {
    const keepId = mergeKeep[group.key] || group.contacts[0]?.id;
    if (!keepId) return;
    const duplicateIds = group.contacts.map((c) => c.id).filter((id) => id !== keepId);
    if (duplicateIds.length === 0) return;
    setMergingGroup(group.key);
    try {
      const res = await apiFetch(`/api/crm/contacts/${keepId}/merge`, {
        method: 'POST',
        body: JSON.stringify({ duplicateIds }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Merge failed');
      }
      toast('success', 'Contacts merged', `${duplicateIds.length} duplicate${duplicateIds.length === 1 ? '' : 's'} merged into the kept contact.`);
      invalidateContacts();
      await runDuplicateScan();
    } catch (err: any) {
      toast('error', 'Could not merge contacts', err?.message || 'Merge failed');
    } finally {
      setMergingGroup(null);
    }
  };

  // Select-all covers every matching contact, not only loaded rows (Step 2.4).
  const selectAllMatching = async () => {
    if (totalContacts === 0) return;
    setSelectingAll(true);
    try {
      const q = buildQuery({ idsOnly: '1' });
      const url =
        activeListId !== 'all'
          ? `/api/crm/smart-lists/${activeListId}/contacts?${q.toString()}`
          : `/api/crm/contacts?${q.toString()}`;
      const r = await apiFetch(url);
      if (!r.ok) throw new Error('Could not select all matching contacts');
      const data = await r.json();
      const ids: string[] = Array.isArray(data?.ids) ? data.ids : [];
      setSelected(new Set(ids));
      if (typeof data?.total === 'number' && data.total > ids.length) {
        toast('warning', 'Selection capped', `Selected the first ${ids.length.toLocaleString()} of ${data.total.toLocaleString()} matching contacts.`);
      }
    } catch (err: any) {
      toast('error', 'Could not select all', err?.message || 'Request failed');
    } finally {
      setSelectingAll(false);
    }
  };

  const toggleSelect = (id: string) =>
    setSelected((prev) => {
      const s = new Set(prev);
      if (s.has(id)) s.delete(id);
      else s.add(id);
      return s;
    });

  const allMatchingSelected = totalContacts > 0 && selected.size >= totalContacts;
  const selectAllState: 'all' | 'some' | 'none' = allMatchingSelected ? 'all' : selected.size > 0 ? 'some' : 'none';

  // Export walks every page of the current view so select-all-matching
  // exports are complete, not just the rows loaded so far.
  const handleExportCSV = async () => {
    setExporting(true);
    try {
      const rows: Contact[] = [];
      let page = 1;
      for (;;) {
        const result = await fetchPage(page);
        rows.push(...result.contacts);
        if (rows.length >= result.total || result.contacts.length === 0 || rows.length >= 5000) break;
        page += 1;
      }
      const exportRows = selected.size > 0 ? rows.filter((c) => selected.has(c.id)) : rows;
      const headers = ['Name', 'Email', 'Phone', 'Business', 'Created'];
      const csvContent = [
        headers.join(','),
        ...exportRows.map(
          (c) =>
            `"${c.name || ''}","${c.email || ''}","${c.phone || ''}","${c.businessName || ''}","${new Date(c.createdAt).toLocaleString()}"`,
        ),
      ].join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `stone_crm_contacts_${new Date().toISOString().slice(0, 10)}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast('success', 'Export Complete', `Exported ${exportRows.length} contacts to CSV`);
    } catch (err: any) {
      toast('error', 'Export failed', err?.message || 'Request failed');
    } finally {
      setExporting(false);
    }
  };

  const sortItems = [
    { label: 'Name (A–Z)', field: 'name' as SortField, direction: 'asc' as const },
    { label: 'Name (Z–A)', field: 'name' as SortField, direction: 'desc' as const },
    { label: 'Newest first', field: 'createdAt' as SortField, direction: 'desc' as const },
    { label: 'Oldest first', field: 'createdAt' as SortField, direction: 'asc' as const },
  ];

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
        ...sortItems.map((opt) => ({
          id: `sort-${opt.field}-${opt.direction}`,
          label: opt.label,
          icon: <ArrowUpDown className="w-4 h-4" aria-hidden />,
          checked: sortConfig?.field === opt.field && sortConfig.direction === opt.direction,
          onSelect: () => setSortConfig({ field: opt.field, direction: opt.direction }),
        })),
        ...(sortConfig
          ? [{ id: 'sort-clear', label: 'Clear sort', onSelect: () => setSortConfig(null) }]
          : []),
      ],
    },
    {
      label: 'Data',
      items: [
        {
          id: 'import',
          label: 'Import',
          icon: <Upload className="w-4 h-4" aria-hidden />,
          onSelect: () => setImportModalOpen(true),
        },
        {
          id: 'export',
          label: exporting ? 'Exporting…' : 'Export',
          icon: <Download className="w-4 h-4" aria-hidden />,
          disabled: exporting || totalContacts === 0,
          onSelect: handleExportCSV,
        },
        {
          id: 'merge',
          label: 'Merge Duplicates',
          icon: <Users className="w-4 h-4" aria-hidden />,
          onSelect: () => {
            setPanelOpen('duplicates');
            if (scanStatus === 'idle') runDuplicateScan();
          },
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

  // Phone/email (Jack): click the field in the main view and just type —
  // full-height click target even when empty, existing text selected so
  // typing replaces it, Enter/click-away saves immediately (no banner
  // shifting the table). Business name keeps the pending-edits flow.
  const commitQuickEdit = async (c: Contact, field: 'phone' | 'email', raw: string) => {
    const value = raw.trim();
    if (value === (pendingEdits[c.id]?.[field] ?? c[field] ?? '')) return;
    const clearPending = () =>
      setPendingEdits((prev) => {
        const entry = { ...prev[c.id] };
        delete entry[field];
        const next = { ...prev };
        if (Object.keys(entry).length > 0) next[c.id] = entry;
        else delete next[c.id];
        return next;
      });
    setPendingEdits((prev) => ({ ...prev, [c.id]: { ...prev[c.id], [field]: value } }));
    try {
      await updateContact.mutateAsync({ id: c.id, data: { [field]: value } });
    } catch {
      // updateContact's onError already toasts; drop the optimistic value.
    } finally {
      clearPending();
    }
  };

  const editableCell = (c: Contact, field: 'phone' | 'email' | 'businessName', display: React.ReactNode) => {
    const quick = field === 'phone' || field === 'email';
    if (editingCell?.id === c.id && editingCell.field === field) {
      return (
        <TextField
          autoFocus
          type={field === 'email' ? 'email' : field === 'phone' ? 'tel' : 'text'}
          inputMode={field === 'email' ? 'email' : field === 'phone' ? 'tel' : undefined}
          autoComplete="off"
          placeholder={quick ? (field === 'phone' ? 'Add phone' : 'Add email') : undefined}
          defaultValue={pendingEdits[c.id]?.[field] ?? c[field] ?? ''}
          aria-label={`Edit ${field}`}
          onClick={(e) => e.stopPropagation()}
          onFocus={quick ? (e) => e.currentTarget.select() : undefined}
          onBlur={(e) => {
            const cancelled = cancelledEditRef.current === `${c.id}:${field}`;
            cancelledEditRef.current = null;
            if (!cancelled && quick) {
              void commitQuickEdit(c, field, e.target.value);
            } else if (!cancelled && e.target.value !== (c[field] || '')) {
              setPendingEdits((prev) => ({ ...prev, [c.id]: { ...prev[c.id], [field]: e.target.value } }));
            }
            setEditingCell(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') {
              cancelledEditRef.current = `${c.id}:${field}`;
              e.currentTarget.blur();
            }
          }}
          className={quick ? 'block w-full min-w-0 h-6 -my-[3px] px-2 text-[length:var(--text-body)]' : 'min-w-[120px]'}
        />
      );
    }
    return (
      <span
        role="button"
        tabIndex={0}
        title="Click to edit"
        className={`block truncate cursor-text border-b border-transparent hover:border-[var(--border)] transition-colors${quick ? ' min-h-[18px] leading-[18px]' : ''}`}
        onClick={(e) => {
          e.stopPropagation();
          setEditingCell({ id: c.id, field });
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.stopPropagation();
            setEditingCell({ id: c.id, field });
          }
        }}
      >
        {quick && !display ? '\u00A0' : display}
      </span>
    );
  };

  const sortHeader = (field: SortField) => ({
    sortable: true,
    sortDirection: sortConfig?.field === field ? sortConfig.direction : null,
    onSort: () =>
      setSortConfig({
        field,
        direction: sortConfig?.field === field && sortConfig.direction === 'desc' ? 'asc' : 'desc',
      }),
  });

  const columns: TableColumn<Contact>[] = [
    ...(visibleCols.has('Contact name')
      ? [
          {
            key: 'name',
            width: '14.5%',
            label: 'Contact name',
            ...sortHeader('name'),
            render: (c: Contact) => (
              <span className="font-medium whitespace-nowrap truncate block">
                {c.name ?? 'Unknown'}
              </span>
            ),
          } as TableColumn<Contact>,
        ]
      : []),
    ...(visibleCols.has('Phone')
      ? [
          {
            key: 'phone',
            width: '12.5%',
            label: 'Phone',
            hideBelow: 'sm' as const,
            render: (c: Contact) => (
              <span className="block">{editableCell(c, 'phone', pendingEdits[c.id]?.phone ?? c.phone)}</span>
            ),
          } as TableColumn<Contact>,
        ]
      : []),
    ...(visibleCols.has('Email')
      ? [
          {
            key: 'email',
            width: '15%',
            label: 'Email',
            render: (c: Contact) => (
              <span className="block">
                {editableCell(c, 'email', pendingEdits[c.id]?.email ?? c.email)}
              </span>
            ),
          } as TableColumn<Contact>,
        ]
      : []),
    ...(visibleCols.has('Business name')
      ? [
          {
            key: 'businessName',
            width: '14.5%',
            label: 'Business name',
            hideBelow: 'md' as const,
            render: (c: Contact) => (
              <span className="block truncate">
                {editableCell(c, 'businessName', pendingEdits[c.id]?.businessName ?? c.businessName)}
              </span>
            ),
          } as TableColumn<Contact>,
        ]
      : []),
    ...(visibleCols.has('Created')
      ? [
          {
            key: 'createdAt',
            width: '13.5%',
            label: 'Created',
            hideBelow: 'lg' as const,
            ...sortHeader('createdAt'),
            render: (c: Contact) => (
              <span className="text-caption text-[var(--text-muted)] whitespace-nowrap truncate block">{formatDate(c.createdAt)}</span>
            ),
          } as TableColumn<Contact>,
        ]
      : []),
    ...(visibleCols.has('Last activity')
      ? [
          {
            key: 'updatedAt',
            width: '13.5%',
            label: 'Last activity',
            hideBelow: 'lg' as const,
            ...sortHeader('updatedAt'),
            render: (c: Contact) => (
              <span className="text-caption text-[var(--text-muted)] whitespace-nowrap truncate block">{formatDate(c.updatedAt)}</span>
            ),
          } as TableColumn<Contact>,
        ]
      : []),
    ...(visibleCols.has('Tags')
      ? [
          {
            key: 'tags',
            width: '12%',
            label: 'Tags',
            hideBelow: 'md' as const,
            render: (c: Contact) => (
              <span className="flex items-center gap-1.5 flex-nowrap overflow-hidden">
                {(c.tags || []).slice(0, 2).map((tag) => (
                  <Tag key={tag}>{tag}</Tag>
                ))}
                {(c.tags || []).length > 2 && <Tag>+{(c.tags || []).length - 2}</Tag>}
              </span>
            ),
          } as TableColumn<Contact>,
        ]
      : []),
  ];

  const manualPendingCount = Object.values(pendingEdits).filter((e) => e.businessName !== undefined).length;
  const hasPendingEdits = manualPendingCount > 0;
  const banner =
    selected.size > 0 || hasPendingEdits ? (
      <div className="shrink-0">
        {hasPendingEdits && (
          <div className="flex items-center gap-2 px-3 sm:px-4 py-2 border-b border-[var(--border)] bg-[var(--surface)]">
            <span className="text-body text-[var(--text-muted)] mr-1">
              {manualPendingCount} unsaved change{manualPendingCount === 1 ? '' : 's'}
            </span>
            <Button variant="primary" icon={<Check className="w-4 h-4" aria-hidden />} onClick={handleSaveEdits}>
              Save changes
            </Button>
            <Button
              variant="quiet"
              onClick={() => {
                setPendingEdits({});
                setEditingCell(null);
              }}
            >
              Cancel
            </Button>
          </div>
        )}
        {selected.size > 0 && (
          <div className="flex items-center gap-2 px-3 sm:px-4 py-2 border-b border-[var(--border)] bg-[var(--surface)] flex-wrap">
            <span className="text-body font-semibold text-[var(--text-main)] tabular-nums">
              {selected.size.toLocaleString()} selected
            </span>
            {!allMatchingSelected && totalContacts > selected.size && (
              <Button variant="quiet" loading={selectingAll} onClick={selectAllMatching}>
                Select all {totalContacts.toLocaleString()} matching
              </Button>
            )}
            {allMatchingSelected && (
              <span className="text-caption text-[var(--text-muted)]">All matching contacts selected</span>
            )}
            <Button variant="quiet" onClick={() => setSelected(new Set())}>
              Clear
            </Button>
            <span className="flex-1" />
            <Button variant="secondary" icon={<Mail className="w-4 h-4" aria-hidden />} onClick={handleBulkEmail}>
              Send Email
            </Button>
            <Button variant="secondary" icon={<TagIcon className="w-4 h-4" aria-hidden />} onClick={() => setPanelOpen('bulk_tags')}>
              Add Tags
            </Button>
            <Button
              variant="secondary"
              icon={<Download className="w-4 h-4" aria-hidden />}
              loading={exporting}
              onClick={handleExportCSV}
            >
              Export
            </Button>
            <Button variant="danger" icon={<Trash2 className="w-4 h-4" aria-hidden />} onClick={() => setDeleteConfirmOpen(true)}>
              Delete
            </Button>
          </div>
        )}
      </div>
    ) : undefined;

  const panelTitle =
    panelOpen === 'filter'
      ? 'Advanced Filters'
      : panelOpen === 'manage'
        ? 'Manage fields'
        : panelOpen === 'duplicates'
          ? 'Merge Duplicates'
          : panelOpen === 'bulk_tags'
            ? 'Add Tags to Selected'
            : '';

  const columnToggles = (
    <div>
      {ALL_COLUMNS.map((col) => (
        <Button
          key={col}
          variant="quiet"
          onClick={() =>
            setVisibleCols((prev) => {
              const s = new Set(prev);
              if (s.has(col)) s.delete(col);
              else s.add(col);
              return s;
            })
          }
          className="w-full justify-between px-2.5 text-[var(--text-main)]"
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
  );

  return (
    <PageFrame legacyHeader
      count={
        <>
          {totalContacts.toLocaleString()}
          <span className="hidden sm:inline"> contact{totalContacts === 1 ? '' : 's'}</span>
        </>
      }
      search={
        <SearchInput
          value={searchInput}
          onChange={setSearchInput}
          placeholder="Search"
          ariaLabel="Search Contacts"
          className="w-[96px] sm:w-[220px]"
        />
      }
      mainAction={
        <Button variant="primary" icon={<Plus className="w-4 h-4" aria-hidden />} onClick={() => setPanelOpen('new_contact')}>
          <span className="hidden sm:inline">Add Contact</span>
          <span className="sm:hidden">Add</span>
        </Button>
      }
      menuGroups={menuGroups}
      banner={banner}
    >
      {isLoading ? (
        <SkeletonRows />
      ) : contacts.length === 0 ? (
        searchQuery ? (
          <EmptyState
            title="No contacts match your search."
            action={
              <Button variant="secondary" onClick={() => setSearchInput('')}>
                Clear search
              </Button>
            }
          />
        ) : filters.length > 0 || activeListId !== 'all' ? (
          <EmptyState
            title="No contacts in this view."
            action={
              <>
                {filters.length > 0 && (
                  <Button variant="secondary" onClick={() => setFilters([])}>
                    Clear filters
                  </Button>
                )}
                {activeListId !== 'all' && (
                  <Button variant="secondary" onClick={() => switchList('all')}>
                    All contacts
                  </Button>
                )}
              </>
            }
          />
        ) : (
          <EmptyState
            title="No contacts"
            action={
              <>
                <Button variant="primary" icon={<Plus className="w-4 h-4" aria-hidden />} onClick={() => setPanelOpen('new_contact')}>
                  Add Contact
                </Button>
                <Button variant="secondary" icon={<Upload className="w-4 h-4" aria-hidden />} onClick={() => setImportModalOpen(true)}>
                  Import
                </Button>
              </>
            }
          />
        )
      ) : (
        <DataTable legacyHeader fixedLayout
          ariaLabel="Contacts"
          columns={columns}
          rows={contacts}
          rowKey={(c) => c.id}
          selectedIds={selected}
          onToggleRow={toggleSelect}
          onToggleAll={() => (selected.size > 0 ? setSelected(new Set()) : selectAllMatching())}
          selectAllState={selectAllState}
          onRowClick={(c) => navigate(`/crm/contacts/${c.id}`)}
          footer={
            <div ref={sentinelRef} className="py-3 flex items-center justify-center gap-2 text-caption text-[var(--text-muted)]">
              {isFetchingNextPage ? (
                <>
                  <Spinner /> Loading more…
                </>
              ) : hasNextPage ? (
                <span className="tabular-nums">
                  Showing {contacts.length.toLocaleString()} of {totalContacts.toLocaleString()}
                </span>
              ) : totalContacts > PAGE_SIZE ? (
                <span className="tabular-nums">Showing all {totalContacts.toLocaleString()} contacts</span>
              ) : null}
            </div>
          }
        />
      )}

      <CreateDialog
        presentation={panelOpen === 'bulk_tags' ? 'center' : 'side'}
        open={panelOpen !== null && panelOpen !== 'new_contact'}
        title={panelTitle}
        onClose={() => setPanelOpen(null)}
        footer={
          <>
            <Button
              variant="quiet"
              onClick={() => {
                setPanelOpen(null);
                setContactError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={panelOpen === 'bulk_tags' && bulkAction.isPending}
              onClick={async () => {
                if (panelOpen === 'bulk_tags' && selected.size > 0 && bulkTagInput.trim()) {
                  setContactError(null);
                  try {
                    await bulkAction.mutateAsync({
                      action: 'tag',
                      contactIds: Array.from(selected),
                      payload: { tag: bulkTagInput.trim() },
                    });
                    if (bulkTagColor) { await saveTagColor(bulkTagInput.trim(), bulkTagColor); setBulkTagColor(null); qc.invalidateQueries({ queryKey: ['workspace-tags'] }); }
                    setBulkTagInput('');
                  } catch {
                    setContactError('Failed to add tags.');
                  }
                } else {
                  setPanelOpen(null);
                }
              }}
            >
              {panelOpen === 'filter'
                ? 'Apply'
                : panelOpen === 'bulk_tags'
                  ? bulkAction.isPending
                    ? 'Applying…'
                    : 'Apply Tags'
                  : panelOpen === 'duplicates'
                    ? 'Done'
                    : 'Save'}
            </Button>
          </>
        }
      >
        {panelOpen === 'duplicates' && (
          <div className="space-y-5">
            <div>
              <p className="text-body text-[var(--text-muted)]">
                Scans your whole workspace for contacts sharing an email or phone number — not just the rows loaded.
              </p>
              <Button
                variant="primary"
                className="w-full mt-3"
                loading={scanStatus === 'loading'}
                icon={<Search className="w-4 h-4" aria-hidden />}
                onClick={runDuplicateScan}
              >
                {scanStatus === 'loading' ? 'Scanning…' : 'Scan Workspace'}
              </Button>
            </div>
            <div className="space-y-3">
              <h3 className="text-caption font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                Detected duplicates
              </h3>
              {scanStatus === 'idle' && (
                <p className="text-body text-[var(--text-muted)] py-4 text-center">
                  Run a scan to find duplicates across your workspace.
                </p>
              )}
              {scanStatus === 'loading' && (
                <p className="text-body text-[var(--text-muted)] py-4 text-center">Scanning all contacts…</p>
              )}
              {scanStatus === 'error' && (
                <p className="text-body text-[var(--ds-danger)] py-4 text-center">
                  Couldn't scan duplicates: {scanError}
                </p>
              )}
              {scanStatus === 'done' && scanGroups.length === 0 && (
                <p className="text-body text-[var(--text-muted)] py-4 text-center">
                  No duplicates found across your workspace.
                </p>
              )}
              {scanStatus === 'done' &&
                scanGroups.map((group, i) => (
                  <div
                    key={group.key}
                    className="p-3.5 border border-[var(--border)] rounded-[var(--radius-panel)] bg-[var(--bg)]"
                  >
                    <p className="text-body font-medium text-[var(--text-main)]">Duplicate group {i + 1}</p>
                    <p className="text-caption text-[var(--text-muted)] mt-0.5">
                      Same {group.matchOn === 'email' ? 'email' : 'phone'}: {group.matchedValue}
                    </p>
                    <div className="mt-2">
                      {group.contacts.map((c) => (
                        <label
                          key={c.id}
                          className="flex items-center justify-between gap-2 py-2 border-t border-[color-mix(in_srgb,var(--border)_55%,transparent)] cursor-pointer text-body"
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <Radio
                              name={`keep-${group.key}`}
                              ariaLabel={`Keep ${c.name || 'Unknown'}`}
                              checked={(mergeKeep[group.key] || group.contacts[0]?.id) === c.id}
                              onChange={() => setMergeKeep((prev) => ({ ...prev, [group.key]: c.id }))}
                            />
                            <span className="truncate text-[var(--text-main)]">{c.name || 'Unknown'}</span>
                          </span>
                          <span className="truncate text-right text-caption text-[var(--text-muted)]">
                            {c.email || c.phone}
                          </span>
                        </label>
                      ))}
                    </div>
                    <p className="text-caption text-[var(--text-muted)] mt-2">
                      Pick the record to keep — the others are merged into it (opportunities, tasks, notes and
                      history move over) and deleted.
                    </p>
                    <Button
                      variant="primary"
                      className="w-full mt-3"
                      loading={mergingGroup === group.key}
                      onClick={() => handleMergeGroup(group)}
                    >
                      {mergingGroup === group.key
                        ? 'Merging…'
                        : `Merge ${group.contacts.length - 1} duplicate${group.contacts.length - 1 === 1 ? '' : 's'}`}
                    </Button>
                  </div>
                ))}
            </div>
          </div>
        )}

        {panelOpen === 'bulk_tags' && (
          <div className="space-y-4">
            <p className="text-body text-[var(--text-muted)]">
              Adding a tag to <strong className="text-[var(--text-main)]">{selected.size}</strong> selected contact
              {selected.size === 1 ? '' : 's'}.
            </p>
            {contactError && <p className="text-body text-[var(--ds-danger)]">{contactError}</p>}
            <Field label="Add tag">
              <TextField
                value={bulkTagInput}
                onChange={(e) => setBulkTagInput(e.target.value)}
                placeholder="Type tag name..."
              />
            </Field>
            <TagColorPicker value={bulkTagColor ?? getTagColor(bulkTagInput || 'Tag')} onChange={setBulkTagColor} label="Tag color" />
            <div className="flex flex-wrap gap-1.5">
              {['VIP', 'Cold Lead', 'Partner', 'Needs Follow-up'].map((tag) => (
                <Tag key={tag} tone="neutral" selected={bulkTagInput === tag} onClick={() => setBulkTagInput(tag)}>
                  {tag}
                </Tag>
              ))}
            </div>
          </div>
        )}

        {panelOpen === 'filter' && (
          <div className="space-y-6">
            <div>
              <h3 className="text-caption font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)] mb-2">
                Match mode
              </h3>
              <div className="flex gap-2">
                {(['all', 'any'] as const).map((m) => (
                  <Button
                    key={m}
                    variant={filterMatchMode === m ? 'primary' : 'secondary'}
                    aria-pressed={filterMatchMode === m}
                    className="flex-1"
                    onClick={() => setFilterMatchMode(m)}
                  >
                    {m === 'all' ? 'Match All' : 'Match Any'}
                  </Button>
                ))}
              </div>
            </div>

            <div>
              <h3 className="text-caption font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)] mb-1">
                Visible columns
              </h3>
              {columnToggles}
            </div>

            <div>
              <h3 className="text-caption font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)] mb-2">
                Filter conditions
              </h3>
              {filters.length === 0 && (
                <p className="text-body text-[var(--text-muted)] mb-3">No conditions. Add one below to filter contacts.</p>
              )}
              <div className="space-y-2 mb-3">
                {filters.map((f, i) => (
                  <div key={f.id} className="flex items-center gap-1.5">
                    <span className="text-caption font-semibold text-[var(--text-muted)] w-8 text-right shrink-0">
                      {i === 0 ? 'IF' : filterMatchMode === 'all' ? 'AND' : 'OR'}
                    </span>
                    <SelectField
                      aria-label="Filter field"
                      value={f.field}
                      onChange={(e) =>
                        setFilters((prev) => prev.map((x, idx) => (idx === i ? { ...x, field: e.target.value } : x)))
                      }
                      className="w-[104px]"
                    >
                      <option value="name">Name</option>
                      <option value="email">Email</option>
                      <option value="phone">Phone</option>
                      <option value="businessName">Company</option>
                      <option value="tags">Tags</option>
                      <option value="createdAt">Created</option>
                    </SelectField>
                    <SelectField
                      aria-label="Filter operator"
                      value={f.operator}
                      onChange={(e) =>
                        setFilters((prev) => prev.map((x, idx) => (idx === i ? { ...x, operator: e.target.value } : x)))
                      }
                      className="w-[104px]"
                    >
                      <option value="contains">Contains</option>
                      <option value="equals">Equals</option>
                      <option value="starts_with">Starts with</option>
                      <option value="not_empty">Not empty</option>
                    </SelectField>
                    {f.operator !== 'not_empty' && (
                      <TextField
                        placeholder="Value…"
                        aria-label="Filter value"
                        value={f.value}
                        onChange={(e) =>
                          setFilters((prev) => prev.map((x, idx) => (idx === i ? { ...x, value: e.target.value } : x)))
                        }
                        className="flex-1 min-w-0"
                      />
                    )}
                    <Button
                      variant="quiet"
                      iconOnly
                      aria-label="Remove condition"
                      className="h-7 w-7 shrink-0"
                      onClick={() => setFilters((prev) => prev.filter((_, idx) => idx !== i))}
                      icon={<X className="w-3.5 h-3.5" aria-hidden />}
                    />
                  </div>
                ))}
              </div>
              <Button
                variant="secondary"
                className="w-full border-dashed"
                icon={<Plus className="w-4 h-4" aria-hidden />}
                onClick={() =>
                  setFilters((prev) => [...prev, { id: Date.now().toString(), field: 'name', operator: 'contains', value: '' }])
                }
              >
                Add condition
              </Button>
              {filters.length > 0 && (
                <Button variant="quiet" className="mt-2" onClick={() => setFilters([])}>
                  Clear all conditions
                </Button>
              )}
            </div>

            <div className="pt-4 border-t border-[var(--border)]">
              <h3 className="text-caption font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)] mb-1">
                Save as Smart List
              </h3>
              <p className="text-caption text-[var(--text-muted)] mb-2">
                Give this list a name. If named after an existing tag, it will automatically capture all matching
                contacts.
              </p>
              <div className="flex items-center gap-2">
                <TextField
                  placeholder="Smart List Name (e.g. Lead Studio, VIP)..."
                  aria-label="Smart list name"
                  value={smartListNameInput}
                  onChange={(e) => setSmartListNameInput(e.target.value)}
                  className="flex-1 min-w-0"
                />
                <Button
                  variant="primary"
                  loading={createSmartList.isPending}
                  disabled={!smartListNameInput.trim()}
                  onClick={() => {
                    if (!smartListNameInput.trim()) return;
                    createSmartList.mutate({
                      name: smartListNameInput.trim(),
                      filters: filters.length > 0 ? { matchMode: filterMatchMode, rules: filters } : undefined,
                      viewConfig: { columns: Array.from(visibleCols) },
                    });
                  }}
                >
                  {createSmartList.isPending ? 'Saving…' : 'Save'}
                </Button>
              </div>
            </div>
          </div>
        )}

        {panelOpen === 'manage' && (
          <div>
            <p className="text-body text-[var(--text-muted)] mb-2">Choose which columns show in the table.</p>
            {columnToggles}
          </div>
        )}
      </CreateDialog>

      <NewContactSlideOver
        isOpen={panelOpen === 'new_contact'}
        onClose={() => {
          setPanelOpen(null);
          setContactError(null);
        }}
        newContact={newContact}
        setNewContact={setNewContact}
        newContactTagInput={newContactTagInput}
        setNewContactTagInput={setNewContactTagInput}
        isPending={createContact.isPending}
        error={contactError}
        onSubmit={async () => {
          if (!(newContact.firstName || newContact.email)) {
            setContactError('Please enter at least a first name or email.');
            return;
          }
          setContactError(null);
          try {
            const contactData = {
              firstName: (newContact.firstName || '').trim() || (newContact.email ? newContact.email.split('@')[0] : 'Unknown'),
              lastName: (newContact.lastName || '').trim() || undefined,
              email: (newContact.email || '').trim() || undefined,
              phone: (newContact.phone || '').trim() || undefined,
              businessName: (newContact.businessName || '').trim() || undefined,
              title: (newContact.title || '').trim() || undefined,
              status: newContact.leadStatus || newContact.lifecycleStage || newContact.status || 'Lead',
              ownerId: newContact.ownerId || undefined,
              about: (newContact.about || '').trim() || undefined,
              source: newContact.source || undefined,
              color: newContact.color || '#7dd3fc',
              tagsJson: JSON.stringify(newContact.tags || []),
            };
            const created = await createContact.mutateAsync(contactData);
            if (newContact.notes?.trim()) {
              await apiFetch('/api/crm/activities', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  contactId: created.id,
                  type: 'note',
                  title: 'Initial Note',
                  notes: newContact.notes,
                }),
              }).catch(() => {});
            }
            setNewContact({
              firstName: '', lastName: '', email: '', phone: '', businessName: '', title: '',
              status: 'Lead', about: '', source: '', color: '#7dd3fc', tags: [], notes: '',
            });
            setNewContactTagInput('');
            setPanelOpen(null);
            toast('success', 'Contact Saved', `${contactData.firstName} added to CRM.`);
          } catch (err: any) {
            setContactError(err.message || 'Something went wrong. Please try again.');
          }
        }}
      />

      <ConfirmDialog
        open={deleteConfirmOpen}
        danger
        title={`Delete ${selected.size} ${selected.size === 1 ? 'contact' : 'contacts'}?`}
        body={`This cannot be undone. ${selected.size === 1 ? 'This contact' : 'These contacts'} will be permanently removed from your workspace.`}
        confirmLabel={selected.size === 1 ? 'Delete contact' : `Delete ${selected.size} contacts`}
        loading={bulkAction.isPending}
        onCancel={() => setDeleteConfirmOpen(false)}
        onConfirm={handleConfirmDelete}
      />

      <ImportContactsModal isOpen={importModalOpen} onClose={() => setImportModalOpen(false)} />
    </PageFrame>
  );
}
