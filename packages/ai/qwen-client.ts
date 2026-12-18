/**
 * Qwen Client — Stone AIO (single-model launch architecture)
 *
 * ONE model only: hosted `qwen4-35b-a3b` behind an OpenAI-compatible
 * chat-completions API, pinned to the endpoint in QWEN_BASE_URL
 * (Alibaba Cloud Model Studio US Virginia workspace for launch; the
 * same code repoints to a self-hosted vLLM/Ollama endpoint by env
 * change only). No model pool, no provider fallback: if Qwen is
 * unconfigured or down, callers get an honest typed error and the core
 * product keeps working without AI.
 *
 * Fetch-based on purpose — no new SDK dependency. Env:
 *   QWEN_API_KEY   server-side only, never exposed to the frontend
 *   QWEN_BASE_URL  pinned endpoint, e.g. the Model Studio workspace
 *                  compatible-mode base ending in /v1
 *   QWEN_MODEL     optional; when set it must be exactly
 *                  `qwen4-35b-a3b` in launch mode — any other value is
 *                  a config error, never silently honored.
 */

export const QWEN_MODEL_ID = 'qwen4-35b-a3b';

/**
 * Virginia list rates per 1M tokens (blueprint, verified 2026-12-17).
 * Used only to estimate/log per-call cost; billing caps still run on
 * token allowances, not dollars.
 */
export const QWEN_RATES_USD_PER_1M = {
  input: 0.057,
  cachedInput: 0.003,
  output: 0.339,
} as const;

/** AI kill switch is on (AI_KILL_SWITCH=true): AI paused, core product unaffected. */
export class AiKillSwitchError extends Error {
  readonly code = 'ai_kill_switch';
  constructor() {
    super('AI features are temporarily paused by the operator (kill switch). The rest of Stone AIO works normally.');
    this.name = 'AiKillSwitchError';
  }
}

/** True when AI_KILL_SWITCH is exactly "true" (case-insensitive). */
export function isAiKillSwitchOn(source: Record<string, string | undefined> = process.env): boolean {
  return source.AI_KILL_SWITCH?.trim().toLowerCase() === 'true';
}

/** Qwen env vars are missing — AI is honestly unavailable, not broken. */
export class QwenNotConfiguredError extends Error {
  readonly code = 'qwen_not_configured';
  constructor(message: string) {
    super(message);
    this.name = 'QwenNotConfiguredError';
  }
}

/** Qwen env vars are present but invalid (e.g. a non-launch model id). */
export class QwenConfigError extends Error {
  readonly code = 'qwen_config_error';
  constructor(message: string) {
    super(message);
    this.name = 'QwenConfigError';
  }
}

/** The pinned endpoint answered with an error, or the request failed. */
export class QwenProviderError extends Error {
  readonly code: string;
  readonly status?: number;
  readonly retryable: boolean;
  constructor(message: string, opts: { status?: number; code?: string; retryable?: boolean } = {}) {
    super(message);
    this.name = 'QwenProviderError';
    this.status = opts.status;
    this.code = opts.code ?? 'qwen_provider_error';
    this.retryable = opts.retryable ?? false;
  }
}

export interface QwenConfig {
  apiKey: string;
  baseUrl: string;
  model: typeof QWEN_MODEL_ID;
}

/**
 * Resolve and validate Qwen config from an env-like source.
 * Throws QwenNotConfiguredError when key/base URL are absent and
 * QwenConfigError when present-but-invalid (wrong model, bad URL).
 */
export function resolveQwenConfig(source: Record<string, string | undefined>): QwenConfig {
  const apiKey = source.QWEN_API_KEY?.trim();
  const baseUrlRaw = source.QWEN_BASE_URL?.trim();
  const modelRaw = source.QWEN_MODEL?.trim();

  if (modelRaw && modelRaw !== QWEN_MODEL_ID) {
    throw new QwenConfigError(
      `QWEN_MODEL is set to "${modelRaw}", but launch mode runs exactly one model: ${QWEN_MODEL_ID}. ` +
        `Unset QWEN_MODEL or set it to ${QWEN_MODEL_ID}.`,
    );
  }
  if (!apiKey || !baseUrlRaw) {
    const missing = [!apiKey && 'QWEN_API_KEY', !baseUrlRaw && 'QWEN_BASE_URL'].filter(Boolean).join(' and ');
    throw new QwenNotConfiguredError(
      `Qwen AI is not configured on the server (${missing} not set). AI features are unavailable until it is configured.`,
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(baseUrlRaw);
  } catch {
    throw new QwenConfigError('QWEN_BASE_URL is not a valid URL. Set it to the pinned Qwen endpoint base URL (ending in /v1).');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new QwenConfigError('QWEN_BASE_URL must be an http(s) URL.');
  }

  return {
    apiKey,
    baseUrl: baseUrlRaw.replace(/\/+$/, ''),
    model: QWEN_MODEL_ID,
  };
}

/** True when Qwen env is present and valid; false only when unconfigured. Wrong-model config still throws. */
export function isQwenConfigured(source: Record<string, string | undefined>): boolean {
  try {
    resolveQwenConfig(source);
    return true;
  } catch (err) {
    if (err instanceof QwenNotConfiguredError) return false;
    throw err;
  }
}

// ── OpenAI-compatible wire types ─────────────────────────────────────

export type QwenContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export interface QwenToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface QwenMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | QwenContentPart[] | null;
  tool_calls?: QwenToolCall[];
  tool_call_id?: string;
  name?: string;
}

