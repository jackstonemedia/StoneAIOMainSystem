import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  X, CheckCircle as CheckCircle2, WarningCircle as AlertCircle, Info,
  UserPlus, EnvelopeSimple as Mail, CheckSquare,
  CalendarCheck as CalendarCheck2, Lightning as Zap, CreditCard,
  ChatCircle as MessageSquare, Clock,
} from '../shared/icons';
import { apiFetch } from '../../lib/apiClient';

/**
 * Notification panel (Unified Slice F). Reads the real API
 * (GET /api/notifications) — it used to read localStorage, so every
 * producer's row was invisible here while the TopBar badge counted the
 * API. Mark-read persists server-side; clicking deep-links to the
 * notification's link. SSE invalidates ['notifications'] live.
 */
interface NotificationRow {
  id: string;
  title: string;
  body: string | null;
  type: string;
  read: boolean;
  link: string | null;
  createdAt: string;
}

const TYPE_ICONS: Record<string, { icon: any; className: string }> = {
  new_lead: { icon: UserPlus, className: 'text-[var(--ds-success)]' },
  ad_lead: { icon: UserPlus, className: 'text-[var(--ds-success)]' },
  inbox_reply: { icon: Mail, className: 'text-[var(--ds-accent)]' },
  task_due: { icon: CheckSquare, className: 'text-[var(--ds-warning)]' },
  task_overdue: { icon: Clock, className: 'text-[var(--ds-danger)]' },
  appointment_booked: { icon: CalendarCheck2, className: 'text-[var(--ds-success)]' },
  appointment_cancelled: { icon: CalendarCheck2, className: 'text-[var(--ds-danger)]' },
  automation_failed: { icon: Zap, className: 'text-[var(--ds-danger)]' },
  automation: { icon: Zap, className: 'text-[var(--ds-accent)]' },
  beta_expiry: { icon: Clock, className: 'text-[var(--ds-warning)]' },
  billing_problem: { icon: CreditCard, className: 'text-[var(--ds-danger)]' },
  feedback_received: { icon: MessageSquare, className: 'text-[var(--ds-accent)]' },
  success: { icon: CheckCircle2, className: 'text-[var(--ds-success)]' },
  error: { icon: AlertCircle, className: 'text-[var(--ds-danger)]' },
  warning: { icon: AlertCircle, className: 'text-[var(--ds-warning)]' },
};

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

export default function NotificationPanel({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const qc = useQueryClient();

  const { data: notifications = [], isLoading, isError } = useQuery<NotificationRow[]>({
    queryKey: ['notifications'],
    enabled: isOpen,
    queryFn: async () => {
      const r = await apiFetch('/api/notifications');
      if (!r.ok) throw new Error(`Request failed (${r.status})`);
      return r.json();
    },
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['notifications'] });
    qc.invalidateQueries({ queryKey: ['unread-notifications-count'] });
  };

  const markRead = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: invalidate,
  });
  const markAllRead = useMutation({
    mutationFn: () => apiFetch('/api/notifications/read-all', { method: 'POST' }),
    onSuccess: invalidate,
  });

  const handleNotifClick = (n: NotificationRow) => {
    if (!n.read) markRead.mutate(n.id);
    if (n.link) {
      navigate(n.link);
      onClose();
    }
  };

  if (!isOpen) return null;

  const unread = notifications.filter((n) => !n.read).length;

  return (
    <>
      <div className="fixed inset-0 z-40 bg-[var(--ds-overlay)] animate-fade-in" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Notifications"
        className="fixed top-0 right-0 h-full w-full sm:w-[400px] z-50 flex flex-col bg-[var(--ds-panel)] border-l border-[var(--ds-border)] shadow-[var(--shadow-luxury)] animate-slide-right"
      >
        <div className="h-[var(--ds-topbar-h)] px-4 flex items-center justify-between gap-3 border-b border-[var(--border)] shrink-0">
          <h2 className="flex items-center gap-2 text-body-lg font-semibold leading-5 text-[var(--text-main)]">
            Notifications
            {unread > 0 && (
              <span className="inline-flex h-6 items-center rounded-full bg-[var(--ds-raised)] px-2.5 text-caption font-medium text-[var(--ds-text-secondary)] tabular-nums">
                {unread} new
              </span>
            )}
          </h2>
          <div className="flex items-center gap-1">
            <button
              onClick={() => markAllRead.mutate()}
              disabled={unread === 0 || markAllRead.isPending}
              className="h-8 rounded-[var(--radius-control)] px-2.5 text-row font-medium text-[var(--ds-text-secondary)] hover:bg-[var(--ds-hover)] hover:text-[var(--text-main)] transition-colors duration-100 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ds-focus-ring)] disabled:opacity-45 disabled:cursor-not-allowed"
            >
              Mark all read
            </button>
            <button onClick={onClose} aria-label="Close notifications" className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--ds-text-secondary)] hover:bg-[var(--ds-hover)] hover:text-[var(--text-main)] transition-colors duration-100 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ds-focus-ring)]">
              <X className="w-4 h-4" aria-hidden />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {isLoading ? (
            <div className="px-6 py-16 text-center text-body text-[var(--text-muted)]" role="status">
              Loading notifications…
            </div>
          ) : isError ? (
            <div className="px-6 py-16 text-center text-body text-[var(--text-muted)]">
              Notifications could not be loaded. Close and reopen to retry.
            </div>
          ) : notifications.length === 0 ? (
            <div className="px-6 py-16 text-center">
              <p className="text-body-lg font-medium text-[var(--text-main)]">No notifications yet</p>
              <p className="mx-auto mt-1 max-w-[360px] text-body text-[var(--text-muted)]">
                New leads, replies, bookings and billing alerts will land here.
              </p>
            </div>
          ) : (
            <div className="flex flex-col">
              {notifications.map((n) => {
                const { icon: Icon, className } = TYPE_ICONS[n.type] ?? { icon: Info, className: 'text-[var(--ds-accent)]' };
                return (
                  <button
                    key={n.id}
                    onClick={() => handleNotifClick(n)}
                    className={`text-left px-4 py-3 border-b border-[color-mix(in_srgb,var(--border)_55%,transparent)] transition-colors duration-100 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ds-focus-ring)] ${!n.read ? 'bg-[var(--ds-selected)] shadow-[inset_2px_0_0_var(--ds-accent)]' : 'hover:bg-[var(--ds-hover)]'}`}
                  >
                    <div className="flex gap-2.5">
                      <div className="shrink-0 mt-0.5">
                        <Icon className={`w-4 h-4 ${className}`} aria-hidden />
                      </div>
                      <div className="min-w-0">
                        <div className="text-row font-medium text-[var(--text-main)]">{n.title}</div>
                        {n.body && <div className="mt-0.5 text-meta-sm text-[var(--text-muted)]">{n.body}</div>}
                        <div className="mt-1 text-[11px] leading-4 text-[var(--text-muted)] tabular-nums">
                          {relativeTime(n.createdAt)}
                        </div>
                      </div>
                      {!n.read && <span aria-label="Unread" className="ml-auto shrink-0 w-2 h-2 rounded-full bg-[var(--ds-accent)] mt-1.5" />}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
