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
    'inline-flex h-7 items-center px-2.5 rounded-[var(--radius-control)] text-caption font-medium text-[var(--ds-text-secondary)] ' +
    'hover:text-text-main hover:bg-[var(--ds-hover)] transition-colors duration-100 cursor-pointer ' +
    'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ds-focus-ring)] ' +
    'disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-[var(--ds-text-secondary)]';

  return (
    <nav aria-label={label} className={`flex items-center gap-1 ${className}`}>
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
            className={`min-w-[28px] h-7 px-2 rounded-[var(--radius-control)] text-caption transition-colors duration-100 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ds-focus-ring)] ${
              p === page
                ? 'bg-[var(--ds-selected)] text-[var(--ds-text)] font-semibold'
                : 'font-medium text-[var(--ds-text-secondary)] hover:text-text-main hover:bg-[var(--ds-hover)]'
            }`}
          >
            {p}
          </button>
        ) : (
          <span key={`gap-${i}`} className="px-1 text-caption text-text-muted" aria-hidden="true">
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
