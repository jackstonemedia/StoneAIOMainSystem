import { describe, expect, it } from 'vitest';
import { buildGmailMime } from '../services/channels/gmail.service.js';
import { isBillingBlockedStatus, effectivePaidPlan } from '../services/billing/entitlement.js';

describe('Phase 5 Gmail MIME safety', () => {
  it('strips CRLF header injection from name, subject and recipient', () => {
    const mime = buildGmailMime({
      fromEmail: 'owner@example.com',
      fromName: 'Evil\r\nBcc: victim@example.com',
      to: 'lead@example.com\r\nBcc: victim@example.com',
      subject: 'Hi\r\nBcc: victim@example.com',
      body: 'hello',
      textOnly: true,
    });
    const headers = mime.split('\r\n\r\n')[0];
    expect(headers).not.toMatch(/^Bcc:/m);
    expect(headers.split('\r\n')).toHaveLength(6);
  });

  it('emits RFC 8058 one-click unsubscribe headers when provided', () => {
    const mime = buildGmailMime({
      fromEmail: 'owner@example.com',
      to: 'lead@example.com',
      subject: 'Update',
      body: 'hello',
      textOnly: true,
      listUnsubscribeUrl: 'https://app.example.com/unsubscribe/token',
    });
    expect(mime).toContain('List-Unsubscribe: <https://app.example.com/unsubscribe/token>');
    expect(mime).toContain('List-Unsubscribe-Post: List-Unsubscribe=One-Click');
  });
});

describe('Phase 5 billing entitlement honesty', () => {
  it.each(['past_due', 'incomplete', 'incomplete_expired', 'unpaid', 'canceled', 'paused'])(
    '%s does not grant paid plan',
    (status) => {
      expect(isBillingBlockedStatus(status)).toBe(true);
      expect(effectivePaidPlan('complete', status)).toBe('free');
    },
  );
  it('active and trialing keep paid plan', () => {
    expect(effectivePaidPlan('complete', 'active')).toBe('complete');
    expect(effectivePaidPlan('plus', 'trialing')).toBe('plus');
  });
});
