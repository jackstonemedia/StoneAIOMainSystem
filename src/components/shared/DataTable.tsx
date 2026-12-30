import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { Checkbox } from './fields';
import { cn } from '../../lib/utils';

/**
 * The one table (Outline Step 2.3): sticky header, compact enterprise rows,
 * optional selection (select-all covers every matching item — the page owns
 * that logic and passes the resulting state in), sortable headers, and
 * per-column phone hiding so nothing is cut off at 390px.
 * Jack 2026-12-23 (corrections 5-6, 9): the column-header strip is
 * exactly the top bar / sidebar color (--sidebar-bg), with the
 * PageFrame top bar's subtle border-b divider line separating the
 * two; NO line under the column headers — the strip/backdrop color
 * difference separates it from the rows. Header text uses the
 * sidebar text tokens. Rows/backdrop unchanged.
 */
export interface TableColumn<Row> {
  key: string;
  label: string;
  render: (row: Row) => ReactNode;
  align?: 'left' | 'right';
  /** Hide below this breakpoint. */
  hideBelow?: 'sm' | 'md' | 'lg';
  sortable?: boolean;
  sortDirection?: 'asc' | 'desc' | null;
  onSort?: () => void;
  className?: string;
}

const hideClass = { sm: 'hidden sm:table-cell', md: 'hidden md:table-cell', lg: 'hidden lg:table-cell' } as const;

export function DataTable<Row>({
  columns,
  rows,
  rowKey,
  selectedIds,
  onToggleRow,
  onToggleAll,
  selectAllState,
  onRowClick,
  footer,
  ariaLabel,
}: {
  columns: TableColumn<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  selectedIds?: Set<string>;
  onToggleRow?: (id: string) => void;
  onToggleAll?: () => void;
  selectAllState?: 'all' | 'some' | 'none';
  onRowClick?: (row: Row) => void;
  /** Rendered inside the scroll area under the table (e.g. infinite-scroll sentinel). */
  footer?: ReactNode;
  ariaLabel?: string;
}) {
  const selectable = !!selectedIds && !!onToggleRow;
  return (
    <div className="flex-1 overflow-auto min-h-0">
      <table aria-label={ariaLabel} className="w-full border-collapse text-left">
        <thead className="sticky top-0 z-10 bg-[var(--sidebar-bg)]">
          <tr>
            {selectable && (
              <th scope="col" className="w-11 pl-4 pr-1 py-2.5">
                <Checkbox
                  checked={selectAllState === 'all'}
                  indeterminate={selectAllState === 'some'}
                  onChange={() => onToggleAll?.()}
                  ariaLabel="Select all matching"
                />
              </th>
            )}
            {columns.map((col, i) => (
              <th
                key={col.key}
                scope="col"
                aria-sort={col.sortDirection ? (col.sortDirection === 'asc' ? 'ascending' : 'descending') : undefined}
                className={cn(
                  'px-3 py-2.5 text-[length:var(--text-caption)] leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap text-[var(--sidebar-text-muted)]',
                  i === 0 && !selectable && 'pl-4',
                  i === columns.length - 1 && 'pr-4',
                  col.align === 'right' && 'text-right',
                  col.hideBelow && hideClass[col.hideBelow],
                  col.className,
                )}
              >
                {col.sortable ? (
                  <button
                    type="button"
                    onClick={col.onSort}
                    className={cn(
                      'inline-flex items-center gap-1 uppercase tracking-[0.06em] cursor-pointer rounded-[var(--radius-control)]',
                      'hover:text-[var(--sidebar-text-main)] focus-visible:outline-2 focus-visible:outline-[var(--ds-focus-ring)]',
                      col.sortDirection && 'text-[var(--sidebar-text-main)]',
                    )}
                  >
                    {col.label}
                    {col.sortDirection === 'asc' && <ArrowUp className="w-3.5 h-3.5" aria-hidden />}
                    {col.sortDirection === 'desc' && <ArrowDown className="w-3.5 h-3.5" aria-hidden />}
                  </button>
                ) : (
                  col.label
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody
          onKeyDown={
            onRowClick
              ? (e) => {
                  // Keyboard rows (enterprise proof): arrows move focus
                  // row to row, Enter/Space opens — same order the eye
                  // sees. Keys typed into a cell editor/checkbox/button
                  // belong to that control, not the row.
                  const target = e.target as HTMLElement;
                  const tr = target.closest('tr[data-row-id]') as HTMLTableRowElement | null;
                  if (!tr) return;
                  const interactive = target.closest('input, textarea, select, button, a, [contenteditable]');
                  if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
                    if (interactive && target !== tr) return;
                    const all = Array.from(
                      tr.closest('tbody')?.querySelectorAll<HTMLTableRowElement>('tr[data-row-id]') ?? [],
                    );
                    const idx = all.indexOf(tr);
                    const next =
                      e.key === 'Home' ? all[0]
                      : e.key === 'End' ? all[all.length - 1]
                      : all[idx + (e.key === 'ArrowDown' ? 1 : -1)];
                    if (next) {
                      e.preventDefault();
                      next.focus();
                    }
                  } else if ((e.key === 'Enter' || e.key === ' ') && target === tr) {
                    e.preventDefault();
                    const row = rows.find((r) => rowKey(r) === tr.dataset.rowId);
                    if (row) onRowClick(row);
                  }
                }
              : undefined
          }
        >
          {rows.map((row) => {
            const id = rowKey(row);
            const selected = selectable && selectedIds.has(id);
            return (
              <tr
                key={id}
                data-row-id={id}
                tabIndex={onRowClick ? 0 : undefined}
                aria-selected={selectable ? !!selected : undefined}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={cn(
                  'border-b border-[color-mix(in_srgb,var(--border)_55%,transparent)] transition-colors duration-100',
                  onRowClick &&
                    'cursor-pointer focus:outline-none focus-visible:bg-[var(--surface-hover)] focus-visible:shadow-[inset_0_0_0_2px_var(--ds-focus-ring)]',
                  selected
                    ? 'bg-[var(--ds-selected)] shadow-[inset_2px_0_0_var(--text-main)] focus-visible:shadow-[inset_2px_0_0_var(--text-main),inset_0_0_0_2px_var(--ds-focus-ring)]'
                    : 'hover:bg-[var(--surface-hover)]',
                )}
              >
                {selectable && (
                  <td className="w-11 pl-4 pr-1 py-2.5 align-middle">
                    <Checkbox checked={!!selected} onChange={() => onToggleRow(id)} ariaLabel="Select row" />
                  </td>
                )}
                {columns.map((col, i) => (
                  <td
                    key={col.key}
                    className={cn(
                      'px-3 py-2.5 text-[length:var(--text-body)] leading-[18px] text-[var(--text-main)] align-middle',
                      i === 0 && !selectable && 'pl-4',
                      i === columns.length - 1 && 'pr-4',
                      col.align === 'right' && 'text-right',
                      col.hideBelow && hideClass[col.hideBelow],
                      col.className,
                    )}
                  >
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      {footer}
    </div>
  );
}
