/**
 * Qwen single-model client — mocked fetch only, no live key, no network.
 * Pins: request shape, streaming SSE parse, tool-call parse, JSON mode,
 * usage/cached-token + cost math, not-configured honesty, wrong-model
 * rejection, and retry-once (5xx/network, same endpoint only).
 */
import { describe, it, expect, vi } from 'vitest';
import {
  QWEN_MODEL_ID,
  QwenClient,
  QwenConfigError,
  QwenNotConfiguredError,
  QwenProviderError,
  estimateQwenCostUsd,
  extractQwenUsage,
  isQwenConfigured,
  resolveQwenConfig,
  isAiKillSwitchOn,
  AiKillSwitchError,
  trimMessagesForModel,
} from '../qwen-client.js';

const CONFIG = resolveQwenConfig({ DEEPINFRA_API_KEY: 'test-key-not-real' });

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function sseResponse(lines: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const line of lines) controller.enqueue(encoder.encode(line));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

function makeClient(fetchFn: any) {
  return new QwenClient({ config: CONFIG, fetchFn, retryDelayMs: 0 });
}

describe('resolveQwenConfig', () => {
  it('defaults to DeepInfra endpoint + model with only the key set', () => {
    expect(CONFIG.model).toBe('Qwen/Qwen4-35B-A3B');
    expect(CONFIG.baseUrl).toBe('https://api.deepinfra.com/v1/openai');
    expect(resolveQwenConfig({ DEEPINFRA_API_KEY: 'k', QWEN_BASE_URL: 'https://api.deepinfra.com/v1/openai/', QWEN_MODEL: QWEN_MODEL_ID }).model).toBe(QWEN_MODEL_ID);
    // Legacy Alibaba vars migrate: old key name + old model id map to DeepInfra.
    expect(resolveQwenConfig({ QWEN_API_KEY: 'k', QWEN_MODEL: 'qwen4-35b-a3b' }).model).toBe(QWEN_MODEL_ID);
  });

  it('throws the honest not-configured error when key or base URL is missing', () => {
    expect(() => resolveQwenConfig({})).toThrow(QwenNotConfiguredError);
    expect(() => resolveQwenConfig({})).toThrow(/DEEPINFRA_API_KEY/);
    expect(isQwenConfigured({})).toBe(false);
    expect(isQwenConfigured({ DEEPINFRA_API_KEY: 'k' })).toBe(true);
  });

  it('rejects any non-launch model with a config error (one model only)', () => {
    expect(() =>
      resolveQwenConfig({ DEEPINFRA_API_KEY: 'k', QWEN_MODEL: 'qwen3-max' }),
    ).toThrow(QwenConfigError);
    expect(() =>
      resolveQwenConfig({ DEEPINFRA_API_KEY: 'k', QWEN_MODEL: 'gemini-3.8-flash' }),
    ).toThrow(/exactly one model/);
    // Wrong-model is loud even through the boolean probe.
    expect(() => isQwenConfigured({ QWEN_MODEL: 'something-else' })).toThrow(QwenConfigError);
  });

  it('rejects any non-DeepInfra base URL (host pinned, no pool)', () => {
    expect(() => resolveQwenConfig({ DEEPINFRA_API_KEY: 'k', QWEN_BASE_URL: 'not a url' })).toThrow(QwenConfigError);
    expect(() => resolveQwenConfig({ DEEPINFRA_API_KEY: 'k', QWEN_BASE_URL: 'https://dashscope-us.aliyuncs.com/compatible-mode/v1' })).toThrow(/DeepInfra/);
  });
});

