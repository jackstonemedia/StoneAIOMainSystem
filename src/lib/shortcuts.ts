/**
 * Global keyboard shortcuts (Phase 1 shell).
 * Cmd/Ctrl+K command palette, "?" shortcut help, and G-then-key
 * navigation (press G, then a letter within 900ms). Pure map +
 * helpers so the shell, palette hints, and help dialog stay in sync.
 */
export interface GoShortcut {
  key: string;
  label: string;
  path: string;
}

export const GO_SHORTCUTS: GoShortcut[] = [
  { key: 'd', label: 'Dashboard', path: '/dashboard' },
  { key: 'c', label: 'Contacts', path: '/crm/contacts' },
  { key: 'o', label: 'Opportunities', path: '/crm/opportunities' },
  { key: 'i', label: 'Inbox', path: '/conversations' },
  { key: 'a', label: 'AI Agent', path: '/assistant' },
  { key: 'e', label: 'Email Marketing', path: '/email-marketing' },
  { key: 'w', label: 'Workflows', path: '/automations' },
  { key: 'j', label: 'Jobs', path: '/sales/jobs' },
  { key: 'l', label: 'Calendar', path: '/business/calendar' },
  { key: 's', label: 'Settings', path: '/settings' },
];

export const GO_WINDOW_MS = 900;

export function goShortcutFor(key: string): GoShortcut | undefined {
  return GO_SHORTCUTS.find((g) => g.key === key.toLowerCase());
}

/** True when the event target is a text-entry surface (shortcuts off). */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export const isMacPlatform = (): boolean =>
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

export const modKeyLabel = (): string => (isMacPlatform() ? '⌘' : 'Ctrl');
