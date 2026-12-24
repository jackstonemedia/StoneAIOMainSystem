import type { ReactNode } from 'react';

/**
 * Auth frame (Builder 7, 2026-12-23): theme tokens only, so sign-in /
 * sign-up follow Graphite dark, Graphite light, and Inbox Dark exactly
 * like the app. Minimal — form pane plus one plain statement pane on
 * desktop; no showcase cards, no claims, no clutter on mobile.
 */
export default function EnterpriseAuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen w-full flex bg-[var(--bg)] text-[var(--text-main)] font-sans">
      {/* Form pane */}
      <div className="w-full lg:w-[45%] flex flex-col justify-between px-5 py-6 sm:p-12 lg:border-r lg:border-[var(--border)]">
        <div className="flex items-center gap-2.5">
          <div className="stone-logo w-8 h-8 text-caption" aria-hidden>S</div>
          <span className="font-semibold text-body-lg tracking-tight">Stone AIO</span>
        </div>

        <div className="flex-1 flex items-center justify-center py-10">
          <div className="w-full max-w-[400px]">{children}</div>
        </div>

        <div className="text-caption text-[var(--text-muted)] flex items-center gap-4">
          <span>© 2026 Stone AIO</span>
          <a href="/privacy" className="hover:text-[var(--text-main)] hover:underline underline-offset-4">Privacy</a>
          <a href="/terms" className="hover:text-[var(--text-main)] hover:underline underline-offset-4">Terms</a>
        </div>
      </div>

      {/* Statement pane — sidebar color, same frame language as the app */}
      <div className="hidden lg:flex flex-1 items-center bg-[var(--sidebar-bg)] text-[var(--sidebar-text-main)]">
        <div className="px-16 xl:px-24 max-w-2xl">
          <h2 className="text-page font-semibold tracking-tight leading-snug">
            Run the customer side of your business in one place.
          </h2>
          <p className="text-body-lg text-[var(--sidebar-text-muted)] mt-4 leading-relaxed">
            Contacts, inbox, calendar and booking, email follow-up, automations,
            estimates and invoices, and an AI Agent — one workspace for
            service-based businesses.
          </p>
          <p className="text-body text-[var(--sidebar-text-muted)] mt-6 leading-relaxed">
            Free to start. Paid plans are $19, $49, and $99 a month, with the
            AI Agent included — no add-on fee.
          </p>
        </div>
      </div>
    </div>
  );
}
