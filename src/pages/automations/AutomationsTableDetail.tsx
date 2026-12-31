import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Plus, Trash2, Download, Check, X } from '../../components/shared/icons';
import {
  useTableDetail,
  useAddTableField,
  useDeleteTableField,
  useCreateRecord,
  useUpdateRecord,
  useDeleteRecord,
  useBulkDeleteRecords,
  useRenameTable,
} from '../../hooks/useTables';
import type { TableField, TableRecord } from '../../hooks/useTables';
import {
  PageFrame,
  Button,
  SearchInput,
  TextField,
  SelectField,
  Checkbox,
  DataTable,
  EmptyState,
  LoadingState,
  type TableColumn,
} from '../../components/shared';

const FIELD_TYPES = [
  { value: 'TEXT', label: 'Text' },
  { value: 'NUMBER', label: 'Number' },
  { value: 'DATE', label: 'Date' },
  { value: 'CHECKBOX', label: 'Checkbox' },
  { value: 'STATIC_DROPDOWN', label: 'Select' },
];

/**
 * Automations Table detail on the Contacts standard (Jack 2026-12-23):
 * PageFrame (table name + row count left, no AI button, Search + Add
 * Row + Menu right), top bar = sidebar color, DataTable header strip =
 * same color with subtle divider above and no line under the column
 * headers, solid borderless same-color buttons, minimal empty state.
 * Pagination is gone: records accumulate page by page as you scroll
 * (server still pages underneath). Select-all covers every loaded
 * record; scrolling loads the rest. Inline cell edit, add/delete
 * field, rename, bulk delete, and CSV export are preserved (field
 * actions live in Menu → Setup).
 */
