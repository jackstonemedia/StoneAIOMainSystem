import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, ArrowUpRight, Copy, Trash2 } from '../components/shared/icons';
import {
  useWorkflows,
  useDeleteWorkflow,
  useCreateWorkflow,
  useDuplicateWorkflow,
} from '../hooks/useWorkflows';
import { useInfiniteWindow } from '../hooks/useInfiniteWindow';
import { useToast } from '../components/ui/Toast';
import {
  PageFrame,
  Button,
  SearchInput,
  DataTable,
  Tag,
  EmptyState,
  LoadingState,
  ConfirmDialog,
  type TableColumn,
} from '../components/shared';
import type { Workflow } from '../types/automation';

/**
 * Workflows list on the Contacts standard (Jack 2026-12-23): shared
 * PageFrame (count left, no AI button, Search + Create + Menu right),
 * top bar = sidebar color, table header strip = same color with the
 * subtle divider above and no line under the column headers, solid
 * borderless same-color buttons, translucent vibrant status tags, no
 * duplicate tabs (Tables/Releases are sidebar pages), infinite scroll,
 * select-all = all matching. Advanced builder; ready-made follow-ups
 * live in Email Marketing → Automations → Recipes (Menu → Setup).
 */
const STATUS_LABEL: Record<string, string> = {
  published: 'Active',
  ENABLED: 'Active',
  draft: 'Draft',
  DRAFT: 'Draft',
  paused: 'Paused',
  DISABLED: 'Paused',
  error: 'Error',
};

