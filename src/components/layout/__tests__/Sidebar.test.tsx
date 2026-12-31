import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../../../lib/apiClient', () => ({
  apiFetch: vi.fn(async () => ({
    json: async () => [
      { id: 'ws_1', name: 'My Stone AIO Workspace', plan: 'free', effectivePlan: 'complete', entitlementSource: 'platform_admin', role: 'admin', isCurrent: true },
    ],
  })),
}));

import Sidebar from '../Sidebar';

describe('Sidebar (Jack UX 2026-12-19)', () => {
  it('has no Feedback or Discord buttons, and profile shows plan not workspace name', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <Sidebar />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getByText('Complete Plan')).toBeTruthy());
    expect(screen.queryByText('Feedback')).toBeNull();
    expect(screen.queryByText('Discord')).toBeNull();
    expect(screen.queryByText('My Stone AIO Workspace')).toBeNull();
    // Support lives in the profile menu only (2026-12-23), not the sidebar.
    expect(screen.queryByText('Support')).toBeNull();
    fireEvent.click(screen.getByText('Complete Plan'));
    const support = await screen.findByText('Support');
    expect(support.closest('a')?.getAttribute('href')).toBe('https://discord.gg/BWxRQEfFnd');
    expect(screen.queryByText('Feedback')).toBeNull();
    expect(screen.queryByText('Discord')).toBeNull();
  });

  it('no AUTOMATION separator, Workflows in main nav, no profile picture', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <Sidebar />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getByText('Complete Plan')).toBeTruthy());
    expect(screen.queryByText('Automation')).toBeNull();
    expect(screen.getByText('Workflows')).toBeTruthy();
    expect(screen.getByText('Email Marketing')).toBeTruthy();
    expect(screen.queryByAltText('Profile')).toBeNull();
    // Profile row: name + plan, opens menu with copy ID / settings / support.
    fireEvent.click(screen.getByText('Complete Plan'));
    expect(await screen.findByText('Settings')).toBeTruthy();
    expect(screen.getByText('Support')).toBeTruthy();
  });

  // Jack (2026-12-31): no auto-fold on AI home; fold only inside a thread.
  it('stays expanded on AI home, folds in a thread, restores back home', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    function Nav() {
      const navigate = useNavigate();
      return (
        <div>
          <button onClick={() => navigate('/assistant')}>go-home</button>
          <button onClick={() => navigate('/assistant/c/abc123')}>go-thread</button>
          <button onClick={() => navigate('/dashboard')}>go-dashboard</button>
        </div>
      );
    }
    const { container } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/assistant']}>
          <Sidebar />
          <Nav />
          <Routes>
            <Route path="*" element={null} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const aside = () => container.querySelector('aside')!;
    // AI home: expanded labeled sidebar, no auto-fold.
    expect(aside().className).toContain('w-[200px]');
    // Entering a thread folds to the rail.
    fireEvent.click(screen.getByText('go-thread'));
    await waitFor(() => expect(aside().className).toContain('w-[60px]'));
    // Manual expand inside the thread is respected.
    fireEvent.click(screen.getByTitle('Expand sidebar'));
    await waitFor(() => expect(aside().className).toContain('w-[200px]'));
    // Back to AI home stays expanded; thread again folds; dashboard restores.
    fireEvent.click(screen.getByText('go-home'));
    await waitFor(() => expect(aside().className).toContain('w-[200px]'));
    fireEvent.click(screen.getByText('go-thread'));
    await waitFor(() => expect(aside().className).toContain('w-[60px]'));
    fireEvent.click(screen.getByText('go-dashboard'));
    await waitFor(() => expect(aside().className).toContain('w-[200px]'));
  });

  it('direct load into a thread starts folded', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/assistant/c/abc123']}>
          <Sidebar />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(container.querySelector('aside')!.className).toContain('w-[60px]');
  });
});
