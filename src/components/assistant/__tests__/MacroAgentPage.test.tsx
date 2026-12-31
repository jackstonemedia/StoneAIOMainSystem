import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AssistantComposer } from '../AssistantComposer';
import { AssistantSidebar } from '../AssistantSidebar';
import { AgentLibrary } from '../AgentLibrary';
import { assistantApi } from '../../../lib/api/assistant';

vi.mock('../../../lib/api/assistant', () => ({
  assistantApi: {
    listProjects: vi.fn(async () => [
      { id: 'p1', name: 'Estimate Chaser', description: 'Chases open estimates', visibility: 'private', archivedAt: null },
      { id: 'p2', name: 'Old Agent', description: 'Archived one', visibility: 'workspace', archivedAt: '2026-12-01T00:00:00Z' },
    ]),
    getWorkspaceSettings: vi.fn(async () => ({
      id: 'w1', workspaceId: 'ws', maxMode: 'full', fullAutonomyRoles: ['owner'],
      requireApprovalFor: { email_send: true, bulk_change: true, destructive_delete: true },
      bulkThreshold: 25, dailyLimits: {}, enabled: true, createdAt: '', updatedAt: '',
    })),
    updateWorkspaceSettings: vi.fn(async (data: any) => ({
      id: 'w1', workspaceId: 'ws', maxMode: 'full', fullAutonomyRoles: ['owner'],
      requireApprovalFor: data.requireApprovalFor,
      bulkThreshold: 25, dailyLimits: {}, enabled: true, createdAt: '', updatedAt: '',
    })),
    createProject: vi.fn(async (data: any) => ({ id: 'p3', ...data })),
    updateProject: vi.fn(async () => ({})),
  },
}));

function renderComposer(input = '') {
  const setInput = vi.fn();
  const onSend = vi.fn();
  render(
    <MemoryRouter>
      <AssistantComposer
        input={input} setInput={setInput} onSend={onSend}
        isStreaming={false} mode="draft" onModeChange={vi.fn()}
        isCenteredEmptyState
      />
    </MemoryRouter>
  );
  return { setInput, onSend };
}

describe('Macro-standard AI Agent composer', () => {
  beforeEach(() => vi.clearAllMocks());

  it('send is disabled until there is text', () => {
    renderComposer('');
    expect(screen.getByLabelText('Send message')).toBeDisabled();
  });

  it('send enables with text and sends on click', () => {
    const { onSend } = renderComposer('Hello agent');
    const send = screen.getByLabelText('Send message');
    expect(send).not.toBeDisabled();
    fireEvent.click(send);
    expect(onSend).toHaveBeenCalledWith('Hello agent', undefined);
  });

  it('+ opens the wide two-line menu from Jack\'s screenshot', () => {
    renderComposer('');
    // + only inside the box; Stone Cloud / Auto below it.
    expect(screen.getByText('Stone Cloud')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Add'));
    expect(screen.getByText('Add photos')).toBeInTheDocument();
    expect(screen.getByText('Images from your device')).toBeInTheDocument();
    expect(screen.getByText('Add files')).toBeInTheDocument();
    expect(screen.getByText('Add from library')).toBeInTheDocument();
    expect(screen.getByText('Skills & commands')).toBeInTheDocument();
    expect(screen.getByText('Add connections')).toBeInTheDocument();
    expect(screen.getByText('Manage connections')).toBeInTheDocument();
    expect(screen.getByText('Project context')).toBeInTheDocument();
  });

  it('model pill opens Stone tiers with a checkmark on the current tier', () => {
    renderComposer('');
    fireEvent.click(screen.getByLabelText('Model'));
    expect(screen.getByText('Stone AI model')).toBeInTheDocument();
    expect(screen.getByText('Fast')).toBeInTheDocument();
    expect(screen.getByText('Deep')).toBeInTheDocument();
    expect(screen.getAllByText('Auto').length).toBeGreaterThan(0);
  });

  it('typing / opens the skills menu', () => {
    renderComposer('/');
    expect(screen.getByText('Skills')).toBeInTheDocument();
    expect(screen.getByText('Draft follow-ups')).toBeInTheDocument();
    expect(screen.getByText('Audit pipeline')).toBeInTheDocument();
  });

  it('typing @ opens mention sections', async () => {
    renderComposer('@');
    expect(screen.getByText('Agents')).toBeInTheDocument();
    expect(screen.getByText('Records')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('Your agents & projects')).toBeInTheDocument());
    expect(screen.getByText('Estimate Chaser')).toBeInTheDocument();
  });
});

