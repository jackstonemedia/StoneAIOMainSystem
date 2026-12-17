import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// Phase 3 Slice 3 — in-app beta countdown banner: server message only,
// dismissible per milestone.
const accessFetch = vi.fn();
vi.mock('../../../lib/accessApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/accessApi')>();
  return { ...actual, accessFetch: (...a: any[]) => accessFetch(...a) };
});

import BetaAccessBanner from '../BetaAccessBanner';

const statusWith = (reminder: any) => ({
  ok: true,
  status: 200,
  error: null,
  code: null,
  data: {
    source: 'grant',
    effectivePlan: 'complete',
    paidPlan: 'free',
    billingBlocked: false,
    grant: { id: 'grant-1', featurePlan: 'complete', aiTokenCap: 2_500_000, startsAt: '2026-12-17T00:00:00Z', endsAt: '2027-01-16T00:00:00Z' },
    reminder,
    isPlatformAdmin: false,
  },
});

const day25 = {
  state: 'active', grantId: 'grant-1', featurePlan: 'complete', aiTokenCap: 2_500_000,
  startsAt: '2026-12-17T00:00:00Z', endsAt: '2027-01-16T00:00:00Z', daysRemaining: 5,
  milestone: 'day25',
  message: 'Your beta access ends in 5 days. Pick a plan to keep everything running — your data stays either way.',
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

describe('BetaAccessBanner', () => {
  it('shows the server day-25 message with a plans link, dismiss hides it', async () => {
    accessFetch.mockResolvedValue(statusWith(day25));
    render(<MemoryRouter><BetaAccessBanner /></MemoryRouter>);
    expect(await screen.findByText(/Your beta access ends in 5 days/)).toBeInTheDocument();
    expect(screen.getByText('View plans').closest('a')?.getAttribute('href')).toBe('/settings?tab=billing');
    fireEvent.click(screen.getByLabelText('Dismiss beta access reminder'));
    await waitFor(() => expect(screen.queryByText(/Your beta access ends/)).not.toBeInTheDocument());
    expect(localStorage.getItem('stone-aio-beta-banner-grant-1-day25')).toBe('1');
  });

  it('renders nothing when the server sends no milestone message', async () => {
    accessFetch.mockResolvedValue(statusWith({ ...day25, milestone: null, message: null, daysRemaining: 20 }));
    const { container } = render(<MemoryRouter><BetaAccessBanner /></MemoryRouter>);
    await waitFor(() => expect(accessFetch).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });

  it('renders nothing on a failed status fetch (never invents copy)', async () => {
    accessFetch.mockResolvedValue({ ok: false, status: 500, data: null, error: 'boom', code: null });
    const { container } = render(<MemoryRouter><BetaAccessBanner /></MemoryRouter>);
    await waitFor(() => expect(accessFetch).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });
});
