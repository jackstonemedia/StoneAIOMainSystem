import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { TAG_PALETTE as TAG_PALETTE_DEFS, getTagColor, resolveTagColor } from '../../lib/tagColors';
import { X } from './icons';
import { Button } from './Button';
import { Popover } from './Menu';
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
        className="absolute right-0 top-0 bottom-0 max-w-[100vw] bg-[var(--ds-panel)] border-l border-[var(--ds-border)] shadow-[var(--shadow-luxury)] flex flex-col animate-slide-right"
        style={{ width }}
      >
        <div className="h-[var(--ds-topbar-h)] px-4 flex items-center justify-between gap-3 border-b border-[var(--border)] shrink-0">
          <h2 className="text-body-lg font-semibold text-[var(--text-main)] truncate">{title}</h2>
          <Button variant="quiet" iconOnly aria-label="Close panel" onClick={onClose} className="rounded-full bg-transparent text-[var(--ds-text-secondary)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-text)]" icon={<X className="w-4 h-4" aria-hidden />} />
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
      <div className="relative w-full max-w-[420px] bg-[var(--ds-panel)] border border-[var(--ds-border)] rounded-[var(--radius-modal)] shadow-[var(--shadow-luxury)] px-7 py-6 animate-modal-in">
        <h2 className="text-[20px] font-semibold leading-6 tracking-tight text-[var(--text-main)]">{title}</h2>
        <div className="mt-2 text-body leading-[18px] text-[var(--text-muted)]">{body}</div>
        <div className="mt-6 flex justify-end gap-2">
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
    <div className={cn('flex flex-1 min-h-0 w-full flex-col items-center justify-center text-center px-6 py-16', className)}>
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
      <p className="text-caption font-medium text-[var(--text-muted)]">{label}</p>
      <p className="mt-1 text-page font-semibold text-[var(--text-main)] tabular-nums">{value}</p>
      {hint && <p className="mt-0.5 text-caption text-[var(--text-muted)]">{hint}</p>}
    </>
  );
  const cls =
    'block w-full text-left bg-[var(--ds-card)] border border-[var(--ds-border)] rounded-[var(--radius-card)] p-4';
  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      className={cn(cls, 'cursor-pointer hover:bg-[var(--ds-raised)] transition-colors duration-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ds-focus-ring)]')}
    >
      {inner}
    </button>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

/**
 * Tag palette (Jack 2026-12-23): Pastel Dream + Nordic Minimal hues
 * transformed vibrant-but-less-bright — coral/pink/amber/mint/blue/
 * lavender/nordic slate-blues deepened to rich medium tones (mirrored
 * as --ds-tag-* tokens in index.css). TRULY SEE-THROUGH (correction 9):
 * fill = saturated hue at low --ds-tag-alpha (34% dark/inbox, 30%
 * light) so the backdrop shows through; text = same hue mixed toward
 * --ds-tag-text-base (light saturated on dark, deep saturated on
 * light; >= 4.5:1 composited), no outline. Deterministic per tag
 * name (stable hash) until the user saves a color for the tag
 * (2027-01-01), which then wins everywhere. Selected
 * (tag picker) = stronger alpha + semibold, aria-pressed.
 */
export const TAG_PALETTE = TAG_PALETTE_DEFS.map((c) => c.hex);

export function tagColorFor(name: string): string {
  return getTagColor(name);
}

/**
 * Saved tag colors for the workspace (lowercased name -> saved hex),
 * provided once by CrmLayout from GET /api/crm/tags. Tag pills read it
 * so a color picked once is reused everywhere the tag appears; no
 * provider (other surfaces) = derived hash color, unchanged. Saved
 * color wins over derived; DB sentinel defaults never reach the map.
 */