describe('Agents library', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows Stone agent cards, your agents, archived, BYO rows', async () => {
    render(
      <MemoryRouter>
        <AgentLibrary onUsePreset={vi.fn()} onUseProject={vi.fn()} />
      </MemoryRouter>
    );
    expect(screen.getByRole('heading', { name: 'Agents' })).toBeInTheDocument();
    expect(screen.getByText('Bring your own API key')).toBeInTheDocument();
    expect(screen.getByText('Anthropic API key')).toBeInTheDocument();
    expect(screen.getByText('Follow-Up Writer')).toBeInTheDocument();
    expect(screen.getByText('Pipeline Auditor')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('Estimate Chaser')).toBeInTheDocument());
    expect(screen.getByText('Archived')).toBeInTheDocument();
    expect(screen.getByText('Old Agent')).toBeInTheDocument();
    expect(screen.getAllByText('Not set').length).toBe(3);
    expect(screen.getByText(/Bring-your-own-key isn’t available/)).toBeInTheDocument();
    expect(screen.getAllByText('Not available').length).toBe(2);
  });

  it('turning on auto-approve requires the confirmation gate first', async () => {
    render(
      <MemoryRouter>
        <AgentLibrary onUsePreset={vi.fn()} onUseProject={vi.fn()} />
      </MemoryRouter>
    );
    const toggle = await screen.findByLabelText('Auto-approve email sends');
    await waitFor(() => expect(toggle).not.toBeDisabled());
    fireEvent.click(toggle);
    // Gate dialog appears; nothing saved yet.
    expect(screen.getByText('Turn on auto-approve')).toBeInTheDocument();
    expect(assistantApi.updateWorkspaceSettings).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Turn on auto-approve'));
    await waitFor(() => expect(assistantApi.updateWorkspaceSettings).toHaveBeenCalledWith({
      requireApprovalFor: { email_send: false, bulk_change: true, destructive_delete: true },
    }));
  });
});

