/**
 * Qwen Chat Engine — Stone AIO (single-model launch architecture)
 *
 * Converts the orchestrator's internal history parts into OpenAI-style
 * messages for Qwen/Qwen4-35B-A3B on DeepInfra (packages/ai/qwen-client.ts) and
 * yields typed stream events. The orchestrator contract is unchanged:
 * delta / thought_summary / function_call / done / error events, with
 * approvals, modes, tool permissions, sanitizer, memory/project
 * isolation, and metering all living above this layer.
 *
 * Gemini concepts are gone: no contents/parts wire format, no
 * inlineData, no thought signatures. Tool calls round-trip by
 * tool_call_id; images go as image_url data URIs.
 */

import { tryGetQwenClient } from '../client.js';
import {
  QWEN_MODEL_ID,
  QwenConfigError,
  QwenProviderError,
  estimateQwenCostUsd,
  trimMessagesForModel,
  type QwenContentPart,
  type QwenMessage,
  type QwenTool,
  type QwenUsage,
} from '../qwen-client.js';
import { estimateTokens, type TokenUsage } from '../usage.js';

export interface ChatEngineMessagePart {
  type: string;
  text?: string;
  /** Tool-call id (function_call / function_response parts). */
  id?: string;
  name?: string;
  args?: Record<string, unknown>;
  response?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface ChatEngineMessage {
  role: 'user' | 'assistant' | 'system' | 'model';
  parts: ChatEngineMessagePart[] | string;
}

export interface ChatStreamOptions {
  /** Must be Qwen/Qwen4-35B-A3B when provided — launch runs one model. */
  model?: string;
  systemPrompt?: string;
  /** Maps to DeepInfra reasoning_effort: auto->low, extended->high, off/none->none. */
  thinking?: 'auto' | 'extended' | string;
  signal?: AbortSignal;
  tools?: QwenTool[];
}

export interface FunctionCallPayload {
  id: string;
  name: string;
  args: Record<string, unknown>;
  /** Present when the model's arguments were not valid JSON (args is {} then). */
  rawArguments?: string;
}

export type EngineStreamEvent =
  | { type: 'delta'; text: string }
  | { type: 'thought_summary'; text: string }
  | { type: 'function_call'; id: string; name: string; args: Record<string, unknown>; rawArguments?: string }
  | {
      type: 'done';
      inputTokens: number;
      outputTokens: number;
      /** Subset of inputTokens served from prompt cache, when reported. */
      cachedInputTokens?: number;
      /** Estimated USD cost of the call at pinned-endpoint rates. */
      costUsd?: number;
      fullText: string;
      functionCalls?: FunctionCallPayload[];
    }
  | { type: 'error'; code: string; message: string; retryable: boolean };

export class ChatEngine {
  readonly model = QWEN_MODEL_ID;

