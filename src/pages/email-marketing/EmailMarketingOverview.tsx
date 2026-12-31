/**
 * Email Marketing home / overview (added 2026-11-07, agent/email-marketing-ux).
 * Route: /email-marketing (index) — it used to redirect straight to /campaigns,
 * so the section opened on a table with no health, no recent performance, and
 * no next steps. This page is the landing: setup health, last-30-days
 * performance, recent campaigns, and quick actions. All data comes from
 * existing endpoints (campaigns, channel connections, business profile) —
 * no new API work.
 */
import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Mail, Users, AlertTriangle, ArrowRight, Plus,
} from '../../components/shared/icons';
import { apiClient } from '../../lib/apiClient';
import { getProfile, listDrafts } from '../../lib/createWithAiApi';
import { draftSummary } from '../../components/email-marketing/draftSummary';
import { PageFrame } from '../../components/shared/PageFrame';
import { Button } from '../../components/shared/Button';
import { Tag } from '../../components/shared/panels';

interface CampaignLike {
  id: string;
  name: string;
  subject: string;
  status: string;
  sentAtUtc?: string | null;
  createdAt: string;
  stats?: { sent?: number; delivered?: number; uniqueOpens?: number; uniqueClicks?: number };
  _count?: { recipients?: number };
}

export default function EmailMarketingOverview() {
  const navigate = useNavigate();

  const { data: campaigns = [], isLoading: campaignsLoading } = useQuery({
    queryKey: ['email-marketing', 'campaigns'],
    queryFn: () => apiClient.get('/email-marketing/campaigns').then((r) => r.data as CampaignLike[]),
  });
  const { data: connections = [] } = useQuery({
    queryKey: ['channels', 'connections'],
    queryFn: () => apiClient.get('/channels/connections').then((r) => r.data as any[]),
  });
  const { data: profileData } = useQuery({
    queryKey: ['create-with-ai', 'profile'],
    queryFn: getProfile,
  });
  // Flow improvements (2026-11-08): unfinished AI drafts, so the next step
  // can point back at one instead of always starting a new campaign.
  const { data: draftsData } = useQuery({
    queryKey: ['create-with-ai', 'drafts'],
    queryFn: listDrafts,
  });

  const gmailConnected = connections.some((c: any) => c.provider === 'gmail' && c.isActive);
  const profileComplete = !!profileData?.profile && (profileData?.missingRequired?.length ?? 0) === 0;

  const sentCampaigns = useMemo(
    () => campaigns.filter((c) => c.status === 'SENT' || c.status === 'SENDING'),
    [campaigns],
  );

  const recentCampaigns = useMemo(
    () => [...campaigns].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)).slice(0, 3),
    [campaigns],
  );

  // Unfinished AI drafts, most recently edited first (the list API already
  // orders by updatedAt desc). Continuing one is the path to a first campaign.
  const unfinishedDraft = (draftsData?.drafts ?? []).find((d) => d.status !== 'scheduled' && d.status !== 'canceled');

  // First incomplete setup item, in plain words.
  const nextStep = !gmailConnected
    ? { text: 'Connect your Gmail mailbox so campaigns can send.', cta: 'Connect a mailbox', to: '/settings?tab=outreach' }
    : !profileComplete
      ? { text: 'Finish your Business Profile so the AI writes in your voice.', cta: 'Finish profile', to: '/email-marketing/profile' }
      : unfinishedDraft
        ? { text: `Continue your draft: ${draftSummary(unfinishedDraft)}`, cta: 'Continue draft', to: '/email-marketing/create-with-ai' }
        : sentCampaigns.length === 0
          ? { text: 'Send your first campaign to see performance here.', cta: 'Create a campaign', to: '/email-marketing/campaigns/new' }
          : null;

  // Setup health shows ONLY when something needs attention — when everything
  // is fine, there is nothing to show (simplified 2026-11-08: the old page
  // showed three health cards + four KPI cards that duplicated Analytics).
  // Rollout (2026-12-31): the next-step banner already covers the first
  // incomplete item — attention lists only the rest, never a duplicate
  // Gmail/profile banner under it.
  const attention = [
    !gmailConnected && nextStep?.cta !== 'Connect a mailbox' ? { text: 'Gmail is not connected — campaigns cannot send yet.', cta: 'Connect a mailbox', to: '/settings?tab=outreach' } : null,
    !profileComplete && nextStep?.cta !== 'Finish profile' ? { text: 'Your Business Profile is incomplete — the AI writes better with it done.', cta: 'Finish profile', to: '/email-marketing/profile' } : null,
  ].filter(Boolean) as { text: string; cta: string; to: string }[];

  return (
    <PageFrame
      title="Overview"
      count={`${campaigns.length} campaigns · ${sentCampaigns.length} sent`}
      mainAction={<Button variant="primary" icon={<Plus className="w-4 h-4" aria-hidden />} onClick={() => navigate('/email-marketing/campaigns/new')}>Create campaign</Button>}
      menuGroups={[{ label: 'Create', items: [
        { id: 'sequence', label: 'Sequence', onSelect: () => navigate('/email-marketing/campaigns/new?type=drip') },
        { id: 'template', label: 'From template', onSelect: () => navigate('/email-marketing/templates') },
        { id: 'ai', label: 'Create with AI', onSelect: () => navigate('/email-marketing/create-with-ai') },
      ]}]}
    >
      <div className="flex-1 overflow-auto w-full bg-bg px-6 py-6 space-y-6 relative z-10">
        {/* Next step — the one thing to do next */}
        {nextStep && (
          <div className="flex items-center justify-between gap-4 px-4 py-3 bg-[var(--surface-hover)] border border-transparent rounded-xl">
            <div className="flex items-center gap-3">
              <Mail className="w-4 h-4 shrink-0" />
              <span className="text-body font-medium text-text-main">{nextStep.text}</span>
            </div>
            <Button
              onClick={() => navigate(nextStep.to)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--ds-button-bg)] hover:bg-[var(--ds-button-hover)] text-[var(--ds-button-text)] rounded-lg text-xs font-semibold shrink-0 transition-colors"
            >
              {nextStep.cta} <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          </div>
        )}

        {/* Needs attention — only when something is actually incomplete. */}
        {attention.map((a) => (
          <div key={a.text} className="flex items-center justify-between gap-4 px-4 py-3 bg-[var(--ds-warning-bg)] border border-transparent rounded-xl">
            <div className="flex items-center gap-3">
              <AlertTriangle className="w-4 h-4 text-[var(--ds-warning)] shrink-0" />
              <span className="text-body font-medium text-text-main">{a.text}</span>
            </div>
            <Button
              onClick={() => navigate(a.to)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--ds-warning-bg)] hover:bg-[var(--ds-warning-bg)] text-[var(--ds-warning)] rounded-lg text-xs font-semibold shrink-0 transition-colors"
            >
              {a.cta} <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          </div>
        ))}

        {/* Quick actions + Recent campaigns */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4">
            <h2 className="text-body font-medium text-[var(--ds-text-secondary)] mb-3">Quick actions</h2>
            <div className="space-y-2">
              {[
                { label: 'New campaign', desc: 'One email to your audience', icon: Mail, to: '/email-marketing/campaigns/new' },
                { label: 'Create with AI', desc: 'Interview-driven campaign, written for you', icon: Mail, to: '/email-marketing/create-with-ai' },
                { label: 'Manage audience', desc: 'Lists, segments, and suppression', icon: Users, to: '/email-marketing/audience' },
              ].map((a) => (
                <Button
                  key={a.label}
                  onClick={() => navigate(a.to)}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-surface-hover transition-colors text-left"
                >
                  <a.icon className="w-4 h-4 text-[var(--text-main)] shrink-0" />
                  <span className="flex-1 min-w-0">
                    <span className="block text-body font-semibold text-text-main">{a.label}</span>
                    <span className="block text-caption text-text-muted truncate">{a.desc}</span>
                  </span>
                  <ArrowRight className="w-4 h-4 text-text-muted shrink-0" />
                </Button>
              ))}
            </div>
          </div>

          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4">
            <h2 className="text-body font-medium text-[var(--ds-text-secondary)] mb-3">Recent campaigns</h2>
            {campaignsLoading ? (
              <p className="text-body text-text-muted">Loading…</p>
            ) : recentCampaigns.length === 0 ? (
              <div className="text-center py-6">
                <Mail className="w-8 h-8 text-text-muted mx-auto mb-2" />
                <p className="text-body font-semibold text-text-main">No campaigns yet</p>
                <p className="text-caption text-text-muted mt-1 mb-4">Your first campaign will show up here.</p>
                <Button
                  onClick={() => navigate('/email-marketing/campaigns/new')}
                  className="px-4 py-2 bg-[var(--ds-button-bg)] hover:bg-[var(--ds-button-hover)] text-[var(--ds-button-text)] rounded-lg text-xs font-semibold transition-colors"
                >
                  Create your first campaign
                </Button>
              </div>
            ) : (
              <div className="space-y-2">
                {recentCampaigns.map((c) => (
                  <Button
                    key={c.id}
                    onClick={() => navigate(`/email-marketing/campaigns/${c.id}`)}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-surface-hover transition-colors text-left"
                  >
                    <span className="flex-1 min-w-0">
                      <span className="block text-body font-semibold text-text-main truncate">{c.name}</span>
                      <span className="block text-caption text-text-muted truncate">{c.subject || '(No subject)'}</span>
                    </span>
                    <Tag>{c.status.charAt(0) + c.status.slice(1).toLowerCase()}</Tag>
                  </Button>
                ))}
                <Button
                  onClick={() => navigate('/email-marketing/campaigns')}
                  className="flex items-center gap-1.5 text-caption font-semibold text-[var(--text-main)] hover:underline px-3 pt-1"
                >
                  View all campaigns <ArrowRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </PageFrame>
  );
}
