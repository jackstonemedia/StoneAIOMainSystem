import { Outlet } from 'react-router-dom';

/**
 * Calendar routes render the shared PageFrame themselves (Contacts
 * standard, Jack 2026-12-23), so this layout is a plain outlet — the
 * legacy AI-button/notifications bar is gone, same as migrated CRM.
 */
export default function CalendarLayout() {
  return (
    <div className="flex flex-col h-full w-full relative z-0 bg-bg">
      <Outlet />
    </div>
  );
}
