/**
 * Campaign Analytics Dashboard — Email Marketing Module
 *
 * Rich CRM-style Dashboard providing comprehensive campaign performance metrics,
 * A/B Split Testing comparative breakdown with statistical significance / confidence meters,
 * winner selection & rollout triggers, engagement funnels, and recipient activity logs.
 */

import { useState, useMemo, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { apiClient, extractApiError } from '../../lib/apiClient';
import { useToast } from '../../components/ui/Toast';
import { PageFrame } from '../../components/shared/PageFrame';
import { Button } from '../../components/shared/Button';
import { SelectField } from '../../components/shared/fields';
import { EmptyState, Tag } from '../../components/shared/panels';
import Pagination from '../../components/ui/Pagination';
import { paginate } from '../../lib/pagination';

const SENT_PAGE_SIZE = 10;
const RECIPIENT_PAGE_SIZE = 25;
import { Loader2, RefreshCw, X } from '../../components/shared/icons';

const api = {
  getCampaigns: () => apiClient.get('/email-marketing/campaigns').then(r => r.data),
  getAnalytics: (id: string) => apiClient.get(`/email-marketing/campaigns/${id}/analytics`).then(r => r.data),
  selectWinner: (campaignId: string, winnerVariant: 'A' | 'B') =>
    apiClient.post(`/email-marketing/campaigns/${campaignId}/select-winner`, { winnerVariant }).then(r => r.data),
};

function pct(rate: number) {
  return `${((rate || 0) * 100).toFixed(1)}%`;
}

export default function CampaignAnalytics() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { toast } = useToast();
  const selectedId = searchParams.get('campaign') || '';
  // Phase 2 Slice 2: decorative date-range picker removed — it never
  // reached the analytics API, so changing it changed nothing.
  const [recipientVariantFilter, setRecipientVariantFilter] = useState<'ALL' | 'A' | 'B' | 'HOLD'>('ALL');
  const [showWinnerConfirmModal, setShowWinnerConfirmModal] = useState(false);
  const [selectedWinnerVariant, setSelectedWinnerVariant] = useState<'A' | 'B'>('A');

  const { data: campaigns = [], isLoading: isCampaignsLoading } = useQuery({
    queryKey: ['email-marketing', 'campaigns'],
    queryFn: api.getCampaigns,
  });

  // Filter sent/sending campaigns
  const sentCampaigns = useMemo(() => {
    return campaigns.filter((c: any) => c.status === 'SENT' || c.status === 'SENDING');
  }, [campaigns]);

  // Default to first sent campaign if none in query param
  const activeCampaignId = selectedId || (sentCampaigns.length > 0 ? sentCampaigns[0].id : '');

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['email-marketing', 'analytics', activeCampaignId],
    queryFn: () => api.getAnalytics(activeCampaignId),
    enabled: !!activeCampaignId,
    staleTime: 15_000,
  });

  const selectWinnerMutation = useMutation({
    mutationFn: (winner: 'A' | 'B') => api.selectWinner(activeCampaignId, winner),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['email-marketing', 'analytics', activeCampaignId] });
      qc.invalidateQueries({ queryKey: ['email-marketing', 'campaigns'] });
      toast(
        'success',
        `Variant ${res.winnerVariant} Declared Winner!`,
        res.rolledOutCount > 0
          ? `Dispatched winning email to ${res.rolledOutCount} held recipients.`
          : 'Winning variant recorded successfully.'
      );
      setShowWinnerConfirmModal(false);
    },
    onError: (err: any) => {
      toast('error', 'Winner Rollout Error', extractApiError(err) || 'Failed to declare winner.');
    },
  });

  const { data: sequenceOverview } = useQuery({
    queryKey: ['email-marketing', 'sequence-overview', activeCampaignId],
    queryFn: () => apiClient.get(`/email-marketing/campaigns/${activeCampaignId}/sequence-overview`).then(r => r.data).catch(() => null),
    enabled: !!activeCampaignId,
    staleTime: 10_000,
  });

  const markReplyMutation = useMutation({
    mutationFn: (contactId: string) => apiClient.post(`/email-marketing/campaigns/${activeCampaignId}/recipients/${contactId}/reply`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['email-marketing', 'sequence-overview', activeCampaignId] });
      qc.invalidateQueries({ queryKey: ['email-marketing', 'analytics', activeCampaignId] });
      toast('success', 'Marked as Replied', 'Contact marked as replied. Further sequence emails halted.');
    },
    onError: (err: any) => {
      toast('error', 'Error', extractApiError(err) || 'Failed to mark contact as replied');
    }
  });

  const exportRecipientsCsv = () => {
    const rows = [['contactId','variant','status','opened','clicked'],
      ...filteredRecipients.map((r: any) => [r.contactId || r.id || '', r.variant || '', r.status || '', r.opened ? 'yes' : 'no', r.clicked ? 'yes' : 'no'])];
    const blob = new Blob([rows.map((r) => r.map((c: any) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = 'campaign-recipients.csv'; a.click();
    URL.revokeObjectURL(url);
  };
  const activeCampaign = useMemo(() => {
    return campaigns.find((c: any) => c.id === activeCampaignId);
  }, [campaigns, activeCampaignId]);

  const m = data?.metrics || {
    sent: 0,
    delivered: 0,
    uniqueOpens: 0,
    totalOpens: 0,
    openRate: 0,
    uniqueClicks: 0,
    totalClicks: 0,
    clickRate: 0,
    clickToOpenRate: 0,
    bouncesHard: 0,
    bouncesSoft: 0,
    complaints: null,
    replied: 0,
    unsubscribes: 0,
  };

  const ab = data?.abTest;
  const isAbTest = !!ab && ab.enabled;
  const recipientActivity = data?.recipientActivity || [];

  const filteredRecipients = useMemo(() => {
    if (recipientVariantFilter === 'ALL') return recipientActivity;
    if (recipientVariantFilter === 'HOLD') return recipientActivity.filter((r: any) => r.status === 'HOLD');
    return recipientActivity.filter((r: any) => r.variant === recipientVariantFilter && r.status !== 'HOLD');
  }, [recipientActivity, recipientVariantFilter]);

  // Real pagination: footer pager pages All Sent Campaigns; the recipient
  // log pages under its own table (both Prev/Next used to be decorative /
  // the log rendered unbounded).
  const [sentPage, setSentPage] = useState(1);
  const pagedSent = paginate(sentCampaigns, sentPage, SENT_PAGE_SIZE);
  const [recipientPage, setRecipientPage] = useState(1);
  useEffect(() => { setRecipientPage(1); }, [recipientVariantFilter, activeCampaignId]);
  const pagedRecipients = paginate(filteredRecipients, recipientPage, RECIPIENT_PAGE_SIZE);

  return (
    <PageFrame
      title="Analytics"
      count={`${sentCampaigns.length} sent campaigns`}
      search={sentCampaigns.length > 0 ? (
        <SelectField aria-label="Campaign" value={activeCampaignId}
          onChange={(e) => setSearchParams(e.target.value ? { campaign: e.target.value } : {})}
          className="w-44 sm:w-64">
          {sentCampaigns.map((c: any) => (
            <option key={c.id} value={c.id}>{c.abTestConfig?.enabled ? '[A/B] ' : ''}{c.name}</option>
          ))}
        </SelectField>
      ) : undefined}
      mainAction={<Button icon={<RefreshCw className="w-4 h-4" aria-hidden />} onClick={() => refetch()}>Refresh</Button>}
      menuGroups={[{ label: 'Data', items: [
        { id: 'export', label: 'Export recipients CSV', disabled: filteredRecipients.length === 0, onSelect: exportRecipientsCsv },
        { id: 'campaigns', label: 'All campaigns', onSelect: () => navigate('/email-marketing/campaigns') },
      ]}]}
    >
      {/* Empty state — no sent campaigns yet. (Fixed 2026-11-07: the page
          used to render a wall of zeros + an Edit Campaign button with no
          campaign selected, and no call to action.) */}
      {!isCampaignsLoading && sentCampaigns.length === 0 ? (
        <EmptyState title="No sent campaigns yet"
          description="Results appear here once you send a campaign — sent, opened, clicked, replied, and unsubscribed, with honest definitions."
          action={<Button variant="primary" onClick={() => navigate('/email-marketing/campaigns/new')}>Create campaign</Button>} />
      ) : (
      <>
      {/* Main Dashboard Content */}
      <div className="flex-1 overflow-auto"><div className="px-4 py-4 space-y-4 max-w-[1600px] mx-auto w-full">
        
        {/* Active Campaign Overview Banner */}
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] px-4 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              {isAbTest ? (
                <span className="px-2.5 py-0.5 rounded-full text-caption font-semibold bg-[var(--surface-hover)] text-[var(--text-main)] border border-transparent">
                  A/B Split Test Campaign
                </span>
              ) : (
                <span className="px-2.5 py-0.5 rounded-full text-caption font-semibold bg-[var(--ds-success-bg)] text-[var(--ds-success)] border border-transparent">
                  Standard Broadcast
                </span>
              )}
              {activeCampaign?.sentAtUtc && (
                <span className="text-caption text-text-muted">
                  Dispatched on {new Date(activeCampaign.sentAtUtc).toLocaleDateString()}
                </span>
              )}
            </div>
            <h2 className="font-display text-[17px] font-semibold text-text-main">
              {activeCampaign?.name || 'Campaign Overview'}
            </h2>
            <p className="text-body text-text-muted">
              Primary Subject: <span className="text-text-main font-medium">{activeCampaign?.subject || 'N/A'}</span>
            </p>
          </div>

          {/* (Simplified 2026-11-08: the old Edit Campaign / All Campaigns
              buttons are gone — the Campaigns tab is in the nav, and the
              table below opens a campaign's report.) */}
        </div>

        {/* ── A/B split TEST COMPARATIVE PERFORMANCE SECTION ── */}
        {isAbTest && ab && (
          <div className="space-y-4">
            {/* A/B Header Banner & Winner Status */}
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] px-4 py-3.5 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-caption font-medium px-2 py-0.5 rounded-full bg-[var(--surface-hover)] text-[var(--text-main)] border border-transparent">
                      {ab.isCompleted ? 'Test Completed' : 'A/B Test Active'}
                    </span>
                    <span className="text-caption text-text-muted">
                      Goal: <strong className="text-[var(--text-main)] uppercase">{ab.metricUsed === 'open_rate' ? 'Open Rate' : 'Click Rate'}</strong>
                    </span>
                    {ab.heldCount > 0 && (
                      <span className="text-caption text-text-muted bg-[var(--surface)] border border-[var(--border)] px-2 py-0.5 rounded-full font-semibold">
                        {ab.heldCount} Contacts Held for Rollout
                      </span>
                    )}
                  </div>
                  <h3 className="text-body-lg font-semibold text-text-main">
                    A/B Split Comparative Analysis
                  </h3>
                  <p className="text-caption text-text-muted">
                    {ab.significance?.recommendation || 'Comparing engagement between Variant A and Variant B.'}
                  </p>
                </div>

                {/* Winner Status / Rollout Button */}
                <div className="flex items-center gap-3">
                  {ab.declaredWinner ? (
                    <div className="flex items-center gap-2 bg-[var(--ds-success-bg)] border border-transparent px-4 py-2 rounded-[var(--radius-control)] text-[var(--ds-success)] text-caption font-semibold">
                      <span>Winner Declared: <strong>Variant {ab.declaredWinner}</strong></span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <Button
                        onClick={() => {
                          setSelectedWinnerVariant('A');
                          setShowWinnerConfirmModal(true);
                        }}
                        variant="primary"
                      >
                        Pick Variant A
                      </Button>
                      <Button
                        onClick={() => {
                          setSelectedWinnerVariant('B');
                          setShowWinnerConfirmModal(true);
                        }}
                        
                      >
                        Pick Variant B
                      </Button>
                    </div>
                  )}
                </div>
              </div>

              {/* Statistical Significance Meter */}
              <div className="bg-[var(--bg)] border border-[var(--border)] rounded-[var(--radius-control)] px-3 py-2.5 space-y-2">
                <div className="flex items-center justify-between text-caption font-semibold">
                  <span className="text-text-muted">
                    Statistical Significance Confidence
                  </span>
                  <span className={`font-semibold ${ab.significance?.isSignificant ? 'text-[var(--ds-success)]' : 'text-text-muted'}`}>
                    {ab.significance?.confidenceScore ?? 50}% Confidence {ab.significance?.isSignificant ? '(Statistically Significant)' : '(Gathering More Data)'}
                  </span>
                </div>
                <div className="w-full bg-surface-hover rounded-full h-1.5 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-[width] duration-300 ${
                      ab.significance?.isSignificant ? 'bg-[var(--ds-success)]' : 'bg-[var(--ds-button-bg)]'
                    }`}
                    style={{ width: `${Math.min(ab.significance?.confidenceScore ?? 50, 100)}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Side-by-Side Variant A vs Variant B Comparison Cards */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* ── Variant A Card ── */}
              <div className={`bg-[var(--surface)] border rounded-[var(--radius-card)] px-4 py-3.5 space-y-5 transition-colors duration-100 ${
                ab.declaredWinner === 'A' || ab.significance?.winner === 'A'
                  ? 'border-transparent ring-2 ring-transparent bg-[var(--surface-hover)]'
                  : 'border-[var(--border)]'
              }`}>
                <div className="flex items-start justify-between">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-lg bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] font-semibold text-caption flex items-center justify-center">
                        A
                      </span>
                      <h4 className="text-body-lg font-semibold text-text-main">Variant A (Control)</h4>
                      {(ab.declaredWinner === 'A' || (!ab.declaredWinner && ab.significance?.winner === 'A')) && (
                        <span className="text-caption font-medium px-2 py-0.5 rounded-full bg-[var(--surface-hover)] text-[var(--text-main)] border border-transparent">
                          Winner
                        </span>
                      )}
                    </div>
                    <p className="text-caption text-text-muted font-medium truncate max-w-sm">
                      Subject: <span className="text-text-main font-semibold">{ab.variantA?.subject || activeCampaign?.subject}</span>
                    </p>
                  </div>
                </div>

                {/* Key Metrics Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div className="bg-[var(--bg)] border border-[var(--border)] px-3 py-2.5 rounded-[var(--radius-control)]">
                    <div className="text-caption font-medium text-text-muted">Delivered</div>
                    <div className="text-title font-semibold tabular-nums text-text-main">{ab.variantA?.delivered?.toLocaleString() || 0}</div>
                  </div>
                  <div className="bg-[var(--bg)] border border-[var(--border)] px-3 py-2.5 rounded-[var(--radius-control)]">
                    <div className="text-caption font-medium text-text-muted">Open Rate</div>
                    <div className="text-title font-semibold tabular-nums text-[var(--ds-success)]">{pct(ab.variantA?.openRate)}</div>
                    <div className="text-caption text-text-muted">{ab.variantA?.uniqueOpens || 0} opens</div>
                  </div>
                  <div className="bg-[var(--bg)] border border-[var(--border)] px-3 py-2.5 rounded-[var(--radius-control)]">
                    <div className="text-caption font-medium text-text-muted">Click Rate</div>
                    <div className="text-title font-semibold tabular-nums text-text-main">{pct(ab.variantA?.clickRate)}</div>
                    <div className="text-caption text-text-muted">{ab.variantA?.uniqueClicks || 0} clicks</div>
                  </div>
                </div>

                {/* Progress Visualizer */}
                <div className="space-y-2 pt-2 border-t border-[var(--border)]">
                  <div className="flex justify-between text-caption text-text-muted font-semibold">
                    <span>Open Conversion</span>
                    <span className="text-text-main">{pct(ab.variantA?.openRate)}</span>
                  </div>
                  <div className="w-full bg-surface-hover rounded-full h-1.5 overflow-hidden">
                    <div className="bg-[var(--text-muted)] h-full rounded-full" style={{ width: `${Math.min((ab.variantA?.openRate || 0) * 100, 100)}%` }} />
                  </div>
                </div>
              </div>

              {/* ── Variant B Card ── */}
              <div className={`bg-[var(--surface)] border rounded-[var(--radius-card)] px-4 py-3.5 space-y-5 transition-colors duration-100 ${
                ab.declaredWinner === 'B' || ab.significance?.winner === 'B'
                  ? 'border-transparent ring-2 ring-transparent bg-[var(--surface-hover)]'
                  : 'border-[var(--border)]'
              }`}>
                <div className="flex items-start justify-between">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-lg bg-[var(--surface-hover)] text-text-main font-semibold text-caption flex items-center justify-center">
                        B
                      </span>
                      <h4 className="text-body-lg font-semibold text-text-main">Variant B (Test Variation)</h4>
                      {(ab.declaredWinner === 'B' || (!ab.declaredWinner && ab.significance?.winner === 'B')) && (
                        <span className="text-caption font-medium px-2 py-0.5 rounded-full bg-[var(--surface-hover)] text-[var(--text-main)] border border-transparent">
                          Winner
                        </span>
                      )}
                    </div>
                    <p className="text-caption text-text-muted font-medium truncate max-w-sm">
                      Subject: <span className="text-text-main font-semibold">{ab.variantB?.subject || 'Variant B Subject'}</span>
                    </p>
                  </div>
                </div>

                {/* Key Metrics Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div className="bg-[var(--bg)] border border-[var(--border)] px-3 py-2.5 rounded-[var(--radius-control)]">
                    <div className="text-caption font-medium text-text-muted">Delivered</div>
                    <div className="text-title font-semibold tabular-nums text-text-main">{ab.variantB?.delivered?.toLocaleString() || 0}</div>
                  </div>
                  <div className="bg-[var(--bg)] border border-[var(--border)] px-3 py-2.5 rounded-[var(--radius-control)]">
                    <div className="text-caption font-medium text-text-muted">Open Rate</div>
                    <div className="text-title font-semibold tabular-nums text-[var(--ds-success)]">{pct(ab.variantB?.openRate)}</div>
                    <div className="text-caption text-text-muted">{ab.variantB?.uniqueOpens || 0} opens</div>
                  </div>
                  <div className="bg-[var(--bg)] border border-[var(--border)] px-3 py-2.5 rounded-[var(--radius-control)]">
                    <div className="text-caption font-medium text-text-muted">Click Rate</div>
                    <div className="text-title font-semibold tabular-nums text-text-main">{pct(ab.variantB?.clickRate)}</div>
                    <div className="text-caption text-text-muted">{ab.variantB?.uniqueClicks || 0} clicks</div>
                  </div>
                </div>

                {/* Progress Visualizer */}
                <div className="space-y-2 pt-2 border-t border-[var(--border)]">
                  <div className="flex justify-between text-caption text-text-muted font-semibold">
                    <span>Open Conversion</span>
                    <span className="text-text-main">{pct(ab.variantB?.openRate)}</span>
                  </div>
                  <div className="w-full bg-surface-hover rounded-full h-1.5 overflow-hidden">
                    <div className="bg-[var(--surface-hover)] h-full rounded-full" style={{ width: `${Math.min((ab.variantB?.openRate || 0) * 100, 100)}%` }} />
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── OVERALL DASHBOARD KPI STAT CARDS ── */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {/* Total Delivered */}
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] px-4 py-3.5 space-y-1">
            <span className="text-caption font-medium text-text-muted">Delivered (estimate)</span>
            <div className="text-page font-semibold text-text-main tabular-nums">{m.delivered.toLocaleString()}</div>
            <div className="text-caption text-text-muted flex items-center gap-1">
              Sent minus bounced — Gmail does not confirm delivery. Out of <span className="font-semibold text-text-main">{m.sent.toLocaleString()}</span> total sent
            </div>
          </div>

          {/* Open Rate */}
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] px-4 py-3.5 space-y-1">
            <span className="text-caption font-medium text-text-muted">Open Rate</span>
            <div className="text-page font-semibold text-text-main tabular-nums">{pct(m.openRate)}</div>
            <div className="text-caption text-text-muted flex items-center gap-1">
              <span className="font-semibold text-text-main">{m.uniqueOpens.toLocaleString()}</span> unique opens ({m.totalOpens.toLocaleString()} total)
            </div>
          </div>

          {/* Click Rate */}
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] px-4 py-3.5 space-y-1">
            <span className="text-caption font-medium text-text-muted">Click Rate</span>
            <div className="text-page font-semibold text-text-main tabular-nums">{pct(m.clickRate)}</div>
            <div className="text-caption text-text-muted flex items-center gap-1">
              <span className="font-semibold text-text-main">{m.uniqueClicks.toLocaleString()}</span> unique clicks ({m.totalClicks.toLocaleString()} total)
            </div>
          </div>

          {/* Unsubscribes / Bounces */}
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] px-4 py-3.5 space-y-1">
            <span className="text-caption font-medium text-text-muted">Unsubscribes</span>
            <div className="text-page font-semibold text-text-main tabular-nums">{m.unsubscribes.toLocaleString()}</div>
            <div className="text-caption text-text-muted flex items-center gap-1">
              Bounces: <span className="font-semibold text-text-main">{(m.hardBounces ?? m.bouncesHard ?? 0) + (m.softBounces ?? m.bouncesSoft ?? 0)}</span>
              {' · '}Replied: <span className="font-semibold text-text-main">{m.replied ?? 0}</span>
              {' · '}Complaints: not reported by Gmail
            </div>
          </div>
        </div>

        {/* ── Engagement Funnel Panel ── */}
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] px-4 py-3.5 space-y-5">
          <h3 className="text-body-lg font-semibold text-text-main">
            Engagement funnel
          </h3>

          <div className="space-y-4">
            {/* Delivery Progress Bar */}
            <div>
              <div className="flex justify-between text-caption font-semibold mb-1.5">
                <span className="text-text-muted">Delivered estimate (sent − bounced)</span>
                <span className="text-text-main">{m.sent > 0 ? pct(m.delivered / m.sent) : '0.0%'}</span>
              </div>
              <div className="w-full bg-surface-hover rounded-full h-1.5 overflow-hidden">
                <div 
                  className="bg-[var(--text-muted)] h-full rounded-full transition-[width] duration-300" 
                  style={{ width: m.sent > 0 ? `${(m.delivered / m.sent) * 100}%` : '0%' }}
                />
              </div>
            </div>

            {/* Open Rate Progress Bar */}
            <div>
              <div className="flex justify-between text-caption font-semibold mb-1.5">
                <span className="text-text-muted">Open Rate</span>
                <span className="text-text-main">{pct(m.openRate)}</span>
              </div>
              <div className="w-full bg-surface-hover rounded-full h-1.5 overflow-hidden">
                <div 
                  className="bg-[var(--text-muted)] h-full rounded-full transition-[width] duration-300" 
                  style={{ width: `${Math.min(m.openRate * 100, 100)}%` }}
                />
              </div>
            </div>

            {/* Click-to-Open Progress Bar */}
            <div>
              <div className="flex justify-between text-caption font-semibold mb-1.5">
                <span className="text-text-muted">Click-To-Open (CTOR)</span>
                <span className="text-text-main">{pct(m.clickToOpenRate)}</span>
              </div>
              <div className="w-full bg-surface-hover rounded-full h-1.5 overflow-hidden">
                <div 
                  className="bg-[var(--text-muted)] h-full rounded-full transition-[width] duration-300" 
                  style={{ width: `${Math.min(m.clickToOpenRate * 100, 100)}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* ── Multi-Step Follow-Up Sequence & Response Tracker ── */}
        {sequenceOverview && sequenceOverview.steps.length > 1 && (
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] px-4 py-3.5 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2 border-b border-[var(--border)] pb-4">
              <div>
                <h3 className="text-body-lg font-semibold text-text-main">
                  Sequence steps & non-responders
                </h3>
                <p className="text-caption text-text-muted mt-0.5">
                  Automated drip progression: halts next steps on reply, and delivers follow-ups only to non-responders.
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-full text-caption font-semibold bg-[var(--surface)] text-text-muted border border-[var(--border)]">
                {sequenceOverview.steps.length}-Step Active Sequence
              </span>
            </div>

            {/* Sequence Summary Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="px-3 py-2.5 rounded-[var(--radius-control)] bg-[var(--surface-hover)] border border-[var(--border)] space-y-1">
                <span className="text-caption font-medium text-text-muted">Total Enrolled</span>
                <div className="text-title font-semibold tabular-nums text-text-main">{sequenceOverview.totalEnrolled}</div>
                <div className="text-caption text-text-muted">All contacts targeted</div>
              </div>

              <div className="px-3 py-2.5 rounded-[var(--radius-control)] bg-[var(--surface-hover)] border border-[var(--border)] space-y-1">
                <span className="text-caption font-medium text-text-muted">Active in Sequence</span>
                <div className="text-title font-semibold tabular-nums text-[var(--text-main)]">{sequenceOverview.activeInSequence}</div>
                <div className="text-caption text-text-muted">Awaiting replies or next step</div>
              </div>

              <div className="px-3 py-2.5 rounded-[var(--radius-control)] bg-[var(--ds-success-bg)] border border-transparent space-y-1">
                <span className="text-caption font-medium text-[var(--ds-success)]">Stopped on Reply</span>
                <div className="text-title font-semibold tabular-nums text-[var(--ds-success)]">{sequenceOverview.stoppedOnReply}</div>
                <div className="text-caption text-[var(--ds-success)]">Replied & safely exited</div>
              </div>

              <div className="px-3 py-2.5 rounded-[var(--radius-control)] bg-[var(--surface-hover)] border border-[var(--border)] space-y-1">
                <span className="text-caption font-medium text-text-muted">Completed All Steps</span>
                <div className="text-title font-semibold tabular-nums text-text-main">{sequenceOverview.completedSequence}</div>
                <div className="text-caption text-text-muted">Finished cadence</div>
              </div>
            </div>

            {/* Step-by-Step Cadence Funnel */}
            <div className="space-y-3">
              <h4 className="text-body-lg font-semibold text-text-main">
                Step-by-Step Delivery & Response Funnel
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {sequenceOverview.steps.map((st: any, idx: number) => (
                  <div
                    key={st.stepNumber}
                    className="px-4 py-3.5 rounded-[var(--radius-card)] bg-surface border border-[var(--border)] space-y-3"
                  >
                    <div className="flex items-center justify-between border-b border-[var(--border)] pb-2">
                      <span className="w-6 h-6 rounded-full bg-[var(--surface-hover)] text-[var(--text-main)] font-semibold text-caption flex items-center justify-center">
                        {st.stepNumber}
                      </span>
                      <span className="text-caption text-text-muted font-medium">
                        {idx === 0 ? 'Initial Send' : `+${st.delayDays}d delay`}
                      </span>
                    </div>

                    <div className="font-semibold text-caption text-text-main line-clamp-1" title={st.subject}>
                      {st.subject}
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center text-caption pt-1 border-t border-[var(--border)]">
                      <div>
                        <div className="text-caption text-text-muted">Sent</div>
                        <div className="font-semibold text-text-main">{st.sentCount}</div>
                      </div>
                      <div>
                        <div className="text-caption text-text-muted">Opens</div>
                        <div className="font-semibold text-[var(--ds-success)]">{st.openedCount}</div>
                      </div>
                      <div>
                        <div className="text-caption text-text-muted">Clicks</div>
                        <div className="font-semibold text-text-main">{st.clickedCount}</div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Non-Responders Cadence Queue */}
            {sequenceOverview.nonResponders && sequenceOverview.nonResponders.length > 0 && (
              <div className="space-y-3 pt-4 border-t border-[var(--border)]">
                <div className="flex items-center justify-between">
                  <h4 className="text-body-lg font-semibold text-text-main">
                    Non-Responder Cadence Queue ({sequenceOverview.nonResponders.length})
                  </h4>
                  <span className="text-caption text-text-muted">
                    Contacts who have not replied yet
                  </span>
                </div>

                <div className="rounded-[var(--radius-control)] border border-[var(--border)] overflow-hidden">
                  <table className="w-full text-left">
                    <thead className="sticky top-0 z-10 bg-[var(--ds-app)] text-[var(--sidebar-text-muted)]">
                      <tr>
                        <th className="px-3 pl-4 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap">Contact</th>
                        <th className="px-3 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap">Email</th>
                        <th className="px-3 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap">Current Step</th>
                        <th className="px-3 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap">Days Since Last Touch</th>
                        <th className="px-3 pr-4 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sequenceOverview.nonResponders.slice(0, 10).map((nr: any) => (
                        <tr key={nr.contactId} className="border-b border-[color-mix(in_srgb,var(--border)_55%,transparent)] hover:bg-[var(--surface-hover)] transition-colors duration-100">
                          <td className="px-3 pl-4 py-2.5 text-body align-middle font-medium text-text-main">{nr.name}</td>
                          <td className="px-3 py-2.5 text-body align-middle text-text-muted">{nr.email}</td>
                          <td className="px-3 py-2.5 text-body align-middle">
                            <span className="px-2 py-0.5 rounded text-caption font-semibold bg-[var(--surface-hover)] text-[var(--text-main)] border border-transparent">
                              Step {nr.currentStep} of {sequenceOverview.steps.length}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-body align-middle text-text-muted">
                            {nr.daysSinceLastTouch === 0 ? 'Today' : `${nr.daysSinceLastTouch} day${nr.daysSinceLastTouch !== 1 ? 's' : ''} ago`}
                          </td>
                          <td className="px-3 pr-4 py-2.5 text-body align-middle text-right">
                            <Button
                              onClick={() => markReplyMutation.mutate(nr.contactId)}
                              disabled={markReplyMutation.isPending}
                              className="px-2.5 py-1 rounded-lg bg-[var(--ds-success-bg)] hover:bg-[var(--ds-success-bg)] text-[var(--ds-success)] border border-transparent text-caption font-semibold transition-colors duration-100"
                              title="Mark as replied to stop future sequence follow-ups"
                            >
                              Mark Replied
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── Recipient Activity Log with Variant Filter ── */}
        {recipientActivity.length > 0 && (
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between flex-wrap gap-3">
              <span className="text-body-lg font-semibold text-text-main">
                Recipients
              </span>

              {isAbTest && (
                <div className="flex items-center gap-1 bg-[var(--surface-hover)] p-1 rounded-[var(--radius-control)] text-caption">
                  {[
                    { id: 'ALL', label: 'All Recipients' },
                    { id: 'A', label: 'Variant A' },
                    { id: 'B', label: 'Variant B' },
                    ...(ab.heldCount > 0 ? [{ id: 'HOLD', label: 'Held in Reserve' }] : []),
                  ].map(f => (
                    <Button
                      key={f.id}
                      onClick={() => setRecipientVariantFilter(f.id as any)}
                      className={`px-3 py-1 rounded-lg text-caption font-semibold transition-colors duration-100 ${
                        recipientVariantFilter === f.id
                          ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)]'
                          : 'text-text-muted hover:text-text-main'
                      }`}
                    >
                      {f.label}
                    </Button>
                  ))}
                </div>
              )}
            </div>

            <table className="w-full text-left">
              <thead className="sticky top-0 z-10 bg-[var(--ds-app)] text-[var(--sidebar-text-muted)]">
                <tr>
                  <th className="px-3 pl-4 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap">Recipient ID</th>
                  {isAbTest && <th className="px-3 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap">Variant</th>}
                  <th className="px-3 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap">Status</th>
                  <th className="px-3 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap">Opened</th>
                  <th className="px-3 pr-4 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap">Clicked</th>
                </tr>
              </thead>
              <tbody>
                {pagedRecipients.rows.map((r: any) => (
                  <tr key={r.id} className="border-b border-[color-mix(in_srgb,var(--border)_55%,transparent)] text-body hover:bg-[var(--surface-hover)] transition-colors duration-100">
                    <td className="px-3 pl-4 py-2.5 align-middle font-mono text-caption text-text-muted">{r.contactId.slice(0, 16)}...</td>
                    {isAbTest && (
                      <td className="px-3 py-2.5 align-middle">
                        {r.status === 'HOLD' ? (
                          <span className="px-2 py-0.5 rounded text-caption font-semibold bg-surface-hover text-text-muted border border-[var(--border)]">
                            HELD
                          </span>
                        ) : (
                          <span className={`px-2 py-0.5 rounded text-caption font-semibold ${
                            r.variant === 'B' ? 'bg-[var(--surface-hover)] text-[var(--text-main)] border border-transparent' : 'bg-[var(--surface-hover)] text-[var(--text-main)] border border-transparent'
                          }`}>
                            Variant {r.variant || 'A'}
                          </span>
                        )}
                      </td>
                    )}
                    <td className="px-3 py-2.5 align-middle">
                      <span className={`px-2 py-0.5 rounded text-caption font-semibold ${
                        r.status === 'SENT' ? 'text-[var(--ds-success)] bg-[var(--ds-success-bg)]' : 'text-text-muted bg-surface-hover'
                      }`}>
                        {r.status}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 align-middle">
                      {r.opened ? (
                        <span className="text-[var(--ds-success)] text-caption font-semibold">
                          Opened
                        </span>
                      ) : (
                        <span className="text-text-muted text-caption">—</span>
                      )}
                    </td>
                    <td className="px-3 pr-4 py-2.5 align-middle">
                      {r.clicked ? (
                        <span className="text-text-main text-caption font-semibold">
                          Clicked
                        </span>
                      ) : (
                        <span className="text-text-muted text-caption">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {pagedRecipients.totalPages > 1 && (
              <div className="px-4 py-3 border-t border-[var(--border)] flex items-center justify-between">
                <span className="text-caption text-text-muted">
                  Showing {pagedRecipients.from}–{pagedRecipients.to} of {pagedRecipients.totalItems} recipients
                </span>
                <Pagination page={pagedRecipients.page} totalPages={pagedRecipients.totalPages} onPageChange={setRecipientPage} label="Recipient pages" />
              </div>
            )}
          </div>
        )}

        {/* ── Sent Campaigns Overview Table Container ── */}
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between">
            <span className="text-body-lg font-semibold text-text-main">
              All Sent Campaigns
            </span>
            <span className="text-caption text-text-muted font-medium">
              {pagedSent.totalItems === 0
                ? '0 Sent Campaigns'
                : `Showing ${pagedSent.from}–${pagedSent.to} of ${pagedSent.totalItems} Sent Campaigns`}
            </span>
          </div>

          <table className="w-full text-left">
            <thead className="sticky top-0 z-10 bg-[var(--ds-app)] text-[var(--sidebar-text-muted)]">
              <tr>
                <th className="px-3 pl-4 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap">Campaign</th>
                <th className="px-3 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap">Type</th>
                <th className="px-3 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap text-right">Delivered est.</th>
                <th className="px-3 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap text-right">Unique Opens</th>
                <th className="px-3 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap text-right">Open Rate</th>
                <th className="px-3 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap text-right">Click Rate</th>
                <th className="px-3 pr-4 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {pagedSent.rows.map((c: any) => {
                const isSelected = c.id === activeCampaignId;
                const delivered = isSelected ? m.delivered : (c.stats?.delivered ?? 0); // estimate: sent − bounced, never recipient total
                const uniqueOpens = isSelected ? m.uniqueOpens : (c.stats?.uniqueOpens ?? 0);
                const openRate = isSelected ? m.openRate : (c.stats?.openRate ?? 0);
                const clickRate = isSelected ? m.clickRate : (c.stats?.clickRate ?? 0);
                const hasAb = c.abTestConfig?.enabled;

                return (
                  <tr 
                    key={c.id} 
                    onClick={() => setSearchParams({ campaign: c.id })}
                    className={`border-b border-[color-mix(in_srgb,var(--border)_55%,transparent)] text-body transition-colors duration-100 cursor-pointer ${isSelected ? 'bg-[var(--surface-hover)]' : 'hover:bg-[var(--surface-hover)]'}`}
                  >
                    <td className="px-3 pl-4 py-2.5 align-middle font-semibold text-text-main">{c.name}</td>
                    <td className="px-3 py-2.5 align-middle">
                      {hasAb ? (
                        <span className="px-2 py-0.5 rounded text-caption font-semibold bg-[var(--surface-hover)] text-[var(--text-main)] border border-transparent">
                          A/B split
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded text-caption font-semibold bg-surface-hover text-text-muted">
                          Broadcast
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 align-middle text-text-muted text-right tabular-nums">{delivered.toLocaleString()}</td>
                    <td className="px-3 py-2.5 align-middle text-text-muted text-right tabular-nums">{uniqueOpens.toLocaleString()}</td>
                    <td className="px-3 py-2.5 align-middle font-semibold text-[var(--ds-success)] text-right tabular-nums">{pct(openRate)}</td>
                    <td className="px-3 py-2.5 align-middle font-semibold text-text-main text-right tabular-nums">{pct(clickRate)}</td>
                    <td className="px-3 pr-4 py-2.5 align-middle text-right">
                      <Button 
                        onClick={() => setSearchParams({ campaign: c.id })}
                        
                      >
                        View Report
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div></div>
      </>
      )}

      {/* ── WINNER SELECTION CONFIRMATION MODAL ── */}
      {showWinnerConfirmModal && (
        <div className="fixed inset-0 bg-[var(--ds-overlay)] z-50 flex items-center justify-center p-4">
          <div className="bg-surface border border-[var(--border)] rounded-[var(--radius-modal)] w-full max-w-md p-4 space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <div className="flex items-center gap-2">
                <h3 className="text-body-lg font-semibold text-text-main">
                  Declare Variant {selectedWinnerVariant} as Winner?
                </h3>
              </div>
              <Button onClick={() => setShowWinnerConfirmModal(false)} iconOnly aria-label="Close" title="Close" icon={<X className="w-4 h-4" aria-hidden />} />
            </div>

            <p className="text-body text-text-muted">
              Variant {selectedWinnerVariant} will be marked as the winning email.
              {ab?.heldCount > 0 ? (
                <> The <strong>{ab.heldCount} contacts held in reserve</strong> will immediately be sent Variant {selectedWinnerVariant}.</>
              ) : (
                ' This will finalize the test metrics.'
              )}
            </p>

            <div className="flex justify-end gap-2 pt-2">
              <Button onClick={() => setShowWinnerConfirmModal(false)} >
                Cancel
              </Button>
              <Button
                onClick={() => selectWinnerMutation.mutate(selectedWinnerVariant)}
                disabled={selectWinnerMutation.isPending}
                variant="primary"
              >
                {selectWinnerMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                Confirm & Rollout Winner
              </Button>
            </div>
          </div>
        </div>
      )}

      {pagedSent.totalPages > 1 && (
        <div className="flex items-center justify-between px-4 py-3">
          <span className="text-caption text-[var(--text-muted)]">Showing {pagedSent.from}–{pagedSent.to} of {pagedSent.totalItems} sent campaigns</span>
          <Pagination page={pagedSent.page} totalPages={pagedSent.totalPages} onPageChange={setSentPage} label="Sent campaign pages" />
        </div>
      )}
    </PageFrame>
  );
}
