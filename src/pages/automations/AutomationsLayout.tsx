import { Outlet } from 'react-router-dom';

/**
 * Automations routes render the shared PageFrame themselves (Contacts
 * standard, Jack 2026-12-23), so this layout is a plain outlet — the
 * legacy AI-button/notifications/command-search bar is gone, same as
 * migrated CRM. Workflows/Tables/Releases are sidebar pages; no
 * duplicate tabs.
 */
export default function AutomationsLayout() {
  return (
    <div className="flex flex-col h-full w-full relative z-0 bg-bg">
      <Outlet />
    </div>
  );
}
