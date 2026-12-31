/**
 * CustomerPaymentsSettings — Stripe Connect payout setup (Settings →
 * Integrations). Customer invoice payments settle on the workspace's
 * OWN Stripe account and pay out to its bank; Stone never holds the
 * money. Until onboarding completes, invoices go out without a pay
 * link (honest gate in api/services/billing/connect.ts).
 */
import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { CreditCard, CheckCircle2, ExternalLink, Loader2, RefreshCw } from '../shared/icons';
import { useToast } from '../ui/Toast';
import { apiFetch } from '../../lib/apiClient';

interface PaymentRouting {
  state: 'not_configured' | 'not_connected' | 'onboarding_incomplete' | 'ready';
  paymentConfigured: boolean;
  stripeAccountId: string | null;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
  message: string;
}

async function jsonOrThrow(res: Response) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

const STATE_LABEL: Record<PaymentRouting['state'], string> = {
  not_configured: 'Not available yet',
  not_connected: 'Not connected',
  onboarding_incomplete: 'Setup incomplete',
  ready: 'Ready — payments go to your bank',
};

export default function CustomerPaymentsSettings() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const returning = searchParams.get('stripe_connect');

  const status = useQuery<PaymentRouting>({
    queryKey: ['billing', 'connect', 'status'],
    queryFn: async () => jsonOrThrow(await apiFetch('/api/billing/connect/status')),
  });

  // Back from Stripe's hosted onboarding: re-read the account so the
  // gate reflects charges/payouts immediately, then clean the URL.
  useEffect(() => {
    if (!returning) return;
    (async () => {
      try {
        const routing = await jsonOrThrow(await apiFetch('/api/billing/connect/status?refresh=1'));
        qc.setQueryData(['billing', 'connect', 'status'], routing);
        toast(
          routing.state === 'ready' ? 'success' : 'info',
          routing.state === 'ready'
            ? 'Stripe payouts ready — customer invoices now include a pay link to your account.'
            : 'Stripe setup saved. A few details are still needed before card payments turn on.',
        );
      } catch (e) {
        toast('error', e instanceof Error ? e.message : 'Could not refresh Stripe status.');
      } finally {
        const next = new URLSearchParams(searchParams);
        next.delete('stripe_connect');
        setSearchParams(next, { replace: true });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [returning]);

  const openLink = useMutation({
    mutationFn: async (path: string) =>
      jsonOrThrow(await apiFetch(path, { method: 'POST' })),
    onSuccess: (data) => {
      if (data.url) window.location.href = data.url;
    },
    onError: (e: Error) => toast('error', e.message),
  });

  const routing = status.data;
  const busy = openLink.isPending;

  return (
    <div className="bg-surface border border-border rounded-[var(--radius-panel)] overflow-hidden">
      <div className="flex items-center gap-4 px-5 py-4">
        <div className="w-9 h-9 rounded-[var(--radius-control)] flex items-center justify-center shrink-0 bg-[var(--ds-selected)]">
          <CreditCard className="w-4.5 h-4.5 text-text-main" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-body-lg font-semibold text-text-main">Customer payments (Stripe)</span>
            {routing && (
              <span className={`flex items-center gap-1 text-caption font-semibold px-2 py-0.5 rounded-full ${
                routing.state === 'ready'
                  ? 'text-[var(--ds-success)] bg-[var(--ds-success-bg)]'
                  : 'text-[var(--ds-warning)] bg-[var(--ds-warning-bg)]'
              }`}>
                {routing.state === 'ready' && <CheckCircle2 className="w-2.5 h-2.5" />}
                {STATE_LABEL[routing.state]}
              </span>
            )}
          </div>
          <p className="text-caption text-text-muted mt-0.5">
            {status.isLoading
              ? 'Checking payout status…'
              : status.isError
                ? 'Could not load payout status. Only workspace owners/admins can manage Stripe payouts.'
                : routing?.state === 'not_connected'
                ? 'Connect your own Stripe account so customers pay your business directly into your bank account. Until then, invoices are emailed without an online pay link — customer money never routes through Stone AIO.'
                : routing?.state === 'onboarding_incomplete'
                  ? 'Finish Stripe payout setup (identity/bank details on Stripe). Until Stripe enables charges and payouts, invoices are emailed without an online pay link.'
                  : routing?.message}
          </p>
          {routing?.stripeAccountId && (
            <p className="text-caption text-text-muted mt-1">
              Charges {routing.chargesEnabled ? 'enabled' : 'not enabled yet'} · Payouts{' '}
              {routing.payoutsEnabled ? 'enabled' : 'not enabled yet'}
            </p>
          )}
        </div>
      </div>
      {routing && routing.state !== 'not_configured' && (
        <div className="px-5 pb-5 pt-4 border-t border-border flex flex-wrap gap-2">
          {routing.state !== 'ready' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => openLink.mutate('/api/billing/connect/onboarding-link')}
              className="flex items-center gap-2 px-4 h-[var(--ds-control-h)] bg-[var(--ds-button-bg)] hover:bg-[var(--ds-button-hover)] text-[var(--ds-button-text)] rounded-[var(--radius-control)] text-body font-semibold transition-all disabled:opacity-50 cursor-pointer"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CreditCard className="w-4 h-4" />}
              {routing.state === 'not_connected' ? 'Connect Stripe payouts' : 'Finish Stripe setup'}
            </button>
          )}
          {routing.stripeAccountId && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => openLink.mutate('/api/billing/connect/dashboard-link')}
                className="flex items-center gap-2 px-4 h-[var(--ds-control-h)] bg-surface border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] text-text-main rounded-[var(--radius-control)] text-body font-semibold transition-all disabled:opacity-50 cursor-pointer"
              >
                <ExternalLink className="w-4 h-4" /> Open Stripe dashboard
              </button>
              <button
                type="button"
                disabled={busy || status.isFetching}
                onClick={async () => {
                  const fresh = await jsonOrThrow(await apiFetch('/api/billing/connect/status?refresh=1')).catch((e: Error) => {
                    toast('error', e.message);
                    return null;
                  });
                  if (fresh) qc.setQueryData(['billing', 'connect', 'status'], fresh);
                }}
                className="flex items-center gap-2 px-4 h-[var(--ds-control-h)] bg-surface border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] text-text-main rounded-[var(--radius-control)] text-body font-semibold transition-all disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${status.isFetching ? 'animate-spin' : ''}`} /> Refresh status
              </button>
            </>
          )}
          <p className="w-full text-caption text-text-muted">
            Stripe collects your identity and bank details on its own secure pages — Stone AIO never
            sees or holds them, and never holds your customers' payments.
          </p>
        </div>
      )}
    </div>
  );
}
