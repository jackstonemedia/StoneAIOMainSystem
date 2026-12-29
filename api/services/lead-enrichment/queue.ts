/**
 * Swarm queue semantics + politeness rate limits + spend guard.
 *
 * This is the in-memory reference implementation of the production contract:
 * - Production mapping (Blueprint): Postgres jobs table claimed with
 *   `SELECT ... FOR UPDATE SKIP LOCKED` (or the existing BullMQ infra) +
 *   Redis token buckets. Do NOT add a third queue system; whichever store is
 *   wired in must preserve exactly these semantics.
 * - Idempotency: enqueueing the same idempotency key twice returns the
 *   existing job and never creates a second run (so a retry can never
 *   double-fetch a domain or double-charge a provider).
 * - Claim/lease: a claimed job is invisible until ack/nack or lease expiry,
 *   after which another worker may reclaim it (crash safety).
 * - Retry: exponential backoff with jitter; rate-limit deferral does NOT
 *   consume an attempt. Exhausted/non-retryable jobs go to dead-letter with
 *   a reason, visible for admin inspection — never silently dropped.
 */

export type JobKind = 'enrich_business' | 'qwen_extract' | 'provider_unlock';
export type JobStatus = 'queued' | 'running' | 'done' | 'dead';

export interface EnrichmentJob<TPayload = Record<string, unknown>> {
  jobId: string;
  kind: JobKind;
  payload: TPayload;
  idempotencyKey: string;
  /** Lower runs sooner. Searched categories/cities get lower numbers. */
  priority: number;
  attempts: number;
  maxAttempts: number;
  nextRunAtMs: number;
  status: JobStatus;
  /** e.g. `domain:example.com`, `provider:icypeas`, `qwen:deepinfra`. */
  rateKey?: string;
  leaseExpiresAtMs?: number;
  lastError?: string;
  seq: number;
}

export interface EnqueueInput<TPayload = Record<string, unknown>> {
  kind: JobKind;
  payload: TPayload;
  idempotencyKey: string;
  priority?: number;
  maxAttempts?: number;
  rateKey?: string;
  delayMs?: number;
}

let jobCounter = 0;

export class EnrichmentQueue {
  private readonly jobs = new Map<string, EnrichmentJob>();
  private readonly byIdempotencyKey = new Map<string, string>();
  readonly deadLetter: EnrichmentJob[] = [];
  readonly stats = { enqueued: 0, deduped: 0, done: 0, retried: 0, dead: 0, deferred: 0 };
  private seq = 0;

  constructor(
    private readonly now: () => number = Date.now,
    private readonly rng: () => number = Math.random,
    private readonly leaseMs = 5 * 60 * 1000,
  ) {}

  enqueue<TPayload>(input: EnqueueInput<TPayload>): { job: EnrichmentJob<TPayload>; deduped: boolean } {
    const existingId = this.byIdempotencyKey.get(input.idempotencyKey);
    if (existingId) {
      this.stats.deduped += 1;
      return { job: this.jobs.get(existingId) as EnrichmentJob<TPayload>, deduped: true };
    }
    const job: EnrichmentJob<TPayload> = {
      jobId: `job_${++jobCounter}`,
      kind: input.kind,
      payload: input.payload,
      idempotencyKey: input.idempotencyKey,
      priority: input.priority ?? 5,
      attempts: 0,
      maxAttempts: input.maxAttempts ?? 4,
      nextRunAtMs: this.now() + (input.delayMs ?? 0),
      status: 'queued',
      rateKey: input.rateKey,
      seq: this.seq++,
    };
    this.jobs.set(job.jobId, job as EnrichmentJob);
    this.byIdempotencyKey.set(input.idempotencyKey, job.jobId);
    this.stats.enqueued += 1;
    return { job, deduped: false };
  }

