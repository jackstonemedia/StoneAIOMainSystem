/**
 * Home-services upfront crawl plan — arithmetic, not a crawl.
 *
 * Every input is labeled measured / cited / unverified in
 * docs/lead-database-enrichment.md. This function exists so the plan's
 * numbers are reproducible and testable instead of hand-waved, and so the
 * scheduler can shard/prioritize the same way the plan describes.
 *
 * Inputs (Phase 0):
 * - 1,096,264 US home-services places (Nov release count; Dec ~1.15-1.24M
 *   unverified).
 * - 80% have a website (third-party count of that set).
 * - Max 4 requests/website: robots.txt + homepage + contact + about/team.
 * - Measured sample (500 trade sites): 1.62 content pages fetched per
 *   attempted business, 64.2% succeeded, mean 4.9s/business at concurrency 3,
 *   generic email 12.0% of attempted, any published email 28.4%, phone
 *   49.6%, contact form 40.0%, published owner name 5.2%.
 * - Politeness: 0.5 req/s per domain; global cap is a choice (20 or 50/s
 *   modeled). Failure/retry wall-time multiplier 1.3-1.6x (unverified).
 */

export interface CrawlPlanInputs {
  businesses: number;
  websiteRate: number;
  maxRequestsPerWebsite: number;
  measuredContentPagesPerBusiness: number;
  globalRatesPerSec: number[];
  failureMultiplierLow: number;
  failureMultiplierHigh: number;
  meanSecondsPerBusiness: number;
  avgPageKbLow: number;
  avgPageKbHigh: number;
  /** Share of websites whose owner candidate lands in the Qwen band. */
  qwenAmbiguousShare: number;
  qwenInputTokensPerCall: number;
  qwenOutputTokensPerCall: number;
  /** USD per 1M tokens. Unverified planning prices — re-verify live. */
  qwenInputUsdPer1M: number;
  qwenOutputUsdPer1M: number;
  /** Phase 0 measured yields, as a share of attempted (with-website) rows. */
  yields: {
    succeeded: number;
    genericEmail: number;
    anyPublishedEmail: number;
    phone: number;
    contactForm: number;
    ownerName: number;
  };
}

export const HOME_SERVICES_INPUTS: CrawlPlanInputs = {
  businesses: 1_096_264,
  websiteRate: 0.8,
  maxRequestsPerWebsite: 4,
  measuredContentPagesPerBusiness: 1.62,
  globalRatesPerSec: [20, 50],
  failureMultiplierLow: 1.3,
  failureMultiplierHigh: 1.6,
  meanSecondsPerBusiness: 4.9,
  avgPageKbLow: 60,
  avgPageKbHigh: 150,
  qwenAmbiguousShare: 0.25,
  qwenInputTokensPerCall: 800,
  qwenOutputTokensPerCall: 60,
  qwenInputUsdPer1M: 0.12,
  qwenOutputUsdPer1M: 0.5,
  yields: {
    succeeded: 0.642,
    genericEmail: 0.12,
    anyPublishedEmail: 0.284,
    phone: 0.496,
    contactForm: 0.4,
    ownerName: 0.052,
  },
};

export interface CrawlPlan {
  businesses: number;
  websites: number;
  maxRequests: number;
  expectedRequests: number;
  expectedContentPages: number;
  byGlobalRate: Array<{
    ratePerSec: number;
    maxRequestHours: number;
    expectedHoursLow: number;
    expectedHoursHigh: number;
    /** In-flight businesses needed to sustain the rate at measured latency. */
    concurrencyNeeded: number;
  }>;
  bandwidthGbLow: number;
  bandwidthGbHigh: number;
  qwenCalls: number;
  qwenCostUsd: number;
  projectedYields: Record<keyof CrawlPlanInputs['yields'], number>;
}

const round = (n: number, places = 2): number => {
  const factor = 10 ** places;
  return Math.round(n * factor) / factor;
};

export function planUpfrontCrawl(inputs: CrawlPlanInputs = HOME_SERVICES_INPUTS): CrawlPlan {
  const websites = Math.round(inputs.businesses * inputs.websiteRate);
  const maxRequests = websites * inputs.maxRequestsPerWebsite;
  const expectedContentPages = Math.round(
    websites * inputs.measuredContentPagesPerBusiness,
  );
  // Expected = one robots.txt per website + measured content pages.
  const expectedRequests = websites + expectedContentPages;

  const byGlobalRate = inputs.globalRatesPerSec.map((ratePerSec) => {
    const expectedSeconds = expectedRequests / ratePerSec;
    const businessesPerSec =
      ratePerSec / (expectedRequests / Math.max(1, websites));
    return {
      ratePerSec,
      maxRequestHours: round(maxRequests / ratePerSec / 3600),
      expectedHoursLow: round((expectedSeconds * inputs.failureMultiplierLow) / 3600),
      expectedHoursHigh: round((expectedSeconds * inputs.failureMultiplierHigh) / 3600),
      concurrencyNeeded: Math.ceil(businessesPerSec * inputs.meanSecondsPerBusiness),
    };
  });

  const qwenCalls = Math.round(websites * inputs.qwenAmbiguousShare);
  const qwenCostUsd = round(
    qwenCalls *
      ((inputs.qwenInputTokensPerCall * inputs.qwenInputUsdPer1M) / 1_000_000 +
        (inputs.qwenOutputTokensPerCall * inputs.qwenOutputUsdPer1M) / 1_000_000),
  );

  const projectedYields = Object.fromEntries(
    Object.entries(inputs.yields).map(([key, rate]) => [key, Math.round(websites * rate)]),
  ) as CrawlPlan['projectedYields'];

  return {
    businesses: inputs.businesses,
    websites,
    maxRequests,
    expectedRequests,
    expectedContentPages,
    byGlobalRate,
    bandwidthGbLow: round((expectedContentPages * inputs.avgPageKbLow) / 1_000_000),
    bandwidthGbHigh: round((expectedContentPages * inputs.avgPageKbHigh) / 1_000_000),
    qwenCalls,
    qwenCostUsd,
    projectedYields,
  };
}

/**
 * Deterministic shard for a domain, so N workers partition the crawl with
 * no coordination and a domain always lands on the same worker (its rate
 * bucket and robots cache stay local). FNV-1a; not cryptographic.
 */
export function shardForDomain(domain: string, shardCount: number): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < domain.length; i++) {
    hash ^= domain.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash % Math.max(1, shardCount);
}
