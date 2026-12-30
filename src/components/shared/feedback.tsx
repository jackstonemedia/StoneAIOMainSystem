import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AlertTriangle, CheckCircle, Info, Loader2, X, XCircle } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Button } from './Button';
import { Field, TextField } from './fields';

/**
 * Shared feedback layer (Outline Step 2.3 + enterprise global signals):
 * loading states, shell/content skeletons, toasts (pause on hover/focus,
 * optional Undo action), and the imperative shared dialog that replaces
 * every native alert/confirm/prompt in the product.
 */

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
          <div className="skeleton h-3.5 w-36 rounded" />
          <div className="skeleton h-3.5 w-28 rounded hidden sm:block" />
          <div className="skeleton h-3.5 w-44 rounded hidden md:block" />
          <div className="skeleton h-3.5 w-24 rounded hidden lg:block" />
        </div>
      ))}
    </div>
  );
}

// ── Shell skeletons ──────────────────────────────────────────────────────────
// Suspense fallbacks are never blank: the app frame (sidebar rail + top
// bar + content rows) or the in-shell content area renders as a skeleton
// in the active theme while the lazy chunk loads.

function ContentSkeletonRows() {
  return (
    <div aria-hidden className="flex-1 min-w-0 px-4 sm:px-6 py-5 overflow-hidden">
      <div className="skeleton h-6 w-48 rounded" />
      <div className="skeleton h-3.5 w-72 max-w-full rounded mt-2.5" />
      <div className="mt-6 rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
        <div className="h-[37px] shadow-[0_1px_0_var(--border)]" />
        {Array.from({ length: 7 }).map((_, i) => (
          <div
            key={i}
            className="flex items-center gap-4 px-4 py-[13px] border-b border-[color-mix(in_srgb,var(--border)_55%,transparent)] last:border-b-0"
          >
            <div className="skeleton w-4 h-4 rounded-[4px] shrink-0" />
            <div className="skeleton h-3.5 w-36 rounded" />
            <div className="skeleton h-3.5 w-28 rounded hidden sm:block" />
            <div className="skeleton h-3.5 w-44 rounded hidden md:block" />
            <div className="skeleton h-3.5 w-24 rounded hidden lg:block" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** In-shell fallback: sidebar/top bar already painted, content loading. */
export function ContentSkeleton({ label = 'Loading page…' }: { label?: string }) {
  return (
    <div className="flex-1 flex flex-col min-h-0 w-full" style={{ background: 'var(--bg)' }} role="status" aria-busy="true" aria-label={label}>
      <span className="sr-only">{label}</span>
      <ContentSkeletonRows />
    </div>
  );
}

/** Full-viewport fallback for top-level lazy routes (public + shell). */
export function ShellSkeleton({ variant = 'shell', label = 'Loading Stone AIO…' }: { variant?: 'shell' | 'public'; label?: string }) {
  if (variant === 'public') {
    return (
      <div className="min-h-screen flex flex-col" style={{ background: 'var(--bg)' }} role="status" aria-busy="true" aria-label={label}>
        <span className="sr-only">{label}</span>
        <div aria-hidden className="h-[var(--ds-topbar-h)] flex items-center gap-3 px-4 sm:px-6 border-b border-[var(--border)]" style={{ background: 'var(--sidebar-bg)' }}>
          <div className="skeleton w-8 h-8 rounded-[var(--radius-control)]" />
          <div className="skeleton h-4 w-24 rounded" />
        </div>
        <div aria-hidden className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 py-10">
          <div className="skeleton h-8 w-2/3 rounded" />
          <div className="skeleton h-4 w-1/2 rounded mt-3" />
          <div className="skeleton h-40 w-full rounded-[var(--radius-panel)] mt-8" />
          <div className="skeleton h-4 w-3/4 rounded mt-6" />
          <div className="skeleton h-4 w-2/3 rounded mt-2.5" />
        </div>
      </div>
    );
  }
  return (
    <div className="h-screen flex overflow-hidden" style={{ background: 'var(--bg)' }} role="status" aria-busy="true" aria-label={label}>
      <span className="sr-only">{label}</span>
      <div aria-hidden className="hidden md:flex w-60 shrink-0 flex-col gap-1 px-3 py-4" style={{ background: 'var(--sidebar-bg)' }}>
        <div className="flex items-center gap-2.5 px-1 pb-4">
          <div className="skeleton w-8 h-8 rounded-[var(--radius-control)]" />
          <div className="skeleton h-4 w-24 rounded" />
        </div>
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="skeleton h-8 rounded-[var(--radius-control)]" style={{ width: `${92 - (i % 3) * 14}%` }} />
        ))}
      </div>
      <div aria-hidden className="flex-1 flex flex-col min-w-0">
        <div className="h-[var(--ds-topbar-h)] shrink-0 flex items-center gap-3 px-4 sm:px-6" style={{ background: 'var(--sidebar-bg)' }}>
          <div className="skeleton h-4 w-32 rounded" />
          <div className="flex-1" />
          <div className="skeleton h-8 w-40 rounded-[var(--radius-control)] hidden sm:block" />
          <div className="skeleton w-8 h-8 rounded-full" />
        </div>
        <ContentSkeletonRows />
      </div>
    </div>
  );
}

// ── Toast ────────────────────────────────────────────────────────────────────
// Implementation lives in the shared design system; src/components/ui/Toast
// re-exports this so existing pages keep working until they migrate (Step 3).
//
// Enterprise behavior: the auto-dismiss timer PAUSES while the pointer is
// over the toast or keyboard focus is inside it (so an Undo button can't
// vanish mid-reach), and a toast may carry one action (typically Undo)
// which extends the default lifetime. A thin progress bar shows the
// remaining time and freezes while paused.

type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastAction {
  label: string;
  onClick: () => void | Promise<void>;
}

export interface ToastOptions {
  message?: string;
  action?: ToastAction;
  /** Auto-dismiss after this many ms. Defaults: 4000, or 8000 with an action. */
  duration?: number;
}

interface ToastItemData {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
  action?: ToastAction;
  duration: number;
}

interface ToastContextValue {
  toast: (type: ToastType, title: string, messageOrOptions?: string | ToastOptions) => string;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue>({ toast: () => '', dismissToast: () => {} });
export const useToast = () => useContext(ToastContext);

const toastIcons: Record<ToastType, { Icon: typeof CheckCircle; cls: string }> = {
  success: { Icon: CheckCircle, cls: 'text-[var(--ds-success)] bg-[var(--ds-success-bg)] border-[color-mix(in_srgb,var(--ds-success)_35%,transparent)]' },
  error: { Icon: XCircle, cls: 'text-[var(--ds-danger)] bg-[var(--ds-danger-bg)] border-[color-mix(in_srgb,var(--ds-danger)_35%,transparent)]' },
  warning: { Icon: AlertTriangle, cls: 'text-[var(--ds-warning)] bg-[var(--ds-warning-bg)] border-[color-mix(in_srgb,var(--ds-warning)_35%,transparent)]' },
  info: { Icon: Info, cls: 'text-[var(--text-main)] bg-[var(--surface-hover)] border-[var(--border)]' },
};

function ToastItem({ toast, onRemove }: { toast: ToastItemData; onRemove: (id: string) => void }) {
  const { Icon, cls } = toastIcons[toast.type];
  const [paused, setPaused] = useState(false);
  const remainingRef = useRef(toast.duration);
  const startedAtRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const startTimer = useCallback(() => {
    clearTimer();
    startedAtRef.current = Date.now();
    timerRef.current = setTimeout(() => onRemove(toast.id), remainingRef.current);
  }, [clearTimer, onRemove, toast.id]);

  useEffect(() => {
    startTimer();
    return clearTimer;
  }, [startTimer, clearTimer]);

  const pause = useCallback(() => {
    if (startedAtRef.current !== null) {
      remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startedAtRef.current));
      startedAtRef.current = null;
    }
    clearTimer();
    setPaused(true);
  }, [clearTimer]);

  const resume = useCallback(() => {
    setPaused(false);
    startTimer();
  }, [startTimer]);

  const runAction = useCallback(async () => {
    if (!toast.action) return;
    try {
      await toast.action.onClick();
    } finally {
      onRemove(toast.id);
    }
  }, [onRemove, toast.action, toast.id]);

  return (
    <div
      className="relative overflow-hidden flex items-start gap-3 p-3.5 bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] shadow-[var(--shadow-luxury)] w-80 max-w-[calc(100vw-32px)] animate-toast-in"
      role={toast.type === 'error' || toast.type === 'warning' ? 'alert' : 'status'}
      data-paused={paused || undefined}
      onMouseEnter={pause}
      onMouseLeave={resume}
      onFocus={pause}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) resume();
      }}
    >
      <div className={cn('p-1.5 rounded-[var(--radius-control)] border shrink-0', cls)}>
        <Icon className="w-4 h-4" aria-hidden />
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-body font-semibold text-[var(--text-main)]">{toast.title}</div>
        {toast.message && <div className="text-caption text-[var(--text-muted)] mt-0.5">{toast.message}</div>}
        {toast.action && (
          <button
            type="button"
            onClick={runAction}
            className="mt-1.5 text-caption font-semibold text-[var(--text-main)] underline underline-offset-4 hover:no-underline cursor-pointer rounded-[var(--radius-control)] focus-visible:outline-2 focus-visible:outline-[var(--ds-focus-ring)]"
          >
            {toast.action.label}
          </button>
        )}
      </div>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => onRemove(toast.id)}
        className="text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors shrink-0 cursor-pointer rounded-[var(--radius-control)] focus-visible:outline-2 focus-visible:outline-[var(--ds-focus-ring)]"
      >
        <X className="w-3.5 h-3.5" aria-hidden />
      </button>
      <div
        aria-hidden
        className="toast-progress absolute bottom-0 left-0 h-[2px] w-full origin-left bg-[var(--text-muted)] opacity-50"
        style={{
          animationDuration: `${toast.duration}ms`,
          animationPlayState: paused ? 'paused' : 'running',
        }}
      />
    </div>
  );
}

