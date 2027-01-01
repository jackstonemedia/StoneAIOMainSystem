import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, List as MenuIcon } from './icons';
import { Button } from './Button';
import { cn } from '../../lib/utils';

/**
 * The one Menu: same drop-down everywhere, groups in the order
 * View / Filter and sort / Data / Setup. Precision spec (measured
 * reference McMenu): panel surface, 14px radius, 6px padding, 6px
 * anchor offset, 32px rows, 13.5px labels, checkmarks for the
 * active item, shortcut hints muted on the right, fade 120ms
 * ease-out, no bounce, full keyboard support
 * (arrows/Home/End/Enter/Space/Esc, roving focus).
 */
export interface MenuItem {
  id: string;
  label: string;
  icon?: ReactNode;
  checked?: boolean;
  danger?: boolean;
  disabled?: boolean;
  /** Shortcut hint, muted right (e.g. "G D", "⌘K"). */
  hint?: string;
  onSelect: () => void;
}

export interface MenuGroup {
  label: 'View' | 'Filter and sort' | 'Data' | 'Setup' | string;
  items: MenuItem[];
}

export function Menu({
  groups,
  label = 'Menu',
  align = 'right',
}: {
  groups: MenuGroup[];
  label?: string;
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const visible = groups.filter((g) => g.items.length > 0);
  const flat = visible.flatMap((g) => g.items);

  const close = (refocus = false) => {
    setOpen(false);
    if (refocus) rootRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
  };

  useEffect(() => {
    if (!open) return;
    // Focus the checked item (or first enabled) on open.
    const start = Math.max(0, flat.findIndex((i) => i.checked && !i.disabled));
    itemRefs.current[start]?.focus();
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (visible.length === 0) return null;

  const onMenuKey = (e: React.KeyboardEvent) => {
    const idx = itemRefs.current.findIndex((el) => el === document.activeElement);
    const move = (next: number) => {
      e.preventDefault();
      const enabled = flat.map((it, i) => (it.disabled ? -1 : i)).filter((i) => i >= 0);
      if (!enabled.length) return;
      const pos = enabled.indexOf(idx);
      const target = next === -Infinity ? enabled[0]
        : next === Infinity ? enabled[enabled.length - 1]
        : enabled[(pos + next + enabled.length) % enabled.length];
      itemRefs.current[target]?.focus();
    };
    if (e.key === 'ArrowDown') move(1);
    else if (e.key === 'ArrowUp') move(-1);
    else if (e.key === 'Home') move(-Infinity);
    else if (e.key === 'End') move(Infinity);
    else if (e.key === 'Escape') { e.preventDefault(); close(true); }
    else if (e.key === 'Tab') setOpen(false);
  };

  let flatIndex = -1;
  return (
    <div ref={rootRef} className="relative shrink-0">
      <Button
        icon={<MenuIcon className="w-4 h-4" aria-hidden />}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {label}
      </Button>
      {open && (
        <div
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKey}
          className={cn(
            'absolute top-full mt-1.5 z-50 min-w-[240px] max-w-[calc(100vw-24px)] max-h-[min(70vh,560px)] overflow-y-auto p-1.5',
            'bg-[var(--ds-panel)] border border-[var(--ds-border)] rounded-[var(--radius-menu)]',
            'shadow-[var(--shadow-luxury)] animate-menu-in',
            align === 'right' ? 'right-0 origin-top-right' : 'left-0 origin-top-left',
          )}
        >
          {visible.map((group, gi) => (
            <div key={group.label} className={gi > 0 ? 'mt-1.5 pt-1.5 border-t border-[var(--ds-border)]' : ''}>
              <p className="px-2.5 pt-1 pb-1 text-caption font-medium text-[var(--ds-text-muted)]">
                {group.label}
              </p>
              {group.items.map((item) => {
                flatIndex += 1;
                const i = flatIndex;
                return (
                  <button
                    key={item.id}
                    ref={(el) => { itemRefs.current[i] = el; }}
                    role="menuitem"
                    aria-checked={item.checked != null ? item.checked : undefined}
                    disabled={item.disabled}
                    onClick={() => {
                      setOpen(false);
                      item.onSelect();
                    }}
                    className={cn(
                      'w-full flex items-center gap-2.5 px-2.5 h-[var(--ds-row-h)] rounded-[var(--radius-row)]',
                      'text-row text-left transition-colors duration-100 cursor-pointer',
                      'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ds-focus-ring)]',
                      'disabled:opacity-45 disabled:cursor-not-allowed',
                      'text-[var(--ds-text-secondary)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-text)] focus:bg-[var(--ds-hover)] focus:text-[var(--ds-text)]',
                      item.checked && 'text-[var(--ds-text)] font-semibold',
                      item.danger && 'font-semibold text-[var(--ds-danger)]',
                    )}
                  >
                    <span className="w-4 shrink-0 flex items-center justify-center text-[var(--ds-text-muted)]">
                      {item.checked ? <Check className="w-4 h-4 text-[var(--ds-text)]" aria-hidden /> : item.icon}
                    </span>
                    <span className="flex-1 truncate">{item.label}</span>
                    {item.hint && (
                      <span aria-hidden className="pl-4 text-caption text-[var(--ds-text-muted)] shrink-0 tabular-nums">
                        {item.hint}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Popover — the shared small-picker surface (Jack 2027-01-01 decision:
 * small actions/pickers = shared dropdown/popover; larger create/edit
 * = right side panel; center modal only for destructive confirm).
 * Same surface/radius/shadow/rows as Menu; Esc + outside click close.
 * Trigger is caller-rendered so row/bulk/filter/stage/tag pickers all
 * share one menu look.
 */
export function Popover({
  trigger,
  children,
  label,
  align = 'left',
  panelClassName,
}: {
  trigger: (props: { open: boolean; toggle: () => void }) => ReactNode;
  children: ReactNode | ((close: () => void) => ReactNode);
  label: string;
  align?: 'left' | 'right';
  panelClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative shrink-0">
      {trigger({ open, toggle: () => setOpen((v) => !v) })}
      {open && (
        <div
          role="menu"
          aria-label={label}
          className={cn(
            'absolute top-full mt-1.5 z-50 min-w-[240px] max-w-[calc(100vw-24px)] max-h-[min(70vh,560px)] overflow-y-auto p-1.5',
            'bg-[var(--ds-panel)] border border-[var(--ds-border)] rounded-[var(--radius-menu)]',
            'shadow-[var(--shadow-luxury)] animate-menu-in',
            align === 'right' ? 'right-0 origin-top-right' : 'left-0 origin-top-left',
            panelClassName,
          )}
        >
          {typeof children === 'function' ? children(() => setOpen(false)) : children}
        </div>
      )}
    </div>
  );
}

/** One popover/menu row — same 32px row, type and hover as Menu items. */
export function PopoverItem({
  children,
  onSelect,
  checked,
  disabled,
  danger,
}: {
  children: ReactNode;
  onSelect: () => void;
  checked?: boolean;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onSelect}
      className={cn(
        'w-full flex items-center gap-2.5 px-2.5 h-[var(--ds-row-h)] rounded-[var(--radius-row)]',
        'text-row text-left transition-colors duration-100 cursor-pointer',
        'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ds-focus-ring)]',
        'disabled:opacity-45 disabled:cursor-not-allowed',
        'text-[var(--ds-text-secondary)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-text)] focus:bg-[var(--ds-hover)] focus:text-[var(--ds-text)]',
        danger && 'font-semibold text-[var(--ds-danger)]',
      )}
    >
      <span className="w-4 shrink-0 flex items-center justify-center text-[var(--ds-text-muted)]">
        {checked ? <Check className="w-4 h-4 text-[var(--ds-text)]" aria-hidden /> : null}
      </span>
      <span className="flex-1 truncate">{children}</span>
    </button>
  );
}

/** Esc-to-close for bespoke-but-tokenized pickers (comboboxes, phone popover). */
export function useEscapeClose(open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, close]);
}
