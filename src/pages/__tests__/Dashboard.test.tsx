/**
 * Dashboard command center guard: money strip from real today payload,
 * Needs-you queue with approve/edit/reject in place (exact copy
 * visible), no AI header button, no section tabs duplicating the
 * sidebar, per-section error is never a zero.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  approveToolCall: vi.fn(),
  rejectToolCall: vi.fn(),
  updateTask: vi.fn(),
  metrics: null as any,
}));

vi.mock('../../lib/apiClient', () => ({ apiFetch: mocks.apiFetch }));
vi.mock('../../lib/api/assistant', () => ({
  assistantApi: { approveToolCall: mocks.approveToolCall, rejectToolCall: mocks.rejectToolCall },
}));
vi.mock('../../lib/api/crm', () => ({ crmApi: { updateTask: mocks.updateTask } }));
vi.mock('../../hooks/useDashboardMetrics', () => ({
  useDashboardMetrics: () => ({
    metrics: mocks.metrics, isLoading: false, isError: false, refetch: vi.fn(),
  }),
}));

import Dashboard, { approvalSummary } from '../Dashboard';

const now = new Date();
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();

function todayPayload(moneyStatus: 'ok' | 'error' = 'ok') {
  return {
    timezone: 'America/Los_Angeles', timezoneSource: 'config', generatedAt: now.toISOString(),
    sections: {
      moneyToday: moneyStatus === 'error'
        ? { status: 'error', count: null, items: [] }
        : {
            status: 'ok', count: 1, items: [], currency: 'USD', currencies: ['USD'],
            collectedTodayCents: 189000, collectedTodayCount: 1,
            owedCents: 150000, owedCount: 1, overdueCents: 150000, overdueCount: 1,
            estimatesAwaitingCents: 540000, estimatesAwaitingCount: 1,
            jobsTodayCount: 2, nextJobAt: hoursAgo(-2),
            collectedItems: [{ id: 'i1', title: 'Heater install', amountCents: 189000, paidAt: hoursAgo(2), contactName: 'Jane Cooper', link: '/crm/opportunities/d1' }],
            owedItems: [{ id: 'i2', title: 'Panel upgrade', amountCents: 150000, dueDate: hoursAgo(72), overdue: true, contactName: 'Chris Becker', link: '/crm/contacts/c2' }],
            estimateItems: [], jobItems: [],
          },
      awaitingReply: { status: 'ok', count: 1, items: [{ id: 't1', source: 'conversation', contactName: 'Jane Cooper', snippet: 'Thursday instead?', waitMinutes: 300, waitingSince: hoursAgo(5), link: '/conversations' }] },
      tasksDue: { status: 'ok', count: 1, overdueCount: 1, items: [{ id: 'task1', title: 'Call Becker', overdue: true, dueDate: hoursAgo(24), contactId: 'c2', contactName: 'Chris Becker', dealTitle: null, link: '/crm/tasks' }] },
      appointmentsToday: { status: 'ok', count: 0, items: [] },
      dealsNeedingNextStep: { status: 'ok', count: 0, items: [] },
      approvals: {
        status: 'ok', count: 1,
        items: [{
          id: 'ap1', toolName: 'send_email', risk: 'send', createdAt: hoursAgo(1), link: '/assistant',
          args: { to: 'jane@example.com', subject: 'Thursday', body: 'Hi Jane, confirming Thursday 9 AM.' },
        }],
      },
      captureHealth: { status: 'ok', count: 0, items: [], sourcesEnabled: 3, sourcesTotal: 4 },
      recipeHealth: { status: 'ok', count: 0, items: [], activeAutomations: 5, errorCount: 0 },
    },
  };
}

function renderDashboard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Dashboard command center', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.metrics = {
      headline: {
        newContacts: { count: 4, total: 100, changePct: null },
        openOpportunities: { count: 3, value: 50000 },
        wonDeals: { count: 2, value: 12000, changePct: 10, wonCountChangePct: null, allTimeValue: 90000 },
        unreadConversations: { count: 1, openThreads: 2 },
        upcomingAppointments: { count: 5 },
      },
      crm: {
        pipelineStages: [{ name: 'New Lead', count: 3, value: 50000, color: '#4A7CC9' }],
        winRate: null, wonDealsCount: 0, lostDealsCount: 0, leadSources: [],
        staleDeals: { count: 0, value: 0, topStale: [] },
        contactsOverTime: [], revenueOverTime: [],
      },
      conversations: { unreadCount: 1, openThreads: 2, avgFirstResponseMinutes: null },
      calendar: { todayAppointmentsCount: 0, thisWeekAppointmentsCount: 5 },
      emailMarketing: {
        sent: 0, delivered: 0, uniqueOpens: 0, uniqueClicks: 0, bounces: 0, unsubscribes: 0,
        openRate: 0, clickRate: 0, lastCampaign: null,
        listGrowth: { newSubscribers: 0, unsubscribes: 0, netGrowth: 0 },
      },
      automations: { activeWorkflows: 5, totalRuns: 10, succeededRuns: 10, failedRuns: 0, successRate: 100, recentFailedRuns: [] },
      activityFeed: [],
    };
    mocks.apiFetch.mockResolvedValue({ ok: true, json: async () => todayPayload() });
    mocks.approveToolCall.mockResolvedValue({ success: true });
    mocks.rejectToolCall.mockResolvedValue({ success: true });
    mocks.updateTask.mockResolvedValue({});
  });

  it('shows today money, ranked queue with exact copy, no AI button, no section tabs', async () => {
    renderDashboard();
    expect(await screen.findByText('$1,890.00', {}, { timeout: 15000 })).toBeInTheDocument();
    expect(screen.getByText('$1,500.00')).toBeInTheDocument();
    expect(screen.getByText(/\$1,500\.00 overdue/)).toBeInTheDocument();
    expect(screen.getByText('Send email to jane@example.com — “Thursday”')).toBeInTheDocument();
    expect(screen.getByText('Hi Jane, confirming Thursday 9 AM.')).toBeInTheDocument();
    expect(screen.queryByText(/Ask Stone AI/)).toBeNull();
    expect(screen.queryByText('CRM & Pipeline')).toBeNull();
    expect(screen.getByText('Nothing booked today.')).toBeInTheDocument();
    expect(screen.getByText(/Win rate: no closed deals yet/)).toBeInTheDocument();
  });

  it('approve and task-done act in place', async () => {
    renderDashboard();
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }, { timeout: 15000 }));
    await waitFor(() => expect(mocks.approveToolCall).toHaveBeenCalledWith('ap1', undefined));
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }, { timeout: 15000 }));
    await waitFor(() => expect(mocks.updateTask).toHaveBeenCalledWith('task1', { status: 'completed' }));
  });

  it('edit opens typed fields and approves with edited args', async () => {
    renderDashboard();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }, { timeout: 15000 }));
    const body = await screen.findByLabelText('Body', {}, { timeout: 15000 });
    fireEvent.change(body, { target: { value: 'Hi Jane, confirming Friday 9 AM instead.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Approve edited' }));
    await waitFor(() => expect(mocks.approveToolCall).toHaveBeenCalledWith('ap1', {
      to: 'jane@example.com', subject: 'Thursday', body: 'Hi Jane, confirming Friday 9 AM instead.',
    }));
  });

  it('money section error is an error, never zero', async () => {
    mocks.apiFetch.mockResolvedValue({ ok: true, json: async () => todayPayload('error') });
    renderDashboard();
    expect(await screen.findByText(/Today's money could not be loaded/, {}, { timeout: 15000 })).toBeInTheDocument();
    expect(screen.queryByText('Collected today')).toBeNull();
  });

  it('approvalSummary never leaks raw JSON', () => {
    expect(approvalSummary('send_email', { to: 'a@b.c', subject: 'Hi' })).toBe('Send email to a@b.c — “Hi”');
    expect(approvalSummary('weird_tool', {})).toBe('AI wants to weird tool');
  });
});
