import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Menu, type MenuGroup } from './Menu';
import { Tabs, type FrameTab } from './Tabs';

/**
 * The one page frame (Outline Step 2.4), used by every signed-in page:
 *
 *   Side menu | Title/tabs · count · totals  [Search] [+ Main action] [Menu]
 *             |------------------------------------------------------------
 *             | Content, edge to edge, down to the bottom of the screen
 *
 * There is no bottom bar on any page. Tabs are only for true in-page
 * sections — never duplicate a page that already exists elsewhere in the
 * sidebar (e.g. no smart-list tabs on Contacts; Smart Lists is its own
 * page). Pages without in-page sections show a plain title. Where real
 * tabs do not fit (narrow frame, including phones) they move into the
 * Menu under View; a title-only page gets no View group. Long lists load more
 * rows as you scroll (the page owns the sentinel); "select all" covers every
 * matching item. Totals sit beside the count.
 */
export function PageFrame({
  title,
  tabs,
  activeTab,
  onTabChange,
  count,
  totals,
  search,
  mainAction,
  menuGroups = [],
  banner,
  narrowBelow = 900,
  children,
}: {
  /** Page title, shown when the page has no in-page section tabs. */
  title?: string;
  tabs?: FrameTab[];
  activeTab?: string;
  onTabChange?: (id: string) => void;
  /** Item count beside the tabs, e.g. "1,248 contacts". */
  count?: ReactNode;
  /** Totals beside the count, e.g. pipeline value. */
  totals?: ReactNode;
  search?: ReactNode;
  mainAction?: ReactNode;
  menuGroups?: MenuGroup[];
  /** Full-width bar under the top bar (bulk actions, pending edits). Never a bottom bar. */
  banner?: ReactNode;
  /** Frame width (px) below which tabs move into the Menu under View. */
  narrowBelow?: number;
  children: ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? el.clientWidth;
      setNarrow(w < narrowBelow);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [narrowBelow]);

  const hasTabs = !!tabs && tabs.length > 0;
  const showTabs = hasTabs && !narrow;
  const groups: MenuGroup[] =
    hasTabs && narrow
      ? [
          {
            label: 'View',
            items: tabs.map((t) => ({
              id: `view-${t.id}`,
              label: t.label,
              checked: t.id === activeTab,
              onSelect: () => onTabChange?.(t.id),
            })),
          },
          ...menuGroups,
        ]
      : menuGroups;

  return (
    <div ref={rootRef} className="flex flex-col h-full w-full min-h-0 bg-[var(--bg)]">
      <div className="h-[var(--ds-topbar-h)] shrink-0 flex items-center gap-2 px-3 sm:px-4 border-b border-[var(--border)] bg-[var(--surface)] relative z-20">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {showTabs ? (
            <Tabs tabs={tabs} activeId={activeTab ?? tabs[0].id} onChange={(id) => onTabChange?.(id)} />
          ) : title ? (
            <h1 className="text-body-lg font-semibold text-[var(--text-main)] whitespace-nowrap shrink-0">{title}</h1>
          ) : narrow && hasTabs ? (
            <h1 className="hidden sm:block text-body-lg font-semibold text-[var(--text-main)] truncate">
              {tabs.find((t) => t.id === activeTab)?.label ?? tabs[0].label}
            </h1>
          ) : null}
          {count != null && (
            <span className="text-caption text-[var(--text-muted)] tabular-nums whitespace-nowrap shrink-0">
              {showTabs || title ? '· ' : ''}
              {count}
            </span>
          )}
          {totals != null && (
            <span className="text-caption text-[var(--text-muted)] tabular-nums whitespace-nowrap shrink-0 hidden sm:inline">
              · {totals}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 min-w-0">
          {search}
          {mainAction}
          <Menu groups={groups} />
        </div>
      </div>
      {banner}
      <div className="flex-1 flex flex-col min-h-0">{children}</div>
    </div>
  );
}
