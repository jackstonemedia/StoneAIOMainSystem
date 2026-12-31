import { forwardRef, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { Check, CaretDown as ChevronDown, MagnifyingGlass as Search, X } from './icons';
import { cn } from '../../lib/utils';

/** Form fields (Outline Step 2.3) — one look for every form in the product. */

const controlClass =
  'w-full h-[var(--ds-control-h)] px-3 rounded-[var(--radius-input)] border border-[var(--ds-border)] ' +
  'bg-[var(--ds-panel)] text-[var(--ds-text)] text-[length:var(--text-body-lg)] leading-5 placeholder:text-[var(--ds-text-muted)] ' +
  'outline-none transition-colors duration-100 ' +
  'focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] ' +
  'disabled:opacity-45 disabled:cursor-not-allowed';

export function Field({
  label,
  error,
  hint,
  children,
  className,
}: {
  label?: string;
  error?: string | null;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cn('block', className)}>
      {label && <span className="block mb-1.5 text-caption font-medium text-[var(--ds-text-secondary)]">{label}</span>}
      {children}
      {error ? (
        <span className="block mt-1.5 text-caption text-[var(--ds-danger)]">{error}</span>
      ) : hint ? (
        <span className="block mt-1.5 text-caption text-[var(--text-muted)]">{hint}</span>
      ) : null}
    </label>
  );
}

export const TextField = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function TextField({ className, ...rest }, ref) {
    return <input ref={ref} className={cn(controlClass, className)} {...rest} />;
  },
);

export const TextAreaField = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function TextAreaField({ className, rows = 4, ...rest }, ref) {
    return (
      <textarea
        ref={ref}
        rows={rows}
        className={cn(controlClass, 'h-auto py-2 resize-y leading-[18px]', className)}
        {...rest}
      />
    );
  },
);

export const SelectField = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  function SelectField({ className, children, ...rest }, ref) {
    return (
      <span className="relative block">
        <select ref={ref} className={cn(controlClass, 'appearance-none pr-8 cursor-pointer', className)} {...rest}>
          {children}
        </select>
        <ChevronDown
          className="w-4 h-4 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-[var(--text-muted)]"
          aria-hidden
        />
      </span>
    );
  },
);

/** The one search box (Outline Step 2.3). */
export function SearchInput({
  value,
  onChange,
  placeholder = 'Search',
  ariaLabel,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <span className={cn('relative block shrink min-w-0', className)}>
      <Search
        className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-[var(--text-muted)]"
        aria-hidden
      />
      <input
        type="search"
        value={value}
        aria-label={ariaLabel ?? placeholder}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={cn(controlClass, 'pl-8', value ? 'pr-8' : 'pr-3', 'bg-[var(--ds-panel)] text-[var(--ds-text)] placeholder:text-[var(--ds-text-muted)] [&::-webkit-search-cancel-button]:hidden')}
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => onChange('')}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-[var(--radius-control)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--ds-hover)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ds-focus-ring)]"
        >
          <X className="w-3.5 h-3.5" aria-hidden />
        </button>
      )}
    </span>
  );
}

/** Checkbox — 16px box; 4px radius is the one small-control exception to the 8px control radius. */
export function Checkbox({
  checked,
  indeterminate,
  onChange,
  ariaLabel,
}: {
  checked: boolean;
  indeterminate?: boolean;
  onChange: () => void;
  ariaLabel: string;
}) {
  const filled = checked || indeterminate;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={indeterminate ? 'mixed' : checked}
      aria-label={ariaLabel}
      onClick={(e) => {
        e.stopPropagation();
        onChange();
      }}
      className={cn(
        'w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 cursor-pointer transition-colors duration-100',
        'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ds-focus-ring)]',
        filled
          ? 'bg-[var(--ds-primary-bg)] border-transparent text-[var(--ds-primary-text)]'
          : 'bg-transparent border-[var(--border)] text-transparent hover:border-[var(--ds-text-muted)]',
      )}
    >
      {indeterminate && !checked ? (
        <span aria-hidden className="w-2 h-[2px] rounded-full bg-current" />
      ) : (
        <Check className="w-3 h-3" weight="bold" aria-hidden />
      )}
    </button>
  );
}

export function Radio({
  checked,
  onChange,
  name,
  ariaLabel,
}: {
  checked: boolean;
  onChange: () => void;
  name?: string;
  ariaLabel: string;
}) {
  return (
    <input
      type="radio"
      name={name}
      checked={checked}
      aria-label={ariaLabel}
      onChange={onChange}
      className="w-4 h-4 shrink-0 cursor-pointer accent-[var(--primary)] focus-visible:outline-2 focus-visible:outline-[var(--ds-focus-ring)]"
    />
  );
}

/** Hidden file picker input — pages trigger it via ref from a shared Button. */
export const HiddenFileInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function HiddenFileInput(props, ref) {
    return <input ref={ref} type="file" className="hidden" {...props} />;
  },
);
