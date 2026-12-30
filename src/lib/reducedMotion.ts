/**
 * JS side of prefers-reduced-motion (CSS side lives in index.css).
 * Smooth scrolling is not controlled by CSS when requested from JS, so
 * every programmatic scroll asks here first.
 */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function scrollBehavior(): ScrollBehavior {
  return prefersReducedMotion() ? 'auto' : 'smooth';
}
