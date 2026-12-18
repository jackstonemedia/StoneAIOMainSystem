/**
 * AI Client Facade — Stone AIO (single-model launch architecture)
 *
 * Launch runs exactly ONE model: `Qwen/Qwen4-35B-A3B` hosted directly by DeepInfra (see qwen-client.ts). DEFAULT / INTERVIEW /
 * SUMMARY are the same model on purpose — there is no cheap/flagship
 * split and no provider fallback. Unconfigured Qwen means an honest
 * AI-unavailable state; the core product is unaffected.
 *
 */

import { env } from '../../infrastructure/config/env.js';
import {
  AiKillSwitchError,
  QWEN_MODEL_ID,
  QwenClient,
  QwenNotConfiguredError,
  isAiKillSwitchOn,
  resolveQwenConfig,
} from './qwen-client.js';

export { AiKillSwitchError, isAiKillSwitchOn };

export { QWEN_MODEL_ID };

/** The one launch model. Every surface uses it. */
export const DEFAULT_MODEL = QWEN_MODEL_ID;

/** Interview/drafting turns run the same single model. */
export const INTERVIEW_MODEL = QWEN_MODEL_ID;

/** Short summaries run the same single model. */
export const SUMMARY_MODEL = QWEN_MODEL_ID;

let _qwenInstance: QwenClient | null = null;
let _qwenFingerprint = '';

/**
 * Returns the shared Qwen client.
 * Throws QwenNotConfiguredError when DEEPINFRA_API_KEY is unset, QwenConfigError when QWEN_MODEL names a non-launch model.
 */
export function getQwenClient(): QwenClient {
  if (isAiKillSwitchOn()) throw new AiKillSwitchError();
  const config = resolveQwenConfig({
    DEEPINFRA_API_KEY: env.DEEPINFRA_API_KEY,
    QWEN_API_KEY: env.QWEN_API_KEY,
    QWEN_BASE_URL: env.QWEN_BASE_URL,
    QWEN_MODEL: env.QWEN_MODEL,
  });
  const fingerprint = `${config.baseUrl}|${config.model}|${config.apiKey.length}`;
  if (!_qwenInstance || _qwenFingerprint !== fingerprint) {
    _qwenInstance = new QwenClient({ config });
    _qwenFingerprint = fingerprint;
  }
  return _qwenInstance;
}

/**
 * Returns the Qwen client if configured, null when the DeepInfra key is
 * absent (graceful AI-unavailable degradation). A wrong-model config
 * or the AI kill switch still throws — both must be loud, not silently "off".
 */
export function tryGetQwenClient(): QwenClient | null {
  try {
    return getQwenClient();
  } catch (err) {
    if (err instanceof QwenNotConfiguredError) return null;
    throw err;
  }
}

/** Test hook: drop the cached client so env changes take effect. */
export function resetQwenClientCache(): void {
  _qwenInstance = null;
  _qwenFingerprint = '';
}
