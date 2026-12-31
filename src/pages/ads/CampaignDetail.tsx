import { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Play, Pause, Trash2, Copy, Edit3, ExternalLink,
  BarChart3, Image, Users, Settings, AlertCircle, RefreshCw,
  CheckCircle, Clock, XCircle, ChevronRight,
} from '../../components/shared/icons';
import { useAdCampaign, usePauseCampaign, useResumeCampaign, useDeleteCampaign, useDuplicateCampaign, useUpdateCampaign } from '../../hooks/useAdCampaigns';
import { useCampaignMetrics } from '../../hooks/useAdMetrics';
import { useAdLeads, useRetryLeadSync, useBulkRetryLeadSync } from '../../hooks/useAdLeads';
import { formatCurrency } from '../../lib/utils';
import type { AdCampaignStatus } from '../../types/ads';


// ─── Status config ────────────────────────────────────────────────────────────

function statusConfig(status: AdCampaignStatus) {
  switch (status) {
    case 'ACTIVE':   return { label: 'Active',   dot: 'bg-[var(--ds-success)]', pulse: true,  text: 'text-[var(--ds-success)]', bg: 'bg-[var(--ds-success-bg)]',  border: 'border-[var(--ds-success-bg)]' };
    case 'PAUSED':   return { label: 'Paused',   dot: 'bg-[var(--ds-warning)]', pulse: false, text: 'text-[var(--ds-warning)]', bg: 'bg-[var(--ds-warning-bg)]',  border: 'border-[var(--ds-warning-bg)]' };
    case 'DRAFT':    return { label: 'Draft',    dot: 'bg-[var(--ds-selected)]',  pulse: false, text: 'text-[var(--ds-text-muted)]',  bg: 'bg-[var(--ds-selected)]',   border: 'border-[var(--ds-border)]' };
    case 'ENDED':    return { label: 'Ended',    dot: 'bg-[var(--ds-selected)]',  pulse: false, text: 'text-[var(--ds-text-muted)]',  bg: 'bg-[var(--ds-selected)]',   border: 'border-[var(--ds-border)]' };
    case 'REJECTED': return { label: 'Rejected', dot: 'bg-[var(--ds-danger)]',   pulse: false, text: 'text-[var(--ds-danger)]',   bg: 'bg-[var(--ds-danger-bg)]',    border: 'border-[var(--ds-danger-bg)]' };
    default:         return { label: status,     dot: 'bg-[var(--ds-selected)]',  pulse: false, text: 'text-[var(--ds-text-muted)]',  bg: 'bg-[var(--ds-selected)]',   border: 'border-[var(--ds-border)]' };
  }
}

// ─── Native SVG Area Chart ────────────────────────────────────────────────────

function MiniAreaChart({
  data,
  color = '#4285F4',
  height = 120,
  valueKey = 'value',
}: {
  data: Array<{ date: string; [key: string]: any }>;
  color?: string;
  height?: number;
  valueKey?: string;
}) {
  if (!data.length) return <div className="h-[120px] flex items-center justify-center text-text-muted text-body">No data</div>;
  const vals   = data.map(d => Number(d[valueKey]) || 0);
  const maxVal = Math.max(...vals, 1);
  const W = 600;
  const H = height;
  const pad = { t: 8, r: 4, b: 20, l: 4 };

  function toX(i: number) { return pad.l + (i / Math.max(data.length - 1, 1)) * (W - pad.l - pad.r); }
  function toY(v: number) { return pad.t + (1 - v / maxVal) * (H - pad.t - pad.b); }

  const pts     = data.map((d, i) => `${toX(i)},${toY(Number(d[valueKey]) || 0)}`).join(' ');
  const areaD   = `M${toX(0)},${toY(0)} ${data.map((d, i) => `L${toX(i)},${toY(Number(d[valueKey]) || 0)}`).join(' ')} L${toX(data.length - 1)},${toY(0)} Z`;

  const xLabels = data.filter((_, i) => i === 0 || i === data.length - 1 || i % 7 === 0);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="w-full" style={{ height }}>
      <path d={areaD} fill={color} fillOpacity={0.1} />
      <polyline points={pts} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      {xLabels.map(d => {
        const i = data.indexOf(d);
        return (
          <text key={d.date} x={toX(i)} y={H - 2} textAnchor="middle" fontSize={8} fill="currentColor" fillOpacity={0.35}>
            {String(d.date).slice(5)}
          </text>
        );
      })}
    </svg>
  );
}

// ─── Metric row item ──────────────────────────────────────────────────────────

function MetricItem({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-caption text-text-muted font-medium">{label}</span>
      <span className="text-title font-semibold text-text-main tabular-nums">{value}</span>
      {sub && <span className="text-caption text-text-muted">{sub}</span>}
    </div>
  );
}

