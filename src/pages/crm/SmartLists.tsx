import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowUpDown,
  Check,
  Columns,
  Download,
  Edit2,
  Eye,
  EyeOff,
  LayoutGrid,
  ListChecks,
  Plus,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BoardCard,
  Button,
  Checkbox,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorState,
  Field,
  PageFrame,
  SearchInput,
  SelectField,
  SidePanel,
  SkeletonRows,
  Spinner,
  Tag,
  TextField,
  useToast,
  type MenuGroup,
  type TableColumn,
} from '../../components/shared';
import type { FilterCondition, ViewMode } from '../../store/useSmartListStore';
import { apiFetch } from '../../lib/apiClient';

/**
 * Smart Lists — migrated to the shared PageFrame standard (Jack
 * 2026-12-23): count only on the left (no AI button, no duplicate
 * tabs), Search / + Create Smart List / Menu on the right, no bottom
 * bar. Long lists reveal more rows as you scroll; select-all covers
 * every list matching the search, not just the rows on screen.
 * Create/edit still opens the conditions-builder panel; a row still
 * opens Contacts filtered to that list.
 */

const FIELDS = ['name', 'email', 'phone', 'businessName', 'tags', 'created'];
const OPERATORS = ['contains', 'equals', 'is not empty', 'starts with'];

/** Columns a smart list can show on Contacts (per-list setting, in the panel). */
const ALL_COLUMNS = ['Contact name', 'Phone', 'Email', 'Business name', 'Created (EDT)', 'Last activity (EDT)', 'Tags'];
const DEFAULT_COLUMNS = ['Contact name', 'Phone', 'Email', 'Business name', 'Created (EDT)', 'Tags'];

/** Columns of this page's own table (Menu → Manage columns). */
const PAGE_COLUMNS = [
  { key: 'filters', label: 'Active Filters' },
  { key: 'contacts', label: 'Contacts' },
  { key: 'created', label: 'Created' },
  { key: 'author', label: 'Author' },
] as const;
type PageColumnKey = (typeof PAGE_COLUMNS)[number]['key'];

const VIEW_OPTIONS: { value: ViewMode; label: string; Icon: typeof Table2 }[] = [
  { value: 'table', label: 'Table', Icon: Table2 },
  { value: 'card', label: 'Cards', Icon: LayoutGrid },
  { value: 'kanban', label: 'Kanban', Icon: Columns },
];

const PAGE_SIZE = 50;

interface SmartListRow {
  id: string;
  name: string;
  filtersJson?: unknown;
  columnsJson?: unknown;
  matchMode?: string;
  viewMode?: string;
  contactCount?: number;
  _count?: { items?: number };
  createdAt?: string;
  author?: string;
}

type PageView = 'table' | 'cards';
type SortKey = 'name' | 'createdAt';

const parseJsonArray = (value: unknown): any[] => {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
};

const activeConditions = (list: SmartListRow): FilterCondition[] =>
  parseJsonArray(list.filtersJson).filter(
    (f: any) => f && (String(f.value ?? '').trim() !== '' || f.operator === 'is not empty'),
  );

const tagValues = (list: SmartListRow): string[] =>
  activeConditions(list)
    .filter((c) => c.field === 'tags' && String(c.value ?? '').trim() !== '')
    .map((c) => String(c.value).trim());

const contactCount = (list: SmartListRow) => list.contactCount ?? list._count?.items ?? 0;

const sectionLabel = 'block mb-2 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]';

