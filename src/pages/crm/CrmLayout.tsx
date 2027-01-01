import { Link, Outlet, NavLink, useLocation } from 'react-router-dom';
import React from 'react';
import { Settings, Search, Bell, Command, Bot, X } from '../../components/shared/icons';
import { useUnreadNotificationsCount } from '../../hooks/useUnreadNotificationsCount';
import { FEATURES } from '../../config/features';
import NotificationPanel from '../../components/ui/NotificationPanel';
import { useQuery } from '@tanstack/react-query';
import { TagColorsProvider } from '../../components/shared';
import { apiFetch } from '../../lib/apiClient';
import { isSavedTagColor } from '../../lib/tagColors';

/** Saved tag colors once for all CRM surfaces (Jack 2027-01-01). */
function useTagColors(): Record<string, string> {
  const { data } = useQuery({
    queryKey: ['workspace-tags'],
    queryFn: () => apiFetch('/api/crm/tags').then((r) => (r.ok ? r.json() : [])),
    staleTime: 30_000,
  });
  const colors: Record<string, string> = {};
  for (const t of Array.isArray(data) ? data : []) {
    if (t?.name && isSavedTagColor(t.color)) colors[String(t.name).trim().toLowerCase()] = t.color;
  }
  return colors;
}

export default function CrmLayout() {
  const [isNotifOpen, setIsNotifOpen] = React.useState(false);
  const location = useLocation();
  const { count: unreadCount } = useUnreadNotificationsCount();

  // Migrated CRM pages render the shared PageFrame themselves, so the
  // legacy CRM bar must not double up on those routes. Record/detail
  // (contact/company/opportunity) and bulk-actions migrated 2026-12-23;
  // Hybrid restore (Jack 2026-12-31): CRM settings routes keep their
  // pre-Macro structure — legacy CRM bar above their own page header.
  const MIGRATED = new Set([
    '/crm/contacts',
    '/crm/opportunities',
    '/crm/companies',
    '/crm/tasks',
    '/crm/documents',
    '/crm/smart-lists',
    '/crm/bulk-actions',
  ]);
  const tagColors = useTagColors();
  const isRecordPage = /^\/crm\/(contacts|companies|opportunities)\/[^/]+$/.test(location.pathname);
  if (MIGRATED.has(location.pathname) || isRecordPage) {
    return (
      <TagColorsProvider colors={tagColors}>
        <div className="flex flex-col h-full w-full text-sm font-sans relative z-0 bg-bg">
          <Outlet />
        </div>
      </TagColorsProvider>
    );
  }

  return (
    <TagColorsProvider colors={tagColors}>
    <div className="flex flex-col h-full w-full text-sm font-sans relative z-0 bg-bg">
      {/* CRM Nav Bar */}
      <div className="w-full flex items-center justify-between pr-8 pl-0 pt-3 pb-0 shrink-0 border-b border-[var(--sidebar-border)] bg-[var(--sidebar-bg)] text-[var(--sidebar-text-main)] z-30 sticky top-0">
        {/* Left: AI Assistant Button */}
        <div className="flex items-center gap-5 pl-4 pb-3">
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
            onClick={() => setIsNotifOpen(true)}
            className="flex items-center text-[var(--ds-text-muted)] hover:text-[var(--ds-text)] transition-colors relative"
          >
            <Bell className="w-[18px] h-[18px]" strokeWidth={2} />
            {unreadCount > 0 && (
              <span
                className="absolute -top-1 -right-1.5 w-4 h-4 rounded-full text-[9px] font-black flex items-center justify-center border-2 border-[var(--sidebar-bg)]"
                style={{ background: 'var(--ds-accent)', color: '#ffffff' }}
              >{unreadCount}</span>
            )}
          </button>
        </div>

        {/* Portal Target for Page-Specific Header Actions */}
        <div className="flex items-center gap-3 pb-3 min-h-[44px]">
          <div id="crm-header-actions" className="flex items-center gap-3"></div>
        </div>
      </div>

      {/* Page Content */}
      <div className="flex-1 overflow-auto flex flex-col relative w-full bg-bg">
        <Outlet />
      </div>

      {/* Movable AI Assistant */}
      
      {/* Notifications Panel */}
      <NotificationPanel isOpen={isNotifOpen} onClose={() => setIsNotifOpen(false)} />
    </div>
    </TagColorsProvider>
  );
}
