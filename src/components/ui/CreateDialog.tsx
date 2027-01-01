import { motion, AnimatePresence } from 'motion/react';
import { X } from '../shared/icons';
import { ReactNode, useEffect } from 'react';

/**
 * CreateDialog — create/add flows (Jack 2027-01-01: "the menus for
 * creating and adding I dont love. Can you try something new").
 * Clean centered card instead of a right side panel: dim backdrop,
 * compact Macro-token card, clear header, scrollable body, sticky
 * footer actions, Esc/backdrop close. Same fields/actions/validation
 * as before — only the presentation changed. Edit/filter/manage
 * surfaces keep the side panel via presentation="side" (mixed panels
 * that host both a create flow and an edit flow).
 */
export interface CreateDialogProps {
  isOpen?: boolean;
  open?: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  /** px number, or a legacy width class like "w-[560px]". */
  width?: number | string;
  presentation?: 'center' | 'side';
}

function widthPx(width: number | string | undefined, fallback: number): number {
  if (typeof width === 'number') return width;
  const m = typeof width === 'string' ? width.match(/(\d+)px/) : null;
  return m ? Number(m[1]) : fallback;
}

export function CreateDialog({
  isOpen,
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width,
  presentation = 'center',
}: CreateDialogProps) {
  const visible = Boolean(isOpen ?? open);

  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [visible, onClose]);

  const header = (
    <div className="px-5 pt-4 pb-3 flex items-start justify-between gap-3 border-b border-[var(--border)] shrink-0">
      <div className="min-w-0">
        <h2 className="text-body-lg font-semibold leading-5 text-text-main truncate">{title}</h2>
        {subtitle && <p className="mt-0.5 text-caption text-[var(--text-muted)]">{subtitle}</p>}
      </div>
      <button
        onClick={onClose}
        aria-label="Close dialog"
        className="w-8 h-8 shrink-0 rounded-full flex items-center justify-center text-[var(--ds-text-secondary)] hover:bg-[var(--ds-hover)] hover:text-text-main transition-colors duration-100 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ds-focus-ring)]"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
  const body = <div className="px-5 py-4 flex-1 overflow-y-auto min-h-0 relative">{children}</div>;
  const foot = footer ? (
    <div className="px-5 py-3 border-t border-[var(--border)] flex items-center justify-end gap-2 shrink-0 bg-[var(--ds-panel)]">
      {footer}
    </div>
  ) : null;

  return (
    <AnimatePresence>
      {visible && (
        <>
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 bg-[var(--ds-overlay)] z-[998]"
            onClick={onClose}
          />
          {presentation === 'side' ? (
            <motion.div
              initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              role="dialog" aria-modal="true" aria-label={title}
              style={{ width: widthPx(width, 480) }}
              className="fixed right-0 top-0 bottom-0 max-w-[95vw] bg-[var(--ds-panel)] border-l border-[var(--ds-border)] shadow-[var(--shadow-luxury)] z-[999] flex flex-col"
            >
              {header}
              {body}
              {foot}
            </motion.div>
          ) : (
            <div className="fixed inset-0 z-[999] flex items-center justify-center p-4 pointer-events-none">
              <motion.div
                initial={{ opacity: 0, y: 10, scale: 0.985 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 6, scale: 0.99 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                role="dialog" aria-modal="true" aria-label={title}
                style={{ width: widthPx(width, 520) }}
                className="pointer-events-auto max-w-[calc(100vw-32px)] max-h-[calc(100vh-48px)] bg-[var(--ds-panel)] border border-[var(--ds-border)] rounded-[var(--radius-modal)] shadow-[var(--shadow-luxury)] flex flex-col overflow-hidden"
              >
                {header}
                {body}
                {foot}
              </motion.div>
            </div>
          )}
        </>
      )}
    </AnimatePresence>
  );
}
