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
