/**
 * Qwen chat engine conversion tests — mocked Qwen client, no live key.
 * Replaces the Gemini thought-signature suite: tool calls now
 * round-trip by tool_call_id, history parts convert to OpenAI
 * messages/tool_calls/image_url, and unconfigured Qwen is an honest
 * not_available error (no fallback).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ChatEngine } from '../../packages/ai/engine/chat-engine.js';
import { QwenProviderError } from '../../packages/ai/qwen-client.js';

const { mockStream, mockTryGetQwenClient } = vi.hoisted(() => ({
  mockStream: vi.fn(),
  mockTryGetQwenClient: vi.fn(),
}));

vi.mock('../../packages/ai/client.js', () => ({
  tryGetQwenClient: mockTryGetQwenClient,
  DEFAULT_MODEL: 'Qwen/Qwen4-35B-A3B',
}));

async function* chunkStream(chunks: any[]) {
  for (const c of chunks) yield c;
}

function textChunk(text: string, usage?: any) {
  return { textDelta: text, reasoningDelta: '', toolCallDeltas: [], usage };
}

async function collect(engine: ChatEngine, messages: any[] = [{ role: 'user', parts: [{ type: 'text', text: 'hi' }] }], options: any = {}) {
  const events: any[] = [];
  for await (const e of engine.stream(messages, options)) events.push(e);
  return events;
}

describe('Qwen chat engine', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTryGetQwenClient.mockReturnValue({ streamChatCompletion: mockStream });
  });

  it('streams deltas and reports usage incl. cached tokens + cost on done', async () => {
    mockStream.mockReturnValue(
      chunkStream([
        textChunk('Hel'),
        textChunk('lo', { input: 1000, output: 50, cachedInput: 800, total: 1050 }),
      ]),
    );
    const events = await collect(new ChatEngine());
    expect(events.filter((e) => e.type === 'delta').map((e) => e.text).join('')).toBe('Hello');
    const done = events.find((e) => e.type === 'done');
    expect(done.inputTokens).toBe(1000);
    expect(done.outputTokens).toBe(50);
    expect(done.cachedInputTokens).toBe(800);
    expect(done.costUsd).toBeGreaterThan(0);
    expect(done.functionCalls).toBeUndefined();
  });

  it('accumulates fragmented tool-call deltas into complete function_call events', async () => {
    mockStream.mockReturnValue(
      chunkStream([
        {
          textDelta: '',
          reasoningDelta: '',
          toolCallDeltas: [
            { index: 0, id: 'call_1', nameDelta: 'search_', argumentsDelta: '{"que' },
            { index: 1, id: 'call_2', nameDelta: 'list_tasks', argumentsDelta: '{}' },
          ],
        },
        {
          textDelta: '',
          reasoningDelta: '',
          toolCallDeltas: [{ index: 0, nameDelta: 'contacts', argumentsDelta: 'ry":"Alex"}' }],
          usage: { input: 40, output: 16, cachedInput: 0, total: 56 },
        },
      ]),
    );
    const events = await collect(new ChatEngine());
    const calls = events.filter((e) => e.type === 'function_call');
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({ id: 'call_1', name: 'search_contacts', args: { query: 'Alex' } });
    expect(calls[1]).toMatchObject({ id: 'call_2', name: 'list_tasks', args: {} });
    const done = events.find((e) => e.type === 'done');
    expect(done.functionCalls.map((c: any) => c.id)).toEqual(['call_1', 'call_2']);
  });

  it('synthesizes a stable id when the endpoint omits one, and keeps rawArguments on invalid JSON', async () => {
    mockStream.mockReturnValue(
      chunkStream([
        {
          textDelta: '',
          reasoningDelta: '',
          toolCallDeltas: [{ index: 0, nameDelta: 'search_contacts', argumentsDelta: '{oops' }],
        },
      ]),
    );
    const events = await collect(new ChatEngine());
    const call = events.find((e) => e.type === 'function_call');
    expect(call.id).toBe('call_search_contacts_0');
    expect(call.args).toEqual({});
    expect(call.rawArguments).toBe('{oops');
  });

  it('honest not_available error when Qwen is unconfigured — no fallback', async () => {
    mockTryGetQwenClient.mockReturnValue(null);
    const events = await collect(new ChatEngine());
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'error', code: 'not_available', retryable: false });
    expect(events[0].message).not.toMatch(/Google|Gemini/);
    expect(mockStream).not.toHaveBeenCalled();
  });

  it('maps provider errors to honest codes (credits / rate limit / auth)', async () => {
    for (const [providerCode, engineCode, retryable] of [
      ['qwen_credits_depleted', 'credits_depleted', false],
      ['qwen_rate_limited', 'rate_limited', true],
      ['qwen_auth_error', 'auth_error', false],
    ] as const) {
      mockStream.mockImplementation(() => {
        throw new QwenProviderError('boom', { code: providerCode, retryable });
      });
      const events = await collect(new ChatEngine());
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ type: 'error', code: engineCode, retryable });
      expect(events[0].message).not.toMatch(/Google|Gemini|ai\.studio/);
    }
  });

  it('formatMessages converts tool round-trip history to assistant tool_calls + role tool', () => {
    const engine = new ChatEngine();
    const out = (engine as any).formatMessages(
      [
        { role: 'user', parts: [{ type: 'text', text: 'Find Alex' }] },
        {
          role: 'assistant',
          parts: [{ type: 'function_call', id: 'call_1', name: 'search_contacts', args: { query: 'Alex' } }],
        },
        {
          role: 'user',
          parts: [
            {
              type: 'function_response',
              id: 'call_1',
              name: 'search_contacts',
              response: { output: [{ name: 'Alex Rivera' }] },
            },
          ],
        },
      ],
      'System prompt here',
    );
    expect(out[0]).toEqual({ role: 'system', content: 'System prompt here' });
    expect(out[1]).toEqual({ role: 'user', content: 'Find Alex' });
    expect(out[2].role).toBe('assistant');
    expect(out[2].tool_calls).toEqual([
      {
        id: 'call_1',
        type: 'function',
        function: { name: 'search_contacts', arguments: '{"query":"Alex"}' },
      },
    ]);
    expect(out[3].role).toBe('tool');
    expect(out[3].tool_call_id).toBe('call_1');
    expect(JSON.parse(out[3].content)).toEqual({ output: [{ name: 'Alex Rivera' }] });
  });

  it('formatMessages tolerates legacy Gemini-era parts: signatures dropped, ids synthesized and matched', () => {
    const engine = new ChatEngine();
    const out = (engine as any).formatMessages([
      {
        role: 'assistant',
        parts: [
          { type: 'function_call', name: 'search_contacts', args: { query: 'Alex' }, thoughtSignature: 'sig-1' },
        ],
      },
      {
        role: 'user',
        parts: [{ type: 'function_response', name: 'search_contacts', response: { output: [] } }],
      },
    ]);
    expect(JSON.stringify(out)).not.toContain('sig-1');
    expect(out[0].tool_calls[0].id).toBeTruthy();
    expect(out[1].tool_call_id).toBe(out[0].tool_calls[0].id);
  });
});
