import { pageWindow } from '../../lib/pagination';

interface PaginationProps {
  /** Clamped 1-based current page. */
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  /** Accessible name, e.g. "Campaign pages". */
  label?: string;
  className?: string;
}

/**
 * Shared Prev/Next pager for list footers. Renders nothing when there is
 * only one page — a pager that cannot move is decoration, and footers keep
 * their honest "Showing X–Y of Z" count text instead.
 */
export default function Pagination({ page, totalPages, onPageChange, label = 'Pages', className = '' }: PaginationProps) {
  if (totalPages <= 1) return null;

  const btn =
    'px-2.5 py-1 rounded-[6px] border border-border text-[12px] font-medium text-text-muted ' +
    'hover:text-text-main hover:bg-surface-hover transition-colors ' +
    'disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-text-muted';

  return (
    <nav aria-label={label} className={`flex items-center gap-1.5 font-semibold ${className}`}>
      <button
        type="button"
        className={btn}
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
        aria-label="Previous page"
      >
        Prev
      </button>
      {pageWindow(page, totalPages).map((p, i) =>
        typeof p === 'number' ? (
          <button
            key={p}
            type="button"
            onClick={() => onPageChange(p)}
            aria-label={`Page ${p}`}
            aria-current={p === page ? 'page' : undefined}
            className={`min-w-[28px] h-7 px-2 rounded-[6px] text-[12px] font-bold transition-colors ${
              p === page
                ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] shadow-sm'
                : 'border border-border text-text-muted hover:text-text-main hover:bg-surface-hover'
            }`}
          >
            {p}
          </button>
        ) : (
          <span key={`gap-${i}`} className="px-1 text-[12px] text-text-muted" aria-hidden="true">
            …
          </span>
        ),
      )}
      <button
        type="button"
        className={btn}
        disabled={page >= totalPages}
        onClick={() => onPageChange(page + 1)}
        aria-label="Next page"
      >
        Next
      </button>
    </nav>
  );
}
