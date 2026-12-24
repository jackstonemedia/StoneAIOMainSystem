import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '../../lib/utils';

/**
 * The one Button (Outline Step 2.3). Variants: primary (main action),
 * secondary, quiet, danger. Height/radius/type come from the design
 * values in index.css (Step 2.2); colors from theme variables only.
 */
export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  icon?: ReactNode;
  loading?: boolean;
  /** Icon-only square button; requires aria-label. */
  iconOnly?: boolean;
}

const variantClass: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--btn-bg)] text-[var(--btn-text)] border-transparent hover:bg-[var(--btn-hover)] font-semibold',
  secondary:
    'bg-[var(--surface)] text-[var(--text-main)] border-[var(--border)] hover:bg-[var(--surface-hover)] font-medium',
  quiet:
    'bg-transparent text-[var(--text-muted)] border-transparent hover:bg-[var(--surface-hover)] hover:text-[var(--text-main)] font-medium',
  danger:
    'bg-[var(--ds-danger-bg)] text-[var(--ds-danger)] border-[color-mix(in_srgb,var(--ds-danger)_35%,transparent)] hover:bg-[color-mix(in_srgb,var(--ds-danger)_20%,transparent)] font-semibold',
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
        'h-[var(--ds-control-h)] rounded-[var(--radius-control)] border text-body',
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
