import { useEffect, useRef, useState } from 'react';

/**
 * Infinite-scroll render window for client-loaded lists (Contacts
 * standard: no pagination/bottom bar, more rows load as you scroll).
 * Selection logic stays with the page and covers every matching item,
 * not just the rendered window.
 */
export function useInfiniteWindow(total: number, pageSize = 50) {
  const [visible, setVisible] = useState(pageSize);
  const sentinelRef = useRef<HTMLDivElement>(null);

  // A new filter/search shrinks the list — restart the window.
  useEffect(() => {
    setVisible(pageSize);
  }, [total, pageSize]);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisible((v) => Math.min(total, v + pageSize));
        }
      },
      { rootMargin: '400px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [total, pageSize, visible]);

  return { visibleCount: Math.min(visible, total), sentinelRef, hasMore: visible < total };
}
