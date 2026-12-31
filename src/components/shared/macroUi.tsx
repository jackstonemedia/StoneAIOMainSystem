/**
 * Conversations page-local design primitives (Macro-standard shell,
 * Stone identity). Page-local CSS variables only — nothing here touches
 * global CSS. Spec palette: dark neutrals #0E0E0E / #121212 / #171717 /
 * #1F1F1F, border #262626, text #FFFFFF, secondary #C7C7C7, muted
 * #818181, white primary. Raw button/input/textarea live ONLY in the
 * three primitives below (design-lint ratchet counts raw elements).
 */
import React, { useEffect, useRef, useState } from 'react';
import { SlidersHorizontal, Star, X } from './icons';
import { initials } from '../../pages/conversations/components/inboxShared';

/* Palette vars (--mc-*) are page-local: see macroTree.MC_VARS. */

export function McBtn({
  children,
  className = '',
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...rest}
      className={`inline-flex items-center justify-center gap-1.5 outline-none transition-colors duration-100 ease-out focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ds-focus-ring)] disabled:cursor-not-allowed disabled:opacity-45 ${className}`}
    >
      {children}
    </button>
  );
}

export function McInput({ className = '', ...rest }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...rest}
      className={`w-full bg-transparent text-[13px] text-[var(--mc-text)] outline-none placeholder:text-[var(--mc-muted)] ${className}`}
    />
  );
}

export function McTextarea({
  className = '',
  ref,
  ...rest
}: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: React.Ref<HTMLTextAreaElement> }) {
  return (
    <textarea
      ref={ref}
      {...rest}
      className={`w-full resize-none bg-transparent text-[14px] leading-5 text-[var(--mc-text)] outline-none placeholder:text-[var(--mc-muted)] ${className}`}
    />
  );
}

/** Circular icon action used across the channel header. */
export function CircleAction({
  label,
  title,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  title?: string;
  active?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <McBtn
      aria-label={label}
      title={title ?? label}
      aria-pressed={active || undefined}
      disabled={disabled}
      onClick={onClick}
      className={`h-8 w-8 shrink-0 rounded-full border border-[var(--mc-border)] ${
        active
          ? 'bg-[var(--mc-primary)] text-[var(--mc-on-primary)]'
          : 'bg-[var(--mc-raised)] text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]'
      }`}
    >
      {children}
    </McBtn>
  );
}

export function McAvatar({
  label,
  avatarUrl,
  size = 28,
  square = false,
}: {
  label: string;
  avatarUrl?: string | null;
  size?: number;
  square?: boolean;
}) {
  const radius = square ? 'rounded-[8px]' : 'rounded-full';
  if (avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt=""
        className={`${radius} shrink-0 object-cover`}
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={`${radius} inline-flex shrink-0 select-none items-center justify-center bg-[var(--mc-hover)] font-semibold text-[var(--mc-secondary)]`}
      style={{ width: size, height: size, fontSize: size <= 20 ? 9 : 11 }}
    >
      {initials(label)}
    </span>
  );
}

export interface McMenuItem {
  id: string;
  label: string;
  /** Honest sub-label, e.g. "Not built yet" — shown, never hidden. */
  hint?: string;
  icon?: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
  /** Pre-highlighted row (reference three-dot menu first item). */
  active?: boolean;
  /** Keyboard shortcut shown right-aligned, e.g. "Alt + F". */
  shortcut?: string;
  /** Render a divider above this item. */
  separatorBefore?: boolean;
  onSelect?: () => void;
}

