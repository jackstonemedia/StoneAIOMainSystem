import { describe, expect, it } from 'vitest';
import {
  attemptProviderUnlock,
  BLOCKED_PAID_PROVIDER,
  classifyEmail,
  discoverCandidateLinks,
  drainQueue,
  EnrichmentQueue,
  EnrichmentWorker,
  enrichmentIdempotencyKey,
  extractContactForm,
  extractEmails,
  extractPhones,
  htmlToText,
  InMemorySuppression,
  isPathAllowed,
  MockPaidProvider,
  MockQwenExtractor,
  normalizeDomain,
  normalizePhone,
  parseOwnerCandidate,
  parseRobotsTxt,
  planUpfrontCrawl,
  policyForRobotsHttpStatus,
  RateLimiter,
  RobotsCache,
  shardForDomain,
  SpendGuard,
  TermsRegistry,
  type FetchResponse,
  type PageFetcher,
} from '../index.js';

/* Fixtures only: zero network, zero spend, deterministic clock. */

function fakeClock(start = 1_700_000_000_000) {
  let now = start;
  return {
    now: () => now,
    sleep: async (ms: number) => {
      now += ms;
    },
    advance: (ms: number) => {
      now += ms;
    },
  };
}

class FixtureFetcher implements PageFetcher {
  readonly calls: string[] = [];
  constructor(private readonly routes: Record<string, FetchResponse>) {}
  async fetch(url: string): Promise<FetchResponse> {
    this.calls.push(url);
    const route = this.routes[url];
    if (!route) return { status: 404, body: 'not found', contentType: 'text/html' };
    return route;
  }
}

const html = (body: string): FetchResponse => ({
  status: 200,
  body,
  contentType: 'text/html; charset=utf-8',
});

const HOMEPAGE = `<html><body>
  <h1>Acme Painting</h1>
  <a href="mailto:info@acmepainting.example.com">Email us</a>
  <a href="tel:+1-512-200-1234">Call</a>
  <p>Estimates: estimates@acmepainting.example.com or jane.doe@gmail.com</p>
  <p>Designer credit: hello@webdesigner.example.org</p>
  <a href="/contact">Contact</a> <a href="/about">About</a> <a href="/gallery">Gallery</a>
</body></html>`;

const CONTACT = `<html><body><h1>Contact</h1>
  <form action="/submit-quote" method="post"><input name="name"></form>
  <p>512.200.1234</p></body></html>`;

const ABOUT = `<html><body><h1>About us</h1>
  <p>Owner: Jane Doe</p><p>Family owned since 2009.</p></body></html>`;

function siteRoutes(overrides: Record<string, FetchResponse> = {}) {
  return {
    'https://acmepainting.example.com/robots.txt': {
      status: 200,
      body: 'User-agent: *\nAllow: /\n',
      contentType: 'text/plain',
    },
    'https://acmepainting.example.com/': html(HOMEPAGE),
    'https://acmepainting.example.com/contact': html(CONTACT),
    'https://acmepainting.example.com/about': html(ABOUT),
    ...overrides,
  };
}

function makeWorker(
  fetcher: PageFetcher,
  clock: ReturnType<typeof fakeClock>,
  extra: ConstructorParameters<typeof EnrichmentWorker>[0] extends never
    ? never
    : Partial<ConstructorParameters<typeof EnrichmentWorker>[0]> = {},
) {
  return new EnrichmentWorker({
    fetcher,
    now: clock.now,
    sleep: clock.sleep,
    rateLimiter: new RateLimiter(
      { domain: { ratePerSec: 0.5, burst: 1 }, global: { ratePerSec: 1000, burst: 1000 } },
      clock.now,
    ),
    ...extra,
  });
}

const TARGET = {
  businessId: 'biz_1',
  businessName: 'Acme Painting',
  website: 'https://acmepainting.example.com/',
};