const MAX_TOASTS = 4;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItemData[]>([]);

  const toast = useCallback((type: ToastType, title: string, messageOrOptions?: string | ToastOptions) => {
    const options: ToastOptions = typeof messageOrOptions === 'string' ? { message: messageOrOptions } : (messageOrOptions ?? {});
    const id = Math.random().toString(36).slice(2);
    const duration = options.duration ?? (options.action ? 8000 : 4000);
    setToasts((prev) => [...prev.slice(-(MAX_TOASTS - 1)), { id, type, title, message: options.message, action: options.action, duration }]);
    return id;
  }, []);

  const dismissToast = useCallback((id: string) => setToasts((prev) => prev.filter((t) => t.id !== id)), []);

  return (
    <ToastContext.Provider value={{ toast, dismissToast }}>
      {children}
      {/* z-[1001]: toasts stay above every overlay except the shared dialog. */}
      <div className="fixed bottom-6 right-6 z-[1001] flex flex-col gap-2">
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} onRemove={dismissToast} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

// ── Shared dialog (replaces native alert / confirm / prompt) ────────────────
// Imperative, promise-based, queued one at a time, themed like every other
// surface. Without a provider (isolated component tests) it fails safe:
// confirm resolves false, prompt resolves null — a destructive action is
// never auto-approved because the dialog layer is missing.

