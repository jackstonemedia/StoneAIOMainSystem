import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * Per-route document titles (enterprise global signals).
 *
 * One table for the whole route tree in App.tsx: every route gets a
 * specific tab/history/screen-reader title instead of the single static
 * index.html title. Customer-facing token routes (/estimate/:token,
 * /invoice/:token, /invite/:token, /access/:token) never put the token
 * in the title. Parked customer landing/funnel pages (/p/:slug,
 * /f/:slug/:step) set their own SEO title once their data loads; the
 * generic title here only covers the loading moment and is overwritten
 * by the page effect afterwards.
 */

const BRAND = 'Stone AIO';
export const DEFAULT_TITLE = `${BRAND} — AI Agent Platform`;

// Settings tabs (src/pages/Settings.tsx) — the tab query param is part
// of the route identity, so /settings?tab=billing titles as Billing.
const SETTINGS_TABS: Record<string, string> = {
  general: 'Settings',
  billing: 'Billing & Plans',
  outreach: 'Email Outreach',
  appearance: 'Appearance',
  integrations: 'Integrations',
  capture: 'Lead Capture',
  api: 'Lead Capture',
  notifications: 'Notifications',
  team: 'Team',
  security: 'Security',
  privacy: 'Data & Privacy',
  feedback: 'Feedback',
  'admin-access': 'Beta Access (Admin)',
  'platform-admin': 'Platform Admin',
  agent: 'Settings',
};

