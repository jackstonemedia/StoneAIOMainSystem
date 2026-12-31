import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Check } from './icons';
import { cn } from '../../lib/utils';
import { GO_SHORTCUTS, modKeyLabel } from '../../lib/shortcuts';

/**
 * Shell primitives — the consumable surface for every page lane.
 * Geometry/type/motion come from the --ds-* tokens in index.css and
 * the precision spec (macro-precision-sweep-2026-12-31/SPEC.md),
 * measured on AI Agent / Calendar / Inbox / Conversations: 200px
 * labeled main sidebar, flush edge-to-edge workspace (Jack,
 * 2026-12-31: no inset/rounded floating shell), no global
 * top bar, Phosphor icons, Inter + Roboto Slab. Sidebar rows are
 * 32px on a 34px pitch with 13.5px labels, section headers
 * sentence-case 13px medium secondary, the create action is
 * NewButton (shared/Button.tsx). Radius 8 rows+inputs / 14 menus /
 * 12 cards / 20 modals / 24 composer / full pills, hover
 * 100ms background-only, menus 120ms, modals 160ms, ease-out.
 *
 * Page-lane APIs (import from '../shared' or '../shared/shell'):
 *   <SidebarRow icon={<PhIcon icon={EnvelopeSimple} size={18} />}
 *               label="Inbox" selected unread onClick={…} />
 *   <SectionHeader label="Library" action={…} />
 *   <NewButton onClick={…} />            (shared/Button.tsx)
 * ShellRow / ShellSectionLabel are the original names, kept as aliases.
 */

/** Muted shortcut hint, right-aligned in menus/rows/palette. */
export function ShortcutHint({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('ml-auto shrink-0 pl-4 text-caption text-[var(--ds-text-muted)] tabular-nums', className)}
    >
      {children}
    </span>
  );
}

export interface ShellRowProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon?: ReactNode;
  label: ReactNode;
  /** 13px secondary line under the label (row grows to 36px+). */
  secondary?: ReactNode;
  /** 12px meta text on the right (time, count). */
  meta?: ReactNode;
  /** Shortcut hint shown muted on the right, e.g. "G D". */
  hint?: string;
  selected?: boolean;
  checked?: boolean;
  unread?: boolean;
  danger?: boolean;
  size?: 'row' | 'lg';
}

