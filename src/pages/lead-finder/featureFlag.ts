/**
 * Lead Finder flags (Stream 3 UI, Lead Database MVP).
 *
 * Kept in this folder — not src/config/features.ts — because this stream
 * owns only src/pages/lead-finder/* plus route/nav wiring. When the
 * feature graduates, fold `leadFinder` into FEATURES there and delete
 * this file (one import change in App.tsx + Sidebar.tsx).
 *
 * - VITE_FEATURE_LEAD_FINDER=true   → route + sidebar item exist.
 *   Default off: feature invisible, existing surfaces unchanged
 *   (blueprint build rule; never reuse VITE_FEATURE_LEADS — that is the
 *   parked Lead Studio scraper).
 * - VITE_LEAD_FINDER_DEMO_DATA=true (dev builds only) → the page runs
 *   against fictional in-memory demo data instead of /api/lead-finder.
 *   The page shows a permanent demo banner in this mode. Demo data can
 *   never appear in a production build: `import.meta.env.DEV` gates it.
 */
const env = ((import.meta as any).env || {}) as Record<string, string | undefined>;

export const LEAD_FINDER_ENABLED = env.VITE_FEATURE_LEAD_FINDER === 'true';

export const LEAD_FINDER_DEMO_DATA =
  Boolean((import.meta as any).env?.DEV) && env.VITE_LEAD_FINDER_DEMO_DATA === 'true';
