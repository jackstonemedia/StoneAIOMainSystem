import { cn } from '../../lib/utils';

/** View tabs for the page frame top bar (Outline Step 2.4). */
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
  return (
    <div role="tablist" aria-label={ariaLabel} className="flex items-stretch gap-1 min-w-0 h-[var(--ds-topbar-h)] overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {tabs.map((tab) => {
        const active = tab.id === activeId;
        return (
          <button
            key={tab.id}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            className={cn(
              'relative px-2.5 inline-flex items-center whitespace-nowrap shrink-0',
              'text-row rounded-[var(--radius-control)] transition-colors duration-100 cursor-pointer',
              'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ds-focus-ring)]',
              active
                ? 'text-[var(--text-main)] font-semibold'
                : 'text-[var(--ds-text-secondary)] font-medium hover:text-[var(--text-main)]',
            )}
          >
            {tab.label}
            {active && (
              <span aria-hidden className="absolute left-2.5 right-2.5 bottom-0 h-[2px] rounded-full bg-[var(--text-main)]" />
            )}
          </button>
        );
      })}
    </div>
  );
}
