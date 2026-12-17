import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, CreditCard, Download, Zap, Clock, ExternalLink, Loader2, Sparkles, ShieldCheck } from 'lucide-react';
import { apiClient } from '../lib/apiClient';
import {
  accessFetch,
  daysLeftLabel,
  daysRemainingUntil,
  planLabel,
  type AccessStatus,
} from '../lib/accessApi';
import { useToast } from '../components/ui/Toast';

export default function Billing() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [loadingPlan, setLoadingPlan] = useState<string | null>(null);
  const [isOpeningPortal, setIsOpeningPortal] = useState(false);

  // Handle return from Stripe Checkout
  useEffect(() => {
    const success = searchParams.get('success') === 'true';
    const sessionId = searchParams.get('session_id');

    if (success) {
      // ?success=true alone proves nothing (anyone can craft the URL).
      // Only a verified session (success:true from the server) plus a
      // status refetch earns the Activated toast (Phase 2 Slice 5).
      if (sessionId) {
        apiClient.post('/billing/verify-session', { sessionId })
          .then(async (res) => {
            if (res.data?.success === true) {
              await qc.invalidateQueries({ queryKey: ['billing', 'status'] });
              qc.invalidateQueries({ queryKey: ['billing', 'invoices'] });
              const planName = res.data?.planName || 'your new plan';
              toast('success', 'Subscription Activated!', `Successfully upgraded to ${planName}.`);
            } else {
              toast('error', 'Checkout not completed', 'Stripe did not confirm a completed payment, so your plan is unchanged.');
              qc.invalidateQueries({ queryKey: ['billing', 'status'] });
            }
          })
          .catch((err) => {
            console.error('Session verify failed:', err);
            toast('error', 'Could not verify checkout', err?.response?.data?.error || 'Your plan is unchanged until Stripe confirms payment. Refresh to check your current plan.');
            qc.invalidateQueries({ queryKey: ['billing', 'status'] });
          })
          .finally(() => {
            searchParams.delete('success');
            searchParams.delete('session_id');
            setSearchParams(searchParams, { replace: true });
          });
      } else {
        // Crafted / stale success param with no session: ignore it.
        searchParams.delete('success');
        searchParams.delete('session_id');
        setSearchParams(searchParams, { replace: true });
      }
    } else if (searchParams.get('canceled') === 'true') {
      toast('info', 'Checkout Canceled', 'No charges were made to your payment method.');
      searchParams.delete('canceled');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams, toast, qc]);

  // Fetch live workspace subscription status
  // A failed status fetch is an ERROR, not the Free plan (Slice 5) —
  // rendering Free on error told paying users they had been downgraded.
  const { data: billingStatus, isLoading: isStatusLoading, isError: isStatusError, refetch: refetchStatus } = useQuery({
    queryKey: ['billing', 'status'],
    queryFn: async () => {
      const { data } = await apiClient.get('/billing/subscription-status');
      return data;
    },
  });

  // Fetch live invoice history from Stripe
  const { data: invoicesData, isError: isInvoicesError, refetch: refetchInvoices } = useQuery({
    queryKey: ['billing', 'invoices'],
    queryFn: async () => {
      const { data } = await apiClient.get('/billing/invoices');
      return data?.invoices || [];
    },
  });

  // Beta access entitlement (Phase 3 Slice 3): distinguishes beta /
  // paid / past-due / free honestly instead of reading the paid plan
  // alone — a grant workspace is Complete-level on a Free paid plan.
  const { data: accessStatus } = useQuery({
    queryKey: ['access', 'status'],
    queryFn: async () => {
      const r = await accessFetch<AccessStatus>('/api/access/status');
      return r.ok ? r.data : null;
    },
  });
  const grantActive = accessStatus?.source === 'grant' && !!accessStatus.grant;
  const grantDaysLeft = accessStatus?.grant ? daysRemainingUntil(accessStatus.grant.endsAt) : 0;
  const grantEndsLabel = accessStatus?.grant
    ? new Date(accessStatus.grant.endsAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : null;
  const pastDue = accessStatus?.billingBlocked === true
    || ['past_due', 'unpaid', 'incomplete_expired'].includes(billingStatus?.subscriptionStatus ?? '');
  const betaExpired = accessStatus?.reminder?.state === 'expired';
  const effectivePlan = accessStatus?.effectivePlan || billingStatus?.plan || 'free';

  const currentPlan = billingStatus?.plan || 'free';
  // The enforced meter is AI token usage (Phase 5 metering); the legacy
  // credits fields are display-only and nothing consumes them.
  const tokenUsage = billingStatus?.tokenUsage ?? null;
  const tokensUsed = tokenUsage?.used ?? 0;
  const tokensBudget = tokenUsage?.budget ?? 0;
  const usagePercentage = tokenUsage?.pct ?? 0;

  // Checkout Mutation
  const handleUpgrade = async (planId: string) => {
    if (planId === currentPlan) return;
    if (planId === 'free') {
      handleOpenPortal();
      return;
    }
    setLoadingPlan(planId);
    try {
      const { data } = await apiClient.post('/billing/create-checkout-session', {
        planId,
        returnUrl: window.location.origin,
      });
      if (data?.url) {
        window.location.href = data.url;
      } else {
        toast('error', 'Checkout error', 'Failed to generate checkout link.');
      }
    } catch (err: any) {
      toast('error', 'Checkout failed', err?.response?.data?.error || err.message || 'Unable to open Stripe checkout.');
    } finally {
      setLoadingPlan(null);
    }
  };

  // Open Stripe Customer Portal Mutation
  const handleOpenPortal = async () => {
    setIsOpeningPortal(true);
    try {
      const { data } = await apiClient.post('/billing/create-portal-session');
      if (data?.url) {
        window.location.href = data.url;
      } else {
        toast('error', 'Portal error', 'Unable to retrieve Stripe Customer Portal session.');
      }
    } catch (err: any) {
      toast('error', 'Portal failed', err?.response?.data?.error || err.message || 'Failed to open customer portal.');
    } finally {
      setIsOpeningPortal(false);
    }
  };

  const plans = [
    {
      id: 'free',
      name: 'Free',
      price: '$0',
      period: 'forever',
      desc: 'For exploring the platform.',
      features: ['100,000 AI tokens/month', 'AI Agent on every tier', 'CRM access', 'Community support'],
      color: 'border-border',
    },
    {
      id: 'basic',
      name: 'Basic',
      price: '$19',
      period: '/month',
      desc: 'For solo service businesses getting organized.',
      features: ['500,000 AI tokens/month', 'AI Agent on every tier', 'CRM access', 'Email support', '7-day free trial'],
      color: 'border-primary',
      popular: true,
    },
    {
      id: 'plus',
      name: 'Plus',
      price: '$49',
      period: '/month',
      desc: 'For professionals and growing businesses.',
      features: ['2,500,000 AI tokens/month', 'Everything in Basic', 'Email marketing + automations', 'Priority support', 'Advanced analytics', '7-day free trial'],
      color: 'border-primary',
    },
    {
      id: 'complete',
      name: 'Complete',
      price: '$99',
      period: '/month',
      desc: 'For teams that need everything.',
      features: ['10,000,000 AI tokens/month', 'Everything in Plus', 'Team workspaces', 'Dedicated support', '7-day free trial'],
      color: 'border-primary',
    },
  ];

  // No fallback: when Stripe has no invoices, the table shows the honest
  // empty state below — never invented INV-001/002/003 rows at $29.
  const invoices = invoicesData ?? [];

  return (
    <div className="flex-1 overflow-y-auto p-6 sm:p-8 relative bg-bg select-none">
      {/* Frosted overlay */}
      <div className="absolute inset-0 bg-glass-bg backdrop-blur-[24px] pointer-events-none -z-10" />

      <div className="max-w-6xl mx-auto space-y-8">
        
        {/* Header with Customer Portal button */}
        <header className="flex flex-wrap items-center justify-between gap-4 pb-2 border-b border-border/40">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-text-main flex items-center gap-2">
              <Sparkles className="w-6 h-6 text-primary" /> Billing & Subscriptions
            </h1>
            <p className="text-sm text-text-muted mt-0.5">
              Manage your workspace subscription, Stripe payment methods, and live AI token usage. Paid plans include a 7-day free trial.
            </p>
          </div>

          <button
            onClick={handleOpenPortal}
            disabled={isOpeningPortal}
            className="px-4 py-2 bg-surface hover:bg-surface-hover border border-border text-text-main rounded-[6px] text-[13px] font-semibold flex items-center gap-2 transition-colors shadow-2xs disabled:opacity-50"
          >
            {isOpeningPortal ? <Loader2 className="w-4 h-4 animate-spin text-primary" /> : <ShieldCheck className="w-4 h-4 text-primary" />}
            Manage in Stripe Portal <ExternalLink className="w-3.5 h-3.5 text-text-muted" />
          </button>
        </header>

        {isStatusError && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-5 py-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13px] text-red-400">
              Couldn't load your billing status. Your plan is unchanged — this is a loading error, not a downgrade.
            </p>
            <button
              onClick={() => refetchStatus()}
              className="px-3 py-1.5 rounded-[6px] border border-red-500/40 text-[12px] font-semibold text-red-400 hover:bg-red-500/10"
            >
              Retry
            </button>
          </div>
        )}

        {grantActive && accessStatus?.grant && (
          <div className="rounded-xl border border-primary/30 bg-primary/10 px-5 py-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[14px] font-bold text-text-main">
                Beta access active — {planLabel(accessStatus.grant.featurePlan)}-level features, {daysLeftLabel(grantDaysLeft)}
              </p>
              <p className="text-[12px] text-text-muted mt-0.5">
                Free until {grantEndsLabel}, no card on file. When it ends this workspace moves to the
                Free plan unless you pick a paid plan — your data stays intact either way. Need more
                time? Ask us in the community; extensions are granted case by case.
              </p>
            </div>
            <a href="#billing-plans" className="btn-primary px-4 py-2 text-[13px] shrink-0">Pick a plan</a>
          </div>
        )}

        {!grantActive && betaExpired && (
          <div className="rounded-xl border border-border bg-surface px-5 py-4">
            <p className="text-[13px] text-text-main">
              Your beta access has ended and this workspace is on the Free plan. Your data is intact —
              upgrade any time below to restore full access.
            </p>
          </div>
        )}

        {pastDue && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-5 py-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13px] text-red-400">
              Your last payment did not go through, so paid features are paused until billing is
              resolved. Your data is intact. Update your payment method in the Stripe portal to restore access.
            </p>
            <button
              onClick={handleOpenPortal}
              disabled={isOpeningPortal}
              className="px-3 py-1.5 rounded-[6px] border border-red-500/40 text-[12px] font-semibold text-red-400 hover:bg-red-500/10 disabled:opacity-50 shrink-0"
            >
              Fix payment method
            </button>
          </div>
        )}

        {/* Usage & Payment Overview */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          
          {/* AI Token Usage Card (the enforced meter) */}
          <div className="bg-surface/80 border border-border rounded-xl p-5 shadow-xs">
            <div className="flex items-center justify-between text-text-muted mb-3">
              <div className="flex items-center gap-2">
                <Zap className="w-4 h-4 text-primary" />
                <span className="text-xs font-semibold uppercase tracking-wider">AI Tokens Used{tokenUsage?.month ? ` · ${tokenUsage.month}` : ''}</span>
              </div>
              <span className="text-xs font-bold text-primary">{usagePercentage}%</span>
            </div>
            <div className="text-2xl font-bold text-text-main mb-2">
              {tokensUsed.toLocaleString()}{' '}
              <span className="text-sm font-normal text-text-muted">/ {tokensBudget.toLocaleString()}</span>
            </div>
            <div className="w-full bg-bg border border-border/50 rounded-full h-2 overflow-hidden">
              <div
                className="bg-primary h-2 rounded-full transition-all duration-500"
                style={{ width: `${usagePercentage}%` }}
              />
            </div>
          </div>

          {/* Billing Cycle Card */}
          <div className="bg-surface/80 border border-border rounded-xl p-5 shadow-xs">
            <div className="flex items-center gap-2 text-text-muted mb-3">
              <Clock className="w-4 h-4 text-amber-500" />
              <span className="text-xs font-semibold uppercase tracking-wider">Current Plan Tier</span>
            </div>
            <div className="text-2xl font-bold text-text-main capitalize mb-1">
              {grantActive ? `${planLabel(effectivePlan)} (beta access)` : billingStatus?.planName || currentPlan}
            </div>
            <div className="text-xs text-text-muted flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full inline-block ${currentPlan === 'free' ? 'bg-zinc-400' : 'bg-emerald-500 animate-pulse'}`} />
              {grantActive
                ? `Beta access ends ${grantEndsLabel} · ${daysLeftLabel(grantDaysLeft)} · paid plan: ${planLabel(currentPlan)}`
                : pastDue
                  ? 'Payment past due — paid features paused until resolved'
                  : billingStatus?.trialEndsAt
                    ? `Trial ends ${new Date(billingStatus.trialEndsAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`
                    : currentPlan === 'free' ? 'Standard free tier · paid plans include a 7-day free trial' : 'Auto-renews monthly via Stripe'}
            </div>
          </div>

          {/* Payment Method Card */}
          <div className="bg-surface/80 border border-border rounded-xl p-5 shadow-xs">
            <div className="flex items-center justify-between text-text-muted mb-3">
              <div className="flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-emerald-500" />
                <span className="text-xs font-semibold uppercase tracking-wider">Payment Method</span>
              </div>
              {billingStatus?.paymentMethod && (
                <button
                  onClick={handleOpenPortal}
                  className="text-xs text-primary hover:underline font-semibold"
                >
                  Update
                </button>
              )}
            </div>
            {billingStatus?.paymentMethod ? (
              <>
                <div className="text-lg font-bold text-text-main mb-1 flex items-center gap-2 font-mono">
                  •••• {billingStatus.paymentMethod.last4}
                </div>
                <div className="text-xs text-text-muted capitalize">
                  {billingStatus.paymentMethod.brand} · Expires {billingStatus.paymentMethod.expMonth}/{billingStatus.paymentMethod.expYear}
                </div>
              </>
            ) : (
              <>
                <div className="text-sm font-semibold text-text-main mb-1">
                  {grantActive || currentPlan === 'free' ? 'No payment method needed' : 'Direct Stripe Billing'}
                </div>
                <div className="text-xs text-text-muted">
                  {grantActive
                    ? 'Beta access needs no card. Payment info is collected only if you pick a paid plan.'
                    : currentPlan === 'free' ? 'Payment info is collected upon plan upgrade.' : 'Managed securely via Stripe.'}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Available Plans */}
        <div className="space-y-4" id="billing-plans">
          <div>
            <h2 className="text-lg font-bold text-text-main">Subscription Plans</h2>
            <p className="text-xs text-text-muted">Choose the plan that best fits your workflow and AI agent demands.</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {plans.map((plan) => {
              const isCurrent = currentPlan.toLowerCase() === plan.id.toLowerCase();
              // Grant workspace: the effective plan card is "Beta access",
              // not the paid plan — its upgrade button stays live so the
              // tester can convert before day 30.
              const isBetaEffective = grantActive && effectivePlan.toLowerCase() === plan.id.toLowerCase() && !isCurrent;
              const isLoading = loadingPlan === plan.id;

              return (
                <div
                  key={plan.id}
                  className={`bg-surface/90 border-2 rounded-xl p-6 relative transition-all flex flex-col justify-between ${
                    isCurrent ? `${plan.color} ring-1 ring-primary shadow-luxury` : 'border-border/60 hover:border-primary/50'
                  }`}
                >
                  {isCurrent && (
                    <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-0.5 bg-primary text-white text-[10px] font-bold uppercase tracking-wider rounded-full shadow-sm">
                      {grantActive ? 'Paid Plan' : 'Active Plan'}
                    </div>
                  )}
                  {isBetaEffective && (
                    <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-0.5 bg-emerald-600 text-white text-[10px] font-bold uppercase tracking-wider rounded-full shadow-sm">
                      Beta Access · {daysLeftLabel(grantDaysLeft)}
                    </div>
                  )}

                  <div>
                    <h3 className="font-bold text-lg text-text-main mb-1">{plan.name}</h3>
                    <div className="mb-3">
                      <span className="text-3xl font-extrabold text-text-main">{plan.price}</span>
                      <span className="text-text-muted text-sm ml-1">{plan.period}</span>
                    </div>
                    <p className="text-xs text-text-muted mb-5 min-h-[32px]">{plan.desc}</p>
                    
                    <ul className="space-y-2.5 mb-6">
                      {plan.features.map((f, i) => (
                        <li key={i} className="flex items-center gap-2 text-xs text-text-main">
                          <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    onClick={() => handleUpgrade(plan.id)}
                    disabled={isCurrent || isLoading}
                    className={`w-full py-2.5 rounded-[6px] text-[13px] font-bold transition-all shadow-xs flex items-center justify-center gap-1.5 ${
                      isCurrent
                        ? 'bg-surface border border-border text-text-muted cursor-default'
                        : 'bg-primary text-white hover:bg-primary-hover active:scale-[0.99]'
                    }`}
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" /> Redirecting...
                      </>
                    ) : isCurrent ? (
                      grantActive ? 'Current Paid Plan' : 'Current Plan'
                    ) : plan.id === 'free' ? (
                      'Manage in Portal'
                    ) : (
                      `Upgrade to ${plan.name}`
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Invoice History */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-text-main">Invoice History</h2>
              <p className="text-xs text-text-muted">Download receipts and view past monthly billing statements.</p>
            </div>
            <button
              onClick={handleOpenPortal}
              className="text-xs text-primary hover:underline font-semibold flex items-center gap-1"
            >
              View all in Stripe <ExternalLink className="w-3 h-3" />
            </button>
          </div>

          <div className="bg-surface/80 border border-border rounded-xl overflow-hidden shadow-xs">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface border-b border-border text-text-muted text-[11px] uppercase tracking-wider font-semibold">
                <tr>
                  <th className="px-6 py-3 font-semibold">Invoice Number</th>
                  <th className="px-6 py-3 font-semibold">Billing Date</th>
                  <th className="px-6 py-3 font-semibold">Amount</th>
                  <th className="px-6 py-3 font-semibold">Status</th>
                  <th className="px-6 py-3 font-semibold text-right">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {isInvoicesError && (
                  <tr>
                    <td colSpan={5} className="px-6 py-10 text-center">
                      <p className="text-[13px] font-semibold text-red-400">Couldn't load invoices</p>
                      <button
                        onClick={() => refetchInvoices()}
                        className="mt-2 px-3 py-1.5 rounded-[6px] border border-red-500/40 text-[12px] font-semibold text-red-400 hover:bg-red-500/10"
                      >
                        Retry
                      </button>
                    </td>
                  </tr>
                )}
                {!isInvoicesError && invoices.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-6 py-10 text-center">
                      <p className="text-[13px] font-semibold text-text-main">No invoices yet</p>
                      <p className="text-[12px] text-text-muted mt-1">Your first invoice appears here after your first payment.</p>
                    </td>
                  </tr>
                )}
                {invoices.map((inv: any) => (
                  <tr key={inv.id} className="hover:bg-surface-hover/60 transition-colors">
                    <td className="px-6 py-4 font-semibold font-mono text-xs text-text-main">{inv.id}</td>
                    <td className="px-6 py-4 text-xs text-text-muted">{inv.date}</td>
                    <td className="px-6 py-4 font-bold text-xs text-text-main">{inv.amount}</td>
                    <td className="px-6 py-4">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 uppercase tracking-wider">
                        {inv.status}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      {inv.pdfUrl && inv.pdfUrl !== '#' ? (
                        <a
                          href={inv.pdfUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-primary hover:underline text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <Download className="w-3 h-3" /> PDF
                        </a>
                      ) : (
                        <button
                          onClick={handleOpenPortal}
                          className="text-primary hover:underline text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <Download className="w-3 h-3" /> View
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

      </div>
    </div>
  );
}

