# Lead Database — Swarm Enrichment (Stream 4)

Status: worker module + tests + this plan. **$0 spent.** No accounts, keys,
paid APIs, live crawling, or production changes in this stream. Paid
providers are mocked/blocked by default; Qwen is an injected interface with a
deterministic mock in tests and no adapter wired in.

Code: `api/services/lead-enrichment/` (`types`, `robots`, `extract`, `queue`,
`worker`, `crawl-plan`, `index`) with tests in
`api/services/lead-enrichment/__tests__/lead-enrichment.test.ts` (fixtures
only, zero network). Run: `npx vitest run api/services/lead-enrichment`.

Inputs: Phase 0 `results-enrichment.md` (500-site measured sample),
`swarm/results-swarm.md` (architecture + prototype), `results-sizing.md`
(upfront-populate arithmetic), `results-blueprint.md` (integration rules).

## What the worker does

One job = one business's **own** public website. Order is a compliance
contract:

1. **Suppression first** — business + domain checked before any fetch or
   spend; extracted email/phone re-checked before anything is returned.
   Identifiers are SHA-256 hashed, global + per-workspace scope, optional
   expiry (`InMemorySuppression` is the reference impl; production is a
   table behind the same `SuppressionChecker` interface).
2. **Own-site only** — social/directory hosts (Facebook, Yelp, LinkedIn,
   Google, Angi, …) are invalid targets and are never crawled. No
   LinkedIn/Google/Yelp harvesting anywhere in this design.
3. **Terms registry** — a domain blocked by terms review/opt-out is never
   fetched, whatever robots.txt says. Terms can also impose a slower
   per-domain interval.
4. **robots.txt fail-closed** — unknown/expired/unfetchable = do not fetch.
   robots.txt 401/403/429/5xx = disallow-all (Phase 0: 24 of 30 robots
   blocks were robots.txt itself returning 403 — a WAF saying no; we do not
   push). Only 404/410 means "no robots.txt". Specific UA group beats `*`;
   longest Allow/Disallow pattern wins; `*`/`$` supported; Crawl-delay
   honored as a floor. Checked before **every** page, cached 24h/domain.
5. **Polite rate limits** — 0.5 req/s per domain (burst 1), global swarm cap
   (default 20 req/s), provider/Qwen buckets. Identifying UA
   `StoneAIO-Research/0.1`; never a spoofed browser UA.
6. **At most 3 content pages** — homepage + contact + about/team discovered
   from same-site links; same-domain redirects only (max 3 hops);
   cross-domain redirect = stop (parked/platform pages are not the
   business). 401/403 = terminal `blocked_http`, never evaded or retried
   around. 429/5xx/timeout = retryable. 10s timeout, 1MB body cap,
   HTML/plain-text only.
