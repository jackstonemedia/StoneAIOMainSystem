import { useMemo, useRef, useState, type ReactNode } from 'react';
import { scrollBehavior } from '../lib/reducedMotion';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, RefreshCw } from 'lucide-react';
import { useDashboardMetrics } from '../hooks/useDashboardMetrics';
import { apiFetch } from '../lib/apiClient';
import { assistantApi } from '../lib/api/assistant';
import { crmApi } from '../lib/api/crm';
import { formatCurrency } from '../lib/utils';
import type { DateRange } from '../types/dashboard';
import {
  Button, EmptyState, Field, PageFrame, SidePanel, Spinner, StatCard, Tag,
  TextAreaField, TextField, useToast, type MenuGroup,
} from '../components/shared';

/**
 * Dashboard — enterprise command center (Outline 3.9, blueprint §6).
 * One frame, one design system (Contacts standard): PageFrame with no
 * AI header button, no section tabs duplicating the sidebar, solid
 * borderless same-color buttons, one type scale, translucent vibrant
 * tags. Real data only: today's money/work from GET /business/today
 * (moneyToday section), range performance from GET /business/metrics.
 * Every number clicks through to the records behind it; a failed
 * section shows its own error + Retry, never a zero. The Needs-you
 * queue ranks AI approvals, awaiting replies, due/overdue tasks,
 * failed automations and new leads in one list; approvals are
 * approved / edited / rejected in place with the exact copy visible
 * (approve accepts edited args — assistant.routes approve handler).
 */

const DATE_RANGES: { label: string; value: DateRange }[] = [
  { label: 'Today', value: 'today' },
  { label: 'Last 7 days', value: '7d' },
  { label: 'Last 30 days', value: '30d' },
  { label: 'Last 90 days', value: '90d' },
  { label: 'Last year', value: '1y' },
];

interface Section {
  status: 'ok' | 'error';
  count: number | null;
  items: any[];
  [k: string]: any;
}
interface TodayPayload {
  sections: Record<string, Section>;
  timezone?: string | null;
  timezoneSource?: 'config' | 'viewer' | null;
  generatedAt?: string;
}

