/**
 * Token usage helpers — shared by the API metering layer and the AI engine.
 *
 * Lives in packages/ai (not api/services/assistant/metering.ts) so the engine
 * can compute a call's usage without importing the API layer: the engine
 * talks to the Qwen endpoint, and the metering layer re-exports
 * these (see metering.ts) so every existing import keeps working.
 *
 * Counts prefer the API's reported usage when present and fall back to a
 * chars/4 estimate, which is always an estimate, never presented as exact.
 */

export interface TokenUsage {
  input: number;
  output: number;
  /** Subset of input served from prompt cache, when reported. */
  cachedInput?: number;
  /** Estimated USD cost of the call at pinned rates, when known. */
  costUsd?: number;
}

/** Rough token estimate: ~4 chars per token. Estimates only. */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

/**
 * Usage for one LLM call. Prefers the provider-reported usage
 * (Qwen `usage` shape) when present; otherwise estimates from text.
 */
export function extractUsage(
  res: any,
  promptText: string,
  responseText: string,
): TokenUsage {
  const u = res?.usage;
  if (u && typeof u.input === 'number' && typeof u.output === 'number') {
    return {
      input: u.input,
      output: u.output,
      ...(typeof u.cachedInput === 'number' ? { cachedInput: u.cachedInput } : {}),
      ...(typeof res?.costUsd === 'number' ? { costUsd: res.costUsd } : {}),
    };
  }
  return { input: estimateTokens(promptText), output: estimateTokens(responseText) };
}
