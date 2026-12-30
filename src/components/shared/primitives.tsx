import type { ReactNode } from 'react';
import { Menu } from '@base-ui/react/menu';
import { ContextMenu } from '@base-ui/react/context-menu';
import { Popover } from '@base-ui/react/popover';
import { Tooltip } from '@base-ui/react/tooltip';
import { Dialog } from '@base-ui/react/dialog';
import { Autocomplete } from '@base-ui/react/autocomplete';
import { Check, ChevronRight, Search, X } from 'lucide-react';
import { cn } from '../../lib/utils';

/**
 * Enterprise component foundation prototype (branch
 * agent/enterprise-component-foundation, NOT merged).
 *
 * Stone-owned wrappers on Base UI headless primitives (shadcn pattern:
 * we own this source + Stone tokens; Base UI owns focus trap, arrow-key
 * navigation, typeahead, collision/positioning, dismissal, ARIA).
 * Call sites import ONLY from here — never @base-ui/* directly — so the
 * primitive layer can be swapped without touching pages.
 *
 * Motion rule: keyboard-opened surfaces (command) appear instantly;
 * pointer-opened popups get a 120ms fade/scale via data-starting-style.
 * No animation on highlight/hover beyond 100ms color.
 */

const POPUP =
  'z-50 min-w-[220px] max-w-[calc(100vw-24px)] rounded-[var(--radius-panel)] border border-[var(--border)] ' +
  'bg-[var(--surface)] text-[var(--text-main)] shadow-[var(--shadow-luxury)] outline-none ' +
  'origin-[var(--transform-origin)] transition-[opacity,transform] duration-[120ms] ease-out ' +
  'data-[starting-style]:opacity-0 data-[starting-style]:scale-[0.98] ' +
  'data-[ending-style]:opacity-0 data-[ending-style]:scale-[0.98]';

const ITEM =
  'flex w-full cursor-pointer select-none items-center gap-2.5 px-3 min-h-[var(--ds-control-h)] ' +
  'text-[length:var(--text-body)] leading-[18px] text-left outline-none ' +
  'data-[highlighted]:bg-[var(--surface-hover)] data-[disabled]:opacity-45 data-[disabled]:cursor-not-allowed';

export interface PrimitiveMenuItem {
  id: string;
  label: string;
  icon?: ReactNode;
  checked?: boolean;
  danger?: boolean;
  disabled?: boolean;
  /** Right-aligned shortcut hint, e.g. "E" or "⌘K". */
  hint?: string;
  /** Submenu items (one level). */
  children?: PrimitiveMenuItem[];
  onSelect?: () => void;
}

export interface PrimitiveMenuGroup {
  label?: string;
  items: PrimitiveMenuItem[];
}

function MenuItems({ groups }: { groups: PrimitiveMenuGroup[] }) {
  const visible = groups.filter((g) => g.items.length > 0);
  return (
    <>
      {visible.map((group, gi) => (
        <Menu.Group key={group.label ?? gi} className={gi > 0 ? 'mt-1 border-t border-[var(--border)] pt-1' : ''}>
          {group.label && (
            <Menu.GroupLabel className="px-3 pb-1 pt-1.5 text-caption font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">
              {group.label}
            </Menu.GroupLabel>
          )}
          {group.items.map((item) =>
            item.children?.length ? (
              <Menu.SubmenuRoot key={item.id}>
                <Menu.SubmenuTrigger className={cn(ITEM, item.danger && 'font-semibold')}>
                  <span className="flex w-4 shrink-0 items-center justify-center text-[var(--text-muted)]">{item.icon}</span>
                  <span className="flex-1 truncate">{item.label}</span>
                  <ChevronRight className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden />
                </Menu.SubmenuTrigger>
                <Menu.Portal>
                  <Menu.Positioner className="z-[60]" side="right" align="start" sideOffset={4}>
                    <Menu.Popup className={cn(POPUP, 'py-1.5')}>
                      <MenuItems groups={[{ items: item.children }]} />
                    </Menu.Popup>
                  </Menu.Positioner>
                </Menu.Portal>
              </Menu.SubmenuRoot>
            ) : (
              <Menu.Item
                key={item.id}
                label={item.label}
                disabled={item.disabled}
                onClick={() => item.onSelect?.()}
                className={cn(ITEM, item.danger && 'font-semibold')}
              >
                <span className="flex w-4 shrink-0 items-center justify-center text-[var(--text-muted)]">
                  {item.checked ? <Check className="h-4 w-4 text-[var(--text-main)]" aria-hidden /> : item.icon}
                </span>
                <span className="flex-1 truncate">{item.label}</span>
                {item.hint && (
                  <kbd className="shrink-0 rounded border border-[var(--border)] px-1 font-mono text-[11px] leading-4 text-[var(--text-muted)]">
                    {item.hint}
                  </kbd>
                )}
              </Menu.Item>
            ),
          )}
        </Menu.Group>
      ))}
    </>
  );
}

