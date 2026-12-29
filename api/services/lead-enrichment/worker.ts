/**
 * Swarm enrichment worker.
 *
 * One job = one business's own website. Order of operations is a compliance
 * contract, not an implementation detail:
 *   1. Suppression check (business + domain) — before any fetch or spend.
 *   2. Own-site check — social/directory hosts are never crawled.
 *   3. Terms registry — manually blocked domains are never crawled.
 *   4. robots.txt — fail-closed (see robots.ts), checked before every page.
 *   5. Per-domain + global rate limits, Crawl-delay honored.
 *   6. At most 3 content pages (homepage + contact + about/team), same
 *      domain only, redirects only within the domain, 401/403/429 stop.
 *   7. Deterministic extraction; Qwen only for the ambiguous owner band;
 *      paid providers only through the gate at the bottom of this file.
 *   8. Suppression re-check per extracted field before it is returned.
 *
 * Defaults spend $0: no Qwen adapter and no paid provider are wired in.
 * Tests inject fixture fetchers + mocks; production wiring (real DeepInfra
 * Qwen, a licensed provider) is a separate, explicitly approved step.
 */

import { createHash } from 'node:crypto';
import {
  dedupeFields,
  discoverCandidateLinks,
  extractContactForm,
  extractEmails,
  extractPhones,
  htmlToText,
  isOwnSiteDomain,
  normalizeDomain,
  normalizePhone,
  ownerField,
  parseOwnerCandidate,
  type PageInput,
} from './extract.js';
import { EnrichmentQueue, RateLimiter, SpendGuard, type EnrichmentJob } from './queue.js';
import {
  isPathAllowed,
  parseRobotsTxt,
  policyForRobotsHttpStatus,
  RobotsCache,
  type RobotsPolicy,
} from './robots.js';
import {
  CRAWLER_USER_AGENT,
  EXTRACTOR_VERSION,
  needsLlm,
  type EnrichedField,
  type EnrichmentResult,
  type EnrichmentTarget,
} from './types.js';

/* ------------------------------------------------------------------ */
/* Suppression                                                         */
/* ------------------------------------------------------------------ */

export type SuppressionKind = 'email' | 'phone' | 'domain' | 'business';

export interface SuppressionChecker {
  /** Returns a reason string when suppressed, otherwise null. */
  check(kind: SuppressionKind, value: string, workspaceId?: string): string | null;
}

export function hashSuppressionId(kind: SuppressionKind, value: string): string {
  const normalized =
    kind === 'email'
      ? value.trim().toLowerCase()
      : kind === 'phone'
        ? normalizePhone(value) || value.trim()
        : kind === 'domain'
          ? normalizeDomain(value)
          : value.trim();
  return createHash('sha256').update(`${kind}:${normalized}`).digest('hex');
}

interface SuppressionEntry {
  hash: string;
  scope: 'global' | string; // 'global' or a workspaceId
  reason: string;
  expiresAtMs?: number;
}

/** Hashed-identifier suppression spine (reference impl; production = table). */
export class InMemorySuppression implements SuppressionChecker {
  private readonly entries: SuppressionEntry[] = [];

  constructor(private readonly now: () => number = Date.now) {}

  add(
    kind: SuppressionKind,
    value: string,
    reason: string,
    scope: 'global' | string = 'global',
    expiresAtMs?: number,
  ): void {
    this.entries.push({ hash: hashSuppressionId(kind, value), scope, reason, expiresAtMs });
  }

