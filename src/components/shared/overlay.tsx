import {
  cloneElement, isValidElement, useCallback, useEffect, useId, useRef, useState,
  type ReactElement, type ReactNode, type RefObject,
} from 'react';
import { Check } from 'lucide-react';
import { cn } from '../../lib/utils';
import type { MenuItem } from './Menu';

/**
 * Overlay ins/outs (enterprise): one behavior set for every dropdown,
 * context menu, popover, tooltip, drawer, modal and palette —
 * enter/exit transitions (restrained: 120–180ms, opacity + ≤4px/scale),
 * focus trap + focus return, Escape closes the top layer only,
 * scroll lock for modal layers, outside-click close, reduced-motion
 * honored in index.css. No layer invents its own rules.
 */

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export function focusableIn(root: HTMLElement | null): HTMLElement[] {
  if (!root) return [];
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => !el.hasAttribute('disabled') && el.offsetParent !== null || el === document.activeElement,
  );
}

/** Keep a closing layer mounted long enough to play its exit transition. */
export function useOverlayPresence(open: boolean, exitMs = 140) {
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    if (open) { setMounted(true); setClosing(false); return; }
    if (!mounted) return;
    setClosing(true);
    const t = setTimeout(() => { setMounted(false); setClosing(false); }, exitMs);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  return { mounted, closing };
}

/** Trap Tab inside `ref` while open; restore focus to the opener on close. */
export function useFocusTrap(ref: RefObject<HTMLElement | null>, open: boolean, initialFocus?: 'first' | 'container') {
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!open) return;
    opener.current = document.activeElement as HTMLElement | null;
    const root = ref.current;
    const t = setTimeout(() => {
      if (!root || root.contains(document.activeElement)) return;
      const target = initialFocus === 'container' ? root : focusableIn(root)[0] ?? root;
      target.focus?.();
    }, 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !root) return;
      const items = focusableIn(root);
      if (items.length === 0) { e.preventDefault(); return; }
      const first = items[0]; const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      clearTimeout(t);
      document.removeEventListener('keydown', onKey, true);
      const el = opener.current;
      if (el && document.contains(el)) el.focus?.();
    };
  }, [open, ref, initialFocus]);
}

let scrollLocks = 0;
let prevOverflow = '';
/** Lock body scroll while a modal layer is open (nested-safe). */
export function useScrollLock(open: boolean) {
  useEffect(() => {
    if (!open) return;
    if (scrollLocks === 0) { prevOverflow = document.body.style.overflow; document.body.style.overflow = 'hidden'; }
    scrollLocks += 1;
    return () => {
      scrollLocks -= 1;
      if (scrollLocks === 0) document.body.style.overflow = prevOverflow;
    };
  }, [open]);
}

/** Escape closes only when this layer is the topmost open layer. */
const layerStack: symbol[] = [];
export function useEscapeClose(open: boolean, onClose: () => void) {
  const id = useRef(Symbol('layer'));
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const key = id.current;
    layerStack.push(key);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && layerStack[layerStack.length - 1] === key) {
        e.stopPropagation();
        closeRef.current();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      const i = layerStack.indexOf(key);
      if (i >= 0) layerStack.splice(i, 1);
    };
  }, [open]);
}

/** Shared menu-item row (dropdown + context menu render identically). */
export function MenuItemRow({ item, onClose }: { item: MenuItem; onClose: () => void }) {
  return (
    <button
      type="button"
      role={item.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'}
      aria-checked={item.checked}
      disabled={item.disabled}
      data-menu-item={item.id}
      onClick={() => { onClose(); item.onSelect(); }}
      className={cn(
        'w-full flex items-center gap-2.5 px-3 min-h-[var(--ds-control-h)] text-[length:var(--text-body)] leading-[18px] text-left',
        'transition-colors duration-100 cursor-pointer outline-none',
        'hover:bg-[var(--surface-hover)] focus:bg-[var(--surface-hover)]',
        'focus:shadow-[inset_2px_0_0_var(--ds-focus-ring)]',
        'disabled:opacity-45 disabled:cursor-not-allowed',
        'text-[var(--text-main)]',
        item.danger && 'font-semibold',
      )}
    >
      <span className="w-4 shrink-0 flex items-center justify-center text-[var(--text-muted)]">
        {item.checked ? <Check className="w-4 h-4 text-[var(--text-main)]" aria-hidden /> : item.icon}
      </span>
      <span className="flex-1 truncate">{item.label}</span>
      {item.hint && <kbd className="text-caption text-[var(--text-muted)] shrink-0 font-sans">{item.hint}</kbd>}
    </button>
  );
}

/** Arrow/Home/End/typeahead navigation for a [role=menu] container. */
export function useMenuKeyboard(containerRef: RefObject<HTMLElement | null>, open: boolean) {
  const typeahead = useRef({ buf: '', at: 0 });
  return useCallback((e: React.KeyboardEvent) => {
    if (!open) return;
    const items = [...(containerRef.current?.querySelectorAll<HTMLElement>('[data-menu-item]:not([disabled])') ?? [])];
    if (items.length === 0) return;
    const idx = items.indexOf(document.activeElement as HTMLElement);
    const focus = (i: number) => { items[(i + items.length) % items.length]?.focus(); };
    if (e.key === 'ArrowDown') { e.preventDefault(); focus(idx + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); focus(idx <= 0 ? items.length - 1 : idx - 1); }
    else if (e.key === 'Home') { e.preventDefault(); focus(0); }
    else if (e.key === 'End') { e.preventDefault(); focus(items.length - 1); }
    else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const now = Date.now();
      typeahead.current.buf = now - typeahead.current.at > 600 ? e.key : typeahead.current.buf + e.key;
      typeahead.current.at = now;
      const buf = typeahead.current.buf.toLowerCase();
      const hit = items.findIndex((el) => el.textContent?.trim().toLowerCase().includes(buf));
      if (hit >= 0) focus(hit);
    }
  }, [containerRef, open]);
}