export default function SmartLists() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { toast } = useToast();

  const { data: lists = [], isLoading, isError: listsError, error: listsErrorObj, refetch: refetchLists } = useQuery<SmartListRow[]>({
    queryKey: ['smartlists'],
    queryFn: async () => {
      const r = await apiFetch('/api/crm/smart-lists');
      if (!r.ok) throw new Error('Request failed');
      return r.json();
    },
  });

  const { data: workspaceTags = [] } = useQuery<any[]>({
    queryKey: ['tags'],
    queryFn: () => apiFetch('/api/crm/tags').then((r) => (r.ok ? r.json() : [])),
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['smartlists'] });
    qc.invalidateQueries({ queryKey: ['smart-lists'] });
  };

  const createList = useMutation({
    mutationFn: async (data: any) => {
      const r = await apiFetch('/api/crm/smart-lists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (!r.ok) throw new Error('Create failed');
      return r.json();
    },
    onSuccess: invalidate,
  });

  const updateList = useMutation({
    mutationFn: async (data: { id: string; payload: any }) => {
      const r = await apiFetch(`/api/crm/smart-lists/${data.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data.payload),
      });
      if (!r.ok) throw new Error('Update failed');
      return r.json();
    },
    onSuccess: invalidate,
  });

  const deleteList = useMutation({
    mutationFn: async (id: string) => {
      const r = await apiFetch(`/api/crm/smart-lists/${id}`, { method: 'DELETE' });
      if (!r.ok) throw new Error('Delete failed');
      return r.json();
    },
    onSuccess: invalidate,
  });

  // Page state
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [pageView, setPageView] = useState<PageView>('table');
  const [sort, setSort] = useState<{ key: SortKey; direction: 'asc' | 'desc' } | null>(null);
  const [visiblePageCols, setVisiblePageCols] = useState<Set<PageColumnKey>>(
    new Set(PAGE_COLUMNS.map((c) => c.key)),
  );
  const [columnsPanelOpen, setColumnsPanelOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<string[] | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const sentinelRef = useRef<HTMLDivElement>(null);

  // Create/edit panel state
  const [panelOpen, setPanelOpen] = useState(false);
  const [editingListId, setEditingListId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newViewMode, setNewViewMode] = useState<ViewMode>('table');
  const [newMatchMode, setNewMatchMode] = useState<'all' | 'any'>('all');
  const [newColumns, setNewColumns] = useState<Set<string>>(new Set(DEFAULT_COLUMNS));
  const [conditions, setConditions] = useState<FilterCondition[]>([
    { id: '1', field: 'name', operator: 'contains', value: '' },
  ]);

  const processedLists = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? lists.filter((l) => String(l?.name || '').toLowerCase().includes(q))
      : [...lists];
    if (sort) {
      const dir = sort.direction === 'asc' ? 1 : -1;
      filtered.sort((a, b) => {
        if (sort.key === 'name') return dir * String(a.name || '').localeCompare(String(b.name || ''));
        return dir * (new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime());
      });
    }
    return filtered;
  }, [lists, searchQuery, sort]);

  const visibleLists = processedLists.slice(0, visibleCount);
  const hasMore = visibleCount < processedLists.length;

  // Infinite scroll: reveal the next page of rows as the sentinel nears.
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [searchQuery, sort, pageView]);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) setVisibleCount((n) => n + PAGE_SIZE);
      },
      { rootMargin: '400px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, visibleCount, pageView]);

  const toggleSelect = (id: string) =>
    setSelected((prev) => {
      const s = new Set(prev);
      if (s.has(id)) s.delete(id);
      else s.add(id);
      return s;
    });

  const allFilteredSelected =
    processedLists.length > 0 && processedLists.every((l) => selected.has(l.id));
  const selectAllState: 'all' | 'some' | 'none' = allFilteredSelected
    ? 'all'
    : processedLists.some((l) => selected.has(l.id))
      ? 'some'
      : 'none';

  /** Select-all covers every list matching the search, not just visible rows. */
  const toggleAllFiltered = () =>
    setSelected((prev) => {
      const s = new Set(prev);
      if (allFilteredSelected) processedLists.forEach((l) => s.delete(l.id));
      else processedLists.forEach((l) => s.add(l.id));
      return s;
    });

  const resetPanel = () => {
    setNewName('');
    setNewViewMode('table');
    setNewMatchMode('all');
    setNewColumns(new Set(DEFAULT_COLUMNS));
    setConditions([{ id: '1', field: 'name', operator: 'contains', value: '' }]);
    setEditingListId(null);
  };

  const openCreate = () => {
    resetPanel();
    setPanelOpen(true);
  };

  const openEdit = (list: SmartListRow) => {
    setEditingListId(list.id);
    setNewName(list.name || '');
    const rules = parseJsonArray(list.filtersJson);
    setConditions(
      rules.length > 0
        ? rules.map((c: any, i: number) => ({
            id: String(c?.id || `cond-${i}`),
            field: String(c?.field || 'name'),
            operator: String(c?.operator || 'contains'),
            value: String(c?.value ?? ''),
          }))
        : [{ id: '1', field: 'name', operator: 'contains', value: '' }],
    );
    setNewMatchMode(list.matchMode === 'any' ? 'any' : 'all');
    setNewViewMode(
      list.viewMode === 'card' || list.viewMode === 'kanban' ? list.viewMode : 'table',
    );
    const cols = parseJsonArray(list.columnsJson).filter((c) => typeof c === 'string');
    setNewColumns(new Set(cols.length > 0 ? cols : DEFAULT_COLUMNS));
    setPanelOpen(true);
  };

  const addCondition = () =>
    setConditions((prev) => [
      ...prev,
      { id: Date.now().toString(), field: 'name', operator: 'contains', value: '' },
    ]);

  const removeCondition = (id: string) =>
    setConditions((prev) => prev.filter((c) => c.id !== id));

  const updateCondition = (id: string, key: keyof FilterCondition, val: string) =>
    setConditions((prev) => prev.map((c) => (c.id === id ? { ...c, [key]: val } : c)));

  const handleSubmit = async () => {
    if (!newName.trim()) return;
    const payload = {
      name: newName.trim(),
      filters: conditions.filter((c) => c.value.trim() !== '' || c.operator === 'is not empty'),
      matchMode: newMatchMode,
      viewMode: newViewMode,
      columns: Array.from(newColumns),
    };
    try {
      if (editingListId) await updateList.mutateAsync({ id: editingListId, payload });
      else await createList.mutateAsync(payload);
      resetPanel();
      setPanelOpen(false);
    } catch {
      toast('error', editingListId ? 'Could not save smart list' : 'Could not create smart list');
    }
  };

  const handleExport = () => {
    const rows = selected.size > 0 ? lists.filter((l) => selected.has(l.id)) : processedLists;
    if (rows.length === 0) return;
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [
      ['Name', 'Active filters', 'Contacts', 'Created', 'Author', 'View mode', 'Match mode'].join(','),
      ...rows.map((l) =>
        [
          esc(l.name),
          activeConditions(l).length,
          contactCount(l),
          esc(l.createdAt ? new Date(l.createdAt).toLocaleDateString() : ''),
          esc(l.author || ''),
          esc(l.viewMode || 'table'),
          esc(l.matchMode || 'all'),
        ].join(','),
      ),
    ].join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `stone_smart_lists_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast('success', 'Export complete', `Exported ${rows.length} smart list${rows.length === 1 ? '' : 's'} to CSV`);
  };

  const handleDelete = async () => {
    if (!pendingDelete || pendingDelete.length === 0) return;
    setDeleting(true);
    const results = await Promise.allSettled(pendingDelete.map((id) => deleteList.mutateAsync(id)));
    const failed = results.filter((r) => r.status === 'rejected').length;
    const done = pendingDelete.length - failed;
    setSelected((prev) => {
      const s = new Set(prev);
      pendingDelete.forEach((id) => s.delete(id));
      return s;
    });
    setPendingDelete(null);
    setDeleting(false);
    if (done > 0) toast('success', `Deleted ${done} smart list${done === 1 ? '' : 's'}`);
    if (failed > 0) toast('error', `Could not delete ${failed} smart list${failed === 1 ? '' : 's'}`);
  };

  const sortOptions: { label: string; key: SortKey; direction: 'asc' | 'desc' }[] = [
    { label: 'Name (A–Z)', key: 'name', direction: 'asc' },
    { label: 'Name (Z–A)', key: 'name', direction: 'desc' },
    { label: 'Newest first', key: 'createdAt', direction: 'desc' },
    { label: 'Oldest first', key: 'createdAt', direction: 'asc' },
  ];

  const menuGroups: MenuGroup[] = [
    {
      label: 'View',
      items: [
        {
          id: 'view-table',
          label: 'Table',
          icon: <Table2 className="w-4 h-4" aria-hidden />,
          checked: pageView === 'table',
          onSelect: () => setPageView('table'),
        },
        {
          id: 'view-cards',
          label: 'Cards',
          icon: <LayoutGrid className="w-4 h-4" aria-hidden />,
          checked: pageView === 'cards',
          onSelect: () => setPageView('cards'),
        },
      ],
    },
    {
      label: 'Filter and sort',
      items: [
        ...sortOptions.map((opt) => ({
          id: `sort-${opt.key}-${opt.direction}`,
          label: opt.label,
          icon: <ArrowUpDown className="w-4 h-4" aria-hidden />,
          checked: sort?.key === opt.key && sort.direction === opt.direction,
          onSelect: () => setSort({ key: opt.key, direction: opt.direction }),
        })),
        ...(sort ? [{ id: 'sort-clear', label: 'Clear sort', onSelect: () => setSort(null) }] : []),
      ],
    },
    {
      label: 'Data',
      items: [
        {
          id: 'export',
          label: selected.size > 0 ? 'Export selected' : 'Export',
          icon: <Download className="w-4 h-4" aria-hidden />,
          hint: selected.size > 0 ? `${selected.size}` : undefined,
          disabled: selected.size === 0 && processedLists.length === 0,
          onSelect: handleExport,
        },
        {
          id: 'select-all',
          label: allFilteredSelected ? 'Deselect all matching' : 'Select all matching',
          icon: <ListChecks className="w-4 h-4" aria-hidden />,
          hint: processedLists.length > 0 ? `${processedLists.length}` : undefined,
          disabled: processedLists.length === 0,
          onSelect: toggleAllFiltered,
        },
        {
          id: 'delete-selected',
          label: 'Delete selected',
          icon: <Trash2 className="w-4 h-4" aria-hidden />,
          hint: selected.size > 0 ? `${selected.size}` : undefined,
          danger: true,
          disabled: selected.size === 0,
          onSelect: () => setPendingDelete(Array.from(selected)),
        },
      ],
    },
    {
      label: 'Setup',
      items: [
        {
          id: 'manage-columns',
          label: 'Manage columns',
          icon: <Columns className="w-4 h-4" aria-hidden />,
          onSelect: () => setColumnsPanelOpen(true),
        },
      ],
    },
  ];

  const banner =
    selected.size > 0 ? (
      <div className="shrink-0 flex items-center gap-2 px-3 sm:px-4 py-2 border-b border-[var(--border)] bg-[var(--surface)] flex-wrap">
        <span className="text-body font-semibold text-[var(--text-main)] tabular-nums">
          {selected.size.toLocaleString()} selected
        </span>
        {!allFilteredSelected && processedLists.length > selected.size && (
          <Button variant="quiet" onClick={toggleAllFiltered}>
            Select all {processedLists.length.toLocaleString()} matching
          </Button>
        )}
        {allFilteredSelected && (
          <span className="text-caption text-[var(--text-muted)]">All matching smart lists selected</span>
        )}
        <Button variant="quiet" onClick={() => setSelected(new Set())}>
          Clear
        </Button>
        <span className="flex-1" />
        <Button variant="secondary" icon={<Download className="w-4 h-4" aria-hidden />} onClick={handleExport}>
          Export
        </Button>
        <Button
          variant="danger"
          icon={<Trash2 className="w-4 h-4" aria-hidden />}
          onClick={() => setPendingDelete(Array.from(selected))}
        >
          Delete
        </Button>
      </div>
    ) : undefined;

  const sortHeader = (key: SortKey) => ({
    sortable: true,
    sortDirection: sort?.key === key ? sort.direction : null,
    onSort: () =>
      setSort({ key, direction: sort?.key === key && sort.direction === 'desc' ? 'asc' : 'desc' }),
  });

  const rowActions = (list: SmartListRow) => (
    <span className="flex items-center justify-end gap-1">
      <Button
        variant="quiet"
        iconOnly
        aria-label={`Edit ${list.name}`}
        icon={<Edit2 className="w-4 h-4" aria-hidden />}
        onClick={(e) => {
          e.stopPropagation();
          openEdit(list);
        }}
      />
      <Button
        variant="quiet"
        iconOnly
        aria-label={`Delete ${list.name}`}
        icon={<Trash2 className="w-4 h-4" aria-hidden />}
        onClick={(e) => {
          e.stopPropagation();
          setPendingDelete([list.id]);
        }}
      />
    </span>
  );

  const columns: TableColumn<SmartListRow>[] = [
    {
      key: 'name',
      label: 'List Name',
      ...sortHeader('name'),
      render: (l) => (
        <Link
          to={`/crm/contacts?smartList=${l.id}`}
          onClick={(e) => e.stopPropagation()}
          className="font-medium text-[var(--text-main)] hover:underline whitespace-nowrap"
        >
          {l.name}
        </Link>
      ),
    },
    ...(visiblePageCols.has('filters')
      ? [
          {
            key: 'filters',
            label: 'Active Filters',
            hideBelow: 'md' as const,
            render: (l: SmartListRow) => {
              const count = activeConditions(l).length;
              const tags = tagValues(l);
              return (
                <span className="flex items-center gap-1.5 flex-wrap">
                  <span className="tabular-nums whitespace-nowrap">
                    {count} condition{count === 1 ? '' : 's'}
                  </span>
                  {tags.slice(0, 2).map((tag) => (
                    <Tag key={tag}>{tag}</Tag>
                  ))}
                  {tags.length > 2 && <Tag>{`+${tags.length - 2}`}</Tag>}
                </span>
              );
            },
          } as TableColumn<SmartListRow>,
        ]
      : []),
    ...(visiblePageCols.has('contacts')
      ? [
          {
            key: 'contacts',
            label: 'Contacts',
            render: (l: SmartListRow) => <span className="tabular-nums">{contactCount(l).toLocaleString()}</span>,
          } as TableColumn<SmartListRow>,
        ]
      : []),
    ...(visiblePageCols.has('created')
      ? [
          {
            key: 'created',
            label: 'Created',
            hideBelow: 'lg' as const,
            ...sortHeader('createdAt'),
            render: (l: SmartListRow) => (
              <span className="text-caption text-[var(--text-muted)] whitespace-nowrap">
                {l.createdAt ? new Date(l.createdAt).toLocaleDateString() : '—'}
              </span>
            ),
          } as TableColumn<SmartListRow>,
        ]
      : []),
    ...(visiblePageCols.has('author')
      ? [
          {
            key: 'author',
            label: 'Author',
            hideBelow: 'lg' as const,
            render: (l: SmartListRow) => <span className="whitespace-nowrap">{l.author || '—'}</span>,
          } as TableColumn<SmartListRow>,
        ]
      : []),
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (l) => rowActions(l),
    },
  ];

  const sentinel = (
    <div
      ref={sentinelRef}
      className="py-3 flex items-center justify-center gap-2 text-caption text-[var(--text-muted)]"
    >
      {hasMore ? (
        <>
          <Spinner /> Loading more…
        </>
      ) : processedLists.length > PAGE_SIZE ? (
        <span className="tabular-nums">Showing all {processedLists.length.toLocaleString()} smart lists</span>
      ) : null}
    </div>
  );

  return (
    <PageFrame
      count={
        <>
          {processedLists.length.toLocaleString()}
          <span className="hidden sm:inline"> smart list{processedLists.length === 1 ? '' : 's'}</span>
        </>
      }
      search={
        <SearchInput
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder="Search"
          ariaLabel="Search Smart Lists"
          className="w-[96px] sm:w-[220px]"
        />
      }
      mainAction={
        <Button variant="primary" icon={<Plus className="w-4 h-4" aria-hidden />} onClick={openCreate}>
          <span className="hidden sm:inline">Create Smart List</span>
          <span className="sm:hidden">Create</span>
        </Button>
      }
      menuGroups={menuGroups}
      banner={banner}
    >
      {isLoading ? (
        <SkeletonRows />
      ) : listsError ? (
        <ErrorState
          title="Couldn't load smart lists"
          description={listsErrorObj instanceof Error ? listsErrorObj.message : 'Request failed. Your smart lists are unchanged.'}
          onRetry={() => refetchLists()}
        />
      ) : lists.length === 0 ? (
        <EmptyState
          title="No smart lists"
          description="Create filtered segments of contacts that update dynamically in real time."
          action={
            <Button variant="primary" icon={<Plus className="w-4 h-4" aria-hidden />} onClick={openCreate}>
              Create Smart List
            </Button>
          }
        />
      ) : processedLists.length === 0 ? (
        <EmptyState
          title="No smart lists match your search."
          action={
            <Button variant="secondary" onClick={() => setSearchQuery('')}>
              Clear search
            </Button>
          }
        />
      ) : pageView === 'table' ? (
        <DataTable
          ariaLabel="Smart Lists"
          columns={columns}
          rows={visibleLists}
          rowKey={(l) => l.id}
          selectedIds={selected}
          onToggleRow={toggleSelect}
          onToggleAll={toggleAllFiltered}
          selectAllState={selectAllState}
          onRowClick={(l) => navigate(`/crm/contacts?smartList=${l.id}`)}
          rowContextMenu={(l) => [
            { id: 'open', label: 'Open in Contacts', hint: 'Enter', onSelect: () => navigate(`/crm/contacts?smartList=${l.id}`) },
            { id: 'select', label: selected.has(l.id) ? 'Deselect' : 'Select', checked: selected.has(l.id), onSelect: () => toggleSelect(l.id) },
          ]}
          footer={sentinel}
        />
      ) : (
        <div className="flex-1 overflow-auto min-h-0 p-3 sm:p-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 content-start">
            {visibleLists.map((l) => {
              const count = activeConditions(l).length;
              const tags = tagValues(l);
              return (
                <BoardCard
                  key={l.id}
                  title={l.name}
                  selected={selected.has(l.id)}
                  onClick={() => navigate(`/crm/contacts?smartList=${l.id}`)}
                  meta={
                    <span className="block">
                      <span className="tabular-nums">
                        {count} condition{count === 1 ? '' : 's'} · {contactCount(l).toLocaleString()} contacts
                        {l.createdAt ? ` · ${new Date(l.createdAt).toLocaleDateString()}` : ''}
                      </span>
                      {tags.length > 0 && (
                        <span className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                          {tags.slice(0, 3).map((tag) => (
                            <Tag key={tag}>{tag}</Tag>
                          ))}
                          {tags.length > 3 && <Tag>{`+${tags.length - 3}`}</Tag>}
                        </span>
                      )}
                    </span>
                  }
                  footer={
                    <>
                      <Checkbox
                        checked={selected.has(l.id)}
                        onChange={() => toggleSelect(l.id)}
                        ariaLabel={`Select ${l.name}`}
                      />
                      <span className="flex-1" />
                      {rowActions(l)}
                    </>
                  }
                />
              );
            })}
          </div>
          {sentinel}
        </div>
      )}

      {/* Manage columns (this page's table) */}
      <SidePanel open={columnsPanelOpen} title="Manage columns" onClose={() => setColumnsPanelOpen(false)}>
        <p className="text-body text-[var(--text-muted)] mb-3">Columns shown in table view.</p>
        <div>
          {PAGE_COLUMNS.map((col) => (
            <Button
              key={col.key}
              variant="quiet"
              aria-pressed={visiblePageCols.has(col.key)}
              onClick={() =>
                setVisiblePageCols((prev) => {
                  const s = new Set(prev);
                  if (s.has(col.key)) s.delete(col.key);
                  else s.add(col.key);
                  return s;
                })
              }
              className="w-full justify-between px-2.5 text-[var(--text-main)]"
            >
              <span>{col.label}</span>
              {visiblePageCols.has(col.key) ? (
                <Eye className="w-4 h-4" aria-hidden />
              ) : (
                <EyeOff className="w-4 h-4 text-[var(--text-muted)]" aria-hidden />
              )}
            </Button>
          ))}
        </div>
      </SidePanel>

      {/* Create / edit panel — conditions builder */}
      <SidePanel
        open={panelOpen}
        title={editingListId ? 'Edit Smart List' : 'Create Smart List'}
        width={420}
        onClose={() => setPanelOpen(false)}
        footer={
          <>
            <Button
              variant="quiet"
              onClick={() => {
                setPanelOpen(false);
                resetPanel();
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!newName.trim()}
              loading={createList.isPending || updateList.isPending}
              onClick={handleSubmit}
            >
              {editingListId ? 'Save changes' : 'Create List'}
            </Button>
          </>
        }
      >
        <div className="space-y-5">
          <p className="text-body text-[var(--text-muted)]">
            Filter contacts by real-time dynamic conditions.
          </p>

          <div>
            <Field label="List Name">
              <TextField
                type="text"
                placeholder="e.g. VIP Clients, Hot Leads Q4…"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </Field>

            {workspaceTags.length > 0 && !editingListId && (
              <div className="pt-3">
                <p className={sectionLabel}>Auto-populate from existing Tag</p>
                <div className="flex flex-wrap gap-1.5">
                  {workspaceTags.map((tag: any, idx: number) => {
                    const tagName = typeof tag === 'string' ? tag : String(tag?.name || '');
                    if (!tagName) return null;
                    const isSelected = conditions.some(
                      (c) =>
                        c.field === 'tags' &&
                        String(c?.value || '').trim().toLowerCase() === tagName.trim().toLowerCase(),
                    );
                    return (
                      <Tag
                        key={tag?.id || `${tagName}-${idx}`}
                        selected={isSelected}
                        onClick={() => {
                          setNewName(tagName);
                          setConditions([
                            { id: Date.now().toString(), field: 'tags', operator: 'contains', value: tagName },
                          ]);
                        }}
                      >
                        {tagName}
                      </Tag>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div>
            <p className={sectionLabel}>Match Mode</p>
            <div className="flex gap-2">
              {(['all', 'any'] as const).map((m) => (
                <Button
                  key={m}
                  variant={newMatchMode === m ? 'primary' : 'secondary'}
                  aria-pressed={newMatchMode === m}
                  icon={newMatchMode === m ? <Check className="w-4 h-4" aria-hidden /> : undefined}
                  onClick={() => setNewMatchMode(m)}
                  className="flex-1"
                >
                  {m === 'all' ? 'Match All' : 'Match Any'}
                </Button>
              ))}
            </div>
          </div>

          <div>
            <p className={sectionLabel}>Display View</p>
            <div className="grid grid-cols-3 gap-2">
              {VIEW_OPTIONS.map(({ value, label, Icon }) => (
                <Button
                  key={value}
                  variant={newViewMode === value ? 'primary' : 'secondary'}
                  aria-pressed={newViewMode === value}
                  icon={<Icon className="w-5 h-5" aria-hidden />}
                  onClick={() => setNewViewMode(value)}
                  className="h-auto flex-col gap-1.5 py-3"
                >
                  {label}
                </Button>
              ))}
            </div>
          </div>

          <div>
            <p className={sectionLabel}>Visible Columns</p>
            <div>
              {ALL_COLUMNS.map((col) => (
                <Button
                  key={col}
                  variant="quiet"
                  aria-pressed={newColumns.has(col)}
                  onClick={() =>
                    setNewColumns((prev) => {
                      const s = new Set(prev);
                      if (s.has(col)) s.delete(col);
                      else s.add(col);
                      return s;
                    })
                  }
                  className="w-full justify-between px-2.5 text-[var(--text-main)]"
                >
                  <span>{col}</span>
                  {newColumns.has(col) ? (
                    <Eye className="w-4 h-4" aria-hidden />
                  ) : (
                    <EyeOff className="w-4 h-4 text-[var(--text-muted)]" aria-hidden />
                  )}
                </Button>
              ))}
            </div>
          </div>

          <div>
            <p className={sectionLabel}>Filter Conditions</p>
            {conditions.length === 0 && (
              <div className="p-3 bg-[var(--surface-hover)] border border-[var(--border)] rounded-[var(--radius-panel)] text-center mb-3">
                <p className="text-body text-[var(--text-muted)]">
                  No conditions. Add one below to filter contacts.
                </p>
              </div>
            )}
            <datalist id="tag-suggestions">
              {workspaceTags.map((t: any, idx: number) => {
                const name = typeof t === 'string' ? t : String(t?.name || '');
                return name ? <option key={t?.id || `${name}-${idx}`} value={name} /> : null;
              })}
            </datalist>
            <div className="space-y-2 mb-3">
              {conditions.map((cond, idx) => (
                <div key={cond.id} className="flex items-center gap-1.5">
                  <span className="text-caption font-semibold text-[var(--text-muted)] w-8 text-right shrink-0">
                    {idx === 0 ? 'IF' : newMatchMode === 'all' ? 'AND' : 'OR'}
                  </span>
                  <div className="w-[104px] shrink-0">
                    <SelectField
                      aria-label="Condition field"
                      value={cond.field}
                      onChange={(e) => updateCondition(cond.id, 'field', e.target.value)}
                    >
                      {FIELDS.map((f) => (
                        <option key={f} value={f}>
                          {f.charAt(0).toUpperCase() + f.slice(1)}
                        </option>
                      ))}
                    </SelectField>
                  </div>
                  <div className="w-[104px] shrink-0">
                    <SelectField
                      aria-label="Condition operator"
                      value={cond.operator}
                      onChange={(e) => updateCondition(cond.id, 'operator', e.target.value)}
                    >
                      {OPERATORS.map((op) => (
                        <option key={op} value={op}>
                          {op.charAt(0).toUpperCase() + op.slice(1)}
                        </option>
                      ))}
                    </SelectField>
                  </div>
                  {cond.operator !== 'is not empty' && (
                    <div className="flex-1 min-w-0">
                      <TextField
                        type="text"
                        aria-label="Condition value"
                        placeholder={cond.field === 'tags' ? 'Tag name…' : 'Value…'}
                        list={cond.field === 'tags' ? 'tag-suggestions' : undefined}
                        value={cond.value || ''}
                        onChange={(e) => updateCondition(cond.id, 'value', e.target.value)}
                      />
                    </div>
                  )}
                  <Button
                    variant="quiet"
                    iconOnly
                    aria-label="Remove condition"
                    icon={<X className="w-4 h-4" aria-hidden />}
                    onClick={() => removeCondition(cond.id)}
                  />
                </div>
              ))}
            </div>
            <Button
              variant="secondary"
              icon={<Plus className="w-4 h-4" aria-hidden />}
              onClick={addCondition}
              className="w-full"
            >
              Add condition
            </Button>
          </div>

          {newName && conditions.some((c) => c.value || c.operator === 'is not empty') && (
            <div className="p-3.5 rounded-[var(--radius-panel)] bg-[var(--surface-hover)] border border-[var(--border)]">
              <p className="text-body font-semibold text-[var(--text-main)] mb-1">Preview mode</p>
              <p className="text-body text-[var(--text-muted)]">
                This list will securely capture and update any contacts where{' '}
                <strong className="text-[var(--text-main)]">{newMatchMode === 'all' ? 'all' : 'any'}</strong> of
                the {conditions.filter((c) => c.value || c.operator === 'is not empty').length} defined
                condition(s) are met.
              </p>
            </div>
          )}
        </div>
      </SidePanel>

      <ConfirmDialog
        open={pendingDelete !== null}
        title={
          pendingDelete && pendingDelete.length > 1
            ? `Delete ${pendingDelete.length} smart lists?`
            : 'Delete smart list?'
        }
        body="The list and its filter conditions are removed. Contacts in the list are not deleted."
        confirmLabel="Delete"
        danger
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </PageFrame>
  );
}