  check(kind: SuppressionKind, value: string, workspaceId?: string): string | null {
    if (!value) return null;
    const hash = hashSuppressionId(kind, value);
    for (const entry of this.entries) {
      if (entry.hash !== hash) continue;
      if (entry.scope !== 'global' && entry.scope !== workspaceId) continue;
      if (entry.expiresAtMs !== undefined && entry.expiresAtMs <= this.now()) continue;
      return entry.reason;
    }
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Fetching                                                            */
/* ------------------------------------------------------------------ */

export interface FetchResponse {
  status: number;
  body: string;
  contentType?: string;
  location?: string;
  retryAfterMs?: number;
}

export interface PageFetcher {
  fetch(url: string): Promise<FetchResponse>;
}

const PRIVATE_HOST_RE =
  /^(localhost|.*\.(local|internal|lan|home))$/i;
const PRIVATE_IP_RE =
  /^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1|fe80:|fc|fd)/i;

/** SSRF floor: public http(s) only, no private/loopback/metadata hosts.
 *  NOTE: DNS-rebinding defense (resolve + pin public IP) is still owed
 *  before any production crawl — see docs/lead-database-enrichment.md. */
export function isPublicHttpUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
    const host = url.hostname.toLowerCase();
    if (!host.includes('.')) return false;
    if (PRIVATE_HOST_RE.test(host) || PRIVATE_IP_RE.test(host)) return false;
    if (host === 'metadata.google.internal') return false;
    return true;
  } catch {
    return false;
  }
}