export default function Workflows() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [search, setSearch] = useState('');
  const { data: workflows = [], isLoading } = useWorkflows();
  const deleteWorkflow = useDeleteWorkflow();
  const createWorkflow = useCreateWorkflow();
  const duplicateWorkflow = useDuplicateWorkflow();

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleteIds, setDeleteIds] = useState<string[] | null>(null);

  const filtered = useMemo(
    () =>
      workflows.filter(
        (w) => !search || w.name.toLowerCase().includes(search.toLowerCase()),
      ),
    [workflows, search],
  );
  const { visibleCount, sentinelRef, hasMore } = useInfiniteWindow(filtered.length);
  const visible = filtered.slice(0, visibleCount);

  const selectedMatching = filtered.filter((w) => selected.has(w.id));
  const selectAllState =
    filtered.length > 0 && selectedMatching.length === filtered.length
      ? 'all'
      : selectedMatching.length > 0
        ? 'some'
        : 'none';

  const toggleRow = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleAll = () =>
    setSelected(
      selectAllState === 'all' ? new Set() : new Set(filtered.map((w) => w.id)),
    );

  const handleCreate = async () => {
    try {
      const wf: any = await createWorkflow.mutateAsync({ name: 'Untitled Workflow' });
      if (wf?.id) navigate(`/automations/${wf.id}`);
      else toast('error', 'Failed to create workflow');
    } catch (e: any) {
      toast('error', e?.message || 'Failed to create workflow');
    }
  };

  const handleDuplicate = async (id: string) => {
    try {
      await duplicateWorkflow.mutateAsync(id);
      toast('success', 'Workflow duplicated');
    } catch (e: any) {
      toast('error', e?.message || 'Failed to duplicate workflow');
    }
  };

  const handleDelete = async () => {
    if (!deleteIds) return;
    try {
      for (const id of deleteIds) await deleteWorkflow.mutateAsync(id);
      toast(
        'success',
        deleteIds.length === 1 ? 'Workflow deleted' : `${deleteIds.length} workflows deleted`,
      );
      setSelected(new Set());
    } catch {
      toast('error', 'Failed to delete workflow');
    }
    setDeleteIds(null);
  };

  const columns: TableColumn<Workflow>[] = [
    {
      key: 'name',
      label: 'Name',
      render: (w) => (
        <span className="block min-w-0">
          <span className="block font-medium truncate">{w.name}</span>
          {w.description && (
            <span className="block text-caption text-[var(--text-muted)] truncate max-w-[170px] sm:max-w-[420px]">
              {w.description}
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'trigger',
      label: 'Trigger',
      hideBelow: 'md',
      render: (w) => (
        <span className="text-[var(--text-muted)] capitalize">
          {w.triggerType?.replace(/_/g, ' ') || 'Manual'}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      hideBelow: 'sm',
      render: (w) => <Tag>{STATUS_LABEL[w.status] || 'Draft'}</Tag>,
    },
    {
      key: 'updated',
      label: 'Last updated',
      hideBelow: 'sm',
      render: (w) => (
        <span className="text-[var(--text-muted)] tabular-nums">
          {new Date(w.updatedAt).toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          })}
        </span>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (w) => (
        <span
          className="inline-flex items-center gap-1.5"
          onClick={(e) => e.stopPropagation()}
        >
          <Button
            iconOnly
            aria-label={`Open ${w.name}`}
            title="Open workflow"
            icon={<ArrowUpRight className="w-4 h-4" aria-hidden />}
            onClick={() => navigate(`/automations/${w.id}`)}
          />
          <Button
            iconOnly
            aria-label={`Duplicate ${w.name}`}
            title="Duplicate workflow"
            icon={<Copy className="w-4 h-4" aria-hidden />}
            onClick={() => handleDuplicate(w.id)}
          />
          <Button
            iconOnly
            variant="danger"
            aria-label={`Delete ${w.name}`}
            title="Delete workflow"
            icon={<Trash2 className="w-4 h-4" aria-hidden />}
            onClick={() => setDeleteIds([w.id])}
          />
        </span>
      ),
    },
  ];

  return (
    <PageFrame
      count={`${filtered.length} workflow${filtered.length === 1 ? '' : 's'}`}
      search={
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search workflows"
          className="w-[118px] sm:w-[220px]"
        />
      }
      mainAction={
        <Button
          variant="primary"
          icon={<Plus className="w-4 h-4" aria-hidden />}
          loading={createWorkflow.isPending}
          onClick={handleCreate}
        >
          <span className="hidden sm:inline">Create Workflow</span>
          <span className="sm:hidden">Create</span>
        </Button>
      }
      menuGroups={[
        {
          label: 'Setup',
          items: [
            {
              id: 'recipes',
              label: 'Ready-made follow-ups (Recipes)',
              hint: 'Email Marketing → Automations',
              onSelect: () => navigate('/email-marketing/automations'),
            },
          ],
        },
      ]}
      banner={
        selectedMatching.length > 0 ? (
          <div className="shrink-0 flex items-center gap-2 px-3 sm:px-4 py-2 bg-[var(--ds-app)] border-b border-[var(--border)]">
            <span className="text-body text-[var(--text-main)]">
              {selectedMatching.length} selected
            </span>
            <Button
              variant="danger"
              icon={<Trash2 className="w-4 h-4" aria-hidden />}
              onClick={() => setDeleteIds(selectedMatching.map((w) => w.id))}
            >
              Delete
            </Button>
            <Button onClick={() => setSelected(new Set())}>Clear</Button>
          </div>
        ) : undefined
      }
    >
      {isLoading ? (
        <LoadingState label="Loading workflows…" />
      ) : filtered.length === 0 ? (
        <EmptyState
          title={search ? 'No workflows match your search' : 'No workflows yet'}
          description={
            search
              ? undefined
              : 'Build event-driven sequences that run follow-up automatically.'
          }
          action={
            search ? (
              <Button onClick={() => setSearch('')}>Clear search</Button>
            ) : (
              <Button
                variant="primary"
                icon={<Plus className="w-4 h-4" aria-hidden />}
                onClick={handleCreate}
              >
                Create Workflow
              </Button>
            )
          }
        />
      ) : (
        <DataTable
          ariaLabel="Workflows"
          columns={columns}
          rows={visible}
          rowKey={(w) => w.id}
          selectedIds={selected}
          onToggleRow={toggleRow}
          onToggleAll={toggleAll}
          selectAllState={selectAllState}
          onRowClick={(w) => navigate(`/automations/${w.id}`)}
          footer={
            hasMore ? (
              <div ref={sentinelRef} className="py-4 text-center text-caption text-[var(--text-muted)]">
                Loading more…
              </div>
            ) : undefined
          }
        />
      )}

      <ConfirmDialog
        open={!!deleteIds}
        title={
          deleteIds && deleteIds.length > 1
            ? `Delete ${deleteIds.length} workflows`
            : 'Delete workflow'
        }
        body="This cannot be undone and will immediately stop all active runs."
        confirmLabel="Delete"
        danger
        loading={deleteWorkflow.isPending}
        onConfirm={handleDelete}
        onCancel={() => setDeleteIds(null)}
      />
    </PageFrame>
  );
}
