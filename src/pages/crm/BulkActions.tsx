import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { apiFetch } from '../../lib/apiClient';
import {
  Button,
  DataTable,
  EmptyState,
  PageFrame,
  SearchInput,
  Tag,
  type TableColumn,
} from '../../components/shared';

const OPERATION_LABELS: Record<string, string> = {
  tag: 'Add Tag',
  delete: 'Delete',
  assign: 'Assign',
  export: 'Export',
  bulk_email: 'Send Email',
  bulk_sms: 'Send SMS',
};

const STATUS_TONES: Record<string, 'success' | 'warning' | 'danger' | 'neutral'> = {
  completed: 'success',
  partial: 'warning',
  failed: 'danger',
};

function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
}

/**
 * Bulk actions history — migrated to the Contacts standard (Jack
 * 2026-12-23): shared PageFrame (count left, Search + Menu right, no AI
 * header button), shared DataTable (header strip = sidebar color, no
 * line under the column headers), solid borderless buttons, translucent
 * tag pills for status, no bottom bar. The old footer (with its dead
 * "Latest 50" control) and the legacy CRM bar are gone.
 */
export default function BulkActions() {
  const [search, setSearch] = useState('');
  const navigate = useNavigate();

  const { data: actions = [], isLoading, isError, error } = useQuery<any[]>({
    queryKey: ['bulk_actions'],
    queryFn: () => apiFetch('/api/crm/bulk-actions').then(r => r.json()),
  });

  const filtered = actions.filter(a => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return a.label.toLowerCase().includes(q) || (OPERATION_LABELS[a.type] ?? a.type).toLowerCase().includes(q);
  });

  const columns: TableColumn<any>[] = [
    {
      key: 'label',
      label: 'Action',
      render: a => <span className="font-medium text-[var(--text-main)]">{a.label}</span>,
    },
    {
      key: 'operation',
      label: 'Operation',
      hideBelow: 'sm',
      render: a => <span className="text-[var(--text-muted)]">{OPERATION_LABELS[a.type] ?? a.type}</span>,
    },
    {
      key: 'status',
      label: 'Status',
      render: a => <Tag tone={STATUS_TONES[a.status] ?? 'neutral'}>{a.status}</Tag>,
    },
    {
      key: 'user',
      label: 'User',
      hideBelow: 'md',
      render: a => <span className="text-[var(--text-muted)]">{a.createdBy ?? '—'}</span>,
    },
    {
      key: 'created',
      label: 'Created',
      hideBelow: 'md',
      render: a => <span className="text-[var(--text-muted)] whitespace-nowrap">{formatDate(a.createdAt)}</span>,
    },
    {
      key: 'completed',
      label: 'Completed',
      hideBelow: 'lg',
      render: a => <span className="text-[var(--text-muted)] whitespace-nowrap">{formatDate(a.completedAt)}</span>,
    },
    {
      key: 'statistics',
      label: 'Statistics',
      hideBelow: 'sm',
      render: a => {
        const target = a.targetCount || 0;
        const done = a.successCount || 0;
        const pct = target > 0 ? Math.round((done / target) * 100) : 0;
        return (
          <div className="min-w-[140px]">
            <div className="w-full bg-[var(--surface-hover)] rounded-full h-1.5 overflow-hidden">
              <div className="bg-[var(--ds-button-bg)] h-full" style={{ width: `${pct}%` }} />
            </div>
            <div className="mt-1.5 text-[length:var(--text-caption)] font-medium text-[var(--text-muted)] tabular-nums">
              {pct}% ({done}/{target})
            </div>
          </div>
        );
      },
    },
  ];

  return (
    <PageFrame legacyHeader
      count={
        <>
          {filtered.length.toLocaleString()}
          <span className="hidden sm:inline"> bulk action{filtered.length === 1 ? '' : 's'}</span>
        </>
      }
      search={
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search"
          ariaLabel="Search bulk actions"
          className="w-[96px] sm:w-[220px]"
        />
      }
      menuGroups={[
        {
          label: 'Data',
          items: [
            { id: 'contacts', label: 'Go to Contacts', onSelect: () => navigate('/crm/contacts') },
          ],
        },
      ]}
    >
      {isLoading ? (
        <EmptyState title="Loading bulk actions…" />
      ) : isError ? (
        <EmptyState
          title="Couldn't load bulk actions"
          description={(error as any)?.message || 'Something went wrong.'}
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title={search.trim() ? 'No bulk actions match your search.' : 'No bulk actions yet.'}
          description={
            search.trim()
              ? undefined
              : 'Select multiple contacts in Contacts to tag, assign, export, or email them at once.'
          }
          action={
            search.trim() ? (
              <Button variant="secondary" onClick={() => setSearch('')}>
                Clear search
              </Button>
            ) : (
              <Button variant="primary" onClick={() => navigate('/crm/contacts')}>
                Go to Contacts
              </Button>
            )
          }
        />
      ) : (
        <DataTable legacyHeader columns={columns} rows={filtered} rowKey={a => a.id} ariaLabel="Bulk actions" />
      )}
    </PageFrame>
  );
}
