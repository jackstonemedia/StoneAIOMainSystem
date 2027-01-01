import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const page = readFileSync('src/pages/opportunities/OpportunitiesPage.tsx', 'utf8');
const crm = readFileSync('api/services/crm.service.ts', 'utf8');
const opp = readFileSync('api/services/opportunities.service.ts', 'utf8');

describe('opportunities stage columns (Jack 2027-01-01)', () => {
  it('stage boxes are long with the bottom border fully visible (Jack 2027-01-01 correction)', () => {
    // Board keeps a bottom margin (pb-4, matching px-4/pt-4) so boxes end
    // above the page bottom instead of running flush off it.
    expect(page).toContain('overflow-x-auto overflow-y-hidden px-4 pt-4 pb-4');
    expect(page).toContain('flex gap-4 h-full items-stretch min-w-max');
    // Full border + rounded corners all around, no border-b-0 / rounded-t-only.
    expect(page).toContain('border border-[var(--border-subtle)] rounded-[var(--radius-panel)]');
    expect(page).not.toContain('border-b-0');
    expect(page).not.toContain('rounded-t-[var(--radius-panel)]');
  });
  it('add-stage box is lighter and follows the last stage', () => {
    expect(page).toContain('bg-[var(--ds-raised)] border border-dashed');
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
