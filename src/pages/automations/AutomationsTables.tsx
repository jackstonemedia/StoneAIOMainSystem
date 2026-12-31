import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Trash2, Edit2, ArrowUpRight, Check, X } from '../../components/shared/icons';
import {
  useTables,
  useCreateTable,
  useDeleteTable,
  useRenameTable,
  type AutomationTable,
} from '../../hooks/useTables';
import { useInfiniteWindow } from '../../hooks/useInfiniteWindow';
import {
  PageFrame,
  Button,
  SearchInput,
  TextField,
  DataTable,
  EmptyState,
  LoadingState,
  ConfirmDialog,
  type TableColumn,
} from '../../components/shared';

/**
 * Automations Tables on the Contacts standard (Jack 2026-12-23):
 * PageFrame (count left, no AI button, Search + New Table right; no
 * Menu — nothing belongs in it), top bar = sidebar color, header strip
 * = same color with subtle divider above and no line under the column
 * headers, solid borderless same-color buttons, infinite scroll,
 * select-all = all matching, minimal empty state.
 */
export default function AutomationsTables() {
  const navigate = useNavigate();
  const [createName, setCreateName] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [search, setSearch] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameVal, setRenameVal] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleteIds, setDeleteIds] = useState<string[] | null>(null);

  const { data: tables = [], isLoading } = useTables();
  const createTable = useCreateTable();
  const deleteTable = useDeleteTable();
  const renameTable = useRenameTable();

  const filtered = useMemo(
    () =>
      search
        ? tables.filter((t) => t.name.toLowerCase().includes(search.toLowerCase()))
        : tables,
    [tables, search],
  );
  const { visibleCount, sentinelRef, hasMore } = useInfiniteWindow(filtered.length);
  const visible = filtered.slice(0, visibleCount);

  const selectedMatching = filtered.filter((t) => selected.has(t.id));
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
      selectAllState === 'all' ? new Set() : new Set(filtered.map((t) => t.id)),
    );

  const handleCreate = async () => {
    if (!createName.trim()) return;
    const tbl = await createTable.mutateAsync({ name: createName.trim() });
    setCreateName('');
    setShowCreate(false);
    navigate(`/automations/tables/${tbl.id}`);
  };

  const handleRename = async (id: string) => {
    if (!renameVal.trim()) return;
    await renameTable.mutateAsync({ id, name: renameVal.trim() });
    setRenamingId(null);
  };

  const handleDelete = async () => {
    if (!deleteIds) return;
    for (const id of deleteIds) await deleteTable.mutateAsync(id);
    setSelected(new Set());
    setDeleteIds(null);
  };

  const deleteTargets = tables.filter((t) => deleteIds?.includes(t.id));

  const columns: TableColumn<AutomationTable>[] = [
    {
      key: 'name',
      label: 'Name',
      render: (table) =>
        renamingId === table.id ? (
          <span
            className="flex items-center gap-1.5"
            onClick={(e) => e.stopPropagation()}
          >
            <TextField
              autoFocus
              value={renameVal}
              onChange={(e) => setRenameVal(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleRename(table.id);
                if (e.key === 'Escape') setRenamingId(null);
              }}
              aria-label="Table name"
              className="max-w-[240px]"
            />
            <Button
              iconOnly
              aria-label="Save name"
              icon={<Check className="w-4 h-4" aria-hidden />}
              onClick={() => handleRename(table.id)}
            />
            <Button
              iconOnly
              aria-label="Cancel rename"
              icon={<X className="w-4 h-4" aria-hidden />}
              onClick={() => setRenamingId(null)}
            />
          </span>
        ) : (
          <span className="font-medium">{table.name}</span>
        ),
    },
    {
      key: 'rows',
      label: 'Rows',
      align: 'right',
      render: (table) => (
        <span className="tabular-nums text-[var(--text-muted)]">
          {table.rowCount.toLocaleString()}
        </span>
      ),
    },
    {
      key: 'fields',
      label: 'Fields',
      align: 'right',
      hideBelow: 'sm',
      render: (table) => (
        <span className="tabular-nums text-[var(--text-muted)]">
          {table.fields.length}
        </span>
      ),
    },
    {
      key: 'updated',
      label: 'Last updated',
      hideBelow: 'md',
      render: (table) => (
        <span className="text-[var(--text-muted)] tabular-nums">
          {new Date(table.updatedAt).toLocaleDateString(undefined, {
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
      render: (table) => (
        <span
          className="inline-flex items-center gap-1.5"
          onClick={(e) => e.stopPropagation()}
        >
          <Button
            iconOnly
            aria-label={`Open ${table.name}`}
            title="Open table"
            icon={<ArrowUpRight className="w-4 h-4" aria-hidden />}
            onClick={() => navigate(`/automations/tables/${table.id}`)}
          />
          <Button
            iconOnly
            aria-label={`Rename ${table.name}`}
            title="Rename table"
            icon={<Edit2 className="w-4 h-4" aria-hidden />}
            onClick={() => {
              setRenamingId(table.id);
              setRenameVal(table.name);
            }}
          />
          <Button
            iconOnly
            variant="danger"
            aria-label={`Delete ${table.name}`}
            title="Delete table"
            icon={<Trash2 className="w-4 h-4" aria-hidden />}
            onClick={() => setDeleteIds([table.id])}
          />
        </span>
      ),
    },
  ];

  return (
    <PageFrame
      count={`${filtered.length} table${filtered.length === 1 ? '' : 's'}`}
      search={
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search tables"
          className="w-[160px] sm:w-[220px]"
        />
      }
      mainAction={
        <Button
          variant="primary"
          icon={<Plus className="w-4 h-4" aria-hidden />}
          onClick={() => setShowCreate(true)}
        >
          New Table
        </Button>
      }
      banner={
        showCreate ? (
          <div className="shrink-0 flex items-center gap-2 px-3 sm:px-4 py-2 bg-[var(--ds-app)] border-b border-[var(--border)]">
            <TextField
              autoFocus
              value={createName}
              onChange={(e) => setCreateName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleCreate();
                if (e.key === 'Escape') setShowCreate(false);
              }}
              placeholder="Table name"
              aria-label="Table name"
              className="max-w-[280px]"
            />
            <Button
              variant="primary"
              loading={createTable.isPending}
              disabled={!createName.trim()}
              onClick={handleCreate}
            >
              Create
            </Button>
            <Button onClick={() => setShowCreate(false)}>Cancel</Button>
          </div>
        ) : selectedMatching.length > 0 ? (
          <div className="shrink-0 flex items-center gap-2 px-3 sm:px-4 py-2 bg-[var(--ds-app)] border-b border-[var(--border)]">
            <span className="text-body text-[var(--text-main)]">
              {selectedMatching.length} selected
            </span>
            <Button
              variant="danger"
              icon={<Trash2 className="w-4 h-4" aria-hidden />}
              onClick={() => setDeleteIds(selectedMatching.map((t) => t.id))}
            >
              Delete
            </Button>
            <Button onClick={() => setSelected(new Set())}>Clear</Button>
          </div>
        ) : undefined
      }
    >
      {isLoading ? (
        <LoadingState label="Loading tables…" />
      ) : filtered.length === 0 ? (
        <EmptyState
          title={search ? 'No tables match your search' : 'No tables yet'}
          action={
            search ? (
              <Button onClick={() => setSearch('')}>Clear search</Button>
            ) : (
              <Button
                variant="primary"
                icon={<Plus className="w-4 h-4" aria-hidden />}
                onClick={() => setShowCreate(true)}
              >
                New Table
              </Button>
            )
          }
        />
      ) : (
        <DataTable
          ariaLabel="Tables"
          columns={columns}
          rows={visible}
          rowKey={(t) => t.id}
          selectedIds={selected}
          onToggleRow={toggleRow}
          onToggleAll={toggleAll}
          selectAllState={selectAllState}
          onRowClick={(t) => navigate(`/automations/tables/${t.id}`)}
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
          deleteTargets.length > 1
            ? `Delete ${deleteTargets.length} tables`
            : `Delete "${deleteTargets[0]?.name ?? ''}"`
        }
        body={
          deleteTargets.length === 1
            ? `All ${deleteTargets[0].rowCount.toLocaleString()} records will be permanently deleted.`
            : 'All records in these tables will be permanently deleted.'
        }
        confirmLabel="Delete"
        danger
        loading={deleteTable.isPending}
        onConfirm={handleDelete}
        onCancel={() => setDeleteIds(null)}
      />
    </PageFrame>
  );
}
