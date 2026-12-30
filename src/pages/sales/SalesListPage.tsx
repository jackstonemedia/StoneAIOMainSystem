import { useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowUpDown, Download, Plus, Settings } from 'lucide-react';
import {
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  PageFrame,
  SearchInput,
  SidePanel,
  SkeletonRows,
  Tag,
  useToast,
  type MenuGroup,
  type TableColumn,
} from '../../components/shared';
import { SalesCreatePanel } from './SalesCreatePanel';
import {
  KIND_META,
  fmtDate,
  fmtDateTime,
  money,
  salesRequest,
  statusLabel,
  stripeGateText,
  type SalesEnvelope,
  type SalesKind,
  type SalesRecord,
} from './salesShared';

/**
 * Sales list page (Estimates / Jobs / Invoices) on the Contacts standard:
 * PageFrame with count + real API totals left, status tabs, Search / Add /
 * Menu right, no AI header button, shared DataTable with translucent
 * vibrant status pills, infinite scroll, select-all = all matching,
 * minimal empty state. Row opens the record side panel with line items
 * and every action the API supports; create/edit share one panel with
 * the line-item editor. Stripe pay links only ever show when routing is
 * ready (charges + payouts enabled) — see stripeGateText.
 */

const PAGE_SIZE = 50;

/** Translucent vibrant status pill — shared Tag, deterministic per status. */
function StatusPill({ status }: { status: string }) {
  return <Tag>{statusLabel(status)}</Tag>;
}

type SortKey = 'createdAt' | 'title' | 'totalCents' | 'date';

const SORTS: Record<SalesKind, Array<{ id: string; label: string; sort: string; direction: 'asc' | 'desc' }>> = {
  estimates: [
    { id: 'new', label: 'Newest first', sort: 'createdAt', direction: 'desc' },
    { id: 'old', label: 'Oldest first', sort: 'createdAt', direction: 'asc' },
    { id: 'amt-desc', label: 'Amount (high to low)', sort: 'totalCents', direction: 'desc' },
    { id: 'amt-asc', label: 'Amount (low to high)', sort: 'totalCents', direction: 'asc' },
    { id: 'exp', label: 'Expiry (soonest)', sort: 'expiresAt', direction: 'asc' },
    { id: 'title', label: 'Title (A–Z)', sort: 'title', direction: 'asc' },
  ],
  jobs: [
    { id: 'new', label: 'Newest first', sort: 'createdAt', direction: 'desc' },
    { id: 'old', label: 'Oldest first', sort: 'createdAt', direction: 'asc' },
    { id: 'sched', label: 'Scheduled (soonest)', sort: 'scheduledStart', direction: 'asc' },
    { id: 'title', label: 'Title (A–Z)', sort: 'title', direction: 'asc' },
  ],
  invoices: [
    { id: 'new', label: 'Newest first', sort: 'createdAt', direction: 'desc' },
    { id: 'old', label: 'Oldest first', sort: 'createdAt', direction: 'asc' },
    { id: 'amt-desc', label: 'Amount (high to low)', sort: 'totalCents', direction: 'desc' },
    { id: 'amt-asc', label: 'Amount (low to high)', sort: 'totalCents', direction: 'asc' },
    { id: 'due', label: 'Due date (soonest)', sort: 'dueDate', direction: 'asc' },
    { id: 'title', label: 'Title (A–Z)', sort: 'title', direction: 'asc' },
  ],
};