/** Anchored popover menu. Closes on outside click / Escape. */
export function McMenu({
  open,
  onClose,
  items,
  align = 'left',
  width = 248,
  header,
  placement = 'down',
}: {
  open: boolean;
  onClose: () => void;
  items: McMenuItem[];
  align?: 'left' | 'right';
  width?: number;
  header?: string;
  placement?: 'down' | 'up';
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [shiftX, setShiftX] = useState(0);
  useEffect(() => {
    if (!open) { setShiftX(0); return; }
    // Keep the menu inside the viewport (mobile three-dot menu).
    const el = ref.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      const overflow = rect.right - (window.innerWidth - 8);
      if (overflow > 0) setShiftX(-overflow);
    }
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div
      ref={ref}
      role="menu"
      className={`mc-menu absolute ${placement === 'up' ? 'bottom-[calc(100%+6px)]' : 'top-[calc(100%+6px)]'} z-50 overflow-hidden rounded-[14px] border border-[var(--mc-border)] bg-[var(--mc-raised)] p-1.5 shadow-[var(--mc-shadow)] ${
        align === 'right' ? 'right-0' : 'left-0'
      }`}
      style={{ width, maxWidth: 'calc(100vw - 16px)', transform: shiftX ? `translateX(${shiftX}px)` : undefined }}
    >
      {header && (
        <p className="px-2.5 pb-1 pt-2 text-[12px] font-medium leading-4 text-[var(--mc-muted)]">
          {header}
        </p>
      )}
      {items.map((item) => (
        <span key={item.id} className="block">
        {item.separatorBefore && <span className="mx-2 my-1 block h-px bg-[var(--mc-border)]" aria-hidden />}
        <McBtn
          role="menuitem"
          disabled={item.disabled}
          onClick={() => {
            onClose();
            item.onSelect?.();
          }}
          className={`h-8 w-full !justify-start rounded-[8px] px-2.5 text-left hover:bg-[var(--mc-border)] ${item.active ? 'bg-[var(--mc-border)]' : ''} ${
            item.danger ? 'text-[var(--mc-danger)]' : 'text-[var(--mc-text)]'
          }`}
        >
          {item.icon && <span className="shrink-0 text-[var(--mc-muted)]">{item.icon}</span>}
          <span className="flex min-w-0 flex-1 items-baseline gap-2">
            <span className="shrink-0 truncate text-[13.5px] leading-5">
              {item.label}
              {item.checked ? ' ✓' : ''}
            </span>
            {item.hint && (
              <span className="truncate text-[11px] leading-4 text-[var(--mc-muted)]">
                {item.hint}
              </span>
            )}
          </span>
          {item.shortcut && (
            <span className="shrink-0 rounded-[5px] bg-[var(--mc-hover)] px-1.5 py-px text-[10.5px] font-medium text-[var(--mc-muted)]">
              {item.shortcut}
            </span>
          )}
        </McBtn>
        </span>
      ))}
    </div>
  );
}

/** Tab pill: messages / attachments / calls / participants. */
export function TabPill<T extends string>({
  tabs,
  value,
  onChange,
  ariaLabel,
}: {
  tabs: { id: T; label: string; count?: number }[];
  value: T;
  onChange: (id: T) => void;
  ariaLabel: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="inline-flex min-w-0 max-w-full items-center gap-0.5 overflow-x-auto rounded-full border border-[var(--mc-border)] bg-[var(--mc-raised)] p-[2px] [scrollbar-width:none]"
    >
      {tabs.map((tab) => (
        <McBtn
          key={tab.id}
          role="tab"
          aria-selected={value === tab.id}
          onClick={() => onChange(tab.id)}
          className={`h-6 whitespace-nowrap rounded-full px-3 text-[13.5px] leading-5 font-medium ${
            value === tab.id
              ? 'bg-[var(--mc-border)] text-[var(--mc-text)]'
              : 'text-[var(--mc-secondary)] hover:text-[var(--mc-text)]'
          }`}
        >
          {tab.label}
          {tab.count !== undefined && (
            <span className="tabular-nums opacity-70">{tab.count}</span>
          )}
        </McBtn>
      ))}
    </div>
  );
}

/**
 * Collapsible tree section (reference: sentence-case label left,
 * sliders icon right opening the section menu; drag the label to
 * reorder sections — rows stay clickable).
 */
export function TreeSection({
  label,
  collapsed,
  onToggle,
  options,
  onDragStartSection,
  onDropSection,
  indent = false,
  muted = false,
  children,
}: {
  label: string;
  collapsed: boolean;
  onToggle: () => void;
  options?: McMenuItem[];
  onDragStartSection: () => void;
  onDropSection: () => void;
  /** Subgroup header (e.g. Team under Direct messages): label indented one step. */
  indent?: boolean;
  /** De-emphasized section (e.g. External): quieter label, same behavior. */
  muted?: boolean;
  children: React.ReactNode;
}) {
  const [dragOver, setDragOver] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <section
      aria-label={label}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        onDropSection();
      }}
      className={dragOver ? 'rounded-[10px] outline outline-1 outline-[var(--mc-border)]' : ''}
    >
      {/* Header padding aligns the label with the row icon edge below
          (container 8 + button 12 = row 8 + row padding 12 = 20px;
          indented subgroup 28px both). Section gap 18px above the
          heading, 6px from heading to first row. */}
      <div className={`relative flex items-center pb-[6px] pt-[18px] ${indent ? 'pl-4 pr-2' : 'px-2'}`}>
        <McBtn
          aria-expanded={!collapsed}
          onClick={onToggle}
          draggable
          title="Drag to reorder section"
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = 'move';
            onDragStartSection();
          }}
          className={`min-w-0 flex-1 cursor-grab !justify-start rounded-[6px] px-3 py-0 text-left text-[13px] leading-5 tracking-[0.02em] hover:text-[var(--mc-text)] ${muted ? 'font-normal text-[var(--mc-muted)]' : 'font-medium text-[var(--mc-secondary)]'}`}
        >
          <span className="truncate">{label}</span>
          {collapsed && <span aria-hidden className="text-[var(--mc-muted)]">›</span>}
        </McBtn>
        {options && options.length > 0 && (
          <>
            <McBtn
              aria-label={`${label} options`}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
              className="h-5 w-5 shrink-0 rounded-full text-[var(--mc-muted)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]"
            >
              <SlidersHorizontal size={14} aria-hidden />
            </McBtn>
            <McMenu open={menuOpen} onClose={() => setMenuOpen(false)} align="right" items={options} width={240} />
          </>
        )}
      </div>
      {/* 2px between 32px rows = 34px pitch, matching the Mail sidebar. */}
      {!collapsed && <div className={`space-y-[2px] ${indent ? 'pl-4 pr-2' : 'px-2'}`}>{children}</div>}
    </section>
  );
}