describe('Assistant sidebar', () => {
  it('has Agents title, +New pill, conversations tools, history, Agents/Archived bottom', async () => {
    const onNewChat = vi.fn();
    const onOpenLibrary = vi.fn();
    render(
      <MemoryRouter>
        <AssistantSidebar
          conversations={[{
            id: 'c1', workspaceId: 'ws', userId: 'u1', title: 'Pipeline review',
            mode: 'draft', thinking: 'auto',
            createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
          }]}
          onNewChat={onNewChat}
          onRenameChat={vi.fn(async () => {})}
          onTogglePin={vi.fn(async () => {})}
          onDeleteChat={vi.fn(async () => {})}
          searchQuery=""
          setSearchQuery={vi.fn()}
          mode="draft"
          onModeChange={vi.fn()}
          onOpenLibrary={onOpenLibrary}
        />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByText('New'));
    expect(onNewChat).toHaveBeenCalled();
    expect(screen.getByText('Conversations')).toBeInTheDocument();
    expect(screen.getByLabelText('Sort conversations')).toBeInTheDocument();
    expect(screen.getByLabelText('Group conversations')).toBeInTheDocument();
    expect(screen.getByLabelText('Filter conversations')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Search chats'));
    expect(screen.getByPlaceholderText('Search chats')).toBeInTheDocument();
    // Bottom Agents row opens the library; Archived sits under it.
    const agentsButtons = screen.getAllByText('Agents');
    fireEvent.click(agentsButtons[agentsButtons.length - 1]);
    expect(onOpenLibrary).toHaveBeenCalled();
    expect(screen.getByText('Pipeline review')).toBeInTheDocument();
    expect(screen.getByText('Archived')).toBeInTheDocument();
  });
});

import { AssistantThread } from '../AssistantThread';
import { ThreadMenu } from '../ThreadMenu';

describe('Thread (second measured spec)', () => {
  const msg = (id: string, role: 'user' | 'assistant', text: string) => ({
    id, conversationId: 'c1', userId: role, role,
    parts: [{ type: 'text', text }], searchableText: text, status: 'complete',
    inputTokens: 1200, outputTokens: 800,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  });

  it('user bubble, assistant plain markdown, Working dots with square Stop', () => {
    const onStop = vi.fn();
    const { container } = render(
      <AssistantThread
        messages={[msg('m1', 'user', 'Check my pipeline'), msg('m2', 'assistant', 'Pipeline looks **healthy**.')]}
        isStreaming streamingText="" isThinking
        onRegenerate={vi.fn()} onEditMessage={vi.fn()} onFeedback={vi.fn()} onStop={onStop}
      />
    );
    expect(container.querySelector('.ma-user-bubble')?.textContent).toContain('Check my pipeline');
    expect(screen.getByText('healthy')).toBeInTheDocument();
    expect(screen.getByText('Working')).toBeInTheDocument();
    expect(container.querySelectorAll('.ma-working-dot').length).toBe(3);
    fireEvent.click(screen.getByLabelText('Stop generating'));
    expect(onStop).toHaveBeenCalled();
  });

  it('thread menu shows context ring and real details, rename saves', async () => {
    const onRename = vi.fn(async () => {});
    render(
      <ThreadMenu
        conversation={{
          id: 'c1', workspaceId: 'ws', userId: 'u1', title: 'Pipeline review',
          mode: 'draft', thinking: 'auto',
          createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
        }}
        messages={[msg('m1', 'user', 'Hi'), msg('m2', 'assistant', 'Hello')]}
        mode="draft" thinking="auto"
        onRename={onRename}
        onTogglePin={vi.fn(async () => {})}
        onDelete={vi.fn(async () => {})}
        onShare={vi.fn()}
      />
    );
    expect(screen.getByLabelText(/Context: 4,000 tokens/)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Thread options'));
    expect(screen.getByText('Details')).toBeInTheDocument();
    expect(screen.getByText('4,000')).toBeInTheDocument();
    expect(screen.getByText('scaled to 100k reference')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Rename'));
    fireEvent.change(screen.getByDisplayValue('Pipeline review'), { target: { value: 'Q1 pipeline' } });
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => expect(onRename).toHaveBeenCalledWith('c1', 'Q1 pipeline'));
  });
});

import { WorkLog } from '../WorkLog';

describe('Tool work log', () => {
  it('shows duration, entity chips, expandable changes, waiting approval', () => {
    render(
      <WorkLog entries={[
        {
          id: 't1', toolName: 'create_contact', status: 'done', durationMs: 1240,
          args: { firstName: 'Maria', lastName: 'Lopez', email: 'maria@example.com' },
          result: { contact: { id: 'c9', name: 'Maria Lopez', email: 'maria@example.com' }, message: 'Contact created successfully.' },
        },
        {
          id: 't2', toolName: 'send_email', status: 'waiting_approval',
          args: { recipientEmail: 'maria@example.com', subject: 'Your estimate' },
        },
      ]} />
    );
    expect(screen.getByText(/Worked for/)).toBeInTheDocument();
    expect(screen.getByText('Created contact')).toBeInTheDocument();
    expect(screen.getByText('1.2s')).toBeInTheDocument();
    expect(screen.getByText('Contact: Maria Lopez')).toBeInTheDocument();
    expect(screen.getByText('Waiting for your approval')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Created contact'));
    expect(screen.getByText('Contact created successfully.')).toBeInTheDocument();
    expect(screen.getByText(/Email: maria@example\.com/)).toBeInTheDocument();
    fireEvent.click(screen.getByText('Send email'));
    expect(screen.getByText(/Nothing has run yet/)).toBeInTheDocument();
  });
});
