import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';

// Full-bleed structure rule (Jack approved Contacts 2026-12-18): launch pages
// must not reintroduce the floating-panel wrapper or frosted overlay.
const FLOATING = /mx-[68](?:\s|sm:mx-8)[^"]*rounded-\[(?:8|16)px\][^"]*shadow-luxury/;
const FROSTED = /absolute inset-0 bg-glass-bg backdrop-blur/;

const PAGES = [
  'src/pages/crm/Contacts.tsx',
  'src/pages/crm/Companies.tsx',
  'src/pages/crm/CrmTasks.tsx',
  'src/pages/crm/SmartLists.tsx',
  'src/pages/crm/BulkActions.tsx',
  'src/pages/crm/Documents.tsx',
  'src/pages/crm/ContactDetail.tsx',
  'src/pages/crm/CompanyDetail.tsx',
  'src/pages/opportunities/OpportunityDetailPage.tsx',
  'src/pages/conversations/components/UnifiedInbox.tsx',
  'src/pages/conversations/ConversationsLayout.tsx',
  'src/pages/business/calendar/CalendarSchedulePage.tsx',
  'src/pages/business/calendar/CalendarLayout.tsx',
  'src/pages/email-marketing/CampaignsList.tsx',
  'src/pages/email-marketing/ListsAndSegments.tsx',
  'src/pages/email-marketing/AutomationsList.tsx',
  'src/pages/email-marketing/TemplatesList.tsx',
  'src/pages/email-marketing/RecipesLibrary.tsx',
  'src/pages/email-marketing/EmailMarketingOverview.tsx',
  'src/pages/Dashboard.tsx',
  'src/pages/Billing.tsx',
  'src/pages/Settings.tsx',
  'src/pages/opportunities/OpportunitiesPage.tsx',
];

describe('flush shell (Jack, 2026-12-31)', () => {
  it('AppShell main is flush edge-to-edge: no inset, radius, or outer border', () => {
    const src = readFileSync(join(process.cwd(), 'src/components/layout/AppShell.tsx'), 'utf8');
    expect(src).not.toMatch(/ds-shell-inset|radius-shell/);
    const main = src.match(/<main[\s\S]*?className="([^"]+)"/)?.[1] ?? '';
    expect(main).not.toMatch(/\bborder\b|\brounded|\bmy-|\bmr-|\bmx-|\bm-/);
  });

  it('shell inset/radius tokens are gone from index.css', () => {
    const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8');
    expect(css).not.toMatch(/--ds-shell-inset|--radius-shell/);
  });
});

describe('full-bleed rollout', () => {
  it.each(PAGES)('%s has no floating-panel wrapper or frosted overlay', (page) => {
    const src = readFileSync(join(process.cwd(), page), 'utf8');
    expect(src).not.toMatch(FLOATING);
    expect(src).not.toMatch(FROSTED);
  });

});

const PROSE_PAGES = [
  'src/components/editor/NotionEditor.tsx',
  'src/pages/crm/CompanyDetail.tsx',
  'src/pages/crm/ContactDetail.tsx',
  'src/pages/opportunities/OpportunityDetailPage.tsx',
  'src/pages/assistant/AssistantArtifactsPage.tsx',
];

describe('prose theme sweep', () => {
  it.each(PROSE_PAGES)('%s binds prose to theme tokens, no prose-invert', (page) => {
    const src = readFileSync(join(process.cwd(), page), 'utf8');
    expect(src).not.toMatch(/prose-invert|prose-stone/);
    expect(src).toContain('[--tw-prose-body:var(--text-main)]');
  });
});
