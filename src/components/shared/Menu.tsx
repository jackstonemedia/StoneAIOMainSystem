import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Menu as MenuIcon } from 'lucide-react';
import { Button } from './Button';
import { cn } from '../../lib/utils';
import { MenuItemRow, menuSurfaceClass, useEscapeClose, useMenuKeyboard, useOverlayPresence } from './overlay';

/**
 * The one Menu (Outline Steps 2.3/2.4): same drop-down everywhere, groups
 * in the order View / Filter and sort / Data / Setup. Enterprise ins/outs:
 * ArrowUp/Down/Home/End + typeahead, focus lands on first item (or the
 * checked one), Escape/outside-click close and return focus to the
 * trigger, Tab closes and moves on, 120ms origin-aware enter/exit.
 * Empty groups are dropped.
 */
export interface MenuItem {
  id: string;
  label: string;
  icon?: ReactNode;
  checked?: boolean;
  danger?: boolean;
  disabled?: boolean;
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
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const visible = groups.filter((g) => g.items.length > 0);
  const { mounted, closing } = useOverlayPresence(open, 100);
  const close = useCallback((refocus = true) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  }, []);
  useEscapeClose(open, () => close(true));
  const onMenuKey = useMenuKeyboard(menuRef, open);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      const items = menuRef.current?.querySelectorAll<HTMLElement>('[data-menu-item]:not([disabled])');
      const checked = menuRef.current?.querySelector<HTMLElement>('[aria-checked="true"]:not([disabled])');
      (checked ?? items?.[0])?.focus();
    }, 0);
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => { clearTimeout(t); document.removeEventListener('mousedown', onDown); };
  }, [open]);

  if (visible.length === 0) return null;

  return (
    <div ref={rootRef} className="relative shrink-0">
      <Button
        ref={triggerRef}
        icon={<MenuIcon className="w-4 h-4" aria-hidden />}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => (open ? close(false) : setOpen(true))}
        onKeyDown={(e) => {
          if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); setOpen(true); }
        }}
      >
        {label}
      </Button>
      {mounted && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={label}
          onKeyDown={(e) => {
            if (e.key === 'Tab') { setOpen(false); return; }
            onMenuKey(e);
          }}
          className={cn(
            'absolute top-full mt-1.5 z-[60] min-w-[236px] max-w-[calc(100vw-24px)] max-h-[min(70vh,560px)] overflow-y-auto py-1.5',
            menuSurfaceClass,
            align === 'right' ? 'right-0 origin-top-right' : 'left-0 origin-top-left',
            closing ? 'animate-menu-out' : 'animate-menu-in',
          )}
        >
          {visible.map((group, gi) => (
            <div key={group.label} role="group" aria-label={group.label} className={gi > 0 ? 'mt-1.5 pt-1.5 border-t border-[var(--border)]' : ''}>
              <p aria-hidden className="px-3 pt-1 pb-1 text-caption font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">
                {group.label}
              </p>
              {group.items.map((item) => (
                <MenuItemRow key={item.id} item={item} onClose={() => close(true)} />
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
