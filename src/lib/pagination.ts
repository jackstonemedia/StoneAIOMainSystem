/**
 * Pure pagination helpers shared by list pages (email campaigns, templates,
 * audience, analytics, ad campaigns). Pages are 1-based. Everything clamps:
 * a stale page number after filtering/deleting can never render an empty
 * page while rows exist.
 */

export function totalPagesFor(totalItems: number, pageSize: number): number {
  if (pageSize <= 0) return 1;
  return Math.max(1, Math.ceil(Math.max(0, totalItems) / pageSize));
}

export function clampPage(page: number, totalItems: number, pageSize: number): number {
  const total = totalPagesFor(totalItems, pageSize);
  if (!Number.isFinite(page)) return 1;
  return Math.min(Math.max(1, Math.floor(page)), total);
}

export interface PageSlice<T> {
  /** Rows visible on the (clamped) current page. */
  rows: T[];
  /** Clamped 1-based page actually shown. */
  page: number;
  totalPages: number;
  totalItems: number;
  /** 1-based index of first visible row, 0 when empty. */
  from: number;
  /** 1-based index of last visible row, 0 when empty. */
  to: number;
}

export function paginate<T>(items: readonly T[], page: number, pageSize: number): PageSlice<T> {
  const totalItems = items.length;
  const totalPages = totalPagesFor(totalItems, pageSize);
  const clamped = clampPage(page, totalItems, pageSize);
  const start = (clamped - 1) * pageSize;
  const rows = items.slice(start, start + pageSize);
  return {
    rows,
    page: clamped,
    totalPages,
    totalItems,
    from: rows.length === 0 ? 0 : start + 1,
    to: rows.length === 0 ? 0 : start + rows.length,
  };
}

/**
 * Windowed page-number list for the pager: first, last, and current ±1,
 * with '…' gaps. e.g. pageWindow(5, 10) → [1, '…', 4, 5, 6, '…', 10].
 */
export function pageWindow(page: number, totalPages: number): Array<number | '…'> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const current = Math.min(Math.max(1, page), totalPages);
  const wanted = [1, current - 1, current, current + 1, totalPages]
    .filter(p => p >= 1 && p <= totalPages);
  const unique = [...new Set(wanted)].sort((a, b) => a - b);
  const out: Array<number | '…'> = [];
  unique.forEach((p, i) => {
    if (i > 0 && p - unique[i - 1] > 1) out.push('…');
    out.push(p);
  });
  return out;
}
