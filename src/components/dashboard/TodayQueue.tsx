import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle, ArrowRight, Calendar, CheckCircle2, ChevronRight,
  Clock, Inbox, Loader2, RefreshCw, ShieldAlert, Target, UserPlus,
} from 'lucide-react';
import { apiFetch } from '../../lib/apiClient';
import { formatCurrency } from '../../lib/utils';

/**
 * Today queue (Phase 2 Slice 3) — the top of the Dashboard.
 * Simple next actions: reply → follow up → book/move pipeline → done.
 * Each section is independent: a failed section shows its own error,
 * never a zero; an empty section is a verified empty. The setup
 * checklist stays here until onboarding is actually completed.
 */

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
}
interface OnboardingStatus {
  completed: boolean;
  skipped: boolean;
  isOwner: boolean;
  progress: { step: number; answers: Record<string, string> } | null;
}

function waitLabel(minutes: number): string {
  if (minutes < 60) return `${Math.max(minutes, 1)}m waiting`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}h waiting`;
  return `${Math.floor(minutes / (60 * 24))}d waiting`;
}

function SectionError({ label, onRetry }: { label: string; onRetry: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-rose-500/5 border border-rose-500/20">
      <span className="text-xs text-rose-400 flex items-center gap-1.5">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        {label} could not be loaded — this is an error, not an empty list.
      </span>
      <button type="button" onClick={onRetry} className="text-xs font-semibold text-primary hover:underline shrink-0">
        Retry
      </button>
    </div>
  );
}

function Row({ title, sub, right, onClick }: { title: string; sub?: string; right?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full p-2.5 rounded-lg bg-surface/40 hover:bg-surface/70 border border-border/40 text-left transition-all flex items-center justify-between gap-3"
    >
      <span className="min-w-0">
        <span className="block text-xs font-semibold text-text-main truncate">{title}</span>
        {sub && <span className="block text-[11px] text-text-muted truncate">{sub}</span>}
      </span>
      <span className="flex items-center gap-1 shrink-0">
        {right && <span className="text-[11px] font-mono text-text-muted">{right}</span>}
        <ChevronRight className="w-3.5 h-3.5 text-text-muted" />
      </span>
    </button>
  );
}

function Block({
  icon: Icon, title, count, emptyText, children, section, onRetry,
}: {
  icon: React.ElementType;
  title: string;
  count: number | null;
  emptyText: string;
  children?: React.ReactNode;
  section?: Section;
  onRetry: () => void;
}) {
  return (
    <div className="rounded-[10px] bg-surface/30 backdrop-blur-xl border border-border/50 shadow-luxury ring-1 ring-white/5 p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-text-main flex items-center gap-2">
          <Icon className="w-4 h-4 text-primary" /> {title}
        </h3>
        {section?.status === 'ok' && count != null && (
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
            count > 0
              ? 'bg-primary/10 text-primary border-primary/20'
              : 'bg-surface text-text-muted border-border/50'
          }`}>
            {count}
          </span>
        )}
      </div>
      {section?.status === 'error' ? (
        <SectionError label={title} onRetry={onRetry} />
      ) : count === 0 ? (
        <p className="text-xs text-text-muted py-2">{emptyText}</p>
      ) : (
        <div className="space-y-2">{children}</div>
      )}
    </div>
  );
}

