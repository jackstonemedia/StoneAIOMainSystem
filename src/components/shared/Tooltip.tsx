import { cloneElement, useEffect, useId, useRef, useState, type ReactElement } from 'react';
import { cn } from '../../lib/utils';

/**
 * The one Tooltip: hover (400ms) and keyboard focus, Escape dismisses,
 * aria-describedby wires it to the trigger. For icon buttons and terse
 * controls only — never the sole carrier of required information, and
 * never alongside a native `title` on the same element.
 */
export function Tooltip({
  label, side = 'bottom', children,
}: {
  label: string;
  side?: 'top' | 'bottom';
  children: ReactElement<Record<string, unknown>>;
}) {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const id = useId();
  const show = (delay: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(true), delay);
  };
  const hide = () => {
    if (timer.current) clearTimeout(timer.current);
    setOpen(false);
  };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') hide(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const child = cloneElement(children, {
    'aria-describedby': open ? id : undefined,
    onMouseEnter: (e: unknown) => { show(400); (children.props.onMouseEnter as ((e: unknown) => void) | undefined)?.(e); },
    onMouseLeave: (e: unknown) => { hide(); (children.props.onMouseLeave as ((e: unknown) => void) | undefined)?.(e); },
    onFocus: (e: unknown) => { show(0); (children.props.onFocus as ((e: unknown) => void) | undefined)?.(e); },
    onBlur: (e: unknown) => { hide(); (children.props.onBlur as ((e: unknown) => void) | undefined)?.(e); },
    onClick: (e: unknown) => { hide(); (children.props.onClick as ((e: unknown) => void) | undefined)?.(e); },
  });
  return (
    <span className="relative inline-flex shrink-0">
      {child}
      {open && (
        <span
          id={id}
          role="tooltip"
          className={cn(
            'pointer-events-none absolute left-1/2 z-[60] -translate-x-1/2 whitespace-nowrap',
            'rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2 py-1',
            'text-caption font-medium text-[var(--text-main)] shadow-[var(--shadow-luxury)] animate-menu-in',
            side === 'bottom' ? 'top-full mt-1.5 origin-top' : 'bottom-full mb-1.5 origin-bottom',
          )}
        >
          {label}
        </span>
      )}
    </span>
  );
}
