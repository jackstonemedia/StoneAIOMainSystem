import { describe, expect, it } from 'vitest';
import { money, statusLabel, stripeGateText, type SalesRecord } from '../salesShared';

const invoice = (over: Partial<SalesRecord>): SalesRecord => ({
  id: 'i1',
  title: 'Invoice — Cooper Plumbing',
  status: 'sent',
  createdAt: '2026-12-20T00:00:00.000Z',
  ...over,
});

describe('sales money + status labels', () => {
  it('formats cents as currency', () => {
    expect(money(123456)).toBe('$1,234.56');
    expect(money(0)).toBe('$0.00');
    expect(money(undefined)).toBe('$0.00');
  });
  it('humanizes statuses', () => {
    expect(statusLabel('in_progress')).toBe('In Progress');
    expect(statusLabel('overdue')).toBe('Overdue');
  });
});

describe('Stripe Connect gate honesty', () => {
  it('no pay link is promised until charges + payouts are enabled', () => {
    expect(stripeGateText(invoice({ paymentRouting: 'not_connected' }))).toContain('No pay link');
    expect(stripeGateText(invoice({ paymentRouting: 'onboarding_incomplete' }))).toContain('No pay link yet');
    expect(stripeGateText(invoice({ paymentRouting: 'not_configured' }))).toContain('no pay link');
    expect(stripeGateText(invoice({ paymentRouting: null }))).toContain('no pay link');
  });
  it('ready routing explains where the money goes', () => {
    expect(
      stripeGateText(invoice({ paymentRouting: 'ready', hostedInvoiceUrl: 'https://pay.example/x' })),
    ).toContain('your connected Stripe account');
    expect(stripeGateText(invoice({ paymentRouting: 'ready', hostedInvoiceUrl: null }))).toContain(
      'created when this invoice is sent',
    );
  });
  it('paid and void invoices show no gate', () => {
    expect(stripeGateText(invoice({ status: 'paid', paymentRouting: 'not_connected' }))).toBeNull();
    expect(stripeGateText(invoice({ status: 'void', paymentRouting: 'not_connected' }))).toBeNull();
  });
});