/** One tree row (channel / DM / team / external conversation). */
export function TreeRow({
  icon,
  label,
  sub,
  trailing,
  badge,
  selected,
  favorite,
  onToggleFavorite,
  onSelect,
  onContextMenu,
}: {
  icon: React.ReactNode;
  label: string;
  sub?: string;
  trailing?: string;
  badge?: number;
  selected?: boolean;
  favorite?: boolean;
  onToggleFavorite?: () => void;
  onSelect: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
}) {
  return (
    <div
      onContextMenu={onContextMenu}
      className={`group relative flex h-8 items-center gap-2.5 rounded-[8px] px-3 transition-colors duration-100 ease-out ${
        selected ? 'bg-[var(--mc-hover)]' : 'hover:bg-[var(--mc-raised)]'
      }`}
    >
      <McBtn
        aria-current={selected || undefined}
        onClick={onSelect}
        className="min-w-0 flex-1 !justify-start gap-2.5 text-left"
      >
        <span className="shrink-0 text-[var(--mc-muted)]">{icon}</span>
        <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
          <span
            className={`truncate text-[13.5px] leading-5 ${
              badge ? 'font-semibold text-[var(--mc-text)]' : 'text-[var(--mc-secondary)]'
            } ${selected ? '!text-[var(--mc-text)]' : ''} ${sub ? 'max-w-[62%] shrink-0' : ''}`}
          >
            {label}
          </span>
          {sub && <span className="truncate text-[12px] leading-4 text-[var(--mc-muted)]">{sub}</span>}
        </span>
        {trailing && (
          <span className="shrink-0 text-[11px] tabular-nums text-[var(--mc-muted)] transition-opacity group-hover:opacity-0">{trailing}</span>
        )}
        {badge !== undefined && badge > 0 && (
          <span className="shrink-0 rounded-full bg-[var(--mc-primary)] px-1.5 py-px text-[10.5px] font-semibold tabular-nums text-[var(--mc-on-primary)] transition-opacity group-hover:opacity-0">
            {badge}
          </span>
        )}
      </McBtn>
      {onToggleFavorite && (
        <McBtn
          aria-label={favorite ? `Remove ${label} from favorites` : `Add ${label} to favorites`}
          aria-pressed={!!favorite}
          onClick={onToggleFavorite}
          className={`absolute right-1 top-1/2 h-6 w-6 -translate-y-1/2 rounded-full transition-opacity hover:bg-[var(--mc-border)] ${
            favorite
              ? 'text-[var(--mc-text)] opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
              : 'text-[var(--mc-muted)] opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
          }`}
        >
          <Star className="h-3 w-3" aria-hidden weight={favorite ? 'fill' : 'regular'} />
        </McBtn>
      )}
    </div>
  );
}

