import { motion, AnimatePresence } from 'motion/react';
import { X } from '../shared/icons';
import { ReactNode, useEffect } from 'react';

export interface SlideOverPanelProps {
  isOpen?: boolean;
  open?: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  width?: string;
}

export function SlideOverPanel({ isOpen, open, onClose, title, children, footer, width = 'w-[420px] sm:w-[480px]' }: SlideOverPanelProps) {
  const visible = Boolean(isOpen ?? open);

  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [visible, onClose]);

  return (
    <AnimatePresence>
      {visible && (
        <>
          <motion.div 
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 bg-[var(--ds-overlay)] z-[998]"
            onClick={onClose} 
          />
          <motion.div 
            initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            role="dialog" aria-modal="true" aria-label={title}
            className={`fixed right-0 top-0 bottom-0 ${width} max-w-[95vw] bg-[var(--ds-panel)] border-l border-[var(--ds-border)] shadow-[var(--shadow-luxury)] z-[999] flex flex-col`}
          >
            <div className="h-[var(--ds-topbar-h)] px-4 flex items-center justify-between gap-3 border-b border-[var(--border)] shrink-0">
              <h2 className="text-body-lg font-semibold leading-5 text-text-main truncate">{title}</h2>
              <button onClick={onClose} aria-label="Close panel" className="w-8 h-8 shrink-0 rounded-full flex items-center justify-center text-[var(--ds-text-secondary)] hover:bg-[var(--ds-hover)] hover:text-text-main transition-colors duration-100 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ds-focus-ring)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            
            <div className="px-4 py-4 flex-1 overflow-y-auto min-h-0 relative">
              {children}
            </div>

            {footer && (
              <div className="px-4 py-3 border-t border-[var(--border)] flex items-center justify-end gap-2 shrink-0">
                {footer}
              </div>
            )}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
