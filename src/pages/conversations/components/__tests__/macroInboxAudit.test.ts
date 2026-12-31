/**
 * Mail/Inbox audit measurements (Jack, 2026-12-31) locked as a contract:
 * sidebar 32px highlight on 34px pitch with a non-bold active label,
 * Library/Saved views 4px left, 18px gap under New, go-to card ~18px
 * narrower, bordered Focus/Signal/Noise, Phosphor filter/column icons
 * with no stuck-active column button, 44px message rows, one shared
 * New-button style, background colors unchanged.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(process.cwd(), 'src/pages/conversations/components/macro-inbox.css'), 'utf8');
const tsx = readFileSync(join(process.cwd(), 'src/pages/conversations/components/UnifiedInbox.tsx'), 'utf8');

describe('mail audit geometry', () => {
  it('sidebar rows: 32px highlight, 34px pitch (2px gap), active label not bolder', () => {
    expect(css).toMatch(/\.mi-folder \{\s*\n\s*width: 100%; height: 32px;/);
    expect(tsx).toContain('className="mt-6 space-y-0.5"');
    expect(tsx).toContain('className="mt-2.5 space-y-0.5"');
    expect(css).toMatch(/\.mi-folder\[aria-current="page"\] \{[^}]*font-weight: 500; \}/);
  });

  it('Library/Saved views labels sit 4px left; gap under New is 18px', () => {
    expect(css).toMatch(/\.mi-section-label \{\s*\n\s*padding: 0 12px 0 8px;/);
    expect(tsx).toContain('mi-accounts relative mt-[18px]');
  });

  it('go-to views card is ~18px narrower; Create view is smaller and softer', () => {
    expect(css).toMatch(/\.mi-saved-card \{[^}]*margin-left: 4px; margin-right: 14px;/);
    expect(css).toMatch(/\.mi-create-view-btn \{\s*\n\s*height: 26px;[^}]*background: rgba\(255, 255, 255, 0\.06\); color: var\(--mi-secondary\);/);
  });

  it('Focus/Signal/Noise: thin borders, 13.5px brighter inactive text', () => {
    expect(css).toMatch(/\.mi-segmented \{[^}]*border: 1px solid #262626;/);
    expect(css).toMatch(/\.mi-segment \{[^}]*border: 1px solid transparent;[^}]*color: var\(--mi-secondary\);[^}]*font-size: 13\.5px;/);
    expect(css).toMatch(/\.mi-segment\[aria-pressed="true"\] \{\s*\n\s*background: #262626; border-color: #333333;/);
  });

  it('filter/column icons are Phosphor; column button never looks stuck active', () => {
    expect(tsx).toContain("from '@phosphor-icons/react'");
    expect(tsx).toContain('icon={<PhFunnel size={16} aria-hidden />}');
    expect(tsx).toContain('icon={<PhColumns size={16} aria-hidden />}');
    expect(css).toMatch(/\.mi-circle-btn\[aria-pressed="true"\] \{ background: var\(--ds-raised\);/);
  });

  it('message rows: 44px highlight = pitch, date groups aligned to the icon column', () => {
    expect(css).toMatch(/\.mi-row \{\s*\n\s*height: 44px;\s*\n\s*margin: 0 8px;\s*\n\s*padding: 0 10px 0 12px;/);
    expect(css).toMatch(/\.mi-date-group \{\s*\n\s*padding: 15px 18px 1px 44px;/);
    expect(tsx).toContain('mi-skeleton h-[44px]');
    expect(tsx).toContain('mi-sender flex w-[158px]');
    // unread dot + selection hooks preserved
    expect(tsx).toContain('h-1.5 w-1.5 rounded-full bg-[var(--mi-unread)]');
    expect(css).toMatch(/\.mi-row\[aria-current="true"\] \{ background: var\(--mi-raised\); \}/);
  });

  it('one shared New style at 32px; background tokens unchanged; Stone surfaces preserved', () => {
    expect(css).toMatch(/\.mi-new-wide,\s*\n\.macro-inbox \.mi-new-pill \{\s*\n\s*height: 32px;/);
    expect(css).toContain('--mi-bg: #121212;');
    expect(css).toContain('--mi-panel: #171717;');
    expect(css).toContain('--mi-raised: #1f1f1f;');
    expect(tsx).toContain('Contact Profile');
    expect(tsx).toContain("label: 'Texts'");
  });
});

describe('global + mail audit round 2 (Jack, 2026-12-31)', () => {
  it('toolbar 46px, right inset 8px; sidebar top padding 8px', () => {
    expect(tsx).toContain('sm:h-[46px] sm:flex-nowrap sm:py-0 sm:pl-5 sm:pr-2');
    expect(tsx).toContain('overflow-y-auto px-2 pb-4 pt-[8px]');
  });
  it('sidebar brightness: labels #C8C8CC, icons #D7D7D7, Stone tracking', () => {
    expect(css).toContain('--mi-sidebar-label: #c8c8cc;');
    expect(css).toContain('--mi-sidebar-icon: #d7d7d7;');
    expect(css).toContain('letter-spacing: -0.01em;');
    expect(css).toMatch(/\.mi-folder svg \{ color: var\(--mi-sidebar-icon\); \}/);
  });
  it('icons thicker; Drafts plain file; Trash no inner lines', () => {
    expect(tsx).toContain('File as PhFile');
    expect(tsx).toContain('TrashSimple as PhTrash');
    expect(tsx).toContain('<PhFile size={16} weight="bold"');
    expect(tsx).toContain('<PhTrash size={16} weight="bold"');
    expect(tsx).not.toContain('PhFileText');
  });
  it('unread blue dot + closed envelope; read open envelope; sender weights; 8px subject gap', () => {
    expect(css).toContain('--mi-unread: #6b9dff;');
    expect(tsx).toContain('EnvelopeSimpleOpen as PhEnvelopeOpen');
    expect(tsx).toContain("unread ? 'font-semibold text-[var(--mi-text)]' : 'font-normal text-[var(--mi-sidebar-label)]'");
    expect(tsx).toContain('<span className="ml-2 text-[var(--mi-muted)]">{t.preview}</span>');
  });
  it('dimmer card borders; accounts shorter; Library/Saved 28px; go-to centered', () => {
    expect(css).toContain('--mi-card-border: rgba(255, 255, 255, 0.045);');
    expect(tsx).toContain('mi-accounts relative mt-[18px] px-3 py-2');
    expect(tsx).toContain('<p className="mi-section-label mt-7">Library</p>');
    expect(tsx).toContain('<div className="mt-7 flex h-6 items-center">');
    expect(tsx).toContain('mi-saved-card mt-2.5 flex flex-col items-center px-3 py-3 text-center');
  });
});