function money(cents: number, currency: string | null | undefined): string {
  return formatCurrency((cents || 0) / 100, { currency: currency || 'USD' });
}
function waitLabel(minutes: number): string {
  if (minutes < 60) return `${Math.max(Math.round(minutes), 1)}m waiting`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}h waiting`;
  return `${Math.floor(minutes / (60 * 24))}d waiting`;
}
function minutesSince(iso: string | Date): number {
  return Math.max(0, (Date.now() - new Date(iso).getTime()) / 60_000);
}
function timeLabel(iso: string | Date): string {
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
function dateLabel(iso: string | Date): string {
  return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

/** Plain-language approval summary — raw JSON is never shown. */
export function approvalSummary(toolName: string, args: Record<string, unknown> = {}): string {
  const s = (k: string) => (typeof args[k] === 'string' && args[k] ? String(args[k]) : null);
  const to = s('to') || s('recipient') || s('email') || s('contactName');
  const subject = s('subject');
  const title = s('title') || s('name');
  switch (toolName) {
    case 'send_email':
      return `Send email${to ? ` to ${to}` : ''}${subject ? ` — “${subject}”` : ''}`;
    case 'send_message':
    case 'send_sms':
      return `Send message${to ? ` to ${to}` : ''}`;
    case 'create_task':
      return `Create task${title ? ` — “${title}”` : ''}`;
    case 'create_contact':
      return `Create contact${title || to ? ` — ${title || to}` : ''}`;
    case 'create_deal':
    case 'create_opportunity':
      return `Create deal${title ? ` — “${title}”` : ''}`;
    case 'create_appointment':
    case 'book_appointment':
      return `Book appointment${title ? ` — “${title}”` : ''}`;
    case 'create_invoice':
      return `Create invoice${title ? ` — “${title}”` : ''}`;
    case 'create_estimate':
      return `Create estimate${title ? ` — “${title}”` : ''}`;
    case 'delete_contact':
    case 'delete_deal':
    case 'delete_task':
      return `Delete ${toolName.replace('delete_', '')}${title || to ? ` — ${title || to}` : ''}`;
    default: {
      const human = toolName.replace(/_/g, ' ');
      const detail = subject || title || to;
      return `AI wants to ${human}${detail ? ` — “${detail}”` : ''}`;
    }
  }
}

function SectionPanel({
  title, context, action, children, id,
}: {
  title: string;
  context?: string;
  action?: ReactNode;
  children: ReactNode;
  id?: string;
}) {
  return (
    <section
      id={id}
      aria-label={title}
      className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] px-4 py-3.5 min-w-0"
    >
      <div className="flex items-center justify-between gap-3 mb-2">
        <h2 className="text-body-lg font-semibold text-[var(--text-main)]">
          {title}
          {context && <span className="ml-2 text-caption font-normal text-[var(--text-muted)]">{context}</span>}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function SectionError({ label, onRetry }: { label: string; onRetry: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <p className="text-body text-[var(--text-main)]">
        {label} could not be loaded — this is an error, not zero.
      </p>
      <Button onClick={onRetry}>Retry</Button>
    </div>
  );
}

function EmptyLine({ children }: { children: ReactNode }) {
  return <p className="text-body text-[var(--text-muted)] py-2">{children}</p>;
}

/** Clickable record row — a real link, keyboard reachable. */
function RowLink({
  href, title, sub, right, tag,
}: {
  href: string;
  title: ReactNode;
  sub?: ReactNode;
  right?: ReactNode;
  tag?: string;
}) {
  const navigate = useNavigate();
  return (
    <a
      href={href}
      onClick={(e) => { e.preventDefault(); navigate(href); }}
      className="flex items-center justify-between gap-3 px-2 py-2 -mx-2 rounded-[var(--radius-control)] hover:bg-[var(--surface-hover)] transition-colors duration-100 focus-visible:outline-2 focus-visible:outline-[var(--ds-focus-ring)]"
    >
      <span className="min-w-0">
        <span className="flex items-center gap-2 min-w-0">
          {tag && <Tag>{tag}</Tag>}
          <span className="text-body font-medium text-[var(--text-main)] truncate">{title}</span>
        </span>
        {sub && <span className="block text-caption text-[var(--text-muted)] truncate mt-0.5">{sub}</span>}
      </span>
      <span className="flex items-center gap-1 shrink-0">
        {right && <span className="text-caption text-[var(--text-muted)] tabular-nums">{right}</span>}
        <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" aria-hidden />
      </span>
    </a>
  );
}

function StatRow({
  label, value, hint, href,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  href: string;
}) {
  const navigate = useNavigate();
  return (
    <a
      href={href}
      onClick={(e) => { e.preventDefault(); navigate(href); }}
      aria-label={`${label}: ${typeof value === 'string' ? value : ''}${hint ? `, ${hint}` : ''}`}
      className="flex items-baseline justify-between gap-3 px-2 py-1.5 -mx-2 rounded-[var(--radius-control)] hover:bg-[var(--surface-hover)] transition-colors duration-100 focus-visible:outline-2 focus-visible:outline-[var(--ds-focus-ring)]"
    >
      <span className="text-body text-[var(--text-muted)]">
        {label}
        {hint && <span className="block text-caption">{hint}</span>}
      </span>
      <span className="text-body-lg font-semibold text-[var(--text-main)] tabular-nums whitespace-nowrap">{value}</span>
    </a>
  );
}

interface QueueItem {
  key: string;
  kind: 'Approval' | 'Reply' | 'Task' | 'Lead' | 'Automation';
  score: number;
  node: ReactNode;
}

export default function Dashboard() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [dateRange, setDateRange] = useState<DateRange>('30d');
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [moneyPanel, setMoneyPanel] = useState<{ title: string; items: any[]; empty: string } | null>(null);
  const [editing, setEditing] = useState<any | null>(null);
  const [editArgs, setEditArgs] = useState<Record<string, string>>({});
  const queueRef = useRef<HTMLDivElement>(null);

  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const today = useQuery<TodayPayload>({
    queryKey: ['business', 'today', tz],
    queryFn: async () => {
      const r = await apiFetch(`/api/business/today?tz=${encodeURIComponent(tz)}`);
      if (!r.ok) throw new Error(`Request failed (${r.status})`);
      return r.json();
    },
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });
  const { metrics, isLoading: metricsLoading, isError: metricsError, refetch: refetchMetrics } =
    useDashboardMetrics(dateRange);

  const s = today.data?.sections;
  const moneySec = s?.moneyToday;
  const rangeLabel = DATE_RANGES.find((d) => d.value === dateRange)?.label ?? 'Last 30 days';
  const todayLabel = new Date().toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  const tzLabel = (today.data?.timezone || tz).replace(/_/g, ' ');

  const refreshAll = () => { today.refetch(); refetchMetrics(); };

  const menuGroups: MenuGroup[] = [
    {
      label: 'Filter and sort',
      items: DATE_RANGES.map((d) => ({
        id: `range-${String(d.value)}`,
        label: `Performance: ${d.label}`,
        checked: dateRange === d.value,
        onSelect: () => setDateRange(d.value),
      })),
    },
    {
      label: 'Data',
      items: [{ id: 'refresh', label: 'Refresh dashboard', onSelect: refreshAll }],
    },
  ];

  async function decideApproval(item: any, decision: 'approve' | 'reject', args?: Record<string, unknown>) {
    setBusyId(item.id);
    try {
      if (decision === 'approve') await assistantApi.approveToolCall(item.id, args);
      else await assistantApi.rejectToolCall(item.id);
      setRemoved((prev) => new Set(prev).add(`approval-${item.id}`));
      setEditing(null);
      toast('success', decision === 'approve' ? 'Approved and done' : 'Rejected', approvalSummary(item.toolName, item.args));
      today.refetch();
    } catch (err) {
      toast('error', decision === 'approve' ? 'Approval failed' : 'Reject failed',
        err instanceof Error ? err.message : 'The action was not changed. Try again.');
    } finally {
      setBusyId(null);
    }
  }

  async function completeTask(item: any) {
    setBusyId(item.id);
    try {
      await crmApi.updateTask(item.id, { status: 'completed' } as any);
      setRemoved((prev) => new Set(prev).add(`task-${item.id}`));
      toast('success', 'Task done', item.title);
      today.refetch();
    } catch (err) {
      toast('error', 'Could not complete task', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setBusyId(null);
    }
  }

  function openEdit(item: any) {
    const args = (item.args ?? {}) as Record<string, unknown>;
    const fields: Record<string, string> = {};
    for (const [k, v] of Object.entries(args)) {
      if (typeof v === 'string' || typeof v === 'number') fields[k] = String(v);
    }
    setEditArgs(fields);
    setEditing(item);
  }

  function approveEdited() {
    if (!editing) return;
    const original = (editing.args ?? {}) as Record<string, unknown>;
    const merged: Record<string, unknown> = { ...original };
    for (const [k, v] of Object.entries(editArgs)) {
      merged[k] = typeof original[k] === 'number' && v.trim() !== '' && !Number.isNaN(Number(v)) ? Number(v) : v;
    }
    decideApproval(editing, 'approve', merged);
  }

  // ── Needs-you queue: one ranked list, each fact once ──────────────────
  const queue: QueueItem[] = useMemo(() => {
    if (!s) return [];
    const items: QueueItem[] = [];
    const ok = (k: string) => s[k]?.status === 'ok';

    if (ok('approvals')) {
      for (const a of s.approvals.items) {
        const key = `approval-${a.id}`;
        if (removed.has(key)) continue;
        const args = (a.args ?? {}) as Record<string, unknown>;
        const exactCopy = ['body', 'message', 'content', 'text']
          .map((k) => (typeof args[k] === 'string' ? String(args[k]) : null))
          .find(Boolean);
        items.push({
          key, kind: 'Approval',
          score: minutesSince(a.createdAt) + 12 * 60 + (a.risk === 'send' || a.risk === 'destructive' ? 6 * 60 : 0),
          node: (
            <div className="px-2 py-2 -mx-2">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 sm:gap-3">
                <span className="min-w-0">
                  <span className="flex items-center gap-2 min-w-0">
                    <Tag>Approval</Tag>
                    <span className="text-body font-medium text-[var(--text-main)] truncate">
                      {approvalSummary(a.toolName, args)}
                    </span>
                  </span>
                  <span className="block text-caption text-[var(--text-muted)] mt-0.5">
                    {a.risk} risk · {waitLabel(minutesSince(a.createdAt))}
                  </span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  <Button variant="primary" loading={busyId === a.id} onClick={() => decideApproval(a, 'approve')}>
                    Approve
                  </Button>
                  <Button loading={busyId === a.id} onClick={() => openEdit(a)}>Edit</Button>
                  <Button variant="danger" loading={busyId === a.id} onClick={() => decideApproval(a, 'reject')}>
                    Reject
                  </Button>
                </span>
              </div>
              {exactCopy && (
                <p className="mt-2 text-body text-[var(--text-main)] whitespace-pre-wrap bg-[var(--bg)] border border-[var(--border)] rounded-[var(--radius-control)] px-3 py-2">
                  {exactCopy}
                </p>
              )}
            </div>
          ),
        });
      }
    }
    if (ok('awaitingReply')) {
      for (const i of s.awaitingReply.items) {
        items.push({
          key: `reply-${i.source}-${i.id}`, kind: 'Reply', score: i.waitMinutes ?? minutesSince(i.waitingSince),
          node: (
            <RowLink
              href={i.link || '/conversations'} tag="Reply"
              title={i.contactName}
              sub={i.snippet || i.subject || 'Waiting for your reply'}
              right={waitLabel(i.waitMinutes ?? minutesSince(i.waitingSince))}
            />
          ),
        });
      }
    }
    if (ok('tasksDue')) {
      for (const t of s.tasksDue.items) {
        const key = `task-${t.id}`;
        if (removed.has(key)) continue;
        items.push({
          key, kind: 'Task',
          score: minutesSince(t.dueDate) + (t.overdue ? 6 * 60 : 0),
          node: (
            <div className="flex items-center justify-between gap-3 px-2 py-2 -mx-2">
              <span className="min-w-0">
                <span className="flex items-center gap-2 min-w-0">
                  <Tag>Task</Tag>
                  <a
                    href={t.contactId ? `/crm/contacts/${t.contactId}` : '/crm/tasks'}
                    onClick={(e) => { e.preventDefault(); navigate(t.contactId ? `/crm/contacts/${t.contactId}` : '/crm/tasks'); }}
                    className="text-body font-medium text-[var(--text-main)] truncate hover:underline focus-visible:outline-2 focus-visible:outline-[var(--ds-focus-ring)] rounded-[var(--radius-control)]"
                  >
                    {t.title}
                  </a>
                </span>
                <span className="block text-caption text-[var(--text-muted)] mt-0.5 truncate">
                  {[t.contactName, t.dealTitle].filter(Boolean).join(' · ')}
                  {t.overdue ? ' · Overdue' : ' · Due today'}
                </span>
              </span>
              <Button loading={busyId === t.id} onClick={() => completeTask(t)}>Done</Button>
            </div>
          ),
        });
      }
    }
    if (ok('recipeHealth')) {
      for (const e of s.recipeHealth.items) {
        items.push({
          key: `automation-${e.id}`, kind: 'Automation', score: minutesSince(e.enrolledAt),
          node: (
            <RowLink
              href={e.link || '/email-marketing/automations'} tag="Automation"
              title={`${e.automationName} needs attention`}
              sub={e.error}
              right={waitLabel(minutesSince(e.enrolledAt))}
            />
          ),
        });
      }
    }
    if (ok('captureHealth')) {
      for (const lead of s.captureHealth.items.slice(0, 3)) {
        items.push({
          key: `lead-${lead.id}`, kind: 'Lead', score: minutesSince(lead.capturedAt),
          node: (
            <RowLink
              href={lead.href || lead.link || '/conversations'} tag="Lead"
              title={lead.contactName}
              sub={[lead.contactEmail, lead.sourceLabel].filter(Boolean).join(' · ')}
              right={`${dateLabel(lead.capturedAt)} ${timeLabel(lead.capturedAt)}`}
            />
          ),
        });
      }
    }
    return items.sort((a, b) => b.score - a.score);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s, removed, busyId]);

  const queueTotal = s
    ? ['approvals', 'awaitingReply', 'tasksDue', 'recipeHealth']
        .reduce((sum, k) => sum + (s[k]?.status === 'ok' ? (s[k].count ?? 0) : 0), 0)
      + (s.captureHealth?.status === 'ok' ? Math.min(s.captureHealth.count ?? 0, 3) : 0)
      - removed.size
    : null;
  const queueErrors = s
    ? ['approvals', 'awaitingReply', 'tasksDue', 'recipeHealth', 'captureHealth']
        .filter((k) => s[k]?.status === 'error')
    : [];

  const headline = metrics?.headline;
  const crm = metrics?.crm;
  const email = metrics?.emailMarketing;
  const automations = metrics?.automations;
  const activity = metrics?.activityFeed ?? [];
  const appointments = s?.appointmentsToday;
  const dealsNext = s?.dealsNeedingNextStep;

  const delta = (pct: number | null | undefined) =>
    pct == null ? 'no previous-period comparison' : `${pct > 0 ? '+' : ''}${pct}% vs previous period`;

  return (
    <PageFrame
      title="Dashboard"
      count={`${todayLabel} · ${tzLabel}`}
      mainAction={(
        <Button
          icon={<RefreshCw className={`w-4 h-4 ${today.isFetching ? 'animate-spin' : ''}`} aria-hidden />}
          onClick={refreshAll}
        >
          Refresh
        </Button>
      )}
      menuGroups={menuGroups}
    >
      <div className="flex-1 overflow-y-auto min-h-0">
        <div className="px-3 sm:px-4 py-4 space-y-4 max-w-[1600px] mx-auto w-full">

          {/* ── Today: money + work ─────────────────────────────────── */}
          {today.isLoading ? (
            <div className="flex items-center gap-2 text-body text-[var(--text-muted)] py-6" role="status">
              <Spinner /> Loading today…
            </div>
          ) : today.isError ? (
            <SectionPanel title="Today">
              <SectionError label="Today's money and work" onRetry={() => today.refetch()} />
            </SectionPanel>
          ) : moneySec?.status === 'error' ? (
            <SectionPanel title="Today">
              <SectionError label="Today's money" onRetry={() => today.refetch()} />
            </SectionPanel>
          ) : moneySec && (
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3" aria-label="Today's money and work">
              <StatCard
                label="Collected today"
                value={money(moneySec.collectedTodayCents, moneySec.currency)}
                hint={`${moneySec.collectedTodayCount} invoice${moneySec.collectedTodayCount === 1 ? '' : 's'} paid`}
                onClick={() => setMoneyPanel({
                  title: 'Collected today', items: moneySec.collectedItems ?? [],
                  empty: 'No invoices paid today yet.',
                })}
              />
              <StatCard
                label="Owed to you"
                value={money(moneySec.owedCents, moneySec.currency)}
                hint={`${moneySec.owedCount} unpaid${moneySec.overdueCents > 0 ? ` · ${money(moneySec.overdueCents, moneySec.currency)} overdue` : ''}`}
                onClick={() => setMoneyPanel({
                  title: 'Owed to you', items: moneySec.owedItems ?? [],
                  empty: 'Nothing owed — every sent invoice is paid.',
                })}
              />
              <StatCard
                label="Estimates awaiting decision"
                value={money(moneySec.estimatesAwaitingCents, moneySec.currency)}
                hint={`${moneySec.estimatesAwaitingCount} sent, not decided`}
                onClick={() => setMoneyPanel({
                  title: 'Estimates awaiting decision', items: moneySec.estimateItems ?? [],
                  empty: 'No estimates waiting on a customer decision.',
                })}
              />
              <StatCard
                label="Jobs today"
                value={String(moneySec.jobsTodayCount)}
                hint={moneySec.nextJobAt ? `next at ${timeLabel(moneySec.nextJobAt)}` : 'none scheduled'}
                onClick={() => setMoneyPanel({
                  title: 'Jobs today', items: moneySec.jobItems ?? [],
                  empty: 'No jobs scheduled today.',
                })}
              />
              <StatCard
                label="Waiting on you"
                value={queueTotal == null ? '—' : String(Math.max(queueTotal, 0))}
                hint="approvals, replies, tasks, failures, new leads"
                onClick={() => queueRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' })}
              />
            </div>
          )}
          {moneySec?.status === 'ok' && (moneySec.currencies?.length ?? 0) > 1 && (
            <p className="text-caption text-[var(--text-muted)]">
              Money totals mix currencies ({moneySec.currencies.join(', ')}) and are shown in USD — open a card to see each record.
            </p>
          )}

          {/* ── Needs you + Schedule ────────────────────────────────── */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div ref={queueRef} className="lg:col-span-7 min-w-0 scroll-mt-4">
              <SectionPanel
                title="Needs you"
                context={queueTotal != null && queueTotal > 0 ? `${queueTotal} · ranked, approvals and overdue first` : undefined}
                action={<Button onClick={() => navigate('/conversations')}>Open Inbox</Button>}
              >
                {today.isLoading ? (
                  <EmptyLine>Loading…</EmptyLine>
                ) : today.isError ? (
                  <SectionError label="Needs you" onRetry={() => today.refetch()} />
                ) : (
                  <>
                    {queueErrors.length > 0 && (
                      <SectionError label="Part of this queue" onRetry={() => today.refetch()} />
                    )}
                    {queue.length === 0 && queueErrors.length === 0 ? (
                      <EmptyLine>Nothing needs you right now.</EmptyLine>
                    ) : (
                      <div className="divide-y divide-[var(--border)]">
                        {queue.slice(0, 8).map((item) => <div key={item.key}>{item.node}</div>)}
                      </div>
                    )}
                    {queueTotal != null && queueTotal > queue.slice(0, 8).length && (
                      <p className="text-caption text-[var(--text-muted)] pt-2">
                        Showing {Math.min(queue.length, 8)} of {queueTotal}.{' '}
                        <a href="/conversations" onClick={(e) => { e.preventDefault(); navigate('/conversations'); }} className="font-medium text-[var(--text-main)] hover:underline">Inbox</a>
                        {' · '}
                        <a href="/crm/tasks" onClick={(e) => { e.preventDefault(); navigate('/crm/tasks'); }} className="font-medium text-[var(--text-main)] hover:underline">Tasks</a>
                        {' · '}
                        <a href="/assistant" onClick={(e) => { e.preventDefault(); navigate('/assistant'); }} className="font-medium text-[var(--text-main)] hover:underline">Approvals</a>
                      </p>
                    )}
                  </>
                )}
              </SectionPanel>
            </div>

            <div className="lg:col-span-5 min-w-0">
              <SectionPanel
                title="Today's schedule"
                context={appointments?.status === 'ok' && metrics?.calendar
                  ? `${metrics.calendar.thisWeekAppointmentsCount} this week` : undefined}
                action={<Button onClick={() => navigate('/business/calendar')}>Open Calendar</Button>}
              >
                {today.isLoading ? (
                  <EmptyLine>Loading…</EmptyLine>
                ) : appointments?.status === 'error' ? (
                  <SectionError label="Schedule" onRetry={() => today.refetch()} />
                ) : !appointments || appointments.count === 0 ? (
                  <EmptyLine>Nothing booked today.</EmptyLine>
                ) : (
                  <div className="divide-y divide-[var(--border)]">
                    {appointments.items.map((a: any) => (
                      <RowLink
                        key={a.id}
                        href={a.contactId ? `/crm/contacts/${a.contactId}` : '/business/calendar'}
                        title={a.title}
                        sub={a.contactName || a.status}
                        right={timeLabel(a.startTime)}
                      />
                    ))}
                  </div>
                )}
              </SectionPanel>
            </div>
          </div>

          {/* ── Pipeline + Email performance ────────────────────────── */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-7 min-w-0">
              <SectionPanel
                title="Pipeline"
                context={rangeLabel}
                action={<Button onClick={() => navigate('/crm/opportunities')}>Open Deals</Button>}
              >
                {metricsLoading ? (
                  <EmptyLine>Loading…</EmptyLine>
                ) : metricsError ? (
                  <SectionError label="Pipeline" onRetry={() => refetchMetrics()} />
                ) : !crm || !headline ? (
                  <EmptyLine>No pipeline data yet.</EmptyLine>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <StatCard
                        label="Open pipeline"
                        value={formatCurrency(headline.openOpportunities.value)}
                        hint={`${headline.openOpportunities.count} open deals`}
                        onClick={() => navigate('/crm/opportunities')}
                      />
                      <StatCard
                        label={`Won · ${rangeLabel.toLowerCase()}`}
                        value={formatCurrency(headline.wonDeals.value)}
                        hint={`${headline.wonDeals.count} deals · ${delta(headline.wonDeals.changePct)}`}
                        onClick={() => navigate('/crm/opportunities')}
                      />
                      <StatCard
                        label={`New contacts · ${rangeLabel.toLowerCase()}`}
                        value={String(headline.newContacts.count)}
                        hint={`${headline.newContacts.total} total · ${delta(headline.newContacts.changePct)}`}
                        onClick={() => navigate('/crm/contacts')}
                      />
                    </div>
                    <div className="mt-2 divide-y divide-[var(--border)]">
                      {crm.pipelineStages.map((stage) => {
                        const total = crm.pipelineStages.reduce((sum, x) => sum + x.value, 0) || 1;
                        return (
                          <a
                            key={stage.name}
                            href="/crm/opportunities"
                            onClick={(e) => { e.preventDefault(); navigate('/crm/opportunities'); }}
                            aria-label={`${stage.name}: ${stage.count} deals, ${formatCurrency(stage.value)}`}
                            className="flex items-center gap-3 px-2 py-2 -mx-2 rounded-[var(--radius-control)] hover:bg-[var(--surface-hover)] transition-colors duration-100 focus-visible:outline-2 focus-visible:outline-[var(--ds-focus-ring)]"
                          >
                            <span
                              aria-hidden
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: stage.color }}
                            />
                            <span className="text-body font-medium text-[var(--text-main)] w-36 truncate">{stage.name}</span>
                            <span aria-hidden className="flex-1 h-1.5 rounded-full bg-[var(--bg)] overflow-hidden hidden sm:block">
                              <span
                                className="block h-full rounded-full bg-[var(--text-muted)]"
                                style={{ width: `${Math.max(2, (stage.value / total) * 100)}%` }}
                              />
                            </span>
                            <span className="text-caption text-[var(--text-muted)] tabular-nums whitespace-nowrap">
                              {stage.count} deals
                            </span>
                            <span className="text-body font-semibold text-[var(--text-main)] tabular-nums whitespace-nowrap">
                              {formatCurrency(stage.value)}
                            </span>
                          </a>
                        );
                      })}
                    </div>
                    <p className="text-caption text-[var(--text-muted)] pt-2">
                      {crm.winRate == null
                        ? 'Win rate: no closed deals yet.'
                        : `Win rate ${crm.winRate}% (${crm.wonDealsCount} won, ${crm.lostDealsCount} lost).`}
                    </p>
                    {dealsNext?.status === 'error' ? (
                      <SectionError label="Deals needing a next step" onRetry={() => today.refetch()} />
                    ) : dealsNext && (dealsNext.count ?? 0) > 0 && (
                      <div className="mt-2">
                        <h3 className="text-body font-semibold text-[var(--text-main)]">
                          Deals needing a next step
                          <span className="ml-2 text-caption font-normal text-[var(--text-muted)]">{dealsNext.count}</span>
                        </h3>
                        <div className="divide-y divide-[var(--border)]">
                          {dealsNext.items.map((d: any) => (
                            <RowLink
                              key={d.id} href={d.link} title={d.title}
                              sub={`${d.stage}${d.contactName ? ` · ${d.contactName}` : ''} · ${d.staleDays}d idle`}
                              right={d.amount ? formatCurrency(d.amount) : undefined}
                            />
                          ))}
                        </div>
                      </div>
                    )}
                    {crm.staleDeals.count > 0 && (
                      <p className="text-caption text-[var(--text-muted)] pt-2">
                        {crm.staleDeals.count} stale deals (14+ days idle) worth {formatCurrency(crm.staleDeals.value)} —{' '}
                        <a href="/crm/opportunities" onClick={(e) => { e.preventDefault(); navigate('/crm/opportunities'); }} className="font-medium text-[var(--text-main)] hover:underline">
                          open Deals
                        </a>.
                      </p>
                    )}
                  </>
                )}
              </SectionPanel>
            </div>

            <div className="lg:col-span-5 min-w-0">
              <SectionPanel
                title="Email performance"
                context={rangeLabel}
                action={<Button onClick={() => navigate('/email-marketing/campaigns')}>Open Email</Button>}
              >
                {metricsLoading ? (
                  <EmptyLine>Loading…</EmptyLine>
                ) : metricsError ? (
                  <SectionError label="Email performance" onRetry={() => refetchMetrics()} />
                ) : !email || email.sent === 0 ? (
                  <div>
                    <EmptyLine>No campaign email sent in this range.</EmptyLine>
                    <Button onClick={() => navigate('/email-marketing/campaigns/new')}>Create campaign</Button>
                  </div>
                ) : (
                  <>
                    <StatRow label="Sent" value={String(email.sent)} href="/email-marketing/campaigns" />
                    <StatRow label="Delivered" value={String(email.delivered)} href="/email-marketing/campaigns" />
                    <StatRow
                      label="Open rate" value={`${email.openRate}%`}
                      hint={`${email.uniqueOpens} unique opens of ${email.delivered} delivered`}
                      href="/email-marketing/campaigns"
                    />
                    <StatRow
                      label="Click rate" value={`${email.clickRate}%`}
                      hint={`${email.uniqueClicks} unique clicks of ${email.delivered} delivered`}
                      href="/email-marketing/campaigns"
                    />
                    <StatRow label="Bounces" value={String(email.bounces)} href="/email-marketing/campaigns" />
                    <StatRow label="Unsubscribes" value={String(email.unsubscribes)} href="/email-marketing/audience" />
                    <StatRow
                      label="List growth"
                      value={`${email.listGrowth.netGrowth > 0 ? '+' : ''}${email.listGrowth.netGrowth}`}
                      hint={`${email.listGrowth.newSubscribers} new, ${email.listGrowth.unsubscribes} unsubscribed`}
                      href="/email-marketing/audience"
                    />
                    {email.lastCampaign && (
                      <div className="mt-2 pt-2 border-t border-[var(--border)]">
                        <RowLink
                          href="/email-marketing/campaigns"
                          title={email.lastCampaign.name}
                          sub={`Last campaign · sent ${dateLabel(email.lastCampaign.sentAt)} · ${email.lastCampaign.totalRecipients} recipients`}
                          right={`${email.lastCampaign.openRate}% opens`}
                        />
                      </div>
                    )}
                  </>
                )}
              </SectionPanel>
            </div>
          </div>

          {/* ── Activity ────────────────────────────────────────────── */}
          <SectionPanel title="Recent activity" context={rangeLabel}>
            {metricsLoading ? (
              <EmptyLine>Loading…</EmptyLine>
            ) : metricsError ? (
              <SectionError label="Activity" onRetry={() => refetchMetrics()} />
            ) : activity.length === 0 ? (
              <EmptyLine>No activity in this range yet.</EmptyLine>
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {activity.slice(0, 10).map((event) => (
                  <RowLink
                    key={event.id} href={event.link} title={event.title} sub={event.subtitle}
                    right={`${dateLabel(event.timestamp)} ${timeLabel(event.timestamp)}`}
                  />
                ))}
              </div>
            )}
            <div className="flex flex-wrap gap-x-5 gap-y-1 pt-3 mt-1 border-t border-[var(--border)]">
              {automations && (
                <a
                  href="/email-marketing/automations"
                  onClick={(e) => { e.preventDefault(); navigate('/email-marketing/automations'); }}
                  className="text-caption text-[var(--text-muted)] hover:text-[var(--text-main)] hover:underline"
                >
                  Automations: {automations.activeWorkflows} active
                  {automations.successRate != null ? ` · ${automations.successRate}% success` : ''}
                  {automations.failedRuns > 0 ? ` · ${automations.failedRuns} failed runs` : ''}
                </a>
              )}
              {s?.captureHealth?.status === 'ok' && (
                <a
                  href="/settings?tab=capture"
                  onClick={(e) => { e.preventDefault(); navigate('/settings?tab=capture'); }}
                  className="text-caption text-[var(--text-muted)] hover:text-[var(--text-main)] hover:underline"
                >
                  Lead capture: {s.captureHealth.sourcesEnabled ?? 0} of {s.captureHealth.sourcesTotal ?? 0} sources on
                  {' · '}{s.captureHealth.count ?? 0} leads in 7 days
                </a>
              )}
              {metrics?.conversations && (
                <a
                  href="/conversations"
                  onClick={(e) => { e.preventDefault(); navigate('/conversations'); }}
                  className="text-caption text-[var(--text-muted)] hover:text-[var(--text-main)] hover:underline"
                >
                  Inbox: {metrics.conversations.unreadCount} unread · {metrics.conversations.openThreads} open
                  {metrics.conversations.avgFirstResponseMinutes != null
                    ? ` · first reply in ${metrics.conversations.avgFirstResponseMinutes}m on average` : ''}
                </a>
              )}
            </div>
          </SectionPanel>

          <p className="text-caption text-[var(--text-muted)] pb-2">
            Today sections always show today ({tzLabel}); pipeline, email and activity follow the
            performance range in Menu. Numbers are live records — nothing here is estimated.
          </p>
        </div>
      </div>

      {/* ── Money records panel ─────────────────────────────────────── */}
      <SidePanel
        open={!!moneyPanel}
        title={moneyPanel?.title ?? ''}
        onClose={() => setMoneyPanel(null)}
      >
        {!moneyPanel || moneyPanel.items.length === 0 ? (
          <EmptyState title={moneyPanel?.empty ?? 'Nothing here.'} className="py-10" />
        ) : (
          <div className="divide-y divide-[var(--border)]">
            {moneyPanel.items.map((item: any) => (
              <RowLink
                key={item.id} href={item.link} title={item.title}
                sub={[
                  item.contactName,
                  item.overdue ? 'Overdue' : null,
                  item.dueDate ? `due ${dateLabel(item.dueDate)}` : null,
                  item.paidAt ? `paid ${dateLabel(item.paidAt)}` : null,
                  item.sentAt ? `sent ${dateLabel(item.sentAt)}` : null,
                  item.scheduledStart ? timeLabel(item.scheduledStart) : null,
                  item.status && item.scheduledStart ? item.status.replace(/_/g, ' ') : null,
                ].filter(Boolean).join(' · ')}
                right={item.amountCents != null ? money(item.amountCents, moneySec?.currency) : undefined}
              />
            ))}
          </div>
        )}
        <p className="text-caption text-[var(--text-muted)] pt-3">
          Showing up to 5 records; each opens its deal or contact. There is no Sales list page yet.
        </p>
      </SidePanel>

      {/* ── Approval edit panel ─────────────────────────────────────── */}
      <SidePanel
        open={!!editing}
        title="Edit before approving"
        onClose={() => setEditing(null)}
        footer={editing && (
          <>
            <Button variant="danger" loading={busyId === editing.id} onClick={() => decideApproval(editing, 'reject')}>
              Reject
            </Button>
            <Button variant="primary" loading={busyId === editing.id} onClick={approveEdited}>
              Approve edited
            </Button>
          </>
        )}
      >
        {editing && (
          <div className="space-y-3">
            <p className="text-body text-[var(--text-main)]">
              {approvalSummary(editing.toolName, editing.args)}
            </p>
            <p className="text-caption text-[var(--text-muted)]">
              {editing.risk} risk · {waitLabel(minutesSince(editing.createdAt))}. Nothing runs until you approve.
            </p>
            {Object.entries(editArgs).map(([key, value]) => {
              const long = ['body', 'message', 'content', 'text', 'description', 'notes'].includes(key) || value.length > 90;
              const label = key.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
              return (
                <Field key={key} label={label}>
                  {long ? (
                    <TextAreaField
                      value={value} rows={8} aria-label={label}
                      onChange={(e) => setEditArgs((prev) => ({ ...prev, [key]: e.target.value }))}
                    />
                  ) : (
                    <TextField
                      value={value} aria-label={label}
                      onChange={(e) => setEditArgs((prev) => ({ ...prev, [key]: e.target.value }))}
                    />
                  )}
                </Field>
              );
            })}
            {Object.entries((editing.args ?? {}) as Record<string, unknown>)
              .filter(([, v]) => typeof v !== 'string' && typeof v !== 'number')
              .map(([key, v]) => (
                <p key={key} className="text-caption text-[var(--text-muted)]">
                  {key}: {Array.isArray(v) ? v.join(', ') : String(v)} (not editable here)
                </p>
              ))}
          </div>
        )}
      </SidePanel>
    </PageFrame>
  );
}