export const menuSurfaceClass =
  'bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] shadow-[var(--shadow-luxury)]';

/**
 * Context menu — right-click (or Shift+F10 / Menu key on a focused row).
 * Position is clamped to the viewport; same rows/keyboard as Menu.
 */
export function ContextMenu({
  state, onClose, label = 'Row actions',
}: {
  state: { x: number; y: number; items: MenuItem[] } | null;
  onClose: () => void;
  label?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const open = !!state && state.items.length > 0;
  const { mounted, closing } = useOverlayPresence(open, 100);
  const last = useRef(state);
  if (state) last.current = state;
  useEscapeClose(open, onClose);
  const onKeyDown = useMenuKeyboard(ref, open);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => ref.current?.querySelector<HTMLElement>('[data-menu-item]:not([disabled])')?.focus(), 0);
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const onScroll = () => onClose();
    document.addEventListener('mousedown', onDown);
    window.addEventListener('resize', onScroll);
    return () => { clearTimeout(t); document.removeEventListener('mousedown', onDown); window.removeEventListener('resize', onScroll); };
  }, [open, onClose]);

  if (!mounted || !last.current) return null;
  const { x, y, items } = last.current;
  const left = Math.min(x, window.innerWidth - 248);
  const top = Math.min(y, window.innerHeight - (items.length * 36 + 16));
  return (
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      onKeyDown={onKeyDown}
      style={{ left: Math.max(8, left), top: Math.max(8, top) }}
      className={cn('fixed z-[80] min-w-[220px] max-w-[calc(100vw-16px)] max-h-[70vh] overflow-y-auto py-1.5', menuSurfaceClass,
        closing ? 'animate-menu-out' : 'animate-menu-in origin-top-left')}
    >
      {items.map((item) => <MenuItemRow key={item.id} item={item} onClose={onClose} />)}
    </div>
  );
}

/**
 * Tooltip — hover after 450ms, focus immediately, Escape dismisses.
 * Wraps one focusable child; label is descriptive, never the only name.
 */
export function Tooltip({ label, shortcut, children, side = 'top', ...rest }: {
  label: string; shortcut?: string; children: ReactNode; side?: 'top' | 'bottom' | 'right';
  [key: string]: unknown;
}) {
  const [show, setShow] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const id = useId();
  const openSoon = () => { timer.current = setTimeout(() => setShow(true), 450); };
  const close = () => { if (timer.current) clearTimeout(timer.current); setShow(false); };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  // Forward trigger props (onClick/aria-haspopup/aria-expanded from
  // Popover/Menu composition) to the focusable child.
  const child = isValidElement(children)
    ? cloneElement(children as ReactElement<Record<string, unknown>>, { ...rest, 'aria-describedby': show ? id : undefined })
    : children;
  return (
    <span
      className="relative inline-flex"
      onMouseEnter={openSoon}
      onMouseLeave={close}
      onFocus={() => setShow(true)}
      onBlur={close}
      onKeyDown={(e) => { if (e.key === 'Escape') close(); }}
    >
      {child}
      {show && (
        <span
          id={id}
          role="tooltip"
          className={cn(
            'absolute z-[90] whitespace-nowrap px-2 py-1 rounded-[var(--radius-control)] pointer-events-none animate-tooltip-in',
            'bg-[var(--surface-hover)] border border-[var(--border)] shadow-[var(--shadow-luxury)]',
            'text-caption font-medium text-[var(--text-main)]',
            side === 'top' && 'bottom-full left-1/2 -translate-x-1/2 mb-1.5',
            side === 'bottom' && 'top-full left-1/2 -translate-x-1/2 mt-1.5',
            side === 'right' && 'left-full top-1/2 -translate-y-1/2 ml-1.5',
          )}
        >
          {label}
          {shortcut && <kbd className="ml-1.5 text-[var(--text-muted)] font-sans">{shortcut}</kbd>}
        </span>
      )}
    </span>
  );
}

/**
 * Popover — non-modal anchored panel (filters, pickers, shortcut help).
 * Outside click / Escape close; focus moves in and returns to trigger.
 */
export function Popover({
  trigger, children, label, align = 'right', className,
}: {
  trigger: ReactNode; children: ReactNode | ((close: () => void) => ReactNode);
  label: string; align?: 'left' | 'right'; className?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const { mounted, closing } = useOverlayPresence(open, 100);
  const close = useCallback(() => setOpen(false), []);
  useEscapeClose(open, close);
  useFocusTrap(panelRef, open);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const triggerEl = isValidElement(trigger)
    ? cloneElement(trigger as ReactElement<Record<string, unknown>>, {
        'aria-haspopup': 'dialog', 'aria-expanded': open,
        onClick: () => setOpen((v) => !v),
      })
    : trigger;
  return (
    <div ref={rootRef} className="relative shrink-0">
      {triggerEl}
      {mounted && (
        <div
          ref={panelRef}
          role="dialog"
          aria-label={label}
          tabIndex={-1}
          className={cn(
            'absolute top-full mt-1.5 z-[60] min-w-[240px] max-w-[calc(100vw-24px)] max-h-[70vh] overflow-y-auto p-3 outline-none',
            menuSurfaceClass, align === 'right' ? 'right-0 origin-top-right' : 'left-0 origin-top-left',
            closing ? 'animate-menu-out' : 'animate-menu-in', className,
          )}
        >
          {typeof children === 'function' ? children(close) : children}
        </div>
      )}
    </div>
  );
}
