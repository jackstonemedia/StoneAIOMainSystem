/**
 * Toast implementation moved to the shared design system (Outline Step 2.3).
 * This re-export keeps existing pages working until they migrate (Step 3).
 */
export { ToastProvider, useToast, type ToastOptions, type ToastAction } from '../shared/feedback';
