import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle, Info, Loader2, X, XCircle } from 'lucide-react';
import { cn } from '../../lib/utils';

/** Loading state + message toast (Outline Step 2.3). */

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn('w-4 h-4 animate-spin text-[var(--text-muted)]', className)} aria-hidden />;
}

export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 px-6 py-16 text-body text-[var(--text-muted)]" role="status">
      <Spinner />
      {label}
    </div>
  );
}

/** Skeleton rows matching the DataTable rhythm while a list loads. */
export function SkeletonRows({ rows = 8 }: { rows?: number }) {
  return (
    <div aria-hidden className="flex-1 overflow-hidden">
      <div className="h-[37px] bg-[var(--surface)] shadow-[0_1px_0_var(--border)]" />
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="flex items-center gap-4 px-4 py-[13px] border-b border-[color-mix(in_srgb,var(--border)_55%,transparent)]"
        >
          <div className="skeleton w-4 h-4 rounded-[4px] shrink-0" />
          <div className="skeleton h-[30px] w-[30px] rounded-full shrink-0" />
          <div className="skeleton h-3.5 w-36 rounded" />
          <div className="skeleton h-3.5 w-28 rounded hidden sm:block" />
          <div className="skeleton h-3.5 w-44 rounded hidden md:block" />
          <div className="skeleton h-3.5 w-24 rounded hidden lg:block" />
          <div className="skeleton h-3.5 w-20 rounded hidden lg:block" />
        </div>
      ))}
    </div>
  );
}

/**
 * Error state — a load FAILURE, never dressed as an empty list
 * (enterprise proof, Inbox+Contacts). Distinct from EmptyState by
 * role="alert", the warning mark, and a required retry path: the
 * user must be able to tell "nothing here" from "it broke", and
 * recover without reloading the page.
 */
export function ErrorState({
  title,
  description,
  onRetry,
  retryLabel = 'Retry',
  className,
}: {
  title: string;
  description?: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn('flex flex-col items-center justify-center text-center px-6 py-16', className)}
    >
      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--ds-danger-bg)]">
        <AlertTriangle className="h-5 w-5 text-[var(--ds-danger)]" aria-hidden />
      </span>
      <p className="mt-3 text-body-lg font-medium text-[var(--text-main)]">{title}</p>
      {description && <p className="mt-1 text-body text-[var(--text-muted)] max-w-[400px]">{description}</p>}
      {onRetry && (
        <div className="mt-4">
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-2 rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] px-3.5 py-2 text-body font-medium text-[var(--text-main)] cursor-pointer transition-colors duration-100 hover:bg-[var(--ds-button-hover)] focus-visible:outline-2 focus-visible:outline-[var(--ds-focus-ring)]"
          >
            {retryLabel}
          </button>
        </div>
      )}
    </div>
  );
}

// ── Toast ────────────────────────────────────────────────────────────────────
// Implementation lives in the shared design system; src/components/ui/Toast
// re-exports this so existing pages keep working until they migrate (Step 3).

type ToastType = 'success' | 'error' | 'warning' | 'info';
interface ToastItemData {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
}
interface ToastContextValue {
  toast: (type: ToastType, title: string, message?: string) => void;
}

const ToastContext = createContext<ToastContextValue>({ toast: () => {} });
export const useToast = () => useContext(ToastContext);

const toastIcons: Record<ToastType, { Icon: typeof CheckCircle; cls: string }> = {
  success: { Icon: CheckCircle, cls: 'text-[var(--ds-success)] bg-[var(--ds-success-bg)] border-[color-mix(in_srgb,var(--ds-success)_35%,transparent)]' },
  error: { Icon: XCircle, cls: 'text-[var(--ds-danger)] bg-[var(--ds-danger-bg)] border-[color-mix(in_srgb,var(--ds-danger)_35%,transparent)]' },
  warning: { Icon: AlertTriangle, cls: 'text-[var(--ds-warning)] bg-[var(--ds-warning-bg)] border-[color-mix(in_srgb,var(--ds-warning)_35%,transparent)]' },
  info: { Icon: Info, cls: 'text-[var(--text-main)] bg-[var(--surface-hover)] border-[var(--border)]' },
};

function ToastItem({ toast, onRemove }: { toast: ToastItemData; onRemove: (id: string) => void }) {
  const { Icon, cls } = toastIcons[toast.type];
  return (
    <div
      className="flex items-start gap-3 p-3.5 bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] shadow-[var(--shadow-luxury)] w-80 max-w-[calc(100vw-32px)] animate-toast-in"
      role="alert"
    >
      <div className={cn('p-1.5 rounded-[var(--radius-control)] border shrink-0', cls)}>
        <Icon className="w-4 h-4" aria-hidden />
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-body font-semibold text-[var(--text-main)]">{toast.title}</div>
        {toast.message && <div className="text-caption text-[var(--text-muted)] mt-0.5">{toast.message}</div>}
      </div>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => onRemove(toast.id)}
        className="text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors shrink-0 cursor-pointer rounded-[var(--radius-control)] focus-visible:outline-2 focus-visible:outline-[var(--ds-focus-ring)]"
      >
        <X className="w-3.5 h-3.5" aria-hidden />
      </button>
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItemData[]>([]);

  const toast = useCallback((type: ToastType, title: string, message?: string) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((prev) => [...prev, { id, type, title, message }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4000);
  }, []);

  const remove = useCallback((id: string) => setToasts((prev) => prev.filter((t) => t.id !== id)), []);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      {/* z-[1001]: toasts stay above every overlay, incl. side panels. */}
      <div className="fixed bottom-6 right-6 z-[1001] flex flex-col gap-2" aria-live="polite">
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} onRemove={remove} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}
