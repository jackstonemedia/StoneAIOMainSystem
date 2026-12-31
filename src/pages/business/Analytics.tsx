import React, { useState } from 'react';
import { Button } from '../../components/shared/Button';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { apiFetch } from '../../lib/apiClient';
import {
  Users, DollarSign, MessageSquare, Calendar,
  TrendingUp, TrendingDown, BarChart3,
  Activity, Target, Download, RefreshCw, CheckCircle2
} from '../../components/shared/icons';

const RANGES = [
  { label: '7d',   days: 7 },
  { label: '30d',  days: 30 },
  { label: '90d',  days: 90 },
  { label: '1yr',  days: 365 },
];

function fmt(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000)     return `$${(n / 1_000).toFixed(0)}k`;
  return `$${n.toLocaleString()}`;
}

function BarChart({ data, color = 'var(--text-muted)' }: { data: { label: string; value: number }[]; color?: string }) {
  const max = Math.max(...data.map(d => d.value), 1);
  return (
    <div className="flex items-end gap-2 h-28">
      {data.map((d, i) => (
        <div key={i} className="flex flex-col items-center justify-end gap-1 flex-1 h-full">
          <motion.div
            initial={{ scaleY: 0 }}
            animate={{ scaleY: 1 }}
            transition={{ delay: i * 0.05, duration: 0.4 }}
            style={{ height: `${(d.value / max) * 100}%`, background: color, originY: 1 }}
            className="w-full rounded-t-[var(--radius-row)] min-h-[4px]"
          />
          <span className="text-caption text-text-muted">{d.label}</span>
        </div>
      ))}
    </div>
  );
}

function AreaSparkline({ data, color }: { data: number[]; color: string }) {
  const max = Math.max(...data, 1);
  const w = 200, h = 40;
  const pts = data.map((v, i) => ({ x: (i / (data.length - 1)) * w, y: h - (v / max) * (h - 4) }));
  const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');
  const area = `M0,${h} L${pts.map(p => `${p.x},${p.y}`).join(' L')} L${w},${h} Z`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-full" preserveAspectRatio="none">
      <defs>
        <linearGradient id={`ag-${color.replace(/[^a-z]/gi, '')}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.2" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#ag-${color.replace(/[^a-z]/gi, '')})`} />
      <path d={d} stroke={color} strokeWidth="1.5" fill="none" strokeLinecap="round" />
    </svg>
  );
}

interface KpiCardProps {
  label: string;
  value: string | number;
  sub?: string;
  icon: any;
  color: string;
  bg: string;
  trend?: 'up' | 'down' | null;
  trendPct?: string;
  delay?: number;
}

const KpiCard: React.FC<KpiCardProps> = ({ label, value, sub, icon: Icon, color, bg, trend, trendPct, delay = 0 }) => {
  return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] px-4 py-3.5">
      <div className="flex items-start justify-between mb-2">
        <div className="w-8 h-8 rounded-[var(--radius-control)] bg-[var(--surface-hover)] text-text-muted flex items-center justify-center">
          <Icon className="w-4 h-4" aria-hidden />
        </div>
        {trend && trendPct && (
          <div className={`flex items-center gap-0.5 text-caption font-medium tabular-nums ${trend === 'up' ? 'text-[var(--ds-success)]' : 'text-[var(--ds-danger)]'}`}>
            {trend === 'up' ? <TrendingUp className="w-3.5 h-3.5" aria-hidden /> : <TrendingDown className="w-3.5 h-3.5" aria-hidden />}
            {trendPct}
          </div>
        )}
      </div>
      <div className="text-page font-semibold text-text-main tabular-nums">{value}</div>
      <div className="text-caption font-medium text-text-muted mt-0.5">{label}</div>
      {sub && <div className="text-caption text-text-muted mt-0.5 tabular-nums">{sub}</div>}
    </div>
  );
}

const STAGE_COLORS: Record<string, string> = {
  Lead: 'var(--text-muted)', Qualified: 'var(--text-muted)', Proposal: 'var(--ds-warning)', Negotiation: 'var(--text-muted)', Won: 'var(--ds-success)', Lost: 'var(--ds-danger)',
};

