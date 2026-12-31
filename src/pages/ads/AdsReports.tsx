import { useState } from 'react';
import { Button } from '../../components/shared/Button';
import { Download, BarChart3, TrendingUp, Users, DollarSign, Calendar, RefreshCw, CheckCircle, Clock, XCircle, ArrowUpRight, ArrowDownRight } from '../../components/shared/icons';
import { useAdCampaigns } from '../../hooks/useAdCampaigns';
import { useAdDashboardMetrics, useAdChartData } from '../../hooks/useAdMetrics';
import { useAdLeads } from '../../hooks/useAdLeads';
import { formatCurrency } from '../../lib/utils';
import type { AdCampaign, AdLead, DailyMetricPoint } from '../../types/ads';

const REPORT_TYPES = [
  {
    id: 'performance',
    name: 'Campaign Performance',
    description: 'Spend, impressions, clicks, CTR, and conversions across all campaigns.',
    icon: BarChart3,
    color: 'text-[var(--ds-accent)]',
    bg: 'bg-[var(--ds-accent-soft)]',
  },
  {
    id: 'leads',
    name: 'Lead Generation',
    description: 'Lead volume, cost per lead, and CRM sync status breakdown.',
    icon: Users,
    color: 'text-[var(--ds-success)]',
    bg: 'bg-[var(--ds-success-bg)]',
  },
  {
    id: 'spend',
    name: 'Spend Summary',
    description: 'Budget utilization, platform spend split, and daily pacing.',
    icon: DollarSign,
    color: 'text-[var(--ds-warning)]',
    bg: 'bg-[var(--ds-warning-bg)]',
  },
  {
    id: 'trends',
    name: 'Trend Analysis',
    description: 'Daily trend trajectory, volume changes, and conversion rates.',
    icon: TrendingUp,
    color: 'text-primary',
    bg: 'bg-primary/10',
  },
];

const PRESETS = [
  { label: 'Last 7 days', value: 'LAST_7' },
  { label: 'Last 30 days', value: 'LAST_30' },
  { label: 'Last 90 days', value: 'LAST_90' },
  { label: 'This month', value: 'THIS_MONTH' },
];

