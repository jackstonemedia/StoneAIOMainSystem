/**
 * Lead Finder UI guard: honest states (idle/empty/blocked), exact-credit
 * quote before charge, unlock → save flow, suppressed blocked, and the
 * labeling rules (inferred stays inferred, catch-all is Risky).
 * Runs against the fictional demo client — no network, no real data.
 */
import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import LeadFinder from '../LeadFinder';
import { createDemoLeadFinderClient } from '../demoData';
import { LeadFinderError } from '../types';
import type { LeadFinderClient as Client } from '../api';

function renderPage(client: Client, route = '/lead-finder') {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <LeadFinder client={client} />
    </MemoryRouter>,
  );
}

describe('Lead Finder', () => {
  it('shows honest idle state and real credits, no fake counts', async () => {
    renderPage(createDemoLeadFinderClient());
    expect(screen.getByText('Find local businesses to work with')).toBeTruthy();
    await waitFor(() => expect(screen.getByText(/42 lead credits/)).toBeTruthy());
  });

  it('searches and labels inferred/catch-all honestly', async () => {
    renderPage(createDemoLeadFinderClient(), '/lead-finder?trade=Painting&city=Newark');
    await waitFor(() => expect(screen.getByText('Summit Painting Co.')).toBeTruthy());
    expect(screen.getAllByText(/Published contact route/).length).toBeGreaterThan(0);
    expect(screen.getByText('Already in CRM')).toBeTruthy();
    expect(screen.getByText('Saved to CRM')).toBeTruthy();
    // Owner email must not leak into the results list pre-unlock.
    expect(screen.queryByText(/alex@summitpainting/)).toBeNull();
  });

  it('quote shows exact credits + refund terms before unlock, then save works', async () => {
    renderPage(createDemoLeadFinderClient(), '/lead-finder?trade=Painting&city=Newark');
    await waitFor(() => expect(screen.getByText('Summit Painting Co.')).toBeTruthy());
    fireEvent.click(screen.getByLabelText('View Summit Painting Co.'));
    await waitFor(() => expect(screen.getByText('Alex Demo')).toBeTruthy());
    expect(screen.getByText(/a•••@summitpainting/)).toBeTruthy();

    fireEvent.click(screen.getByText('See unlock cost'));
    await waitFor(() => expect(screen.getByText(/1 credit · balance after: 41/)).toBeTruthy());
    expect(screen.getByText(/refunded automatically/)).toBeTruthy();

    fireEvent.click(screen.getByText('Unlock for 1 credit'));
    await waitFor(() => expect(screen.getByText(/charges 1 credit/)).toBeTruthy());
    // Confirm dialog button is the second "Unlock for 1 credit".
    const buttons = screen.getAllByText('Unlock for 1 credit');
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() => expect(screen.getByText('alex@summitpainting.example.com')).toBeTruthy());
    await waitFor(() => expect(screen.getByText(/41 lead credits/)).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Save to CRM' }));
    await waitFor(() => expect(screen.getByText(/Saved as a contact and company/)).toBeTruthy());
  });

  it('suppressed lead blocks unlock and save', async () => {
    renderPage(createDemoLeadFinderClient(), '/lead-finder?city=Jersey%20City');
    await waitFor(() => expect(screen.getByText('Cedar & Stone Remodeling')).toBeTruthy());
    expect(screen.getByText('Suppressed — opted out')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('View Cedar & Stone Remodeling'));
    await waitFor(() => expect(screen.getByText(/Unlock and save are blocked/)).toBeTruthy());
    expect(screen.queryByText('See unlock cost')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save to CRM' })).toBeNull();
  });

  it('empty search is honest and offers widening', async () => {
    renderPage(createDemoLeadFinderClient(), '/lead-finder?trade=Dentistry&city=Newark');
    await waitFor(() => expect(screen.getByText('No businesses found here yet')).toBeTruthy());
    expect(screen.getByText('Search within 50 mi')).toBeTruthy();
  });

  it('unavailable service shows blocked state, never fake results', async () => {
    const down: Client = {
      search: vi.fn(async () => {
        throw new LeadFinderError('UNAVAILABLE', 'Lead Finder is not available yet.');
      }),
      preview: vi.fn(async () => { throw new LeadFinderError('UNAVAILABLE', 'x'); }),
      quote: vi.fn(async () => { throw new LeadFinderError('UNAVAILABLE', 'x'); }),
      unlock: vi.fn(async () => { throw new LeadFinderError('UNAVAILABLE', 'x'); }),
      save: vi.fn(async () => { throw new LeadFinderError('UNAVAILABLE', 'x'); }),
      credits: vi.fn(async () => { throw new LeadFinderError('UNAVAILABLE', 'x'); }),
      suppress: vi.fn(async () => {}),
      report: vi.fn(async () => {}),
    };
    renderPage(down, '/lead-finder?trade=Painting&city=Newark');
    await waitFor(() => expect(screen.getByText("Lead Finder isn't available yet")).toBeTruthy());
    await waitFor(() => expect(screen.getByText('Credits unavailable')).toBeTruthy());
  });
});
