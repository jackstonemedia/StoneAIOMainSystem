import { describe, it, expect } from 'vitest';
import { appAuthUrl, isMarketingHost } from '../appHost';

// www prep: auth CTAs from stoneaio.com/www must land on app.stoneaio.com
// (Clerk lives there); everywhere else paths stay relative.
describe('appHost', () => {
  it('recognizes only the apex and www marketing hosts', () => {
    expect(isMarketingHost('stoneaio.com')).toBe(true);
    expect(isMarketingHost('www.stoneaio.com')).toBe(true);
    expect(isMarketingHost('WWW.StoneAIO.com')).toBe(true);
    expect(isMarketingHost('www.stoneaio.com:443')).toBe(true);
    expect(isMarketingHost('app.stoneaio.com')).toBe(false);
    expect(isMarketingHost('clerk.stoneaio.com')).toBe(false);
    expect(isMarketingHost('localhost')).toBe(false);
    expect(isMarketingHost('stoneaio.com.evil.example')).toBe(false);
    expect(isMarketingHost(null)).toBe(false);
    expect(isMarketingHost(undefined)).toBe(false);
  });

  it('points login/signup at the app host from marketing hosts', () => {
    expect(appAuthUrl('/login', 'stoneaio.com')).toBe('https://app.stoneaio.com/login');
    expect(appAuthUrl('/signup', 'www.stoneaio.com')).toBe('https://app.stoneaio.com/signup');
    expect(appAuthUrl('/signup?redirect=%2Faccess%2Fsa_x', 'www.stoneaio.com'))
      .toBe('https://app.stoneaio.com/signup?redirect=%2Faccess%2Fsa_x');
  });

  it('keeps paths relative on the app host, localhost, and previews', () => {
    expect(appAuthUrl('/login', 'app.stoneaio.com')).toBe('/login');
    expect(appAuthUrl('/signup', 'localhost')).toBe('/signup');
    expect(appAuthUrl('/login', 'preview.example.com')).toBe('/login');
  });
});