7. **Deterministic extraction, published values only** — generic email
   (info/estimates/sales/… on the business's own domain), other published
   email (kept labeled `published_email`; outreach use needs a separate
   lawful basis), NANP-validated phone, contact-form URL, and owner name
   only from about/team pages next to an owner/founder/president title.
   **No inferred/guessed emails are ever constructed.** Off-domain generic
   inboxes (web designer/platform) are dropped. Regexes are length-bounded
   and name patterns case-sensitive (Phase 0 lost a run to backtracking).
8. **Provenance + confidence per field** — every `EnrichedField` carries
   source URL, method, observed-at, extractor version, license basis, and a
   ≤240-char evidence snippet. No provenance = not stored. Bands: ≥0.85
   settled, 0.40–0.84 ambiguous, <0.40 discarded.

## Queue semantics

`EnrichmentQueue` is the in-memory reference implementation of the
production contract (Postgres jobs table with `FOR UPDATE SKIP LOCKED`, or
the existing BullMQ infra — **do not add a third queue system**; the store
adapter must preserve these semantics):

- **Idempotency keys** (`enrich:<businessId>:<domain>:<policyVersion>:<yyyy-mm>`):
  re-enqueue returns the existing job; a retry can never double-fetch a
  domain or double-charge a provider.
- **Priority** (lower sooner): searched categories/cities first, bulk
  upfront crawl behind demand-driven work.
- **Claim + lease**: a claimed job is invisible until ack/nack or lease
  expiry, then reclaimable (crash safety).
- **Backoff + jitter** on retryable failure (1s·2^attempt, cap 300s);
  rate-limit deferral consumes **no** attempt and never drops the job
  (the prototype bug where rate-limited Qwen jobs vanished is designed out).
- **Dead-letter** with reason after max attempts (default 4) or on
  non-retryable failure — visible for admin review, never silent.

## Qwen: ambiguous band only

Deterministic parsers settle ≥0.85 and discard <0.40. Qwen is consulted
**only** for an owner candidate in 0.40–0.84 (e.g. "Meet Jane Doe…"), with a
≤1,200-char snippet, and the answer is accepted only if the name appears
**verbatim** in the snippet (hallucination guard), confidence capped at
0.84. Default wiring is `DISABLED_QWEN`: ambiguous owners are flagged
(`ownerAmbiguous: true`), not guessed. Tests use `MockQwenExtractor`
(same contract, token accounting, $0). A real adapter must reuse Stone's
existing DeepInfra Qwen service, prompt "explicitly stated only, else
null", JSON only, temperature 0 — and needs Jack's approval + a budget cap
before it is enabled (see spend guard).

## Paid providers: blocked by default

`attemptProviderUnlock` gate order: suppression → provider enabled → terms
verified → spend reserve → provider call → suppression re-check on the
returned email → commit on hit, release on miss/error (a miss never
charges). The only provider wired by default is `BLOCKED_PAID_PROVIDER`
(can never spend or return data); `MockPaidProvider` exists for tests.
`SpendGuard` defaults to **kill switch on, $0 cap**; every paid/Qwen call
must reserve under an idempotency key first, so retries cannot double-charge
and a cap breach blocks before the provider is called. Unlocking a contact
never sends outreach. Per the Blueprint containment rule, licensed provider
fields stay in the unlocking workspace unless signed terms explicitly allow
pooling — which is why there is **no upfront provider fill** in the plan
below, at any price, until terms are verified.

## Home-services upfront crawl plan (~1.1M)

Arithmetic is code (`crawl-plan.ts`, `planUpfrontCrawl()`), inputs labeled:
1,096,264 US home-services places (**counted**, Nov release; Dec ~1.15–1.24M
unverified), 80% with a website (third-party count), max 4 requests/website
(robots + 3 pages), measured 1.62 content pages/attempted business and 4.9s
mean/business (Phase 0, 500 sites), failure multiplier 1.3–1.6×
(**unverified**), 60–150KB/page (**unverified**).

| Quantity | Value |
|---|---|
| Businesses | 1,096,264 |
| Websites (80%) | 877,011 |
| Max requests (×4) | 3,508,044 |
| Expected requests (robots + 1.62 pages) | 2,297,769 |
| Expected content pages | 1,420,758 |
| @ 50 req/s global | 19.49h max-request bound; **16.59–20.42h** expected with failures |
| @ 20 req/s global | 48.72h max bound; **41.49–51.06h** expected |
| Concurrency to sustain rate | ~94 in-flight @50/s, ~38 @20/s (at measured 4.9s/business) |
| Bandwidth (expected pages) | ~85–213 GB |
| Qwen calls (25% ambiguous share, unverified) | 219,253 |
| Qwen cost estimate | **$27.63** at 800/60 tokens and $0.12/$0.50 per 1M (prices unverified, Qwen3-class; prototype token counts give $3.64) |

Per-domain politeness is never the bottleneck: 0.5 req/s/domain across
877k distinct domains is trivially satisfied; the global cap is a
reputational choice for a named crawler, not a technical limit. Recommended
ramp: start at 20 req/s, watch 403/429/robots-block rates against the Phase 0
baseline (robots 6.0%, 403 3.0%, 429 0.6% of attempted), raise to 50 req/s
only if block rates stay at/below baseline. Kill switch stops the swarm
without touching search.

Projected yields if Phase 0 rates held nationally (**unverified**
extrapolation — 3 metros × 5 trades): succeeded ~563,049; generic email
~105,241; any published email ~249,071; phone ~434,997; contact form
~350,804; published owner name ~45,605. Owner names still need spot-check QA
before display (Phase 0 cleanup left occasional truncations).

Execution shape: shard by domain hash (`shardForDomain`) so each domain's
rate bucket + robots cache stays on one worker; priority = searched
trade/metro first, then the rest; monthly idempotency period makes the crawl
resumable/checkpointed by construction; dead-letter reviewed daily during
the upfront run. Refresh: re-enrich on 90-day TTL for searched inventory,
plus monthly Overture-diff slice (6–15% churn unverified → ~53k–132k
websites, ~1–3h at 50 req/s). Full re-crawl quarterly ≈ the table above.

### Cost of the plan

- Deterministic crawl: **$0** in provider/LLM spend. Compute + bandwidth are
  infra usage (sizing stream estimated tens of dollars for the crawl
  workers; Railway rates unverified — verify live before committing).
- Qwen ambiguous pass: ~$27.63 estimated (above), hard-capped by
  `SpendGuard` (proposed $50 cap + kill switch; enabling needs approval).
- Paid provider email fill: **$0 and not planned upfront** — per-unlock,
  per-workspace only, after terms verification (Blueprint containment).

## Integration points (owned by other streams)

- Persistence: `EnrichmentResult.fields` → `LeadContactPoint` /
  `LeadPersonClaim` with provenance columns (schema stream). This module
  deliberately has no DB dependency.
- Suppression table adapter + send-time re-check (suppression stream);
  this module checks at fetch, store, and unlock.
- Queue store adapter (Postgres `SKIP LOCKED` or existing BullMQ) preserving
  the semantics above; Redis token buckets for multi-process rate limits.
- Real Qwen adapter over the existing DeepInfra service; real provider
  adapter (Icypeas→Findymail) only after signed-terms verification.
- **Owed before any production crawl:** DNS-rebinding defense in the HTTP
  fetcher (resolve + pin public IPs; current guard blocks private/loopback/
  metadata hostnames and non-http(s) only), a public bot-info page for the
  UA, block-rate dashboards/alerts, and Jack's approval of the global rate
  cap + Qwen budget.

## Test script (for Jack / reviewer)

1. `npx vitest run api/services/lead-enrichment` — all fixture-based, no
   network, $0. Covers robots fail-closed, extraction rules, queue
   idempotency/backoff/dead-letter/leases, spend kill-switch/cap, worker
   happy/blocked/suppressed/terms/redirect paths, Qwen ambiguous-only +
   hallucination discard, provider gate order, and crawl-plan arithmetic.
2. Read the happy-path test: robots fetched first, ≤3 pages, every field
   carries provenance, spend $0.
3. Confirm defaults: `DISABLED_QWEN`, `BLOCKED_PAID_PROVIDER`, and
   `SpendGuard` killed at $0 — nothing can spend without explicit wiring.
