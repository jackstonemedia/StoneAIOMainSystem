import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const page = readFileSync('src/pages/opportunities/OpportunitiesPage.tsx', 'utf8');
const crm = readFileSync('api/services/crm.service.ts', 'utf8');
const opp = readFileSync('api/services/opportunities.service.ts', 'utf8');

describe('opportunities stage columns (Jack 2027-01-01)', () => {
  it('stage boxes stretch to the bottom of the page', () => {
    expect(page).toContain('overflow-x-auto overflow-y-hidden px-4 pt-4');
    expect(page).toContain('flex gap-4 h-full items-stretch min-w-max');
    expect(page).toContain('border-b-0 border-[var(--border-subtle)] rounded-t-');
  });
  it('add-stage box is lighter and follows the last stage', () => {
    expect(page).toContain('bg-[var(--ds-raised)] border border-b-0 border-dashed');
    expect(page).toContain('Add Stage');
  });
  it('default pipeline starts with exactly 3 stages', () => {
    const seed = crm.slice(crm.indexOf("name: 'Sales Pipeline'"), crm.indexOf("name: 'Sales Pipeline'") + 500);
    expect(seed).toContain("'New Lead'");
    expect(seed).toContain("'Proposal Sent'");
    expect(seed).toContain("'Closed'");
    expect(seed).not.toContain("'Lost'");
    const sales = opp.slice(opp.indexOf('sales: {'), opp.indexOf('saas: {'));
    expect(sales).not.toContain("'Lost'");
  });
});