  /**
   * Claim the next ready job. `allowRate` is consulted per candidate; a
   * rate-limited job is skipped (not dropped, no attempt consumed) so one
   * hot domain cannot head-of-line block the swarm.
   */
  claim(allowRate: (rateKey?: string) => boolean = () => true): EnrichmentJob | null {
    const now = this.now();
    const ready = [...this.jobs.values()]
      .filter(
        (j) =>
          (j.status === 'queued' && j.nextRunAtMs <= now) ||
          (j.status === 'running' && (j.leaseExpiresAtMs ?? 0) <= now),
      )
      .sort((a, b) => a.priority - b.priority || a.nextRunAtMs - b.nextRunAtMs || a.seq - b.seq);
    for (const job of ready) {
      if (!allowRate(job.rateKey)) {
        this.stats.deferred += 1;
        continue;
      }
      job.status = 'running';
      job.leaseExpiresAtMs = now + this.leaseMs;
      return job;
    }
    return null;
  }

  ack(job: EnrichmentJob): void {
    job.status = 'done';
    job.leaseExpiresAtMs = undefined;
    this.stats.done += 1;
  }

  /** Retry with backoff, or dead-letter. Returns the resulting status. */
  nack(job: EnrichmentJob, error: string, retryable = true): JobStatus {
    job.attempts += 1;
    job.lastError = error;
    job.leaseExpiresAtMs = undefined;
    if (!retryable || job.attempts >= job.maxAttempts) {
      job.status = 'dead';
      this.deadLetter.push(job);
      this.stats.dead += 1;
      return job.status;
    }
    const baseMs = Math.min(300_000, 1000 * 2 ** job.attempts);
    const jitterMs = baseMs * 0.5 * this.rng();
    job.nextRunAtMs = this.now() + baseMs + jitterMs;
    job.status = 'queued';
    this.stats.retried += 1;
    return job.status;
  }

  /** Push a job back without consuming an attempt (429 / rate limit). */
  defer(job: EnrichmentJob, delayMs: number, reason: string): void {
    job.nextRunAtMs = this.now() + Math.max(0, delayMs);
    job.status = 'queued';
    job.leaseExpiresAtMs = undefined;
    job.lastError = reason;
    this.stats.deferred += 1;
  }

  get size(): number {
    return this.jobs.size;
  }

  pendingCount(): number {
    return [...this.jobs.values()].filter((j) => j.status === 'queued' || j.status === 'running')
      .length;
  }
}

/** Token bucket. `take` is the only mutation; clock is injectable for tests. */
export class TokenBucket {
  private tokens: number;
  private updatedAtMs: number;

  constructor(
    private readonly ratePerSec: number,
    private readonly burst: number,
    private readonly now: () => number = Date.now,
  ) {
    this.tokens = burst;
    this.updatedAtMs = now();
  }

  private refill(): void {
    const now = this.now();
    const refill = ((now - this.updatedAtMs) / 1000) * this.ratePerSec;
    this.tokens = Math.min(this.burst, this.tokens + refill);
    this.updatedAtMs = now;
  }

  /** Non-consuming availability check (so a denied request burns nothing). */
  available(): boolean {
    this.refill();
    return this.tokens >= 1;
  }

  take(): boolean {
    if (!this.available()) return false;
    this.tokens -= 1;
    return true;
  }

  /** Milliseconds until at least one token is available. */
  retryAfterMs(): number {
    this.refill();
    if (this.tokens >= 1) return 0;
    return Math.ceil(((1 - this.tokens) / this.ratePerSec) * 1000);
  }
}

export interface RatePolicy {
  ratePerSec: number;
  burst: number;
}

/**
 * Politeness defaults: 0.5 req/s per domain (one request per 2s to any one
 * business, burst 1), a global swarm cap, and conservative provider/Qwen
 * buckets. robots.txt Crawl-delay can only slow a domain further — the
 * worker enforces it as an additional minimum interval.
 */
export const DEFAULT_RATE_POLICIES: Record<string, RatePolicy> = {
  domain: { ratePerSec: 0.5, burst: 1 },
  global: { ratePerSec: 20, burst: 20 },
  provider: { ratePerSec: 5, burst: 5 },
  qwen: { ratePerSec: 5, burst: 5 },
};

