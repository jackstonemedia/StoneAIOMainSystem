import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { Button } from './Button';
import { pageWindow } from '../../lib/pagination';
import { cn } from '../../lib/utils';

/**
 * Enterprise primitives (design-system tightening): the small controls
 * every page was hand-rolling — Badge/Status, Avatar, Switch,
 * SegmentedControl, Tooltip, Dropdown, Pagination. One geometry, one
 * motion language (100ms color transitions), theme variables only.
 * Rules: docs/design-system.md.
 */

export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'muted';

const toneClass: Record<Tone, string> = {
  neutral: 'bg-[var(--surface-hover)] text-[var(--text-main)]',
  success: 'bg-[var(--ds-success-bg)] text-[var(--ds-success)]',
  warning: 'bg-[var(--ds-warning-bg)] text-[var(--ds-warning)]',
  danger: 'bg-[var(--ds-danger-bg)] text-[var(--ds-danger)]',
  info: 'bg-[var(--ds-info-bg)] text-[var(--ds-info)]',
  muted: 'bg-[var(--surface-hover)] text-[var(--text-muted)]',
};

const dotClass: Record<Tone, string> = {
  neutral: 'bg-[var(--text-muted)]',
  success: 'bg-[var(--ds-success)]',
  warning: 'bg-[var(--ds-warning)]',
  danger: 'bg-[var(--ds-danger)]',
  info: 'bg-[var(--ds-info)]',
  muted: 'bg-[var(--text-muted)]',
};

/** Count/label pill. For user tags use Tag (deterministic palette). */
export function Badge({
  tone = 'neutral',
  dot,
  children,
  className,
  title,
}: {
  tone?: Tone;
  dot?: boolean;
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        'inline-flex items-center gap-1.5 h-5 px-2 rounded-full text-caption font-medium whitespace-nowrap',
        toneClass[tone],
        className,
      )}
    >
      {dot && <span aria-hidden className={cn('w-1.5 h-1.5 rounded-full shrink-0', dotClass[tone])} />}
      {children}
    </span>
  );
}

/** Status dot + label (connection state, job state). Static — no pulsing. */
export function Status({
  tone = 'muted',
  label,
  className,
}: {
  tone?: Tone;
  label: string;
  className?: string;
}) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-caption text-[var(--text-muted)] whitespace-nowrap', className)}>
      <span aria-hidden className={cn('w-2 h-2 rounded-full shrink-0', dotClass[tone])} />
      {label}
    </span>
  );
}

const avatarSize = {
  xs: 'w-5 h-5 text-[length:var(--text-caption)]',
  sm: 'w-6 h-6 text-[length:var(--text-caption)]',
  md: 'w-8 h-8 text-[length:var(--text-body)]',
  lg: 'w-10 h-10 text-[length:var(--text-body-lg)]',
} as const;

export function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Person/company avatar: image when it loads, initials otherwise. */
export function Avatar({
  name,
  src,
  size = 'md',
  status,
  className,
}: {
  name: string;
  src?: string | null;
  size?: keyof typeof avatarSize;
  status?: Tone;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(src) && !failed;
  return (
    <span
      role="img"
      aria-label={name}
      title={name}
      className={cn(
        'relative inline-flex items-center justify-center shrink-0 rounded-full select-none',
        'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] font-semibold overflow-visible',
        avatarSize[size],
        className,
      )}
    >
      {showImage ? (
        <img
          src={src ?? undefined}
          alt=""
          className="w-full h-full rounded-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <span aria-hidden>{initialsFor(name)}</span>
      )}
      {status && (
        <span
          aria-hidden
          className={cn(
            'absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[var(--surface)]',
            dotClass[status],
          )}
        />
      )}
    </span>
  );
}

/** On/off switch. Label renders beside it and is part of the hit target. */
export function Switch({
  checked,
  onChange,
  label,
  ariaLabel,
  disabled,
  size = 'md',
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  ariaLabel?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
}) {
  const track = size === 'md' ? 'w-9 h-5' : 'w-8 h-[18px]';
  const thumb = size === 'md' ? 'w-4 h-4' : 'w-3.5 h-3.5';
  const shift = checked ? (size === 'md' ? 'translate-x-4' : 'translate-x-3.5') : 'translate-x-0';
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel ?? label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'inline-flex items-center gap-2 shrink-0 cursor-pointer rounded-[var(--radius-control)]',
        'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ds-focus-ring)]',
        'disabled:opacity-45 disabled:cursor-not-allowed',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'relative inline-flex items-center px-0.5 rounded-full transition-colors duration-100 shrink-0',
          track,
          checked ? 'bg-[var(--ds-switch-on)]' : 'bg-[var(--surface-hover)] border border-[var(--border)]',
        )}
      >
        <span
          className={cn(
            'rounded-full bg-[var(--ds-switch-thumb)] transition-transform duration-100',
            thumb,
            shift,
          )}
        />
      </span>
      {label && <span className="text-[length:var(--text-body)] text-[var(--text-main)]">{label}</span>}
    </button>
  );
}

