import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { CircleNotch, Plus } from './icons';
import { cn } from '../../lib/utils';

/**
 * The one Button (Outline Step 2.3). Jack rule 2026-12-23: no
 * one-button-different-color. Every variant renders the same neutral
 * solid fill/text in every theme with NO outline/border (Jack
 * 2026-12-23); hierarchy comes from placement, label, and font weight
 * only (primary/danger semibold), never a different-colored button.
 * Hover is the same subtle solid shift for all. Height/
 * radius/type come from the design values in index.css (Step 2.2).
 *
 * Macro-audit foundation (Jack, 2026-12-31): the shared button takes the
 * reference "+ New" shape — a full pill, raised neutral fill, Phosphor
 * icon — via `pill`, and `NewButton` below is that exact sidebar
 * create button (full-width pill, Plus + label) for every page lane.
 */
export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger' | 'link';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  icon?: ReactNode;
  loading?: boolean;
  /** Icon-only square button; requires aria-label. */
  iconOnly?: boolean;
  /** Reference "+ New" shape: full pill instead of 8px control radius. */
  pill?: boolean;
}

const NEUTRAL =
  'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] border-transparent hover:bg-[var(--ds-button-hover)]';
const variantClass: Record<ButtonVariant, string> = {
  primary: `${NEUTRAL} font-semibold`,
  secondary: `${NEUTRAL} font-medium`,
  quiet: `${NEUTRAL} font-medium`,
  danger: `${NEUTRAL} font-semibold`,
  // Inline text action (Forgot password, Back, Skip) — not a filled
  // button; same text color/weight language, underline on hover.
  link: 'bg-transparent text-[var(--text-main)] border-transparent font-medium underline-offset-4 hover:underline',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', icon, loading, iconOnly, pill, className, children, disabled, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap select-none',
        'h-[var(--ds-control-h)] border border-transparent text-[length:var(--text-body)] leading-[18px]',
        pill ? 'rounded-[var(--radius-pill)]' : 'rounded-[var(--radius-control)]',
        iconOnly ? 'w-[var(--ds-control-h)] px-0' : pill ? 'px-4' : 'px-3',
        'transition-colors duration-100 cursor-pointer',
        'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ds-focus-ring)]',
        'disabled:opacity-45 disabled:cursor-not-allowed disabled:pointer-events-none',
        variantClass[variant],
        className,
      )}
      {...rest}
    >
      {loading ? <CircleNotch className="w-4 h-4 animate-spin" aria-hidden /> : icon}
      {!iconOnly && children}
    </button>
  );
});

export interface NewButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** Defaults to "New" — the one create label in every sidebar. */
  label?: string;
  /** Full-width sidebar pill (default) vs inline pill. */
  fullWidth?: boolean;
}

/**
 * The one "+ New" button (reference sidebar create action): 36px pill,
 * raised neutral fill (#1B1B1B dark / panel light via --ds-raised),
 * Phosphor Plus, 14px medium label, left-aligned when full-width.
 * Page lanes: `<NewButton onClick={…} />` at the top of the page
 * sidebar, under the section header — never a hand-rolled variant.
 */
export const NewButton = forwardRef<HTMLButtonElement, NewButtonProps>(function NewButton(
  { label = 'New', fullWidth = true, className, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        'inline-flex h-9 shrink-0 select-none items-center gap-2 whitespace-nowrap rounded-[var(--radius-pill)] px-3.5',
        'bg-[var(--ds-raised)] text-[length:var(--text-body-lg)] font-medium leading-5 text-[var(--ds-text)]',
        'transition-colors duration-100 cursor-pointer hover:bg-[var(--ds-selected)]',
        'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ds-focus-ring)]',
        'disabled:opacity-45 disabled:cursor-not-allowed disabled:pointer-events-none',
        fullWidth ? 'w-full justify-start' : 'justify-center',
        className,
      )}
      {...rest}
    >
      <Plus size={16} aria-hidden className="shrink-0" />
      {label}
    </button>
  );
});
