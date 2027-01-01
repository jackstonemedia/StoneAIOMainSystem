import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp } from './icons';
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
  /** Fixed-layout column width (e.g. '14%'). Only used with fixedLayout. */
  width?: string;
}

const hideClass = { sm: 'hidden sm:table-cell', md: 'hidden md:table-cell', lg: 'hidden lg:table-cell' } as const;
const hideColClass = { sm: 'hidden sm:table-column', md: 'hidden md:table-column', lg: 'hidden lg:table-column' } as const;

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
  legacyHeader = false,
  fixedLayout = false,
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
  /** Hybrid restore: column-header strip in the sidebar color, matching
   * the legacy PageFrame header (Jack 2026-12-23/31). No line under the
   * column headers either way. */
  legacyHeader?: boolean;
  /** Pin column widths (colgroup + table-fixed) so infinite-scroll pages
   * with longer values cannot move the fields while scrolling. Opt-in:
   * pages that don't pass it keep auto layout exactly as before. */
  fixedLayout?: boolean;
  ariaLabel?: string;
}) {
  const selectable = !!selectedIds && !!onToggleRow;
  return (
    <div className={cn('flex-1 overflow-auto min-h-0', fixedLayout && 'overflow-x-hidden [scrollbar-gutter:stable]')}>
      <table aria-label={ariaLabel} className={cn('w-full border-collapse text-left', fixedLayout && 'table-fixed')}>
        {fixedLayout && (
          <colgroup>
            {selectable && <col style={{ width: '4.5%' }} />}
            {columns.map((col) => (
              <col key={col.key} style={col.width ? { width: col.width } : undefined} className={col.hideBelow ? hideColClass[col.hideBelow] : undefined} />
            ))}
          </colgroup>
        )}
        <thead className={`sticky top-0 z-10 ${legacyHeader ? 'bg-[var(--sidebar-bg)]' : 'bg-[var(--ds-app)]'}`}>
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
                  'px-3 py-2.5 text-caption font-medium whitespace-nowrap text-[var(--ds-text-muted)]',
                  fixedLayout && 'overflow-hidden text-ellipsis',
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
                      'inline-flex items-center gap-1 cursor-pointer rounded-[var(--radius-control)]',
                      'hover:text-[var(--text-main)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ds-focus-ring)]',
                      col.sortDirection && 'text-[var(--text-main)] font-semibold',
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
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={cn(
                  'border-b border-[color-mix(in_srgb,var(--border)_55%,transparent)] transition-colors duration-100',
                  onRowClick && 'cursor-pointer',
                  selected
                    ? 'bg-[var(--ds-selected)] shadow-[inset_2px_0_0_var(--text-main)]'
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
                      'px-3 py-2.5 text-row text-[var(--text-main)] align-middle',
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
