/**
 * AI Client Facade — Stone AIO (single-model launch architecture)
 *
 * Launch runs exactly ONE model: hosted `qwen4-35b-a3b` via the pinned
 * QWEN_BASE_URL endpoint (see qwen-client.ts). DEFAULT / INTERVIEW /
 * SUMMARY are the same model on purpose — there is no cheap/flagship
 * split and no provider fallback. Unconfigured Qwen means an honest
 * AI-unavailable state; the core product is unaffected.
 *
 * The legacy Gemini accessors at the bottom exist ONLY for surfaces
 * not yet migrated (blueprint slice 3: email/copilot/summary/routes).
 * They are not a fallback for Qwen paths and are deleted in slice 3.
 * Do not add new callers.
 */

import { GoogleGenAI } from '@google/genai';
import { env } from '../../infrastructure/config/env.js';
import {
  QWEN_MODEL_ID,
  QwenClient,
  QwenNotConfiguredError,
  resolveQwenConfig,
} from './qwen-client.js';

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
 * Throws QwenNotConfiguredError when QWEN_API_KEY/QWEN_BASE_URL are
 * unset, QwenConfigError when QWEN_MODEL names a non-launch model.
 */
export function getQwenClient(): QwenClient {
  const config = resolveQwenConfig({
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
 * Returns the Qwen client if configured, null when QWEN_* env is
 * absent (graceful AI-unavailable degradation). A wrong-model config
 * still throws — misconfiguration must be loud, not silently "off".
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

// ── Legacy Gemini accessors (slice-3 removal) ────────────────────────
// Kept only so unmigrated surfaces keep compiling until blueprint
// slice 3 moves them to Qwen. GOOGLE_AI_API_KEY is read here and
// nowhere else in the launch AI path.

let _legacyInstance: GoogleGenAI | null = null;

/** @deprecated Slice 3 migrates remaining callers to getQwenClient(). */
export function getAIClient(): GoogleGenAI {
  if (!_legacyInstance) {
    if (!env.GOOGLE_AI_API_KEY) {
      throw new Error('GOOGLE_AI_API_KEY is not configured in environment variables.');
    }
    _legacyInstance = new GoogleGenAI({ apiKey: env.GOOGLE_AI_API_KEY });
  }
  return _legacyInstance;
}

/** @deprecated Slice 3 migrates remaining callers to tryGetQwenClient(). */
export function tryGetAIClient(): GoogleGenAI | null {
  if (!env.GOOGLE_AI_API_KEY) return null;
  return getAIClient();
}
