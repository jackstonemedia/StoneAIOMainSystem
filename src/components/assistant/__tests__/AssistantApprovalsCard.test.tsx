/**
 * Phase 2 Slice 3 — approvals card honesty.
 * A failed load must render an error, never "All actions authorized";
 * the badge is the true total, not the page size.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const api = vi.hoisted(() => ({
  listPendingApprovals: vi.fn(),
  approveToolCall: vi.fn(),
  rejectToolCall: vi.fn(),
}));

vi.mock('../../../lib/api/assistant', () => ({ assistantApi: api }));

import { AssistantApprovalsCard } from '../AssistantApprovalsCard';

describe('AssistantApprovalsCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('load failure shows an error, not an all-clear', async () => {
    api.listPendingApprovals.mockRejectedValue(new Error('network down'));
    render(
      <MemoryRouter>
        <AssistantApprovalsCard />
      </MemoryRouter>,
    );
    expect(await screen.findByText(/Approvals could not be loaded/)).toBeInTheDocument();
    expect(screen.queryByText(/All actions authorized/)).toBeNull();
  });

  it('badge and overflow use the true total', async () => {
    api.listPendingApprovals.mockResolvedValue({
      items: [
        { id: 'tc_1', toolName: 'send_email', risk: 'send', args: {} },
        { id: 'tc_2', toolName: 'send_email', risk: 'send', args: {} },
      ],
      total: 9,
    });
    render(
      <MemoryRouter>
        <AssistantApprovalsCard />
      </MemoryRouter>,
    );
    expect(await screen.findByText(/And 7 more waiting — review all 9/)).toBeInTheDocument();
  });

  it('verified empty still shows the all-clear', async () => {
    api.listPendingApprovals.mockResolvedValue({ items: [], total: 0 });
    render(
      <MemoryRouter>
        <AssistantApprovalsCard />
      </MemoryRouter>,
    );
    expect(await screen.findByText(/All actions authorized/)).toBeInTheDocument();
  });
});
