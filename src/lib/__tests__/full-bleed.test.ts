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
  'src/pages/library/Library.tsx',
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

  it('brighter divider is scoped to the AI page only (Jack, 2026-12-31)', () => {
    const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8');
    // Shared secondary divider back to its pre-divider-fix subtle value.
    expect(css.match(/--ds-page-sidebar-border: #1A1A1A;/g)).toHaveLength(2);
    expect(css).toContain('--ds-page-sidebar-border: #EDEDED;');
    expect(css).not.toContain('--ds-page-sidebar-border: #383838');
    expect(css).not.toContain('--ds-page-sidebar-border: #262626');
    // Only the AI page sidebar|chat line is brighter, via its own token.
    expect(css.match(/--ds-ai-sidebar-border: #383838;/g)).toHaveLength(2);
    expect(css).toContain('--ds-ai-sidebar-border: #D4D4D4;');
    const agent = readFileSync(join(process.cwd(), 'src/components/assistant/macroAgent.css'), 'utf8');
    expect(agent).toContain('.ma-agents-panel { background: var(--ds-page-sidebar, #121212); border-right: 1px solid var(--ds-ai-sidebar-border, #383838); }');
    // AI thread: folded main rail carries the same AI-scoped line.
    const sidebar = readFileSync(join(process.cwd(), 'src/components/layout/Sidebar.tsx'), 'utf8');
    expect(sidebar).toContain("...(isAssistantThread");
    expect(sidebar).toContain("{ borderRight: '1px solid var(--ds-ai-sidebar-border)' }");
    // Every other line brightened by 33a01ca/634dbca is back to prior:
    // Calendar sidebar hardcoded #1F1F1F again, Conversations token #1A1A1A.
    const calendar = readFileSync(join(process.cwd(), 'src/pages/business/calendar/CalendarSchedulePage.tsx'), 'utf8');
    expect(calendar).toContain('border-r border-[#1F1F1F]');
    const tree = readFileSync(join(process.cwd(), 'src/pages/conversations/components/macroTree.ts'), 'utf8');
    expect(tree).toContain("'--mc-sidebar-border': '#1A1A1A'");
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
