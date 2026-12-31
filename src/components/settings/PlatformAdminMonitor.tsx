/** Platform Admin monitor (Jack only). Server re-checks admin on the API;
 *  aggregate counts only — no customer message/feedback content. */
import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, Search } from '../shared/icons';
import { useToast } from '../ui/Toast';
import { accessFetch } from '../../lib/accessApi';

interface Row {
  id: string; name: string; ownerId: string; businessType: string | null;
  createdAt: string; lastActiveAt: string | null; effectivePlan: string; paidPlan: string; source: string;
  subscriptionStatus: string | null; billingBlocked: boolean; trialEndsAt: string | null;
  grant: { id: string; featurePlan: string; endsAt: string; extendedDays: number } | null;
  onboarding: string; gmailConnected: boolean; activated: boolean;
  counts: Record<string, number>; flags: string[];
  ai: { totalTokens: number; estimatedCostUsd: number };
}
interface Monitor { generatedAt: string; summary: Record<string, number>; workspaces: Row[]; notes: string[]; }

const FLAG_LABEL: Record<string, string> = {
  never_activated: 'Never activated', trial_ending_soon: 'Trial ending ≤7d', inactive_14d: 'Inactive 14d+',
  no_activity: 'No activity', open_feedback: 'Open feedback', billing_blocked: 'Billing blocked',
};
const fmt = (v: string | null) => v ? new Date(v).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—';