// Ordered most-specific first; first match wins.
const ROUTE_TITLES: Array<[RegExp, string]> = [
  [/^\/$/, DEFAULT_TITLE],
  [/^\/(pricing|beta)\/?$/, DEFAULT_TITLE],
  [/^\/login\/?$/, 'Sign in'],
  [/^\/signup\/?$/, 'Create account'],
  [/^\/sso-callback\/?$/, 'Signing in'],
  [/^\/onboarding\/?$/, 'Set up your workspace'],
  [/^\/terms\/?$/, 'Terms of Service'],
  [/^\/privacy\/?$/, 'Privacy Policy'],
  [/^\/book(\/|$)/, 'Book an appointment'],
  [/^\/p\//, BRAND],
  [/^\/f\//, BRAND],
  [/^\/invite\//, 'Workspace invite'],
  [/^\/access\//, 'Beta access'],
  [/^\/estimate\//, 'Estimate'],
  [/^\/invoice\//, 'Invoice'],

  [/^\/dashboard\/?$/, 'Today'],
  [/^\/assistant\/projects\/[^/]+$/, 'AI project'],
  [/^\/assistant\/projects\/?$/, 'AI projects'],
  [/^\/assistant\/settings\/?$/, 'AI Agent settings'],
  [/^\/assistant\/memory\/?$/, 'AI Agent memory'],
  [/^\/assistant\/scheduled(\/|$)/, 'Scheduled AI tasks'],
  [/^\/assistant\/activity\/?$/, 'AI Agent activity'],
  [/^\/assistant\/artifacts\/?$/, 'AI artifacts'],
  [/^\/assistant(\/|$)/, 'AI Agent'],
  [/^\/sdr\/?$/, 'AI SDR'],

  [/^\/automations\/tables\/[^/]+$/, 'Automation table'],
  [/^\/automations\/tables\/?$/, 'Automation tables'],
  [/^\/automations\/releases\/?$/, 'Automation releases'],
  [/^\/automations\/[^/]+$/, 'Workflow builder'],
  [/^\/automations\/?$/, 'Automations'],
  [/^\/workflows\/?$/, 'Automations'],

  [/^\/business\/calendar(\/|$)/, 'Calendar'],
  [/^\/calendar(\/|$)/, 'Calendar'],
  [/^\/business\/analytics\/?$/, 'Analytics'],
  [/^\/business\/reputation\/?$/, 'Reputation'],
  [/^\/business\/?$/, 'Business'],

  [/^\/crm\/contacts\/[^/]+$/, 'Contact'],
  [/^\/crm\/contacts\/?$/, 'Contacts'],
  [/^\/crm\/companies\/[^/]+$/, 'Company'],
  [/^\/crm\/companies\/?$/, 'Companies'],
  [/^\/crm\/opportunities\/settings\/pipelines\/?$/, 'Pipeline settings'],
  [/^\/crm\/opportunities\/settings\/fields\/?$/, 'Custom fields'],
  [/^\/crm\/opportunities\/settings\/tags\/?$/, 'Tag settings'],
  [/^\/crm\/opportunities\/[^/]+$/, 'Opportunity'],
  [/^\/crm\/opportunities\/?$/, 'Opportunities'],
  [/^\/crm\/tasks\/?$/, 'Tasks'],
  [/^\/crm\/documents\/?$/, 'Documents'],
  [/^\/crm\/smart-lists\/?$/, 'Smart lists'],
  [/^\/crm\/bulk-actions\/?$/, 'Bulk actions'],
  [/^\/crm\/settings\/?$/, 'CRM settings'],
  [/^\/crm(\/|$)/, 'CRM'],
  [/^\/opportunities\/settings\/pipelines\/?$/, 'Pipeline settings'],
  [/^\/opportunities\/settings\/fields\/?$/, 'Custom fields'],
  [/^\/opportunities\/settings\/tags\/?$/, 'Tag settings'],
  [/^\/opportunities\/[^/]+$/, 'Opportunity'],
  [/^\/opportunities\/?$/, 'Opportunities'],

  [/^\/sales\/estimates\/?$/, 'Estimates'],
  [/^\/sales\/jobs\/?$/, 'Jobs'],
  [/^\/sales\/invoices\/?$/, 'Invoices'],
  [/^\/sales\/?$/, 'Sales'],

  [/^\/billing\/?$/, 'Billing & Plans'],
  [/^\/settings\/billing\/?$/, 'Billing & Plans'],
  [/^\/settings\/?$/, 'Settings'],

  [/^\/leads\/?$/, 'Lead Studio'],

  [/^\/email-marketing\/campaigns\/new\/?$/, 'New email campaign'],
  [/^\/email-marketing\/campaigns\/[^/]+$/, 'Email campaign'],
  [/^\/email-marketing\/campaigns\/?$/, 'Email campaigns'],
  [/^\/email-marketing\/automations\/new\/?$/, 'New email automation'],
  [/^\/email-marketing\/automations\/[^/]+$/, 'Email automation'],
  [/^\/email-marketing\/automations\/?$/, 'Email automations'],
  [/^\/email-marketing\/audience\/?$/, 'Audience'],
  [/^\/email-marketing\/templates\/?$/, 'Email templates'],
  [/^\/email-marketing\/landing-pages(\/|$)/, 'Landing pages'],
  [/^\/email-marketing\/funnels(\/|$)/, 'Funnels'],
  [/^\/email-marketing\/analytics\/?$/, 'Email analytics'],
  [/^\/email-marketing\/profile\/?$/, 'Business profile'],
  [/^\/email-marketing\/create-with-ai\/?$/, 'Create with AI'],
  [/^\/email-marketing\/?$/, 'Email Marketing'],

  [/^\/conversations\/settings\/channels\/?$/, 'Inbox channels'],
  [/^\/conversations\/settings\/live-chat\/?$/, 'Live chat settings'],
  [/^\/conversations\/settings\/templates\/?$/, 'Inbox templates'],
  [/^\/conversations\/settings\/tags\/?$/, 'Inbox tags'],
  [/^\/conversations\/settings(\/|$)/, 'Inbox settings'],
  [/^\/conversations(\/|$)/, 'Inbox'],
  [/^\/inbox(\/|$)/, 'Inbox'],

  [/^\/ads\/campaigns\/new(\/|$)/, 'New ad campaign'],
  [/^\/ads\/campaigns\/[^/]+\/edit\/?$/, 'Edit ad campaign'],
  [/^\/ads\/campaigns\/[^/]+$/, 'Ad campaign'],
  [/^\/ads\/campaigns\/?$/, 'Ad campaigns'],
  [/^\/ads\/overview\/?$/, 'Ads overview'],
  [/^\/ads\/reports\/?$/, 'Ads reports'],
  [/^\/ads\/settings\/?$/, 'Ads settings'],
  [/^\/ads(\/|$)/, 'Ads'],
];

export function titleForRoute(pathname: string, search = ''): string {
  if (pathname === '/settings' || pathname === '/settings/') {
    const tab = new URLSearchParams(search).get('tab');
    const label = (tab && SETTINGS_TABS[tab]) || 'Settings';
    return `${label} · ${BRAND}`;
  }
  for (const [pattern, label] of ROUTE_TITLES) {
    if (pattern.test(pathname)) {
      return label === DEFAULT_TITLE || label === BRAND ? label : `${label} · ${BRAND}`;
    }
  }
  return DEFAULT_TITLE;
}

/** Keeps document.title in sync with the route. Mount once in AppRoutes. */
export function RouteTitles() {
  const { pathname, search } = useLocation();
  useEffect(() => {
    document.title = titleForRoute(pathname, search);
  }, [pathname, search]);
  return null;
}
