import { Outlet } from 'react-router-dom';

/**
 * Email Marketing shell (Contacts standard, Jack 2026-12-23): no section
 * header, no AI button, no duplicate tabs. Every page renders its own
 * shared PageFrame (top bar = sidebar color, count/tabs left, Search +
 * main action + one Menu right); the builder/canvas own their full-screen
 * frame. Suppression is a tab inside Audience, not a sidebar page.
 */
export default function EmailMarketingLayout() {
  return (
    <div className="flex flex-col h-full w-full min-h-0 bg-[var(--bg)] text-[var(--text-main)]">
      <Outlet />
    </div>
  );
}