  /**
   * Formats internal conversation messages into OpenAI-style messages.
   * Legacy stored parts (Gemini-era, incl. thoughtSignature fields) are
   * tolerated: signatures are dropped, missing tool-call ids are
   * synthesized deterministically and matched to their responses.
   */
  private formatMessages(messages: ChatEngineMessage[], systemPrompt?: string): QwenMessage[] {
    const out: QwenMessage[] = [];
    if (systemPrompt) out.push({ role: 'system', content: systemPrompt });

    const lastCallIdByName = new Map<string, string>();
    let synthCounter = 0;
    const synthId = (name: string) => `call_${name}_${synthCounter++}`;

    for (const msg of messages) {
      const parts: ChatEngineMessagePart[] =
        typeof msg.parts === 'string' ? [{ type: 'text', text: msg.parts }] : msg.parts ?? [];

      if (msg.role === 'system') {
        const text = parts.map((p) => p.text ?? '').join('');
        if (text) out.push({ role: 'system', content: text });
        continue;
      }

      if (msg.role === 'assistant' || msg.role === 'model') {
        const text = parts
          .filter((p) => p.type === 'text' && typeof p.text === 'string')
          .map((p) => p.text as string)
          .join('');
        const toolCalls = parts
          .filter((p) => p.type === 'function_call' && p.name)
          .map((p) => {
            const id = typeof p.id === 'string' && p.id ? p.id : synthId(p.name as string);
            lastCallIdByName.set(p.name as string, id);
            return {
              id,
              type: 'function' as const,
              function: {
                name: p.name as string,
                arguments: JSON.stringify((p.args as Record<string, unknown>) || {}),
              },
            };
          });
        if (toolCalls.length > 0) {
          out.push({ role: 'assistant', content: text || null, tool_calls: toolCalls });
        } else {
          out.push({ role: 'assistant', content: text });
        }
        continue;
      }

      // User role: tool responses first (they must directly follow the
      // assistant tool_calls), then any text/image content.
      for (const p of parts) {
        if (p.type === 'function_response' && p.name) {
          const id =
            typeof p.id === 'string' && p.id
              ? p.id
              : lastCallIdByName.get(p.name) ?? synthId(p.name);
          out.push({
            role: 'tool',
            tool_call_id: id,
            name: p.name,
            content: JSON.stringify((p.response as Record<string, unknown>) || {}),
          });
        }
      }

      const contentParts: QwenContentPart[] = [];
      for (const p of parts) {
        if (p.type === 'text' && typeof p.text === 'string' && p.text) {
          contentParts.push({ type: 'text', text: p.text });
        } else if (p.type === 'image' && p.data && p.mimeType) {
          const data = p.data as string;
          const url = data.startsWith('data:') ? data : `data:${p.mimeType as string};base64,${data}`;
          contentParts.push({ type: 'image_url', image_url: { url } });
        } else if (p.type !== 'function_response' && p.text && typeof p.text === 'string') {
          contentParts.push({ type: 'text', text: p.text });
        }
      }
      if (contentParts.length === 1 && contentParts[0].type === 'text') {
        out.push({ role: 'user', content: contentParts[0].text });
      } else if (contentParts.length > 0) {
        out.push({ role: 'user', content: contentParts });
      } else if (!parts.some((p) => p.type === 'function_response')) {
        out.push({ role: 'user', content: '' });
      }
    }

    return out;
  }

  /**
   * Stream a conversation turn with Qwen.
   */
  async *stream(
    messages: ChatEngineMessage[],
    options: ChatStreamOptions = {},
  ): AsyncGenerator<EngineStreamEvent, void, unknown> {
    let ai;
    try {
      ai = tryGetQwenClient();
    } catch (err) {
      // Wrong-model / invalid endpoint config: loud, honest, no fallback.
      yield {
        type: 'error',
        code: 'config_error',
        message: err instanceof Error ? err.message : 'AI configuration error.',
        retryable: false,
      };
      return;
    }
    if (!ai) {
      yield {
        type: 'error',
        code: 'not_available',
        message: 'AI is not configured on the server yet (Qwen endpoint/key missing). The rest of Stone AIO works normally.',
        retryable: false,
      };
      return;
    }

    const wireMessages = trimMessagesForModel(this.formatMessages(messages, options.systemPrompt));
    let fullText = '';
    let usage: QwenUsage | undefined;
    // Tool calls stream as per-index fragments; accumulate and emit
    // complete calls (the orchestrator collects them before acting).
    const pending = new Map<number, { id?: string; name: string; argsJson: string }>();

    try {
      const stream = ai.streamChatCompletion({
        messages: wireMessages,
        tools: options.tools && options.tools.length > 0 ? options.tools : undefined,
        toolChoice: options.tools && options.tools.length > 0 ? 'auto' : undefined,
        model: options.model,
        reasoningEffort: options.thinking === 'extended' ? 'high' : options.thinking === 'off' || options.thinking === 'none' ? 'none' : 'low',
        signal: options.signal,
      });

      for await (const chunk of stream) {
        if (options.signal?.aborted) break;

        if (chunk.reasoningDelta) {
          yield { type: 'thought_summary', text: chunk.reasoningDelta };
        }
        if (chunk.textDelta) {
          fullText += chunk.textDelta;
          yield { type: 'delta', text: chunk.textDelta };
        }
        for (const delta of chunk.toolCallDeltas) {
          const entry = pending.get(delta.index) ?? { name: '', argsJson: '' };
          if (delta.id) entry.id = delta.id;
          if (delta.nameDelta) entry.name += delta.nameDelta;
          if (delta.argumentsDelta) entry.argsJson += delta.argumentsDelta;
          pending.set(delta.index, entry);
        }
        if (chunk.usage) usage = chunk.usage;
      }
    } catch (err: unknown) {
      if (options.signal?.aborted) {
        // Caller stopped the turn: fall through to done with partials,
        // matching the pre-Qwen engine's stop behavior.
      } else {
        console.error('[ChatEngine Error]:', err instanceof Error ? err.message : String(err));
        yield this.toErrorEvent(err);
        return;
      }
    }

    const functionCalls: FunctionCallPayload[] = [...pending.entries()]
      .sort(([a], [b]) => a - b)
      .filter(([, entry]) => entry.name)
      .map(([index, entry]) => {
        let args: Record<string, unknown> = {};
        let rawArguments: string | undefined;
        if (entry.argsJson.trim()) {
          try {
            const parsed = JSON.parse(entry.argsJson);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              args = parsed;
            } else {
              rawArguments = entry.argsJson;
            }
          } catch {
            rawArguments = entry.argsJson;
          }
        }
        return {
          id: entry.id || `call_${entry.name}_${index}`,
          name: entry.name,
          args,
          ...(rawArguments ? { rawArguments } : {}),
        };
      });

