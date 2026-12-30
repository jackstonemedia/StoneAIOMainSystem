import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Download,
  Eye,
  EyeOff,
  Filter,
  Globe,
  MapPin,
  Plus,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorState,
  Field,
  PageFrame,
  SearchInput,
  SelectField,
  SkeletonRows,
  Tag,
  TextAreaField,
  TextField,
  useToast,
  type MenuGroup,
  type TableColumn,
} from '../../components/shared';
import { SlideOverPanel } from '../../components/ui/SlideOverPanel';
import { apiFetch } from '../../lib/apiClient';

/**
 * Companies — migrated to the Contacts proof standard: shared PageFrame
 * with count only on the left (no assistant), Search / Add Company / Menu
 * on the right, no bottom bar or pagination (infinite scroll over a
 * growing slice), select-all covers every filtered company, shared
 * DataTable / Button / fields / Tag throughout.
 */

interface Company {
  id: string;
  name: string;
  website?: string;
  industry?: string;
  employees?: string;
  location?: string;
  description?: string;
  revenue?: string;
  logoUrl?: string;
  createdAt: string;
  updatedAt?: string;
}

const ALL_COLUMNS = ['Company Name', 'Website / Domain', 'Industry', 'Headquarters', 'Employees', 'Revenue', 'Description'];
const PAGE_SIZE = 50;

type Panel = 'filter' | 'manage' | 'new_company' | null;
type SortField = 'name' | 'createdAt' | 'industry' | 'location';

const emptyCompany = {
  name: '',
  website: '',
  industry: '',
  employees: '',
  location: '',
  description: '',
  revenue: '',
  logoUrl: '',
};