export default function AutomationsTableDetail() {
  const { tableId } = useParams<{ tableId: string }>();
  const navigate = useNavigate();

  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState<Record<number, TableRecord[]>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editingCell, setEditingCell] = useState<{
    recordId: string;
    fieldId: string;
  } | null>(null);
  const [cellDraft, setCellDraft] = useState<string>('');
  const [showAddField, setShowAddField] = useState(false);
  const [newFieldName, setNewFieldName] = useState('');
  const [newFieldType, setNewFieldType] = useState('TEXT');
  const [renamingTable, setRenamingTable] = useState(false);
  const [tableNameDraft, setTableNameDraft] = useState('');
  const sentinelRef = useRef<HTMLDivElement>(null);

  const { data: table, isLoading, isFetching } = useTableDetail(tableId!, {
    search: search || undefined,
    page,
  });
  const addField = useAddTableField();
  const deleteField = useDeleteTableField();
  const createRec = useCreateRecord();
  const updateRec = useUpdateRecord();
  const deleteRec = useDeleteRecord();
  const bulkDelete = useBulkDeleteRecords();
  const renameTable = useRenameTable();

  // Accumulate fetched pages for infinite scroll.
  useEffect(() => {
    if (!table) return;
    setPages((prev) => ({ ...prev, [page]: table.records ?? [] }));
  }, [table, page]);

  const records = useMemo(() => {
    const seen = new Set<string>();
    const out: TableRecord[] = [];
    for (const p of Object.keys(pages).map(Number).sort((a, b) => a - b)) {
      for (const r of pages[p]) {
        if (!seen.has(r.id)) {
          seen.add(r.id);
          out.push(r);
        }
      }
    }
    return out;
  }, [pages]);

  const total = table?.pagination.total ?? 0;
  const pageSize = table?.pagination.pageSize ?? 50;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const hasMore = page < totalPages;

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore || isFetching || typeof IntersectionObserver === 'undefined')
      return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) setPage((p) => Math.min(totalPages, p + 1));
      },
      { rootMargin: '400px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, isFetching, totalPages, records.length]);

  const resetList = () => {
    setPages({});
    setPage(1);
    setSelected(new Set());
  };

  const handleSearch = (value: string) => {
    setSearch(value);
    resetList();
  };

  const handleAddField = async () => {
    if (!newFieldName.trim()) return;
    await addField.mutateAsync({
      tableId: tableId!,
      name: newFieldName.trim(),
      type: newFieldType,
    });
    setShowAddField(false);
    setNewFieldName('');
    setNewFieldType('TEXT');
  };

  const handleAddRow = async () => {
    const rec = await createRec.mutateAsync({ tableId: tableId!, cells: {} });
    if (rec?.id) {
      setPages((prev) => {
        const last = Math.max(1, ...Object.keys(prev).map(Number));
        return { ...prev, [last]: [...(prev[last] ?? []), rec] };
      });
    }
  };

  const startEdit = (recordId: string, fieldId: string, current: unknown) => {
    setEditingCell({ recordId, fieldId });
    setCellDraft(current !== undefined && current !== null ? String(current) : '');
  };

  const commitEdit = async () => {
    if (!editingCell) return;
    const { recordId, fieldId } = editingCell;
    setEditingCell(null);
    await updateRec.mutateAsync({
      tableId: tableId!,
      recordId,
      cells: { [fieldId]: cellDraft },
    });
  };

  const toggleSelect = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const selectedLoaded = records.filter((r) => selected.has(r.id));
  const selectAllState =
    records.length > 0 && selectedLoaded.length === records.length
      ? 'all'
      : selectedLoaded.length > 0
        ? 'some'
        : 'none';

  const toggleAll = () =>
    setSelected(
      selectAllState === 'all' ? new Set() : new Set(records.map((r) => r.id)),
    );

  const handleBulkDelete = async () => {
    await bulkDelete.mutateAsync({
      tableId: tableId!,
      recordIds: Array.from(selected),
    });
    resetList();
  };

  const handleDeleteRecord = async (recordId: string) => {
    await deleteRec.mutateAsync({ tableId: tableId!, recordId });
    resetList();
  };

  const handleRenameTable = async () => {
    if (!tableNameDraft.trim()) return;
    await renameTable.mutateAsync({ id: tableId!, name: tableNameDraft.trim() });
    setRenamingTable(false);
  };

  const exportCsv = () => {
    if (!table) return;
    const fields = table.fields;
    const header = ['id', ...fields.map((f) => f.name)].join(',');
    const rows = records.map((r) =>
      [r.id, ...fields.map((f) => JSON.stringify(r.cells[f.id] ?? ''))].join(','),
    );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${table.name}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (isLoading && !table) {
    return (
      <PageFrame count="Table">
        <LoadingState label="Loading table…" />
      </PageFrame>
    );
  }

  if (!table) {
    return (
      <PageFrame count="Table">
        <EmptyState
          title="Table not found"
          action={
            <Button
              icon={<ArrowLeft className="w-4 h-4" aria-hidden />}
              onClick={() => navigate('/automations/tables')}
            >
              Back to Tables
            </Button>
          }
        />
      </PageFrame>
    );
  }

  const fields = table.fields ?? [];

  const renderCell = (record: TableRecord, field: TableField) => {
    const isEditing =
      editingCell?.recordId === record.id && editingCell?.fieldId === field.id;
    const val = record.cells[field.id];

    if (field.type === 'CHECKBOX') {
      return (
        <Checkbox
          checked={!!val && val !== 'false'}
          ariaLabel={`${field.name} for record`}
          onChange={async () => {
            await updateRec.mutateAsync({
              tableId: tableId!,
              recordId: record.id,
              cells: { [field.id]: String(!(!!val && val !== 'false')) },
            });
          }}
        />
      );
    }

    if (isEditing) {
      return (
        <TextField
          autoFocus
          type={field.type === 'NUMBER' ? 'number' : field.type === 'DATE' ? 'date' : 'text'}
          value={cellDraft}
          onChange={(e) => setCellDraft(e.target.value)}
          onBlur={commitEdit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitEdit();
            if (e.key === 'Escape') setEditingCell(null);
          }}
          aria-label={field.name}
        />
      );
    }

    const displayVal = val !== undefined && val !== null && val !== '' ? String(val) : '';
    return (
      <span
        className="block w-full py-1 cursor-text truncate min-h-[28px]"
        onClick={() => startEdit(record.id, field.id, val)}
        title="Click to edit"
      >
        {displayVal}
      </span>
    );
  };

  const columns: TableColumn<TableRecord>[] = [
    ...fields.map((field) => ({
      key: field.id,
      label: field.name,
      className: 'min-w-[150px]',
      render: (record: TableRecord) => renderCell(record, field),
    })),
    {
      key: 'actions',
      label: 'Actions',
      align: 'right' as const,
      render: (record: TableRecord) => (
        <Button
          iconOnly
          variant="danger"
          aria-label="Delete row"
          title="Delete row"
          icon={<Trash2 className="w-4 h-4" aria-hidden />}
          onClick={() => handleDeleteRecord(record.id)}
        />
      ),
    },
  ];

  return (
    <PageFrame
      count={`${table.name} · ${total.toLocaleString()} row${total === 1 ? '' : 's'}`}
      search={
        <SearchInput
          value={search}
          onChange={handleSearch}
          placeholder="Search records"
          className="w-[160px] sm:w-[220px]"
        />
      }
      mainAction={
        <Button
          variant="primary"
          icon={<Plus className="w-4 h-4" aria-hidden />}
          loading={createRec.isPending}
          onClick={handleAddRow}
        >
          Add Row
        </Button>
      }
      menuGroups={[
        {
          label: 'Data',
          items: [
            {
              id: 'export-csv',
              label: 'Export CSV',
              icon: <Download className="w-4 h-4" aria-hidden />,
              onSelect: exportCsv,
            },
          ],
        },
        {
          label: 'Setup',
          items: [
            {
              id: 'back',
              label: 'Back to Tables',
              icon: <ArrowLeft className="w-4 h-4" aria-hidden />,
              onSelect: () => navigate('/automations/tables'),
            },
            {
              id: 'rename',
              label: 'Rename table',
              onSelect: () => {
                setRenamingTable(true);
                setTableNameDraft(table.name);
              },
            },
            {
              id: 'add-field',
              label: 'Add field',
              icon: <Plus className="w-4 h-4" aria-hidden />,
              onSelect: () => setShowAddField(true),
            },
            ...fields
              .filter((f) => f.name !== 'Name')
              .map((f) => ({
                id: `delete-field-${f.id}`,
                label: `Delete field: ${f.name}`,
                danger: true,
                onSelect: () =>
                  deleteField.mutateAsync({ tableId: tableId!, fieldId: f.id }),
              })),
          ],
        },
      ]}
      banner={
        renamingTable ? (
          <div className="shrink-0 flex items-center gap-2 px-3 sm:px-4 py-2 bg-[var(--ds-app)] border-b border-[var(--border)]">
            <TextField
              autoFocus
              value={tableNameDraft}
              onChange={(e) => setTableNameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleRenameTable();
                if (e.key === 'Escape') setRenamingTable(false);
              }}
              aria-label="Table name"
              className="max-w-[280px]"
            />
            <Button
              iconOnly
              aria-label="Save name"
              icon={<Check className="w-4 h-4" aria-hidden />}
              onClick={handleRenameTable}
            />
            <Button
              iconOnly
              aria-label="Cancel rename"
              icon={<X className="w-4 h-4" aria-hidden />}
              onClick={() => setRenamingTable(false)}
            />
          </div>
        ) : showAddField ? (
          <div className="shrink-0 flex flex-wrap items-center gap-2 px-3 sm:px-4 py-2 bg-[var(--ds-app)] border-b border-[var(--border)]">
            <TextField
              autoFocus
              value={newFieldName}
              onChange={(e) => setNewFieldName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleAddField();
                if (e.key === 'Escape') setShowAddField(false);
              }}
              placeholder="Field name"
              aria-label="Field name"
              className="max-w-[220px]"
            />
            <span className="w-[140px]">
              <SelectField
                value={newFieldType}
                onChange={(e) => setNewFieldType(e.target.value)}
                aria-label="Field type"
              >
                {FIELD_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </SelectField>
            </span>
            <Button
              variant="primary"
              loading={addField.isPending}
              disabled={!newFieldName.trim()}
              onClick={handleAddField}
            >
              Add Field
            </Button>
            <Button onClick={() => setShowAddField(false)}>Cancel</Button>
          </div>
        ) : selectedLoaded.length > 0 ? (
          <div className="shrink-0 flex items-center gap-2 px-3 sm:px-4 py-2 bg-[var(--ds-app)] border-b border-[var(--border)]">
            <span className="text-body text-[var(--text-main)]">
              {selectedLoaded.length} selected
            </span>
            <Button
              variant="danger"
              icon={<Trash2 className="w-4 h-4" aria-hidden />}
              loading={bulkDelete.isPending}
              onClick={handleBulkDelete}
            >
              Delete rows
            </Button>
            <Button onClick={() => setSelected(new Set())}>Clear</Button>
          </div>
        ) : undefined
      }
    >
      {records.length === 0 ? (
        <EmptyState
          title={search ? 'No records match your search' : 'No records yet'}
          action={
            search ? (
              <Button onClick={() => handleSearch('')}>Clear search</Button>
            ) : (
              <Button
                variant="primary"
                icon={<Plus className="w-4 h-4" aria-hidden />}
                loading={createRec.isPending}
                onClick={handleAddRow}
              >
                Add Row
              </Button>
            )
          }
        />
      ) : (
        <DataTable
          ariaLabel={table.name}
          columns={columns}
          rows={records}
          rowKey={(r) => r.id}
          selectedIds={selected}
          onToggleRow={toggleSelect}
          onToggleAll={toggleAll}
          selectAllState={selectAllState}
          footer={
            hasMore ? (
              <div
                ref={sentinelRef}
                className="py-4 text-center text-caption text-[var(--text-muted)]"
              >
                Loading more…
              </div>
            ) : undefined
          }
        />
      )}
    </PageFrame>
  );
}
