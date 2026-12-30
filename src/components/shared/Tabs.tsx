import { useRef } from 'react';
import { cn } from '../../lib/utils';

/**
 * View tabs for the page frame top bar (Outline Step 2.4).
 * Roving tabindex: one Tab stop; ArrowLeft/Right/Home/End move + select.
 */
export interface FrameTab {
  id: string;
  label: string;
}

export function Tabs({
  tabs,
  activeId,
  onChange,
  ariaLabel = 'Views',
}: {
  tabs: FrameTab[];
  activeId: string;
  onChange: (id: string) => void;
  ariaLabel?: string;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: React.KeyboardEvent) => {
    const idx = tabs.findIndex((t) => t.id === activeId);
    let next: number | null = null;
    if (e.key === 'ArrowRight') next = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    if (next === null) return;
    e.preventDefault();
    onChange(tabs[next].id);
    listRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  };
  return (
    <div ref={listRef} role="tablist" aria-label={ariaLabel} onKeyDown={onKeyDown} className="flex items-stretch gap-1 min-w-0 h-[var(--ds-topbar-h)] overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {tabs.map((tab) => {
        const active = tab.id === activeId;
        return (
          <button
            key={tab.id}
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(tab.id)}
            className={cn(
              'relative px-2.5 inline-flex items-center whitespace-nowrap shrink-0',
              'text-[length:var(--text-body)] leading-[18px] rounded-[var(--radius-control)] transition-colors duration-100 cursor-pointer',
              'focus-visible:outline-2 focus-visible:outline-[var(--ds-focus-ring)]',
              active
                ? 'text-[var(--text-main)] font-semibold'
                : 'text-[var(--text-muted)] font-medium hover:text-[var(--text-main)]',
            )}
          >
            {tab.label}
            {active && (
              <span aria-hidden className="absolute left-2 right-2 bottom-0 h-[2px] bg-[var(--text-main)]" />
            )}
          </button>
        );
      })}
    </div>
  );
}
