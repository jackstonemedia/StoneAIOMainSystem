/**
 * robots.txt parsing + cache, FAIL-CLOSED.
 *
 * Policy (Phase 0 Stream 2, kept deliberately conservative):
 * - Unknown, expired, or un-fetchable robots state = do not fetch the page.
 * - robots.txt HTTP 401/403/429/5xx (or a network error) = disallow-all.
 *   Phase 0 measured 24/30 robots blocks as robots.txt itself returning 403
 *   (usually a WAF that does not want the crawler); we do not push.
 * - Only HTTP 404/410 means "no robots.txt" and therefore no restrictions
 *   (RFC 9309). Other 4xx also fail closed here — stricter than the RFC.
 * - Group selection: a group naming our product token beats `*`.
 * - Allow/Disallow: longest matching pattern wins; Allow wins ties.
 *   `*` is a wildcard and a trailing `$` anchors the end (RFC 9309).
 * - Crawl-delay is honored as a per-domain minimum interval floor.
 */

export interface RobotsRule {
  type: 'allow' | 'disallow';
  pattern: string;
}

export interface RobotsPolicy {
  /** false only for the explicit disallow-all states. */
  fetchable: boolean;
  rules: RobotsRule[];
  crawlDelaySeconds?: number;
  /** Why this policy looks the way it does (for logs/provenance). */
  source: 'robots_txt' | 'no_robots_txt' | 'disallow_all';
  detail?: string;
}

export const DISALLOW_ALL: RobotsPolicy = {
  fetchable: false,
  rules: [{ type: 'disallow', pattern: '/' }],
  source: 'disallow_all',
};

export function policyForRobotsHttpStatus(status: number): RobotsPolicy | null {
  if (status >= 200 && status < 300) return null; // caller parses the body
  if (status === 404 || status === 410) {
    return { fetchable: true, rules: [], source: 'no_robots_txt', detail: `http_${status}` };
  }
  return { ...DISALLOW_ALL, detail: `robots_http_${status}` };
}

interface RobotsGroup {
  agents: string[];
  rules: RobotsRule[];
  crawlDelaySeconds?: number;
}

export function parseRobotsTxt(body: string, productToken = 'stoneaio-research'): RobotsPolicy {
  const groups: RobotsGroup[] = [];
  let current: RobotsGroup | null = null;
  let currentHasRules = false;

  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.split('#')[0].trim();
    if (!line) continue;
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();

    if (key === 'user-agent') {
      if (!current || currentHasRules) {
        current = { agents: [], rules: [] };
        groups.push(current);
        currentHasRules = false;
      }
      current.agents.push(value.toLowerCase());
    } else if (!current) {
      continue;
    } else if (key === 'allow' || key === 'disallow') {
      currentHasRules = true;
      if (value) current.rules.push({ type: key, pattern: value });
    } else if (key === 'crawl-delay') {
      currentHasRules = true;
      const delay = Number.parseFloat(value);
      if (Number.isFinite(delay) && delay >= 0) current.crawlDelaySeconds = delay;
    }
    // sitemap / host / unknown directives are ignored on purpose.
  }

  const token = productToken.toLowerCase();
  const specific = groups.filter((g) => g.agents.some((a) => a !== '*' && token.startsWith(a)));
  const wildcard = groups.filter((g) => g.agents.includes('*'));
  const chosen = specific.length > 0 ? specific : wildcard;

  const rules = chosen.flatMap((g) => g.rules);
  const delays = chosen
    .map((g) => g.crawlDelaySeconds)
    .filter((d): d is number => d !== undefined);
  return {
    fetchable: true,
    rules,
    crawlDelaySeconds: delays.length > 0 ? Math.max(...delays) : undefined,
    source: 'robots_txt',
  };
}

function patternMatches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith('$');
  const core = anchored ? pattern.slice(0, -1) : pattern;
  const regexSource = core
    .split('*')
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  const regex = new RegExp(`^${regexSource}${anchored ? '$' : ''}`);
  return regex.test(path);
}

export function isPathAllowed(policy: RobotsPolicy, path: string): boolean {
  if (!policy.fetchable) return false;
  const target = path.startsWith('/') ? path : `/${path}`;
  let best: RobotsRule | null = null;
  for (const rule of policy.rules) {
    if (!patternMatches(rule.pattern, target)) continue;
    if (
      !best ||
      rule.pattern.length > best.pattern.length ||
      (rule.pattern.length === best.pattern.length && rule.type === 'allow')
    ) {
      best = rule;
    }
  }
  return best?.type !== 'disallow';
}

interface CacheEntry {
  policy: RobotsPolicy;
  expiresAtMs: number;
}

/**
 * Per-domain robots cache. `get` returns undefined for unknown/expired —
 * callers must treat that as "fetch robots.txt first", never as permission.
 */
export class RobotsCache {
  private readonly entries = new Map<string, CacheEntry>();

  constructor(
    private readonly ttlMs = 24 * 60 * 60 * 1000,
    private readonly now: () => number = Date.now,
  ) {}

  get(domain: string): RobotsPolicy | undefined {
    const entry = this.entries.get(domain);
    if (!entry) return undefined;
    if (entry.expiresAtMs <= this.now()) {
      this.entries.delete(domain);
      return undefined;
    }
    return entry.policy;
  }

  set(domain: string, policy: RobotsPolicy): void {
    this.entries.set(domain, { policy, expiresAtMs: this.now() + this.ttlMs });
  }
}
