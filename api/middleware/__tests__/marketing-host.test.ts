import { describe, it, expect } from 'vitest';
import { marketingHostRedirect } from '../marketingHost.js';

// www prep: apex/www serve landing + public pages locally; auth/app URLs
// typed on a marketing host go to app.stoneaio.com (Clerk lives there).
describe('marketingHostRedirect', () => {
  it('redirects auth and app paths from marketing hosts, preserving query', () => {
    expect(marketingHostRedirect('www.stoneaio.com', 'GET', '/login'))
      .toBe('https://app.stoneaio.com/login');
    expect(marketingHostRedirect('stoneaio.com', 'GET', '/signup'))
      .toBe('https://app.stoneaio.com/signup');
    expect(marketingHostRedirect('www.stoneaio.com', 'GET', '/login', '?redirect=%2Faccess%2Fsa_x'))
      .toBe('https://app.stoneaio.com/login?redirect=%2Faccess%2Fsa_x');
    expect(marketingHostRedirect('www.stoneaio.com', 'GET', '/sso-callback'))
      .toBe('https://app.stoneaio.com/sso-callback');
    expect(marketingHostRedirect('www.stoneaio.com', 'GET', '/onboarding'))
      .toBe('https://app.stoneaio.com/onboarding');
    expect(marketingHostRedirect('www.stoneaio.com', 'GET', '/crm/contacts'))
      .toBe('https://app.stoneaio.com/crm/contacts');
    expect(marketingHostRedirect('stoneaio.com', 'GET', '/dashboard'))
      .toBe('https://app.stoneaio.com/dashboard');
    // Beta/invite links need signed-in redeem/accept — app host only.
    expect(marketingHostRedirect('www.stoneaio.com', 'GET', '/access/sa_x'))
      .toBe('https://app.stoneaio.com/access/sa_x');
    expect(marketingHostRedirect('www.stoneaio.com', 'GET', '/invite/tok'))
      .toBe('https://app.stoneaio.com/invite/tok');
  });

  it('serves landing, legal, pricing/beta, and customer public pages locally', () => {
    for (const path of [
      '/', '/terms', '/privacy', '/pricing', '/beta',
      '/book', '/book/alpha-growth-co', '/f/formkey',
      '/estimate/tok', '/invoice/tok', '/p/parked',
      '/api/health', '/api/public/calendar/booking-info/x',
      '/widget/loader.js', '/assets/index-abc123.js',
      '/favicon.ico', '/robots.txt', '/.well-known/security.txt',
    ]) {
      expect(marketingHostRedirect('www.stoneaio.com', 'GET', path), path).toBeNull();
      expect(marketingHostRedirect('stoneaio.com', 'GET', path), path).toBeNull();
    }
  });

  it('never redirects the app host, other hosts, or non-GET requests', () => {
    expect(marketingHostRedirect('app.stoneaio.com', 'GET', '/login')).toBeNull();
    expect(marketingHostRedirect('app.stoneaio.com', 'GET', '/crm')).toBeNull();
    expect(marketingHostRedirect('localhost:4000', 'GET', '/login')).toBeNull();
    expect(marketingHostRedirect('preview.example.com', 'GET', '/login')).toBeNull();
    expect(marketingHostRedirect(undefined, 'GET', '/login')).toBeNull();
    expect(marketingHostRedirect('www.stoneaio.com', 'POST', '/login')).toBeNull();
    expect(marketingHostRedirect('www.stoneaio.com', 'POST', '/f/formkey')).toBeNull();
    expect(marketingHostRedirect('WWW.STONEAIO.COM', 'HEAD', '/login'))
      .toBe('https://app.stoneaio.com/login');
  });
});
