import { describe, expect, it } from 'vitest';
import { clampPage, paginate, pageWindow, totalPagesFor } from '../pagination';

describe('pagination helpers', () => {
  it('computes total pages, minimum 1', () => {
    expect(totalPagesFor(0, 20)).toBe(1);
    expect(totalPagesFor(1, 20)).toBe(1);
    expect(totalPagesFor(20, 20)).toBe(1);
    expect(totalPagesFor(21, 20)).toBe(2);
    expect(totalPagesFor(95, 20)).toBe(5);
  });

  it('slices the requested page with honest from/to', () => {
    const items = Array.from({ length: 45 }, (_, i) => i + 1);
    const p2 = paginate(items, 2, 20);
    expect(p2.rows).toEqual(items.slice(20, 40));
    expect(p2.from).toBe(21);
    expect(p2.to).toBe(40);
    expect(p2.totalPages).toBe(3);
    const p3 = paginate(items, 3, 20);
    expect(p3.rows).toHaveLength(5);
    expect(p3.from).toBe(41);
    expect(p3.to).toBe(45);
  });

  it('clamps stale pages after filtering shrinks the list', () => {
    const items = [1, 2, 3];
    const slice = paginate(items, 9, 20);
    expect(slice.page).toBe(1);
    expect(slice.rows).toEqual([1, 2, 3]);
    expect(clampPage(0, 100, 20)).toBe(1);
    expect(clampPage(-4, 100, 20)).toBe(1);
    expect(clampPage(Number.NaN, 100, 20)).toBe(1);
  });

  it('empty list reports 0–0 of 0 on page 1', () => {
    const slice = paginate([], 4, 20);
    expect(slice).toMatchObject({ rows: [], page: 1, totalPages: 1, from: 0, to: 0 });
  });

  it('windows page numbers with gaps', () => {
    expect(pageWindow(1, 1)).toEqual([1]);
    expect(pageWindow(3, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(pageWindow(1, 10)).toEqual([1, 2, '…', 10]);
    expect(pageWindow(5, 10)).toEqual([1, '…', 4, 5, 6, '…', 10]);
    expect(pageWindow(10, 10)).toEqual([1, '…', 9, 10]);
  });
});
