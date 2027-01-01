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

  it('filter icon is Phosphor; pressed circle never looks stuck active', () => {
    expect(tsx).toContain("from '@phosphor-icons/react'");
    expect(tsx).toContain('icon={<PhFunnel size={16} aria-hidden />}');
    // No reading-pane toggle: an opened email replaces the list (2027-01-01).
    expect(tsx).not.toContain('Toggle reading pane');
    expect(css).toMatch(/\.mi-circle-btn\[aria-pressed="true"\] \{ background: var\(--ds-raised\);/);
  });

  it('message rows: 44px highlight = pitch, date groups aligned to the icon column', () => {
    expect(css).toMatch(/\.mi-row \{\s*\n\s*height: 44px;\s*\n\s*margin: 0 8px;\s*\n\s*padding: 0 10px 0 12px;/);
    expect(css).toMatch(/\.mi-date-group \{\s*\n\s*padding: 15px 18px 1px 44px;/);
    expect(tsx).toContain('mi-skeleton h-[44px]');
    expect(tsx).toContain('mi-sender flex w-[150px]');
    // unread dot + selection hooks preserved
    expect(tsx).toContain('h-1.5 w-1.5 rounded-full bg-[var(--mi-text)]');
    expect(css).toMatch(/\.mi-row\[aria-current="true"\] \{ background: var\(--mi-raised\); \}/);
  });

  it('rows: subject (or (no subject)) in white, gray snippet after it; date groups render', () => {
    expect(tsx).toContain("? '(no subject)'");
    expect(tsx).toContain('<span className="text-[var(--mi-muted)]"> {t.preview}</span>');
    expect(tsx).not.toContain('t.subject || t.preview');
    expect(tsx).toContain("{showGroup && group !== 'Today' && <p className=\"mi-date-group\">{group}</p>}");
  });

  it('connect / save-view modals close on Escape', () => {
    expect(tsx).toContain('if (!connectOpen && !createViewOpen) return;');
    expect(tsx).toContain('setConnectOpen(false);\n      setCreateViewOpen(false);');
  });

  it('right AI | Contact Profile panel starts folded, opens manually per conversation', () => {
    // Jack (2027-01-01): folded automatically on entry, manual-open menu.
    // Open state is keyed to the conversation, so switching refolds it.
    expect(tsx).toContain('const [rightOpenFor, setRightOpenFor] = useState<string | null>(null);');
    expect(tsx).toContain('const showRight = rightOpenFor !== null && rightOpenFor === selectedKey;');
    expect(tsx).toContain('const rightSheet = rightSheetFor !== null && rightSheetFor === selectedKey;');
    expect(tsx).not.toContain("localStorage.getItem('inbox-context-open')");
    expect(tsx).toContain("'Show AI and contact profile panel'");
    expect(tsx).toContain('aria-label="Close AI and contact profile panel"');
  });

  it('clicking an email replaces the list in place; Back returns (no split panel)', () => {
    // Jack (2027-01-01): opened email takes up the list screen instead of
    // creating a new panel; folders stay, Back restores list + scroll.
    expect(tsx).toContain('const threadReplacesList = showThreadPane && !library');
    expect(tsx).toContain("className={`${threadReplacesList ? 'hidden' : 'flex'} min-w-0 flex-1 flex-col`}");
    expect(tsx).toContain('aria-label="Back to list"');
    expect(tsx).toContain('savedListScrollRef.current = listScrollRef.current?.scrollTop ?? 0;');
    expect(tsx).not.toContain('readingPane');
    expect(tsx).not.toContain('mi-split');
    expect(css).not.toContain('.mi-split');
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