export function TreeEmpty({ children }: { children: React.ReactNode }) {
  return <p className="px-3 py-1 text-[12.5px] leading-[18px] text-[var(--mc-muted)]">{children}</p>;
}

/** Plain honest state for surfaces whose backend does not exist yet. */
export function NotBuiltNote({ title, body }: { title: string; body: string }) {
  return (
    <div className="w-full rounded-[12px] border border-[var(--mc-border)] bg-[var(--mc-raised)] px-4 py-3">
      <p className="text-[13.5px] font-semibold text-[var(--mc-text)]">{title}</p>
      <p className="mt-0.5 text-[12.5px] leading-[18px] text-[var(--mc-secondary)]">{body}</p>
    </div>
  );
}

/** Small centered dialog for rename / topic / create / invite forms. */
export function McDialog({
  title,
  onClose,
  wide,
  align = 'center',
  children,
}: {
  title: string;
  onClose: () => void;
  wide?: boolean;
  /** 'top' anchors near the top like the reference create-channel wizard. */
  align?: 'center' | 'top';
  children: React.ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div
      className={`mc-backdrop fixed inset-0 z-[70] flex items-end justify-center bg-[var(--mc-scrim)] p-3 backdrop-blur-[3px] ${align === 'top' ? 'sm:items-start sm:pt-[92px]' : 'sm:items-center'}`}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`mc-modal w-full ${wide ? 'max-w-[600px]' : 'max-w-[420px]'} rounded-[20px] border border-[var(--mc-border)] bg-[var(--mc-raised)] px-7 py-6 shadow-[var(--mc-shadow-lg)]`}>
        <div className="flex items-start gap-3">
          <p className="min-w-0 flex-1 text-[20px] font-semibold tracking-tight text-[var(--mc-text)]">{title}</p>
          <McBtn aria-label="Close" onClick={onClose} className="h-7 w-7 shrink-0 rounded-full text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]">
            <X className="h-4 w-4" aria-hidden />
          </McBtn>
        </div>
        <div className="mt-3">{children}</div>
      </div>
    </div>
  );
}

