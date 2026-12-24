/**
 * Shared public/auth surface primitives (Builder 7, 2026-12-23).
 * One look for sign-in, setup, beta access, booking, estimate/invoice,
 * legal, and lead-capture pages: theme tokens only, solid borderless
 * same-fill buttons (Jack button rule), one type scale
 * (caption 12 / body 13 / body-lg 14 / title 18 / page 22).
 * Link-styled actions use publicBtnClass so an <a> and a shared
 * <Button> are indistinguishable.
 */
import type { ReactNode } from 'react';

export const publicBtnClass =
  'inline-flex items-center justify-center gap-1.5 min-h-11 px-4 rounded-[var(--radius-control)] ' +
  'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] border border-transparent ' +
  'text-body-lg font-semibold hover:bg-[var(--ds-button-hover)] transition-colors duration-100 ' +
  'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ds-focus-ring)]';

export const publicLinkClass =
  'font-semibold text-[var(--text-main)] underline-offset-4 hover:underline ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ds-focus-ring)] rounded-sm';

export function PublicShell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text-main)] flex items-start sm:items-center justify-center px-4 py-8 sm:py-10">
      <div
        className={`w-full ${wide ? 'max-w-3xl' : 'max-w-md'} rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8 shadow-[var(--shadow-card)]`}
      >
        {children}
      </div>
    </div>
  );
}

export function PublicBrand() {
  return (
    <div className="flex items-center justify-center gap-2.5">
      <div className="stone-logo w-8 h-8 text-caption" aria-hidden>S</div>
      <span className="font-semibold text-body-lg tracking-tight">Stone AIO</span>
    </div>
  );
}

export function PublicHeading({ children }: { children: ReactNode }) {
  return <h1 className="text-title font-semibold tracking-tight text-center mt-5">{children}</h1>;
}

export function PublicSub({ children }: { children: ReactNode }) {
  return <p className="text-body-lg text-[var(--text-muted)] mt-2 text-center leading-relaxed">{children}</p>;
}
