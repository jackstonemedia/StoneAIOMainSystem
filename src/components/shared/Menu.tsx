import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Menu as MenuIcon } from 'lucide-react';
import { Button } from './Button';
import { cn } from '../../lib/utils';

/**
 * The one Menu (Outline Steps 2.3/2.4): same drop-down everywhere, groups
 * in the order View / Filter and sort / Data / Setup. Empty groups drop.
 *
 * Enterprise menu behaviour (2026-12-30): opening moves focus to the
 * checked (or first enabled) item; ArrowUp/ArrowDown/Home/End and
 * type-ahead move within the menu; Escape and selection return focus to
 * the trigger; Tab closes and lets focus continue; a menu that would run
 * off the bottom of the viewport flips above its trigger and scrolls
 * internally past a max height. Checked items are menuitemradio.
 */
export interface MenuItem {
  id: string;
  label: string;
  icon?: ReactNode;
  checked?: boolean;
  danger?: boolean;
  disabled?: boolean;
  /** Keyboard hint shown right-aligned, e.g. "E" or "⌘K". Display only. */
  hint?: string;
  onSelect: () => void;
}

export interface MenuGroup {
  label: 'View' | 'Filter and sort' | 'Data' | 'Setup' | string;
  items: MenuItem[];
}

function MenuItems({ groups, onPick }: { groups: MenuGroup[]; onPick: (item: MenuItem) => void }) {
  return (
    <>
      {groups.map((group, gi) => (
        <div key={`${group.label}-${gi}`} role="group" aria-label={group.label} className={gi > 0 ? 'mt-1.5 pt-1.5 border-t border-[var(--border)]' : ''}>
          <p aria-hidden className="px-3 pt-1 pb-1 text-caption font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">
            {group.label}
          </p>
          {group.items.map((item) => (
            <button
              key={item.id}
              type="button"
              role={item.checked !== undefined ? 'menuitemradio' : 'menuitem'}
              aria-checked={item.checked !== undefined ? item.checked : undefined}
              disabled={item.disabled}
              data-menu-item={item.id}
              onClick={() => onPick(item)}
              className={cn(
                'w-full flex items-center gap-2.5 px-3 min-h-[var(--ds-control-h)] text-[length:var(--text-body)] leading-[18px] text-left',
                'transition-colors duration-100 cursor-pointer',
                'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--ds-focus-ring)]',
                'disabled:opacity-45 disabled:cursor-not-allowed',
                'text-[var(--text-main)] hover:bg-[var(--surface-hover)] focus:bg-[var(--surface-hover)]',
                item.danger && 'font-semibold',
              )}
            >
              <span className="w-4 shrink-0 flex items-center justify-center text-[var(--text-muted)]">
                {item.checked ? <Check className="w-4 h-4 text-[var(--text-main)]" aria-hidden /> : item.icon}
              </span>
              <span className="flex-1 truncate">{item.label}</span>
              {item.hint && <kbd className="ds-kbd shrink-0">{item.hint}</kbd>}
            </button>
          ))}
        </div>
      ))}
    </>
  );
}

const MENU_SURFACE =
  'z-50 min-w-[236px] max-w-[calc(100vw-24px)] max-h-[min(70vh,480px)] overflow-y-auto overscroll-contain py-1.5 ' +
  'bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] shadow-[var(--shadow-luxury)] animate-menu-in';

