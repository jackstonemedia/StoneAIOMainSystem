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

  it('secondary sidebar divider is clearly visible vs same-color background (Jack, 2026-12-31)', () => {
    const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8');
    // Dark themes: #383838. #1A1A1A and then #262626 both read as merged
    // against the #121212 sidebar/chat background (Jack, twice).
    // Light theme proportionally darker: #D4D4D4.
    expect(css.match(/--ds-page-sidebar-border: #383838;/g)).toHaveLength(2);
    expect(css).toContain('--ds-page-sidebar-border: #D4D4D4;');
    expect(css).not.toContain('--ds-page-sidebar-border: #1A1A1A');
    expect(css).not.toContain('--ds-page-sidebar-border: #262626');
    // AI Agents panel + Calendar sidebar draw from the same token.
    const agent = readFileSync(join(process.cwd(), 'src/components/assistant/macroAgent.css'), 'utf8');
    expect(agent).toContain('.ma-agents-panel { background: var(--ds-page-sidebar, #121212); border-right: 1px solid var(--ds-page-sidebar-border, #383838); }');
    const calendar = readFileSync(join(process.cwd(), 'src/pages/business/calendar/CalendarSchedulePage.tsx'), 'utf8');
    expect(calendar).toContain('border-r border-[var(--ds-page-sidebar-border)]');
    // AI thread: Agents panel closed, folded main rail sits directly
    // against chat background — it carries the same separating line.
    // AI home keeps no line between main sidebar and Agents panel.
    const sidebar = readFileSync(join(process.cwd(), 'src/components/layout/Sidebar.tsx'), 'utf8');
    expect(sidebar).toContain("...(isAssistantThread");
    expect(sidebar).toContain("{ borderRight: '1px solid var(--ds-page-sidebar-border)' }");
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