export default function PlatformAdminMonitor() {
  const { toast } = useToast(); const qc = useQueryClient();
  const [search, setSearch] = useState(''); const [filter, setFilter] = useState('all'); const [sort, setSort] = useState('recent');
  const [reason, setReason] = useState<Record<string, string>>({});
  const q = useQuery({
    queryKey: ['access', 'admin', 'monitor'],
    queryFn: async () => { const r = await accessFetch<Monitor>('/api/access/admin/monitor'); if (!r.ok) throw new Error(r.error || 'Could not load monitor'); return r.data!; },
  });
  const act = useMutation({
    mutationFn: async ({ grantId, kind, days }: { grantId: string; kind: 'extend' | 'revoke'; days?: number }) => {
      const body = kind === 'extend' ? { days, reason: (reason[grantId] ?? '').trim() } : {};
      if (kind === 'extend' && !body.reason) throw new Error('Extension reason required for audit.');
      const r = await accessFetch(`/api/access/admin/grants/${grantId}/${kind}`, { method: 'POST', body: JSON.stringify(body) });
      if (!r.ok) throw new Error(r.error || 'Action failed');
    },
    onSuccess: (_d, v) => { qc.invalidateQueries({ queryKey: ['access', 'admin'] }); toast('success', v.kind === 'extend' ? 'Beta access extended' : 'Beta access revoked'); },
    onError: (e: any) => toast('error', 'Action failed', e?.message),
  });
  const rows = useMemo(() => {
    let list = q.data?.workspaces ?? [];
    const s = search.trim().toLowerCase();
    if (s) list = list.filter(w => `${w.name} ${w.ownerId} ${w.businessType ?? ''}`.toLowerCase().includes(s));
    if (filter === 'stuck') list = list.filter(w => w.flags.includes('never_activated') || w.flags.includes('no_activity'));
    if (filter === 'trial') list = list.filter(w => w.grant);
    if (filter === 'active') list = list.filter(w => w.activated);
    if (filter === 'feedback') list = list.filter(w => w.counts.feedbackOpen > 0);
    const by: Record<string, (a: Row, b: Row) => number> = {
      recent: (a, b) => +new Date(b.createdAt) - +new Date(a.createdAt),
      lastActive: (a, b) => +new Date(b.lastActiveAt ?? 0) - +new Date(a.lastActiveAt ?? 0),
      contacts: (a, b) => b.counts.contacts - a.counts.contacts,
      ai: (a, b) => b.ai.totalTokens - a.ai.totalTokens,
      trialEnd: (a, b) => +new Date(a.grant?.endsAt ?? '2999-01-01') - +new Date(b.grant?.endsAt ?? '2999-01-01'),
    };
    return [...list].sort(by[sort] ?? by.recent);
  }, [q.data, search, filter, sort]);

  const s = q.data?.summary;
  const cards: Array<[string, string]> = s ? [
    ['Workspaces', String(s.workspaces)], ['Activated', String(s.activated)], ['Stuck', String(s.stuck)],
    ['Trials ending ≤7d', String(s.trialEndingSoon)], ['Open feedback', String(s.openFeedback)],
    ['AI tokens (mo)', s.aiTokensThisMonth.toLocaleString()], ['AI est. cost (mo)', `$${s.aiEstimatedCostUsd.toFixed(2)}`],
  ] : [];
  const th = 'px-3 py-2.5 font-semibold text-left whitespace-nowrap first:pl-4 last:pr-4'; const td = 'px-3 py-2.5 align-top first:pl-4 last:pr-4';
  const input = 'px-3 h-[var(--ds-control-h)] rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-body-lg leading-5 text-text-main outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] disabled:opacity-45 disabled:cursor-not-allowed';

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-title font-semibold text-text-main mb-0.5">Platform Admin</h2>
        <p className="text-body text-text-muted">Every workspace at a glance — aggregate usage only, no customer message content. Last active is derived from product activity (no login tracker).</p>
      </div>
      {q.isLoading && <p className="text-body text-text-muted flex gap-2 items-center"><Loader2 className="w-4 h-4 animate-spin" />Loading workspaces…</p>}
      {q.isError && <p className="text-body text-[var(--ds-danger)]">{(q.error as Error)?.message}</p>}
      {q.data && <>
        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-3">
          {cards.map(([label, value]) => (
            <div key={label} className="bg-surface border border-border rounded-[var(--radius-panel)] px-4 py-3">
              <div className="text-caption font-semibold uppercase tracking-[0.06em] text-text-muted mb-1">{label}</div>
              <div className="text-page font-semibold text-text-main tabular-nums">{value}</div>
            </div>))}
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <label className="flex items-center gap-2 flex-1 min-w-[220px]"><Search className="w-4 h-4 text-text-muted" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search workspace, owner ID, business type…" className={`${input} flex-1`} /></label>
          <select value={filter} onChange={e => setFilter(e.target.value)} className={input} aria-label="Filter">
            <option value="all">All workspaces</option><option value="stuck">Stuck</option><option value="trial">On beta trial</option>
            <option value="active">Activated</option><option value="feedback">Open feedback</option>
          </select>
          <select value={sort} onChange={e => setSort(e.target.value)} className={input} aria-label="Sort">
            <option value="recent">Newest signup</option><option value="lastActive">Last active</option>
            <option value="contacts">Most contacts</option><option value="ai">Most AI use</option><option value="trialEnd">Trial ending first</option>
          </select>
        </div>
        <div className="bg-surface border border-border rounded-[var(--radius-panel)] overflow-x-auto">
          <table className="w-full text-body min-w-[1080px]">
            <thead className="text-text-muted text-caption uppercase tracking-[0.06em] border-b border-border"><tr>
              <th className={th}>Workspace</th><th className={th}>Plan / trial</th><th className={th}>Setup</th>
              <th className={th}>Usage</th><th className={th}>AI (mo)</th><th className={th}>Flags</th><th className={th}>Actions</th>
            </tr></thead>
            <tbody className="divide-y divide-border/60">
              {rows.length === 0 && <tr><td colSpan={7} className={`${td} text-text-muted`}>No workspaces match. When beta users sign up, they will appear here.</td></tr>}
              {rows.map(w => (
                <tr key={w.id} className="hover:bg-surface-hover/40">
                  <td className={td}><div className="font-semibold text-text-main">{w.name}</div>
                    <div className="text-caption text-text-muted font-mono break-all">{w.ownerId}</div>
                    <div className="text-caption text-text-muted">Joined {fmt(w.createdAt)} · Active {fmt(w.lastActiveAt)}{w.businessType ? ` · ${w.businessType}` : ''}</div></td>
                  <td className={td}><div className="text-text-main capitalize">{w.effectivePlan} <span className="text-text-muted">({w.source})</span></div>
                    {w.grant && <div className="text-caption text-text-muted">Beta ends {fmt(w.grant.endsAt)}{w.grant.extendedDays ? ` · +${w.grant.extendedDays}d` : ''}</div>}
                    {w.subscriptionStatus && <div className="text-caption text-text-muted">{w.subscriptionStatus}</div>}</td>
                  <td className={td}><div className="text-text-muted">Onboarding: <span className="text-text-main">{w.onboarding.replace('_', ' ')}</span></div>
                    <div className="text-text-muted">Gmail: <span className="text-text-main">{w.gmailConnected ? 'Connected' : 'Not connected'}</span></div>
                    <div className="text-text-muted">Members: <span className="text-text-main">{w.counts.members}</span></div></td>
                  <td className={td}><div className="text-text-muted whitespace-nowrap">{w.counts.contacts} contacts · {w.counts.captures} leads</div>
                    <div className="text-text-muted whitespace-nowrap">{w.counts.conversations} conv · {w.counts.appointments} appts</div>
                    <div className="text-text-muted whitespace-nowrap">{w.counts.deals} deals · {w.counts.tasks} tasks · {w.counts.automationsActive} automations</div></td>
                  <td className={td}><div className="text-text-main">{w.ai.totalTokens.toLocaleString()} tok</div>
                    <div className="text-caption text-text-muted">~${w.ai.estimatedCostUsd.toFixed(2)} est.</div></td>
                  <td className={td}><div className="flex flex-wrap gap-1 max-w-[180px]">
                    {w.flags.length === 0 ? <span className="text-text-muted">—</span> : w.flags.map(f => (
                      <span key={f} className="px-2 py-0.5 rounded-full border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] bg-surface-hover text-caption text-text-main">{FLAG_LABEL[f] ?? f}</span>))}
                  </div></td>
                  <td className={td}>{w.grant ? (
                    <div className="space-y-1.5 min-w-[170px]">
                      <input value={reason[w.grant.id] ?? ''} onChange={e => setReason(p => ({ ...p, [w.grant!.id]: e.target.value }))}
                        placeholder="Extension reason" className={`${input} w-full`} />
                      <div className="flex gap-1">
                        {[7, 14, 30].map(d => <button key={d} disabled={act.isPending}
                          onClick={() => act.mutate({ grantId: w.grant!.id, kind: 'extend', days: d })}
                          className="inline-flex items-center justify-center px-2.5 h-[var(--ds-control-h)] rounded-[var(--radius-control)] border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] text-body font-medium tabular-nums disabled:opacity-50">+{d}d</button>)}
                        <button disabled={act.isPending} onClick={() => { if (window.confirm(`Revoke beta access for ${w.name}?`)) act.mutate({ grantId: w.grant!.id, kind: 'revoke' }); }}
                          className="inline-flex items-center justify-center px-2.5 h-[var(--ds-control-h)] rounded-[var(--radius-control)] border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] text-body font-medium text-[var(--ds-danger)] disabled:opacity-50">Revoke</button>
                      </div>
                    </div>) : <span className="text-text-muted">—</span>}</td>
                </tr>))}
            </tbody>
          </table>
        </div>
        <p className="text-caption text-text-muted">{q.data.notes.join(' ')} Updated {new Date(q.data.generatedAt).toLocaleString()}.</p>
      </>}
    </div>
  );
}