describe('robots.txt (fail-closed)', () => {
  it('specific group beats wildcard; longest pattern wins; Allow wins ties', () => {
    const policy = parseRobotsTxt(
      [
        'User-agent: *',
        'Disallow: /',
        '',
        'User-agent: StoneAIO-Research',
        'Disallow: /admin',
        'Allow: /admin/public',
        'Crawl-delay: 5',
      ].join('\n'),
    );
    expect(isPathAllowed(policy, '/')).toBe(true);
    expect(isPathAllowed(policy, '/admin/x')).toBe(false);
    expect(isPathAllowed(policy, '/admin/public/page')).toBe(true);
    expect(policy.crawlDelaySeconds).toBe(5);
  });

  it('supports * wildcards and $ anchors', () => {
    const policy = parseRobotsTxt('User-agent: *\nDisallow: /*.pdf$\nDisallow: /tmp/*\n');
    expect(isPathAllowed(policy, '/brochure.pdf')).toBe(false);
    expect(isPathAllowed(policy, '/brochure.pdf.html')).toBe(true);
    expect(isPathAllowed(policy, '/tmp/anything')).toBe(false);
  });

  it('401/403/429/5xx robots = disallow-all; only 404/410 = no restrictions', () => {
    for (const status of [401, 403, 429, 500, 418]) {
      const policy = policyForRobotsHttpStatus(status)!;
      expect(policy.fetchable).toBe(false);
      expect(isPathAllowed(policy, '/')).toBe(false);
    }
    for (const status of [404, 410]) {
      expect(policyForRobotsHttpStatus(status)!.fetchable).toBe(true);
    }
    expect(policyForRobotsHttpStatus(200)).toBeNull();
  });

  it('cache expiry returns unknown (caller must re-ask, never assume)', () => {
    const clock = fakeClock();
    const cache = new RobotsCache(1000, clock.now);
    cache.set('example.com', parseRobotsTxt('User-agent: *\nAllow: /\n'));
    expect(cache.get('example.com')).toBeDefined();
    clock.advance(1001);
    expect(cache.get('example.com')).toBeUndefined();
  });
});

describe('deterministic extraction', () => {
  const page = { url: 'https://acmepainting.example.com/', html: HOMEPAGE, pageKind: 'homepage' as const };
  const opts = { siteDomain: 'acmepainting.example.com', observedAt: '2026-12-29T00:00:00Z' };

  it('generic vs published email; off-domain generic dropped, published gmail kept', () => {
    const fields = extractEmails(page, htmlToText(HOMEPAGE), opts);
    const byValue = new Map(fields.map((f) => [f.value, f]));
    expect(byValue.get('info@acmepainting.example.com')?.kind).toBe('generic_email');
    expect(byValue.get('estimates@acmepainting.example.com')?.kind).toBe('generic_email');
    expect(byValue.get('jane.doe@gmail.com')?.kind).toBe('published_email');
    expect(byValue.has('hello@webdesigner.example.org')).toBe(false);
    expect(classifyEmail('sales@x.com')).toBe('generic');
    for (const field of fields) {
      expect(field.provenance.sourceUrl).toBe(page.url);
      expect(field.provenance.method).toBe('deterministic_parser');
      expect(field.provenance.licenseBasis).toBe('published_on_business_own_site');
    }
  });

  it('phone normalization rejects fictional/invalid NANP numbers', () => {
    expect(normalizePhone('(512) 200-1234')).toBe('+15122001234');
    expect(normalizePhone('1-512-200-1234')).toBe('+15122001234');
    expect(normalizePhone('512-555-0142')).toBe('');
    expect(normalizePhone('123-200-1234')).toBe('');
    const fields = extractPhones(page, htmlToText(HOMEPAGE), opts);
    expect(fields.map((f) => f.value)).toContain('+15122001234');
  });

  it('contact form URL from form action; same-site contact link fallback', () => {
    const contactPage = {
      url: 'https://acmepainting.example.com/contact',
      html: CONTACT,
      pageKind: 'contact' as const,
    };
    const [form] = extractContactForm(contactPage, htmlToText(CONTACT), opts);
    expect(form.value).toBe('https://acmepainting.example.com/submit-quote');
    const [link] = extractContactForm(page, htmlToText(HOMEPAGE), opts);
    expect(link.kind).toBe('contact_form_url');
    expect(link.confidence).toBeLessThan(form.confidence);
  });

  it('owner patterns: settled, ambiguous, and non-name guards', () => {
    expect(parseOwnerCandidate('Owner: Jane Doe founded us')).toMatchObject({
      name: 'Jane Doe',
      confidence: 0.92,
    });
    expect(parseOwnerCandidate('Meet Jane Doe, our painter')?.confidence).toBe(0.55);
    expect(parseOwnerCandidate('Senior Vice President of Sales')).toBeNull();
    expect(parseOwnerCandidate('Family Owned And Operated')).toBeNull();
    expect(parseOwnerCandidate('No people mentioned here at all')).toBeNull();
  });

  it('candidate links are same-site contact/about/team only', () => {
    const links = discoverCandidateLinks(page, 'acmepainting.example.com');
    expect(links.map((l) => l.pageKind)).toEqual(['contact', 'about']);
    expect(normalizeDomain('https://www.Example.com/x')).toBe('example.com');
  });
});

