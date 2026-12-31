/**
 * Conversations tree state (Macro-standard shell): section order,
 * collapse, and favorites. There is no server API for tree layout or
 * favorites yet, so these persist in localStorage on this device only
 * — the UI says so plainly where it matters. Pure helpers, unit-tested.
 */

import type { CSSProperties } from 'react';

export type SectionId = 'favorites' | 'direct' | 'team' | 'channels' | 'external';

export const SECTION_LABELS: Record<SectionId, string> = {
  favorites: 'Favorites',
  direct: 'Direct messages',
  team: 'Team',
  channels: 'Channels',
  external: 'External',
};

export const DEFAULT_SECTION_ORDER: SectionId[] = [
  'favorites',
  'direct',
  'team',
  'channels',
  'external',
];

/** A tree item identity, e.g. `external:legacy:abc`, `team:xyz`, `dm:user1`. */
export type TreeItemKey = string;

export interface TreeState {
  order: SectionId[];
  collapsed: Partial<Record<SectionId, boolean>>;
  favorites: TreeItemKey[];
}

export const DEFAULT_TREE_STATE: TreeState = {
  order: [...DEFAULT_SECTION_ORDER],
  collapsed: {},
  favorites: [],
};

const STORAGE_KEY = 'stone-conversations-tree-v1';

export function loadTreeState(storage: Pick<Storage, 'getItem'> | null): TreeState {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_TREE_STATE, order: [...DEFAULT_SECTION_ORDER] };
    const parsed = JSON.parse(raw) as Partial<TreeState>;
    const order = (parsed.order ?? []).filter((s): s is SectionId =>
      DEFAULT_SECTION_ORDER.includes(s as SectionId),
    );
    for (const s of DEFAULT_SECTION_ORDER) if (!order.includes(s)) order.push(s);
    return {
      order,
      collapsed: parsed.collapsed ?? {},
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites.filter((f) => typeof f === 'string') : [],
    };
  } catch {
    return { ...DEFAULT_TREE_STATE, order: [...DEFAULT_SECTION_ORDER] };
  }
}

export function saveTreeState(storage: Pick<Storage, 'setItem'> | null, state: TreeState): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* layout preference only — never block the page on it */
  }
}

/** Move `dragged` to sit where `target` is (drag reorder of sections). */
export function reorderSections(order: SectionId[], dragged: SectionId, target: SectionId): SectionId[] {
  if (dragged === target) return order;
  const from = order.indexOf(dragged);
  const to = order.indexOf(target);
  if (from < 0 || to < 0) return order;
  const next = [...order];
  next.splice(from, 1);
  next.splice(to, 0, dragged);
  return next;
}

export function toggleFavorite(favorites: TreeItemKey[], key: TreeItemKey): TreeItemKey[] {
  return favorites.includes(key) ? favorites.filter((f) => f !== key) : [...favorites, key];
}

export function filterBySearch<T>(items: T[], query: string, label: (item: T) => string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  return items.filter((item) => label(item).toLowerCase().includes(q));
}

/**
 * Backend gaps, stated in one place so every surface says the same
 * honest thing. Verified against the live routes on origin/main
 * f8d4efb: /api/inbox has unified external threads, inbox teams,
 * live-chat channels, members, canned responses, templates — it has
 * NO internal team-chat / DM / group-DM / call / reaction / thread-
 * reply / pin / attachment-upload API.
 */
export const NOT_BUILT = {
  directMessage:
    'Direct messages are not built yet — there is no DM backend in Stone AIO today. This person is a real workspace member; messaging them here will turn on when the DM service ships.',
  groupDm: 'Group DMs are not built yet — no backend exists for them today.',
  call: 'Calls are not built yet — there is no calling backend in Stone AIO today.',
  teamChat:
    'Internal team chat is not built yet. This team is real (it routes customer conversations); its routed customer conversations are below.',
  channelChat:
    'Internal channel chat is not built yet. This is a real customer live-chat channel; conversations that came through it are below.',
  reactions: 'Reactions are not built yet — no reaction API exists on these messages.',
  threadReplies: 'Threaded replies are not built yet — replies stay in the main stream.',
  pins: 'Pinning is not built yet — no pin API exists on these messages.',
  attachments:
    'Attachments are not available on this conversation yet — the unified inbox API does not return or accept files.',
  notifications:
    'Per-conversation notification settings are not built yet — nothing to configure here today.',
  mention:
    'Mentions do not notify anyone yet — there is no mention delivery on this surface. The @name is plain text in your message.',
} as const;

/** Page-local palette (spec): dark neutrals, white primary. */
export const MC_VARS = {
  '--mc-bg': '#121212',
  '--mc-panel': '#171717',
  '--mc-sidebar': '#121212',
  '--mc-raised': '#171717',
  '--mc-hover': '#1F1F1F',
  '--mc-border': '#262626',
  '--mc-sidebar-border': '#1A1A1A',
  '--mc-text': '#FFFFFF',
  '--mc-secondary': '#E8E8E8',
  '--mc-muted': '#A3A3A3',
  '--mc-primary': '#FFFFFF',
  '--mc-on-primary': '#0E0E0E',
  '--mc-danger': '#F0A3A3',
  '--mc-danger-bg': '#5A2323',
  '--mc-danger-bg-hover': '#6B2A2A',
  '--mc-scrim': 'rgba(0,0,0,0.6)',
  '--mc-shadow': '0 16px 40px rgba(0,0,0,0.55)',
  '--mc-shadow-lg': '0 24px 60px rgba(0,0,0,0.6)',
  '--mc-shadow-sm': '0 8px 24px rgba(0,0,0,0.45)',
} as CSSProperties;
