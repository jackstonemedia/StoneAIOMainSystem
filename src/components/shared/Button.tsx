import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '../../lib/utils';

/**
 * The one Button (Outline Step 2.3). Jack rule 2026-12-23: no
 * one-button-different-color. Every variant renders the same neutral
 * solid fill/text in every theme with NO outline/border (Jack
 * 2026-12-23); hierarchy comes from placement, label, and font weight
 * only (primary/danger semibold), never a different-colored button.
 * Hover is the same subtle solid shift for all. Height/
 * radius/type come from the design values in index.css (Step 2.2).
 */
export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger' | 'link';
/** md = page actions, sm = dense toolbars/table rows, xs = inline row actions. */
export type ButtonSize = 'md' | 'sm' | 'xs';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ReactNode;
  loading?: boolean;
  /** Icon-only square button; requires aria-label. */
  iconOnly?: boolean;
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

const sizeClass: Record<ButtonSize, string> = {
  md: 'h-[var(--ds-control-h)] px-3 text-[length:var(--text-body)] leading-[18px]',
  sm: 'h-[var(--ds-control-h-sm)] px-2.5 text-[length:var(--text-body)] leading-[18px]',
  xs: 'h-[var(--ds-control-h-xs)] px-2 text-[length:var(--text-caption)] leading-[16px]',
};
const iconOnlyWidth: Record<ButtonSize, string> = {
  md: 'w-[var(--ds-control-h)]',
  sm: 'w-[var(--ds-control-h-sm)]',
  xs: 'w-[var(--ds-control-h-xs)]',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon, loading, iconOnly, className, children, disabled, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap select-none',
        'rounded-[var(--radius-control)] border border-transparent',
        sizeClass[size],
        iconOnly && `${iconOnlyWidth[size]} px-0`,
        'transition-colors duration-100 cursor-pointer',
        'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ds-focus-ring)]',
        'disabled:opacity-45 disabled:cursor-not-allowed disabled:pointer-events-none',
        variantClass[variant],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className={size === 'xs' ? 'w-3.5 h-3.5 animate-spin' : 'w-4 h-4 animate-spin'} aria-hidden /> : icon}
      {!iconOnly && children}
    </button>
  );
});
