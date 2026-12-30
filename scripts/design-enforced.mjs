/**
 * Single source of truth for design-system enforcement scope.
 *
 * Imported by BOTH eslint.config.js (errors on enforced pages + shared)
 * and scripts/design-lint-ratchet.mjs (counts violations everywhere else).
 * Before this module the list was copy-pasted in both places and could
 * drift silently; add a migrated page here only, nowhere else.
 *
 * A page joins this list when it builds UI only from
 * src/components/shared primitives with theme-variable colors and token
 * geometry (see docs/design-system.md). OpportunitiesPage is not here:
 * its grouped drag-and-drop list is a raw <table> by necessity and stage
 * colors are user data.
 */
export const DS_ENFORCED_PAGES = [
  'src/pages/crm/Contacts.tsx',
  'src/pages/crm/components/NewContactSlideOver.tsx',
  'src/pages/crm/components/ImportContactsModal.tsx',
  'src/pages/crm/Companies.tsx',
  'src/pages/crm/CrmTasks.tsx',
  'src/pages/crm/Documents.tsx',
  'src/pages/crm/SmartLists.tsx',
  'src/pages/Dashboard.tsx',
  'src/pages/sales/SalesListPage.tsx',
  'src/pages/sales/SalesCreatePanel.tsx',
  'src/pages/sales/salesShared.ts',
  'src/pages/sales/SalesQuickActions.tsx',
  // Conversations: were in the ESLint list but missing from the ratchet
  // list at f8d4efb (drift this module exists to prevent).
  'src/pages/conversations/ConversationsLayout.tsx',
  'src/pages/conversations/components/UnifiedInbox.tsx',
  'src/pages/conversations/components/InboxContextPanel.tsx',
  'src/pages/conversations/components/NewEmailConversationModal.tsx',
  'src/pages/conversations/components/inboxShared.tsx',
  'src/pages/business/calendar/CalendarSchedulePage.tsx',
  'src/pages/Workflows.tsx',
  'src/pages/automations/AutomationsTables.tsx',
  'src/pages/automations/AutomationsTableDetail.tsx',
  'src/pages/automations/AutomationsReleases.tsx',
  'src/pages/automations/WorkflowBuilder.tsx',
  // Auth / onboarding / customer-public (Builder 7, 2026-12-23)
  'src/pages/Login.tsx',
  'src/pages/Signup.tsx',
  'src/pages/SSOCallback.tsx',
  'src/pages/Onboarding.tsx',
  'src/pages/Access.tsx',
  'src/pages/InviteAccept.tsx',
  'src/components/layout/EnterpriseAuthLayout.tsx',
  'src/pages/public/PublicBookingPage.tsx',
  'src/pages/public/CustomerWorkflowPage.tsx',
  'src/pages/public/PublicLandingPage.tsx',
  'src/pages/public/PublicFunnelStep.tsx',
  'src/pages/public/publicUi.tsx',
  'src/pages/legal/TermsOfService.tsx',
  'src/pages/legal/PrivacyPolicy.tsx',
  'src/components/landing-pages/SectionRenderer.tsx',
];

/** The design system itself: raw elements live here, tokens still apply. */
export const DS_SHARED_GLOB = 'src/components/shared/**/*.{ts,tsx}';
export const DS_SHARED_PREFIX = 'src/components/shared/';

/**
 * Legacy visual language, deleted from index.css (enterprise tightening):
 * glassmorphism, glow, dot-grid, float/ambient motion, hover-lift cards.
 * Naming one of these classes anywhere is a regression — the classes no
 * longer exist, so it would also render unstyled.
 */
export const DS_LEGACY_CLASSES = [
  'card-glass',
  'glass-panel',
  'glass-card-hover',
  'glow-primary',
  'glow-primary-strong',
  'metric-card-glow',
  'bg-glass-bg',
  'border-glass-border',
  'animate-float',
  'animate-ambient',
  'animate-breath',
  'animate-pulse-slow',
  'animate-spin-slow',
  'card-hover-lift',
  'stagger-children',
];
