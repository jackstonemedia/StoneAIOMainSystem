import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// Phase 2 Slice 5 — assistant settings load failure must be visible
// and Save disabled (defaults must never overwrite real settings);
// unenforced fields (voice/speed/notify/pastChatSearch) are hidden.
const getSettings = vi.fn();
const getWorkspaceSettings = vi.fn();
vi.mock('../../../lib/api/assistant', () => ({
  assistantApi: {
    getSettings: (...a: any[]) => getSettings(...a),
    getWorkspaceSettings: (...a: any[]) => getWorkspaceSettings(...a),
    updateSettings: vi.fn(),
    updateWorkspaceSettings: vi.fn(),
    listConversations: vi.fn(async () => ({ items: [] })),
    deleteConversation: vi.fn(),
  },
}));

import AssistantSettingsPage from '../AssistantSettingsPage';

beforeEach(() => vi.clearAllMocks());

describe('AssistantSettingsPage honesty', () => {
  it('load failure shows an error and disables Save', async () => {
    getSettings.mockRejectedValue(new Error('boom'));
    getWorkspaceSettings.mockResolvedValue({ enabled: true, maxMode: 'full', bulkThreshold: 25 });
    render(<MemoryRouter><AssistantSettingsPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText(/boom/)).toBeTruthy());
    const save = screen.getByRole('button', { name: /Save Preferences/ }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
  });

  it('hides unenforced voice/speed/notify/past-chat-search fields', async () => {
    getSettings.mockResolvedValue({
      defaultMode: 'ask', thinking: 'auto', voice: 'default', speed: 1,
      memoryEnabled: true, pastChatSearch: true, notify: {},
    });
    getWorkspaceSettings.mockResolvedValue({ enabled: true, maxMode: 'full', bulkThreshold: 25 });
    render(<MemoryRouter><AssistantSettingsPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText(/Personal Preferences/)).toBeTruthy());
    expect(screen.queryByText(/Voice Character/)).toBeNull();
    expect(screen.queryByText(/Speech Speed/)).toBeNull();
    expect(screen.queryByText(/Past Chat History Search/)).toBeNull();
    expect(screen.queryByText(/Deep research finished/)).toBeNull();
    const save = screen.getByRole('button', { name: /Save Preferences/ }) as HTMLButtonElement;
    expect(save.disabled).toBe(false);
  });
});
