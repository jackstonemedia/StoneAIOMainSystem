import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const PAGES = [
  'src/pages/opportunities/OpportunitiesPage.tsx',
  'src/pages/crm/Companies.tsx',
  'src/pages/crm/CrmTasks.tsx',
  'src/pages/crm/Documents.tsx',
  'src/pages/crm/SmartLists.tsx',
];

describe('CRM pages on the Contacts standard', () => {
  it('every migrated CRM page renders PageFrame with no AI button and no legacy header portal', () => {
    for (const page of PAGES) {
      const src = readFileSync(join(process.cwd(), page), 'utf8');
      expect(src, page).toContain('<PageFrame');
      expect(src, page).not.toContain('HeaderPortal');
      expect(src, page).not.toMatch(/assistant=\{/);
    }
  });

  it('CrmLayout bypasses the legacy bar on migrated routes only', () => {
    const src = readFileSync(join(process.cwd(), 'src/pages/crm/CrmLayout.tsx'), 'utf8');
    for (const route of ['/crm/opportunities', '/crm/companies', '/crm/tasks', '/crm/documents', '/crm/smart-lists']) {
      expect(src).toContain(`'${route}'`);
    }
  });
});