/** Real fetcher. Not used in tests (fixtures only, zero network). */
export function createHttpFetcher(options?: {
  timeoutMs?: number;
  maxBytes?: number;
}): PageFetcher {
  const timeoutMs = options?.timeoutMs ?? 10_000;
  const maxBytes = options?.maxBytes ?? 1_000_000;
  return {
    async fetch(url: string): Promise<FetchResponse> {
      if (!isPublicHttpUrl(url)) throw new Error('blocked_non_public_url');
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(url, {
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'user-agent': CRAWLER_USER_AGENT,
            accept: 'text/html,application/xhtml+xml,text/plain;q=0.5',
          },
        });
        const retryAfter = response.headers.get('retry-after');
        const retryAfterMs = retryAfter
          ? Number.isFinite(Number(retryAfter))
            ? Number(retryAfter) * 1000
            : Math.max(0, Date.parse(retryAfter) - Date.now())
          : undefined;
        const buffer = await response.arrayBuffer();
        const body = new TextDecoder('utf-8', { fatal: false }).decode(
          buffer.slice(0, maxBytes),
        );
        return {
          status: response.status,
          body,
          contentType: response.headers.get('content-type') ?? undefined,
          location: response.headers.get('location') ?? undefined,
          retryAfterMs,
        };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/* ------------------------------------------------------------------ */
/* Qwen (ambiguous band only)                                          */
/* ------------------------------------------------------------------ */

export interface AmbiguousOwnerExtractor {
  readonly enabled: boolean;
  readonly estimatedCostCentsPerCall: number;
  extract(input: { snippet: string; businessName?: string }): Promise<{
    ownerName: string | null;
    confidence: number;
    inputTokens: number;
    outputTokens: number;
    costCents: number;
  }>;
}

/** Default: no LLM wired in, so ambiguous owners stay flagged, not guessed. */
export const DISABLED_QWEN: AmbiguousOwnerExtractor = {
  enabled: false,
  estimatedCostCentsPerCall: 0,
  async extract() {
    return { ownerName: null, confidence: 0, inputTokens: 0, outputTokens: 0, costCents: 0 };
  },
};

/**
 * Deterministic mock with the production contract (snippet <= 1,200 chars
 * in, {ownerName, confidence} out, token accounting, $0). Production prompt
 * must require "explicitly stated only, else null", JSON only, temperature 0.
 */
export class MockQwenExtractor implements AmbiguousOwnerExtractor {
  readonly enabled = true;
  readonly estimatedCostCentsPerCall = 0;
  calls = 0;
  inputTokens = 0;
  outputTokens = 0;

  async extract(input: { snippet: string }) {
    this.calls += 1;
    const snippet = input.snippet.slice(0, 1200);
    this.inputTokens += Math.max(1, Math.floor(snippet.length / 4)) + 120;
    this.outputTokens += 24;
    const match = /(?:[Mm]eet|[Aa]bout) ([A-Z][a-z]+ [A-Z][a-z]+)/.exec(snippet);
    return {
      ownerName: match ? match[1] : null,
      confidence: match ? 0.78 : 0.3,
      inputTokens: this.inputTokens,
      outputTokens: this.outputTokens,
      costCents: 0,
    };
  }
}

/* ------------------------------------------------------------------ */
/* Terms registry                                                      */
/* ------------------------------------------------------------------ */

export interface DomainTerms {
  blocked: boolean;
  reason?: string;
  /** Extra politeness floor beyond the default per-domain rate. */
  minIntervalMs?: number;
}

/** Manual per-domain terms/opt-out decisions from review. A blocked domain
 *  is never fetched, regardless of robots.txt. */
export class TermsRegistry {
  private readonly byDomain = new Map<string, DomainTerms>();

  set(domain: string, terms: DomainTerms): void {
    this.byDomain.set(normalizeDomain(domain), terms);
  }

  get(domain: string): DomainTerms | undefined {
    return this.byDomain.get(normalizeDomain(domain));
  }
}

/* ------------------------------------------------------------------ */
/* Worker                                                              */
/* ------------------------------------------------------------------ */

export interface EnrichmentWorkerOptions {
  fetcher: PageFetcher;
  suppression?: SuppressionChecker;
  robotsCache?: RobotsCache;
  rateLimiter?: RateLimiter;
  qwen?: AmbiguousOwnerExtractor;
  spendGuard?: SpendGuard;
  terms?: TermsRegistry;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Content pages per business (homepage + contact + about/team). */
  maxContentPages?: number;
  /** Cap on time spent waiting for rate tokens inside one job. */
  maxRateWaitMs?: number;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export function enrichmentIdempotencyKey(
  target: EnrichmentTarget,
  policyVersion = 'v1',
  period = new Date().toISOString().slice(0, 7),
): string {
  return `enrich:${target.businessId}:${normalizeDomain(target.website)}:${policyVersion}:${period}`;
}

export class EnrichmentWorker {
  private readonly fetcher: PageFetcher;
  private readonly suppression?: SuppressionChecker;
  private readonly robotsCache: RobotsCache;
  private readonly rateLimiter: RateLimiter;
  private readonly qwen: AmbiguousOwnerExtractor;
  private readonly spendGuard: SpendGuard;
  private readonly terms?: TermsRegistry;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly maxContentPages: number;
  private readonly maxRateWaitMs: number;
  private readonly lastFetchAtByDomain = new Map<string, number>();

  constructor(options: EnrichmentWorkerOptions) {
    this.fetcher = options.fetcher;
    this.suppression = options.suppression;
    this.now = options.now ?? Date.now;
    this.robotsCache = options.robotsCache ?? new RobotsCache(24 * 60 * 60 * 1000, this.now);
    this.rateLimiter = options.rateLimiter ?? new RateLimiter(undefined, this.now);
    this.qwen = options.qwen ?? DISABLED_QWEN;
    this.spendGuard = options.spendGuard ?? new SpendGuard(); // killed, $0 cap
    this.terms = options.terms;
    this.sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.maxContentPages = options.maxContentPages ?? 3;
    this.maxRateWaitMs = options.maxRateWaitMs ?? 30_000;
  }

  private baseResult(target: EnrichmentTarget, domain: string): EnrichmentResult {
    return {
      businessId: target.businessId,
      domain,
      status: 'error',
      fields: [],
      pagesFetched: 0,
      ownerAmbiguous: false,
      retryable: false,
      spendCents: 0,
    };
  }

  /** Wait for global + per-domain tokens and any Crawl-delay floor. */
  private async waitForPoliteness(domain: string, minIntervalMs: number): Promise<boolean> {
    const rateKey = `domain:${domain}`;
    let waited = 0;
    for (;;) {
      const last = this.lastFetchAtByDomain.get(domain);
      const intervalWait =
        last === undefined ? 0 : Math.max(0, last + minIntervalMs - this.now());
      if (intervalWait > 0) {
        if (waited + intervalWait > this.maxRateWaitMs) return false;
        await this.sleep(intervalWait);
        waited += intervalWait;
        continue;
      }
      if (this.rateLimiter.allow(rateKey)) {
        this.lastFetchAtByDomain.set(domain, this.now());
        return true;
      }
      const wait = Math.max(50, this.rateLimiter.retryAfterMs(rateKey));
      if (waited + wait > this.maxRateWaitMs) return false;
      await this.sleep(wait);
      waited += wait;
    }
  }

  private async fetchRobotsPolicy(
    origin: string,
    domain: string,
    minIntervalMs: number,
  ): Promise<RobotsPolicy> {
    const cached = this.robotsCache.get(domain);
    if (cached) return cached;
    let policy: RobotsPolicy;
    if (!(await this.waitForPoliteness(domain, minIntervalMs))) {
      // Cannot even ask politely right now: fail closed, retry later.
      return { fetchable: false, rules: [{ type: 'disallow', pattern: '/' }], source: 'disallow_all', detail: 'rate_limited' };
    }
    try {
      const response = await this.fetcher.fetch(`${origin}/robots.txt`);
      policy =
        policyForRobotsHttpStatus(response.status) ?? parseRobotsTxt(response.body);
    } catch {
      policy = {
        fetchable: false,
        rules: [{ type: 'disallow', pattern: '/' }],
        source: 'disallow_all',
        detail: 'robots_fetch_error',
      };
    }
    // Transient robots failures (network error, 429, 5xx) fail closed for
    // this job but are not cached for 24h — a retry must be able to re-ask.
    const transient =
      policy.detail === 'robots_fetch_error' ||
      policy.detail === 'robots_http_429' ||
      /^robots_http_5\d\d$/.test(policy.detail ?? '');
    if (!transient) this.robotsCache.set(domain, policy);
    return policy;
  }

  async enrich(target: EnrichmentTarget): Promise<EnrichmentResult> {
    const domain = normalizeDomain(target.website);
    const result = this.baseResult(target, domain);
    const observedAt = new Date(this.now()).toISOString();

    if (!domain || !isOwnSiteDomain(domain) || !isPublicHttpUrl(
      target.website.includes('://') ? target.website : `https://${target.website}`,
    )) {
      return { ...result, status: 'invalid_target', reason: 'not_own_site_domain' };
    }

    // 1. Suppression before anything else.
    const suppressedReason =
      this.suppression?.check('business', target.businessId, target.workspaceId) ??
      this.suppression?.check('domain', domain, target.workspaceId);
    if (suppressedReason) {
      return { ...result, status: 'suppressed', reason: suppressedReason };
    }

    // 2. Terms registry.
    const terms = this.terms?.get(domain);
    if (terms?.blocked) {
      return { ...result, status: 'blocked_terms', reason: terms.reason ?? 'terms_blocked' };
    }

    const startUrl = target.website.includes('://')
      ? target.website
      : `https://${target.website}`;
    const origin = new URL(startUrl).origin;
    const termsIntervalMs = terms?.minIntervalMs ?? 0;

    // 3. robots.txt, fail-closed.
    const policy = await this.fetchRobotsPolicy(origin, domain, termsIntervalMs);
    const crawlDelayMs = Math.max(termsIntervalMs, (policy.crawlDelaySeconds ?? 0) * 1000);
    if (!policy.fetchable) {
      return {
        ...result,
        status: 'blocked_by_robots',
        reason: policy.detail ?? 'robots_disallow_all',
        retryable:
          policy.detail === 'rate_limited' ||
          policy.detail === 'robots_fetch_error' ||
          policy.detail === 'robots_http_429' ||
          /^robots_http_5\d\d$/.test(policy.detail ?? ''),
      };
    }

    // 4. Fetch homepage, then discovered contact/about/team pages.
    const fields: EnrichedField[] = [];
    const queue: Array<{ url: string; pageKind: PageInput['pageKind'] }> = [
      { url: startUrl, pageKind: 'homepage' },
    ];
    const visitedPaths = new Set<string>();
    let homepageOk = false;
    let sawPageError = false;
    let ownerAmbiguous = false;
    let spendCents = 0;

    while (queue.length > 0 && result.pagesFetched < this.maxContentPages) {
      const next = queue.shift()!;
      let url = next.url;
      let page: PageInput | null = null;
      let terminal: EnrichmentResult | null = null;

      for (let hop = 0; hop <= 3; hop++) {
        const parsed = new URL(url);
        const path = `${parsed.pathname}${parsed.search}`;
        if (!isPathAllowed(policy, parsed.pathname)) {
          if (next.pageKind === 'homepage') {
            terminal = { ...result, status: 'blocked_by_robots', reason: 'robots_disallow_path' };
          } else {
            sawPageError = true;
          }
          break;
        }
        if (visitedPaths.has(path)) break;
        visitedPaths.add(path);

        if (!(await this.waitForPoliteness(domain, crawlDelayMs))) {
          terminal = {
            ...result,
            status: homepageOk ? 'partial' : 'error',
            reason: 'rate_limited',
            retryable: true,
          };
          break;
        }

        let response: FetchResponse;
        try {
          response = await this.fetcher.fetch(url);
        } catch (error) {
          if (next.pageKind === 'homepage' && !homepageOk) {
            terminal = {
              ...result,
              status: 'error',
              reason: error instanceof Error ? error.message : 'fetch_error',
              retryable: true,
            };
          } else {
            sawPageError = true;
          }
          break;
        }

        if (REDIRECT_STATUSES.has(response.status) && response.location) {
          const targetUrl = new URL(response.location, url);
          if (normalizeDomain(targetUrl.hostname) !== domain) {
            // Never follow a business site off-domain (parked/for-sale/
            // platform redirects are not the business's own pages).
            if (next.pageKind === 'homepage' && !homepageOk) {
              terminal = { ...result, status: 'error', reason: 'cross_domain_redirect' };
            } else {
              sawPageError = true;
            }
            break;
          }
          url = targetUrl.toString();
          continue;
        }

        if (response.status === 401 || response.status === 403) {
          // Bot wall / forbidden: stop, never evade, never retry-bypass.
          if (next.pageKind === 'homepage' && !homepageOk) {
            terminal = {
              ...result,
              status: 'blocked_http',
              reason: `http_${response.status}`,
            };
          } else {
            sawPageError = true;
          }
          break;
        }
        if (response.status === 429) {
          terminal = {
            ...result,
            status: homepageOk ? 'partial' : 'error',
            reason: 'http_429',
            retryable: true,
          };
          break;
        }
        if (response.status >= 500) {
          if (next.pageKind === 'homepage' && !homepageOk) {
            terminal = {
              ...result,
              status: 'error',
              reason: `http_${response.status}`,
              retryable: true,
            };
          } else {
            sawPageError = true;
          }
          break;
        }
        if (response.status < 200 || response.status >= 300) {
          if (next.pageKind === 'homepage' && !homepageOk) {
            terminal = { ...result, status: 'error', reason: `http_${response.status}` };
          } else {
            sawPageError = true;
          }
          break;
        }
        if (
          response.contentType &&
          !/(text\/html|application\/xhtml|text\/plain)/i.test(response.contentType)
        ) {
          sawPageError = true;
          break;
        }

        page = { url, html: response.body, pageKind: next.pageKind };
        break;
      }

      if (terminal) {
        return {
          ...terminal,
          fields: dedupeFields(fields),
          pagesFetched: result.pagesFetched,
          ownerAmbiguous,
          spendCents,
        };
      }
      if (!page) continue;

      result.pagesFetched += 1;
      if (page.pageKind === 'homepage') {
        homepageOk = true;
        for (const candidate of discoverCandidateLinks(page, domain)) {
          if (queue.length + result.pagesFetched < this.maxContentPages) queue.push(candidate);
        }
      }

      const text = htmlToText(page.html);
      const opts = { siteDomain: domain, observedAt };
      fields.push(
        ...extractEmails(page, text, opts),
        ...extractPhones(page, text, opts),
        ...extractContactForm(page, text, opts),
      );

      // Owner: about/team pages only, deterministic first.
      if (page.pageKind === 'about' || page.pageKind === 'team') {
        const candidate = parseOwnerCandidate(text);
        if (candidate && candidate.confidence >= 0.85) {
          fields.push(ownerField(candidate, page, observedAt));
        } else if (candidate && needsLlm(candidate.confidence, true)) {
          if (!this.qwen.enabled) {
            ownerAmbiguous = true;
          } else {
            const reserveKey = `qwen:${target.businessId}:${domain}:${page.url}`;
            const reservation = this.spendGuard.reserve(
              reserveKey,
              this.qwen.estimatedCostCentsPerCall,
            );
            if (!reservation.ok) {
              ownerAmbiguous = true;
            } else {
              try {
                const extracted = await this.qwen.extract({
                  snippet: candidate.snippet.slice(0, 1200),
                  businessName: target.businessName,
                });
                this.spendGuard.commit(reserveKey, extracted.costCents);
                spendCents += extracted.costCents;
                const name = extracted.ownerName?.trim();
                // Verbatim validation: a hallucinated owner is discarded.
                if (
                  name &&
                  candidate.snippet.toLowerCase().includes(name.toLowerCase()) &&
                  extracted.confidence >= 0.4
                ) {
                  fields.push(
                    ownerField(
                      {
                        name,
                        confidence: Math.min(extracted.confidence, 0.84),
                        snippet: candidate.snippet,
                      },
                      page,
                      observedAt,
                      'qwen_ambiguous_extract',
                    ),
                  );
                } else {
                  ownerAmbiguous = true;
                }
              } catch {
                this.spendGuard.release(reserveKey);
                ownerAmbiguous = true;
              }
            }
          }
        }
      }
    }

    if (!homepageOk) {
      return { ...result, status: 'error', reason: 'homepage_unavailable', retryable: true };
    }

    // 5. Suppression re-check per field before anything is stored/returned.
    const kept = dedupeFields(fields).filter((field) => {
      if (field.kind === 'generic_email' || field.kind === 'published_email') {
        return !this.suppression?.check('email', field.value, target.workspaceId);
      }
      if (field.kind === 'phone') {
        return !this.suppression?.check('phone', field.value, target.workspaceId);
      }
      return true;
    });

    return {
      ...result,
      status: sawPageError ? 'partial' : 'succeeded',
      fields: kept,
      ownerAmbiguous,
      spendCents,
    };
  }
}

/**
 * Sequential reference drain. Production runs N workers claiming from the
 * shared queue; the ack/nack/defer contract is identical.
 */
export async function drainQueue(
  queue: EnrichmentQueue,
  worker: EnrichmentWorker,
  maxJobs = 100,
): Promise<{ processed: number; succeeded: number; retried: number; dead: number }> {
  let processed = 0;
  let succeeded = 0;
  let retried = 0;
  let dead = 0;
  while (processed < maxJobs) {
    const job: EnrichmentJob | null = queue.claim();
    if (!job) break;
    processed += 1;
    if (job.kind !== 'enrich_business') {
      queue.nack(job, `unsupported_kind_${job.kind}`, false);
      dead += 1;
      continue;
    }
    const target = job.payload as unknown as EnrichmentTarget;
    const result = await worker.enrich(target);
    if (result.retryable) {
      const status = queue.nack(job, result.reason ?? result.status, true);
      if (status === 'dead') dead += 1;
      else retried += 1;
    } else {
      queue.ack(job);
      succeeded += 1;
    }
  }
  return { processed, succeeded, retried, dead };
}

/* ------------------------------------------------------------------ */
/* Paid providers — mocked/blocked by default                          */
/* ------------------------------------------------------------------ */

export interface PaidEmailProvider {
  readonly name: string;
  readonly enabled: boolean;
  /** Signed/current terms verified to allow supplying this field to Stone
   *  customers. Unverified terms = the gate stays shut, whatever the price. */
  readonly termsVerified: boolean;
  readonly estimatedCostCentsPerAttempt: number;
  unlockEmail(input: {
    ownerName: string;
    domain: string;
    idempotencyKey: string;
  }): Promise<{ email: string | null; costCents: number; confidence: number }>;
}

/** The only provider wired by default: it can never spend or return data. */
export const BLOCKED_PAID_PROVIDER: PaidEmailProvider = {
  name: 'blocked',
  enabled: false,
  termsVerified: false,
  estimatedCostCentsPerAttempt: 0,
  async unlockEmail() {
    return { email: null, costCents: 0, confidence: 0 };
  },
};

/** Test double with canned results. Never a production data source. */
export class MockPaidProvider implements PaidEmailProvider {
  readonly name = 'mock';
  calls = 0;

  constructor(
    private readonly resultsByDomain: Record<string, string | null>,
    readonly enabled = true,
    readonly termsVerified = true,
    readonly estimatedCostCentsPerAttempt = 2,
  ) {}

  async unlockEmail(input: { ownerName: string; domain: string }) {
    this.calls += 1;
    const email = this.resultsByDomain[input.domain] ?? null;
    return {
      email,
      costCents: email ? this.estimatedCostCentsPerAttempt : 0,
      confidence: email ? 0.82 : 0,
    };
  }
}

export interface ProviderUnlockResult {
  status: 'hit' | 'miss' | 'blocked' | 'suppressed' | 'error';
  reason?: string;
  field?: EnrichedField;
  spendCents: number;
}

/**
 * The unlock gate, in order: suppression -> provider enabled -> terms
 * verified -> budget reserve (kill switch + cap) -> provider call ->
 * suppression re-check on the returned email -> commit on hit, release on
 * miss/error (a miss never charges). Unlocking never sends outreach.
 */
export async function attemptProviderUnlock(input: {
  provider: PaidEmailProvider;
  spendGuard: SpendGuard;
  suppression?: SuppressionChecker;
  ownerName: string;
  domain: string;
  workspaceId?: string;
  idempotencyKey: string;
  observedAt?: string;
}): Promise<ProviderUnlockResult> {
  const domain = normalizeDomain(input.domain);
  const suppressed = input.suppression?.check('domain', domain, input.workspaceId);
  if (suppressed) return { status: 'suppressed', reason: suppressed, spendCents: 0 };
  if (!input.provider.enabled) {
    return { status: 'blocked', reason: 'provider_disabled', spendCents: 0 };
  }
  if (!input.provider.termsVerified) {
    return { status: 'blocked', reason: 'provider_terms_unverified', spendCents: 0 };
  }
  if (input.spendGuard.isSettled(input.idempotencyKey)) {
    // A settled key already spent (or definitively missed): replaying it
    // must never call the provider or charge again.
    return { status: 'blocked', reason: 'duplicate_idempotency_key', spendCents: 0 };
  }
  const reservation = input.spendGuard.reserve(
    input.idempotencyKey,
    input.provider.estimatedCostCentsPerAttempt,
  );
  if (!reservation.ok) {
    return { status: 'blocked', reason: reservation.reason, spendCents: 0 };
  }
  try {
    const found = await input.provider.unlockEmail({
      ownerName: input.ownerName,
      domain,
      idempotencyKey: input.idempotencyKey,
    });
    if (!found.email) {
      input.spendGuard.release(input.idempotencyKey);
      return { status: 'miss', spendCents: 0 };
    }
    const emailSuppressed = input.suppression?.check(
      'email',
      found.email,
      input.workspaceId,
    );
    if (emailSuppressed) {
      input.spendGuard.release(input.idempotencyKey);
      return { status: 'suppressed', reason: emailSuppressed, spendCents: 0 };
    }
    input.spendGuard.commit(input.idempotencyKey, found.costCents);
    return {
      status: 'hit',
      spendCents: found.costCents,
      field: {
        kind: 'published_email',
        value: found.email.toLowerCase(),
        confidence: found.confidence,
        provenance: {
          sourceUrl: `provider://${input.provider.name}`,
          method: 'paid_provider_mock',
          observedAt: input.observedAt ?? new Date().toISOString(),
          extractorVersion: EXTRACTOR_VERSION,
          licenseBasis: 'licensed_provider_per_workspace_unlock',
          evidenceSnippet: `Provider ${input.provider.name} unlock for ${domain}`,
        },
      },
    };
  } catch (error) {
    input.spendGuard.release(input.idempotencyKey);
    return {
      status: 'error',
      reason: error instanceof Error ? error.message : 'provider_error',
      spendCents: 0,
    };
  }
}
