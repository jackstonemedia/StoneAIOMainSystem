/**
 * Marketing-host routing (www prep, 2026-12-23).
 *
 * When stoneaio.com / www.stoneaio.com DNS points at this service, those
 * hosts serve the public landing + legal + customer-facing public pages.
 * Auth and the signed-in app live on app.stoneaio.com (Clerk is set up
 * there), so typed/bookmarked auth or app URLs on a marketing host 302 to
 * the app host, preserving path + query (e.g. /login?redirect=…,
 * /access/:token beta links, /invite/:token).
 *
 * Allowlist stays local; any other GET/HEAD on a marketing host goes to
 * the app host (same SPA there, so a future marketing page forgotten here
 * still works, just on the app host — safe failure mode). Non-GET/HEAD,
 * the app host, and every other host are untouched.
 */
import type { NextFunction, Request, Response } from 'express';

export const APP_ORIGIN = 'https://app.stoneaio.com';

const MARKETING_HOSTS = new Set(['stoneaio.com', 'www.stoneaio.com']);

/** Exact public paths served on marketing hosts. */
const LOCAL_EXACT = new Set(['/', '/terms', '/privacy', '/pricing', '/beta']);

/** Public prefixes served on marketing hosts (customer-facing, no auth). */
const LOCAL_PREFIXES = [
  '/book',
  '/f/',
  '/estimate/',
  '/invoice/',
  '/p/',
  '/api/',
  '/widget/',
  '/.well-known/',
];

/** Static asset extensions served locally (SPA bundle, icons, robots…). */
const ASSET_RE = /\.[a-z0-9]{2,5}$/i;

export function isMarketingHost(host: string | null | undefined): boolean {
  if (!host) return false;
  return MARKETING_HOSTS.has(host.trim().toLowerCase().replace(/:\d+$/, ''));
}

/**
 * Redirect target for a request, or null to serve it locally.
 * Pure decision function so the host matrix is unit-testable without
 * booting the server.
 */
export function marketingHostRedirect(
  host: string | null | undefined,
  method: string,
  path: string,
  query = '',
): string | null {
  if (!isMarketingHost(host)) return null;
  const verb = method.toUpperCase();
  if (verb !== 'GET' && verb !== 'HEAD') return null;
  if (LOCAL_EXACT.has(path)) return null;
  if (LOCAL_PREFIXES.some((prefix) => path.startsWith(prefix))) return null;
  if (ASSET_RE.test(path)) return null;
  return `${APP_ORIGIN}${path}${query}`;
}

export function marketingHostMiddleware(req: Request, res: Response, next: NextFunction): void {
  const query = req.originalUrl.includes('?')
    ? req.originalUrl.slice(req.originalUrl.indexOf('?'))
    : '';
  const target = marketingHostRedirect(req.headers.host, req.method, req.path, query);
  if (target) {
    res.redirect(302, target);
    return;
  }
  next();
}