describe('queue: idempotency, backoff, dead-letter, leases', () => {
  it('same idempotency key never creates a second job', () => {
    const queue = new EnrichmentQueue(fakeClock().now, () => 0);
    const first = queue.enqueue({ kind: 'enrich_business', payload: {}, idempotencyKey: 'k1' });
    const second = queue.enqueue({ kind: 'enrich_business', payload: {}, idempotencyKey: 'k1' });
    expect(second.deduped).toBe(true);
    expect(second.job.jobId).toBe(first.job.jobId);
    expect(queue.size).toBe(1);
  });

  it('priority order, exponential backoff, then dead-letter with reason', () => {
    const clock = fakeClock();
    const queue = new EnrichmentQueue(clock.now, () => 0);
    queue.enqueue({ kind: 'enrich_business', payload: {}, idempotencyKey: 'low', priority: 9 });
    const { job: urgent } = queue.enqueue({
      kind: 'enrich_business',
      payload: {},
      idempotencyKey: 'urgent',
      priority: 1,
      maxAttempts: 2,
    });
    expect(queue.claim()?.jobId).toBe(urgent.jobId);
    expect(queue.nack(urgent, 'http_500')).toBe('queued');
    expect(urgent.nextRunAtMs).toBeGreaterThan(clock.now());
    clock.advance(10_000);
    const reclaimed = queue.claim();
    expect(reclaimed?.jobId).toBe(urgent.jobId);
    expect(queue.nack(urgent, 'http_500')).toBe('dead');
    expect(queue.deadLetter[0].lastError).toBe('http_500');
  });

  it('rate-limited claim skips without consuming an attempt; lease expiry reclaims', () => {
    const clock = fakeClock();
    const queue = new EnrichmentQueue(clock.now, () => 0, 1000);
    const { job } = queue.enqueue({
      kind: 'enrich_business',
      payload: {},
      idempotencyKey: 'k',
      rateKey: 'domain:example.com',
    });
    expect(queue.claim(() => false)).toBeNull();
    expect(job.attempts).toBe(0);
    expect(queue.claim()?.jobId).toBe(job.jobId);
    clock.advance(1001); // worker died holding the lease
    expect(queue.claim()?.jobId).toBe(job.jobId);
  });

  it('per-domain rate limit: 0.5 req/s, other domains unaffected', () => {
    const clock = fakeClock();
    const limiter = new RateLimiter(
      { domain: { ratePerSec: 0.5, burst: 1 }, global: { ratePerSec: 1000, burst: 1000 } },
      clock.now,
    );
    expect(limiter.allow('domain:a.example.com')).toBe(true);
    expect(limiter.allow('domain:a.example.com')).toBe(false);
    expect(limiter.allow('domain:b.example.com')).toBe(true);
    clock.advance(2000);
    expect(limiter.allow('domain:a.example.com')).toBe(true);
  });
});

