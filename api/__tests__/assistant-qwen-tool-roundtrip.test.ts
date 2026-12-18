/**
 * Mocked-Qwen integration: assistant orchestrator tool-call round trip.
 *
 * Real orchestrator + real chat engine + real Qwen client; only the
 * network (fetch), DB repo, metering, memory, and tool registry are
 * faked. Round 1: model streams a search_contacts tool call. The
 * orchestrator must gate/execute it, feed the result back as an
 * OpenAI role:'tool' message with the matching tool_call_id, and
 * round 2's text must stream to the client as SSE delta + done with
 * summed token usage. No live key, no network.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QwenClient, resolveQwenConfig } from '../../packages/ai/qwen-client.js';

const { mockFetch, repo, registry } = vi.hoisted(() => ({
  mockFetch: vi.fn(),
  repo: {
    getConversation: vi.fn(),
    getSettings: vi.fn(),
    getWorkspaceSettings: vi.fn(),
    saveUserMessage: vi.fn(),
    createToolCall: vi.fn(),
    updateToolCall: vi.fn(),
    saveAssistantMessage: vi.fn(),
    updateConversation: vi.fn(),
    incrementUsage: vi.fn(),
  },
  registry: {
    getTool: vi.fn(),
    getOpenAIToolDeclarations: vi.fn(),
    execute: vi.fn(),
  },
}));

vi.mock('../../packages/ai/client.js', () => ({
  DEFAULT_MODEL: 'qwen4-35b-a3b',
  tryGetQwenClient: () =>
    new QwenClient({
      config: resolveQwenConfig({
        QWEN_API_KEY: 'test-key-not-real',
        QWEN_BASE_URL: 'https://qwen.example.test/compatible-mode/v1',
      }),
      fetchFn: mockFetch as any,
      retryDelayMs: 0,
    }),
}));

vi.mock('../services/assistant/assistant.repo.js', () => ({ assistantRepo: repo }));
vi.mock('../services/assistant/tools/registry.js', () => ({ toolRegistry: registry }));
vi.mock('../services/assistant/memory.service.js', () => ({
  memoryService: {
    getMemoriesPromptBlock: vi.fn().mockResolvedValue(''),
    maybeExtractMemories: vi.fn().mockResolvedValue(undefined),
  },
}));
vi.mock('../services/assistant/project-context.service.js', () => ({
  getProjectContextBlock: vi.fn().mockResolvedValue(''),
}));
vi.mock('../../infrastructure/database/client.js', () => ({ db: {} }));
vi.mock('../services/agent/metering.js', () => ({
  checkBudget: vi.fn().mockResolvedValue({ allowed: true, used: 0, budget: 1_000_000 }),
  crossedWarningThreshold: vi.fn().mockReturnValue(false),
  budgetExhaustedMessage: vi.fn().mockReturnValue('budget exhausted'),
  budgetWarningMessage: vi.fn().mockReturnValue('budget warning'),
}));

import { AssistantOrchestrator } from '../services/assistant/orchestrator.js';

function sseResponse(lines: string[]): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const line of lines) controller.enqueue(encoder.encode(line));
        controller.close();
      },
    }),
    { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
  );
}

function fakeRes() {
  const writes: string[] = [];
  return {
    writes,
    writableEnded: false,
    setHeader: vi.fn(),
    flushHeaders: vi.fn(),
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
    write: vi.fn((chunk: string) => writes.push(chunk)),
    end: vi.fn(function (this: any) {
      this.writableEnded = true;
    }),
  };
}

describe('orchestrator + Qwen tool-call round trip', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    repo.getConversation.mockResolvedValue({
      id: 'convo-1',
      mode: 'read_only',
      thinking: 'auto',
      title: 'Existing title',
      projectId: null,
      messages: [],
    });
    repo.getSettings.mockResolvedValue({ thinking: 'auto' });
    repo.getWorkspaceSettings.mockResolvedValue({ maxMode: 'full', bulkThreshold: 25, enabled: true });
    repo.saveUserMessage.mockResolvedValue({ id: 'um-1' });
    repo.createToolCall.mockResolvedValue({ id: 'tc-1' });
    repo.updateToolCall.mockResolvedValue({});
    repo.saveAssistantMessage.mockResolvedValue({ id: 'am-1' });
    repo.incrementUsage.mockResolvedValue({});

    registry.getTool.mockReturnValue({
      name: 'search_contacts',
      description: 'Search contacts',
      risk: 'read',
      minimumRole: 'member',
    });
    registry.getOpenAIToolDeclarations.mockReturnValue([
      {
        type: 'function',
        function: {
          name: 'search_contacts',
          description: 'Search contacts',
          parameters: {
            type: 'object',
            properties: { query: { type: 'string' } },
            required: ['query'],
          },
        },
      },
    ]);
    registry.execute.mockResolvedValue({
      toolName: 'search_contacts',
      args: { query: 'Alex' },
      result: [{ name: 'Alex Rivera' }],
    });

    mockFetch
      .mockResolvedValueOnce(
        sseResponse([
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_42","type":"function","function":{"name":"search_contacts","arguments":"{\\"query\\":\\"Alex\\"}"}}]},"finish_reason":"tool_calls"}]}\n\n',
          'data: {"choices":[],"usage":{"prompt_tokens":100,"completion_tokens":20,"prompt_tokens_details":{"cached_tokens":80}}}\n\n',
          'data: [DONE]\n\n',
        ]),
      )
      .mockResolvedValueOnce(
        sseResponse([
          'data: {"choices":[{"delta":{"content":"Found Alex Rivera."},"finish_reason":"stop"}]}\n\n',
          'data: {"choices":[],"usage":{"prompt_tokens":150,"completion_tokens":10}}\n\n',
          'data: [DONE]\n\n',
        ]),
      );
  });

  it('executes the tool, returns role:tool with matching tool_call_id, streams the answer', async () => {
    const res = fakeRes();
    const orchestrator = new AssistantOrchestrator();
    await orchestrator.streamTurn({
      workspaceId: 'ws-1',
      userId: 'user-1',
      userRole: 'member',
      conversationId: 'convo-1',
      content: 'Find Alex',
      res: res as any,
    });

    // Two model rounds, both pinned to the single launch model.
    expect(mockFetch).toHaveBeenCalledTimes(2);
    const body1 = JSON.parse((mockFetch.mock.calls[0] as any[])[1].body);
    const body2 = JSON.parse((mockFetch.mock.calls[1] as any[])[1].body);
    expect(body1.model).toBe('qwen4-35b-a3b');
    expect(body2.model).toBe('qwen4-35b-a3b');
    expect(body1.tools[0].function.parameters.type).toBe('object');
    expect(body1.messages[0].role).toBe('system');

    // Round 2 history: assistant tool_calls + tool result, ids matched.
    const assistantCall = body2.messages.find((m: any) => m.role === 'assistant' && m.tool_calls);
    expect(assistantCall.tool_calls[0]).toMatchObject({
      id: 'call_42',
      function: { name: 'search_contacts', arguments: '{"query":"Alex"}' },
    });
    const toolMsg = body2.messages.find((m: any) => m.role === 'tool');
    expect(toolMsg.tool_call_id).toBe('call_42');
    expect(JSON.parse(toolMsg.content)).toEqual({ output: [{ name: 'Alex Rivera' }] });

    // Tool executed through the registry with parsed args + context.
    expect(registry.execute).toHaveBeenCalledWith(
      'search_contacts',
      { query: 'Alex' },
      expect.objectContaining({ workspaceId: 'ws-1', userId: 'user-1' }),
    );

    // SSE contract preserved: message_start, tool_start, tool_result,
    // delta, done with summed usage (100+150 in, 20+10 out).
    const sse = res.writes.join('');
    expect(sse).toContain('event: message_start');
    expect(sse).toContain('event: tool_start');
    expect(sse).toContain('event: tool_result');
    expect(sse).toContain('Found Alex Rivera.');
    const doneLine = sse.split('\n').find((l) => l.includes('"inputTokens"'));
    expect(JSON.parse(doneLine!.replace('data: ', ''))).toMatchObject({
      assistantMessageId: 'am-1',
      inputTokens: 250,
      outputTokens: 30,
    });

    // Saved assistant message carries the Qwen model id + usage.
    expect(repo.saveAssistantMessage).toHaveBeenCalledWith(
      'ws-1',
      'user-1',
      'convo-1',
      expect.objectContaining({ model: 'qwen4-35b-a3b', inputTokens: 250, outputTokens: 30 }),
    );
  });
});
