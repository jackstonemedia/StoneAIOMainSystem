import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockChat, mockStream, mockTry } = vi.hoisted(() => ({
  mockChat: vi.fn(),
  mockStream: vi.fn(),
  mockTry: vi.fn(),
}));

vi.mock('../client.js', () => ({
  getQwenClient: () => {
    if (!mockTry()) {
      const err = new Error('Qwen AI is not configured on the server.') as Error & { code: string };
      err.code = 'qwen_not_configured';
      throw err;
    }
    return { chatCompletion: mockChat, streamChatCompletion: mockStream };
  },
  tryGetQwenClient: () => (mockTry() ? { chatCompletion: mockChat } : null),
}));

import { generateAI, tryGenerateAI, streamAI, isAIConfigured } from '../generate.js';

describe('generateAI helper (single Qwen model)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTry.mockReturnValue(true);
    mockChat.mockResolvedValue({
      text: '{"ok":true}',
      toolCalls: [],
      usage: { input: 10, output: 5, cachedInput: 0, total: 15 },
      model: 'qwen4-35b-a3b',
      costUsd: 0.000002,
    });
  });

  it('sends system+prompt, json mode, and schema hint with lowercase types', async () => {
    const res = await generateAI({
      system: 'Be terse.',
      prompt: 'Hi',
      jsonSchema: { type: 'OBJECT', properties: { ok: { type: 'BOOLEAN' } } },
      temperature: 0.2,
    });
    expect(res.text).toBe('{"ok":true}');
    expect(res.model).toBe('qwen4-35b-a3b');
    const arg = mockChat.mock.calls[0][0];
    expect(arg.responseFormat).toBe('json_object');
    expect(arg.messages[0].role).toBe('system');
    expect(arg.messages[0].content).toContain('"type":"object"');
    expect(arg.messages[0].content).not.toContain('OBJECT');
    expect(arg.messages[1]).toEqual({ role: 'user', content: 'Hi' });
  });

  it('tryGenerateAI returns null and isAIConfigured false when unconfigured', async () => {
    mockTry.mockReturnValue(false);
    expect(isAIConfigured()).toBe(false);
    await expect(tryGenerateAI({ prompt: 'Hi' })).resolves.toBeNull();
    await expect(generateAI({ prompt: 'Hi' })).rejects.toThrow('not configured');
  });

  it('streamAI accumulates tool call deltas into the final chunk', async () => {
    mockStream.mockImplementation(async function* () {
      yield { textDelta: 'Hel', reasoningDelta: '', toolCallDeltas: [] };
      yield { textDelta: 'lo', reasoningDelta: '', toolCallDeltas: [{ index: 0, id: 'c1', nameDelta: 'get_', argumentsDelta: '{"q":' }] };
      yield { textDelta: '', reasoningDelta: '', toolCallDeltas: [{ index: 0, nameDelta: 'contacts', argumentsDelta: '"a"}' }], usage: { input: 3, output: 2, cachedInput: 0, total: 5 } };
    });
    const chunks = [];
    for await (const c of streamAI({ prompt: 'Hi' })) chunks.push(c);
    expect(chunks.map((c) => c.text).join('')).toBe('Hello');
    const final = chunks[chunks.length - 1];
    expect(final.toolCalls).toEqual([{ id: 'c1', name: 'get_contacts', args: { q: 'a' }, rawArguments: '{"q":"a"}' }]);
    expect(final.usage?.total).toBe(5);
  });
});
