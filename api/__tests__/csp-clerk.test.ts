import { describe, it, expect } from 'vitest';
import { clerkHostsFromPublishableKey, productionCspDirectives } from '../../infrastructure/config/csp';

const pkFor = (host: string) =>
  'pk_live_' + Buffer.from(`${host}$`).toString('base64');

describe('clerkHostsFromPublishableKey', () => {
  it('derives clerk + accounts hosts for a production custom domain', () => {
    expect(clerkHostsFromPublishableKey(pkFor('clerk.stoneaio.com'))).toEqual([
      'https://clerk.stoneaio.com',
      'https://accounts.stoneaio.com',
    ]);
  });

  it('derives only the frontend host for a dev instance', () => {
    expect(clerkHostsFromPublishableKey('pk_test_' + Buffer.from('sure-spaniel-87.clerk.accounts.dev$').toString('base64'))).toEqual([
      'https://sure-spaniel-87.clerk.accounts.dev',
    ]);
  });

  it('returns nothing for missing or malformed keys', () => {
    expect(clerkHostsFromPublishableKey(undefined)).toEqual([]);
    expect(clerkHostsFromPublishableKey('')).toEqual([]);
    expect(clerkHostsFromPublishableKey('not-a-key')).toEqual([]);
    expect(clerkHostsFromPublishableKey(pkFor("evil.com'; script-src *"))).toEqual([]);
  });
});

describe('productionCspDirectives', () => {
  it('allows clerk-js from the production Clerk domain in script/connect/frame', () => {
    const d = productionCspDirectives(pkFor('clerk.stoneaio.com'));
    for (const list of [d.scriptSrc, d.connectSrc, d.frameSrc]) {
      expect(list).toContain('https://clerk.stoneaio.com');
      expect(list).toContain('https://accounts.stoneaio.com');
    }
  });

  it('allows Clerk Protect Device Intelligence/challenge hosts exactly as Clerk documents', () => {
    const d = productionCspDirectives(pkFor('clerk.stoneaio.com'));
    // Missing Protect sources make Device Intelligence unverifiable;
    // Clerk then blocks browser sign-ups as suspicious (action_blocked).
    expect(d.scriptSrc).toContain('https://*.protect.clerk.com');
    expect(d.frameSrc).toContain('https://*.protect.clerk.com');
    // Port wildcard is required: Protect connect hosts use non-443 ports.
    expect(d.connectSrc).toContain('https://*.protect.clerk.com:*');
    expect(d.scriptSrc).toContain('https://challenges.cloudflare.com');
    expect(d.frameSrc).toContain('https://challenges.cloudflare.com');
  });

  it('contains no invalid wildcard host-sources', () => {
    const d = productionCspDirectives(pkFor('clerk.stoneaio.com'));
    const all = Object.values(d).flat();
    // CSP wildcards are only valid as the leftmost label (*.example.com);
    // "https://clerk.*" is ignored by browsers and must never return.
    expect(all.some((s) => /^https:\/\/[a-z0-9-]+\.\*$/.test(s))).toBe(false);
  });
});
