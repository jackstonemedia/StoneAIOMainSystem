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

  it('Opportunities cards have no owner-initial avatar; days in stage sits right', () => {
    const src = readFileSync(join(process.cwd(), 'src/pages/opportunities/OpportunitiesPage.tsx'), 'utf8');
    expect(src).not.toMatch(/ownerId\[0\]/);
    expect(src).not.toContain('>Owner</th>');
    expect(src).toContain('ml-auto inline-flex items-center gap-1.5');
    // Tag bottom-left in footer, contact equally spaced (mt-2.5 above, footer mt-2.5 below)
    expect(src).toContain('flex flex-wrap items-center gap-1 min-w-0');
    expect(src).toContain('flex items-center gap-1.5 mt-2.5 text-caption');
    const panels = readFileSync(join(process.cwd(), 'src/components/shared/panels.tsx'), 'utf8');
    expect(panels).toContain('border-[var(--ds-card-border)]');
    expect(panels).toContain('mt-2.5 flex items-center justify-between gap-2');
    const modal = readFileSync(join(process.cwd(), 'src/pages/opportunities/components/CustomizeCardModal.tsx'), 'utf8');
    expect(modal).not.toContain('Owner Avatar');
  });

  it('Opportunities stage columns are transparent, no lighter panel', () => {
    const src = readFileSync(join(process.cwd(), 'src/pages/opportunities/OpportunitiesPage.tsx'), 'utf8');
    expect(src).toContain('w-80 h-full flex flex-col bg-transparent border border-transparent');
    expect(src).toContain('px-3 py-2.5 bg-transparent flex items-center justify-between shrink-0 cursor-grab');
    expect(src).not.toContain('w-80 h-full flex flex-col bg-[var(--surface)]');
    expect(src).not.toContain('w-80 h-full shrink-0 flex flex-col bg-[var(--surface)]');
  });

  it('CrmLayout bypasses the legacy bar on migrated routes only', () => {
    const src = readFileSync(join(process.cwd(), 'src/pages/crm/CrmLayout.tsx'), 'utf8');
    for (const route of ['/crm/opportunities', '/crm/companies', '/crm/tasks', '/crm/documents', '/crm/smart-lists']) {
      expect(src).toContain(`'${route}'`);
    }
  });
});
