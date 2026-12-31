import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  X, CheckCircle as CheckCircle2, WarningCircle as AlertCircle, Info,
  BellRinging as BellRing, UserPlus, EnvelopeSimple as Mail, CheckSquare,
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
      <div className="fixed inset-0 z-40 bg-black/20" onClick={onClose} />
      <div
        className="fixed top-0 right-0 h-full w-full sm:w-[400px] z-50 flex flex-col shadow-2xl transition-transform"
        style={{ background: 'var(--surface)', borderLeft: '1px solid var(--border)' }}
      >
        <div className="flex items-center justify-between p-4 border-b" style={{ borderColor: 'var(--border)' }}>
          <div className="flex items-center gap-2">
            <BellRing className="w-5 h-5" style={{ color: 'var(--text-main)' }} />
            <h2 className="font-semibold" style={{ color: 'var(--text-main)' }}>
              Notifications
              {unread > 0 && (
                <span className="ml-2 text-[11px] font-bold px-1.5 py-0.5 rounded-full bg-primary/15 text-primary">
                  {unread} new
                </span>
              )}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => markAllRead.mutate()}
              disabled={unread === 0 || markAllRead.isPending}
              className="text-xs font-medium px-2 py-1 rounded hover:bg-black/5 disabled:opacity-40"
              style={{ color: 'var(--primary)' }}
            >
              Mark all read
            </button>
            <button onClick={onClose} className="p-1 rounded hover:bg-black/10 transition-colors">
              <X className="w-5 h-5" style={{ color: 'var(--text-muted)' }} />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {isLoading ? (
            <div className="p-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
              Loading notifications…
            </div>
          ) : isError ? (
            <div className="p-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
              Notifications could not be loaded. Close and reopen to retry.
            </div>
          ) : notifications.length === 0 ? (
            <div className="p-8 text-center" style={{ color: 'var(--text-muted)' }}>
              No notifications yet. New leads, replies, bookings and billing
              alerts will land here.
            </div>
          ) : (
            <div className="flex flex-col">
              {notifications.map((n) => {
                const { icon: Icon, className } = TYPE_ICONS[n.type] ?? { icon: Info, className: 'text-[var(--ds-accent)]' };
                return (
                  <button
                    key={n.id}
                    onClick={() => handleNotifClick(n)}
                    className={`text-left p-4 border-b transition-colors ${!n.read ? 'bg-primary/5 border-l-2 border-l-primary' : 'hover:bg-black/5'}`}
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <div className="flex gap-3">
                      <div className="shrink-0 mt-0.5">
                        <Icon className={`w-5 h-5 ${className}`} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-medium mb-1" style={{ color: 'var(--text-main)' }}>{n.title}</div>
                        {n.body && <div className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>{n.body}</div>}
                        <div className="text-[10px]" style={{ color: 'var(--text-muted)', opacity: 0.7 }}>
                          {relativeTime(n.createdAt)}
                        </div>
                      </div>
                      {!n.read && <span className="ml-auto shrink-0 w-2 h-2 rounded-full bg-primary mt-1.5" />}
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
