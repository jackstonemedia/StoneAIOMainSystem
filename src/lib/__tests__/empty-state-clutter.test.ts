import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
const files=['src/pages/crm/Contacts.tsx','src/pages/crm/Companies.tsx','src/components/dashboard/v2/DataTable.tsx','src/components/dashboard/v2/OverviewPanel.tsx','src/components/crm/SmartTable.tsx','src/components/crm/PipelineConfig.tsx','src/pages/automations/Automations.tsx','src/pages/automations/AutomationsTables.tsx','src/pages/automations/AutomationsReleases.tsx','src/pages/Workflows.tsx'];
describe('empty-state clutter removed',()=>{
 it('no onboarding empty cards in scoped surfaces',()=>{
  const all=files.map(f=>readFileSync(f,'utf8')).join('\n');
  for(const s of ['No contacts yet','Add first contact','No items yet','Create your first','No tables yet','No releases yet','No workflows yet']) expect(all).not.toContain(s);
 });
 it('contacts toolbar stays functional',()=>{
  const c=readFileSync('src/pages/crm/Contacts.tsx','utf8');
  expect(c).toContain('Add Contact'); expect(c).toContain('Import');
 });
});
