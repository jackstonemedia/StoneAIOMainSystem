import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../../../lib/apiClient', () => ({
  apiFetch: vi.fn(async (url: string) => ({
    ok: true,
    json: async () =>
      url.includes('unread-count')
        ? { count: 3 }
        : [
            { id: 'ws_1', name: 'My Stone AIO Workspace', plan: 'free', effectivePlan: 'complete', entitlementSource: 'platform_admin', role: 'admin', isCurrent: true },
          ],
  })),
}));

import Sidebar from '../Sidebar';

function renderRail(route = '/conversations') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[route]}>
        <Sidebar />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Sidebar — 56px icon rail (Macro-audit foundation, Jack 2026-12-31)', () => {
  it('rail order matches the refs, Stone destinations kept as labelled items', () => {
    const { container } = renderRail();
    const rail = container.querySelector('aside');
    expect(rail?.className).toContain('w-[var(--ds-rail-w)]');
    const labels = [...container.querySelectorAll('aside [aria-label]')]
      .map((el) => el.getAttribute('aria-label'))
      .filter((l) => l && !['Main', 'Workspace'].includes(l));
    expect(labels.slice(0, 4)).toEqual(['New', 'Search (⌘K)', 'Dashboard', 'Notifications']);
    expect(labels).toContain('CRM');
    expect(labels).toContain('Conversations');
    expect(labels).toContain('Sales');
    expect(labels).toContain('Calendar');
    expect(labels).toContain('Workflows');
    expect(labels).toContain('Email Marketing');
    expect(labels.slice(-4)).toEqual(['More', 'Export', 'Support', 'Settings and profile']);
    expect(screen.queryByText('Feedback')).toBeNull();
    expect(screen.queryByText('Discord')).toBeNull();
    expect(screen.queryByText('Automation')).toBeNull();
    expect(screen.queryByAltText('Profile')).toBeNull();
  });

  it('active item is current page; Inbox carries the unread dot count', async () => {
    renderRail('/conversations');
    const inbox = await screen.findByLabelText('Inbox, 3 unread');
    expect(inbox.getAttribute('aria-current')).toBe('page');
    expect(inbox.className).toContain('bg-[var(--ds-rail-active)]');
    expect(screen.getByLabelText('Dashboard').getAttribute('aria-current')).toBeNull();
  });

  it('profile panel shows plan, workspace switcher, Support, Settings', async () => {
    renderRail();
    fireEvent.click(screen.getByLabelText('Settings and profile'));
    await waitFor(() => expect(screen.getByText('Complete Plan')).toBeTruthy());
    expect(screen.getByText('My Stone AIO Workspace')).toBeTruthy();
    const support = screen.getByText('Support');
    expect(support.closest('a')?.getAttribute('href')).toBe('https://discord.gg/BWxRQEfFnd');
    expect(screen.getByText('Settings')).toBeTruthy();
    expect(screen.getByText('Sign out')).toBeTruthy();
  });

  it('Search rail item opens the command palette; New opens the create menu', () => {
    renderRail();
    const onOpen = vi.fn();
    document.addEventListener('open-command-palette', onOpen);
    fireEvent.click(screen.getByLabelText('Search (⌘K)'));
    expect(onOpen).toHaveBeenCalledOnce();
    document.removeEventListener('open-command-palette', onOpen);
    fireEvent.click(screen.getByLabelText('New'));
    expect(screen.getByRole('menuitem', { name: 'New contact' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'New invoice' })).toBeTruthy();
  });
});
