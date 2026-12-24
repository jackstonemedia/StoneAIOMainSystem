import { describe, it, expect, vi, beforeEach } from 'vitest';

// Phase 0 truthfulness regression test: when the AI client cannot be built
// (Qwen unconfigured), the copilot must fail honestly — never substitute the
// old hardcoded mock replies.

// Mock the database client
vi.mock('../../../infrastructure/database/client.js', () => {
  return {
    db: {
      conversation: {
        findUnique: vi.fn(),
      },
      // Phase 5: copilot methods check the budget first. The stubbed
      // workspace has no plan (lowest-tier budget) and no usage, so
      // the check allows and the flow reaches the key error below.
      workspace: {
        findUnique: vi.fn().mockResolvedValue({ plan: null }),
      },
      agentTokenUsage: {
        findUnique: vi.fn().mockResolvedValue(null),
      },
    },
  };
});

// Mock generation so it throws the real not-configured error.
vi.mock('../../../packages/ai/generate.js', () => ({
  generateAI: () => {
    throw new Error('Qwen AI is not configured on the server (DEEPINFRA_API_KEY not set).');
  },
}));
vi.mock('../../../packages/ai/client.js', () => ({
  DEFAULT_MODEL: 'Qwen/Qwen4-35B-A3B',
  SUMMARY_MODEL: 'Qwen/Qwen4-35B-A3B',
}));

import { db } from '../../../infrastructure/database/client.js';
import { conversationCopilotService } from '../conversation-copilot.service';

const OLD_MOCK_PHRASES = /look into that|billing issue|Support Team|Stone AIO Team/;

describe('Copilot truthfulness (Phase 0)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (db.conversation.findUnique as any).mockResolvedValue({
      id: 'conv-1',
      workspaceId: 'ws-test',
      contact: { firstName: 'Jane', lastName: 'Doe' },
      messages: [
        { sender: 'Jane', direction: 'inbound', body: 'Hi, I need help with my order.' },
        { sender: 'Support', direction: 'outbound', body: 'Of course — what seems to be the problem?' },
      ],
    });
  });

  it('conversations copilot draft/summary/action-items fail honestly without a key', async () => {
    for (const fn of [
      () => conversationCopilotService.generateDraftReply('conv-1', 'ws-test'),
      () => conversationCopilotService.summarizeConversation('conv-1', 'ws-test'),
      () => conversationCopilotService.extractActionItems('conv-1', 'ws-test'),
    ]) {
      const err = await fn().catch((e) => e);
      expect(err.message).toMatch('not configured');
      expect(err.message).not.toMatch(OLD_MOCK_PHRASES);
    }
  });

  it('workspace guard still fires before any AI call', async () => {
    await expect(conversationCopilotService.generateDraftReply('conv-1', 'ws-other')).rejects.toThrow('Unauthorized');
  });
});