describe('spend guard: kill switch + budget cap', () => {
  it('defaults killed at $0; zero-cent work still passes', () => {
    const guard = new SpendGuard();
    expect(guard.reserve('a', 1)).toEqual({ ok: false, reason: 'kill_switch_on' });
    expect(guard.reserve('free', 0).ok).toBe(true);
  });

  it('cap enforced across reserve+commit; reserve is idempotent; release frees', () => {
    const guard = new SpendGuard({ killSwitch: false, budgetCapCents: 10 });
    expect(guard.reserve('a', 6).ok).toBe(true);
    expect(guard.reserve('a', 6).ok).toBe(true); // retry-safe, no double hold
    expect(guard.reserve('b', 5)).toEqual({ ok: false, reason: 'budget_cap_exceeded' });
    guard.release('a');
    expect(guard.reserve('b', 5).ok).toBe(true);
    guard.commit('b', 5);
    expect(guard.spentCents).toBe(5);
    expect(guard.reserve('c', 6).ok).toBe(false);
  });
});

describe('worker (fixture sites, $0)', () => {
  it('happy path: robots first, <=3 pages, provenance on every field', async () => {
    const clock = fakeClock();
    const fetcher = new FixtureFetcher(siteRoutes());
    const worker = makeWorker(fetcher, clock);
    const result = await worker.enrich(TARGET);
    expect(result.status).toBe('succeeded');
    expect(result.pagesFetched).toBe(3);
    expect(result.spendCents).toBe(0);
    expect(fetcher.calls[0]).toContain('/robots.txt');
    const kinds = new Set(result.fields.map((f) => f.kind));
    expect(kinds).toEqual(
      new Set(['generic_email', 'published_email', 'phone', 'contact_form_url', 'owner_name']),
    );
    const owner = result.fields.find((f) => f.kind === 'owner_name');
    expect(owner).toMatchObject({ value: 'Jane Doe', confidence: 0.92 });
    for (const field of result.fields) {
      expect(field.provenance.sourceUrl).toContain('acmepainting.example.com');
      expect(field.provenance.observedAt).toBeTruthy();
      expect(field.provenance.extractorVersion).toBeTruthy();
    }
  });

  it('robots.txt 403 = blocked_by_robots and no page is ever fetched', async () => {
    const clock = fakeClock();
    const fetcher = new FixtureFetcher(
      siteRoutes({
        'https://acmepainting.example.com/robots.txt': { status: 403, body: 'forbidden' },
      }),
    );
    const result = await makeWorker(fetcher, clock).enrich(TARGET);
    expect(result.status).toBe('blocked_by_robots');
    expect(fetcher.calls).toHaveLength(1);
  });

  it('robots.txt 500 fails closed but retryable and is not cached for a day', async () => {
    const clock = fakeClock();
    const fetcher = new FixtureFetcher(
      siteRoutes({
        'https://acmepainting.example.com/robots.txt': { status: 500, body: 'oops' },
      }),
    );
    const worker = makeWorker(fetcher, clock);
    const first = await worker.enrich(TARGET);
    expect(first).toMatchObject({ status: 'blocked_by_robots', retryable: true });
    await worker.enrich(TARGET);
    expect(fetcher.calls.filter((u) => u.endsWith('/robots.txt'))).toHaveLength(2);
    expect(fetcher.calls.some((u) => u.endsWith('example.com/'))).toBe(false);
  });

  it('robots disallowing /about yields partial with no owner guess', async () => {
    const clock = fakeClock();
    const fetcher = new FixtureFetcher(
      siteRoutes({
        'https://acmepainting.example.com/robots.txt': {
          status: 200,
          body: 'User-agent: *\nDisallow: /about\n',
          contentType: 'text/plain',
        },
      }),
    );
    const result = await makeWorker(fetcher, clock).enrich(TARGET);
    expect(result.status).toBe('partial');
    expect(result.fields.some((f) => f.kind === 'owner_name')).toBe(false);
    expect(fetcher.calls.some((u) => u.endsWith('/about'))).toBe(false);
  });

  it('403 homepage is terminal blocked_http; 429 is retryable', async () => {
    const clock = fakeClock();
    const blocked = new FixtureFetcher(
      siteRoutes({ 'https://acmepainting.example.com/': { status: 403, body: 'bot wall' } }),
    );
    const blockedResult = await makeWorker(blocked, clock).enrich(TARGET);
    expect(blockedResult).toMatchObject({ status: 'blocked_http', retryable: false });

    const limited = new FixtureFetcher(
      siteRoutes({ 'https://acmepainting.example.com/': { status: 429, body: 'slow down' } }),
    );
    const limitedResult = await makeWorker(limited, clock).enrich(TARGET);
    expect(limitedResult).toMatchObject({ status: 'error', reason: 'http_429', retryable: true });
  });

  it('suppressed domain and terms-blocked domain are never fetched', async () => {
    const clock = fakeClock();
    const suppression = new InMemorySuppression(clock.now);
    suppression.add('domain', 'acmepainting.example.com', 'opt_out');
    const fetcher1 = new FixtureFetcher(siteRoutes());
    const suppressed = await makeWorker(fetcher1, clock, { suppression }).enrich(TARGET);
    expect(suppressed.status).toBe('suppressed');
    expect(fetcher1.calls).toHaveLength(0);

    const terms = new TermsRegistry();
    terms.set('acmepainting.example.com', { blocked: true, reason: 'terms_review' });
    const fetcher2 = new FixtureFetcher(siteRoutes());
    const blocked = await makeWorker(fetcher2, clock, { terms }).enrich(TARGET);
    expect(blocked).toMatchObject({ status: 'blocked_terms', reason: 'terms_review' });
    expect(fetcher2.calls).toHaveLength(0);
  });

  it('social/directory URLs are invalid targets, never crawled', async () => {
    const clock = fakeClock();
    const fetcher = new FixtureFetcher({});
    const result = await makeWorker(fetcher, clock).enrich({
      businessId: 'biz_2',
      website: 'https://www.facebook.com/acmepainting',
    });
    expect(result.status).toBe('invalid_target');
    expect(fetcher.calls).toHaveLength(0);
  });

  it('suppressed published email is filtered out of stored fields', async () => {
    const clock = fakeClock();
    const suppression = new InMemorySuppression(clock.now);
    suppression.add('email', 'info@acmepainting.example.com', 'opt_out');
    const result = await makeWorker(new FixtureFetcher(siteRoutes()), clock, {
      suppression,
    }).enrich(TARGET);
    expect(result.fields.some((f) => f.value === 'info@acmepainting.example.com')).toBe(false);
    expect(result.fields.some((f) => f.value === 'estimates@acmepainting.example.com')).toBe(true);
  });

  it('cross-domain redirect is not followed', async () => {
    const clock = fakeClock();
    const fetcher = new FixtureFetcher(
      siteRoutes({
        'https://acmepainting.example.com/': {
          status: 302,
          body: '',
          location: 'https://parked.example.net/',
        },
      }),
    );
    const result = await makeWorker(fetcher, clock).enrich(TARGET);
    expect(result).toMatchObject({ status: 'error', reason: 'cross_domain_redirect' });
    expect(fetcher.calls.some((u) => u.includes('parked'))).toBe(false);
  });
});

