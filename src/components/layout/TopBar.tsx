import { useLocation, Link } from 'react-router-dom';
import { Search, Bell, Command } from 'lucide-react';
import { useUnreadNotificationsCount } from '../../hooks/useUnreadNotificationsCount';

interface TopBarProps {
  onOpenCommandPalette: () => void;
  onOpenNotifications: () => void;
}

export default function TopBar({ onOpenCommandPalette, onOpenNotifications }: TopBarProps) {
  const location = useLocation();
  const { count: unreadCount } = useUnreadNotificationsCount();

  // Compute a simple page title and breadcrumbs
  const pathParts = location.pathname.split('/').filter(Boolean);
  const title = pathParts.length > 0 
    ? pathParts[pathParts.length - 1].charAt(0).toUpperCase() + pathParts[pathParts.length - 1].slice(1).replace(/-/g, ' ') 
    : 'Dashboard';

  return (
    <div 
      className="h-[var(--ds-header-h)] flex items-center justify-between px-4 shrink-0 border-b border-[var(--ds-border)] z-20 bg-[var(--ds-app)]"
    >
      <div className="flex items-center gap-4">
        <h1 className="text-body-lg font-semibold tracking-tight text-[var(--ds-text)]">
          {title}
        </h1>
        {pathParts.length > 1 && (
          <div className="hidden sm:flex items-center gap-2 text-sm" style={{ color: 'var(--text-muted)' }}>
            <span className="opacity-50">/</span>
            <span className="opacity-70">{pathParts[0].charAt(0).toUpperCase() + pathParts[0].slice(1)}</span>
          </div>
        )}
      </div>

      <div className="flex items-center gap-3">
        <button 
          onClick={onOpenCommandPalette}
          className="hidden md:flex items-center gap-2 px-2.5 h-[var(--ds-row-h)] rounded-[var(--radius-row)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-[var(--ds-text-muted)] hover:bg-[var(--ds-hover)] transition-colors duration-100"
        >
          <Search className="w-4 h-4" />
          <span className="text-body-lg">Search</span>
          <div className="flex items-center gap-0.5 ml-6 text-caption text-[var(--ds-text-muted)]">
            <Command className="w-3 h-3" />
            <span>K</span>
          </div>
        </button>



        <button 
          onClick={onOpenNotifications}
          className="relative flex h-8 w-8 items-center justify-center rounded-[var(--radius-row)] text-[var(--ds-text-secondary)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-text)] transition-colors duration-100" aria-label="Notifications"
        >
          <Bell className="w-[18px] h-[18px]" strokeWidth={1.75} />
          {unreadCount > 0 && (
            <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[var(--ds-accent)]" />
          )}
        </button>

      </div>
    </div>
  );
}
