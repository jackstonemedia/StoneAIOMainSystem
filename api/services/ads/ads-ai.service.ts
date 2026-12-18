/**
 * Ad AI Service — Qwen-powered copy generation and keyword suggestions
 * (single launch model). Image generation is honestly unavailable:
 * the launch model is text-only for generation.
 */

import { generateAI } from '../../../packages/ai/generate.js';
import type { GenerateCopyInput, GenerateKeywordsInput } from '../../schemas/ads.schemas.js';

// ─── Copy Generation ──────────────────────────────────────────────────────────

export interface GeneratedAdCopy {
  headlines: string[];
  descriptions: string[];
  primaryText?: string;
}

export async function generateAdCopy(input: GenerateCopyInput): Promise<GeneratedAdCopy[]> {
  const isGoogle = input.adType === 'GOOGLE_SEARCH' || input.adType === 'GOOGLE_DISPLAY';
  const isFacebook = input.adType === 'FACEBOOK_FEED' || input.adType === 'FACEBOOK_LEAD';

  const prompt = isGoogle
    ? `You are an expert Google Ads copywriter. Generate ${input.numVariants} variants of ad copy for the following product/service:

"${input.description}"

For each variant, provide:
- 3 headlines (max 30 characters each, count carefully)
- 2 descriptions (max 90 characters each, count carefully)

Respond ONLY with valid JSON in this exact format:
[
  {
    "headlines": ["headline1", "headline2", "headline3"],
    "descriptions": ["description1", "description2"]
  }
]

Important: Count characters carefully. Headlines must be ≤30 chars. Descriptions must be ≤90 chars.`
    : `You are an expert Facebook Ads copywriter. Generate ${input.numVariants} variants of ad copy for the following product/service:

"${input.description}"

For each variant, provide:
- 1 headline (max 40 characters)
- 1 description (max 125 characters)  
- 1 primary text (the main ad body, max 125 characters, conversational tone)

Respond ONLY with valid JSON in this exact format:
[
  {
    "headlines": ["headline"],
    "descriptions": ["description"],
    "primaryText": "primary text copy"
  }
]`;

  const result = await generateAI({ prompt, json: true });
  const text = result.text.trim();

  // Extract JSON from response (model sometimes wraps in markdown)
  const jsonMatch = text.match(/\[[\s\S]*\]/);
  if (!jsonMatch) throw new Error('AI did not return valid JSON copy');
  return JSON.parse(jsonMatch[0]) as GeneratedAdCopy[];
}

// ─── Keyword Suggestions ──────────────────────────────────────────────────────

export interface KeywordSuggestion {
  text: string;
  matchType: 'BROAD' | 'PHRASE' | 'EXACT';
}

export async function suggestKeywords(input: GenerateKeywordsInput): Promise<KeywordSuggestion[]> {
  const seedContext = input.seed?.length ? `\nSeed keywords to build on: ${input.seed.join(', ')}` : '';

  const prompt = `You are an expert Google Ads keyword researcher. Generate ${input.numKeywords} high-intent search keywords for:

"${input.description}"${seedContext}

Include a mix of:
- Broad match keywords (discovery)
- Phrase match keywords (more targeted)
- Exact match keywords (high intent, specific)

Respond ONLY with valid JSON in this exact format:
[
  { "text": "keyword phrase", "matchType": "BROAD" },
  { "text": "keyword phrase", "matchType": "PHRASE" },
  { "text": "keyword phrase", "matchType": "EXACT" }
]

Make keywords specific, actionable, and relevant to the business. Mix match types throughout.`;

  const result = await generateAI({ prompt, json: true });
  const text = result.text.trim();
  const jsonMatch = text.match(/\[[\s\S]*\]/);
  if (!jsonMatch) throw new Error('AI did not return valid keywords JSON');
  return JSON.parse(jsonMatch[0]) as KeywordSuggestion[];
}

// ─── Image Generation ─────────────────────────────────────────────────────────

export interface GeneratedImage {
  url: string; // base64 data URL or hosted URL
  mimeType: string;
}

export async function generateAdImage(_description: string): Promise<GeneratedImage> {
  throw new Error('AI image generation is unavailable: the Stone AIO AI model does not generate images.');
}