export function DialogField({
  label,
  value,
  onChange,
  placeholder,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  return (
    <label className="mb-3 block">
      <span className="mb-1 block text-[12px] font-medium text-[var(--mc-secondary)]">{label}</span>
      <span className="block rounded-[10px] border border-[var(--mc-border)] bg-[var(--mc-raised)] px-3 py-2 focus-within:border-[var(--mc-muted)]">
        <McInput
          value={value}
          autoFocus={autoFocus}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
      </span>
    </label>
  );
}

export function DialogActions({
  onCancel,
  submitLabel,
  onSubmit,
  disabled,
  danger,
}: {
  onCancel: () => void;
  submitLabel: string;
  onSubmit: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <div className="mt-4 flex items-center justify-end gap-2">
      <McBtn
        onClick={onCancel}
        className="rounded-full border border-[var(--mc-border)] bg-[var(--mc-raised)] px-4 py-1.5 text-[13px] font-medium text-[var(--mc-secondary)] hover:bg-[var(--mc-hover)] hover:text-[var(--mc-text)]"
      >
        Cancel
      </McBtn>
      <McBtn
        onClick={onSubmit}
        disabled={disabled}
        className={`rounded-full px-4 py-1.5 text-[13px] font-semibold ${
          danger
            ? 'bg-[var(--mc-danger-bg)] text-[var(--mc-danger)] hover:bg-[var(--mc-danger-bg-hover)]'
            : 'bg-[var(--mc-primary)] text-[var(--mc-on-primary)] hover:opacity-90'
        }`}
      >
        {submitLabel}
      </McBtn>
    </div>
  );
}

/**
 * Page-local motion (second measured spec): menus 120ms, modals
 * 160ms, hover 100ms, ease-out, no bounce/overshoot anywhere.
 * Rendered once by the page; class names are mc-prefixed so nothing
 * leaks into global CSS.
 */
export function McMotionStyle() {
  return (
    <style>{`
      @keyframes mc-menu-in { from { opacity: 0; transform: translateY(-2px); } to { opacity: 1; transform: translateY(0); } }
      @keyframes mc-modal-in { from { opacity: 0; transform: translateY(4px) scale(0.99); } to { opacity: 1; transform: translateY(0) scale(1); } }
      @keyframes mc-fade-in { from { opacity: 0; } to { opacity: 1; } }
      .mc-menu { animation: mc-menu-in 120ms ease-out; }
      .mc-modal { animation: mc-modal-in 160ms ease-out; }
      .mc-backdrop { animation: mc-fade-in 160ms ease-out; }
      .mc-thread { animation: mc-fade-in 120ms ease-out; }
      @media (prefers-reduced-motion: reduce) {
        .mc-menu, .mc-modal, .mc-backdrop, .mc-thread { animation: none; }
      }
    `}</style>
  );
}

/** Right-click context menu at the cursor (Slack-style rows + tree). */
export function McContextMenu({
  x,
  y,
  items,
  onClose,
}: {
  x: number;
  y: number;
  items: McMenuItem[];
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onClose, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onClose, true);
    };
  }, [onClose]);
  const width = 248;
  const left = Math.min(x, window.innerWidth - width - 8);
  const top = Math.min(y, window.innerHeight - items.length * 44 - 16);
  return (
    <div
      ref={ref}
      role="menu"
      className="mc-menu fixed z-[80] overflow-hidden rounded-[14px] border border-[var(--mc-border)] bg-[var(--mc-raised)] p-1.5 shadow-[var(--mc-shadow)]"
      style={{ left: Math.max(8, left), top: Math.max(8, top), width }}
    >
      {items.map((item) => (
        <span key={item.id} className="block">
        {item.separatorBefore && <span className="mx-2 my-1 block h-px bg-[var(--mc-border)]" aria-hidden />}
        <McBtn
          role="menuitem"
          disabled={item.disabled}
          onClick={() => {
            onClose();
            item.onSelect?.();
          }}
          className={`h-8 w-full !justify-start rounded-[8px] px-2.5 text-left hover:bg-[var(--mc-border)] ${
            item.danger ? 'text-[var(--mc-danger)]' : 'text-[var(--mc-text)]'
          }`}
        >
          {item.icon && <span className="shrink-0 text-[var(--mc-muted)]">{item.icon}</span>}
          <span className="flex min-w-0 flex-1 items-baseline gap-2">
            <span className="truncate text-[13.5px] leading-5">{item.label}</span>
            {item.hint && (
              <span className="truncate text-[11px] leading-4 text-[var(--mc-muted)]">{item.hint}</span>
            )}
          </span>
          {item.shortcut && (
            <span className="shrink-0 rounded-[5px] bg-[var(--mc-hover)] px-1.5 py-px text-[10.5px] font-medium text-[var(--mc-muted)]">
              {item.shortcut}
            </span>
          )}
        </McBtn>
        </span>
      ))}
    </div>
  );
}

export const REACTION_EMOJI = ['👍', '❤️', '🎉', '👀', '🙏', '✅', '🔥', '😀'];

/**
 * Reaction picker. Designed and reachable from the hover toolbar and
 * context menu; picking one is honest about the missing backend
 * (onPick decides — the page shows the not-built note). No fake
 * reaction counts are ever rendered.
 */
export function ReactionPicker({
  onPick,
  onClose,
}: {
  onPick: (emoji: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  return (
    <div
      ref={ref}
      role="menu"
      aria-label="Add reaction"
      className="mc-menu absolute bottom-[calc(100%+8px)] right-0 z-50 rounded-[14px] border border-[var(--mc-border)] bg-[var(--mc-raised)] p-2 shadow-[var(--mc-shadow)]"
    >
      <div className="flex gap-0.5">
        {REACTION_EMOJI.map((e) => (
          <McBtn
            key={e}
            aria-label={`React with ${e}`}
            onClick={() => onPick(e)}
            className="h-8 w-8 rounded-full text-[16px] hover:bg-[var(--mc-hover)]"
          >
            {e}
          </McBtn>
        ))}
      </div>
      <p className="px-1 pb-0.5 pt-1.5 text-[11px] text-[var(--mc-muted)]">
        Reactions are not built yet — picking one will not save.
      </p>
    </div>
  );
}
