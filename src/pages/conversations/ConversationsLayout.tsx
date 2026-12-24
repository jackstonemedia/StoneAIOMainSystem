import { Outlet } from 'react-router-dom';
import { ConversationsProvider } from './context/ConversationsContext';

/**
 * Inbox layout (rebuild on the Contacts standard): the page itself
 * owns the shared PageFrame — title/count, Search, New email, Menu —
 * so this layout is only the filter context + outlet. The old second
 * top bar (AI robot, bell, view select, hard-coded white overrides)
 * is gone: no AI header button, no duplicate chrome. Settings routes
 * keep their own header until their migration.
 */
export default function ConversationsLayout() {
  return (
    <ConversationsProvider>
      <div className="flex flex-col h-full w-full min-h-0 bg-[var(--bg)] overflow-hidden">
        <Outlet />
      </div>
    </ConversationsProvider>
  );
}