    for (const fc of functionCalls) {
      yield { type: 'function_call', ...fc };
    }

    const inputTokens =
      usage && usage.input > 0
        ? usage.input
        : estimateTokens(JSON.stringify(wireMessages));
    const outputTokens =
      usage && usage.output > 0 ? usage.output : estimateTokens(fullText);

    yield {
      type: 'done',
      inputTokens,
      outputTokens,
      cachedInputTokens: usage?.cachedInput,
      costUsd: usage ? estimateQwenCostUsd(usage) : undefined,
      fullText,
      functionCalls: functionCalls.length > 0 ? functionCalls : undefined,
    };
  }

  private toErrorEvent(err: unknown): EngineStreamEvent {
    if (err instanceof QwenConfigError) {
      return { type: 'error', code: 'config_error', message: err.message, retryable: false };
    }
    if (err instanceof QwenProviderError) {
      switch (err.code) {
        case 'qwen_credits_depleted':
          return {
            type: 'error',
            code: 'credits_depleted',
            message: 'The AI account balance is depleted. AI is unavailable until it is topped up; the rest of Stone AIO works normally.',
            retryable: false,
          };
        case 'qwen_auth_error':
          return {
            type: 'error',
            code: 'auth_error',
            message: 'The AI endpoint rejected the server credentials. AI is unavailable until this is fixed.',
            retryable: false,
          };
        case 'qwen_rate_limited':
          return {
            type: 'error',
            code: 'rate_limited',
            message: 'AI rate limit reached. Please try again in a moment.',
            retryable: true,
          };
        case 'qwen_timeout':
          return {
            type: 'error',
            code: 'timeout',
            message: 'The AI request timed out. Please try again.',
            retryable: true,
          };
        default:
          return {
            type: 'error',
            code: 'provider_error',
            message: 'The AI service hit an error. Please try again.',
            retryable: err.retryable,
          };
      }
    }
    const message = err instanceof Error ? err.message : String(err);
    return { type: 'error', code: 'provider_error', message: message || 'AI error. Please try again.', retryable: true };
  }

  /**
   * Generates a short title (six words or fewer) for a conversation based on the first message.
   *
   * D4: returns the call's usage alongside the title so the caller can add
   * it to the turn total — the title call is a real model call and was
   * never counted. A failed or skipped call returns zero usage (no
   * successful call, nothing to count); a successful call returns its
   * usage even when the title itself falls back.
   */
  async generateTitle(userMessage: string): Promise<{ title: string; usage: TokenUsage }> {
    const fallback = userMessage.trim().slice(0, 50) || 'New Conversation';
    let ai;
    try {
      ai = tryGetQwenClient();
    } catch {
      return { title: fallback, usage: { input: 0, output: 0 } };
    }
    if (!ai || !userMessage.trim()) return { title: fallback, usage: { input: 0, output: 0 } };

    const prompt = `Generate a short, concise conversation title of 6 words or fewer summarizing this user request. Do not include quotes, markdown, or punctuation. Title only:\n\n${userMessage}`;
    try {
      const response = await ai.chatCompletion({
        messages: [{ role: 'user', content: prompt }],
        maxTokens: 64,
        reasoningEffort: 'none',
      });
      const title = response.text?.trim().replace(/^["']|["']$/g, '');
      const usage: TokenUsage =
        response.usage.input > 0 || response.usage.output > 0
          ? { input: response.usage.input, output: response.usage.output }
          : { input: estimateTokens(prompt), output: estimateTokens(response.text ?? '') };
      if (title && title.length < 80) {
        return { title, usage };
      }
      return { title: fallback, usage };
    } catch {
      return { title: fallback, usage: { input: 0, output: 0 } };
    }
  }
}

export const chatEngine = new ChatEngine();