export interface QwenTool {
  type: 'function';
  function: {
    name: string;
    description?: string;
    parameters?: Record<string, unknown>;
  };
}

export interface QwenUsage {
  input: number;
  output: number;
  /** Subset of `input` served from prompt cache (billed at the cached rate). */
  cachedInput: number;
  total: number;
}

export interface ParsedToolCall {
  id: string;
  name: string;
  /** Parsed JSON arguments; {} when the model emitted invalid JSON (see rawArguments). */
  args: Record<string, unknown>;
  rawArguments: string;
}

export interface QwenChatResult {
  text: string;
  toolCalls: ParsedToolCall[];
  usage: QwenUsage;
  finishReason?: string;
  model: string;
  costUsd: number;
}

export interface QwenStreamChunk {
  textDelta: string;
  reasoningDelta: string;
  toolCallDeltas: Array<{
    index: number;
    id?: string;
    nameDelta?: string;
    argumentsDelta?: string;
  }>;
  usage?: QwenUsage;
  finishReason?: string;
}

export interface QwenChatParams {
  messages: QwenMessage[];
  tools?: QwenTool[];
  toolChoice?: 'auto' | 'none' | { type: 'function'; function: { name: string } };
  /** 'json_object' asks the model for a JSON object response. */
  responseFormat?: 'json_object' | 'text';
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Must equal the launch model when provided; anything else is a config error. */
  model?: string;
}

/**
 * Safe token compression: cap total message chars by dropping the
 * oldest non-system messages and truncating oversized tool results
 * (with an explicit marker — never silently). System prompt and the
 * latest user message are always kept. Defaults are generous
 * (~60k tokens) so normal turns are untouched.
 */
export function trimMessagesForModel(
  messages: QwenMessage[],
  opts: { maxChars?: number; maxToolChars?: number } = {},
): QwenMessage[] {
  const maxChars = opts.maxChars ?? 240_000;
  const maxToolChars = opts.maxToolChars ?? 20_000;
  const trimmed = messages.map((m) => {
    if (m.role === 'tool' && typeof m.content === 'string' && m.content.length > maxToolChars) {
      return { ...m, content: `${m.content.slice(0, maxToolChars)}\n[tool result truncated for length]` };
    }
    return m;
  });
  const size = (m: QwenMessage) => (typeof m.content === 'string' ? m.content.length : JSON.stringify(m.content ?? '').length);
  let total = trimmed.reduce((n, m) => n + size(m), 0);
  if (total <= maxChars) return trimmed;
  const out = [...trimmed];
  // Drop oldest non-system messages (keeping tool-call/result pairs
  // consistent by dropping a tool result with its assistant call).
  let i = 0;
  while (total > maxChars && i < out.length) {
    const m = out[i];
    const isLast = i === out.length - 1;
    if (m.role === 'system' || isLast) { i++; continue; }
    total -= size(m);
    out.splice(i, 1);
    // Orphaned tool results for a dropped assistant call must go too.
    if (m.role === 'assistant' && m.tool_calls?.length) {
      const ids = new Set(m.tool_calls.map((t) => t.id));
      for (let j = out.length - 1; j >= i; j--) {
        if (out[j].role === 'tool' && out[j].tool_call_id && ids.has(out[j].tool_call_id as string)) {
          total -= size(out[j]);
          out.splice(j, 1);
        }
      }
    }
  }
  return out;
}

/** Extract usage (incl. cached prompt tokens) from an OpenAI-style usage object. */
export function extractQwenUsage(raw: any): QwenUsage {
  const input = typeof raw?.prompt_tokens === 'number' ? raw.prompt_tokens : 0;
  const output = typeof raw?.completion_tokens === 'number' ? raw.completion_tokens : 0;
  const cachedRaw =
    typeof raw?.prompt_tokens_details?.cached_tokens === 'number'
      ? raw.prompt_tokens_details.cached_tokens
      : typeof raw?.cached_tokens === 'number'
        ? raw.cached_tokens
        : 0;
  const cachedInput = Math.min(Math.max(cachedRaw, 0), input);
  const total = typeof raw?.total_tokens === 'number' ? raw.total_tokens : input + output;
  return { input, output, cachedInput, total };
}

