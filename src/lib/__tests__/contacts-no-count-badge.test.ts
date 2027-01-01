import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// Jack 2026-12-23: the "1x"/"5x" contacted-count badges beside contact
// names are removed. Merge Duplicates (Menu + panel + data) stays.
describe('contacts count badge removed', () => {
  const contacts = readFileSync('src/pages/crm/Contacts.tsx', 'utf8');
  const detail = readFileSync('src/pages/crm/ContactDetail.tsx', 'utf8');

  it('no Nx badge beside contact names in table or record header', () => {
    for (const src of [contacts, detail]) {
      expect(src).not.toMatch(/totalEmailsReceived[^<]*x/);
      expect(src).not.toContain('x Emailed');
      expect(src).not.toMatch(/Contacted \$\{[^}]*\} time/);
    }
  });

  it('Merge Duplicates function stays', () => {
    expect(contacts).toContain('Merge Duplicates');
    expect(contacts).toContain('/api/crm/contacts/duplicates');
  });
});

// Jack 2027-01-01: scrolling must not move the fields (fixed column
// widths), and phone/email are click-and-type inline in the main view
// (empty fields clickable, saves immediately, no banner shift).
describe('contacts stable fields + quick phone/email edit', () => {
  const contacts = readFileSync('src/pages/crm/Contacts.tsx', 'utf8');

  it('table uses fixed layout with a width on every column', () => {
    expect(contacts).toContain('fixedLayout');
    for (const key of ['name', 'phone', 'email', 'businessName', 'createdAt', 'updatedAt', 'tags']) {
      expect(contacts).toMatch(new RegExp(`key: '${key}',\\s+width: '`));
    }
  });

  it('phone/email quick-edit: select on focus, immediate save, empty target', () => {
    expect(contacts).toContain('commitQuickEdit');
    expect(contacts).toContain('e.currentTarget.select()');
    expect(contacts).toContain("min-h-[18px]");
    expect(contacts).toContain('manualPendingCount');
  });
});
