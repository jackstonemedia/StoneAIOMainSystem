import { useState, type ReactNode } from 'react';
import { ContextMenu } from './overlay';
import type { MenuItem } from './Menu';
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
  rowContextMenu,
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
  /** Right-click / Shift+F10 menu items for a row (enterprise context menu). */
  rowContextMenu?: (row: Row) => MenuItem[];
  /** Rendered inside the scroll area under the table (e.g. infinite-scroll sentinel). */
  footer?: ReactNode;
  ariaLabel?: string;
}) {
  const selectable = !!selectedIds && !!onToggleRow;
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  return (
    <div className="flex-1 overflow-auto min-h-0">
      <ContextMenu state={ctxMenu} onClose={() => setCtxMenu(null)} />
      <table aria-label={ariaLabel} className="w-full border-collapse text-left">
        <thead className="sticky top-0 z-10 bg-[var(--sidebar-bg)]">
          <tr>
            {selectable && (
              <th scope="col" className="w-11 pl-4 pr-1 py-2">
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
                  'px-3 py-2 text-[length:var(--text-caption)] leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap text-[var(--sidebar-text-muted)]',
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
        <tbody>
          {rows.map((row) => {
            const id = rowKey(row);
            const selected = selectable && selectedIds.has(id);
            return (
              <tr
                key={id}
                data-row-id={id}
                aria-selected={selectable ? !!selected : undefined}
                tabIndex={onRowClick ? 0 : undefined}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                onContextMenu={rowContextMenu ? (e) => {
                  const items = rowContextMenu(row);
                  if (items.length === 0) return;
                  e.preventDefault();
                  setCtxMenu({ x: e.clientX, y: e.clientY, items });
                } : undefined}
                onKeyDown={onRowClick ? (e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onRowClick(row); }
                  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    e.preventDefault();
                    const rowsEls = [...e.currentTarget.parentElement!.querySelectorAll<HTMLElement>('tr[data-row-id]')];
                    const i = rowsEls.indexOf(e.currentTarget);
                    rowsEls[e.key === 'ArrowDown' ? Math.min(i + 1, rowsEls.length - 1) : Math.max(i - 1, 0)]?.focus();
                  } else if ((e.shiftKey && e.key === 'F10') || e.key === 'ContextMenu') {
                    if (!rowContextMenu) return;
                    const items = rowContextMenu(row);
                    if (items.length === 0) return;
                    e.preventDefault();
                    const r = e.currentTarget.getBoundingClientRect();
                    setCtxMenu({ x: r.left + 24, y: r.bottom - 4, items });
                  }
                } : undefined}
                className={cn(
                  'border-b border-[color-mix(in_srgb,var(--border)_55%,transparent)] transition-colors duration-100 outline-none',
                  onRowClick && 'cursor-pointer focus-visible:bg-[var(--surface-hover)] focus-visible:shadow-[inset_2px_0_0_var(--ds-focus-ring)]',
                  selected
                    ? 'bg-[var(--ds-selected)] shadow-[inset_2px_0_0_var(--text-main)]'
                    : 'hover:bg-[var(--surface-hover)]',
                )}
              >
                {selectable && (
                  <td className="w-11 pl-4 pr-1 py-2 align-middle">
                    <Checkbox checked={!!selected} onChange={() => onToggleRow(id)} ariaLabel="Select row" />
                  </td>
                )}
                {columns.map((col, i) => (
                  <td
                    key={col.key}
                    className={cn(
                      'px-3 py-2 text-[length:var(--text-body)] leading-[18px] text-[var(--text-main)] align-middle',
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