/** Estimated USD cost of one call at the pinned Virginia rates. Estimate only. */
export function estimateQwenCostUsd(usage: QwenUsage): number {
  const uncached = Math.max(usage.input - usage.cachedInput, 0);
  return (
    (uncached * QWEN_RATES_USD_PER_1M.input +
      usage.cachedInput * QWEN_RATES_USD_PER_1M.cachedInput +
      usage.output * QWEN_RATES_USD_PER_1M.output) /
    1_000_000
  );
}

function parseToolCall(raw: any): ParsedToolCall {
  const rawArguments = typeof raw?.function?.arguments === 'string' ? raw.function.arguments : '';
  let args: Record<string, unknown> = {};
  if (rawArguments.trim()) {
    try {
      const parsed = JSON.parse(rawArguments);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) args = parsed;
    } catch {
      // Invalid JSON from the model: args stays {} and rawArguments
      // carries the evidence; the tool layer decides how to fail.
    }
  }
  return {
    id: typeof raw?.id === 'string' && raw.id ? raw.id : '',
    name: typeof raw?.function?.name === 'string' ? raw.function.name : '',
    args,
    rawArguments,
  };
}

type FetchFn = typeof fetch;

export interface QwenClientOptions {
  config: QwenConfig;
  fetchFn?: FetchFn;
  /** Per-request timeout. Default 120s (long tool turns). For streaming it bounds time-to-first-byte; the caller's AbortSignal governs the stream itself. */
  timeoutMs?: number;
  /** Delay before the single same-endpoint retry. Default 500ms; tests set 0. */
  retryDelayMs?: number;
}

const DEFAULT_TIMEOUT_MS = 120_000;

export class QwenClient {
  readonly model = QWEN_MODEL_ID;
  private readonly config: QwenConfig;
  private readonly fetchFn: FetchFn;
  private readonly timeoutMs: number;
  private readonly retryDelayMs: number;

  constructor(options: QwenClientOptions) {
    this.config = options.config;
    this.fetchFn = options.fetchFn ?? fetch;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.retryDelayMs = options.retryDelayMs ?? 500;
  }

  private buildBody(params: QwenChatParams, stream: boolean): Record<string, unknown> {
    if (params.model && params.model !== QWEN_MODEL_ID) {
      throw new QwenConfigError(
        `Requested model "${params.model}" is not available: launch mode runs exactly one model, ${QWEN_MODEL_ID}.`,
      );
    }
    const body: Record<string, unknown> = {
      model: this.config.model,
      messages: params.messages,
      stream,
    };
    if (stream) body.stream_options = { include_usage: true };
    if (params.tools && params.tools.length > 0) {
      body.tools = params.tools;
      body.tool_choice = params.toolChoice ?? 'auto';
    } else if (params.toolChoice) {
      body.tool_choice = params.toolChoice;
    }
    if (params.responseFormat) body.response_format = { type: params.responseFormat };
    if (typeof params.temperature === 'number') body.temperature = params.temperature;
    if (typeof params.maxTokens === 'number') body.max_tokens = params.maxTokens;
    return body;
  }

