import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Menu as MenuIcon } from 'lucide-react';
import { Button } from './Button';
import { cn } from '../../lib/utils';

/**
 * The one Menu (Outline Steps 2.3/2.4): same drop-down everywhere, groups
 * in the order View / Filter and sort / Data / Setup. A group with nothing
 * in it is left out (callers simply don't pass it; empty groups are dropped).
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
  const visible = groups.filter((g) => g.items.length > 0);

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

  if (visible.length === 0) return null;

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
          className={cn(
            'absolute top-full mt-1.5 z-50 min-w-[236px] max-w-[calc(100vw-24px)] py-1.5',
            'bg-[var(--ds-frame-backdrop)] border border-[var(--ds-frame-border)] rounded-[var(--radius-panel)]',
            'shadow-[var(--shadow-luxury)] animate-fade-in',
            align === 'right' ? 'right-0' : 'left-0',
          )}
        >
          {visible.map((group, gi) => (
            <div key={group.label} className={gi > 0 ? 'mt-1.5 pt-1.5 border-t border-[var(--border)]' : ''}>
              <p className="px-3 pt-1 pb-1 text-caption font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">
                {group.label}
              </p>
              {group.items.map((item) => (
                <button
                  key={item.id}
                  role="menuitem"
                  disabled={item.disabled}
                  onClick={() => {
                    setOpen(false);
                    item.onSelect();
                  }}
                  className={cn(
                    'w-full flex items-center gap-2.5 px-3 min-h-[var(--ds-control-h)] text-[length:var(--text-body)] leading-[18px] text-left',
                    'transition-colors duration-100 cursor-pointer',
                    'focus-visible:outline-2 focus-visible:outline-[var(--ds-focus-ring)]',
                    'disabled:opacity-45 disabled:cursor-not-allowed',
                    // No one-item-different-color (Jack 2026-12-23):
                    // danger reads from its label + weight, same neutral
                    // text/hover as every other item.
                    'text-[var(--text-main)] hover:bg-[var(--ds-row-hover)]',
                    item.danger && 'font-semibold',
                  )}
                >
                  <span className="w-4 shrink-0 flex items-center justify-center text-[var(--text-muted)]">
                    {item.checked ? <Check className="w-4 h-4 text-[var(--text-main)]" aria-hidden /> : item.icon}
                  </span>
                  <span className="flex-1 truncate">{item.label}</span>
                  {item.hint && <span className="text-caption text-[var(--text-muted)] shrink-0">{item.hint}</span>}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
