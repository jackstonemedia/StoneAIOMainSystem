import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '../../lib/utils';

/**
 * The one Button. Phase 1 shell spec: primary actions are white with
 * black text on dark (inverted near-black/white on light) via
 * --ds-primary-*; every other variant is the neutral raised fill.
 * No borders, hover is background-only 100ms, radius 8, 14px UI type.
 */
export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger' | 'link';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  icon?: ReactNode;
  loading?: boolean;
  /** Icon-only square button; requires aria-label. */
  iconOnly?: boolean;
}

const NEUTRAL =
  'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] border-transparent hover:bg-[var(--ds-button-hover)]';
const variantClass: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--ds-primary-bg)] text-[var(--ds-primary-text)] border-transparent hover:bg-[var(--ds-primary-hover)] font-semibold',
  secondary: `${NEUTRAL} font-medium`,
  quiet: `${NEUTRAL} font-medium`,
  danger: `${NEUTRAL} font-semibold`,
  // Inline text action (Forgot password, Back, Skip) — not a filled
  // button; same text color/weight language, underline on hover.
  link: 'bg-transparent text-[var(--text-main)] border-transparent font-medium underline-offset-4 hover:underline',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', icon, loading, iconOnly, className, children, disabled, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap select-none',
        'h-[var(--ds-control-h)] rounded-[var(--radius-control)] border border-transparent text-[length:var(--text-body-lg)] leading-5',
        iconOnly ? 'w-[var(--ds-control-h)] px-0' : 'px-3',
        'transition-colors duration-100 cursor-pointer',
        'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ds-focus-ring)]',
        'disabled:opacity-45 disabled:cursor-not-allowed disabled:pointer-events-none',
        variantClass[variant],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : icon}
      {!iconOnly && children}
    </button>
  );
});
