/**
 * Lead-database swarm enrichment (Stream 4).
 * Deterministic/free own-site enrichment; Qwen ambiguous-only behind an
 * injected interface; paid providers mocked/blocked by default.
 * See docs/lead-database-enrichment.md.
 */
export * from './types.js';
export * from './robots.js';
export * from './extract.js';
export * from './queue.js';
export * from './worker.js';
export * from './crawl-plan.js';
