/**
 * Full-bleed page structure rule (Jack approved Contacts 2026-12-18).
 * Sidebar/top/bottom bars unchanged; content flush edge-to-edge to the bars,
 * no floating panel (margins + rounded + border + shadow + ring), thin dividers,
 * Inbox Dark palette via theme tokens. Contacts.tsx is the reference.
 */
export const FULL_BLEED_SCROLL = 'flex-1 overflow-auto w-full bg-bg relative z-10';
export const FULL_BLEED_SCROLL_COL = 'flex-1 overflow-auto w-full bg-bg relative z-10 flex flex-col';
export const FULL_BLEED_FLEX = 'flex-1 overflow-hidden w-full bg-bg relative z-10 flex min-h-0';
export const FULL_BLEED_DETAIL = 'flex-1 flex w-full bg-bg overflow-hidden min-h-0';

/** Prose bound to theme tokens (AI chat fix §12.56) — never dark:prose-invert (OS-keyed). */
export const PROSE_THEME =
  'prose prose-sm max-w-none text-text-main [--tw-prose-body:var(--text-main)] [--tw-prose-headings:var(--text-main)] [--tw-prose-bold:var(--text-main)] [--tw-prose-code:var(--text-main)] [--tw-prose-lead:var(--text-main)] [--tw-prose-links:var(--accent-blue)] [--tw-prose-bullets:var(--text-muted)] [--tw-prose-counters:var(--text-muted)] [--tw-prose-quotes:var(--text-muted)] [--tw-prose-captions:var(--text-muted)] [--tw-prose-hr:var(--border)] [--tw-prose-quote-borders:var(--border)] [--tw-prose-th-borders:var(--border)] [--tw-prose-td-borders:var(--border)]';