describe('Qwen ambiguous-only gate', () => {
  const ambiguousRoutes = () =>
    siteRoutes({
      'https://acmepainting.example.com/about': html(
        '<html><body><p>Meet Jane Doe and her team of painters.</p></body></html>',
      ),
    });

  it('no Qwen wired: ambiguous owner is flagged, never stored as fact', async () => {
    const clock = fakeClock();
    const result = await makeWorker(new FixtureFetcher(ambiguousRoutes()), clock).enrich(TARGET);
    expect(result.ownerAmbiguous).toBe(true);
    expect(result.fields.some((f) => f.kind === 'owner_name')).toBe(false);
    expect(result.spendCents).toBe(0);
  });

  it('mock Qwen resolves the ambiguous band at $0 with provenance', async () => {
    const clock = fakeClock();
    const qwen = new MockQwenExtractor();
    const result = await makeWorker(new FixtureFetcher(ambiguousRoutes()), clock, {
      qwen,
    }).enrich(TARGET);
    expect(qwen.calls).toBe(1);
    const owner = result.fields.find((f) => f.kind === 'owner_name');
    expect(owner).toMatchObject({ value: 'Jane Doe', confidence: 0.78 });
    expect(owner?.provenance.method).toBe('qwen_ambiguous_extract');
    expect(result.spendCents).toBe(0);
  });

  it('settled deterministic owner never calls Qwen', async () => {
    const clock = fakeClock();
    const qwen = new MockQwenExtractor();
    await makeWorker(new FixtureFetcher(siteRoutes()), clock, { qwen }).enrich(TARGET);
    expect(qwen.calls).toBe(0);
  });

  it('hallucinated Qwen owner (not verbatim in snippet) is discarded', async () => {
    const clock = fakeClock();
    const hallucinating = {
      enabled: true,
      estimatedCostCentsPerCall: 0,
      async extract() {
        return {
          ownerName: 'John Smith',
          confidence: 0.99,
          inputTokens: 10,
          outputTokens: 5,
          costCents: 0,
        };
      },
    };
    const result = await makeWorker(new FixtureFetcher(ambiguousRoutes()), clock, {
      qwen: hallucinating,
    }).enrich(TARGET);
    expect(result.fields.some((f) => f.kind === 'owner_name')).toBe(false);
    expect(result.ownerAmbiguous).toBe(true);
  });
});

