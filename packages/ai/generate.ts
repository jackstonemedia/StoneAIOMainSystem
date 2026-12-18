/**
 * Shared one-shot / streaming generation helper — every non-assistant
 * AI surface (email, copilots, classifiers, workflow node, routes,
 * legacy agent) calls through here so there is exactly one model,
 * one config path, and one honest not-configured error. No fallback.
 */
import { getQwenClient, tryGetQwenClient, isAiKillSwitchOn } from './client.js';
import {
  QwenNotConfiguredError,
  trimMessagesForModel,
  type ParsedToolCall,
  type QwenMessage,
  type QwenTool,
  type QwenUsage,
} from './qwen-client.js';

export interface GenerateAIParams {
  system?: string;
  prompt?: string;
  messages?: QwenMessage[];
  /** Ask for a JSON object response (response_format json_object). */
  json?: boolean;
  /** JSON-schema-shaped hint appended to the system prompt; callers
   *  still validate + repair the parsed output in code. */
  jsonSchema?: Record<string, unknown>;
  temperature?: number;
  maxTokens?: number;
  /** DeepInfra reasoning_effort; defaults 'none' for JSON, 'low' otherwise. */
  reasoningEffort?: 'none' | 'low' | 'high' | 'xhigh';
  tools?: QwenTool[];
  timeoutMs?: number;
}

export interface GenerateAIResult {
  text: string;
  usage: QwenUsage;
  costUsd: number;
  toolCalls: ParsedToolCall[];
  model: string;
}

function normalizeSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeSchema);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      // Legacy schemas used uppercase type names; JSON Schema is lowercase.
      out[k] = k === 'type' && typeof v === 'string' ? v.toLowerCase() : normalizeSchema(v);
    }
    return out;
  }
  return value;
}

function buildMessages(params: GenerateAIParams): QwenMessage[] {
  const messages: QwenMessage[] = [];
  let system = params.system ?? '';
  if (params.jsonSchema) {
    system += `${system ? '\n\n' : ''}Return ONLY a JSON object matching this schema (no markdown fences, no extra text):\n${JSON.stringify(normalizeSchema(params.jsonSchema))}`;
  } else if (params.json) {
    system += `${system ? '\n\n' : ''}Return ONLY valid JSON (no markdown fences, no extra text).`;
  }
  if (system) messages.push({ role: 'system', content: system });
  if (params.messages) messages.push(...params.messages);
  if (params.prompt !== undefined) messages.push({ role: 'user', content: params.prompt });
  return messages;
}

/** Throws QwenNotConfiguredError when AI is unconfigured. */
export async function generateAI(params: GenerateAIParams): Promise<GenerateAIResult> {
  const ai = getQwenClient();
  const res = await ai.chatCompletion({
    messages: trimMessagesForModel(buildMessages(params)),
    tools: params.tools,
    responseFormat: params.json || params.jsonSchema ? 'json_object' : undefined,
    temperature: params.temperature,
    maxTokens: params.maxTokens,
    reasoningEffort: params.reasoningEffort ?? (params.json || params.jsonSchema ? 'none' : 'low'),
    timeoutMs: params.timeoutMs,
  });
  return { text: res.text, usage: res.usage, costUsd: res.costUsd, toolCalls: res.toolCalls, model: res.model };
}

/** Null when AI is unconfigured (graceful degradation); other errors throw. */
export async function tryGenerateAI(params: GenerateAIParams): Promise<GenerateAIResult | null> {
  if (!tryGetQwenClient()) return null;
  try {
    return await generateAI(params);
  } catch (err) {
    if (err instanceof QwenNotConfiguredError) return null;
    throw err;
  }
}

/** True when AI can actually run (configured and kill switch off). */
export function isAIConfigured(): boolean {
  try {
    return tryGetQwenClient() !== null;
  } catch {
    return false; // kill switch / wrong-model config: AI unavailable
  }
}

export type AiAvailability =
  | { available: true; reason: 'ready' }
  | { available: false; reason: 'kill_switch' | 'not_configured' | 'config_error'; message: string };

/** Admin-visible AI availability state (no secrets, safe to surface). */
export function aiAvailability(): AiAvailability {
  if (isAiKillSwitchOn()) {
    return { available: false, reason: 'kill_switch', message: 'AI features are temporarily paused by the operator (kill switch).' };
  }
  try {
    return tryGetQwenClient()
      ? { available: true, reason: 'ready' }
      : { available: false, reason: 'not_configured', message: 'AI is not configured on this server.' };
  } catch (err) {
    return { available: false, reason: 'config_error', message: err instanceof Error ? err.message : 'AI configuration error.' };
  }
}

export interface StreamAIChunk {
  text: string;
  /** Accumulated tool calls; present on the final chunk only. */
  toolCalls?: ParsedToolCall[];
  usage?: QwenUsage;
}

/** Streaming generation; yields text deltas, final chunk carries tool calls + usage. */
export async function* streamAI(params: GenerateAIParams): AsyncGenerator<StreamAIChunk> {
  const ai = getQwenClient();
  const acc = new Map<number, { id: string; name: string; args: string }>();
  let usage: QwenUsage | undefined;
  for await (const chunk of ai.streamChatCompletion({
    messages: trimMessagesForModel(buildMessages(params)),
    tools: params.tools,
    responseFormat: params.json || params.jsonSchema ? 'json_object' : undefined,
    temperature: params.temperature,
    maxTokens: params.maxTokens,
    reasoningEffort: params.reasoningEffort ?? (params.json || params.jsonSchema ? 'none' : 'low'),
    timeoutMs: params.timeoutMs,
  })) {
    if (chunk.usage) usage = chunk.usage;
    for (const d of chunk.toolCallDeltas) {
      const cur = acc.get(d.index) ?? { id: '', name: '', args: '' };
      if (d.id) cur.id = d.id;
      if (d.nameDelta) cur.name += d.nameDelta;
      if (d.argumentsDelta) cur.args += d.argumentsDelta;
      acc.set(d.index, cur);
    }
    if (chunk.textDelta) yield { text: chunk.textDelta };
  }
  const toolCalls: ParsedToolCall[] = [...acc.entries()]
    .sort((a, b) => a[0] - b[0])
    .filter(([, v]) => v.name)
    .map(([, v]) => {
      let args: Record<string, unknown> = {};
      try {
        const parsed = JSON.parse(v.args || '{}');
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) args = parsed;
      } catch { /* rawArguments carries the evidence */ }
      return { id: v.id, name: v.name, args, rawArguments: v.args };
    });
  yield { text: '', toolCalls, usage };
}
