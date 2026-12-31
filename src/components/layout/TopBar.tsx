import { useLocation, Link } from 'react-router-dom';
import { Search, Bell, Command } from '../shared/icons';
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
      className="h-[60px] flex items-center justify-between px-6 shrink-0 border-b z-20"
      style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
    >
      <div className="flex items-center gap-4">
        <h1 className="text-lg font-semibold tracking-tight" style={{ color: 'var(--text-main)' }}>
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
          className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-lg border transition-colors hover:opacity-80"
          style={{ background: 'var(--bg)', borderColor: 'var(--border)', color: 'var(--text-muted)' }}
        >
          <Search className="w-4 h-4" />
          <span className="text-sm">Search</span>
          <div className="flex items-center gap-1 ml-4 px-1.5 py-0.5 rounded text-[10px] uppercase font-bold" style={{ background: 'var(--surface-hover)' }}>
            <Command className="w-3 h-3" />
            <span>K</span>
          </div>
        </button>



        <button 
          onClick={onOpenNotifications}
          className="relative p-2 rounded-lg transition-colors"
          style={{ color: 'var(--text-main)' }}
        >
          <Bell className="w-5 h-5" />
          {unreadCount > 0 && (
            <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[var(--ds-danger)] ring-2 ring-surface" />
          )}
        </button>

      </div>
    </div>
  );
}
