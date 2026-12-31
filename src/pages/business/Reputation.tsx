/**
 * Reputation Management — Stone AIO
 *
 * v1-lite:
 * 1. Review request campaigns (send SMS/email to contacts)
 * 2. Reviews dashboard (aggregated Google + Facebook reviews)
 * 3. Respond to reviews inline
 * 4. Embed widget snippet generator
 *
 * API layer:
 *   GET  /business/reputation/reviews
 *   GET  /business/reputation/stats
 *   POST /business/reputation/request
 *   POST /business/reputation/reviews/:id/reply
 */

import React, { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { motion, AnimatePresence } from 'motion/react';
import {
  Star, Send, MessageSquare, ThumbsUp, Globe, Mail, Phone,
  RefreshCw, Plus, Search, Filter, ChevronDown,
  TrendingUp, AlertCircle, ExternalLink, User, X
} from '../../components/shared/icons';
import { apiClient } from '../../lib/apiClient';
import { useToast } from '../../components/ui/Toast';
import { SlideOverPanel } from '../../components/ui/SlideOverPanel';
import { Button } from '../../components/shared/Button';
import { SearchInput, SelectField } from '../../components/shared/fields';

// ─── Types ────────────────────────────────────────────────────────────────────

interface Review {
  id: string;
  platform: 'google' | 'facebook' | 'manual';
  authorName: string;
  authorAvatar?: string;
  rating: number;        // 1–5
  body: string;
  date: string;          // ISO
  reply?: string;
  replyAt?: string;
  url?: string;
}

interface ReputationStats {
  avgRating: number;
  totalReviews: number;
  googleAvg?: number;
  facebookAvg?: number;
  distribution: { stars: number; count: number }[];
  recentTrend: 'up' | 'down' | 'flat';
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function StarRow({ rating, size = 4 }: { rating: number; size?: number }) {
  const cls = size <= 3 ? 'w-3.5 h-3.5' : 'w-4 h-4';
  return (
    <div className="flex items-center gap-0.5" aria-label={`${rating} of 5 stars`}>
      {[1, 2, 3, 4, 5].map(s => (
        <Star
          key={s}
          aria-hidden
          className={`${cls} ${s <= Math.round(rating) ? 'text-[var(--ds-warning)] fill-[var(--ds-warning)]' : 'text-[var(--border)]'}`}
        />
      ))}
    </div>
  );
}

function PlatformBadge({ platform }: { platform: string }) {
  const label = platform === 'google' ? 'Google' : platform === 'facebook' ? 'Facebook' : 'Manual';
  return (
    <span className="inline-flex items-center h-6 px-2.5 rounded-full text-caption font-medium bg-[var(--ds-raised)] text-text-muted">
      {label}
    </span>
  );
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function ReputationPage() {
  const { toast } = useToast();
  const qc = useQueryClient();

  const [filterRating, setFilterRating] = useState<number | null>(null);
  const [filterPlatform, setFilterPlatform] = useState<string>('all');
  const [filterReplied, setFilterReplied] = useState<'all' | 'replied' | 'pending'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [replyTarget, setReplyTarget] = useState<Review | null>(null);
  const [replyText, setReplyText] = useState('');
  const [activeTab, setActiveTab] = useState<'reviews' | 'request' | 'widget'>('reviews');

  // Request campaign form
  const [reqForm, setReqForm] = useState({
    channel: 'email' as 'sms' | 'email',
    message: "Hi {first_name}! We'd love to hear about your experience with us. Would you mind leaving us a quick review? {review_link}",
    segmentFilter: 'recent_customers',
    estimatedCount: 0,
  });

  // ── Queries ─────────────────────────────────────────────────────────────────

  const { data: stats, isLoading: statsLoading, isError: statsError } = useQuery<ReputationStats>({
    queryKey: ['reputation', 'stats'],
    // No fallback: the endpoints do not exist yet, and inventing a 4.3★
    // average would present fake reputation to the business. When the
    // query fails, stats stays undefined and the page shows the honest
    // "no review source connected" state below.
    queryFn: async () => {
      const { data } = await apiClient.get('/business/reputation/stats');
      return data;
    },
    staleTime: 60000,
  });

  const { data: reviews = [], isLoading: reviewsLoading, refetch } = useQuery<Review[]>({
    queryKey: ['reputation', 'reviews'],
    queryFn: async () => {
      try {
        const { data } = await apiClient.get('/business/reputation/reviews');
        return data || [];
      } catch {
        return [];
      }
    },
    staleTime: 30000,
  });

  // ── Mutations ────────────────────────────────────────────────────────────────

  const replyMutation = useMutation({
    mutationFn: async ({ id, reply }: { id: string; reply: string }) => {
      const { data } = await apiClient.post(`/business/reputation/reviews/${id}/reply`, { reply });
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['reputation', 'reviews'] });
      toast('success', 'Reply posted', 'Your response has been submitted.');
      setReplyTarget(null);
      setReplyText('');
    },
    onError: (err: any) => toast('error', 'Reply failed', err?.response?.data?.error || err?.message),
  });

  const requestMutation = useMutation({
    mutationFn: async (payload: any) => {
      const { data } = await apiClient.post('/business/reputation/request', payload);
      return data;
    },
    onSuccess: (data) => {
      toast('success', 'Review request sent', `Sent to ${data?.sent || 0} contacts.`);
      setActiveTab('reviews');
    },
    onError: (err: any) => toast('error', 'Send failed', err?.response?.data?.error || err?.message),
  });

  // ── Filtered reviews ──────────────────────────────────────────────────────

  const filteredReviews = useMemo(() => {
    return reviews.filter(r => {
      if (filterRating && r.rating !== filterRating) return false;
      if (filterPlatform !== 'all' && r.platform !== filterPlatform) return false;
      if (filterReplied === 'replied' && !r.reply) return false;
      if (filterReplied === 'pending' && r.reply) return false;
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        return r.authorName.toLowerCase().includes(q) || r.body.toLowerCase().includes(q);
      }
      return true;
    });
  }, [reviews, filterRating, filterPlatform, filterReplied, searchQuery]);

  const pendingReplies = reviews.filter(r => !r.reply).length;
  const avgRating = stats?.avgRating ?? 0;

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-col h-full w-full relative overflow-hidden">
      {/* PageFrame header */}
      <div className="h-[var(--ds-topbar-h)] px-4 border-b border-[var(--border)] bg-[var(--topbar-bg)] flex items-center gap-2 shrink-0 relative z-20">
        <h1 className="font-display text-[17px] font-semibold text-text-main whitespace-nowrap">Reputation</h1>
        <span className="text-caption text-text-muted tabular-nums whitespace-nowrap">· {reviews.length} {reviews.length === 1 ? 'review' : 'reviews'}</span>
        <div className="flex-1" />
        <div className="flex items-center gap-2">
          <Button iconOnly aria-label="Refresh" title="Refresh" icon={<RefreshCw className={`w-4 h-4 ${reviewsLoading ? 'animate-spin' : ''}`} aria-hidden />} onClick={() => refetch()} />
          <Button variant="primary" icon={<Send className="w-4 h-4" aria-hidden />} onClick={() => setActiveTab('request')}>Request reviews</Button>
        </div>
      </div>

      {/* ── No review source connected ── */}
      {!statsLoading && statsError && (
        <div className="mx-4 mt-4 rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-body text-text-muted shrink-0 max-w-[1600px] w-[calc(100%-2rem)] self-center">
          <span className="font-medium text-text-main">No review source connected yet.</span>{' '}
          Connect Google or Facebook in Settings, then Integrations, to pull in real reviews. No ratings are shown until then.
        </div>
      )}

      {/* ── KPI Strip ── */}
      <div className="px-4 pt-4 shrink-0"><div className="grid grid-cols-2 lg:grid-cols-4 gap-4 max-w-[1600px] mx-auto w-full">
        {[
          {
            label: 'Average rating',
            value: avgRating > 0 ? avgRating.toFixed(1) : '—',
            sub: `${stats?.totalReviews || 0} reviews`,
            icon: Star,
          },
          {
            label: 'Google',
            value: stats?.googleAvg ? stats.googleAvg.toFixed(1) : '—',
            sub: 'Google rating',
            icon: Globe,
          },
          {
            label: 'Facebook',
            value: stats?.facebookAvg ? stats.facebookAvg.toFixed(1) : '—',
            sub: 'Facebook rating',
            icon: ThumbsUp,
          },
          {
            label: 'Awaiting reply',
            value: pendingReplies,
            sub: pendingReplies > 0 ? 'needs attention' : 'all caught up',
            icon: MessageSquare,
          },
        ].map((k, i) => (
          <div key={i} className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] px-4 py-3.5 flex items-center gap-3">
            <div className="w-8 h-8 rounded-[var(--radius-control)] flex items-center justify-center shrink-0 bg-[var(--surface-hover)] text-text-muted">
              <k.icon className="w-4 h-4" aria-hidden />
            </div>
            <div>
              <div className="text-page font-semibold text-text-main tabular-nums">{k.value}</div>
              <div className="text-caption font-medium text-text-muted mt-0.5">{k.label}</div>
              <div className="text-caption text-text-muted tabular-nums">{k.sub}</div>
            </div>
          </div>
        ))}
      </div></div>

      {/* ── Tabs ── */}
      <div className="px-4 pt-4 shrink-0"><div className="flex items-center gap-0.5 bg-[var(--surface-hover)] p-0.5 rounded-[var(--radius-control)] w-fit max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {[
          { id: 'reviews', label: `Reviews (${reviews.length})` },
          { id: 'request', label: 'Request reviews' },
          { id: 'widget', label: 'Embed widget' },
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)}
            className={`h-7 px-2.5 rounded-[6px] text-body font-medium transition-colors duration-100 cursor-pointer whitespace-nowrap ${activeTab === tab.id ? 'bg-[var(--ds-selected)] text-text-main font-semibold' : 'text-text-muted hover:text-text-main'}`}
          >
            {tab.label}
          </button>
        ))}
      </div></div>

      {/* ── Body ── */}
      <div className="flex-1 overflow-y-auto">

        {/* ══ Reviews Tab ══ */}
        {activeTab === 'reviews' && (
          <div className="px-4 py-4 space-y-4 max-w-[1600px] mx-auto w-full">
            {/* Rating distribution + search/filter bar */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Distribution */}
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] px-4 py-3.5 space-y-3">
                <div className="flex items-center gap-2 mb-2">
                  <div className="text-page font-semibold text-text-main tabular-nums">
                    {avgRating > 0 ? avgRating.toFixed(1) : '—'}
                  </div>
                  <div>
                    <StarRow rating={avgRating} size={4} />
                    <p className="text-caption text-text-muted mt-0.5 tabular-nums">{stats?.totalReviews || 0} total reviews</p>
                  </div>
                </div>
                {(stats?.distribution || []).sort((a, b) => b.stars - a.stars).map(d => {
                  const total = Math.max(stats?.totalReviews || 1, 1);
                  const pct = Math.round((d.count / total) * 100);
                  return (
                    <button
                      key={d.stars}
                      onClick={() => setFilterRating(filterRating === d.stars ? null : d.stars)}
                      className={`w-full flex items-center gap-2 h-[var(--ds-row-h)] px-2.5 rounded-[var(--radius-row)] transition-colors duration-100 cursor-pointer ${filterRating === d.stars ? 'bg-[var(--ds-selected)]' : 'hover:bg-[var(--ds-hover)]'}`}
                    >
                      <div className="flex items-center gap-1 shrink-0 w-10 text-caption font-medium text-text-muted tabular-nums">
                        <Star className="w-3.5 h-3.5 text-[var(--ds-warning)] fill-[var(--ds-warning)]" aria-hidden /> {d.stars}
                      </div>
                      <div className="flex-1 h-1.5 bg-[var(--surface-hover)] rounded-full overflow-hidden">
                        <motion.div
                          initial={{ width: 0 }} animate={{ width: `${pct}%` }}
                          className="h-full rounded-full bg-[var(--text-muted)]"
                        />
                      </div>
                      <span className="text-caption text-text-muted shrink-0 w-8 text-right tabular-nums">{d.count}</span>
                    </button>
                  );
                })}
              </div>

              {/* Search + filter */}
              <div className="lg:col-span-2 space-y-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <SearchInput value={searchQuery} onChange={setSearchQuery} placeholder="Search reviews" className="w-[160px] sm:w-[220px]" />
                  <SelectField aria-label="Platform" value={filterPlatform} onChange={e => setFilterPlatform(e.target.value)} className="w-auto">
                    <option value="all">All platforms</option>
                    <option value="google">Google</option>
                    <option value="facebook">Facebook</option>
                    <option value="manual">Manual</option>
                  </SelectField>
                  <SelectField aria-label="Reply status" value={filterReplied} onChange={e => setFilterReplied(e.target.value as any)} className="w-auto">
                    <option value="all">All reviews</option>
                    <option value="pending">Needs reply</option>
                    <option value="replied">Replied</option>
                  </SelectField>
                </div>

                {/* Active filters */}
                {(filterRating || filterPlatform !== 'all' || filterReplied !== 'all') && (
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-caption font-medium text-text-muted">Filters</span>
                    {filterRating && (
                      <span className="inline-flex items-center gap-1 h-6 px-2.5 bg-[var(--ds-raised)] rounded-full text-caption font-medium text-text-main tabular-nums">
                        {filterRating} stars <button onClick={() => setFilterRating(null)} className="ml-0.5 cursor-pointer" aria-label="Clear filter"><X className="w-3.5 h-3.5" aria-hidden /></button>
                      </span>
                    )}
                    {filterPlatform !== 'all' && (
                      <span className="inline-flex items-center gap-1 h-6 px-2.5 bg-[var(--ds-raised)] rounded-full text-caption font-medium text-text-main capitalize">
                        {filterPlatform} <button onClick={() => setFilterPlatform('all')} className="ml-0.5 cursor-pointer" aria-label="Clear filter"><X className="w-3.5 h-3.5" aria-hidden /></button>
                      </span>
                    )}
                    {filterReplied !== 'all' && (
                      <span className="inline-flex items-center gap-1 h-6 px-2.5 bg-[var(--ds-raised)] rounded-full text-caption font-medium text-text-main capitalize">
                        {filterReplied} <button onClick={() => setFilterReplied('all')} className="ml-0.5 cursor-pointer" aria-label="Clear filter"><X className="w-3.5 h-3.5" aria-hidden /></button>
                      </span>
                    )}
                    <button onClick={() => { setFilterRating(null); setFilterPlatform('all'); setFilterReplied('all'); setSearchQuery(''); }}
                      className="text-body text-text-main font-medium hover:underline underline-offset-4 cursor-pointer">Clear all</button>
                  </div>
                )}
              </div>
            </div>

            {/* Reviews list */}
            {reviewsLoading ? (
              <div className="space-y-4">
                {[1, 2, 3].map(i => (
                  <div key={i} className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] px-4 py-3.5 animate-pulse">
                    <div className="flex gap-2">
                      <div className="w-10 h-10 rounded-full bg-[var(--surface-hover)] shrink-0" />
                      <div className="flex-1 space-y-2">
                        <div className="h-3 bg-[var(--surface-hover)] rounded-[var(--radius-row)] w-32" />
                        <div className="h-3 bg-[var(--surface-hover)] rounded-[var(--radius-row)] w-24" />
                        <div className="h-3 bg-[var(--surface-hover)] rounded-[var(--radius-row)] w-full" />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : filteredReviews.length === 0 ? (
              <div className="px-4 py-10 text-center border border-dashed border-[var(--border)] rounded-[var(--radius-card)] bg-[var(--surface)]">
                <Star className="w-8 h-8 text-text-muted mx-auto mb-2" aria-hidden />
                <p className="text-body font-medium text-text-main">
                  {reviews.length === 0 ? 'No reviews yet' : 'No reviews match your filters'}
                </p>
                <p className="text-body text-text-muted mt-0.5 mb-3">
                  {reviews.length === 0
                    ? 'Connect your Google Business and Facebook profiles in Settings, or send your first review request.'
                    : 'Try adjusting or clearing your filters.'}
                </p>
                {reviews.length === 0 && (
                  <Button variant="primary" icon={<Send className="w-4 h-4" aria-hidden />} onClick={() => setActiveTab('request')}>Send first review request</Button>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                {filteredReviews.map(review => (
                  <div key={review.id} className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] px-4 py-3.5">
                    <div className="flex items-start gap-3">
                      {/* Avatar */}
                      {review.authorAvatar ? (
                        <img src={review.authorAvatar} alt={review.authorName} className="w-10 h-10 rounded-full object-cover shrink-0" />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-[var(--surface-hover)] text-text-main font-medium text-body-lg flex items-center justify-center shrink-0">
                          {review.authorName?.[0]?.toUpperCase() || 'U'}
                        </div>
                      )}

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 flex-wrap mb-1.5">
                          <div className="flex items-center gap-2">
                            <span className="text-body font-medium text-text-main">{review.authorName}</span>
                            <PlatformBadge platform={review.platform} />
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-caption text-text-muted tabular-nums">
                              {new Date(review.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                            </span>
                            {review.url && (
                              <a href={review.url} target="_blank" rel="noreferrer" className="text-text-muted hover:text-text-main transition-colors duration-100">
                                <ExternalLink className="w-4 h-4" aria-hidden />
                              </a>
                            )}
                          </div>
                        </div>

                        <StarRow rating={review.rating} size={3} />

                        <p className="text-body text-text-main mt-2">{review.body}</p>

                        {/* Reply */}
                        {review.reply ? (
                          <div className="mt-3 pl-3 border-l border-[var(--border)]">
                            <p className="text-caption font-medium text-[var(--text-muted)] mb-0.5">Your response</p>
                            <p className="text-body text-text-muted">{review.reply}</p>
                            <button
                              onClick={() => { setReplyTarget(review); setReplyText(review.reply || ''); }}
                              className="mt-1 text-body text-text-main font-medium hover:underline underline-offset-4 cursor-pointer"
                            >
                              Edit reply
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => { setReplyTarget(review); setReplyText(''); }}
                            className="mt-3 text-body font-medium text-text-main hover:underline underline-offset-4 flex items-center gap-1.5 cursor-pointer"
                          >
                            <MessageSquare className="w-4 h-4" aria-hidden /> Reply to this review
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ══ Request Reviews Tab ══ */}
        {activeTab === 'request' && (
          <div className="px-4 py-4 max-w-[1600px] mx-auto w-full"><div className="max-w-2xl">
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] px-4 py-3.5 space-y-4">
              <div>
                <h2 className="text-body-lg font-semibold text-text-main">Send review requests</h2>
                <p className="text-body text-text-muted mt-0.5">
                  Automatically send personalized review requests to your contacts via email.
                </p>
              </div>

              {/* Channel */}
              <div>
                <label className="text-caption font-medium text-[var(--text-muted)] mb-1.5 block">Send via</label>
                <div className="flex gap-2">
                  {(['email'] as const).map(ch => (
                    <button
                      key={ch}
                      onClick={() => setReqForm(p => ({ ...p, channel: ch }))}
                      className={`flex-1 flex items-center justify-center gap-2 h-[var(--ds-control-h)] rounded-[var(--radius-control)] text-body font-medium transition-colors duration-100 cursor-pointer ${reqForm.channel === ch ? 'bg-[var(--ds-selected)] text-text-main font-semibold' : 'bg-[var(--ds-button-bg)] text-text-muted hover:text-text-main'}`}
                    >
                      <Mail className="w-4 h-4" aria-hidden />
                      Email
                    </button>
                  ))}
                </div>
              </div>

              {/* Segment */}
              <div>
                <label className="text-caption font-medium text-[var(--text-muted)] mb-1.5 block">Contact segment</label>
                <SelectField aria-label="Contact segment" value={reqForm.segmentFilter} onChange={e => setReqForm(p => ({ ...p, segmentFilter: e.target.value }))}>
                  <option value="recent_customers">Recent customers (last 30 days)</option>
                  <option value="completed_appointments">Completed appointments</option>
                  <option value="won_deals">Won deals</option>
                  <option value="all_contacts">All contacts</option>
                </SelectField>
              </div>

              {/* Message template */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-caption font-medium text-[var(--text-muted)]">Message</label>
                  <span className="text-caption text-text-muted">Supports {'{first_name}'}, {'{review_link}'}</span>
                </div>
                <textarea
                  rows={4}
                  value={reqForm.message}
                  onChange={e => setReqForm(p => ({ ...p, message: e.target.value }))}
                  className="w-full min-h-[var(--ds-control-h)] px-3 py-[5px] rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-body-lg text-[var(--ds-text)] placeholder:text-[var(--ds-text-muted)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] resize-none"
                />
                <p className="text-caption text-text-muted mt-1.5">
                  {'{review_link}'} will be replaced with your unique review request link.
                </p>
              </div>

              {/* Preview */}
              <div className="px-3 py-2.5 bg-[var(--bg)] rounded-[var(--radius-control)]">
                <p className="text-caption font-medium text-[var(--text-muted)] mb-1">Preview</p>
                <p className="text-body text-text-main">
                  {reqForm.message
                    .replace('{first_name}', 'Alex')
                    .replace('{review_link}', 'https://g.page/r/your-review-link')}
                </p>
              </div>

              <Button variant="primary" className="w-full" disabled={requestMutation.isPending}
                icon={requestMutation.isPending ? <RefreshCw className="w-4 h-4 animate-spin" aria-hidden /> : <Send className="w-4 h-4" aria-hidden />}
                onClick={() => requestMutation.mutate(reqForm)}>
                Send review request campaign
              </Button>

              <div className="flex items-start gap-2 px-3 py-2.5 bg-[var(--ds-warning-bg)] rounded-[var(--radius-control)]">
                <AlertCircle className="w-4 h-4 text-[var(--ds-warning)] shrink-0 mt-0.5" aria-hidden />
                <p className="text-body text-[var(--ds-warning)]">
                  Only contacts who haven't opted out of email communications will receive this message (CAN-SPAM compliant).
                </p>
              </div>
            </div>
          </div></div>
        )}

        {/* ══ Widget tab ══ */}
        {activeTab === 'widget' && (
          <div className="px-4 py-4 max-w-[1600px] mx-auto w-full"><div className="max-w-2xl space-y-4">
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] px-4 py-3.5 space-y-4">
              <div>
                <h2 className="text-body-lg font-semibold text-text-main">Review widget</h2>
                <p className="text-body text-text-muted mt-0.5">
                  Embed your live reviews on any website to build trust with visitors.
                </p>
              </div>

              {/* Live preview */}
              <div className="bg-[var(--bg)] border border-[var(--border)] rounded-[var(--radius-card)] px-4 py-3.5">
                <p className="text-caption font-medium text-[var(--text-muted)] mb-3">Widget preview</p>
                <div className="flex items-center gap-4 mb-4">
                  <div>
                    <div className="text-page font-semibold text-text-main tabular-nums">{avgRating > 0 ? avgRating.toFixed(1) : '—'}</div>
                    <StarRow rating={avgRating} size={4} />
                    <p className="text-caption text-text-muted mt-1 tabular-nums">{stats?.totalReviews || 0} verified reviews</p>
                  </div>
                  <div className="flex-1 space-y-1.5">
                    {[5, 4, 3, 2, 1].map(s => {
                      const count = stats?.distribution?.find(d => d.stars === s)?.count || 0;
                      const total = Math.max(stats?.totalReviews || 1, 1);
                      return (
                        <div key={s} className="flex items-center gap-2">
                          <span className="text-caption text-text-muted w-4 tabular-nums">{s}</span>
                          <div className="flex-1 h-1.5 bg-[var(--surface-hover)] rounded-full overflow-hidden">
                            <div className="h-full bg-[var(--ds-warning-bg)] rounded-full" style={{ width: `${(count / total) * 100}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
                <div className="flex gap-2">
                  {reviews.length === 0 ? (
                    <p className="text-body text-text-muted py-2">No reviews to preview yet. Real reviews will appear here once a source is connected.</p>
                  ) : (
                    reviews.slice(0, 2).map((r) => (
                      <div key={r.id} className="flex-1 bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] px-3 py-2.5">
                        <StarRow rating={r.rating} size={3} />
                        <p className="text-body text-text-main mt-1.5 line-clamp-2">{r.body}</p>
                        <p className="text-caption text-text-muted mt-1.5 font-medium">{r.authorName}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div></div>
        )}
      </div>

      {/* ── Reply panel ── */}
      {replyTarget && (
        <SlideOverPanel
          isOpen={true}
          onClose={() => setReplyTarget(null)}
          title="Reply to review"
          width="w-[480px]"
          footer={
            <>
              <Button onClick={() => setReplyTarget(null)}>Cancel</Button>
              <Button variant="primary" disabled={replyMutation.isPending || !replyText.trim()}
                icon={replyMutation.isPending ? <RefreshCw className="w-4 h-4 animate-spin" aria-hidden /> : undefined}
                onClick={() => replyMutation.mutate({ id: replyTarget.id, reply: replyText })}>
                Post reply
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            {/* Original review */}
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] px-4 py-3.5">
              <div className="flex items-center gap-2 mb-2">
                <span className="text-body font-medium text-text-main">{replyTarget.authorName}</span>
                <StarRow rating={replyTarget.rating} size={3} />
                <PlatformBadge platform={replyTarget.platform} />
              </div>
              <p className="text-body text-text-muted">{replyTarget.body}</p>
            </div>

            {/* AI suggested replies */}
            <div className="space-y-2">
              <p className="text-caption font-medium text-[var(--text-muted)]">Quick replies</p>
              {[
                replyTarget.rating >= 4
                  ? "Thank you so much for your kind words! We're thrilled you had a great experience and look forward to serving you again."
                  : "We sincerely apologize for falling short of your expectations. Please reach out to us directly and we'll make it right.",
                'We appreciate you taking the time to leave a review. Your feedback means the world to our team!',
              ].map((suggestion, i) => (
                <button
                  key={i}
                  onClick={() => setReplyText(suggestion)}
                  className="w-full text-left px-3 py-2.5 bg-transparent rounded-[var(--radius-row)] text-body text-text-muted hover:text-text-main hover:bg-[var(--ds-hover)] transition-colors duration-100 cursor-pointer"
                >
                  {suggestion}
                </button>
              ))}
            </div>

            {/* Reply textarea */}
            <div>
              <label className="text-caption font-medium text-[var(--text-muted)] mb-1.5 block">Your reply</label>
              <textarea
                rows={5}
                value={replyText}
                onChange={e => setReplyText(e.target.value)}
                placeholder="Write your response"
                className="w-full min-h-[var(--ds-control-h)] px-3 py-[5px] rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-body-lg text-[var(--ds-text)] placeholder:text-[var(--ds-text-muted)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] resize-none"
              />
              <p className="text-caption text-text-muted text-right mt-1.5 tabular-nums">{replyText.length} characters</p>
            </div>
          </div>
        </SlideOverPanel>
      )}
    </div>
  );
}