/** Dropdown menu. Trigger is any Stone element (render prop, no asChild). */
export function DropdownMenu({
  trigger,
  groups,
  align = 'end',
  label,
}: {
  trigger: ReactNode;
  groups: PrimitiveMenuGroup[];
  align?: 'start' | 'end';
  label?: string;
}) {
  return (
    <Menu.Root>
      <Menu.Trigger render={trigger as React.ReactElement} aria-label={label} />
      <Menu.Portal>
        <Menu.Positioner className="z-[60]" side="bottom" align={align} sideOffset={6} collisionPadding={12}>
          <Menu.Popup aria-label={label} className={cn(POPUP, 'py-1.5')}>
            <MenuItems groups={groups} />
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/** Right-click menu on a row/card. Same item language as DropdownMenu. */
export function RowContextMenu({
  children,
  groups,
  label,
}: {
  children: ReactNode;
  groups: PrimitiveMenuGroup[];
  label?: string;
}) {
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger render={<div />}>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Positioner className="z-[60]" collisionPadding={12}>
          <ContextMenu.Popup aria-label={label} className={cn(POPUP, 'py-1.5')}>
            <MenuItems groups={groups} />
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

/** Anchored, non-modal panel (filters, date/time, record peek). */
export function AnchoredPopover({
  trigger,
  title,
  children,
  align = 'start',
  className,
}: {
  trigger: ReactNode;
  title?: string;
  children: ReactNode;
  align?: 'start' | 'end' | 'center';
  className?: string;
}) {
  return (
    <Popover.Root>
      <Popover.Trigger render={trigger as React.ReactElement} />
      <Popover.Portal>
        <Popover.Positioner className="z-[60]" side="bottom" align={align} sideOffset={6} collisionPadding={12}>
          <Popover.Popup className={cn(POPUP, 'p-3', className)}>
            {title && (
              <Popover.Title className="mb-2 text-body-lg font-semibold text-[var(--text-main)]">{title}</Popover.Title>
            )}
            {children}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Tooltip replacing native title= (340 uses today). Delay + group skip-delay via Provider at app root in migration. */
export function StoneTooltip({ trigger, label, hint }: { trigger: ReactNode; label: string; hint?: string }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger render={trigger as React.ReactElement} />
      <Tooltip.Portal>
        <Tooltip.Positioner className="z-[60]" side="top" sideOffset={6} collisionPadding={12}>
          <Tooltip.Popup
            className={cn(
              'z-50 flex items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border)]',
              'bg-[var(--surface)] px-2 py-1 text-caption text-[var(--text-main)] shadow-[var(--shadow-luxury)]',
              'origin-[var(--transform-origin)] transition-[opacity,transform] duration-[120ms] ease-out',
              'data-[starting-style]:opacity-0 data-[ending-style]:opacity-0',
            )}
          >
            {label}
            {hint && (
              <kbd className="rounded border border-[var(--border)] px-1 font-mono text-[11px] leading-4 text-[var(--text-muted)]">{hint}</kbd>
            )}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

export function TooltipGroup({ children }: { children: ReactNode }) {
  return (
    <Tooltip.Provider delay={400} closeDelay={0} timeout={400}>
      {children}
    </Tooltip.Provider>
  );
}

/** Modal dialog: focus trap, scroll lock, return-focus, Escape/outside dismissal from Base UI. */
export function StoneDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children?: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-[var(--ds-overlay)] transition-opacity duration-[120ms] data-[starting-style]:opacity-0 data-[ending-style]:opacity-0" />
        <Dialog.Popup
          className={cn(
            'fixed left-1/2 top-1/2 z-50 w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2',
            wide ? 'max-w-[640px]' : 'max-w-[440px]',
            'rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--surface)] p-5 text-[var(--text-main)] shadow-[var(--shadow-luxury)] outline-none',
            'transition-[opacity,transform] duration-[150ms] ease-out',
            'data-[starting-style]:opacity-0 data-[starting-style]:scale-[0.98] data-[ending-style]:opacity-0 data-[ending-style]:scale-[0.98]',
          )}
        >
          <div className="flex items-start justify-between gap-3">
            <Dialog.Title className="text-title font-semibold">{title}</Dialog.Title>
            <Dialog.Close
              aria-label="Close dialog"
              className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-control)] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] focus-visible:outline-2 focus-visible:outline-[var(--ds-focus-ring)]"
            >
              <X className="h-4 w-4" aria-hidden />
            </Dialog.Close>
          </div>
          {description && <Dialog.Description className="mt-1 text-body text-[var(--text-muted)]">{description}</Dialog.Description>}
          {children && <div className="mt-4">{children}</div>}
          {footer && <div className="mt-5 flex flex-wrap justify-end gap-2">{footer}</div>}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export interface CommandAction {
  id: string;
  label: string;
  group: string;
  hint?: string;
  icon?: ReactNode;
  onSelect: () => void;
}

/**
 * Command palette = Dialog (instant, no entrance animation — used
 * hundreds of times a day) + Base UI Autocomplete inline list
 * (filtering, arrow keys, aria-activedescendant from the primitive).
 */
export function CommandPalette({
  open,
  onOpenChange,
  actions,
  placeholder = 'Type a command or search…',
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actions: CommandAction[];
  placeholder?: string;
}) {
  const groups = [...new Set(actions.map((a) => a.group))].map((group) => ({
    value: group,
    items: actions.filter((a) => a.group === group),
  }));
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-[var(--ds-overlay)]" />
        <Dialog.Popup
          aria-label="Command palette"
          className="fixed left-1/2 top-[12vh] z-50 w-[calc(100vw-32px)] max-w-[560px] -translate-x-1/2 overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-main)] shadow-[var(--shadow-luxury)] outline-none"
        >
          <Autocomplete.Root items={groups} open inline autoHighlight>
            <div className="flex items-center gap-2 border-b border-[var(--border)] px-3">
              <Search className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden />
              <Autocomplete.Input
                autoFocus
                placeholder={placeholder}
                aria-label={placeholder}
                className="h-11 w-full bg-transparent text-body-lg text-[var(--text-main)] outline-none placeholder:text-[var(--text-muted)]"
              />
              <kbd className="shrink-0 rounded border border-[var(--border)] px-1 font-mono text-[11px] leading-4 text-[var(--text-muted)]">esc</kbd>
            </div>
            <Autocomplete.List className="max-h-[min(420px,60vh)] overflow-y-auto p-1.5 outline-none">
              {(group: (typeof groups)[number]) => (
                <Autocomplete.Group key={group.value} items={group.items}>
                  <Autocomplete.GroupLabel className="px-2.5 pb-1 pt-2 text-caption font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">
                    {group.value}
                  </Autocomplete.GroupLabel>
                  <Autocomplete.Collection>
                    {(action: CommandAction) => (
                      <Autocomplete.Item
                        key={action.id}
                        value={action}
                        onClick={() => {
                          onOpenChange(false);
                          action.onSelect();
                        }}
                        className={cn(ITEM, 'rounded-[var(--radius-control)] px-2.5')}
                      >
                        <span className="flex w-4 shrink-0 items-center justify-center text-[var(--text-muted)]">{action.icon}</span>
                        <span className="flex-1 truncate">{action.label}</span>
                        {action.hint && (
                          <kbd className="shrink-0 rounded border border-[var(--border)] px-1 font-mono text-[11px] leading-4 text-[var(--text-muted)]">
                            {action.hint}
                          </kbd>
                        )}
                      </Autocomplete.Item>
                    )}
                  </Autocomplete.Collection>
                </Autocomplete.Group>
              )}
            </Autocomplete.List>
            <Autocomplete.Empty className="px-4 py-8 text-center text-body text-[var(--text-muted)]">
              No matching commands.
            </Autocomplete.Empty>
          </Autocomplete.Root>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