export default function Companies() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [searchQuery, setSearchQuery] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [visibleCols, setVisibleCols] = useState<Set<string>>(new Set(ALL_COLUMNS));
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // Slide-over panel state
  const [panelOpen, setPanelOpen] = useState<Panel>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);

  // Sorting & Filtering
  const [sortConfig, setSortConfig] = useState<{ field: SortField; direction: 'asc' | 'desc' } | null>(null);
  const [filters, setFilters] = useState<{ id: string; field: string; operator: string; value: string }[]>([]);
  const [filterMatchMode, setFilterMatchMode] = useState<'all' | 'any'>('all');

  // Custom Industries state
  const [customIndustries, setCustomIndustries] = useState<string[]>([
    'SaaS', 'E-commerce', 'Healthcare', 'Finance', 'Education', 'Real Estate',
    'Manufacturing', 'Consulting', 'Media & Entertainment', 'Retail', 'Logistics',
    'Legal', 'Cybersecurity', 'AI & Data', 'Other',
  ]);
  const [newIndustryInput, setNewIndustryInput] = useState('');
  const [showNewIndustryInput, setShowNewIndustryInput] = useState(false);

  // Form State
  const [newCompany, setNewCompany] = useState(emptyCompany);

  const { data: companies = [], isLoading, isError: companiesError, error: companiesErrorObj, refetch: refetchCompanies } = useQuery<Company[]>({
    queryKey: ['companies'],
    queryFn: async () => {
      const r = await apiFetch('/api/crm/companies');
      if (!r.ok) throw new Error('Request failed');
      return r.json();
    },
  });

  const createCompany = useMutation({
    mutationFn: async (data: typeof emptyCompany) => {
      const r = await apiFetch('/api/crm/companies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (!r.ok) {
        const text = await r.text();
        let msg = 'Failed to create company';
        try { msg = JSON.parse(text).error || msg; } catch { /* ignore — best-effort */ }
        throw new Error(msg);
      }
      return r.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['companies'] });
      setNewCompany(emptyCompany);
      setPanelOpen(null);
      toast('success', 'Company created successfully');
    },
    onError: (err: Error) => toast('error', err.message || 'Failed to create company'),
  });

  const deleteCompanyMutation = useMutation({
    mutationFn: async (id: string) => {
      const r = await apiFetch(`/api/crm/companies/${id}`, { method: 'DELETE' });
      if (!r.ok) throw new Error('Failed to delete company');
      return r.json();
    },
    onSuccess: (_data, id) => {
      qc.invalidateQueries({ queryKey: ['companies'] });
      setSelected((prev) => {
        const s = new Set(prev);
        s.delete(id);
        return s;
      });
      toast('success', 'Company removed');
    },
    onError: (err: Error) => toast('error', err.message || 'Failed to delete company'),
  });

  // Filter & Sort Logic
  const processedCompanies = useMemo(() => {
    let result = [...companies];

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(
        (c) =>
          (c.name || '').toLowerCase().includes(q) ||
          (c.industry || '').toLowerCase().includes(q) ||
          (c.location || '').toLowerCase().includes(q) ||
          (c.website || '').toLowerCase().includes(q),
      );
    }

    if (filters.length > 0) {
      result = result.filter((c) => {
        const matches = filters.map((f) => {
          if (!f.value && f.operator !== 'not_empty') return true;
          const val = String((c as unknown as Record<string, unknown>)[f.field] || '').toLowerCase();
          const target = f.value.toLowerCase().trim();
          if (f.operator === 'contains') return val.includes(target);
          if (f.operator === 'equals') return val === target;
          if (f.operator === 'starts_with') return val.startsWith(target);
          if (f.operator === 'not_empty') return val.trim().length > 0;
          return true;
        });
        return filterMatchMode === 'all' ? matches.every(Boolean) : matches.some(Boolean);
      });
    }

    if (sortConfig) {
      result.sort((a, b) => {
        if (sortConfig.field === 'createdAt') {
          const tA = new Date(a.createdAt || 0).getTime();
          const tB = new Date(b.createdAt || 0).getTime();
          return sortConfig.direction === 'asc' ? tA - tB : tB - tA;
        }
        const valA = String(a[sortConfig.field] || '').toLowerCase();
        const valB = String(b[sortConfig.field] || '').toLowerCase();
        return sortConfig.direction === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
      });
    }

    return result;
  }, [companies, searchQuery, filters, filterMatchMode, sortConfig]);

  // Infinite scroll: render a growing slice; reset when the view changes.
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [searchQuery, filters, filterMatchMode, sortConfig]);

  const visibleCompanies = processedCompanies.slice(0, visibleCount);
  const hasMore = visibleCount < processedCompanies.length;

  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((n) => Math.min(n + PAGE_SIZE, processedCompanies.length));
        }
      },
      { rootMargin: '400px' },
    );
    io.observe(el);
    return () => io.disconnect();
    // visibleCount dep re-arms the observer after each growth so a sentinel
    // still on screen (short list) keeps loading instead of stalling.
  }, [hasMore, visibleCount, processedCompanies.length]);

  const toggleSelect = (id: string) =>
    setSelected((prev) => {
      const s = new Set(prev);
      if (s.has(id)) s.delete(id);
      else s.add(id);
      return s;
    });

  // Select-all covers every filtered company, not only the rendered slice.
  const allFilteredSelected =
    processedCompanies.length > 0 && processedCompanies.every((c) => selected.has(c.id));
  const selectAllState: 'all' | 'some' | 'none' = allFilteredSelected
    ? 'all'
    : selected.size > 0
      ? 'some'
      : 'none';
  const selectAllFiltered = () =>
    setSelected((prev) => new Set([...prev, ...processedCompanies.map((c) => c.id)]));

  const handleExportCSV = () => {
    const rows = selected.size > 0 ? processedCompanies.filter((c) => selected.has(c.id)) : processedCompanies;
    const headers = ['Name', 'Website', 'Industry', 'Employees', 'Revenue', 'Location', 'Description'];
    const csvContent = [
      headers.join(','),
      ...rows.map(
        (c) =>
          `"${c.name || ''}","${c.website || ''}","${c.industry || ''}","${c.employees || ''}","${c.revenue || ''}","${c.location || ''}","${(c.description || '').replace(/"/g, '""')}"`,
      ),
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `stone_crm_companies_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast('success', 'Export Complete', `Exported ${rows.length} companies`);
  };

  const sortItems: { label: string; field: SortField; direction: 'asc' | 'desc' }[] = [
    { label: 'Name (A–Z)', field: 'name', direction: 'asc' },
    { label: 'Name (Z–A)', field: 'name', direction: 'desc' },
    { label: 'Newest first', field: 'createdAt', direction: 'desc' },
    { label: 'Oldest first', field: 'createdAt', direction: 'asc' },
    { label: 'Industry (A–Z)', field: 'industry', direction: 'asc' },
    { label: 'Location (A–Z)', field: 'location', direction: 'asc' },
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
          id: 'export',
          label: 'Export',
          icon: <Download className="w-4 h-4" aria-hidden />,
          disabled: processedCompanies.length === 0,
          onSelect: handleExportCSV,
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

  const sortHeader = (field: SortField) => ({
    sortable: true,
    sortDirection: sortConfig?.field === field ? sortConfig.direction : null,
    onSort: () =>
      setSortConfig({
        field,
        direction:
          sortConfig?.field === field ? (sortConfig.direction === 'asc' ? 'desc' : 'asc') : 'asc',
      }),
  });

  const dash = <span className="text-caption text-[var(--text-muted)]">—</span>;

  const columns: TableColumn<Company>[] = [
    ...(visibleCols.has('Company Name')
      ? [
          {
            key: 'name',
            label: 'Company Name',
            ...sortHeader('name'),
            render: (c: Company) => (
              <span className="font-medium whitespace-nowrap truncate max-w-[180px] sm:max-w-none block">{c.name}</span>
            ),
          } as TableColumn<Company>,
        ]
      : []),
    ...(visibleCols.has('Website / Domain')
      ? [
          {
            key: 'website',
            label: 'Website / Domain',
            hideBelow: 'md' as const,
            render: (c: Company) =>
              c.website ? (
                <a
                  href={c.website.startsWith('http') ? c.website : `https://${c.website}`}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="text-body font-medium text-[var(--text-main)] hover:underline flex items-center gap-1.5"
                >
                  <Globe className="w-3.5 h-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden />
                  <span className="truncate max-w-[160px]">{c.website.replace(/^https?:\/\//, '')}</span>
                </a>
              ) : (
                dash
              ),
          } as TableColumn<Company>,
        ]
      : []),
    ...(visibleCols.has('Industry')
      ? [
          {
            key: 'industry',
            label: 'Industry',
            hideBelow: 'sm' as const,
            ...sortHeader('industry'),
            render: (c: Company) => (c.industry ? <Tag>{c.industry}</Tag> : dash),
          } as TableColumn<Company>,
        ]
      : []),
    ...(visibleCols.has('Headquarters')
      ? [
          {
            key: 'location',
            label: 'Headquarters',
            hideBelow: 'lg' as const,
            ...sortHeader('location'),
            render: (c: Company) =>
              c.location ? (
                <span className="flex items-center gap-1.5 text-[var(--text-muted)] whitespace-nowrap">
                  <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden />
                  <span>{c.location}</span>
                </span>
              ) : (
                dash
              ),
          } as TableColumn<Company>,
        ]
      : []),
    ...(visibleCols.has('Employees')
      ? [
          {
            key: 'employees',
            label: 'Employees',
            hideBelow: 'md' as const,
            render: (c: Company) => (
              <span className="whitespace-nowrap tabular-nums">{c.employees || dash}</span>
            ),
          } as TableColumn<Company>,
        ]
      : []),
    ...(visibleCols.has('Revenue')
      ? [
          {
            key: 'revenue',
            label: 'Revenue',
            hideBelow: 'sm' as const,
            render: (c: Company) => (
              <span className="font-medium whitespace-nowrap tabular-nums">{c.revenue || dash}</span>
            ),
          } as TableColumn<Company>,
        ]
      : []),
    ...(visibleCols.has('Description')
      ? [
          {
            key: 'description',
            label: 'Description',
            hideBelow: 'lg' as const,
            render: (c: Company) => (
              <span className="block text-caption text-[var(--text-muted)] max-w-[200px] truncate">
                {c.description || '—'}
              </span>
            ),
          } as TableColumn<Company>,
        ]
      : []),
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (c: Company) => (
        <span className="flex items-center justify-end">
          <Button
            variant="quiet"
            iconOnly
            aria-label={`Delete ${c.name}`}
            title="Delete company"
            icon={<Trash2 className="w-4 h-4" aria-hidden />}
            onClick={(e) => {
              e.stopPropagation();
              setDeleteTarget({ id: c.id, name: c.name });
            }}
          />
        </span>
      ),
    },
  ];

  const banner =
    selected.size > 0 ? (
      <div className="shrink-0 flex items-center gap-2 px-3 sm:px-4 py-2 border-b border-[var(--border)] bg-[var(--surface)] flex-wrap">
        <span className="text-body font-semibold text-[var(--text-main)] tabular-nums">
          {selected.size.toLocaleString()} selected
        </span>
        {!allFilteredSelected && processedCompanies.length > 0 && (
          <Button variant="quiet" onClick={selectAllFiltered}>
            Select all {processedCompanies.length.toLocaleString()} matching
          </Button>
        )}
        {allFilteredSelected && (
          <span className="text-caption text-[var(--text-muted)]">All matching companies selected</span>
        )}
        <Button variant="quiet" onClick={() => setSelected(new Set())}>
          Clear
        </Button>
        <span className="flex-1" />
        <Button
          variant="secondary"
          icon={<Download className="w-4 h-4" aria-hidden />}
          onClick={handleExportCSV}
        >
          Export
        </Button>
      </div>
    ) : undefined;

  const panelTitle =
    panelOpen === 'filter'
      ? 'Advanced Company Filters'
      : panelOpen === 'manage'
        ? 'Manage fields'
        : 'Create New Company';

  const columnToggles = (
    <div>
      {ALL_COLUMNS.map((col) => (
        <Button
          key={col}
          variant="quiet"
          aria-pressed={visibleCols.has(col)}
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
    <PageFrame
      count={
        <>
          {processedCompanies.length.toLocaleString()}
          <span className="hidden sm:inline"> compan{processedCompanies.length === 1 ? 'y' : 'ies'}</span>
        </>
      }
      search={
        <SearchInput
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder="Search"
          ariaLabel="Search Companies"
          className="w-[96px] sm:w-[220px]"
        />
      }
      mainAction={
        <Button
          variant="primary"
          icon={<Plus className="w-4 h-4" aria-hidden />}
          onClick={() => setPanelOpen('new_company')}
        >
          <span className="hidden sm:inline">Add Company</span>
          <span className="sm:hidden">Add</span>
        </Button>
      }
      menuGroups={menuGroups}
      banner={banner}
    >
      {isLoading ? (
        <SkeletonRows />
      ) : companiesError ? (
        <ErrorState
          title="Couldn't load companies"
          description={companiesErrorObj instanceof Error ? companiesErrorObj.message : 'Request failed. Your companies are unchanged.'}
          onRetry={() => refetchCompanies()}
        />
      ) : processedCompanies.length === 0 ? (
        searchQuery ? (
          <EmptyState
            title="No companies match your search."
            action={
              <Button variant="secondary" onClick={() => setSearchQuery('')}>
                Clear search
              </Button>
            }
          />
        ) : filters.length > 0 ? (
          <EmptyState
            title="No companies in this view."
            action={
              <Button variant="secondary" onClick={() => setFilters([])}>
                Clear filters
              </Button>
            }
          />
        ) : (
          <EmptyState
            title="No companies"
            action={
              <Button
                variant="primary"
                icon={<Plus className="w-4 h-4" aria-hidden />}
                onClick={() => setPanelOpen('new_company')}
              >
                Add Company
              </Button>
            }
          />
        )
      ) : (
        <DataTable
          ariaLabel="Companies"
          columns={columns}
          rows={visibleCompanies}
          rowKey={(c) => c.id}
          selectedIds={selected}
          onToggleRow={toggleSelect}
          onToggleAll={() => (selected.size > 0 ? setSelected(new Set()) : selectAllFiltered())}
          selectAllState={selectAllState}
          onRowClick={(c) => navigate(`/crm/companies/${c.id}`)}
          rowContextMenu={(c) => [
            { id: 'open', label: 'Open company', hint: 'Enter', onSelect: () => navigate(`/crm/companies/${c.id}`) },
            { id: 'select', label: selected.has(c.id) ? 'Deselect' : 'Select', checked: selected.has(c.id), onSelect: () => toggleSelect(c.id) },
            { id: 'delete', label: 'Delete company', danger: true, onSelect: () => setDeleteTarget({ id: c.id, name: c.name }) },
          ]}
          footer={
            <div
              ref={sentinelRef}
              className="py-3 flex items-center justify-center text-caption text-[var(--text-muted)]"
            >
              {hasMore ? (
                <span className="tabular-nums">
                  Showing {visibleCompanies.length.toLocaleString()} of{' '}
                  {processedCompanies.length.toLocaleString()}
                </span>
              ) : processedCompanies.length > PAGE_SIZE ? (
                <span className="tabular-nums">
                  Showing all {processedCompanies.length.toLocaleString()} companies
                </span>
              ) : null}
            </div>
          }
        />
      )}

      <SlideOverPanel
        isOpen={panelOpen !== null}
        title={panelTitle}
        onClose={() => setPanelOpen(null)}
        footer={
          <>
            <Button variant="quiet" onClick={() => setPanelOpen(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={panelOpen === 'new_company' && createCompany.isPending}
              onClick={() => {
                if (panelOpen === 'new_company') {
                  if (!newCompany.name.trim()) {
                    toast('error', 'Company name is required');
                    return;
                  }
                  createCompany.mutate(newCompany);
                } else {
                  setPanelOpen(null);
                }
              }}
            >
              {panelOpen === 'new_company' ? 'Create Company' : 'Apply'}
            </Button>
          </>
        }
      >
        {panelOpen === 'new_company' && (
          <div className="space-y-4">
            <Field label="Company Name *">
              <TextField
                placeholder="e.g. Acme Corporation"
                value={newCompany.name}
                onChange={(e) => setNewCompany({ ...newCompany, name: e.target.value })}
              />
            </Field>

            <Field label="Website / Domain">
              <TextField
                placeholder="https://acme.com"
                value={newCompany.website}
                onChange={(e) => setNewCompany({ ...newCompany, website: e.target.value })}
              />
            </Field>

            <Field label="Headquarters / Location">
              <TextField
                placeholder="e.g. San Francisco, CA"
                value={newCompany.location}
                onChange={(e) => setNewCompany({ ...newCompany, location: e.target.value })}
              />
            </Field>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-caption font-medium text-[var(--text-muted)]">Industry</span>
                {!showNewIndustryInput && (
                  <Button variant="quiet" className="h-6 px-2" onClick={() => setShowNewIndustryInput(true)}>
                    + Custom Industry
                  </Button>
                )}
              </div>
              {showNewIndustryInput ? (
                <div className="flex items-center gap-2">
                  <TextField
                    placeholder="New industry name..."
                    aria-label="New industry name"
                    value={newIndustryInput}
                    onChange={(e) => setNewIndustryInput(e.target.value)}
                    className="flex-1 min-w-0"
                  />
                  <Button
                    variant="primary"
                    onClick={() => {
                      const trim = newIndustryInput.trim();
                      if (trim && !customIndustries.includes(trim)) {
                        setCustomIndustries([...customIndustries, trim]);
                        setNewCompany({ ...newCompany, industry: trim });
                      }
                      setNewIndustryInput('');
                      setShowNewIndustryInput(false);
                    }}
                  >
                    Add
                  </Button>
                  <Button
                    variant="quiet"
                    iconOnly
                    aria-label="Cancel custom industry"
                    icon={<X className="w-4 h-4" aria-hidden />}
                    onClick={() => setShowNewIndustryInput(false)}
                  />
                </div>
              ) : (
                <SelectField
                  aria-label="Industry"
                  value={newCompany.industry}
                  onChange={(e) => setNewCompany({ ...newCompany, industry: e.target.value })}
                >
                  <option value="">— Select Industry —</option>
                  {customIndustries.map((i) => (
                    <option key={i} value={i}>
                      {i}
                    </option>
                  ))}
                </SelectField>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3.5">
              <Field label="No. of Employees">
                <SelectField
                  value={newCompany.employees}
                  onChange={(e) => setNewCompany({ ...newCompany, employees: e.target.value })}
                >
                  <option value="">— Select Size —</option>
                  {['1–10', '11–50', '51–200', '201–500', '501–1,000', '1,000+'].map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </SelectField>
              </Field>

              <Field label="Annual Revenue">
                <SelectField
                  value={newCompany.revenue}
                  onChange={(e) => setNewCompany({ ...newCompany, revenue: e.target.value })}
                >
                  <option value="">— Select Revenue —</option>
                  {['< $1M', '$1M–$5M', '$5M–$20M', '$20M–$50M', '$50M+'].map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </SelectField>
              </Field>
            </div>

            <Field label="Description / About">
              <TextAreaField
                placeholder="Company mission, business model, or notes..."
                value={newCompany.description}
                onChange={(e) => setNewCompany({ ...newCompany, description: e.target.value })}
                className="min-h-[80px]"
              />
            </Field>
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
                    {m === 'all' ? 'Match All (AND)' : 'Match Any (OR)'}
                  </Button>
                ))}
              </div>
            </div>

            <div>
              <h3 className="text-caption font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)] mb-2">
                Filter conditions
              </h3>
              {filters.length === 0 && (
                <p className="text-body text-[var(--text-muted)] mb-3">
                  No conditions. Add one below to filter companies.
                </p>
              )}
              <div className="space-y-2 mb-3">
                {filters.map((f, i) => (
                  <div key={f.id} className="flex items-center gap-1.5">
                    <SelectField
                      aria-label="Filter field"
                      value={f.field}
                      onChange={(e) =>
                        setFilters((prev) =>
                          prev.map((x, idx) => (idx === i ? { ...x, field: e.target.value } : x)),
                        )
                      }
                      className="w-[104px]"
                    >
                      <option value="name">Name</option>
                      <option value="industry">Industry</option>
                      <option value="location">Location</option>
                      <option value="website">Website</option>
                      <option value="employees">Employees</option>
                      <option value="revenue">Revenue</option>
                    </SelectField>
                    <SelectField
                      aria-label="Filter operator"
                      value={f.operator}
                      onChange={(e) =>
                        setFilters((prev) =>
                          prev.map((x, idx) => (idx === i ? { ...x, operator: e.target.value } : x)),
                        )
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
                          setFilters((prev) =>
                            prev.map((x, idx) => (idx === i ? { ...x, value: e.target.value } : x)),
                          )
                        }
                        className="flex-1 min-w-0"
                      />
                    )}
                    <Button
                      variant="quiet"
                      iconOnly
                      aria-label="Remove condition"
                      className="h-7 w-7 shrink-0"
                      icon={<X className="w-3.5 h-3.5" aria-hidden />}
                      onClick={() => setFilters((prev) => prev.filter((_, idx) => idx !== i))}
                    />
                  </div>
                ))}
              </div>
              <Button
                variant="secondary"
                className="w-full"
                icon={<Plus className="w-4 h-4" aria-hidden />}
                onClick={() =>
                  setFilters((prev) => [
                    ...prev,
                    { id: Date.now().toString(), field: 'name', operator: 'contains', value: '' },
                  ])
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
          </div>
        )}

        {panelOpen === 'manage' && (
          <div>
            <p className="text-body text-[var(--text-muted)] mb-2">Choose which columns show in the table.</p>
            {columnToggles}
          </div>
        )}
      </SlideOverPanel>

      <ConfirmDialog
        open={deleteTarget !== null}
        danger
        title={deleteTarget ? `Delete ${deleteTarget.name}?` : 'Delete company?'}
        body="This cannot be undone. This company will be permanently removed from your workspace."
        confirmLabel="Delete company"
        loading={deleteCompanyMutation.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget) return;
          deleteCompanyMutation.mutate(deleteTarget.id);
          setDeleteTarget(null);
        }}
      />
    </PageFrame>
  );
}