/** One 32px sidebar row (44px with a secondary line): nav, menu, list, palette. */
export function ShellRow({
  icon, label, secondary, meta, hint, selected, checked, unread, danger,
  size = 'row', className, type = 'button', ...rest
}: ShellRowProps) {
  return (
    <button
      type={type}
      aria-current={selected ? 'page' : undefined}
      className={cn(
        'group flex w-full items-center gap-2.5 rounded-[var(--radius-row)] px-3 text-left',
        'text-row transition-colors duration-100 cursor-pointer',
        'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ds-focus-ring)]',
        'disabled:opacity-45 disabled:cursor-not-allowed',
        size === 'lg' || secondary ? 'min-h-[44px] py-1' : 'h-[var(--ds-row-h)]',
        selected
          ? 'bg-[var(--ds-selected)] text-[var(--ds-text)] font-medium'
          : 'text-[var(--ds-text-secondary)] font-medium hover:bg-[var(--ds-hover)] hover:text-[var(--ds-text)]',
        danger && 'font-semibold text-[var(--ds-danger)]',
        className,
      )}
      {...rest}
    >
      {(icon || checked != null) && (
        <span className="flex w-4 shrink-0 items-center justify-center text-[var(--ds-text-muted)]">
          {checked ? <Check size={16} weight="bold" className="text-[var(--ds-text)]" aria-hidden /> : icon}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate">{label}</span>
        {secondary && (
          <span className="block truncate text-meta-sm font-normal text-[var(--ds-text-muted)]">
            {secondary}
          </span>
        )}
      </span>
      {unread && <span aria-label="Unread" className="h-2 w-2 shrink-0 rounded-full bg-[var(--ds-accent)]" />}
      {meta && <span className="shrink-0 text-caption text-[var(--ds-text-muted)] tabular-nums">{meta}</span>}
      {hint && <ShortcutHint>{hint}</ShortcutHint>}
    </button>
  );
}

export interface SectionHeaderProps {
  /** Sentence-case section name, e.g. "Library", "Saved views". */
  label?: ReactNode;
  children?: ReactNode;
  /** Right-aligned quiet action (e.g. a Plus icon button). */
  action?: ReactNode;
  className?: string;
}

/**
 * The one sidebar section header: sentence-case 13px medium secondary
 * text (never uppercase micro-labels), optional right action.
 * `<SectionHeader label="Library" />` or children as the label.
 */
export function SectionHeader({ label, children, action, className }: SectionHeaderProps) {
  return (
    <div className={cn('flex items-center gap-2 px-3 pt-[18px] pb-1.5 first:pt-2', className)}>
      <p className="min-w-0 flex-1 truncate text-body font-medium leading-5 tracking-[0.02em] text-[var(--ds-text-secondary)]">
        {label ?? children}
      </p>
      {action}
    </div>
  );
}

/** Original name, kept for existing callers — same component. */
export const ShellSectionLabel = SectionHeader;
/** Sidebar-row name for page lanes — same component as ShellRow. */
export const SidebarRow = ShellRow;

/** Composer surface: 24px radius, panel fill, accent focus ring. */
export function ComposerShell({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'rounded-[var(--radius-composer)] border border-[var(--ds-border)] bg-[var(--ds-composer)]',
        'focus-within:border-[var(--ds-accent)] focus-within:shadow-[0_0_0_2px_var(--ds-accent-soft)]',
        'transition-[border-color,box-shadow] duration-100',
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Full-pill chip (tags, filters, status). */
export function Pill({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-6 items-center gap-1 rounded-[var(--radius-pill)] px-2.5',
        'bg-[var(--ds-raised)] text-caption font-medium text-[var(--ds-text-secondary)]',
        className,
      )}
    >
      {children}
    </span>
  );
}

/**
 * Page skeleton — loading is never a blank screen. Mirrors the shell:
 * 40px header strip + 36px rows. Use as Suspense fallback / list load.
 */
export function PageSkeleton({ rows = 8, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="flex h-full w-full flex-col bg-[var(--ds-app)]">
      <div className="flex h-[var(--ds-header-h)] shrink-0 items-center gap-3 border-b border-[var(--ds-border)] px-4">
        <div className="skeleton h-4 w-36" />
        <div className="skeleton ml-auto h-8 w-24" />
      </div>
      <div aria-hidden className="flex-1 overflow-hidden px-4 py-3">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex h-[var(--ds-row-h-lg)] items-center gap-3">
            <div className="skeleton h-4 w-4 shrink-0" />
            <div className="skeleton h-3.5" style={{ width: `${180 + ((i * 53) % 160)}px`, maxWidth: '55%' }} />
            <div className="skeleton ml-auto hidden h-3.5 w-16 sm:block" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** "?" keyboard-shortcut help (modal 20px radius, 160ms). */
export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  const mod = modKeyLabel();
  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center px-4 pt-[10vh]" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
      <div className="absolute inset-0 bg-[var(--ds-overlay)] animate-fade-in" onClick={onClose} />
      <div className="animate-modal-in relative w-full max-w-md overflow-hidden rounded-[var(--radius-modal)] border border-[var(--ds-border)] bg-[var(--ds-panel)] shadow-[var(--shadow-luxury)]">
        <div className="flex h-[var(--ds-header-h)] items-center justify-between border-b border-[var(--ds-border)] px-4">
          <h2 className="text-body-lg font-semibold text-[var(--ds-text)]">Keyboard shortcuts</h2>
          <ShortcutHint>Esc</ShortcutHint>
        </div>
        <div className="max-h-[60vh] overflow-y-auto p-2">
          <ShellRow label="Command palette" hint={`${mod} K`} onClick={onClose} />
          <ShellRow label="Keyboard shortcuts" hint="?" onClick={onClose} />
          <ShellSectionLabel>Go to — press G, then</ShellSectionLabel>
          {GO_SHORTCUTS.map((g) => (
            <ShellRow key={g.key} label={g.label} hint={`G ${g.key.toUpperCase()}`} onClick={onClose} />
          ))}
        </div>
      </div>
    </div>
  );
}
