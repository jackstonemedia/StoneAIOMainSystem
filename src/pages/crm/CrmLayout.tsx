import { Link, Outlet, NavLink, useLocation } from 'react-router-dom';
import React from 'react';
import { Settings, Search, Bell, Command, Bot, X } from 'lucide-react';
import { useUnreadNotificationsCount } from '../../hooks/useUnreadNotificationsCount';
import { FEATURES } from '../../config/features';
import NotificationPanel from '../../components/ui/NotificationPanel';

export default function CrmLayout() {
  const [isNotifOpen, setIsNotifOpen] = React.useState(false);
  const location = useLocation();
  const { count: unreadCount } = useUnreadNotificationsCount();

  // Migrated CRM pages render the shared PageFrame themselves, so the
  // legacy CRM bar must not double up on those routes. Record/detail
  // (contact/company/opportunity) and bulk-actions migrated 2026-12-23;
  // only CRM settings routes keep this bar until they migrate.
  const MIGRATED = new Set([
    '/crm/contacts',
    '/crm/opportunities',
    '/crm/companies',
    '/crm/tasks',
    '/crm/documents',
    '/crm/smart-lists',
    '/crm/bulk-actions',
  ]);
  const isRecordPage = /^\/crm\/(contacts|companies|opportunities)\/[^/]+$/.test(location.pathname);
  if (MIGRATED.has(location.pathname) || isRecordPage) {
    return (
      <div className="flex flex-col h-full w-full text-sm font-sans relative z-0 bg-bg">
        <Outlet />
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full w-full text-sm font-sans relative z-0 bg-bg">
      {/* CRM Nav Bar */}
      <div 
        className="w-full flex items-center justify-between pr-8 pl-0 pt-3 pb-0 shrink-0 border-b z-30 sticky top-0 shadow-sm"
        style={{ 
          background: 'var(--sidebar-bg)', /* Pulls from theme */
          borderColor: 'var(--sidebar-border)',
          color: 'var(--sidebar-text-main)',
          '--text-main': '#ffffff',
          '--text-muted': '#94a3b8',
          '--border': 'rgba(255,255,255,0.15)',
          '--surface': 'rgba(255,255,255,0.1)',
          '--surface-hover': 'rgba(255,255,255,0.16)',
          '--bg': 'var(--sidebar-bg)',
          '--btn-bg': 'var(--primary)',
          '--btn-hover': 'var(--primary-hover)',
          '--btn-text': '#ffffff',
          '--btn-border': 'transparent'
        } as React.CSSProperties}
      >
        {/* Left: AI Assistant Button */}
        <div className="flex items-center gap-5 pl-4 pb-3">
          {FEATURES.assistant && (
            <Link
              to="/assistant"
              className="flex items-center text-[var(--sidebar-text-muted)] hover:text-[var(--sidebar-text-main)] transition-colors"
              title="AI Assistant"
            >
              <Bot className="w-[18px] h-[18px]" strokeWidth={2} />
            </Link>
          )}
          
          <div className="h-5 w-[1px] bg-border" />

          <button
            onClick={() => setIsNotifOpen(true)}
            className="flex items-center text-[var(--sidebar-text-muted)] hover:text-[var(--text-main)] transition-colors relative"
          >
            <Bell className="w-[18px] h-[18px]" strokeWidth={2} />
            {unreadCount > 0 && (
              <span
                className="absolute -top-1 -right-1.5 w-4 h-4 rounded-full text-[9px] font-black flex items-center justify-center border-2 border-[var(--sidebar-bg)]"
                style={{ background: 'var(--primary)', color: '#ffffff' }}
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
  );
}
