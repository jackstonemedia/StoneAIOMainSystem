import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Enterprise global signals — static guards so the regressions this stream
 * fixed cannot silently return: Vite-default favicon, blank Suspense,
 * global transition, dot-grid, low-contrast Inbox sidebar-active, and
 * missing reduced-motion support.
 */

const root = path.resolve(__dirname, '../../..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

function luminance(hex: string): number {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('global signals static guards', () => {
  it('favicon is the Stone mark, not the Vite default', () => {
    const html = read('index.html');
    expect(html).toContain('href="/favicon.svg"');
    expect(html).not.toContain('vite.svg');
    const svg = read('public/favicon.svg');
    expect(svg).toContain('<svg');
    expect(svg).toContain('Stone AIO');
  });

  it('first paint is a shell skeleton, never blank', () => {
    const html = read('index.html');
    expect(html).toContain('aria-label="Loading Stone AIO…"');
    expect(html).not.toContain('<div id="root"></div>');
    const app = read('src/App.tsx');
    expect(app).not.toContain('fallback={null}');
    expect(app).toContain('RouteFallback');
    const shell = read('src/components/layout/AppShell.tsx');
    expect(shell).toContain('<ContentSkeleton />');
  });

  it('no global transition and no dot-grid texture', () => {
    const css = read('src/index.css').replace(/\/\*[\s\S]*?\*\//g, '');
    // The universal selector may set box-sizing (and, under
    // prefers-reduced-motion, collapse durations) but must never declare
    // a transition that animates the whole tree.
    expect(css).not.toMatch(/(^|\n)\s*\*\s*\{[^}]*\btransition\s*:/);
    expect(css).not.toContain('dot-grid');
    expect(css).not.toMatch(/body::before\s*\{[^}]*radial-gradient/);
  });

  it('reduced motion is honored in CSS and JS scrolls', () => {
    const css = read('src/index.css');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('.stagger-children > * { opacity: 1 !important;');
    expect(read('src/lib/reducedMotion.ts')).toContain('prefers-reduced-motion: reduce');
  });

  it('Inbox Dark sidebar-active text meets WCAG AA on the active bg', () => {
    const css = read('src/index.css');
    const inbox = css.slice(css.indexOf('.theme-inbox-dark'), css.indexOf('.theme-graphite-light'));
    const activeBg = inbox.match(/--sidebar-active:\s*(#[0-9A-Fa-f]{6})/)?.[1];
    const activeText = inbox.match(/--sidebar-active-text:\s*(#[0-9A-Fa-f]{6})/)?.[1];
    expect(activeBg).toBeTruthy();
    expect(activeText).toBeTruthy();
    expect(contrast(activeText!, activeBg!)).toBeGreaterThanOrEqual(4.5);
  });

  it('every theme sidebar-active pair meets WCAG AA', () => {
    const css = read('src/index.css');
    const pairs = [...css.matchAll(/--sidebar-active:\s*(#[0-9A-Fa-f]{6});\s*\n?\s*--sidebar-active-text:\s*(#[0-9A-Fa-f]{6})/g)];
    // Graphite dark + light declare both on adjacent lines; Inbox is
    // covered above. At least those two must be present and passing.
    expect(pairs.length).toBeGreaterThanOrEqual(2);
    for (const [, bg, text] of pairs) {
      expect(contrast(text, bg)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
