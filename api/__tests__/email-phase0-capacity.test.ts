/**
 * Email Phase 0: mailbox rotation + Stone 40/day cap are explicit in the
 * capacity API (rotation mode, default cap, per-mailbox sent/cap/remaining).
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('../../infrastructure/database/client.js', () => ({
  db: {
    channelConnection: {
      findMany: vi.fn(async () => [
        {
          id: 'mb1', email: 'owner@example.com', label: null, provider: 'gmail',
          dailySendLimit: 40, sentTodayCount: 39, status: 'ACTIVE', isActive: true,
          lastSentAt: null, consecutiveBounces: 0, minDelaySeconds: 90, maxDelaySeconds: 180,
        },
        {
          id: 'mb2', email: 'sales@example.com', label: null, provider: 'gmail',
          dailySendLimit: 40, sentTodayCount: 40, status: 'ACTIVE', isActive: true,
          lastSentAt: null, consecutiveBounces: 0, minDelaySeconds: 90, maxDelaySeconds: 180,
        },
      ]),
    },
  },
}));

import { getWorkspaceOutreachCapacity, selectNextMailbox } from '../services/email-marketing/mailbox-pool.service.js';

describe('capacity API honesty', () => {
  it('names rotation, the 40/day default cap, and per-mailbox remaining', async () => {
    const cap = await getWorkspaceOutreachCapacity('ws_test');
    expect(cap.rotation).toBe('least-used-first');
    expect(cap.defaultDailySendLimit).toBe(40);
    expect(cap.activeMailboxes).toBe(2);
    expect(cap.totalDailyLimit).toBe(80);
    expect(cap.sentToday).toBe(79);
    expect(cap.remainingToday).toBe(1);
    expect(cap.mailboxes.map((m) => [m.email, m.sentTodayCount, m.dailySendLimit, m.remainingToday])).toEqual([
      ['owner@example.com', 39, 40, 1],
      ['sales@example.com', 40, 40, 0],
    ]);
  });

  it('selection skips a mailbox at its cap', async () => {
    const mailbox = await selectNextMailbox('ws_test');
    expect(mailbox?.email).toBe('owner@example.com');
    expect(mailbox?.remaining).toBe(1);
  });
});
