/**
 * CrmTimeline (Phase 2 Slice 4) — renders the unified timeline endpoint
 * (GET …/timeline) for a contact, company, or opportunity: merged events,
 * conversations, appointments, opportunities, tasks, automations,
 * campaigns, feedback, capture, and AI-assistant activity, newest first,
 * with cross-links and cursor paging. Error is shown as error, never as
 * an empty history.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Mail, Phone, CalendarDays, FileText, CircleDollarSign, MessageSquare,
  Sparkles, CheckSquare, Megaphone, Inbox, Zap, Activity, Receipt, Wrench, ClipboardList,
} from '../shared/icons';
import { apiFetch } from '../../lib/apiClient';

export interface TimelineItem {
  id: string;
  kind: string;
  occurredAt: string;
  title: string;
  body: string | null;
  actor: string | null;
  source: string;
  href: string | null;
}

const KIND_ICONS: Record<string, any> = {
  email: Mail,
  sms: MessageSquare,
  message: MessageSquare,
  call: Phone,
  note: FileText,
  appointment: CalendarDays,
  opportunity: CircleDollarSign,
  task: CheckSquare,
  document: FileText,
  automation: Zap,
  campaign: Megaphone,
  feedback: Inbox,
  estimate: ClipboardList,
  invoice: Receipt,
  job: Wrench,
  capture: Sparkles,
  activity: Activity,
};

const KIND_FILTERS: Array<{ id: string; label: string }> = [
  { id: '', label: 'All' },
  { id: 'note', label: 'Notes' },
  { id: 'email,sms,message,call', label: 'Messages' },
  { id: 'appointment', label: 'Appointments' },
  { id: 'opportunity', label: 'Opportunities' },
  { id: 'task', label: 'Tasks' },
  { id: 'document', label: 'Documents' },
  { id: 'estimate,invoice,job', label: 'Estimates, jobs & invoices' },
  { id: 'automation,campaign', label: 'Marketing' },
  { id: 'feedback,capture', label: 'Feedback & capture' },
];

function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}, ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
}

export default function CrmTimeline({ endpoint, queryKey }: { endpoint: string; queryKey: unknown[] }) {
  const [kind, setKind] = useState('');
  const [cursor, setCursor] = useState<string | null>(null);
  const [extraPages, setExtraPages] = useState<TimelineItem[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);

  const fetchPage = async (c: string | null, k: string) => {
    const q = new URLSearchParams();
    if (k) q.set('kind', k);
    if (c) q.set('cursor', c);
    q.set('limit', '50');
    const res = await apiFetch(`${endpoint}?${q.toString()}`);
    if (!res.ok) throw new Error(`Timeline failed to load (${res.status})`);
    return res.json() as Promise<{ items: TimelineItem[]; nextCursor: string | null }>;
  };

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: [...queryKey, 'timeline', kind],
    queryFn: () => fetchPage(null, kind),
  });

  const items = [...(data?.items || []), ...extraPages];
  const nextCursor = cursor ?? data?.nextCursor ?? null;

  const changeKind = (k: string) => {
    setKind(k);
    setCursor(null);
    setExtraPages([]);
    setMoreError(null);
  };

  const loadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const page = await fetchPage(nextCursor, kind);
      setExtraPages((prev) => [...prev, ...page.items]);
      setCursor(page.nextCursor);
    } catch (e: any) {
      setMoreError(e?.message || 'Failed to load more');
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {KIND_FILTERS.map((f) => (
          <button
            key={f.id || 'all'}
            onClick={() => changeKind(f.id)}
            className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-colors ${kind === f.id ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] border-transparent text-[var(--text-main)]' : 'bg-bg border border-border text-text-muted hover:text-text-main'}`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="flex gap-3">
              <div className="skeleton w-8 h-8 rounded-full shrink-0" />
              <div className="space-y-2 flex-1 pt-1">
                <div className="skeleton h-3 rounded" style={{ width: `${40 + i * 15}%` }} />
                <div className="skeleton h-3 w-3/4 rounded" />
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="text-center py-8 space-y-2">
          <p className="text-[13px] text-[var(--ds-danger)]">{(error as Error).message}</p>
          <button onClick={() => refetch()} className="text-[12px] font-semibold text-[var(--text-main)] hover:underline">
            Retry
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="text-center py-10">
          <CalendarDays className="w-8 h-8 mx-auto mb-2 text-text-muted opacity-40" />
          <p className="text-[13px] font-medium text-text-main">No activity yet</p>
          <p className="text-[12px] text-text-muted mt-1">
            Notes, messages, appointments, opportunities, tasks, and campaign activity will appear here.
          </p>
        </div>
      ) : (
        <div className="relative flex flex-col gap-3">
          {items.map((item) => {
            const Icon = KIND_ICONS[item.kind] || Activity;
            const card = (
              <div className="border border-border/60 bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] border-transparent/5 rounded-[8px] p-3.5 flex flex-col gap-1.5 shadow-sm">
                <div className="flex items-start gap-2.5">
                  <div className="shrink-0 w-6 h-6 rounded flex items-center justify-center bg-[var(--surface-hover)] border border-transparent mt-0.5">
                    <Icon className="w-3.5 h-3.5 text-[var(--text-main)]" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <span className="font-bold text-[13px] text-text-main block">{item.title}</span>
                    {item.body && (
                      <div className="mt-1 text-[12.5px] text-text-muted max-w-none break-words whitespace-pre-wrap">
                        {item.body}
                      </div>
                    )}
                    <div className="mt-1.5 flex items-center gap-2 flex-wrap text-[11px] text-text-muted">
                      <span>{formatWhen(item.occurredAt)}</span>
                      <span className="uppercase tracking-wider font-bold text-[10px]">{item.kind}</span>
                      {item.actor && (
                        <span className={item.actor === 'AI Assistant' ? 'text-[var(--ds-success)] font-semibold' : ''}>
                          {item.actor === 'AI Assistant' ? 'Created by AI Assistant' : item.actor}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
            return item.href ? (
              <Link key={item.id} to={item.href} className="block hover:opacity-90 transition-opacity">
                {card}
              </Link>
            ) : (
              <div key={item.id}>{card}</div>
            );
          })}
          {moreError && <p className="text-[12px] text-[var(--ds-danger)] text-center">{moreError}</p>}
          {nextCursor && (
            <button
              onClick={loadMore}
              disabled={loadingMore}
              className="self-center px-4 py-1.5 border border-border rounded-[var(--radius-control)] text-[12px] font-semibold text-text-main hover:bg-surface-hover transition-colors disabled:opacity-50"
            >
              {loadingMore ? 'Loading…' : 'Load more'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
