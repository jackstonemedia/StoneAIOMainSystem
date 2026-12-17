import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

// Phase 3 Slice 3 — public /access/:token page states. The API client
// is mocked at the module boundary; shapes match access.routes.ts.
const accessFetch = vi.fn();
vi.mock('../../lib/accessApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/accessApi')>();
  return { ...actual, accessFetch: (...a: any[]) => accessFetch(...a) };
});
vi.mock('@clerk/clerk-react', () => ({
  useUser: () => ({ isSignedIn: false }),
}));

import AccessPage from '../Access';

function renderAccess() {
  return render(
    <MemoryRouter initialEntries={['/access/sa_testtoken']}>
      <Routes>
        <Route path="/access/:token" element={<AccessPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

const preview = {
  valid: true,
  label: 'Acme Plumbing',
  featurePlan: 'complete',
  durationDays: 30,
  aiTokenCap: 2_500_000,
  linkExpiresAt: null,
  restricted: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
});

describe('Access page', () => {
  it('valid link: 30-day Complete-level, no card, AI cap plain language, day-30 outcome, token-preserving CTAs', async () => {
    accessFetch.mockResolvedValue({ ok: true, status: 200, data: preview, error: null, code: null });
    renderAccess();
    expect(await screen.findByText(/You have beta access/)).toBeInTheDocument();
    expect(screen.getByText(/30 days of Complete-level features, free/)).toBeInTheDocument();
    expect(screen.getByText(/No card required/)).toBeInTheDocument();
    expect(screen.getByText(/2\.5 million AI tokens per month/)).toBeInTheDocument();
    expect(screen.getByText(/moves to the Free plan/)).toBeInTheDocument();
    expect(screen.getByText(/nothing is deleted/)).toBeInTheDocument();
    // Signed out: signup/login CTAs preserve the token.
    const signup = screen.getByText(/Create your account to activate/).closest('a');
    expect(signup?.getAttribute('href')).toBe('/signup?redirect=%2Faccess%2Fsa_testtoken');
    const login = screen.getByText('Log in').closest('a');
    expect(login?.getAttribute('href')).toBe('/login?redirect=%2Faccess%2Fsa_testtoken');
    // Preview was fetched for the token in the URL.
    expect(accessFetch).toHaveBeenCalledWith('/api/access/sa_testtoken/preview');
  });

  it.each([
    ['LINK_NOT_FOUND', 404, 'This access link is not valid.'],
    ['LINK_EXPIRED', 410, 'This access link has expired.'],
    ['LINK_REVOKED', 410, 'This access link has been revoked.'],
    ['LINK_EXHAUSTED', 409, 'This access link has already been fully redeemed.'],
  ])('%s renders its honest state, never the offer', async (code, status, message) => {
    accessFetch.mockResolvedValue({ ok: false, status, data: null, error: message, code });
    renderAccess();
    await waitFor(() => expect(screen.getByText(message)).toBeInTheDocument());
    expect(screen.queryByText(/You have beta access/)).not.toBeInTheDocument();
    expect(screen.getByText(/start on the free plan/i)).toBeInTheDocument();
  });

  it('restricted link says to sign in with the invited email', async () => {
    accessFetch.mockResolvedValue({ ok: true, status: 200, data: { ...preview, restricted: true }, error: null, code: null });
    renderAccess();
    expect(await screen.findByText(/restricted to a specific email/)).toBeInTheDocument();
  });
});
