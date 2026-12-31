import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { AlertCircle } from '../shared/icons';

interface ConfirmDeleteProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title?: string;
  message?: string;
  isLoading?: boolean;
}

export function ConfirmDelete({ isOpen, onClose, onConfirm, title = "Confirm Deletion", message = "Are you sure you want to delete this item? This action cannot be undone.", isLoading = false }: ConfirmDeleteProps) {
  return (
    <AnimatePresence>
      {/* z-[1000]: must sit above SlideOverPanel (backdrop 998, panel 999).
          At z-50 the confirm button was unclickable when the modal opened
          from inside a slide-over (e.g. calendar delete) — the panel's
          backdrop intercepted every click. (Tranche A fix 19.) */}
      {isOpen && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4">
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} className="absolute inset-0 bg-[var(--ds-overlay)] backdrop-blur-[3px]" />
          <motion.div initial={{ opacity: 0, scale: 0.99, y: 4 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.99, y: 4 }} transition={{ duration: 0.16, ease: "easeOut" }} className="relative bg-[var(--ds-panel)] border border-[var(--ds-border)] rounded-[var(--radius-modal)] shadow-[var(--shadow-luxury)] w-full max-w-[420px] overflow-hidden z-10">
            <div className="px-7 pt-6 pb-2">
              <div className="flex gap-4">
                <div className="w-10 h-10 rounded-full bg-[var(--ds-danger-bg)] border border-[var(--ds-danger-bg)] flex items-center justify-center shrink-0">
                  <AlertCircle className="w-5 h-5 text-[var(--ds-danger)]" />
                </div>
                <div>
                  <h3 className="text-[20px] font-semibold leading-6 tracking-tight text-text-main mb-1">{title}</h3>
                  <p className="text-body leading-[18px] text-text-muted">{message}</p>
                </div>
              </div>
            </div>
            <div className="px-7 pb-6 pt-4 flex items-center justify-end gap-2">
              <button onClick={onClose} disabled={isLoading} className="rounded-full border border-[var(--ds-border)] bg-[var(--ds-raised)] px-4 py-1.5 text-body font-medium text-[var(--ds-text-secondary)] hover:bg-[var(--ds-hover)] hover:text-text-main transition-colors duration-100 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ds-focus-ring)] disabled:opacity-45 disabled:cursor-not-allowed">
                Cancel
              </button>
              <button onClick={onConfirm} disabled={isLoading} className="rounded-full bg-[var(--ds-danger-bg)] px-4 py-1.5 text-body font-semibold text-[var(--ds-danger)] transition-colors duration-100 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ds-focus-ring)] disabled:opacity-45 disabled:cursor-not-allowed">
                {isLoading ? "Deleting..." : "Delete"}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
