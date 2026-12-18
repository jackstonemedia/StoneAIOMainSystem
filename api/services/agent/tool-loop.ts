// Multi-round tool loop for the legacy agent (Qwen/OpenAI wire format).
// Drives follow-up rounds until a text-only round or the round cap.
// A turn NEVER ends textless: onEmpty summary is emitted as fallback.
// Gate/execute decisions live in the caller's handleCall, unchanged.

import type { QwenMessage } from '../../../packages/ai/qwen-client.js';

export interface ToolCallLike {
  id?: string;
  name?: string;
  args?: Record<string, unknown>;
}

export interface ToolResultLike {
  name: string;
  result?: unknown;
  error?: string;
}

export interface ToolLoopOutcome {
  rounds: number;
  textEmitted: boolean;
}

export interface ToolRoundResult {
  calls: ToolCallLike[];
  /** Assistant text emitted this round (kept in history with tool calls). */
  text?: string;
}

let callSeq = 0;

export async function driveToolLoop(opts: {
  messages: QwenMessage[];
  maxRounds: number;
  generate: (messages: QwenMessage[], emit: (text: string) => void) => Promise<ToolRoundResult>;
  handleCall: (call: ToolCallLike) => Promise<ToolResultLike>;
  emit: (text: string) => void;
  onEmpty: () => string;
}): Promise<ToolLoopOutcome> {
  let rounds = 0;
  let textEmitted = false;
  const emitTracked = (t: string) => {
    if (t) textEmitted = true;
    opts.emit(t);
  };

  while (rounds < opts.maxRounds) {
    const round = await opts.generate(opts.messages, emitTracked);
    rounds++;
    const seen = new Set<string>();
    const calls = round.calls.filter((c) => {
      if (!c?.name) return false;
      const key = JSON.stringify({ name: c.name, args: c.args ?? {} });
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (calls.length === 0) break;
    for (const call of calls) {
      if (!call.id) call.id = `call_${++callSeq}`;
    }
    opts.messages.push({
      role: 'assistant',
      content: round.text || null,
      tool_calls: calls.map((call) => ({
        id: call.id as string,
        type: 'function' as const,
        function: { name: call.name as string, arguments: JSON.stringify(call.args ?? {}) },
      })),
    });
    for (const call of calls) {
      const result = await opts.handleCall(call);
      opts.messages.push({
        role: 'tool',
        tool_call_id: call.id as string,
        name: call.name,
        content: JSON.stringify(result.result ?? { error: result.error ?? 'tool failed' }),
      });
    }
  }

  if (!textEmitted) emitTracked(opts.onEmpty());
  return { rounds, textEmitted };
}