  /**
   * One HTTP attempt. Retry policy (same pinned endpoint only, once):
   * 5xx responses and network failures. Never retries 4xx, aborts, or
   * timeouts (a timed-out call may still be running/billing upstream).
   */
  private async request(params: QwenChatParams, stream: boolean): Promise<Response> {
    const body = this.buildBody(params, stream);
    const url = `${this.config.baseUrl}/chat/completions`;
    const timeoutMs = params.timeoutMs ?? this.timeoutMs;

    let lastError: QwenProviderError | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0 && this.retryDelayMs > 0) {
        await new Promise((r) => setTimeout(r, this.retryDelayMs));
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(new Error('qwen-timeout')), timeoutMs);
      const onCallerAbort = () => controller.abort(params.signal?.reason);
      if (params.signal) {
        if (params.signal.aborted) controller.abort(params.signal.reason);
        else params.signal.addEventListener('abort', onCallerAbort, { once: true });
      }
      try {
        const res = await this.fetchFn(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.config.apiKey}`,
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (res.ok) return res;

        const detail = await safeErrorDetail(res);
        const err = new QwenProviderError(
          `Qwen request failed (${res.status})${detail ? `: ${detail}` : ''}`,
          { status: res.status, code: providerCodeForStatus(res.status), retryable: res.status >= 500 || res.status === 429 },
        );
        if (res.status >= 500 && attempt === 0) {
          lastError = err;
          continue;
        }
        throw err;
      } catch (err) {
        if (err instanceof QwenProviderError) throw err;
        if (params.signal?.aborted) throw err;
        const isTimeout = controller.signal.aborted;
        const wrapped = new QwenProviderError(
          isTimeout
            ? `Qwen request timed out after ${timeoutMs}ms.`
            : `Could not reach the Qwen endpoint: ${err instanceof Error ? err.message : String(err)}`,
          { code: isTimeout ? 'qwen_timeout' : 'qwen_network_error', retryable: true },
        );
        if (!isTimeout && attempt === 0) {
          lastError = wrapped;
          continue;
        }
        throw wrapped;
      } finally {
        clearTimeout(timer);
        if (params.signal) params.signal.removeEventListener('abort', onCallerAbort);
      }
    }
    throw lastError ?? new QwenProviderError('Qwen request failed.', { retryable: true });
  }

  /** Non-streaming chat completion. */
  async chatCompletion(params: QwenChatParams): Promise<QwenChatResult> {
    const res = await this.request(params, false);
    const data: any = await res.json().catch(() => null);
    if (!data || !Array.isArray(data.choices) || data.choices.length === 0) {
      throw new QwenProviderError('Qwen returned an unexpected response shape (no choices).', {
        code: 'qwen_bad_response',
        retryable: true,
      });
    }
    const choice = data.choices[0];
    const message = choice?.message ?? {};
    const usage = extractQwenUsage(data.usage);
    return {
      text: typeof message.content === 'string' ? message.content : '',
      toolCalls: Array.isArray(message.tool_calls) ? message.tool_calls.map(parseToolCall) : [],
      usage,
      finishReason: typeof choice?.finish_reason === 'string' ? choice.finish_reason : undefined,
      model: typeof data.model === 'string' ? data.model : this.config.model,
      costUsd: estimateQwenCostUsd(usage),
    };
  }

  /**
   * Streaming chat completion (SSE). Yields normalized chunks; tool
   * calls arrive as per-index deltas the caller accumulates. The
   * single retry happens before the first byte only — a stream that
   * dies mid-flight throws instead of silently restarting (which
   * could duplicate tool calls).
   */
  async *streamChatCompletion(params: QwenChatParams): AsyncGenerator<QwenStreamChunk, void, unknown> {
    const res = await this.request(params, true);
    if (!res.body) {
      throw new QwenProviderError('Qwen streaming response had no body.', {
        code: 'qwen_bad_response',
        retryable: true,
      });
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newline: number;
        while ((newline = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          const chunk = parseSseLine(line);
          if (chunk === 'done') return;
          if (chunk) yield chunk;
        }
      }
      const tail = parseSseLine(buffer.trim());
      if (tail && tail !== 'done') yield tail;
    } finally {
      reader.releaseLock();
    }
  }
}

function providerCodeForStatus(status: number): string {
  if (status === 401 || status === 403) return 'qwen_auth_error';
  if (status === 402) return 'qwen_credits_depleted';
  if (status === 429) return 'qwen_rate_limited';
  if (status >= 500) return 'qwen_server_error';
  return 'qwen_provider_error';
}

async function safeErrorDetail(res: Response): Promise<string> {
  try {
    const text = await res.text();
    if (!text) return '';
    try {
      const parsed = JSON.parse(text);
      const msg = parsed?.error?.message ?? parsed?.message;
      if (typeof msg === 'string' && msg) return msg.slice(0, 300);
    } catch {
      /* fall through to raw text */
    }
    return text.slice(0, 300);
  } catch {
    return '';
  }
}

function parseSseLine(line: string): QwenStreamChunk | 'done' | null {
  if (!line || line.startsWith(':')) return null;
  if (!line.startsWith('data:')) return null;
  const payload = line.slice('data:'.length).trim();
  if (!payload) return null;
  if (payload === '[DONE]') return 'done';
  let data: any;
  try {
    data = JSON.parse(payload);
  } catch {
    return null; // keepalive / partial junk line — never crash the stream on it
  }
  const choice = Array.isArray(data.choices) ? data.choices[0] : undefined;
  const delta = choice?.delta ?? {};
  const toolCallDeltas = Array.isArray(delta.tool_calls)
    ? delta.tool_calls.map((tc: any, i: number) => ({
        index: typeof tc?.index === 'number' ? tc.index : i,
        id: typeof tc?.id === 'string' && tc.id ? tc.id : undefined,
        nameDelta: typeof tc?.function?.name === 'string' ? tc.function.name : undefined,
        argumentsDelta: typeof tc?.function?.arguments === 'string' ? tc.function.arguments : undefined,
      }))
    : [];
  return {
    textDelta: typeof delta.content === 'string' ? delta.content : '',
    reasoningDelta: typeof delta.reasoning_content === 'string' ? delta.reasoning_content : '',
    toolCallDeltas,
    usage: data.usage ? extractQwenUsage(data.usage) : undefined,
    finishReason: typeof choice?.finish_reason === 'string' ? choice.finish_reason : undefined,
  };
}