const TagColorsContext = createContext<Record<string, string>>({});
export function TagColorsProvider({ colors, children }: { colors: Record<string, string>; children: ReactNode }) {
  return <TagColorsContext.Provider value={colors}>{children}</TagColorsContext.Provider>;
}
export function useSavedTagColor(name: string): string | undefined {
  const colors = useContext(TagColorsContext);
  return colors[name.trim().toLowerCase()];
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
  color,
}: {
  children: ReactNode;
  tone?: 'neutral' | 'success' | 'warning' | 'danger';
  onClick?: () => void;
  /** Chosen in a tag picker: semibold at the same contrast-safe alpha. */
  selected?: boolean;
  onRemove?: () => void;
  removeLabel?: string;
  title?: string;
  /** Saved tag color; wins over provider map and derived hash. */
  color?: string | null;
}) {
  const savedColor = useSavedTagColor(typeof children === 'string' ? children : '');
  const paletteHex = typeof children === 'string' ? resolveTagColor(children, color ?? savedColor) : TAG_PALETTE[0];
  const toneClass = {
    neutral: `border-transparent ${selected ? 'font-semibold' : ''}`,
    success: 'bg-[var(--ds-success-bg)] text-[var(--ds-success)] border-transparent',
    warning: 'bg-[var(--ds-warning-bg)] text-[var(--ds-warning)] border-transparent',
    danger: 'bg-[var(--ds-danger-bg)] text-[var(--ds-danger)] border-transparent',
  }[tone];
  const cls = cn(
    'inline-flex h-6 items-center gap-1 px-2.5 rounded-full border text-caption font-medium whitespace-nowrap',
    toneClass,
  );
  const style =
    tone === 'neutral'
      ? {
                    backgroundColor: selected
            ? `color-mix(in srgb, ${paletteHex} var(--ds-tag-alpha-selected), transparent)`
            : `color-mix(in srgb, ${paletteHex} var(--ds-tag-alpha), transparent)`,
          color: `color-mix(in srgb, ${paletteHex} var(--ds-tag-text-pct), var(--ds-tag-text-base))`,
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
        className="relative w-full max-h-[90vh] flex flex-col bg-[var(--ds-panel)] border border-[var(--ds-border)] rounded-[var(--radius-modal)] shadow-[var(--shadow-luxury)] animate-modal-in overflow-hidden"
        style={{ maxWidth }}
      >
        <div className="px-6 pt-5 pb-4 flex items-start justify-between gap-3 border-b border-[var(--border)] shrink-0">
          <div className="min-w-0">
            <h2 className="text-[20px] font-semibold leading-6 tracking-tight text-[var(--text-main)]">{title}</h2>
            {subtitle && <p className="mt-0.5 text-caption text-[var(--text-muted)]">{subtitle}</p>}
          </div>
          <Button variant="quiet" iconOnly aria-label="Close" onClick={onClose} className="rounded-full bg-transparent text-[var(--ds-text-secondary)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-text)]" icon={<X className="w-4 h-4" aria-hidden />} />
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-4 min-h-0">{children}</div>
        {footer && (
          <div className="px-6 py-4 border-t border-[var(--border)] flex items-center justify-between gap-2 shrink-0">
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
        'bg-[var(--ds-card)] border rounded-[var(--radius-card)] px-3 py-2.5',
        selected ? 'border-[var(--text-muted)]' : 'border-[var(--ds-card-border)]',
        onClick && 'cursor-pointer hover:bg-[var(--ds-raised)] transition-colors duration-100',
      )}
    >
      <div className="text-row font-medium text-[var(--text-main)]">{title}</div>
      {meta && <div className="mt-0.5 text-caption text-[var(--text-muted)]">{meta}</div>}
      {footer && <div className="mt-2.5 flex items-center justify-between gap-2">{footer}</div>}
    </div>
  );
}

/** Palette picker for a tag's saved color (named swatches, radio group). */
export function TagColorPicker({
  value,
  onChange,
  label = 'Tag color',
}: {
  value: string;
  onChange: (hex: string) => void;
  label?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      {TAG_PALETTE_DEFS.map((c) => {
        const selected = value.toLowerCase() === c.hex.toLowerCase();
        return (
          <button
            key={c.hex}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={c.name}
            title={c.name}
            onClick={() => onChange(c.hex)}
            className="h-6 w-6 shrink-0 cursor-pointer rounded-full transition-transform duration-100 hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ds-focus-ring)]"
            style={{
              backgroundColor: `color-mix(in srgb, ${c.hex} 55%, transparent)`,
              boxShadow: selected ? `0 0 0 2px var(--ds-panel), 0 0 0 4px ${c.hex}` : undefined,
            }}
          />
        );
      })}
    </div>
  );
}

/**
 * EditableTag — a tag pill where it already lives; click it for the
 * simple color picker (Jack 2027-01-01: no tag management page, just
 * a simple way to change the color). Picking saves via onColorChange;
 * the saved color then shows everywhere the tag is reused.
 */
export function EditableTag({
  name,
  onRemove,
  onColorChange,
}: {
  name: string;
  onRemove?: () => void;
  onColorChange: (hex: string) => void;
}) {
  const savedColor = useSavedTagColor(name);
  return (
    <Popover
      label={`Change color of tag ${name}`}
      trigger={({ toggle }) => (
        <Tag onClick={toggle} onRemove={onRemove} removeLabel={`Remove tag ${name}`} title={`Click to change the color of ${name}`}>
          {name}
        </Tag>
      )}
    >
      {(close) => (
        <div className="p-2">
          <p className="mb-2 text-caption font-medium text-[var(--ds-text-secondary)]">{name} color</p>
          <TagColorPicker
            value={resolveTagColor(name, savedColor)}
            label={`Color for tag ${name}`}
            onChange={(hex) => { onColorChange(hex); close(); }}
          />
        </div>
      )}
    </Popover>
  );
}