export function TodayQueue() {
  const navigate = useNavigate();
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const today = useQuery<TodayPayload>({
    queryKey: ['business', 'today', tz],
    queryFn: async () => {
      const r = await apiFetch(`/api/business/today?tz=${encodeURIComponent(tz)}`);
      if (!r.ok) throw new Error(`Request failed (${r.status})`);
      return r.json();
    },
    staleTime: 60_000,
  });
  const onboarding = useQuery<OnboardingStatus>({
    queryKey: ['onboarding', 'status'],
    queryFn: async () => {
      const r = await apiFetch('/api/onboarding/status');
      if (!r.ok) throw new Error(`Request failed (${r.status})`);
      return r.json();
    },
    staleTime: 60_000,
  });

  const s = today.data?.sections;
  const retry = () => { today.refetch(); };
  const showChecklist = onboarding.data?.isOwner && !onboarding.data?.completed;
  const answers = onboarding.data?.progress?.answers ?? {};
  const checklist = [
    { label: 'Business basics', done: Boolean(answers.businessName && answers.businessType) },
    { label: 'Bring in customers', done: Boolean(answers.customersChoice) },
    { label: 'Connect Gmail (or skip for now)', done: Boolean(answers.gmailChoice) },
    { label: 'Pick a first recipe', done: Boolean(answers.recipeKey) },
  ];

  const actionTotal = s
    ? ['awaitingReply', 'tasksDue', 'dealsNeedingNextStep', 'approvals', 'captureHealth']
        .reduce((sum, k) => sum + (s[k]?.status === 'ok' ? (s[k].count ?? 0) : 0), 0)
    : null;
  const anySectionError = s ? Object.values(s).some((x) => x.status === 'error') : false;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-[15px] font-semibold tracking-tight text-text-main">
            Today
            {today.data?.timezone && (
              <span className="ml-2 text-[11px] font-normal text-text-muted">
                {today.data.timezone.replace(/_/g, ' ')}
                {today.data.timezoneSource === 'viewer' ? ' (your browser — set your business time zone in Settings)' : ''}
              </span>
            )}
          </h2>
          <p className="text-[11px] text-text-muted mt-0.5">
            {today.isLoading
              ? 'Loading your next actions…'
              : today.isError
                ? 'Your next actions could not be loaded.'
                : anySectionError
                  ? 'Some sections failed to load — the rest are current.'
                  : actionTotal === 0
                    ? 'Nothing needs you right now. New leads and replies will land here.'
                    : `${actionTotal} thing${actionTotal === 1 ? '' : 's'} need${actionTotal === 1 ? 's' : ''} you — start at the top.`}
          </p>
        </div>
        <button
          type="button"
          onClick={retry}
          className="p-1.5 rounded-lg border border-border/60 hover:bg-surface/60 text-text-muted hover:text-text-main transition-colors"
          title="Refresh Today"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${today.isFetching ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {showChecklist && (
        <div className="rounded-[10px] bg-surface/30 backdrop-blur-xl border border-primary/30 shadow-luxury ring-1 ring-white/5 p-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h3 className="text-sm font-semibold text-text-main">
                {onboarding.data?.skipped ? 'Finish setting up' : 'Set up your workspace'}
              </h3>
              <p className="text-[11px] text-text-muted mt-0.5">
                A few minutes to your first win — your progress is saved.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/onboarding')}
              className="px-3.5 py-2 rounded-lg bg-primary text-white text-xs font-semibold flex items-center gap-1.5"
            >
              Continue setup <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 mt-3">
            {checklist.map((c) => (
              <span key={c.label} className="flex items-center gap-1.5 text-[11px] text-text-muted">
                <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 ${c.done ? 'text-emerald-400' : 'opacity-30'}`} />
                {c.label}
              </span>
            ))}
          </div>
        </div>
      )}

      {today.isLoading ? (
        <div className="py-10 flex items-center justify-center text-text-muted gap-2 text-xs">
          <Loader2 className="w-4 h-4 animate-spin text-primary" /> Loading Today…
        </div>
      ) : today.isError ? (
        <SectionError label="Today" onRetry={retry} />
      ) : s && (
        <>
          {(s.captureHealth.status === 'error' || (s.captureHealth.count ?? 0) > 0) && (
            <Block
              icon={UserPlus} title="New leads" section={s.captureHealth}
              count={s.captureHealth.count} onRetry={retry}
              emptyText="No new leads in the last 7 days."
            >
              {s.captureHealth.items.map((lead: any) => (
                <Row
                  key={lead.id}
                  title={lead.contactName}
                  sub={[lead.contactEmail, lead.sourceLabel].filter(Boolean).join(' · ')}
                  right={new Date(lead.capturedAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                  onClick={() => navigate(lead.href || lead.link || '/conversations')}
                />
              ))}
              <p className="text-[11px] text-text-muted">
                Captured in the last 7 days, newest first
                {(s.captureHealth.count ?? 0) > s.captureHealth.items.length
                  ? ` — showing ${s.captureHealth.items.length} of ${s.captureHealth.count}` : ''}.
                {' '}Open a lead to reply or follow up.
              </p>
            </Block>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Block
              icon={Inbox} title="Reply to customers" section={s.awaitingReply}
              count={s.awaitingReply.count} onRetry={retry}
              emptyText="No customer is waiting on a reply."
            >
              {s.awaitingReply.items.map((i: any) => (
                <Row
                  key={`${i.source}-${i.id}`}
                  title={i.contactName}
                  sub={i.snippet || i.subject || 'Waiting for your reply'}
                  right={waitLabel(i.waitMinutes)}
                  onClick={() => navigate(i.link)}
                />
              ))}
              {(s.awaitingReply.count ?? 0) > s.awaitingReply.items.length && (
                <button type="button" onClick={() => navigate('/conversations')} className="text-xs font-semibold text-primary hover:underline">
                  See all {s.awaitingReply.count} in the inbox
                </button>
              )}
            </Block>

            <Block
              icon={Clock} title="Follow-ups due" section={s.tasksDue}
              count={s.tasksDue.count} onRetry={retry}
              emptyText="No tasks due today or overdue."
            >
              {s.tasksDue.items.map((t: any) => (
                <Row
                  key={t.id}
                  title={t.title}
                  sub={[t.contactName, t.dealTitle].filter(Boolean).join(' · ') || undefined}
                  right={t.overdue ? 'Overdue' : 'Today'}
                  onClick={() => navigate(t.contactId ? `/crm/contacts/${t.contactId}` : t.link)}
                />
              ))}
              {(s.tasksDue.overdueCount ?? 0) > 0 && (
                <p className="text-[11px] text-amber-400">{s.tasksDue.overdueCount} overdue</p>
              )}
            </Block>

            <Block
              icon={Calendar} title="Appointments today" section={s.appointmentsToday}
              count={s.appointmentsToday.count} onRetry={retry}
              emptyText="Nothing booked today."
            >
              {s.appointmentsToday.items.map((a: any) => (
                <Row
                  key={a.id}
                  title={a.title}
                  sub={a.contactName || a.status}
                  right={new Date(a.startTime).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                  onClick={() => navigate(a.contactId ? `/crm/contacts/${a.contactId}` : a.link)}
                />
              ))}
            </Block>

            <Block
              icon={Target} title="Deals needing a next step" section={s.dealsNeedingNextStep}
              count={s.dealsNeedingNextStep.count} onRetry={retry}
              emptyText="Every open deal has a next step scheduled."
            >
              {s.dealsNeedingNextStep.items.map((d: any) => (
                <Row
                  key={d.id}
                  title={d.title}
                  sub={`${d.stage}${d.contactName ? ` · ${d.contactName}` : ''} · ${d.staleDays}d idle`}
                  right={d.amount ? formatCurrency(d.amount) : undefined}
                  onClick={() => navigate(d.link)}
                />
              ))}
            </Block>
          </div>

          {(s.approvals.status === 'error' || (s.approvals.count ?? 0) > 0) && (
            <Block
              icon={ShieldAlert} title="AI approvals waiting" section={s.approvals}
              count={s.approvals.count} onRetry={retry}
              emptyText="No AI actions waiting for approval."
            >
              {s.approvals.items.map((a: any) => (
                <Row
                  key={a.id}
                  title={String(a.toolName).replace(/_/g, ' ')}
                  sub={`${a.risk} · waiting since ${new Date(a.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`}
                  onClick={() => navigate(a.link)}
                />
              ))}
              {(s.approvals.count ?? 0) > s.approvals.items.length && (
                <button type="button" onClick={() => navigate('/assistant')} className="text-xs font-semibold text-primary hover:underline">
                  Review all {s.approvals.count} approvals
                </button>
              )}
            </Block>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-[10px] bg-surface/30 border border-border/50 p-4">
              <h3 className="text-sm font-semibold text-text-main mb-2">Lead capture</h3>
              {s.captureHealth.status === 'error' ? (
                <SectionError label="Lead capture" onRetry={retry} />
              ) : (
                <div className="text-xs text-text-muted space-y-1">
                  <p>
                    <span className="font-semibold text-text-main">{s.captureHealth.count ?? 0}</span> leads captured
                    in the last 7 days
                    {s.captureHealth.lastCaptureAt
                      ? ` · last ${new Date(s.captureHealth.lastCaptureAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`
                      : ' · none yet'}
                  </p>
                  <p>
                    {s.captureHealth.sourcesEnabled ?? 0} of {s.captureHealth.sourcesTotal ?? 0} capture sources on
                    {(s.captureHealth.duplicates7d ?? 0) > 0 && ` · ${s.captureHealth.duplicates7d} duplicates filtered`}
                    {(s.captureHealth.spam7d ?? 0) > 0 && ` · ${s.captureHealth.spam7d} spam filtered`}
                  </p>
                  <button type="button" onClick={() => navigate('/settings?tab=capture')} className="font-semibold text-primary hover:underline">
                    {(s.captureHealth.sourcesTotal ?? 0) === 0 ? 'Set up lead capture' : 'Manage capture sources'}
                  </button>
                </div>
              )}
            </div>
            <div className="rounded-[10px] bg-surface/30 border border-border/50 p-4">
              <h3 className="text-sm font-semibold text-text-main mb-2">Recipes & automations</h3>
              {s.recipeHealth.status === 'error' ? (
                <SectionError label="Recipes" onRetry={retry} />
              ) : (
                <div className="text-xs text-text-muted space-y-1">
                  <p>
                    <span className="font-semibold text-text-main">{s.recipeHealth.activeAutomations ?? 0}</span> active
                    {' · '}{s.recipeHealth.activeEnrollments ?? 0} customers in a sequence
                    {(s.recipeHealth.errorCount ?? 0) > 0 && (
                      <span className="text-rose-400"> · {s.recipeHealth.errorCount} with errors</span>
                    )}
                  </p>
                  {s.recipeHealth.items.slice(0, 2).map((e: any) => (
                    <p key={e.id} className="text-rose-400 truncate">{e.automationName}: {e.error}</p>
                  ))}
                  <button type="button" onClick={() => navigate('/email-marketing/automations')} className="font-semibold text-primary hover:underline">
                    {(s.recipeHealth.activeAutomations ?? 0) === 0 ? 'Activate your first recipe' : 'Open recipes'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
