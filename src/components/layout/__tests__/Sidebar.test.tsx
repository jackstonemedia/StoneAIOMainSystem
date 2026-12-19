import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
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
  });
});