describe('chatCompletion request shape', () => {
  it('posts OpenAI-compatible chat completions to the pinned endpoint with bearer auth', async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({
        model: QWEN_MODEL_ID,
        choices: [{ message: { role: 'assistant', content: 'Hello' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 },
      }),
    );
    const client = makeClient(fetchFn);
    const result = await client.chatCompletion({
      messages: [
        { role: 'system', content: 'Be brief.' },
        { role: 'user', content: 'Hi' },
      ],
      temperature: 0.2,
      maxTokens: 500,
    });

    expect(result.text).toBe('Hello');
    expect(result.usage).toEqual({ input: 100, output: 20, cachedInput: 0, total: 120 });

    const [url, init] = fetchFn.mock.calls[0] as any[];
    expect(url).toBe('https://api.deepinfra.com/v1/openai/chat/completions');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer test-key-not-real');
    const body = JSON.parse(init.body);
    expect(body.model).toBe(QWEN_MODEL_ID);
    expect(body.stream).toBe(false);
    expect(body.temperature).toBe(0.2);
    expect(body.max_tokens).toBe(500);
    expect(body.reasoning_effort).toBe('low');
    expect(body.enable_thinking).toBeUndefined();
    expect(body.messages).toHaveLength(2);
  });

  it('sends tools + tool_choice and parses tool calls with JSON args', async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({
        choices: [
          {
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [
                {
                  id: 'call_1',
                  type: 'function',
                  function: { name: 'search_contacts', arguments: '{"query":"Alex","limit":5}' },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
        usage: { prompt_tokens: 50, completion_tokens: 10 },
      }),
    );
    const client = makeClient(fetchFn);
    const result = await client.chatCompletion({
      messages: [{ role: 'user', content: 'Find Alex' }],
      tools: [
        {
          type: 'function',
          function: {
            name: 'search_contacts',
            description: 'Search contacts',
            parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
          },
        },
      ],
    });

    const body = JSON.parse((fetchFn.mock.calls[0] as any[])[1].body);
    expect(body.tools[0].function.parameters.type).toBe('object');
    expect(body.tool_choice).toBe('auto');
    expect(result.toolCalls).toEqual([
      { id: 'call_1', name: 'search_contacts', args: { query: 'Alex', limit: 5 }, rawArguments: '{"query":"Alex","limit":5}' },
    ]);
    expect(result.finishReason).toBe('tool_calls');
  });

  it('keeps rawArguments when the model emits invalid JSON args', async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({
        choices: [
          {
            message: {
              tool_calls: [{ id: 'c1', type: 'function', function: { name: 'x', arguments: '{oops' } }],
            },
          },
        ],
      }),
    );
    const result = await makeClient(fetchFn).chatCompletion({ messages: [{ role: 'user', content: 'hi' }] });
    expect(result.toolCalls[0].args).toEqual({});
    expect(result.toolCalls[0].rawArguments).toBe('{oops');
  });

  it('JSON mode sends response_format json_object', async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({ choices: [{ message: { content: '{"ok":true}' } }], usage: {} }),
    );
    const result = await makeClient(fetchFn).chatCompletion({
      messages: [{ role: 'user', content: 'Return JSON' }],
      responseFormat: 'json_object',
    });
    const body = JSON.parse((fetchFn.mock.calls[0] as any[])[1].body);
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(JSON.parse(result.text)).toEqual({ ok: true });
  });

  it('rejects a per-request non-launch model before any network call', async () => {
    const fetchFn = vi.fn();
    await expect(
      makeClient(fetchFn).chatCompletion({ messages: [{ role: 'user', content: 'hi' }], model: 'qwen3-max' }),
    ).rejects.toThrow(QwenConfigError);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('usage + cost', () => {
  it('extracts cached tokens from prompt_tokens_details and clamps to input', () => {
    expect(
      extractQwenUsage({ prompt_tokens: 1000, completion_tokens: 100, prompt_tokens_details: { cached_tokens: 700 } }),
    ).toEqual({ input: 1000, output: 100, cachedInput: 700, total: 1100 });
    expect(extractQwenUsage({ prompt_tokens: 10, completion_tokens: 1, cached_tokens: 999 }).cachedInput).toBe(10);
    expect(extractQwenUsage(undefined)).toEqual({ input: 0, output: 0, cachedInput: 0, total: 0 });
  });

  it('cost math uses DeepInfra rates: uncached/cached input + output', () => {
    // 1M uncached in + 1M out = 0.06 + 0.36
    expect(estimateQwenCostUsd({ input: 1_000_000, output: 1_000_000, cachedInput: 0, total: 2_000_000 })).toBeCloseTo(0.42, 9);
    // Fully cached 1M in + 0 out = 0.003
    expect(estimateQwenCostUsd({ input: 1_000_000, output: 0, cachedInput: 1_000_000, total: 1_000_000 })).toBeCloseTo(0.003, 9);
    // 7.5M in / 2.5M out uncached = $1.35 (10M-token heavy user)
    expect(estimateQwenCostUsd({ input: 7_500_000, output: 2_500_000, cachedInput: 0, total: 10_000_000 })).toBeCloseTo(1.35, 9);
  });
});

describe('streamChatCompletion SSE parse', () => {
  it('parses text deltas, tool-call deltas, usage, and [DONE] across split chunks', async () => {
    const fetchFn = vi.fn(async () =>
      sseResponse([
        'data: {"choices":[{"delta":{"role":"assistant","content":"Hel"},"finish_reason":null}]}\n',
        '\ndata: {"choices":[{"delta":{"content":"lo"},"finish_reason":null}]}\n\n',
        ': keepalive\n\n',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_9","type":"function","function":{"name":"search_","arguments":"{\\"que"}}]},"finish_reason":null}]}\n\n',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"contacts","arguments":"ry\\":\\"Alex\\"}"}}]},"finish_reason":"tool_calls"}]}\n\n',
        'data: {"choices":[],"usage":{"prompt_tokens":42,"completion_tokens":7,"prompt_tokens_details":{"cached_tokens":30}}}\n\n',
        'data: [DONE]\n\n',
      ]),
    );
    const client = makeClient(fetchFn);
    const chunks: any[] = [];
    for await (const c of client.streamChatCompletion({ messages: [{ role: 'user', content: 'hi' }] })) {
      chunks.push(c);
    }

    const body = JSON.parse((fetchFn.mock.calls[0] as any[])[1].body);
    expect(body.stream).toBe(true);
    expect(body.stream_options).toEqual({ include_usage: true });

    expect(chunks.map((c) => c.textDelta).join('')).toBe('Hello');
    const toolDeltas = chunks.flatMap((c) => c.toolCallDeltas);
    expect(toolDeltas[0]).toMatchObject({ index: 0, id: 'call_9', nameDelta: 'search_' });
    expect(toolDeltas.map((d: any) => d.nameDelta ?? '').join('')).toBe('search_contacts');
    expect(toolDeltas.map((d: any) => d.argumentsDelta ?? '').join('')).toBe('{"query":"Alex"}');
    const usageChunk = chunks.find((c) => c.usage);
    expect(usageChunk.usage).toEqual({ input: 42, output: 7, cachedInput: 30, total: 49 });
    expect(chunks.some((c) => c.finishReason === 'tool_calls')).toBe(true);
  });
});