describe('paid provider gate (mocked/blocked by default)', () => {
  const base = {
    ownerName: 'Jane Doe',
    domain: 'acmepainting.example.com',
    idempotencyKey: 'unlock:ws1:biz_1',
  };

  it('default provider is blocked and spends nothing', async () => {
    const result = await attemptProviderUnlock({
      ...base,
      provider: BLOCKED_PAID_PROVIDER,
      spendGuard: new SpendGuard({ killSwitch: false, budgetCapCents: 1000 }),
    });
    expect(result).toMatchObject({ status: 'blocked', reason: 'provider_disabled', spendCents: 0 });
  });

  it('unverified terms keep the gate shut even when enabled', async () => {
    const provider = new MockPaidProvider({ 'acmepainting.example.com': 'jane@acmepainting.example.com' }, true, false);
    const result = await attemptProviderUnlock({
      ...base,
      provider,
      spendGuard: new SpendGuard({ killSwitch: false, budgetCapCents: 1000 }),
    });
    expect(result).toMatchObject({ status: 'blocked', reason: 'provider_terms_unverified' });
    expect(provider.calls).toBe(0);
  });

  it('kill switch and budget cap block before the provider is called', async () => {
    const provider = new MockPaidProvider({ 'acmepainting.example.com': 'jane@acmepainting.example.com' });
    const killed = await attemptProviderUnlock({ ...base, provider, spendGuard: new SpendGuard() });
    expect(killed).toMatchObject({ status: 'blocked', reason: 'kill_switch_on' });
    const capped = await attemptProviderUnlock({
      ...base,
      provider,
      spendGuard: new SpendGuard({ killSwitch: false, budgetCapCents: 1 }),
    });
    expect(capped).toMatchObject({ status: 'blocked', reason: 'budget_cap_exceeded' });
    expect(provider.calls).toBe(0);
  });

  it('mock hit commits spend with provenance; miss releases (no charge)', async () => {
    const guard = new SpendGuard({ killSwitch: false, budgetCapCents: 100 });
    const hitProvider = new MockPaidProvider({
      'acmepainting.example.com': 'jane@acmepainting.example.com',
    });
    const hit = await attemptProviderUnlock({ ...base, provider: hitProvider, spendGuard: guard });
    expect(hit.status).toBe('hit');
    expect(hit.field?.provenance.method).toBe('paid_provider_mock');
    expect(guard.spentCents).toBe(2);
    const replay = await attemptProviderUnlock({ ...base, provider: hitProvider, spendGuard: guard });
    expect(replay).toMatchObject({ status: 'blocked', reason: 'duplicate_idempotency_key' });
    expect(hitProvider.calls).toBe(1);
    expect(guard.spentCents).toBe(2);

    const missProvider = new MockPaidProvider({});
    const miss = await attemptProviderUnlock({
      ...base,
      idempotencyKey: 'unlock:ws1:biz_2',
      provider: missProvider,
      spendGuard: guard,
    });
    expect(miss).toMatchObject({ status: 'miss', spendCents: 0 });
    expect(guard.spentCents).toBe(2);
    expect(guard.reservedTotalCents).toBe(0);
  });

  it('suppression wins before spend and again on the returned email', async () => {
    const suppression = new InMemorySuppression();
    suppression.add('email', 'jane@acmepainting.example.com', 'opt_out');
    const guard = new SpendGuard({ killSwitch: false, budgetCapCents: 100 });
    const provider = new MockPaidProvider({
      'acmepainting.example.com': 'jane@acmepainting.example.com',
    });
    const result = await attemptProviderUnlock({
      ...base,
      provider,
      spendGuard: guard,
      suppression,
    });
    expect(result).toMatchObject({ status: 'suppressed', spendCents: 0 });
    expect(guard.spentCents).toBe(0);
    expect(guard.reservedTotalCents).toBe(0);
  });
});