export class RateLimiter {
  private readonly buckets = new Map<string, TokenBucket>();
  private readonly globalBucket: TokenBucket;

  constructor(
    private readonly policies: Record<string, RatePolicy> = DEFAULT_RATE_POLICIES,
    private readonly now: () => number = Date.now,
  ) {
    const global = policies.global ?? DEFAULT_RATE_POLICIES.global;
    this.globalBucket = new TokenBucket(global.ratePerSec, global.burst, now);
  }

  private bucketFor(rateKey: string): TokenBucket {
    let bucket = this.buckets.get(rateKey);
    if (!bucket) {
      const kind = rateKey.split(':')[0];
      const policy = this.policies[kind] ?? { ratePerSec: 1, burst: 1 };
      bucket = new TokenBucket(policy.ratePerSec, policy.burst, this.now);
      this.buckets.set(rateKey, bucket);
    }
    return bucket;
  }

  /** Both the global cap and the per-key bucket must allow the request.
   *  Availability is checked before either token is consumed. */
  allow(rateKey?: string): boolean {
    if (!this.globalBucket.available()) return false;
    if (rateKey && !this.bucketFor(rateKey).available()) return false;
    this.globalBucket.take();
    if (rateKey) this.bucketFor(rateKey).take();
    return true;
  }

  retryAfterMs(rateKey?: string): number {
    const globalWait = this.globalBucket.retryAfterMs();
    const keyWait = rateKey ? this.bucketFor(rateKey).retryAfterMs() : 0;
    return Math.max(globalWait, keyWait);
  }
}

/**
 * Spend guard: kill switch + hard budget cap + idempotent reserve/commit/
 * release. This is the last line of defense against a cost blowout: every
 * paid provider call and every non-free Qwen call must reserve first.
 * Default state is killed with a $0 cap — spending is opt-in, never default.
 */
export class SpendGuard {
  private reservedCents = 0;
  private committedCents = 0;
  private readonly reservations = new Map<string, number>();
  private readonly settledKeys = new Set<string>();

  constructor(
    private readonly options: { killSwitch: boolean; budgetCapCents: number } = {
      killSwitch: true,
      budgetCapCents: 0,
    },
  ) {}

  get isKilled(): boolean {
    return this.options.killSwitch;
  }

  get spentCents(): number {
    return this.committedCents;
  }

  get reservedTotalCents(): number {
    return this.reservedCents;
  }

  /** True once a key has committed/released: it must never spend again. */
  isSettled(idempotencyKey: string): boolean {
    return this.settledKeys.has(idempotencyKey);
  }

  /**
   * Reserve up to `cents` under an idempotency key. Re-reserving the same
   * key is a no-op success (retry-safe). Zero-cent (deterministic/mock)
   * work always passes, even with the kill switch on.
   */
  reserve(idempotencyKey: string, cents: number): { ok: boolean; reason?: string } {
    if (cents <= 0) return { ok: true };
    if (this.reservations.has(idempotencyKey) || this.settledKeys.has(idempotencyKey)) {
      return { ok: true };
    }
    if (this.options.killSwitch) return { ok: false, reason: 'kill_switch_on' };
    if (this.committedCents + this.reservedCents + cents > this.options.budgetCapCents) {
      return { ok: false, reason: 'budget_cap_exceeded' };
    }
    this.reservations.set(idempotencyKey, cents);
    this.reservedCents += cents;
    return { ok: true };
  }

  commit(idempotencyKey: string, actualCents?: number): void {
    const reserved = this.reservations.get(idempotencyKey);
    if (reserved === undefined) return;
    this.reservations.delete(idempotencyKey);
    this.reservedCents -= reserved;
    this.committedCents += actualCents ?? reserved;
    this.settledKeys.add(idempotencyKey);
  }

  release(idempotencyKey: string): void {
    const reserved = this.reservations.get(idempotencyKey);
    if (reserved === undefined) return;
    this.reservations.delete(idempotencyKey);
    this.reservedCents -= reserved;
    this.settledKeys.add(idempotencyKey);
  }
}