describe('retry + provider errors', () => {
  it('retries once on 5xx against the same endpoint, then succeeds', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: { message: 'upstream boom' } }, 503))
      .mockResolvedValueOnce(jsonResponse({ choices: [{ message: { content: 'ok' } }], usage: {} }));
    const result = await makeClient(fetchFn).chatCompletion({ messages: [{ role: 'user', content: 'hi' }] });
    expect(result.text).toBe('ok');
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect((fetchFn.mock.calls[0] as any[])[0]).toBe((fetchFn.mock.calls[1] as any[])[0]);
  });

  it('retries once on network failure, then gives up honestly', async () => {
    const fetchFn = vi.fn().mockRejectedValue(new Error('socket hang up'));
    await expect(
      makeClient(fetchFn).chatCompletion({ messages: [{ role: 'user', content: 'hi' }] }),
    ).rejects.toMatchObject({ name: 'QwenProviderError', code: 'qwen_network_error', retryable: true });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('does not retry 4xx; classifies auth/credits/rate-limit', async () => {
    for (const [status, code] of [
      [401, 'qwen_auth_error'],
      [402, 'qwen_credits_depleted'],
    ] as const) {
      const fetchFn = vi.fn(async () => jsonResponse({ error: { message: 'nope' } }, status));
      const err = await makeClient(fetchFn)
        .chatCompletion({ messages: [{ role: 'user', content: 'hi' }] })
        .catch((e) => e);
      expect(err).toBeInstanceOf(QwenProviderError);
      expect(err.code).toBe(code);
      expect(err.status).toBe(status);
      expect(fetchFn).toHaveBeenCalledTimes(1);
    }
  });

  it('retries 429 with bounded backoff, then succeeds / exhausts honestly', async () => {
    const okFetch = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'busy' } }), { status: 429, headers: { 'Retry-After': '0' } }))
      .mockResolvedValueOnce(jsonResponse({ choices: [{ message: { content: 'ok' } }], usage: {} }));
    expect((await makeClient(okFetch).chatCompletion({ messages: [{ role: 'user', content: 'hi' }] })).text).toBe('ok');
    expect(okFetch).toHaveBeenCalledTimes(2);
    const busyFetch = vi.fn(async () => new Response(JSON.stringify({ error: { message: 'busy' } }), { status: 429, headers: { 'Retry-After': '0' } }));
    await expect(makeClient(busyFetch).chatCompletion({ messages: [{ role: 'user', content: 'hi' }] }))
      .rejects.toMatchObject({ code: 'qwen_rate_limited', status: 429, retryable: true });
    expect(busyFetch).toHaveBeenCalledTimes(3);
  });

  it('times out without retrying', async () => {
    const fetchFn = vi.fn(
      (_url: string, init: any) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    const client = new QwenClient({ config: CONFIG, fetchFn: fetchFn as any, retryDelayMs: 0, timeoutMs: 20 });
    await expect(client.chatCompletion({ messages: [{ role: 'user', content: 'hi' }] })).rejects.toMatchObject({
      code: 'qwen_timeout',
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});

describe('kill switch + token compression (slice 4)', () => {
  it('kill switch is on only for exact "true"', () => {
    expect(isAiKillSwitchOn({ AI_KILL_SWITCH: 'true' })).toBe(true);
    expect(isAiKillSwitchOn({ AI_KILL_SWITCH: ' TRUE ' })).toBe(true);
    expect(isAiKillSwitchOn({ AI_KILL_SWITCH: '1' })).toBe(false);
    expect(isAiKillSwitchOn({})).toBe(false);
    expect(new AiKillSwitchError().code).toBe('ai_kill_switch');
    expect(new AiKillSwitchError().message).toMatch(/temporarily paused/);
  });

  it('trim keeps system + latest, drops oldest, truncates tool results with marker', () => {
    const messages = [
      { role: 'system' as const, content: 'sys' },
      { role: 'user' as const, content: 'x'.repeat(500) },
      { role: 'assistant' as const, content: null, tool_calls: [{ id: 'c1', type: 'function' as const, function: { name: 't', arguments: '{}' } }] },
      { role: 'tool' as const, tool_call_id: 'c1', content: 'y'.repeat(500) },
      { role: 'user' as const, content: 'latest' },
    ];
    const out = trimMessagesForModel(messages, { maxChars: 200, maxToolChars: 50 });
    expect(out[0].content).toBe('sys');
    expect(out[out.length - 1].content).toBe('latest');
    // No orphaned tool result without its assistant call.
    const callIds = new Set(out.flatMap((m) => m.tool_calls?.map((t) => t.id) ?? []));
    for (const m of out) if (m.role === 'tool') expect(callIds.has(m.tool_call_id as string)).toBe(true);
    const tool = out.find((m) => m.role === 'tool');
    if (tool) expect(tool.content).toContain('[tool result truncated for length]');
  });

  it('trim is a no-op for normal-sized turns', () => {
    const messages = [
      { role: 'system' as const, content: 'sys' },
      { role: 'user' as const, content: 'hello' },
    ];
    expect(trimMessagesForModel(messages)).toEqual(messages);
  });
});