describe('home-services upfront crawl plan (arithmetic)', () => {
  it('matches the labeled Phase 0 inputs exactly', () => {
    const plan = planUpfrontCrawl();
    expect(plan.businesses).toBe(1_096_264);
    expect(plan.websites).toBe(877_011);
    expect(plan.maxRequests).toBe(3_508_044);
    expect(plan.expectedContentPages).toBe(1_420_758);
    expect(plan.expectedRequests).toBe(2_297_769);
    const at50 = plan.byGlobalRate.find((r) => r.ratePerSec === 50)!;
    expect(at50.maxRequestHours).toBe(19.49);
    expect(at50.expectedHoursLow).toBe(16.59);
    expect(at50.expectedHoursHigh).toBe(20.42);
    expect(at50.concurrencyNeeded).toBe(94);
    expect(plan.qwenCalls).toBe(219_253);
    expect(plan.qwenCostUsd).toBe(27.63);
    expect(plan.projectedYields.genericEmail).toBe(105_241);
    expect(plan.projectedYields.ownerName).toBe(45_605);
  });

  it('domain sharding is deterministic and in range', () => {
    expect(shardForDomain('acmepainting.example.com', 16)).toBe(
      shardForDomain('acmepainting.example.com', 16),
    );
    for (const domain of ['a.com', 'b.com', 'c.com', 'd.com']) {
      const shard = shardForDomain(domain, 8);
      expect(shard).toBeGreaterThanOrEqual(0);
      expect(shard).toBeLessThan(8);
    }
  });
});

describe('queue drain integration', () => {
  it('enqueues idempotently and drains to done', async () => {
    const clock = fakeClock();
    const queue = new EnrichmentQueue(clock.now, () => 0);
    const key = enrichmentIdempotencyKey(TARGET, 'v1', '2026-12');
    queue.enqueue({ kind: 'enrich_business', payload: { ...TARGET }, idempotencyKey: key, rateKey: 'domain:acmepainting.example.com' });
    const dup = queue.enqueue({ kind: 'enrich_business', payload: { ...TARGET }, idempotencyKey: key });
    expect(dup.deduped).toBe(true);
    const worker = makeWorker(new FixtureFetcher(siteRoutes()), clock);
    const summary = await drainQueue(queue, worker);
    expect(summary).toEqual({ processed: 1, succeeded: 1, retried: 0, dead: 0 });
    expect(queue.pendingCount()).toBe(0);
  });
});
