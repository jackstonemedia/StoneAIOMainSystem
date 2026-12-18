/**
 * Production Content-Security-Policy directives.
 *
 * Clerk production instances serve clerk-js + the Frontend API from a
 * custom domain (e.g. https://clerk.stoneaio.com), derived from the
 * publishable key: pk_live_<base64("<frontend-api-host>$")>. The account
 * portal lives on the sibling accounts.<domain> host.
 *
 * The previous policy listed "https://clerk.*" / "https://accounts.*",
 * which are NOT valid CSP host-sources (a wildcard is only allowed as
 * the leftmost label, e.g. https://*.clerk.accounts.dev). Browsers
 * ignore invalid sources, so clerk-js was CSP-blocked in production,
 * Clerk failed to load, and the public landing page rendered blank
 * (Railway production, 2026-12-18). Derive the real hosts instead.
 */
export function clerkHostsFromPublishableKey(publishableKey?: string): string[] {
  if (!publishableKey) return [];
  const encoded = publishableKey.replace(/^pk_(live|test)_/, '');
  if (encoded === publishableKey) return [];
  let decoded: string;
  try {
    decoded = Buffer.from(encoded, 'base64').toString('utf8');
  } catch {
    return [];
  }
  const host = decoded.replace(/\$$/, '').trim().toLowerCase();
  // Hostname only — never let a malformed key inject CSP sources.
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host)) {
    return [];
  }
  const hosts = [`https://${host}`];
  const labels = host.split('.');
  // clerk.<domain> -> accounts.<domain> (account portal). Dev instances
  // (<slug>.clerk.accounts.dev) are covered by the wildcard below.
  if (labels[0] === 'clerk' && labels.length >= 3) {
    hosts.push(`https://accounts.${labels.slice(1).join('.')}`);
  }
  return hosts;
}

export function productionCspDirectives(publishableKey?: string) {
  const clerkHosts = clerkHostsFromPublishableKey(publishableKey);
  const clerkSources = [
    'https://*.clerk.accounts.dev',
    'https://clerk.com',
    ...clerkHosts,
  ];
  return {
    defaultSrc: ["'self'"],
    // Clerk Protect (Device Intelligence + suspicious-signup challenge)
    // loads from *.protect.clerk.com. Without these exact sources the
    // browser blocks Device Intelligence, and Clerk's default-on
    // "Require Device Intelligence checks" protection blocks every
    // browser sign-up as suspicious (action_blocked). The connect-src
    // port wildcard is required: Protect hosts serve on non-443 ports,
    // and a CSP source with no port matches 443 only.
    // https://clerk.com/docs/guides/secure/best-practices/csp-headers
    scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'", ...clerkSources, 'https://challenges.cloudflare.com', 'https://*.protect.clerk.com', 'https://js.stripe.com'],
    connectSrc: ["'self'", ...clerkSources, 'https://*.protect.clerk.com:*', 'https://api.stripe.com', 'https://*.sentry.io'],
    frameSrc: ["'self'", ...clerkSources, 'https://challenges.cloudflare.com', 'https://*.protect.clerk.com', 'https://js.stripe.com', 'https://hooks.stripe.com'],
    styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
    imgSrc: ["'self'", 'data:', 'https://img.clerk.com', 'https://*.stripe.com'],
    workerSrc: ["'self'", 'blob:'],
    objectSrc: ["'none'"],
    upgradeInsecureRequests: [] as string[],
  };
}
