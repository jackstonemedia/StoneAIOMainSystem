import { apiFetch } from '../../lib/apiClient';

/** Shared Sales record shapes + helpers (Estimates / Jobs / Invoices). */

export type SalesKind = 'estimates' | 'jobs' | 'invoices';

export interface SalesLineItem {
  name: string;
  description?: string | null;
  quantity: number;
  unitPriceCents: number;
  subtotalCents: number;
}

export interface SalesRecord {
  id: string;
  title: string;
  status: string;
  displayStatus?: string;
  customerName?: string | null;
  contactName?: string | null;
  companyName?: string | null;
  contactId?: string | null;
  companyId?: string | null;
  dealId?: string | null;
  dealTitle?: string | null;
  estimateId?: string | null;
  jobId?: string | null;
  lineItems?: SalesLineItem[];
  subtotalCents?: number;
  taxCents?: number;
  taxRateBps?: number;
  totalCents?: number;
  amountPaidCents?: number;
  currency?: string;
  notes?: string | null;
  expiresAt?: string | null;
  dueDate?: string | null;
  scheduledStart?: string | null;
  scheduledEnd?: string | null;
  completedAt?: string | null;
  sentAt?: string | null;
  paidAt?: string | null;
  createdAt: string;
  hostedInvoiceUrl?: string | null;
  paymentConfigured?: boolean;
  paymentRouting?: 'not_configured' | 'not_connected' | 'onboarding_incomplete' | 'ready' | null;
  tasks?: Array<{ id: string; title: string; status: string }>;
}

export interface SalesEnvelope {
  items: SalesRecord[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  totals: Record<string, unknown>;
}

export const KIND_META: Record<
  SalesKind,
  { singular: string; plural: string; addLabel: string; statuses: Array<{ id: string; label: string }> }
> = {
  estimates: {
    singular: 'estimate',
    plural: 'estimates',
    addLabel: 'Add estimate',
    statuses: [
      { id: 'all', label: 'All' },
      { id: 'draft', label: 'Draft' },
      { id: 'sent', label: 'Sent' },
      { id: 'approved', label: 'Approved' },
      { id: 'declined', label: 'Declined' },
      { id: 'expired', label: 'Expired' },
    ],
  },
  jobs: {
    singular: 'job',
    plural: 'jobs',
    addLabel: 'Add job',
    statuses: [
      { id: 'all', label: 'All' },
      { id: 'scheduled', label: 'Scheduled' },
      { id: 'in_progress', label: 'In progress' },
      { id: 'completed', label: 'Completed' },
      { id: 'cancelled', label: 'Cancelled' },
    ],
  },
  invoices: {
    singular: 'invoice',
    plural: 'invoices',
    addLabel: 'Add invoice',
    statuses: [
      { id: 'all', label: 'All' },
      { id: 'draft', label: 'Draft' },
      { id: 'sent', label: 'Sent' },
      { id: 'overdue', label: 'Overdue' },
      { id: 'paid', label: 'Paid' },
      { id: 'void', label: 'Void' },
      { id: 'failed', label: 'Failed' },
    ],
  },
};

export function money(cents: number | undefined | null, currency = 'USD'): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format((cents ?? 0) / 100);
  } catch {
    return `${currency} ${((cents ?? 0) / 100).toFixed(2)}`;
  }
}

export function fmtDate(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function fmtDateTime(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function statusLabel(status: string): string {
  return status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function salesJson(res: Response) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export async function salesRequest(url: string, init?: RequestInit) {
  return salesJson(
    await apiFetch(url, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    }),
  );
}

/**
 * Honest Stripe Connect gate copy. A pay link exists only when routing is
 * 'ready' (charges + payouts enabled on the workspace's own connected
 * account) — every other state says so plainly and points at setup.
 */
export function stripeGateText(record: SalesRecord): string | null {
  if (record.status === 'paid' || record.status === 'void') return null;
  switch (record.paymentRouting) {
    case 'ready':
      return record.hostedInvoiceUrl
        ? 'Online payment is on — the pay link goes to your connected Stripe account.'
        : 'Online payment is ready. The pay link is created when this invoice is sent.';
    case 'onboarding_incomplete':
      return 'No pay link yet — finish Stripe payout setup (charges and payouts must both be enabled) in Settings → Integrations. You can still send the invoice and mark it paid manually.';
    case 'not_connected':
      return 'No pay link — connect Stripe payouts in Settings → Integrations so customers can pay online into your account. You can still send the invoice and mark it paid manually.';
    default:
      return 'Online payment is not configured, so this invoice has no pay link. You can still send it and mark it paid manually.';
  }
}
