import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * Builder 7 guard: auth / onboarding / customer-public surfaces stay on
 * theme tokens with solid borderless same-fill buttons — no hard-coded
 * palette, no btn-primary one-off fill, no fake booking claims.
 * (ESLint DS rules enforce raw elements/colors; this guards the rest.)
 */
const FILES = [
  'src/pages/Login.tsx',
  'src/pages/Signup.tsx',
  'src/pages/SSOCallback.tsx',
  'src/pages/Onboarding.tsx',
  'src/pages/Access.tsx',
  'src/pages/InviteAccept.tsx',
  'src/components/layout/EnterpriseAuthLayout.tsx',
  'src/pages/public/PublicBookingPage.tsx',
  'src/pages/public/CustomerWorkflowPage.tsx',
  'src/pages/public/PublicLandingPage.tsx',
  'src/pages/public/PublicFunnelStep.tsx',
  'src/pages/public/publicUi.tsx',
  'src/pages/legal/TermsOfService.tsx',
  'src/pages/legal/PrivacyPolicy.tsx',
  'src/components/landing-pages/SectionRenderer.tsx',
];

const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf8');

describe('auth/public consistency', () => {
  it('no hard-coded palette colors or one-off button fills', () => {
    for (const f of FILES) {
      const src = read(f);
      expect(src, f).not.toMatch(
        /\b(?:bg|text|border|ring)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|pink|rose)-\d{2,3}\b/,
      );
      expect(src, f).not.toContain('btn-primary');
      expect(src, f).not.toMatch(/className="[^"]*#[0-9a-fA-F]{3,8}/);
    }
  });

  it('booking page makes no unverified claims', () => {
    const src = read('src/pages/public/PublicBookingPage.tsx');
    expect(src).not.toContain('Available to book');
    expect(src).not.toContain('Strategy Call');
    expect(src).not.toContain('Video Conference');
    expect(src).not.toContain('Discovery Session');
  });

  it('onboarding stays a minimal two steps', () => {
    const src = read('src/pages/Onboarding.tsx');
    expect(src).toContain('const TOTAL_STEPS = 2;');
    expect(src).not.toMatch(/checklist|product tour/i);
  });

  it('clerk captcha mount points are preserved on login and signup', () => {
    expect(read('src/pages/Login.tsx')).toContain('id="clerk-captcha"');
    expect(read('src/pages/Signup.tsx')).toContain('id="clerk-captcha"');
  });
});