function downloadCsv(filename: string, rows: (string | number)[][]) {
  const csvContent = 'data:text/csv;charset=utf-8,' + rows.map(e => e.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const encodedUri = encodeURI(csvContent);
  const link = document.createElement('a');
  link.setAttribute('href', encodedUri);
  link.setAttribute('download', `${filename}_${new Date().toISOString().slice(0, 10)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export default function AdsReports() {
  const [selectedReport, setSelectedReport] = useState('performance');
  const [preset, setPreset] = useState<string>('LAST_30');

  const { data: campaignsData, isLoading: campaignsLoading } = useAdCampaigns({ status: 'ALL' });
  const { data: metricsData, isLoading: metricsLoading } = useAdDashboardMetrics({ preset });
  const { data: chartData, isLoading: chartLoading } = useAdChartData({ preset });
  const { data: leadsData, isLoading: leadsLoading } = useAdLeads({ pageSize: 100 });

  const campaigns: AdCampaign[] = (campaignsData as any) || [];
  const leads: AdLead[] = (leadsData?.data as any) || [];
  const dailyMetrics: DailyMetricPoint[] = (chartData as any) || [];

  const totalSpendCents = metricsData?.totalSpendCents || campaigns.reduce((acc: number, c: any) => acc + (c.cachedSpend30dCents || 0), 0);
  const totalLeads = metricsData?.totalLeads || campaigns.reduce((acc: number, c: any) => acc + (c.cachedLeads30d || 0), 0);
  const totalClicks = campaigns.reduce((acc: number, c: any) => acc + (c.clicks30d || 0), 0);
  const totalImpressions = campaigns.reduce((acc: number, c: any) => acc + (c.impressions30d || 0), 0);
  const avgCtr = totalImpressions > 0 ? (totalClicks / totalImpressions) : (campaigns.length > 0 ? campaigns.reduce((acc: number, c: any) => acc + (c.cachedCtr30d || 0), 0) / campaigns.length : 0);
  const costPerLead = totalLeads > 0 ? (totalSpendCents / totalLeads) : null;

  const handleExport = () => {
    if (selectedReport === 'performance') {
      const headers = ['Campaign Name', 'Platform', 'Status', 'Spend ($)', 'Leads', 'CTR (%)', 'Budget ($)', 'Budget Type'];
      const rows = campaigns.map((c: any) => [
        c.name,
        c.platform,
        c.status,
        ((c.cachedSpend30dCents || 0) / 100).toFixed(2),
        c.cachedLeads30d || 0,
        ((c.cachedCtr30d || 0) * 100).toFixed(2),
        ((c.budgetAmountCents || 0) / 100).toFixed(2),
        c.budgetType,
      ]);
      downloadCsv('ads_campaign_performance_report', [headers, ...rows]);
    } else if (selectedReport === 'leads') {
      const headers = ['Lead Name', 'Email', 'Phone', 'Platform', 'CRM Sync Status', 'Captured Date'];
      const rows = leads.map((l: any) => [
        l.leadName || 'Anonymous',
        l.leadEmail || '',
        l.leadPhone || '',
        l.platform,
        l.syncStatus,
        l.capturedAt,
      ]);
      downloadCsv('ads_leads_generation_report', [headers, ...rows]);
    } else if (selectedReport === 'spend') {
      const headers = ['Campaign Name', 'Platform', 'Spend ($)', 'Budget ($)', 'Budget Type', 'Schedule'];
      const rows = campaigns.map((c: any) => [
        c.name,
        c.platform,
        ((c.cachedSpend30dCents || 0) / 100).toFixed(2),
        ((c.budgetAmountCents || 0) / 100).toFixed(2),
        c.budgetType,
        c.scheduleType,
      ]);
      downloadCsv('ads_spend_summary_report', [headers, ...rows]);
    } else {
      const headers = ['Date', 'Spend ($)', 'Leads', 'Clicks', 'Impressions', 'CTR (%)'];
      const rows = dailyMetrics.map((d: any) => [
        d.date,
        ((d.spendCents || 0) / 100).toFixed(2),
        d.leads || 0,
        d.clicks || 0,
        d.impressions || 0,
        ((d.ctr || 0) * 100).toFixed(2),
      ]);
      downloadCsv('ads_trend_analysis_report', [headers, ...rows]);
    }
  };

  const isLoading = campaignsLoading || metricsLoading || leadsLoading;

  return (
    <div className="px-4 py-4 space-y-4 max-w-[1600px] mx-auto w-full">
      {/* Header */}
      <div className="flex items-center justify-between gap-4">
        <p className="text-body text-text-muted">Export and analyze campaign performance.</p>
        <Button icon={<Download className="w-4 h-4" aria-hidden />} onClick={handleExport}>Export CSV</Button>
      </div>

      {/* Filters */}
      <div className="flex items-center gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 text-body text-text-muted">
          <Calendar className="w-4 h-4" /> Date range:
        </div>
        <div className="flex items-center gap-0.5 bg-[var(--surface-hover)] rounded-[var(--radius-control)] p-0.5">
          {PRESETS.map(p => (
            <button
              key={p.value}
              type="button"
              onClick={() => setPreset(p.value)}
              className={`h-7 px-2.5 rounded-[6px] text-body font-medium transition-colors duration-100 cursor-pointer ${preset === p.value ? 'bg-[var(--ds-selected)] text-text-main font-semibold' : 'text-text-muted hover:text-text-main'}`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Report type selector */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {REPORT_TYPES.map(rt => {
          const Icon = rt.icon;
          return (
            <button
              key={rt.id}
              type="button"
              onClick={() => setSelectedReport(rt.id)}
              className={`text-left px-4 py-3.5 rounded-[var(--radius-card)] border transition-colors duration-100 cursor-pointer ${
                selectedReport === rt.id
                  ? 'border-[var(--border)] bg-[var(--ds-selected)] shadow-[inset_2px_0_0_var(--text-main)]'
                  : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)]'
              }`}
            >
              <div className="w-8 h-8 rounded-[var(--radius-control)] bg-[var(--surface-hover)] text-text-muted flex items-center justify-center mb-3">
                <Icon className="w-4 h-4" />
              </div>
              <p className="text-body font-medium text-text-main mb-0.5">{rt.name}</p>
              <p className="text-caption text-text-muted">{rt.description}</p>
            </button>
          );
        })}
      </div>

      {/* Report Content */}
      <div className="space-y-4">
        {/* KPI Metrics Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 px-4 py-3.5 bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)]">
          <div>
            <span className="text-caption text-text-muted font-medium block mb-1">Total spend</span>
            <span className="text-page font-semibold text-text-main tabular-nums">{formatCurrency(totalSpendCents / 100)}</span>
          </div>
          <div>
            <span className="text-caption text-text-muted font-medium block mb-1">Total leads</span>
            <span className="text-page font-semibold text-text-main tabular-nums">{totalLeads}</span>
          </div>
          <div>
            <span className="text-caption text-text-muted font-medium block mb-1">Cost per lead</span>
            <span className="text-page font-semibold text-text-main tabular-nums">{costPerLead ? formatCurrency(costPerLead / 100) : '—'}</span>
          </div>
          <div>
            <span className="text-caption text-text-muted font-medium block mb-1">Average CTR</span>
            <span className="text-page font-semibold text-text-main tabular-nums">{(avgCtr * 100).toFixed(2)}%</span>
          </div>
        </div>

        {/* ── Report 1: Performance ── */}
        {selectedReport === 'performance' && (
          <div className="border border-[var(--border)] rounded-[var(--radius-card)] overflow-hidden bg-[var(--surface)]">
            <div className="px-4 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="text-body-lg font-semibold text-text-main">Campaign performance</h3>
              <span className="text-caption text-text-muted tabular-nums">{campaigns.length} campaigns</span>
            </div>
            {campaigns.length === 0 ? (
              <div className="px-4 py-10 text-center text-body text-text-muted">No campaigns found</div>
            ) : (
              <table className="w-full text-left">
                <thead className="bg-[var(--ds-app)]">
                  <tr>
                    <th className="px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)]">Campaign</th>
                    <th className="px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)]">Platform</th>
                    <th className="px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)]">Status</th>
                    <th className="px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)] text-right">Spend</th>
                    <th className="px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)] text-right">Leads</th>
                    <th className="px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)] text-right">CTR</th>
                    <th className="px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)] text-right">Budget</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color-mix(in_srgb,var(--border)_55%,transparent)]">
                  {campaigns.map(c => (
                    <tr key={c.id} className="hover:bg-[var(--surface-hover)] transition-colors duration-100">
                      <td className="px-3 py-2.5 align-middle font-medium text-body text-text-main">{c.name}</td>
                      <td className="px-3 py-2.5 align-middle text-body text-text-muted">{c.platform === 'GOOGLE' ? 'Google' : 'Meta'}</td>
                      <td className="px-3 py-2.5 align-middle">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-caption font-semibold ${
                          c.status === 'ACTIVE' ? 'bg-[var(--ds-success-bg)] text-[var(--ds-success)]' : 'bg-[var(--ds-selected)] text-text-muted'
                        }`}>
                          {c.status.charAt(0) + c.status.slice(1).toLowerCase()}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 align-middle text-body text-text-main text-right tabular-nums">{formatCurrency((c.cachedSpend30dCents || 0) / 100)}</td>
                      <td className="px-3 py-2.5 align-middle text-body font-medium text-text-main text-right tabular-nums">{c.cachedLeads30d || 0}</td>
                      <td className="px-3 py-2.5 align-middle text-body text-text-main text-right tabular-nums">{((c.cachedCtr30d || 0) * 100).toFixed(2)}%</td>
                      <td className="px-3 py-2.5 align-middle text-body text-text-muted text-right tabular-nums">{formatCurrency((c.budgetAmountCents || 0) / 100)}/{c.budgetType === 'DAILY' ? 'd' : 'total'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* ── Report 2: Leads ── */}
        {selectedReport === 'leads' && (
          <div className="border border-[var(--border)] rounded-[var(--radius-card)] overflow-hidden bg-[var(--surface)]">
            <div className="px-4 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="text-body-lg font-semibold text-text-main">Lead generation log</h3>
              <span className="text-caption text-text-muted tabular-nums">{leads.length} leads</span>
            </div>
            {leads.length === 0 ? (
              <div className="px-4 py-10 text-center text-body text-text-muted">No leads recorded yet</div>
            ) : (
              <table className="w-full text-left">
                <thead className="bg-[var(--ds-app)]">
                  <tr>
                    <th className="px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)]">Lead Name</th>
                    <th className="px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)]">Contact Info</th>
                    <th className="px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)]">Platform</th>
                    <th className="px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)]">CRM Status</th>
                    <th className="px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)] text-right">Captured</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color-mix(in_srgb,var(--border)_55%,transparent)]">
                  {leads.map((l: any) => (
                    <tr key={l.id} className="hover:bg-[var(--surface-hover)] transition-colors duration-100">
                      <td className="px-3 py-2.5 align-middle font-medium text-body text-text-main">{l.leadName || 'Anonymous'}</td>
                      <td className="px-3 py-2.5 align-middle text-body text-text-muted">{l.leadEmail || l.leadPhone || '—'}</td>
                      <td className="px-3 py-2.5 align-middle text-body text-text-muted">{l.platform}</td>
                      <td className="px-3 py-2.5 align-middle">
                        <span className={`inline-flex items-center gap-1 text-caption font-semibold ${
                          l.syncStatus === 'SYNCED' ? 'text-[var(--ds-success)]' : l.syncStatus === 'PENDING' ? 'text-[var(--ds-warning)]' : 'text-[var(--ds-danger)]'
                        }`}>
                          {l.syncStatus === 'SYNCED' ? <CheckCircle className="w-3.5 h-3.5" /> : l.syncStatus === 'PENDING' ? <Clock className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                          {l.syncStatus}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 align-middle text-body text-text-muted text-right tabular-nums tabular-nums">{l.capturedAt ? new Date(l.capturedAt).toLocaleDateString() : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* ── Report 3: Spend Summary ── */}
        {selectedReport === 'spend' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="px-4 py-3.5 border border-[var(--border)] rounded-[var(--radius-card)] bg-[var(--surface)]">
                <h4 className="text-body-lg font-semibold text-text-main mb-3">Spend by platform</h4>
                <div className="space-y-3">
                  {['GOOGLE', 'META'].map((plat: string) => {
                    const platSpend = campaigns.filter((c: any) => c.platform === plat).reduce((acc: number, c: any) => acc + (c.cachedSpend30dCents || 0), 0);
                    const pct = totalSpendCents > 0 ? (platSpend / totalSpendCents) * 100 : 0;
                    return (
                      <div key={plat} className="space-y-1">
                        <div className="flex justify-between text-body">
                          <span className="text-text-main">{plat === 'GOOGLE' ? 'Google Ads' : 'Meta Ads'}</span>
                          <span className="text-text-muted tabular-nums">{formatCurrency(platSpend / 100)} ({pct.toFixed(0)}%)</span>
                        </div>
                        <div className="h-1.5 w-full bg-[var(--surface-hover)] rounded-full overflow-hidden">
                          <div className={`h-full ${plat === 'GOOGLE' ? 'bg-[var(--ds-danger)]' : 'bg-[var(--ds-accent)]'}`} style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="px-4 py-3.5 border border-[var(--border)] rounded-[var(--radius-card)] bg-[var(--surface)]">
                <h4 className="text-body-lg font-semibold text-text-main mb-3">Budget allocations</h4>
                <dl className="space-y-2 text-body">
                  <div className="flex justify-between">
                    <dt className="text-text-muted">Total active campaigns</dt>
                    <dd className="font-medium text-text-main tabular-nums">{campaigns.filter((c: any) => c.status === 'ACTIVE').length}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-text-muted">Total daily commitment</dt>
                    <dd className="font-medium text-text-main tabular-nums">
                      {formatCurrency(campaigns.filter((c: any) => c.budgetType === 'DAILY' && c.status === 'ACTIVE').reduce((acc: number, c: any) => acc + (c.budgetAmountCents || 0), 0) / 100)}/day
                    </dd>
                  </div>
                </dl>
              </div>
            </div>
          </div>
        )}

        {/* ── Report 4: Trends ── */}
        {selectedReport === 'trends' && (
          <div className="border border-[var(--border)] rounded-[var(--radius-card)] overflow-hidden bg-[var(--surface)]">
            <div className="px-4 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="text-body-lg font-semibold text-text-main">Daily performance</h3>
              <span className="text-caption text-text-muted tabular-nums">{dailyMetrics.length} days recorded</span>
            </div>
            {dailyMetrics.length === 0 ? (
              <div className="px-4 py-10 text-center text-body text-text-muted">No trend data available for this range</div>
            ) : (
              <table className="w-full text-left">
                <thead className="bg-[var(--ds-app)]">
                  <tr>
                    <th className="px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)]">Date</th>
                    <th className="px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)] text-right">Spend</th>
                    <th className="px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)] text-right">Leads</th>
                    <th className="px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)] text-right">Clicks</th>
                    <th className="px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)] text-right">Impressions</th>
                    <th className="px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)] text-right">CTR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color-mix(in_srgb,var(--border)_55%,transparent)]">
                  {dailyMetrics.map((d: any) => (
                    <tr key={d.date} className="hover:bg-[var(--surface-hover)] transition-colors duration-100">
                      <td className="px-3 py-2.5 align-middle font-medium text-body text-text-main">{d.date}</td>
                      <td className="px-3 py-2.5 align-middle text-body text-text-main text-right tabular-nums">{formatCurrency((d.spendCents || 0) / 100)}</td>
                      <td className="px-3 py-2.5 align-middle text-body font-medium text-text-main text-right tabular-nums">{d.leads || 0}</td>
                      <td className="px-3 py-2.5 align-middle text-body text-text-main text-right tabular-nums">{d.clicks || 0}</td>
                      <td className="px-3 py-2.5 align-middle text-body text-text-main text-right tabular-nums">{d.impressions || 0}</td>
                      <td className="px-3 py-2.5 align-middle text-body text-text-main text-right tabular-nums">{((d.ctr || 0) * 100).toFixed(2)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
