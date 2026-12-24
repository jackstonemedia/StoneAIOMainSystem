import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { Button } from './Button';
import { cn } from '../../lib/utils';

/** Side panel — create/edit surface for list & board pages (Outline Step 2.3). */
export function SidePanel({
  open,
  title,
  onClose,
  footer,
  children,
  width = 400,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
  width?: number;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-[var(--ds-overlay)] animate-fade-in" onClick={onClose} />
      <div
        className="absolute right-0 top-0 bottom-0 max-w-[100vw] bg-[var(--surface)] border-l border-[var(--border)] shadow-[var(--shadow-luxury)] flex flex-col animate-slide-right"
        style={{ width }}
      >
        <div className="h-[var(--ds-topbar-h)] px-4 flex items-center justify-between gap-3 border-b border-[var(--border)] shrink-0">
          <h2 className="text-body-lg font-semibold text-[var(--text-main)] truncate">{title}</h2>
          <Button variant="quiet" iconOnly aria-label="Close panel" onClick={onClose} icon={<X className="w-4 h-4" aria-hidden />} />
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-4 min-h-0">{children}</div>
        {footer && (
          <div className="px-4 py-3 border-t border-[var(--border)] flex items-center justify-end gap-2 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

/** Confirm pop-up (Outline Step 2.3). */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel = 'Cancel',
  danger,
  loading,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  body: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="alertdialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-[var(--ds-overlay)] animate-fade-in" onClick={onCancel} />
      <div className="relative w-full max-w-[420px] bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] shadow-[var(--shadow-luxury)] p-5 animate-scale-in">
        <h2 className="text-title font-semibold text-[var(--text-main)]">{title}</h2>
        <div className="mt-2 text-body text-[var(--text-muted)]">{body}</div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="quiet" onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} loading={loading} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Minimal empty state — no onboarding clutter (Outline Step 2.3, Jack 2026-12-23). */
export function EmptyState({
  title,
  description,
  action,
  className,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center text-center px-6 py-16', className)}>
      <p className="text-body-lg font-medium text-[var(--text-main)]">{title}</p>
      {description && <p className="mt-1 text-body text-[var(--text-muted)] max-w-[360px]">{description}</p>}
      {action && <div className="mt-4 flex items-center gap-2">{action}</div>}
    </div>
  );
}

/** Stat card for dashboard/reports (Outline Step 2.3). Real numbers only. */
export function StatCard({
  label,
  value,
  hint,
  onClick,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  onClick?: () => void;
}) {
  const inner = (
    <>
      <p className="text-caption font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">{label}</p>
      <p className="mt-1 text-page font-semibold text-[var(--text-main)] tabular-nums">{value}</p>
      {hint && <p className="mt-0.5 text-caption text-[var(--text-muted)]">{hint}</p>}
    </>
  );
  const cls = onClick
    ? 'block w-full text-left bg-[var(--ds-button-bg)] border border-transparent rounded-[var(--radius-panel)] px-4 py-3.5'
    : 'block w-full text-left bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] px-4 py-3.5';
  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      className={cn(cls, 'cursor-pointer hover:bg-[var(--ds-button-hover)] transition-colors duration-100 focus-visible:outline-2 focus-visible:outline-[var(--ds-focus-ring)]')}
    >
      {inner}
    </button>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

/**
 * Tag palette (Jack 2026-12-23): exact Pastel Dream + Nordic Minimal
 * hexes (mirrored as --ds-tag-* tokens in index.css), applied as a
 * bright translucent highlight — background is the exact palette color
 * at --ds-tag-alpha (88% dark/inbox, 96% light; Jack: 38% was way too
 * dim), dark ink text (--ds-tag-text) for contrast on the pastel pill,
 * no outline. Color is deterministic per tag name (stable hash), so the
 * same tag is the same color everywhere. Selected (tag picker) =
 * full-strength alpha (100%) + semibold, aria-pressed on the button.
 */
export const TAG_PALETTE = [
  '#FFE4E1', '#FFD1DC', '#FFF6D7', '#D1F0E0', '#D6E4FF', // Pastel Dream
  '#F1F5F9', '#E2E8F0', '#CBD5E1', '#EAF2F8', '#F8FAFC', // Nordic Minimal
] as const;

export function tagColorFor(name: string): string {
  const key = name.trim().toLowerCase();
  let hash = 5381;
  for (let i = 0; i < key.length; i++) hash = ((hash << 5) + hash + key.charCodeAt(i)) >>> 0;
  return TAG_PALETTE[hash % TAG_PALETTE.length];
}

/** Tag — fully round pill, translucent palette highlight. */
export function Tag({
  children,
  tone = 'neutral',
  onClick,
  selected,
  onRemove,
  removeLabel,
  title,
}: {
  children: ReactNode;
  tone?: 'neutral' | 'success' | 'warning' | 'danger';
  onClick?: () => void;
  /** Chosen in a tag picker: full-strength highlight alpha + semibold. */
  selected?: boolean;
  onRemove?: () => void;
  removeLabel?: string;
  title?: string;
}) {
  const paletteHex = typeof children === 'string' ? tagColorFor(children) : TAG_PALETTE[0];
  const toneClass = {
    neutral: `text-[var(--ds-tag-text)] border-transparent ${selected ? 'font-semibold' : ''}`,
    success: 'bg-[var(--ds-success-bg)] text-[var(--ds-success)] border-transparent',
    warning: 'bg-[var(--ds-warning-bg)] text-[var(--ds-warning)] border-transparent',
    danger: 'bg-[var(--ds-danger-bg)] text-[var(--ds-danger)] border-transparent',
  }[tone];
  const cls = cn(
    'inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-caption font-medium whitespace-nowrap',
    toneClass,
  );
  const style =
    tone === 'neutral'
      ? {
          backgroundColor: selected
            ? `color-mix(in srgb, ${paletteHex} var(--ds-tag-alpha-selected), transparent)`
            : `color-mix(in srgb, ${paletteHex} var(--ds-tag-alpha), transparent)`,
        }
      : undefined;
  return (
    <span title={title} className={cls} style={style} data-tag-color={tone === 'neutral' ? paletteHex : undefined}>
      {onClick ? (
        <button
          type="button"
          aria-pressed={selected}
          onClick={onClick}
          className="cursor-pointer hover:opacity-80 focus-visible:outline-2 focus-visible:outline-[var(--ds-focus-ring)] rounded-full"
        >
          {children}
        </button>
      ) : (
        children
      )}
      {onRemove && (
        <button
          type="button"
          aria-label={removeLabel ?? 'Remove'}
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className="cursor-pointer hover:opacity-70 focus-visible:outline-2 focus-visible:outline-[var(--ds-focus-ring)] rounded-full"
        >
          <X className="w-3 h-3" aria-hidden />
        </button>
      )}
    </span>
  );
}

/** Centered modal for wide flows (e.g. import preview). SidePanel is the default. */
export function Modal({
  open,
  title,
  subtitle,
  onClose,
  footer,
  children,
  maxWidth = 640,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
  maxWidth?: number;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-[var(--ds-overlay)] animate-fade-in" onClick={onClose} />
      <div
        className="relative w-full max-h-[90vh] flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] shadow-[var(--shadow-luxury)] animate-scale-in overflow-hidden"
        style={{ maxWidth }}
      >
        <div className="px-4 py-3.5 flex items-start justify-between gap-3 border-b border-[var(--border)] shrink-0">
          <div className="min-w-0">
            <h2 className="text-body-lg font-semibold text-[var(--text-main)]">{title}</h2>
            {subtitle && <p className="mt-0.5 text-caption text-[var(--text-muted)]">{subtitle}</p>}
          </div>
          <Button variant="quiet" iconOnly aria-label="Close" onClick={onClose} icon={<X className="w-4 h-4" aria-hidden />} />
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-4 min-h-0">{children}</div>
        {footer && (
          <div className="px-4 py-3 border-t border-[var(--border)] flex items-center justify-between gap-2 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

/** Board card for kanban columns (Outline Step 2.3). */
export function BoardCard({
  title,
  meta,
  footer,
  onClick,
  selected,
}: {
  title: ReactNode;
  meta?: ReactNode;
  footer?: ReactNode;
  onClick?: () => void;
  selected?: boolean;
}) {
  return (
    <div
      onClick={onClick}
      className={cn(
        'bg-[var(--surface)] border rounded-[var(--radius-panel)] px-3.5 py-3',
        selected ? 'border-[var(--text-muted)]' : 'border-[var(--border)]',
        onClick && 'cursor-pointer hover:bg-[var(--surface-hover)] transition-colors duration-100',
      )}
    >
      <div className="text-body font-medium text-[var(--text-main)]">{title}</div>
      {meta && <div className="mt-1 text-caption text-[var(--text-muted)]">{meta}</div>}
      {footer && <div className="mt-2.5 flex items-center gap-2">{footer}</div>}
    </div>
  );
}