export default function Analytics() {
  const [range, setRange] = useState(30);

  const { data: overview, isLoading, isError, refetch } = useQuery<any>({
    queryKey: ['analytics', 'overview', range],
    // Error throws so the page shows an error state — never zero KPIs
    // dressed up as real numbers.
    queryFn: async () => {
      const r = await apiFetch(`/api/business/analytics/overview?days=${range}`);
      if (!r.ok) throw new Error(`Request failed (${r.status})`);
      return r.json();
    },
    staleTime: 60000,
  });

  const handleExport = () => {
    if (!overview) return;
    const rows = [
      ['Metric', 'Value'],
      ['Total contacts', overview.contacts?.total],
      ['New contacts', overview.contacts?.newThisPeriod],
      ['Total deals', overview.deals?.total],
      ['Won deals', overview.deals?.won],
      ['Won revenue', overview.deals?.wonValue],
      ['Open conversations', overview.conversations?.open],
    ];
    const csv = rows.map(r => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `analytics-${range}d.csv`; a.click();
  };

  const kpis = overview ? [
    // No trend badges: the backend returns no prior-period comparison,
    // so a trend would be invented. (The old '+5.2%' / '+12.4%' were
    // hardcoded.) The badge in KpiCard stays for when a real trend exists.
    { label: 'Total contacts', value: (overview.contacts?.total || 0).toLocaleString(), sub: `+${overview.contacts?.newThisPeriod || 0} this period`, icon: Users, color: 'text-text-muted', bg: 'bg-[var(--surface-hover)]', trend: null, delay: 0 },
    { label: 'Revenue (won deals)', value: fmt(overview.deals?.wonValue || 0), sub: `${overview.deals?.won || 0} deals closed`, icon: DollarSign, color: 'text-text-muted', bg: 'bg-[var(--surface-hover)]', trend: null, delay: 0.05 },
    // Pipeline value is the OPEN pipeline: total value minus won value,
    // over the open deals. (The old card showed every deal's value —
    // won included — and counted won deals as active.)
    { label: 'Pipeline value', value: fmt((overview.deals?.totalValue || 0) - (overview.deals?.wonValue || 0)), sub: `${(overview.deals?.total || 0) - (overview.deals?.won || 0)} open deals`, icon: Target, color: 'text-text-muted', bg: 'bg-[var(--surface-hover)]', trend: null, delay: 0.1 },
    { label: 'Open conversations', value: overview.conversations?.open || 0, sub: 'Active threads', icon: MessageSquare, color: 'text-text-muted', bg: 'bg-[var(--surface-hover)]', trend: null, delay: 0.15 },
    { label: 'Appointments', value: overview.appointments?.total || 0, sub: `${overview.appointments?.completed || 0} completed`, icon: Calendar, color: 'text-text-muted', bg: 'bg-[var(--surface-hover)]', trend: null, delay: 0.25 },
  ] : [];

  const monthlyData = (overview?.monthlyRevenue || []).map((m: any) => ({ label: m.month, value: m.won || 0 }));
  const stageData = (overview?.deals?.byStage || []).filter((s: any) => s.count > 0);
  const totalStageDeals = stageData.reduce((s: number, d: any) => s + d.count, 0);

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="h-[var(--ds-topbar-h)] px-4 border-b border-[var(--border)] bg-[var(--topbar-bg)] flex items-center gap-2 shrink-0">
        <h1 className="font-display text-[17px] font-semibold text-text-main whitespace-nowrap">Analytics</h1>
        <span className="text-caption text-text-muted tabular-nums whitespace-nowrap">· Last {range} days</span>
        <div className="flex-1" />
        <div className="flex items-center gap-2 min-w-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {/* Range selector */}
          <div className="flex gap-0.5 bg-[var(--surface-hover)] rounded-[var(--radius-control)] p-0.5">
            {RANGES.map(r => (
              <button key={r.days} onClick={() => setRange(r.days)}
                className={`h-7 px-2.5 text-body font-medium rounded-[6px] transition-colors duration-100 cursor-pointer ${range === r.days ? 'bg-[var(--ds-selected)] text-text-main font-semibold' : 'text-text-muted hover:text-text-main'}`}>
                {r.label}
              </button>
            ))}
          </div>
          <Button iconOnly aria-label="Refresh" title="Refresh" icon={<RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} aria-hidden />} onClick={() => refetch()} />
          <Button icon={<Download className="w-4 h-4" aria-hidden />} onClick={handleExport}>Export CSV</Button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto"><div className="px-4 py-4 space-y-4 max-w-[1600px] mx-auto w-full">
        {isError ? (
          <div className="rounded-[var(--radius-card)] border border-transparent bg-[var(--ds-danger-bg)] px-4 py-10 text-center">
            <p className="text-body font-medium text-text-main">Analytics could not be loaded</p>
            <p className="text-body text-text-muted mt-0.5">
              Your numbers are not zero — this request failed. Try again.
            </p>
            <Button className="mt-3" onClick={() => refetch()}>Retry</Button>
          </div>
        ) : isLoading ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] px-4 py-3.5 h-[120px] animate-pulse">
                <div className="w-8 h-8 bg-[var(--surface-hover)] rounded-[var(--radius-control)] mb-3" />
                <div className="h-6 bg-[var(--surface-hover)] rounded-[var(--radius-row)] w-1/2 mb-2" />
                <div className="h-3 bg-[var(--surface-hover)] rounded-[var(--radius-row)] w-3/4" />
              </div>
            ))}
          </div>
        ) : (
          <>
            {/* KPI Grid */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {kpis.map((kpi, i) => <KpiCard key={i} {...kpi} />)}
            </div>

            {/* Charts row */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Monthly Revenue */}
              <div className="lg:col-span-2 bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] px-4 py-3.5">
                <div className="flex items-center justify-between gap-4 mb-3">
                  <div>
                    <h3 className="text-body-lg font-semibold text-text-main">Revenue by month</h3>
                    <p className="text-caption text-text-muted mt-0.5">Won deals · past 6 months</p>
                  </div>
                  <div className="flex items-center gap-1.5 text-body font-medium text-text-main tabular-nums">
                    <TrendingUp className="w-4 h-4 text-text-muted" aria-hidden />
                    {overview?.deals?.wonValue ? fmt(overview.deals.wonValue) : '$0'}
                  </div>
                </div>
                {monthlyData.length > 0 ? (
                  <BarChart data={monthlyData} />
                ) : (
                  <div className="h-28 flex items-center justify-center">
                    <p className="text-body text-text-muted">No revenue data for this period.</p>
                  </div>
                )}
              </div>

              {/* Pipeline Funnel */}
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] px-4 py-3.5">
                <h3 className="text-body-lg font-semibold text-text-main">Pipeline stages</h3>
                <p className="text-caption text-text-muted mb-3 tabular-nums">{totalStageDeals} total deals</p>
                {stageData.length > 0 ? (
                  <div className="space-y-3">
                    {stageData.map((stage: any, i: number) => {
                      const pct = Math.round((stage.count / Math.max(totalStageDeals, 1)) * 100);
                      const color = STAGE_COLORS[stage.name] || 'var(--text-muted)';
                      return (
                        <div key={i}>
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-body font-medium text-text-main">{stage.name}</span>
                            <span className="text-caption text-text-muted tabular-nums">{stage.count}</span>
                          </div>
                          <div className="h-1.5 bg-[var(--surface-hover)] rounded-full overflow-hidden">
                            <motion.div initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ delay: i * 0.08 }}
                              className="h-full rounded-full" style={{ backgroundColor: color }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex items-center justify-center h-28">
                    <p className="text-body text-text-muted">No active pipeline data.</p>
                  </div>
                )}
              </div>
            </div>

            {/* Metrics table */}
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] overflow-hidden">
              <div className="px-4 py-3.5 border-b border-[var(--border)] flex items-center justify-between gap-4">
                <h3 className="text-body-lg font-semibold text-text-main">Module summary</h3>
                <span className="text-caption text-text-muted tabular-nums">Last {range} days</span>
              </div>
              <table className="w-full">
                <thead>
                  <tr className="bg-[var(--ds-app)]">
                    {['Module', 'Key metric', 'Value', 'Status'].map((h, i) => (
                      <th key={h} className={`${i === 2 ? 'text-right' : 'text-left'} px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)]`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color-mix(in_srgb,var(--border)_55%,transparent)]">
                  {[
                    { module: 'CRM Contacts', metric: 'Total contacts', value: (overview?.contacts?.total || 0).toLocaleString(), status: 'active' },
                    { module: 'Opportunities', metric: 'Pipeline value', value: fmt((overview?.deals?.totalValue || 0) - (overview?.deals?.wonValue || 0)), status: 'active' },
                    { module: 'Conversations', metric: 'Open threads', value: overview?.conversations?.open || 0, status: overview?.conversations?.open > 10 ? 'attention' : 'active' },
                  ].map((row, i) => (
                    <tr key={i} className="hover:bg-[var(--surface-hover)] transition-colors duration-100">
                      <td className="px-3 py-2.5 align-middle text-body font-medium text-text-main">{row.module}</td>
                      <td className="px-3 py-2.5 align-middle text-body text-text-muted">{row.metric}</td>
                      <td className="px-3 py-2.5 align-middle text-body font-medium text-text-main text-right tabular-nums">{row.value}</td>
                      <td className="px-3 py-2.5 align-middle">
                        <span className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full text-caption font-medium ${row.status === 'attention' ? 'text-[var(--ds-warning)] bg-[var(--ds-warning-bg)]' : 'text-[var(--ds-success)] bg-[var(--ds-success-bg)]'}`}>
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden />
                          {row.status === 'good' ? 'Good' : row.status === 'attention' ? 'Needs attention' : 'Active'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div></div>
    </div>
  );
}