export default function SalesListPage({ kind }: { kind: SalesKind }) {
  const meta = KIND_META[kind];
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [status, setStatus] = useState('all');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [sortId, setSortId] = useState('new');
  const sort = SORTS[kind].find((s) => s.id === sortId) ?? SORTS[kind][0];
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectingAll, setSelectingAll] = useState(false);
  const [detail, setDetail] = useState<SalesRecord | null>(null);
  const [createOpen, setCreateOpen] = useState(searchParams.get('new') === '1');
  const [editing, setEditing] = useState<SalesRecord | null>(null);
  const [confirmState, setConfirmState] = useState<{ title: string; body: string; label: string; run: () => void } | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim()), 250);
    return () => clearTimeout(t);
  }, [searchInput]);
  useEffect(() => {
    setSelected(new Set());
  }, [kind, status, search]);

  const listUrl = (page: number, limit: number) => {
    const q = new URLSearchParams({
      envelope: '1',
      page: String(page),
      limit: String(limit),
      sort: sort.sort,
      direction: sort.direction,
    });
    if (status !== 'all') q.set('status', status);
    if (search) q.set('search', search);
    return `/api/customer-workflows/${kind}?${q.toString()}`;
  };

  const query = useInfiniteQuery({
    queryKey: ['sales', kind, status, search, sortId],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => salesRequest(listUrl(pageParam, PAGE_SIZE)) as Promise<SalesEnvelope>,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
  });

  const rows = useMemo(() => query.data?.pages.flatMap((p) => p.items) ?? [], [query.data]);
  const total = query.data?.pages[0]?.total ?? 0;
  const totals = query.data?.pages[0]?.totals ?? {};
  const currencies = (totals.currencies as string[] | undefined) ?? ['USD'];
  const currency = currencies[0] ?? 'USD';

  // Keep the open detail panel in sync after mutations refetch the list.
  useEffect(() => {
    if (detail) {
      const fresh = rows.find((r) => r.id === detail.id);
      if (fresh && fresh !== detail) setDetail(fresh);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);

  const sentinelRef = useRef<HTMLDivElement>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasNextPage || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !isFetchingNextPage) fetchNextPage();
      },
      { rootMargin: '400px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, rows.length]);

  const fetchAllMatching = async (): Promise<SalesRecord[]> => {
    const all: SalesRecord[] = [];
    let page = 1;
    for (;;) {
      const env = (await salesRequest(listUrl(page, 200))) as SalesEnvelope;
      all.push(...env.items);
      if (page >= env.totalPages) break;
      page += 1;
    }
    return all;
  };

  const selectAllMatching = async () => {
    setSelectingAll(true);
    try {
      const all = await fetchAllMatching();
      setSelected(new Set(all.map((r) => r.id)));
    } catch (e) {
      toast('error', 'Could not select all', e instanceof Error ? e.message : undefined);
    } finally {
      setSelectingAll(false);
    }
  };

  const exportCsv = async () => {
    try {
      const all = await fetchAllMatching();
      const chosen = selected.size > 0 ? all.filter((r) => selected.has(r.id)) : all;
      if (!chosen.length) {
        toast('error', 'Nothing to export');
        return;
      }
      const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const lines = [
        ['Title', 'Customer', 'Status', 'Total', 'Currency', 'Date', 'Created'].join(','),
        ...chosen.map((r) =>
          [
            esc(r.title),
            esc(r.customerName ?? ''),
            esc(statusLabel(r.displayStatus ?? r.status)),
            r.totalCents != null ? (r.totalCents / 100).toFixed(2) : '',
            esc(r.currency ?? ''),
            esc(r.dueDate ?? r.expiresAt ?? r.scheduledStart ?? ''),
            esc(r.createdAt),
          ].join(','),
        ),
      ];
      const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `stone-${kind}-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast('success', `Exported ${chosen.length} ${meta.plural}`);
    } catch (e) {
      toast('error', 'Export failed', e instanceof Error ? e.message : undefined);
    }
  };

  const act = useMutation({
    mutationFn: async (input: { url: string; method?: string; body?: unknown; done: string }) => {
      const data = await salesRequest(input.url, {
        method: input.method ?? 'POST',
        body: input.body ? JSON.stringify(input.body) : undefined,
      });
      return { data, done: input.done };
    },
    onSuccess: ({ data, done }) => {
      qc.invalidateQueries({ queryKey: ['sales'] });
      qc.invalidateQueries({ queryKey: ['customer-workflows'] });
      toast('success', done, data?.warning ? String(data.warning) : undefined);
    },
    onError: (e: Error) => toast('error', e.message),
  });
  const busy = act.isPending;

  const totalsText =
    kind === 'estimates'
      ? `${money(totals.awaitingCents as number, currency)} awaiting decision${currencies.length > 1 ? ' · mixed currencies' : ''}`
      : kind === 'invoices'
        ? `${money(totals.outstandingCents as number, currency)} outstanding · ${money(totals.overdueCents as number, currency)} overdue${currencies.length > 1 ? ' · mixed currencies' : ''}`
        : `${(totals.byStatus as Record<string, number> | undefined)?.scheduled ?? 0} scheduled · ${(totals.byStatus as Record<string, number> | undefined)?.in_progress ?? 0} in progress`;

  const menuGroups: MenuGroup[] = [
    {
      label: 'Filter and sort',
      items: SORTS[kind].map((s) => ({
        id: `sort-${s.id}`,
        label: s.label,
        icon: <ArrowUpDown className="w-4 h-4" aria-hidden />,
        checked: sortId === s.id,
        onSelect: () => setSortId(s.id),
      })),
    },
    {
      label: 'Data',
      items: [
        {
          id: 'export',
          label: selected.size > 0 ? `Export ${selected.size} selected (CSV)` : 'Export all matching (CSV)',
          icon: <Download className="w-4 h-4" aria-hidden />,
          disabled: total === 0,
          onSelect: exportCsv,
        },
      ],
    },
    {
      label: 'Setup',
      items: [
        {
          id: 'stripe',
          label: 'Stripe payouts',
          icon: <Settings className="w-4 h-4" aria-hidden />,
          onSelect: () => navigate('/settings?tab=integrations'),
        },
        {
          id: 'new-estimate',
          label: 'New estimate',
          icon: <Plus className="w-4 h-4" aria-hidden />,
          onSelect: () => navigate('/sales/estimates?new=1'),
        },
        {
          id: 'new-job',
          label: 'New job',
          icon: <Plus className="w-4 h-4" aria-hidden />,
          onSelect: () => navigate('/sales/jobs?new=1'),
        },
        {
          id: 'new-invoice',
          label: 'New invoice',
          icon: <Plus className="w-4 h-4" aria-hidden />,
          onSelect: () => navigate('/sales/invoices?new=1'),
        },
      ],
    },
  ];

  const sortToggle = (key: SortKey) => () => {
    const map: Record<string, string> = {
      title: 'title',
      totalCents: sortId === 'amt-desc' ? 'amt-asc' : 'amt-desc',
      date: kind === 'estimates' ? 'exp' : kind === 'invoices' ? 'due' : 'sched',
      createdAt: sortId === 'new' ? 'old' : 'new',
    };
    setSortId(map[key]);
  };
  const sortDirFor = (key: SortKey): 'asc' | 'desc' | null => {
    if (key === 'title') return sortId === 'title' ? 'asc' : null;
    if (key === 'totalCents') return sortId === 'amt-desc' ? 'desc' : sortId === 'amt-asc' ? 'asc' : null;
    if (key === 'date') return ['exp', 'due', 'sched'].includes(sortId) ? 'asc' : null;
    return sortId === 'new' ? 'desc' : sortId === 'old' ? 'asc' : null;
  };

  const dateLabel = kind === 'estimates' ? 'Expires' : kind === 'invoices' ? 'Due' : 'Scheduled';
  const columns: TableColumn<SalesRecord>[] = [
    {
      key: 'title',
      label: meta.singular[0].toUpperCase() + meta.singular.slice(1),
      sortable: true,
      sortDirection: sortDirFor('title'),
      onSort: sortToggle('title'),
      render: (r) => (
        <span className="block min-w-0 max-w-[148px] sm:max-w-[320px] lg:max-w-none">
          <span className="block font-medium truncate">{r.title}</span>
          <span className="block text-caption text-[var(--text-muted)] truncate md:hidden">
            {r.customerName ?? 'No customer'}
          </span>
        </span>
      ),
    },
    {
      key: 'customer',
      label: 'Customer',
      hideBelow: 'md',
      render: (r) => r.customerName ?? <span className="text-[var(--text-muted)]">No customer</span>,
    },
    {
      key: 'status',
      label: 'Status',
      render: (r) => <StatusPill status={r.displayStatus ?? r.status} />,
    },
    ...(kind === 'jobs'
      ? [
          {
            key: 'tasks',
            label: 'Tasks',
            hideBelow: 'sm' as const,
            render: (r: SalesRecord) =>
              r.tasks?.length
                ? `${r.tasks.filter((t) => t.status === 'completed').length}/${r.tasks.length} done`
                : '—',
          },
        ]
      : [
          {
            key: 'amount',
            label: 'Amount',
            align: 'right' as const,
            sortable: true,
            sortDirection: sortDirFor('totalCents'),
            onSort: sortToggle('totalCents'),
            render: (r: SalesRecord) => (
              <span className="tabular-nums font-medium whitespace-nowrap">{money(r.totalCents, r.currency)}</span>
            ),
          },
        ]),
    {
      key: 'date',
      label: dateLabel,
      hideBelow: 'lg',
      sortable: true,
      sortDirection: sortDirFor('date'),
      onSort: sortToggle('date'),
      render: (r) => (
        <span className="text-[var(--text-muted)] tabular-nums">
          {kind === 'jobs' ? fmtDateTime(r.scheduledStart) : fmtDate(kind === 'estimates' ? r.expiresAt : r.dueDate)}
        </span>
      ),
    },
    {
      key: 'created',
      label: 'Created',
      hideBelow: 'lg',
      sortable: true,
      sortDirection: sortDirFor('createdAt'),
      onSort: sortToggle('createdAt'),
      render: (r) => <span className="text-[var(--text-muted)] tabular-nums">{fmtDate(r.createdAt)}</span>,
    },
  ];

  const allMatchingSelected = total > 0 && selected.size >= total;
  const closeCreate = () => {
    setCreateOpen(false);
    setEditing(null);
    if (searchParams.get('new')) {
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
  };

  return (
    <PageFrame
      tabs={meta.statuses}
      activeTab={status}
      onTabChange={setStatus}
      count={`${total.toLocaleString()} ${total === 1 ? meta.singular : meta.plural}`}
      totals={totalsText}
      search={
        <SearchInput
          value={searchInput}
          onChange={setSearchInput}
          placeholder={`Search ${meta.plural}`}
          className="w-[92px] sm:w-56"
        />
      }
      mainAction={
        <Button
          variant="primary"
          icon={<Plus className="w-4 h-4" aria-hidden />}
          aria-label={meta.addLabel}
          onClick={() => {
            setEditing(null);
            setCreateOpen(true);
          }}
        >
          <span className="hidden sm:inline">{meta.addLabel}</span>
        </Button>
      }
      menuGroups={menuGroups}
      banner={
        selected.size > 0 ? (
          <div className="shrink-0 flex items-center gap-2 px-3 sm:px-4 py-2 bg-[var(--sidebar-bg)] border-b border-[var(--border)]">
            <span className="text-caption text-[var(--text-muted)] tabular-nums">
              {selected.size.toLocaleString()} selected
            </span>
            <Button variant="quiet" onClick={exportCsv}>Export CSV</Button>
            <Button variant="quiet" onClick={() => setSelected(new Set())}>Clear</Button>
          </div>
        ) : undefined
      }
    >
      {query.isLoading ? (
        <SkeletonRows />
      ) : query.isError ? (
        <EmptyState
          title={`Could not load ${meta.plural}`}
          description={query.error instanceof Error ? query.error.message : undefined}
          action={<Button variant="primary" onClick={() => query.refetch()}>Try again</Button>}
        />
      ) : rows.length === 0 ? (
        <EmptyState
          title={search || status !== 'all' ? `No ${meta.plural} match` : `No ${meta.plural} yet`}
          description={
            search || status !== 'all'
              ? 'Try a different search or status.'
              : kind === 'jobs'
                ? 'Jobs track work for a customer — no deal needed.'
                : `${meta.plural[0].toUpperCase()}${meta.plural.slice(1)} work with or without a deal.`
          }
          action={
            search || status !== 'all' ? (
              <Button
                variant="primary"
                onClick={() => {
                  setSearchInput('');
                  setStatus('all');
                }}
              >
                Clear filters
              </Button>
            ) : (
              <Button
                variant="primary"
                icon={<Plus className="w-4 h-4" aria-hidden />}
                onClick={() => setCreateOpen(true)}
              >
                {meta.addLabel}
              </Button>
            )
          }
        />
      ) : (
        <DataTable
          ariaLabel={meta.plural}
          columns={columns}
          rows={rows}
          rowKey={(r) => r.id}
          selectedIds={selected}
          onToggleRow={(id) =>
            setSelected((prev) => {
              const next = new Set(prev);
              if (next.has(id)) next.delete(id);
              else next.add(id);
              return next;
            })
          }
          onToggleAll={() => (selected.size > 0 ? setSelected(new Set()) : void selectAllMatching())}
          selectAllState={allMatchingSelected ? 'all' : selected.size > 0 ? 'some' : 'none'}
          onRowClick={setDetail}
          footer={
            <div ref={sentinelRef} className="py-3 text-center text-caption text-[var(--text-muted)]">
              {selectingAll
                ? 'Selecting all matching…'
                : query.isFetchingNextPage
                  ? 'Loading more…'
                  : query.hasNextPage
                    ? ''
                    : rows.length > PAGE_SIZE
                      ? `All ${total.toLocaleString()} ${meta.plural} loaded`
                      : ''}
            </div>
          }
        />
      )}

      {(createOpen || editing) && (
        <SalesCreatePanel
          key={editing?.id ?? `new-${kind}`}
          kind={kind}
          open
          editing={editing}
          prefill={{
            contactId: searchParams.get('contactId'),
            companyId: searchParams.get('companyId'),
            dealId: searchParams.get('dealId'),
          }}
          onClose={closeCreate}
          onSaved={(record) => setDetail(record)}
        />
      )}

      {detail && (
        <SalesDetailPanel
          kind={kind}
          record={detail}
          busy={busy}
          onClose={() => setDetail(null)}
          onEdit={() => {
            setEditing(detail);
            setDetail(null);
          }}
          act={act.mutate}
          askConfirm={setConfirmState}
          navigate={navigate}
        />
      )}

      {confirmState && (
        <ConfirmDialog
          open
          title={confirmState.title}
          body={confirmState.body}
          confirmLabel={confirmState.label}
          danger
          loading={busy}
          onCancel={() => setConfirmState(null)}
          onConfirm={() => {
            confirmState.run();
            setConfirmState(null);
          }}
        />
      )}
    </PageFrame>
  );
}

function SalesDetailPanel({
  kind,
  record,
  busy,
  onClose,
  onEdit,
  act,
  askConfirm,
  navigate,
}: {
  kind: SalesKind;
  record: SalesRecord;
  busy: boolean;
  onClose: () => void;
  onEdit: () => void;
  act: (input: { url: string; method?: string; body?: unknown; done: string }) => void;
  askConfirm: (c: { title: string; body: string; label: string; run: () => void }) => void;
  navigate: (path: string) => void;
}) {
  const meta = KIND_META[kind];
  const status = record.displayStatus ?? record.status;
  const gate = kind === 'invoices' ? stripeGateText(record) : null;
  const payLink =
    kind === 'invoices' && record.paymentRouting === 'ready' && record.hostedInvoiceUrl && record.status !== 'paid'
      ? record.hostedInvoiceUrl
      : null;

  const duplicate = () => {
    if (kind === 'jobs') {
      act({
        url: '/api/customer-workflows/jobs',
        body: {
          title: `${record.title} (copy)`,
          contactId: record.contactId ?? null,
          companyId: record.companyId ?? null,
          dealId: record.dealId ?? null,
          notes: record.notes ?? null,
        },
        done: 'Job duplicated.',
      });
      return;
    }
    act({
      url: `/api/customer-workflows/${kind}`,
      body: {
        title: `${record.title} (copy)`,
        contactId: record.contactId ?? null,
        companyId: record.companyId ?? null,
        dealId: record.dealId ?? null,
        notes: record.notes ?? null,
        taxRateBps: record.taxRateBps ?? 0,
        lineItems: (record.lineItems ?? []).map((l) => ({
          name: l.name,
          quantity: l.quantity,
          unitPriceCents: l.unitPriceCents,
        })),
      },
      done: `Draft ${meta.singular} duplicated.`,
    });
  };

  return (
    <SidePanel open title={record.title} onClose={onClose} width={440}>
      <div className="space-y-5">
        <div className="flex items-center gap-2 flex-wrap">
          <StatusPill status={status} />
          {record.totalCents != null && (
            <span className="text-body-lg font-semibold text-[var(--text-main)] tabular-nums">
              {money(record.totalCents, record.currency)}
            </span>
          )}
        </div>

        <dl className="space-y-2 text-body">
          <div className="flex justify-between gap-3">
            <dt className="text-[var(--text-muted)]">Customer</dt>
            <dd className="text-[var(--text-main)] text-right">{record.customerName ?? 'No customer'}</dd>
          </div>
          {record.dealTitle && (
            <div className="flex justify-between gap-3">
              <dt className="text-[var(--text-muted)]">Deal</dt>
              <dd className="text-[var(--text-main)] text-right">{record.dealTitle}</dd>
            </div>
          )}
          {kind === 'estimates' && (
            <div className="flex justify-between gap-3">
              <dt className="text-[var(--text-muted)]">Expires</dt>
              <dd className="text-[var(--text-main)] tabular-nums">{fmtDate(record.expiresAt)}</dd>
            </div>
          )}
          {kind === 'invoices' && (
            <div className="flex justify-between gap-3">
              <dt className="text-[var(--text-muted)]">Due</dt>
              <dd className="text-[var(--text-main)] tabular-nums">{fmtDate(record.dueDate)}</dd>
            </div>
          )}
          {kind === 'jobs' && (
            <div className="flex justify-between gap-3">
              <dt className="text-[var(--text-muted)]">Scheduled</dt>
              <dd className="text-[var(--text-main)] tabular-nums">{fmtDateTime(record.scheduledStart)}</dd>
            </div>
          )}
          <div className="flex justify-between gap-3">
            <dt className="text-[var(--text-muted)]">Created</dt>
            <dd className="text-[var(--text-main)] tabular-nums">{fmtDate(record.createdAt)}</dd>
          </div>
          {record.paidAt && (
            <div className="flex justify-between gap-3">
              <dt className="text-[var(--text-muted)]">Paid</dt>
              <dd className="text-[var(--text-main)] tabular-nums">{fmtDate(record.paidAt)}</dd>
            </div>
          )}
        </dl>

        {record.lineItems && record.lineItems.length > 0 && (
          <div>
            <p className="mb-2 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">Line items</p>
            <div className="space-y-1.5 text-body tabular-nums">
              {record.lineItems.map((l, i) => (
                <p key={i} className="flex justify-between gap-3">
                  <span className="text-[var(--text-main)] min-w-0 truncate">
                    {l.name} <span className="text-[var(--text-muted)]">× {l.quantity}</span>
                  </span>
                  <span className="text-[var(--text-main)] shrink-0">{money(l.subtotalCents, record.currency)}</span>
                </p>
              ))}
              {!!record.taxCents && (
                <p className="flex justify-between gap-3 text-[var(--text-muted)]">
                  <span>Tax</span>
                  <span>{money(record.taxCents, record.currency)}</span>
                </p>
              )}
              <p className="flex justify-between gap-3 font-semibold text-[var(--text-main)]">
                <span>Total</span>
                <span>{money(record.totalCents, record.currency)}</span>
              </p>
            </div>
          </div>
        )}

        {kind === 'jobs' && record.tasks && record.tasks.length > 0 && (
          <div>
            <p className="mb-2 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">Tasks</p>
            <div className="space-y-1.5 text-body">
              {record.tasks.map((t) => (
                <p key={t.id} className="flex justify-between gap-3">
                  <span className="text-[var(--text-main)] truncate">{t.title}</span>
                  <StatusPill status={t.status} />
                </p>
              ))}
            </div>
          </div>
        )}

        {record.notes && <p className="text-body text-[var(--text-muted)] whitespace-pre-wrap">{record.notes}</p>}

        {gate && (
          <div className="rounded-[var(--radius-panel)] bg-[var(--surface-hover)] px-3.5 py-3 space-y-2">
            <p className="text-body text-[var(--text-main)]">{gate}</p>
            {record.paymentRouting !== 'ready' && (
              <Button variant="quiet" onClick={() => navigate('/settings?tab=integrations')}>
                Open Stripe payout setup
              </Button>
            )}
            {payLink && (
              <Button variant="quiet" onClick={() => window.open(payLink, '_blank', 'noopener,noreferrer')}>
                Open Stripe pay page
              </Button>
            )}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {(kind === 'jobs' || record.status === 'draft') && (
            <Button variant="primary" disabled={busy} onClick={onEdit}>Edit</Button>
          )}
          {kind === 'estimates' && (record.status === 'draft' || record.status === 'sent') && (
            <Button
              variant="primary"
              disabled={busy}
              onClick={() =>
                act({
                  url: `/api/customer-workflows/estimates/${record.id}/send`,
                  done: 'Estimate emailed via Gmail with an approval link.',
                })
              }
            >
              {record.status === 'sent' ? 'Resend for approval' : 'Send for approval'}
            </Button>
          )}
          {kind === 'estimates' && record.status === 'approved' && (
            <Button
              variant="primary"
              disabled={busy}
              onClick={() =>
                act({ url: '/api/customer-workflows/invoices', body: { estimateId: record.id }, done: 'Invoice created from the approved estimate.' })
              }
            >
              Create invoice
            </Button>
          )}
          {kind === 'estimates' && record.status !== 'declined' && (
            <Button
              variant="quiet"
              disabled={busy}
              onClick={() =>
                act({
                  url: '/api/customer-workflows/jobs',
                  body: {
                    title: record.title.replace(/^Estimate\s*[—-]\s*/i, ''),
                    estimateId: record.id,
                    contactId: record.contactId ?? null,
                    companyId: record.companyId ?? null,
                    dealId: record.dealId ?? null,
                  },
                  done: 'Job created from this estimate.',
                })
              }
            >
              Create job
            </Button>
          )}
          {kind === 'jobs' && record.status === 'scheduled' && (
            <Button
              variant="primary"
              disabled={busy}
              onClick={() =>
                act({ url: `/api/customer-workflows/jobs/${record.id}/status`, method: 'PATCH', body: { status: 'in_progress' }, done: 'Job started.' })
              }
            >
              Start job
            </Button>
          )}
          {kind === 'jobs' && (record.status === 'scheduled' || record.status === 'in_progress') && (
            <>
              <Button
                variant="primary"
                disabled={busy}
                onClick={() =>
                  act({ url: `/api/customer-workflows/jobs/${record.id}/status`, method: 'PATCH', body: { status: 'completed' }, done: 'Job completed.' })
                }
              >
                Complete
              </Button>
              <Button
                variant="quiet"
                disabled={busy}
                onClick={() =>
                  act({ url: `/api/customer-workflows/jobs/${record.id}/tasks`, body: { title: `Follow up: ${record.title}` }, done: 'Task added to the job.' })
                }
              >
                Add task
              </Button>
              <Button
                variant="quiet"
                disabled={busy}
                onClick={() =>
                  act({ url: '/api/customer-workflows/invoices', body: { jobId: record.id }, done: 'Invoice created for this job.' })
                }
              >
                Invoice job
              </Button>
              <Button
                variant="quiet"
                disabled={busy}
                onClick={() =>
                  askConfirm({
                    title: 'Cancel this job?',
                    body: 'The job stays on record as cancelled and can be rescheduled later.',
                    label: 'Cancel job',
                    run: () =>
                      act({ url: `/api/customer-workflows/jobs/${record.id}/status`, method: 'PATCH', body: { status: 'cancelled' }, done: 'Job cancelled.' }),
                  })
                }
              >
                Cancel job
              </Button>
            </>
          )}
          {kind === 'jobs' && record.status === 'cancelled' && (
            <Button
              variant="primary"
              disabled={busy}
              onClick={() =>
                act({ url: `/api/customer-workflows/jobs/${record.id}/status`, method: 'PATCH', body: { status: 'scheduled' }, done: 'Job rescheduled.' })
              }
            >
              Reschedule
            </Button>
          )}
          {kind === 'invoices' && (record.status === 'draft' || record.status === 'sent' || record.status === 'failed') && (
            <>
              <Button
                variant="primary"
                disabled={busy}
                onClick={() =>
                  act({ url: `/api/customer-workflows/invoices/${record.id}/send`, done: 'Invoice emailed via Gmail.' })
                }
              >
                {record.status === 'draft' ? 'Send invoice' : 'Resend invoice'}
              </Button>
              <Button
                variant="quiet"
                disabled={busy}
                onClick={() =>
                  act({ url: `/api/customer-workflows/invoices/${record.id}/mark-paid`, done: 'Invoice marked paid; receipt emailed if Gmail is connected.' })
                }
              >
                Mark paid
              </Button>
              <Button
                variant="quiet"
                disabled={busy}
                onClick={() =>
                  askConfirm({
                    title: 'Void this invoice?',
                    body: 'Voiding is final for this invoice. The customer can no longer pay it.',
                    label: 'Void invoice',
                    run: () => act({ url: `/api/customer-workflows/invoices/${record.id}/void`, done: 'Invoice voided.' }),
                  })
                }
              >
                Void
              </Button>
            </>
          )}
          <Button variant="quiet" disabled={busy} onClick={duplicate}>Duplicate</Button>
          {kind !== 'jobs' && record.status === 'draft' && (
            <Button
              variant="quiet"
              disabled={busy}
              onClick={() =>
                askConfirm({
                  title: `Delete this draft ${meta.singular}?`,
                  body: 'This draft is removed permanently.',
                  label: 'Delete draft',
                  run: () => {
                    act({ url: `/api/customer-workflows/${kind}/${record.id}`, method: 'DELETE', done: `Draft ${meta.singular} deleted.` });
                    onClose();
                  },
                })
              }
            >
              Delete draft
            </Button>
          )}
          {record.contactId && (
            <Button variant="quiet" onClick={() => navigate(`/crm/contacts/${record.contactId}`)}>Open contact</Button>
          )}
          {record.companyId && (
            <Button variant="quiet" onClick={() => navigate(`/crm/companies/${record.companyId}`)}>Open company</Button>
          )}
          {record.dealId && (
            <Button variant="quiet" onClick={() => navigate(`/crm/opportunities/${record.dealId}`)}>Open deal</Button>
          )}
        </div>
      </div>
    </SidePanel>
  );
}
