/**
 * Marketing-host routing (www prep, 2026-12-23).
 *
 * stoneaio.com / www.stoneaio.com serve the public landing (same Railway
 * service as the app, once DNS is pointed there). Clerk auth lives on
 * app.stoneaio.com, so Log in / Sign up from a marketing host must be a
 * full navigation to the app host — SPA-relative links would render the
 * auth pages on the wrong host. On every other host (app, localhost,
 * previews) paths stay relative and behavior is unchanged.
 */

export const APP_ORIGIN = 'https://app.stoneaio.com';

const MARKETING_HOSTS = new Set(['stoneaio.com', 'www.stoneaio.com']);

export function isMarketingHost(hostname: string | null | undefined): boolean {
  if (!hostname) return false;
  return MARKETING_HOSTS.has(hostname.trim().toLowerCase().replace(/:\d+$/, ''));
}

/**
 * Href for an auth/app path: absolute app-host URL on marketing hosts,
 * the relative path everywhere else. `path` must start with '/'.
 */
export function appAuthUrl(path: string, hostname?: string | null): string {
  const host = hostname ?? (typeof window !== 'undefined' ? window.location.hostname : null);
  return isMarketingHost(host) ? `${APP_ORIGIN}${path}` : path;
}