// ─── Ad Preview ──────────────────────────────────────────────────────────────

function AdPreview({ campaign }: { campaign: any }) {
  const isGoogle   = campaign.platform === 'GOOGLE';
  const creative   = campaign.creative || {};
  const headlines  = creative.headlines || [];
  const descs      = creative.descriptions || [];
  const finalUrl   = creative.finalUrl || 'https://yourwebsite.com';
  const domain     = finalUrl.replace(/^https?:\/\//, '').split('/')[0];
  const primaryTxt = creative.primaryText || creative.descriptions?.[0] || '';
  const cta        = creative.callToAction || 'Learn More';

  if (isGoogle) {
    return (
      <div className="max-w-lg">
        <p className="text-caption text-text-muted mb-2 font-medium">Google search ad preview</p>
        <div className="px-4 py-3.5 border border-[var(--border)] rounded-[var(--radius-card)] bg-[var(--surface)]">
          {/* URL bar */}
          <div className="flex items-center gap-1.5 mb-1">
            <span className="h-6 inline-flex items-center text-caption bg-[var(--ds-raised)] text-text-muted px-2.5 rounded-full font-medium">Ad</span>
            <span className="text-caption text-[var(--ds-success)]">{domain}</span>
          </div>
          {/* Headline */}
          <div className="text-title text-text-main font-medium mb-1">
            {headlines.slice(0, 3).join(' | ') || 'Ad Headline'}
          </div>
          {/* Description */}
          <div className="text-body text-text-main ">
            {descs[0] || 'Ad description text.'} {descs[1] || ''}
          </div>
        </div>
        <div className="mt-3 space-y-2">
          {headlines.map((h: string, i: number) => (
            <div key={i} className="flex items-start gap-2">
              <span className="h-6 inline-flex items-center text-caption bg-[var(--ds-raised)] px-2.5 rounded-full text-text-muted font-medium tabular-nums shrink-0">H{i+1}</span>
              <div>
                <span className={`text-caption text-text-main ${h.length > 30 ? 'text-[var(--ds-danger)]' : ''}`}>{h}</span>
                <span className={`text-caption ml-2 ${h.length > 30 ? 'text-[var(--ds-danger)] font-semibold' : 'text-text-muted'}`}>
                  {h.length}/30
                </span>
              </div>
            </div>
          ))}
          {descs.map((d: string, i: number) => (
            <div key={i} className="flex items-start gap-2">
              <span className="h-6 inline-flex items-center text-caption bg-[var(--ds-raised)] px-2.5 rounded-full text-text-muted font-medium tabular-nums shrink-0">D{i+1}</span>
              <div>
                <span className={`text-caption text-text-main ${d.length > 90 ? 'text-[var(--ds-danger)]' : ''}`}>{d}</span>
                <span className={`text-caption ml-2 ${d.length > 90 ? 'text-[var(--ds-danger)] font-semibold' : 'text-text-muted'}`}>
                  {d.length}/90
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Facebook preview
  return (
    <div className="max-w-sm">
      <p className="text-caption text-text-muted mb-2 font-medium">Meta feed ad preview</p>
      <div className="border border-[var(--border)] rounded-[var(--radius-card)] overflow-hidden bg-[var(--surface)]">
        {/* Header */}
        <div className="flex items-center gap-2 p-3 border-b border-[var(--border)]">
          <div className="w-8 h-8 rounded-full bg-[var(--surface-hover)] flex items-center justify-center text-text-main font-medium text-body">S</div>
          <div>
            <p className="text-body font-medium text-text-main">Stone AIO</p>
            <p className="text-caption text-text-muted">Sponsored</p>
          </div>
        </div>
        {/* Primary text */}
        {primaryTxt && (
          <div className="px-3 pt-2 pb-2">
            <p className="text-body text-text-main ">{primaryTxt}</p>
          </div>
        )}
        {/* Image placeholder */}
        <div className="h-44 bg-[var(--surface-hover)] flex items-center justify-center">
          <div className="flex flex-col items-center gap-2 text-text-muted">
            <Image className="w-8 h-8 opacity-40" />
            <span className="text-caption">Ad image</span>
          </div>
        </div>
        {/* Bottom */}
        <div className="flex items-center justify-between px-4 py-3.5 border-t border-[var(--border)]">
          <div>
            <p className="text-caption text-text-muted">{domain}</p>
            <p className="text-body font-medium text-text-main">{headlines[0] || 'Ad headline'}</p>
            {descs[0] && <p className="text-caption text-text-muted mt-0.5">{descs[0]}</p>}
          </div>
          <button className="shrink-0 h-[var(--ds-control-h)] px-3 bg-[var(--ds-button-bg)] text-text-main rounded-[var(--radius-control)] text-body font-medium hover:bg-[var(--ds-button-bg-hover)] transition-colors duration-100 cursor-pointer">
            {cta}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Leads Table ─────────────────────────────────────────────────────────────

function LeadsTab({ campaignId }: { campaignId: string }) {
  const { data: leadsData, isLoading, refetch } = useAdLeads({ campaignId, page: 1, pageSize: 50 });
  const { mutate: retrySync, isPending: isRetrying } = useRetryLeadSync();
  const { mutate: bulkRetry, isPending: isSyncingAll } = useBulkRetryLeadSync();
  const leads = leadsData?.data || [];

  function syncBadge(status: string) {
    if (status === 'SYNCED')  return <span className="flex items-center gap-1 text-caption font-medium text-[var(--ds-success)]"><CheckCircle className="w-3.5 h-3.5" />Synced</span>;
    if (status === 'PENDING') return <span className="flex items-center gap-1 text-caption font-medium text-[var(--ds-warning)]"><Clock className="w-3.5 h-3.5" />Pending</span>;
    return <span className="flex items-center gap-1 text-caption font-medium text-[var(--ds-danger)]"><XCircle className="w-3.5 h-3.5" />Failed</span>;
  }

  function timeAgo(iso: string) {
    if (!iso) return '—';
    const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
    if (mins < 60)  return `${mins}m ago`;
    if (mins < 1440) return `${Math.floor(mins / 60)}h ago`;
    return `${Math.floor(mins / 1440)}d ago`;
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-4 gap-4">
        <div>
          <h3 className="text-body-lg font-semibold text-text-main">Captured leads</h3>
          <p className="text-caption text-text-muted mt-0.5">{leads.length} leads · all time</p>
        </div>
        <button
          type="button"
          onClick={() => bulkRetry(campaignId)}
          disabled={isSyncingAll}
          className="flex items-center gap-2 h-[var(--ds-control-h)] px-3 bg-[var(--ds-button-bg)] text-text-main rounded-[var(--radius-control)] text-body font-medium hover:bg-[var(--ds-button-bg-hover)] disabled:opacity-45 transition-colors duration-100 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isSyncingAll ? 'animate-spin' : ''}`} />
          <span>{isSyncingAll ? 'Syncing...' : 'Sync Leads'}</span>
        </button>
      </div>

      <div className="border border-[var(--border)] rounded-[var(--radius-card)] overflow-hidden bg-[var(--surface)]">
        {isLoading ? (
          <div className="flex items-center justify-center px-4 py-10 text-text-muted text-body">
            <RefreshCw className="w-4 h-4 animate-spin mr-2" /> Loading leads...
          </div>
        ) : leads.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
            <Users className="w-8 h-8 text-text-muted/40 mb-2" />
            <p className="text-body font-medium text-text-main">No leads captured yet</p>
            <p className="text-caption text-text-muted mt-0.5">Leads submitted through your ad forms will appear here automatically.</p>
          </div>
        ) : (
          <table className="w-full text-left">
            <thead className="bg-[var(--ds-app)]">
              <tr>
                <th className="px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)]">Name</th>
                <th className="px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)]">Email</th>
                <th className="px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)]">Phone</th>
                <th className="px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)]">CRM Status</th>
                <th className="px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)]">Captured</th>
                <th className="px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)]"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color-mix(in_srgb,var(--border)_55%,transparent)]">
              {leads.map((lead: any) => (
                <tr key={lead.id} className="hover:bg-[var(--surface-hover)] transition-colors duration-100">
                  <td className="px-3 py-2.5 align-middle">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-full bg-[var(--surface-hover)] flex items-center justify-center text-text-main text-caption font-medium shrink-0">
                        {(lead.leadName || '?')[0].toUpperCase()}
                      </div>
                      <span className="text-body font-medium text-text-main">{lead.leadName || '—'}</span>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 align-middle text-body text-text-muted">{lead.leadEmail || '—'}</td>
                  <td className="px-3 py-2.5 align-middle text-body text-text-muted">{lead.leadPhone || '—'}</td>
                  <td className="px-3 py-2.5 align-middle">{syncBadge(lead.syncStatus)}</td>
                  <td className="px-3 py-2.5 align-middle text-body text-text-muted tabular-nums">{timeAgo(lead.capturedAt)}</td>
                  <td className="px-3 py-2.5 align-middle text-right">
                    {lead.syncStatus === 'SYNCED' && (
                      <a href={`/crm/contacts`} className="inline-flex items-center gap-1 text-body text-text-main font-medium hover:underline underline-offset-4">
                        <ExternalLink className="w-3.5 h-3.5" /> CRM
                      </a>
                    )}
                    {lead.syncStatus === 'FAILED' && (
                      <button
                        type="button"
                        onClick={() => retrySync(lead.id)}
                        disabled={isRetrying}
                        className="text-body text-[var(--ds-danger)] font-medium hover:underline underline-offset-4 disabled:opacity-45 cursor-pointer"
                      >
                        Retry
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

// ─── Settings Tab ─────────────────────────────────────────────────────────────

function SettingsTab({ campaign }: { campaign: any }) {
  const navigate = useNavigate();
  const { mutate: updateCampaignMut, isPending: isUpdating } = useUpdateCampaign();
  const { mutate: removeCampaignMut, isPending: isDeleting } = useDeleteCampaign();

  const [budgetVal, setBudgetVal] = useState(String((campaign.budgetAmountCents || 0) / 100));
  const [startDate, setStartDate] = useState(campaign.startDate ? campaign.startDate.slice(0, 10) : '');
  const [endDate, setEndDate] = useState(campaign.endDate ? campaign.endDate.slice(0, 10) : '');
  const [budgetSaved, setBudgetSaved] = useState(false);
  const [scheduleSaved, setScheduleSaved] = useState(false);

  const handleSaveBudget = () => {
    const cents = Math.round(Number(budgetVal) * 100);
    if (isNaN(cents) || cents <= 0) return;
    updateCampaignMut(
      { id: campaign.id, data: { budgetAmountCents: cents } },
      {
        onSuccess: () => {
          setBudgetSaved(true);
          setTimeout(() => setBudgetSaved(false), 2500);
        },
      }
    );
  };

  const handleSaveSchedule = () => {
    updateCampaignMut(
      {
        id: campaign.id,
        data: {
          startDate: startDate ? new Date(startDate).toISOString() : undefined,
          endDate: endDate ? new Date(endDate).toISOString() : undefined,
        },
      },
      {
        onSuccess: () => {
          setScheduleSaved(true);
          setTimeout(() => setScheduleSaved(false), 2500);
        },
      }
    );
  };

  const handleDelete = () => {
    if (window.confirm(`Are you sure you want to permanently delete "${campaign.name}"? Active campaigns will be paused on the ad platform first.`)) {
      removeCampaignMut(campaign.id, {
        onSuccess: () => {
          navigate('/ads/campaigns');
        },
      });
    }
  };

  return (
    <div className="max-w-lg space-y-4">
      {/* Budget */}
      <div className="px-4 py-3.5 border border-[var(--border)] rounded-[var(--radius-card)] bg-[var(--surface)] space-y-4">
        <h4 className="text-body-lg font-semibold text-text-main">Budget</h4>
        <div>
          <label className="text-caption font-medium text-[var(--text-muted)] block mb-1.5">
            {campaign.budgetType === 'DAILY' ? 'Daily budget' : 'Lifetime budget'}
          </label>
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted text-body">$</span>
            <input
              type="number"
              min="1"
              step="0.01"
              value={budgetVal}
              onChange={e => setBudgetVal(e.target.value)}
              className="w-full h-[var(--ds-control-h)] pl-7 pr-3 rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-body-lg text-[var(--ds-text)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)]"
            />
          </div>
        </div>
        <button
          type="button"
          onClick={handleSaveBudget}
          disabled={isUpdating}
          className="h-[var(--ds-control-h)] px-3 bg-[var(--ds-primary)] text-white rounded-[var(--radius-control)] text-body font-semibold hover:bg-[var(--ds-primary-hover)] disabled:opacity-45 transition-colors duration-100 cursor-pointer inline-flex items-center gap-2"
        >
          {budgetSaved ? (
            <>
              <CheckCircle className="w-4 h-4" /> Saved!
            </>
          ) : isUpdating ? (
            'Saving...'
          ) : (
            'Save Budget'
          )}
        </button>
      </div>

      {/* Schedule */}
      <div className="px-4 py-3.5 border border-[var(--border)] rounded-[var(--radius-card)] bg-[var(--surface)] space-y-4">
        <h4 className="text-body-lg font-semibold text-text-main">Schedule</h4>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="text-caption font-medium text-[var(--text-muted)] block mb-1.5">Start date</label>
            <input
              type="date"
              value={startDate}
              onChange={e => setStartDate(e.target.value)}
              className="w-full h-[var(--ds-control-h)] px-3 rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-body-lg text-[var(--ds-text)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)]"
            />
          </div>
          <div>
            <label className="text-caption font-medium text-[var(--text-muted)] block mb-1.5">End date (optional)</label>
            <input
              type="date"
              value={endDate}
              onChange={e => setEndDate(e.target.value)}
              className="w-full h-[var(--ds-control-h)] px-3 rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-body-lg text-[var(--ds-text)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)]"
            />
          </div>
        </div>
        <button
          type="button"
          onClick={handleSaveSchedule}
          disabled={isUpdating}
          className="h-[var(--ds-control-h)] px-3 bg-[var(--ds-primary)] text-white rounded-[var(--radius-control)] text-body font-semibold hover:bg-[var(--ds-primary-hover)] disabled:opacity-45 transition-colors duration-100 cursor-pointer inline-flex items-center gap-2"
        >
          {scheduleSaved ? (
            <>
              <CheckCircle className="w-4 h-4" /> Saved!
            </>
          ) : isUpdating ? (
            'Saving...'
          ) : (
            'Save Schedule'
          )}
        </button>
      </div>

      {/* Danger Zone */}
      <div className="px-4 py-3.5 border border-transparent rounded-[var(--radius-card)] bg-[var(--ds-danger-bg)] space-y-3">
        <h4 className="text-body-lg font-semibold text-[var(--ds-danger)]">Danger zone</h4>
        <p className="text-body text-text-muted">Deleting this campaign is permanent. Active campaigns will be paused on the ad platform first.</p>
        <button
          type="button"
          onClick={handleDelete}
          disabled={isDeleting}
          className="h-[var(--ds-control-h)] px-3 bg-[var(--ds-danger)] text-white rounded-[var(--radius-control)] text-body font-semibold disabled:opacity-45 transition-colors duration-100 cursor-pointer inline-flex items-center gap-2"
        >
          <Trash2 className="w-4 h-4" />
          {isDeleting ? 'Deleting...' : 'Delete Campaign'}
        </button>
      </div>
    </div>
  );
}

// ─── Main CampaignDetail ──────────────────────────────────────────────────────

const TABS = [
  { id: 'overview',   label: 'Overview',     icon: BarChart3 },
  { id: 'creatives',  label: 'Ad Creative',  icon: Image },
  { id: 'leads',      label: 'Leads',        icon: Users },
  { id: 'settings',   label: 'Settings',     icon: Settings },
];

export default function CampaignDetail() {
  const { id }     = useParams<{ id: string }>();
  const navigate   = useNavigate();
  const [tab, setTab] = useState('overview');

  const { data: rawCampaign, isLoading } = useAdCampaign(id || '');
  const { data: metrics }                 = useCampaignMetrics(id || '', { preset: 'LAST_30' });
  const { data: recentLeadsData }         = useAdLeads({ campaignId: id || '', page: 1, pageSize: 3 });

  const { mutate: pause }     = usePauseCampaign();
  const { mutate: resume }    = useResumeCampaign();
  const { mutate: remove }    = useDeleteCampaign();
  const { mutate: duplicate } = useDuplicateCampaign();

  const campaign = rawCampaign as any;

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="w-6 h-6 border-2 border-[var(--border)] border-t-[var(--text-muted)] rounded-full animate-spin" />
      </div>
    );
  }
  if (!campaign) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-3">
        <AlertCircle className="w-10 h-10 text-text-muted/40" />
        <p className="text-body font-medium text-text-main">Campaign not found</p>
        <button onClick={() => navigate('/ads/campaigns')} className="text-text-main text-body font-medium hover:underline underline-offset-4 cursor-pointer">
          Back to Campaigns
        </button>
      </div>
    );
  }

  const sc       = statusConfig(campaign.status as AdCampaignStatus);
  const isGoogle = campaign.platform === 'GOOGLE';
  const spend    = campaign.cachedSpend30dCents ?? 0;
  const leads    = campaign.cachedLeads30d ?? 0;
  const ctr      = campaign.cachedCtr30d ?? 0;
  const cpl      = leads > 0 ? spend / leads : null;
  const impressions = (campaign as any).impressions30d ?? 0;
  const clicks      = (campaign as any).clicks30d ?? 0;
  const cpc         = clicks > 0 ? spend / clicks : null;

  // Real daily snapshot data for chart
  const chartData = (metrics?.daily && metrics.daily.length > 0)
    ? metrics.daily.map((d: any) => ({
        date: d.date,
        spend: Math.round((d.spendCents || 0) / 100),
        leads: d.leads || 0,
      }))
    : Array.from({ length: 7 }, (_, i) => {
        const d = new Date(); d.setDate(d.getDate() - (6 - i));
        return { date: d.toISOString().slice(0, 10), spend: 0, leads: 0 };
      });

  const recentLeads = recentLeadsData?.data || [];

  return (
    <div className="flex flex-col h-full">

      {/* ── Sticky header ─────────────────────────────────────────────── */}
      <div className="shrink-0 bg-[var(--topbar-bg)] border-b border-[var(--border)] sticky top-0 z-20">
        <div className="px-4 pt-3 pb-0">
          {/* Breadcrumb */}
          <div className="flex items-center gap-1.5 text-caption text-text-muted mb-2">
            <button onClick={() => navigate('/ads/campaigns')} className="hover:text-text-main transition-colors duration-100 flex items-center gap-1 cursor-pointer">
              <ArrowLeft className="w-4 h-4" aria-hidden /> Campaigns
            </button>
            <span aria-hidden>·</span>
            <span className="text-text-main font-medium truncate max-w-[300px]">{campaign.name}</span>
          </div>

          <div className="flex items-start justify-between gap-4 mb-3">
            {/* Title + badges */}
            <div className="flex items-center gap-3 flex-wrap">
              {/* Platform badge */}
              <div className={`flex items-center gap-1.5 h-6 px-2.5 rounded-full text-caption font-medium border ${
                isGoogle
                  ? 'bg-[var(--ds-danger-bg)] text-[var(--ds-danger)] border-[var(--ds-danger-bg)]'
                  : 'bg-[var(--ds-accent-soft)] text-[var(--ds-accent)] border-[var(--ds-accent-soft)]'
              }`}>
                {isGoogle ? (
                  <svg width="10" height="10" viewBox="0 0 24 24"><path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/><path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/><path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/><path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/></svg>
                ) : (
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="#1877F2"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg>
                )}
                {isGoogle ? 'Google Ads' : 'Meta Ads'}
              </div>
              <h1 className="font-display text-[17px] font-semibold text-text-main">{campaign.name}</h1>
              <span className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full text-caption font-medium ${sc.bg} ${sc.text}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${sc.dot} ''`} />
                {sc.label}
              </span>
            </div>

            {/* Actions */}
            <div className="flex items-center gap-2 shrink-0">
              {campaign.status === 'ACTIVE' && (
                <button
                  type="button"
                  onClick={() => pause(campaign.id)}
                  className="flex items-center gap-2 h-[var(--ds-control-h)] px-3 bg-[var(--ds-button-bg)] text-text-main rounded-[var(--radius-control)] text-body font-medium hover:bg-[var(--ds-button-bg-hover)] transition-colors duration-100 cursor-pointer"
                >
                  <Pause className="w-4 h-4" aria-hidden /> Pause
                </button>
              )}
              {campaign.status === 'PAUSED' && (
                <button
                  type="button"
                  onClick={() => resume(campaign.id)}
                  className="flex items-center gap-2 h-[var(--ds-control-h)] px-3 bg-[var(--ds-button-bg)] text-text-main rounded-[var(--radius-control)] text-body font-medium hover:bg-[var(--ds-button-bg-hover)] transition-colors duration-100 cursor-pointer"
                >
                  <Play className="w-4 h-4" aria-hidden /> Resume
                </button>
              )}
              <button
                type="button"
                onClick={() => navigate(`/ads/campaigns/${campaign.id}/edit`)}
                className="flex items-center gap-2 h-[var(--ds-control-h)] px-3 bg-[var(--ds-button-bg)] text-text-main rounded-[var(--radius-control)] text-body font-medium hover:bg-[var(--ds-button-bg-hover)] transition-colors duration-100 cursor-pointer"
              >
                <Edit3 className="w-4 h-4" aria-hidden /> Edit
              </button>
              <button
                type="button"
                onClick={() => duplicate(campaign.id)}
                className="flex items-center gap-2 h-[var(--ds-control-h)] px-3 bg-[var(--ds-button-bg)] text-text-main rounded-[var(--radius-control)] text-body font-medium hover:bg-[var(--ds-button-bg-hover)] transition-colors duration-100 cursor-pointer"
              >
                <Copy className="w-4 h-4" aria-hidden /> Duplicate
              </button>
              <button
                type="button"
                onClick={() => {
                  if (window.confirm('Delete this campaign? This can\'t be undone.')) {
                    remove(campaign.id, {
                      onSuccess: () => navigate('/ads/campaigns'),
                    });
                  }
                }}
                className="flex items-center gap-2 h-[var(--ds-control-h)] px-3 bg-[var(--ds-button-bg)] text-text-main rounded-[var(--radius-control)] text-body font-medium hover:bg-[var(--ds-button-bg-hover)] transition-colors duration-100 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Tabs */}
          <nav className="flex gap-1 -mb-px overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {TABS.map(t => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`flex items-center gap-2 h-10 px-3 text-body border-b-2 transition-colors duration-100 cursor-pointer whitespace-nowrap ${
                  tab === t.id
                    ? 'border-primary text-primary'
                    : 'border-transparent text-text-muted hover:text-text-main hover:border-border'
                }`}
              >
                <t.icon className="w-4 h-4" aria-hidden />
                {t.label}
                {t.id === 'leads' && leads > 0 && (
                  <span className="ml-1 h-6 inline-flex items-center px-2.5 bg-[var(--ds-raised)] text-text-muted rounded-full text-caption font-medium tabular-nums">
                    {leads}
                  </span>
                )}
              </button>
            ))}
          </nav>
        </div>
      </div>

      {/* ── Tab content ───────────────────────────────────────────────── */}
      <div className="flex-1 overflow-y-auto">
        <div className="px-4 py-4 space-y-4 max-w-[1600px] mx-auto w-full">

          {/* Overview tab */}
          {tab === 'overview' && (
            <div className="space-y-4">
              {/* KPI metrics bar */}
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-4 px-4 py-3.5 bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)]">
                <MetricItem label="Spend (30d)" value={spend > 0 ? formatCurrency(spend / 100) : '—'} />
                <MetricItem label="Leads (30d)" value={leads > 0 ? String(leads) : '—'} />
                <MetricItem label="Impressions" value={impressions > 0 ? impressions >= 1000 ? `${(impressions/1000).toFixed(1)}K` : String(impressions) : '—'} />
                <MetricItem label="Clicks" value={clicks > 0 ? String(clicks) : '—'} />
                <MetricItem label="CTR" value={ctr > 0 ? `${(ctr * 100).toFixed(2)}%` : '—'} />
                <MetricItem label="CPC" value={cpc != null && cpc > 0 ? formatCurrency(cpc / 100) : '—'} />
                <MetricItem label="Cost/Lead" value={cpl != null && cpl > 0 ? formatCurrency(cpl / 100) : '—'} />
              </div>

              {/* Charts row */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="px-4 py-3.5 bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)]">
                  <h3 className="text-body-lg font-semibold text-text-main mb-3">Daily spend (30d)</h3>
                  <MiniAreaChart
                    data={chartData}
                    color={isGoogle ? '#4285F4' : '#1877F2'}
                    height={140}
                    valueKey="spend"
                  />
                </div>
                <div className="px-4 py-3.5 bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)]">
                  <h3 className="text-body-lg font-semibold text-text-main mb-3">Daily leads (30d)</h3>
                  <MiniAreaChart
                    data={chartData}
                    color="#10b981"
                    height={140}
                    valueKey="leads"
                  />
                </div>
              </div>

              {/* Campaign info grid */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {/* Config */}
                <div className="px-4 py-3.5 bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] space-y-4">
                  <h3 className="text-body-lg font-semibold text-text-main">Configuration</h3>
                  <dl className="space-y-2">
                    {[
                      { term: 'Objective',     val: campaign.objective?.replace('_', ' ').toLowerCase().replace(/\b\w/g, (l: string) => l.toUpperCase()) },
                      { term: 'Budget',        val: `${formatCurrency(campaign.budgetAmountCents / 100)} / ${campaign.budgetType?.toLowerCase()}` },
                      { term: 'Schedule',      val: campaign.scheduleType === 'CONTINUOUS' ? 'Continuous (no end date)' : `${campaign.startDate?.slice(0,10) || '—'} → ${campaign.endDate?.slice(0,10) || '—'}` },
                      { term: 'Bid Strategy',  val: campaign.bidStrategy?.replace('_', ' ').toLowerCase().replace(/\b\w/g, (l: string) => l.toUpperCase()) || 'Default' },
                      { term: 'Campaign ID',   val: campaign.platformCampaignId || 'Not launched' },
                      { term: 'Ad Set / Group', val: campaign.platformAdSetId || campaign.platformAdGroupId || '—' },
                      { term: 'Platform Ad ID', val: campaign.platformAdId || '—' },
                    ].map(row => (
                      <div key={row.term} className="flex items-start justify-between gap-2">
                        <dt className="text-body text-text-muted shrink-0">{row.term}</dt>
                        <dd className="text-body font-medium text-text-main text-right truncate max-w-[180px] tabular-nums" title={String(row.val)}>{row.val}</dd>
                      </div>
                    ))}
                  </dl>
                </div>

                {/* Targeting */}
                <div className="px-4 py-3.5 bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] space-y-4">
                  <h3 className="text-body-lg font-semibold text-text-main">Targeting</h3>
                  <div className="space-y-2">
                    {campaign.targeting?.locations?.length > 0 && (
                      <div>
                        <p className="text-caption font-medium text-[var(--text-muted)] mb-1.5">Locations</p>
                        <div className="flex flex-wrap gap-1.5">
                          {campaign.targeting.locations.map((l: string, i: number) => (
                            <span key={i} className="h-6 inline-flex items-center px-2.5 bg-[var(--ds-raised)] rounded-full text-caption font-medium text-text-main">
                              {l}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    {campaign.targeting?.ageMin && (
                      <div className="flex items-center justify-between">
                        <span className="text-body text-text-muted">Age range</span>
                        <span className="text-body font-medium text-text-main tabular-nums">{campaign.targeting.ageMin}–{campaign.targeting.ageMax ?? '65+'}</span>
                      </div>
                    )}
                    {campaign.targeting?.genders?.length > 0 && (
                      <div className="flex items-center justify-between">
                        <span className="text-body text-text-muted">Genders</span>
                        <span className="text-body font-medium text-text-main tabular-nums">
                          {campaign.targeting.genders.join(', ').replace('MALE', 'Male').replace('FEMALE', 'Female').replace('ALL', 'All')}
                        </span>
                      </div>
                    )}
                    {campaign.targeting?.keywords?.length > 0 && (
                      <div>
                        <p className="text-caption font-medium text-[var(--text-muted)] mb-1.5">
                          Keywords ({campaign.targeting.keywords.length})
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {campaign.targeting.keywords.slice(0, 6).map((k: any, i: number) => (
                            <span key={i} className={`h-6 inline-flex items-center px-2.5 rounded-full text-caption font-medium ${
                              k.matchType === 'EXACT'  ? 'bg-[var(--ds-accent-soft)] text-[var(--ds-accent)] border-[var(--ds-accent-soft)]' :
                              k.matchType === 'PHRASE' ? 'bg-[var(--ds-accent-soft)] text-[var(--ds-accent)] border-[var(--ds-accent-soft)]' :
                              'bg-border text-text-muted border-border'
                            }`}>
                              {k.matchType === 'EXACT' ? '[' : k.matchType === 'PHRASE' ? '"' : ''}{k.text}{k.matchType === 'EXACT' ? ']' : k.matchType === 'PHRASE' ? '"' : ''}
                            </span>
                          ))}
                          {campaign.targeting.keywords.length > 6 && (
                            <span className="text-caption text-text-muted tabular-nums">+{campaign.targeting.keywords.length - 6} more</span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Recent leads preview */}
                <div className="px-4 py-3.5 bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-body-lg font-semibold text-text-main">Recent leads</h3>
                    <button type="button" onClick={() => setTab('leads')} className="text-body text-text-main font-medium hover:underline underline-offset-4 cursor-pointer">
                      See all →
                    </button>
                  </div>
                  <div className="space-y-2.5">
                    {recentLeads.length === 0 ? (
                      <p className="text-body text-text-muted py-2 text-center">No leads recorded yet.</p>
                    ) : (
                      recentLeads.map((l: any, i: number) => (
                        <div key={l.id || i} className="flex items-center gap-2.5">
                          <div className="w-7 h-7 rounded-full bg-[var(--surface-hover)] flex items-center justify-center text-text-main text-caption font-medium shrink-0">
                            {(l.leadName || '?')[0].toUpperCase()}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-body font-medium text-text-main truncate">{l.leadName || 'Anonymous'}</p>
                            <p className="text-caption text-text-muted truncate">{l.leadEmail || l.leadPhone || '—'}</p>
                          </div>
                          <div className="text-right shrink-0">
                            <span className={`text-caption font-medium ${l.syncStatus === 'SYNCED' ? 'text-[var(--ds-success)]' : l.syncStatus === 'PENDING' ? 'text-[var(--ds-warning)]' : 'text-[var(--ds-danger)]'}`}>
                              {l.syncStatus === 'SYNCED' ? '✓ CRM' : l.syncStatus === 'PENDING' ? 'Pending' : 'Failed'}
                            </span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Creatives tab */}
          {tab === 'creatives' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div>
                  <h3 className="text-body-lg font-semibold text-text-main mb-3">Live ad preview</h3>
                  <AdPreview campaign={campaign} />
                </div>
                <div>
                  <h3 className="text-body-lg font-semibold text-text-main mb-3">Creative assets</h3>
                  {campaign.creative?.imageUrls?.length > 0 ? (
                    <div className="grid grid-cols-2 gap-3">
                      {campaign.creative.imageUrls.map((url: string, i: number) => (
                        <div key={i} className="aspect-video rounded-[var(--radius-card)] overflow-hidden border border-[var(--border)] bg-[var(--surface)]">
                          <img src={url} alt={`Creative ${i+1}`} className="w-full h-full object-cover" />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="h-44 border border-[var(--border)] border-dashed rounded-[var(--radius-card)] flex items-center justify-center">
                      <div className="text-center">
                        <Image className="w-8 h-8 text-text-muted/30 mx-auto mb-2" />
                        <p className="text-body text-text-muted">No images uploaded</p>
                      </div>
                    </div>
                  )}

                  <div className="mt-4">
                    <button
                      type="button"
                      onClick={() => navigate(`/ads/campaigns/${campaign.id}/edit`)}
                      className="flex items-center gap-2 h-[var(--ds-control-h)] px-3 bg-[var(--ds-button-bg)] text-text-main rounded-[var(--radius-control)] text-body font-medium hover:bg-[var(--ds-button-bg-hover)] transition-colors duration-100 cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" /> Edit creative
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Leads tab */}
          {tab === 'leads' && <LeadsTab campaignId={id || ''} />}

          {/* Settings tab */}
          {tab === 'settings' && <SettingsTab campaign={campaign} />}
        </div>
      </div>
    </div>
  );
}
