/**
 * Lead-database swarm enrichment — shared types.
 *
 * Scope (Stream 4): deterministic, free enrichment of a business's OWN public
 * website only. No paid provider, LLM, account, or key is required by this
 * module; every external capability is an injected interface and the defaults
 * are blocked/disabled (see worker.ts). Nothing here sends outreach.
 *
 * Provenance rule (Blueprint): a field without provenance is never stored.
 * Every extracted value therefore travels as an EnrichedField carrying where
 * it was seen, how, when, and with what confidence.
 */

export const EXTRACTOR_VERSION = 'lead-enrichment/1.0.0';

/** Identifying crawler UA. Never spoof a browser UA to evade a block. */
export const CRAWLER_USER_AGENT = 'StoneAIO-Research/0.1';

export type FieldKind =
  | 'generic_email'
  | 'published_email'
  | 'phone'
  | 'contact_form_url'
  | 'owner_name';

export type ExtractionMethod =
  | 'deterministic_parser'
  | 'qwen_ambiguous_extract'
  | 'paid_provider_mock';

export interface FieldProvenance {
  /** Exact page the value was published on. */
  sourceUrl: string;
  method: ExtractionMethod;
  /** ISO timestamp of observation (injected clock in tests). */
  observedAt: string;
  extractorVersion: string;
  /** Why we may keep this: e.g. 'published_on_business_own_site'. */
  licenseBasis: string;
  /** Short evidence snippet (<= 240 chars), never the full page. */
  evidenceSnippet: string;
}

export interface EnrichedField {
  kind: FieldKind;
  value: string;
  /** 0..1. >= 0.85 settled, 0.40..0.84 ambiguous, < 0.40 not stored. */
  confidence: number;
  provenance: FieldProvenance;
}

export interface EnrichmentTarget {
  businessId: string;
  businessName?: string;
  /** Business's own website (any form; normalized by the worker). */
  website: string;
  workspaceId?: string;
}

export type EnrichmentStatus =
  | 'succeeded'
  | 'partial'
  | 'blocked_by_robots'
  | 'blocked_http'
  | 'blocked_terms'
  | 'suppressed'
  | 'invalid_target'
  | 'error';

export interface EnrichmentResult {
  businessId: string;
  domain: string;
  status: EnrichmentStatus;
  fields: EnrichedField[];
  /** Content pages actually fetched (robots.txt not counted). */
  pagesFetched: number;
  /** True when an owner candidate sat in the ambiguous band and no Qwen
   *  extractor was enabled, so a human/LLM pass is still owed. */
  ownerAmbiguous: boolean;
  /** Machine-readable reason for blocked/error outcomes. */
  reason?: string;
  /** Whether the queue should retry this job (transient failure only). */
  retryable: boolean;
  /** Provider/LLM spend attributed to this job, in cents. Deterministic
   *  path is always 0. */
  spendCents: number;
}

/** Confidence bands shared by parsers, the Qwen gate, and storage. */
export const CONFIDENCE = {
  settled: 0.85,
  ambiguousFloor: 0.4,
} as const;

export function needsLlm(confidence: number, hasText: boolean): boolean {
  return hasText && confidence >= CONFIDENCE.ambiguousFloor && confidence < CONFIDENCE.settled;
}
