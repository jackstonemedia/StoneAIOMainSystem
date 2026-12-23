import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import PublicBookingPage from '../PublicBookingPage';

// Production smoke 2026-12-23: /book with no slug (and unknown slugs)
// rendered a generic "Discovery Session" + live calendar over a
// "Failed to load scheduling page" banner — a fake bookable page.
// It must say plainly that the link is not available.
describe('PublicBookingPage honesty', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('no slug: honest unavailable, no fake calendar or durations', async () => {
    render(
      <MemoryRouter initialEntries={['/book']}>
        <Routes>
          <Route path="/book" element={<PublicBookingPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText('This booking link is not available')).toBeInTheDocument();
    expect(screen.queryByText(/Discovery Session/)).toBeNull();
    expect(screen.queryByText(/Available to book/)).toBeNull();
    expect(screen.queryByText(/Meeting Length/)).toBeNull();
  });

  it('unknown slug (booking-info 404): honest unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })));
    render(
      <MemoryRouter initialEntries={['/book/no-such-business']}>
        <Routes>
          <Route path="/book/:slug" element={<PublicBookingPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText('This booking link is not available')).toBeInTheDocument();
    expect(screen.queryByText(/Discovery Session/)).toBeNull();
    expect(screen.queryByText(/Failed to load scheduling page/)).toBeNull();
  });
});