export interface SegmentedOption<T extends string = string> {
  id: T;
  label: string;
  disabled?: boolean;
}

/** Single-choice segmented control (view/period switchers). Arrow keys move. */
export function SegmentedControl<T extends string = string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = 'md',
  className,
}: {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (id: T) => void;
  ariaLabel: string;
  size?: 'sm' | 'md';
  className?: string;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const enabled = options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0);

  const onKeyDown = (e: KeyboardEvent, index: number) => {
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const pos = enabled.indexOf(index);
    const next =
      e.key === 'Home'
        ? enabled[0]
        : e.key === 'End'
          ? enabled[enabled.length - 1]
          : enabled[(pos + (e.key === 'ArrowRight' ? 1 : -1) + enabled.length) % enabled.length];
    if (next == null) return;
    onChange(options[next].id);
    refs.current[next]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn(
        'inline-flex items-center gap-0.5 p-0.5 rounded-[var(--radius-control)] bg-[var(--surface-hover)] shrink-0',
        className,
      )}
    >
      {options.map((option, i) => {
        const active = option.id === value;
        return (
          <button
            key={option.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={option.disabled}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(option.id)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn(
              'inline-flex items-center justify-center px-2.5 rounded-[var(--radius-control)] whitespace-nowrap cursor-pointer',
              'text-[length:var(--text-body)] leading-[18px] transition-colors duration-100',
              size === 'md' ? 'h-[calc(var(--ds-control-h)-4px)]' : 'h-[calc(var(--ds-control-h-sm)-4px)]',
              'focus-visible:outline-2 focus-visible:outline-[var(--ds-focus-ring)]',
              'disabled:opacity-45 disabled:cursor-not-allowed',
              active
                ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] font-semibold'
                : 'text-[var(--text-muted)] font-medium hover:text-[var(--text-main)]',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Tooltip: shows on hover and keyboard focus of the wrapped control.
 * Supplementary text only — never the sole label of a control.
 */
export function Tooltip({
  label,
  side = 'top',
  children,
}: {
  label: string;
  side?: 'top' | 'bottom';
  children: ReactNode;
}) {
  const id = useId();
  return (
    <span className="group/tooltip relative inline-flex">
      <span aria-describedby={id} className="inline-flex">
        {children}
      </span>
      <span
        role="tooltip"
        id={id}
        className={cn(
          'pointer-events-none absolute left-1/2 -translate-x-1/2 z-50 whitespace-nowrap',
          'px-2 py-1 rounded-[var(--radius-control)] text-caption font-medium',
          'bg-[var(--ds-tooltip-bg)] text-[var(--ds-tooltip-text)] shadow-[var(--ds-elevation-2)]',
          'opacity-0 transition-opacity duration-100',
          'group-hover/tooltip:opacity-100 group-focus-within/tooltip:opacity-100',
          side === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5',
        )}
      >
        {label}
      </span>
    </span>
  );
}

export interface DropdownItem {
  id: string;
  label: string;
  icon?: ReactNode;
  checked?: boolean;
  disabled?: boolean;
  hint?: string;
  onSelect: () => void;
}

/**
 * Single-level action/value dropdown. For the page-level grouped menu
 * (View / Filter and sort / Data / Setup) use Menu instead.
 * Keyboard: arrows/Home/End move, Enter/Space select, Escape closes and
 * returns focus to the trigger.
 */
export function Dropdown({
  label,
  items,
  align = 'left',
  size = 'md',
  ariaLabel,
}: {
  label: ReactNode;
  items: DropdownItem[];
  align?: 'left' | 'right';
  size?: 'md' | 'sm' | 'xs';
  ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const enabled = items.map((item, i) => (item.disabled ? -1 : i)).filter((i) => i >= 0);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const close = (refocus = false) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };

  const focusItem = (index: number) => itemRefs.current[index]?.focus();

  const onTriggerKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      const target = e.key === 'ArrowDown' ? enabled[0] : enabled[enabled.length - 1];
      requestAnimationFrame(() => target != null && focusItem(target));
    }
  };

  const onItemKeyDown = (e: KeyboardEvent, index: number) => {
    const pos = enabled.indexOf(index);
    if (e.key === 'Escape') {
      e.preventDefault();
      close(true);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = enabled[(pos + (e.key === 'ArrowDown' ? 1 : -1) + enabled.length) % enabled.length];
      if (next != null) focusItem(next);
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      const next = e.key === 'Home' ? enabled[0] : enabled[enabled.length - 1];
      if (next != null) focusItem(next);
    } else if (e.key === 'Tab') {
      close();
    }
  };

  return (
    <div ref={rootRef} className="relative shrink-0">
      <Button
        ref={triggerRef}
        size={size}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={onTriggerKeyDown}
        icon={<ChevronDown className="w-4 h-4 order-last" aria-hidden />}
      >
        {label}
      </Button>
      {open && (
        <div
          role="menu"
          aria-label={ariaLabel ?? (typeof label === 'string' ? label : 'Menu')}
          className={cn(
            'absolute top-full mt-1.5 z-50 min-w-[200px] max-w-[calc(100vw-24px)] py-1.5',
            'bg-[var(--surface)] border border-[var(--ds-border)] rounded-[var(--radius-panel)]',
            'shadow-[var(--ds-elevation-3)] animate-fade-in',
            align === 'right' ? 'right-0' : 'left-0',
          )}
        >
          {items.map((item, i) => (
            <button
              key={item.id}
              ref={(el) => {
                itemRefs.current[i] = el;
              }}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                close();
                item.onSelect();
              }}
              onKeyDown={(e) => onItemKeyDown(e, i)}
              className={cn(
                'w-full flex items-center gap-2.5 px-3 min-h-[var(--ds-control-h)]',
                'text-[length:var(--text-body)] leading-[18px] text-left text-[var(--text-main)]',
                'transition-colors duration-100 cursor-pointer hover:bg-[var(--surface-hover)]',
                'focus-visible:outline-2 focus-visible:outline-[var(--ds-focus-ring)]',
                'disabled:opacity-45 disabled:cursor-not-allowed',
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
      )}
    </div>
  );
}

/**
 * Prev/Next pager for list footers. Renders nothing for a single page —
 * a pager that cannot move is decoration; keep the honest
 * "Showing X–Y of Z" count text instead.
 */
export function Pagination({
  page,
  totalPages,
  onPageChange,
  label = 'Pages',
  className,
}: {
  /** Clamped 1-based current page. */
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  label?: string;
  className?: string;
}) {
  if (totalPages <= 1) return null;
  return (
    <nav aria-label={label} className={cn('flex items-center gap-1.5', className)}>
      <Button size="sm" disabled={page <= 1} onClick={() => onPageChange(page - 1)} aria-label="Previous page">
        Prev
      </Button>
      {pageWindow(page, totalPages).map((p, i) =>
        typeof p === 'number' ? (
          <Button
            key={p}
            size="sm"
            onClick={() => onPageChange(p)}
            aria-label={`Page ${p}`}
            aria-current={p === page ? 'page' : undefined}
            className={cn('w-auto min-w-[var(--ds-control-h-sm)] px-2 tabular-nums', p === page && 'font-semibold')}
          >
            {p}
          </Button>
        ) : (
          <span key={`gap-${i}`} className="px-1 text-caption text-[var(--text-muted)]" aria-hidden="true">
            …
          </span>
        ),
      )}
      <Button size="sm" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)} aria-label="Next page">
        Next
      </Button>
    </nav>
  );
}
