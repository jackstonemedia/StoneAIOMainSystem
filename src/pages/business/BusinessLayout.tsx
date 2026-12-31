import React from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { Search, Bell, Command, Bot } from '../../components/shared/icons';
import { FEATURES } from '../../config/features';
import { useUnreadNotificationsCount } from '../../hooks/useUnreadNotificationsCount';

export default function BusinessLayout() {
  const location = useLocation();
  const { count: unreadCount } = useUnreadNotificationsCount();


  return (
    <div className="flex flex-col h-full w-full text-sm font-sans relative z-0 bg-bg">
      {/* Top Nav Bar */}
      <div className="h-[var(--ds-topbar-h)] w-full flex items-center justify-between pr-4 pl-0 shrink-0 border-b border-[var(--ds-border)] bg-[var(--ds-app)] z-10 sticky top-0">
        {/* Left: AI Assistant Button + Bell + Tabs */}
        <div className="flex items-center gap-3 pl-4">
          {FEATURES.assistant && (
            <Link
              to="/assistant"
              className="flex items-center text-[var(--ds-text-muted)] hover:text-[var(--ds-text)] transition-colors"
              title="AI Assistant"
            >
              <Bot className="w-[18px] h-[18px]" strokeWidth={2} />
            </Link>
          )}
          
          <div className="h-5 w-[1px] bg-border" />

          <button
            onClick={() => document.dispatchEvent(new CustomEvent('open-notifications'))}
            className="flex items-center text-[var(--ds-text-muted)] hover:text-[var(--ds-text)] transition-colors relative"
          >
            <Bell className="w-[18px] h-[18px]" strokeWidth={2} />
            {unreadCount > 0 && (
              <span
                className="absolute -top-1 -right-1.5 w-4 h-4 rounded-full text-[9px] font-black flex items-center justify-center border-2 border-[var(--ds-app)]"
                style={{ background: 'var(--ds-accent)', color: '#ffffff' }}
              >{unreadCount}</span>
            )}
          </button>
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-3">
          <button
            onClick={() => document.dispatchEvent(new CustomEvent('open-command-palette'))}
            className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-lg border transition-colors hover:opacity-80"
            style={{ background: 'var(--ds-panel)', borderColor: 'var(--ds-border)', color: 'var(--ds-text-muted)' }}
          >
            <Search className="w-4 h-4" />
            <span className="text-[13px]">Search</span>
            <div
              className="flex items-center gap-1 ml-3 px-1.5 py-0.5 rounded text-[10px] uppercase font-bold"
              style={{ background: 'var(--ds-raised)', color: 'var(--ds-text-secondary)' }}
            >
              <Command className="w-3 h-3" />
              <span>K</span>
            </div>
          </button>
        </div>
      </div>

      <main className="flex-1 overflow-hidden flex flex-col w-full relative z-0">
        <div className="flex-1 overflow-auto bg-bg">
          <Outlet />
        </div>
      </main>

    </div>
  );
}
