import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Record/detail migration guard (Jack 2026-12-23): contact, company,
 * opportunity, and bulk-actions surfaces stay on the Contacts standard —
 * shared PageFrame, no AI header button, no fixed overlay actions, no
 * hard-coded dark canvas, no Nx badges. Source-level guard so a future
 * edit cannot silently reintroduce the legacy CRM bar pattern.
 */
const ROOT = join(__dirname, '..', '..', '..');
const FILES = [
  'src/pages/crm/ContactDetail.tsx',
  'src/pages/crm/CompanyDetail.tsx',
  'src/pages/opportunities/OpportunityDetailPage.tsx',
  'src/pages/crm/BulkActions.tsx',
];

describe('record/detail pages on the Contacts standard', () => {
  it.each(FILES)('%s uses PageFrame with no legacy overlay or AI header button', (file) => {
    const src = readFileSync(join(ROOT, file), 'utf8');
    expect(src).toContain('<PageFrame');
    expect(src).not.toContain('AssistantLauncher');
    expect(src).not.toContain('fixed top-2.5');
    expect(src).not.toContain('bg-[#1B1D22]');
    expect(src).not.toMatch(/\{\d+\}x|contactedCount/);
  });

  it('CrmLayout skips the legacy bar for record and bulk-actions routes', () => {
    const src = readFileSync(join(ROOT, 'src/pages/crm/CrmLayout.tsx'), 'utf8');
    expect(src).toContain("'/crm/bulk-actions'");
    expect(src).toContain('isRecordPage');
  });
});