/** Arrow/Home/End/type-ahead handling shared by Menu and ContextMenu. */
function useMenuKeyboard(
  open: boolean,
  menuRef: React.RefObject<HTMLDivElement | null>,
  close: (returnFocus: boolean) => void,
) {
  const typeahead = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  useEffect(() => {
    if (!open) return;
    const items = () =>
      Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[data-menu-item]:not(:disabled)') ?? []);
    const checked = menuRef.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]:not(:disabled)');
    (checked ?? items()[0])?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); return; }
      if (e.key === 'Tab') { close(false); return; }
      const list = items();
      if (list.length === 0) return;
      const idx = list.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); list[(idx + 1) % list.length]?.focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); list[(idx - 1 + list.length) % list.length]?.focus(); }
      else if (e.key === 'Home') { e.preventDefault(); list[0]?.focus(); }
      else if (e.key === 'End') { e.preventDefault(); list[list.length - 1]?.focus(); }
      else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const now = Date.now();
        const text = (now - typeahead.current.at < 600 ? typeahead.current.text : '') + e.key.toLowerCase();
        typeahead.current = { text, at: now };
        const hit = list.find((el) => el.textContent?.trim().toLowerCase().startsWith(text));
        if (hit) { e.preventDefault(); hit.focus(); }
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
}

export function Menu({
  groups, label = 'Menu', align = 'right', icon, compact = false, triggerClassName,
}: {
  groups: MenuGroup[];
  label?: string;
  align?: 'left' | 'right';
  icon?: ReactNode;
  /** Hide the trigger label below 2xl (icon + aria-label remain). */
  compact?: boolean;
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [flipUp, setFlipUp] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const visible = groups.filter((g) => g.items.length > 0);
  const close = (returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus({ preventScroll: true });
  };
  useMenuKeyboard(open, menuRef, close);

  useLayoutEffect(() => {
    if (!open || !rootRef.current || !menuRef.current) return;
    const trigger = rootRef.current.getBoundingClientRect();
    const menuH = menuRef.current.offsetHeight;
    setFlipUp(trigger.bottom + menuH + 8 > window.innerHeight && trigger.top > menuH);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  if (visible.length === 0) return null;
  return (
    <div ref={rootRef} className="relative shrink-0">
      <Button
        ref={triggerRef}
        icon={icon ?? <MenuIcon className="w-4 h-4" aria-hidden />}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={compact ? label : undefined}
        title={compact ? label : undefined}
        className={triggerClassName}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !open) { e.preventDefault(); setOpen(true); }
        }}
      >
        <span className={compact ? 'hidden 2xl:inline' : undefined}>{label}</span>
      </Button>
      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={label}
          className={cn('absolute', MENU_SURFACE,
            flipUp ? 'bottom-full mb-1.5 origin-bottom' : 'top-full mt-1.5 origin-top',
            align === 'right' ? 'right-0' : 'left-0')}
        >
          <MenuItems groups={visible} onPick={(item) => { close(true); item.onSelect(); }} />
        </div>
      )}
    </div>
  );
}

/**
 * Right-click context menu at a fixed point, clamped to the viewport.
 * Same items, keyboard, and surface as Menu. Caller owns open state;
 * Escape/outside-click/scroll close it, focus returns to where it was.
 */
export function ContextMenu({ x, y, label, groups, onClose }: {
  x: number; y: number; label: string; groups: MenuGroup[]; onClose: () => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const returnTo = useRef<Element | null>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  useEffect(() => { returnTo.current = document.activeElement; }, []);
  const close = (returnFocus: boolean) => {
    onClose();
    if (returnFocus && returnTo.current instanceof HTMLElement) returnTo.current.focus({ preventScroll: true });
  };
  useMenuKeyboard(true, menuRef, close);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({
      left: Math.max(8, Math.min(x, window.innerWidth - r.width - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - r.height - 8)),
    });
  }, [x, y]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onClose();
    };
    const onScroll = () => onClose();
    document.addEventListener('mousedown', onDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [onClose]);

  const visible = groups.filter((g) => g.items.length > 0);
  if (visible.length === 0) return null;
  return (
    <div ref={menuRef} role="menu" aria-label={label}
      className={cn('fixed origin-top-left', MENU_SURFACE)}
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(e) => e.preventDefault()}>
      <MenuItems groups={visible} onPick={(item) => { close(true); item.onSelect(); }} />
    </div>
  );
}
