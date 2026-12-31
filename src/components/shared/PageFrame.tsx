import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import { Menu, type MenuGroup } from './Menu';
import { Tabs, type FrameTab } from './Tabs';
import { AssistantLauncher, type AssistantLauncherProps } from '../assistant/AssistantLauncher';

/**
 * The one page frame (Outline Step 2.4), used by every signed-in page:
 *
 *   Side menu | [robot] tabs · count · totals  [Search] [+ Main] [Menu]
 *             |------------------------------------------------------------
 *             | Content, edge to edge, down to the bottom of the screen
 *
 * There is no bottom bar on any page. Tabs are only for true in-page
 * sections — never duplicate a page that already exists elsewhere in the
 * sidebar (e.g. no smart-list tabs on Contacts; Smart Lists is its own
 * page). Jack 2026-12-23 (correction 7): the portable AI robot button is
 * REMOVED from the header for now — Contacts passes no `assistant`, so
 * the left slot is just the count; the slot capability below is kept in
 * code, documented, and off until Jack brings it back. Earlier same day
 * the frame's left slot was the portable
 * Ask Stone AI robot button on every migrated page: icon-only small
 * robot (Bot) with NO background — transparent, no border/shadow, just
 * the robot by itself (correction 5) — no visible text,
 * aria-label/tooltip "Ask Stone AI", opens the AssistantPanel with the
 * page's surface/context — no page title beside it; the count stays
 * for context. Frame colors (Jack 2026-12-30, Macro top bar): the top
 * bar is the app background (--topbar-bg), 50px, hairline border — not
 * the darker Stone sidebar color; the table column-header strip
 * directly underneath it is the same color, separated by one subtle
 * divider line (border-b, theme --border) so they do not read as one
 * giant bar (Jack correction 6); the content backdrop/rows are
 * Hybrid restore (Jack 2026-12-31): restored old-structure pages opt
 * into headerVariant="legacy" — the Dec 23 header arrangement (top bar
 * = sidebar color, no line under the header) rendered with the new
 * Macro tokens (--sidebar-bg is now #0E0E0E dark). The default stays
 * the current Macro header, so the 4 Macro areas (AI Agent subpages
 * render PageFrame) are untouched unless a page opts in. Hand-rolled
 * legacy headers use LEGACY_PAGE_HEADER_CLASS for the same strip.
 * unchanged (--bg); other buttons stay solid and borderless; tags are
 * bright translucent Pastel Dream/Nordic Minimal pills. Where real
 * tabs do not fit (narrow frame, including phones) they move into the
 * Menu under View; a title-only page gets no View group. Long lists load more
 * rows as you scroll (the page owns the sentinel); "select all" covers every
 * matching item. Totals sit beside the count.
 */
/** Dec 23 legacy header strip, new tokens: sidebar-color bar, no line under it. */
export const LEGACY_PAGE_HEADER_CLASS =
  'h-[52px] shrink-0 flex items-center gap-2 px-3 sm:px-4 bg-[var(--sidebar-bg)] border-b border-[var(--border)] relative z-20';

export function PageFrame({
  assistant,
  headerVariant = 'current',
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
  legacyHeader = false,
  narrowBelow = 900,
  children,
}: {
  /** Portable AI button in the left slot — capability kept, OFF for now (Jack 2026-12-23); pages pass nothing. */
  assistant?: Pick<AssistantLauncherProps, 'surface' | 'entity' | 'label' | 'initialPrompt' | 'initialMode' | 'onApplyDraft'>;
  /** 'legacy' = Dec 23 header (sidebar color, no line) in new tokens, for restored old-structure pages. Default 'current' (Macro header) — Macro areas never opt in. */
  headerVariant?: 'current' | 'legacy';
  /** Legacy page title, only for pages not yet on the AI-button standard. */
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
  /** Hybrid restore (Jack 2026-12-31): pre-Macro page structure — 52px
   * header in the sidebar color (--sidebar-bg #0E0E0E), new Macro
   * colors/buttons/type inside it. Default off: Macro areas and other
   * lanes keep the 40px app-background header untouched. */
  legacyHeader?: boolean;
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
      <div
        className={(legacyHeader || headerVariant === 'legacy')
          ? LEGACY_PAGE_HEADER_CLASS
          : "h-[var(--ds-topbar-h)] shrink-0 flex items-center gap-2 px-3 sm:px-4 bg-[var(--topbar-bg)] border-b border-[var(--border)] relative z-20"}
        style={(legacyHeader || headerVariant === 'legacy') ? ({ '--ds-topbar-h': '52px' } as React.CSSProperties) : undefined}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {assistant && <AssistantLauncher {...assistant} variant="frame" />}
          {showTabs ? (
            <Tabs tabs={tabs} activeId={activeTab ?? tabs[0].id} onChange={(id) => onTabChange?.(id)} />
          ) : title && !assistant ? (
            <h1 className="text-body-lg font-semibold leading-5 text-[var(--text-main)] whitespace-nowrap shrink-0">{title}</h1>
          ) : narrow && hasTabs ? (
            <h1 className="hidden sm:block text-body-lg font-semibold leading-5 text-[var(--text-main)] truncate">
              {tabs.find((t) => t.id === activeTab)?.label ?? tabs[0].label}
            </h1>
          ) : null}
          {count != null && (
            <span className="text-caption text-[var(--text-muted)] tabular-nums whitespace-nowrap shrink-0">
              {showTabs || title || assistant ? '· ' : ''}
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