export interface ConfirmOptions {
  title: string;
  body?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

export interface PromptOptions {
  title: string;
  label?: string;
  body?: ReactNode;
  initialValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  cancelLabel?: string;
}

export interface AlertOptions {
  title: string;
  body?: ReactNode;
  confirmLabel?: string;
}

interface DialogContextValue {
  confirm: (options: ConfirmOptions | string) => Promise<boolean>;
  prompt: (options: PromptOptions | string) => Promise<string | null>;
  alert: (options: AlertOptions | string) => Promise<void>;
}

const DialogContext = createContext<DialogContextValue>({
  confirm: async () => false,
  prompt: async () => null,
  alert: async () => {},
});
export const useDialog = () => useContext(DialogContext);

type DialogRequest = { id: string } & (
  | { kind: 'confirm'; options: ConfirmOptions; resolve: (value: boolean) => void }
  | { kind: 'prompt'; options: PromptOptions; resolve: (value: string | null) => void }
  | { kind: 'alert'; options: AlertOptions; resolve: () => void }
);

function DialogSurface({ request, onClose }: { request: DialogRequest; onClose: () => void }) {
  const [value, setValue] = useState(request.kind === 'prompt' ? (request.options.initialValue ?? '') : '');
  const inputRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const previouslyFocused = useRef<Element | null>(null);

  const cancel = useCallback(() => {
    if (request.kind === 'confirm') request.resolve(false);
    else if (request.kind === 'prompt') request.resolve(null);
    else request.resolve();
    onClose();
  }, [onClose, request]);

  const accept = useCallback(() => {
    if (request.kind === 'confirm') request.resolve(true);
    else if (request.kind === 'prompt') request.resolve(value);
    else request.resolve();
    onClose();
  }, [onClose, request, value]);

  useEffect(() => {
    previouslyFocused.current = document.activeElement;
    // Safe default focus: the prompt input, Cancel for destructive
    // confirms (Enter can't delete by accident), otherwise Confirm.
    if (request.kind === 'prompt') {
      inputRef.current?.focus();
      inputRef.current?.select();
    } else if (request.kind === 'confirm' && request.options.danger) {
      cancelRef.current?.focus();
    } else {
      confirmRef.current?.focus();
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancel();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      const prev = previouslyFocused.current as HTMLElement | null;
      if (prev && typeof prev.focus === 'function' && document.contains(prev)) prev.focus();
    };
    // Mount-only: focus + Escape for this request instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { title, body } = request.options;
  const confirmLabel =
    request.options.confirmLabel ??
    (request.kind === 'confirm' ? 'Confirm' : request.kind === 'prompt' ? 'Save' : 'OK');
  const cancelLabel = request.kind === 'alert' ? null : (request.options.cancelLabel ?? 'Cancel');
  const danger = request.kind === 'confirm' && request.options.danger;

  return (
    <div
      className="fixed inset-0 z-[1010] flex items-center justify-center p-4"
      role={request.kind === 'alert' ? 'alertdialog' : 'dialog'}
      aria-modal="true"
      aria-label={title}
      aria-describedby={body ? 'shared-dialog-body' : undefined}
    >
      <div className="absolute inset-0 bg-[var(--ds-overlay)] animate-fade-in" onClick={cancel} />
      <form
        className="relative w-full max-w-[420px] bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] shadow-[var(--shadow-luxury)] p-5 animate-scale-in"
        onSubmit={(e) => {
          e.preventDefault();
          accept();
        }}
      >
        <h2 className="text-title font-semibold text-[var(--text-main)]">{title}</h2>
        {body && (
          <div id="shared-dialog-body" className="mt-2 text-body text-[var(--text-muted)]">
            {body}
          </div>
        )}
        {request.kind === 'prompt' && (
          <Field label={request.options.label} className="mt-4">
            <TextField
              ref={inputRef}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={request.options.placeholder}
              aria-label={request.options.label ?? title}
            />
          </Field>
        )}
        <div className="mt-5 flex justify-end gap-2">
          {cancelLabel && (
            <Button ref={cancelRef} variant="quiet" onClick={cancel}>
              {cancelLabel}
            </Button>
          )}
          <Button ref={confirmRef} type="submit" variant={danger ? 'danger' : 'primary'}>
            {confirmLabel}
          </Button>
        </div>
      </form>
    </div>
  );
}

export function DialogProvider({ children }: { children: ReactNode }) {
  const [queue, setQueue] = useState<DialogRequest[]>([]);

  const enqueue = useCallback((request: DialogRequest) => {
    setQueue((prev) => [...prev, request]);
  }, []);

  const confirm = useCallback(
    (options: ConfirmOptions | string) =>
      new Promise<boolean>((resolve) => {
        enqueue({ id: Math.random().toString(36).slice(2), kind: 'confirm', options: typeof options === 'string' ? { title: options } : options, resolve });
      }),
    [enqueue],
  );
  const prompt = useCallback(
    (options: PromptOptions | string) =>
      new Promise<string | null>((resolve) => {
        enqueue({ id: Math.random().toString(36).slice(2), kind: 'prompt', options: typeof options === 'string' ? { title: options } : options, resolve });
      }),
    [enqueue],
  );
  const alert = useCallback(
    (options: AlertOptions | string) =>
      new Promise<void>((resolve) => {
        enqueue({ id: Math.random().toString(36).slice(2), kind: 'alert', options: typeof options === 'string' ? { title: options } : options, resolve });
      }),
    [enqueue],
  );

  const active = queue[0];
  return (
    <DialogContext.Provider value={{ confirm, prompt, alert }}>
      {children}
      {active && (
        <DialogSurface
          key={active.id}
          request={active}
          onClose={() => setQueue((prev) => prev.slice(1))}
        />
      )}
    </DialogContext.Provider>
  );
}
