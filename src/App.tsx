/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useParams } from 'react-router-dom';
import { ClerkProvider, Show, RedirectToSignIn } from '@clerk/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { AuthTokenProvider } from './lib/AuthTokenProvider';
import { CLERK_PUBLISHABLE_KEY, IS_DEV_AUTH_BYPASS, CLERK_AUTH_STATE } from './lib/clerkConfig';
import { FEATURES } from './config/features';
import { RouteTitles } from './lib/routeTitles';
import { DialogProvider, ShellSkeleton, ToastProvider } from './components/shared/feedback';

// Layout (keep eager — needed immediately on every route)
import AppShell from './components/layout/AppShell';
// ── Eager imports (small, always needed) ──────────────────────────────────────
import Landing from './pages/Landing';
import { ThemeProvider } from './context/ThemeContext';
import TermsOfService from './pages/legal/TermsOfService';
import PrivacyPolicy from './pages/legal/PrivacyPolicy';
import Login from './pages/Login';
import Signup from './pages/Signup';
import SSOCallback from './pages/SSOCallback';
import Onboarding from './pages/Onboarding';
const PublicBookingPage   = lazy(() => import('./pages/public/PublicBookingPage'));
const PublicLandingPage   = lazy(() => import('./pages/public/PublicLandingPage'));
const PublicFunnelStep    = lazy(() => import('./pages/public/PublicFunnelStep'));
const InviteAcceptPage    = lazy(() => import('./pages/InviteAccept'));
const AccessPage          = lazy(() => import('./pages/Access'));
const CustomerWorkflowPage = lazy(() => import('./pages/public/CustomerWorkflowPage'));

// CRM / Automations
const Workflows          = lazy(() => import('./pages/Workflows'));
const AutomationsLayout  = lazy(() => import('./pages/automations/AutomationsLayout'));
const AutomationsTables  = lazy(() => import('./pages/automations/AutomationsTables'));
const AutomationsTableDetail = lazy(() => import('./pages/automations/AutomationsTableDetail'));
const AutomationsReleases = lazy(() => import('./pages/automations/AutomationsReleases'));
const WorkflowBuilder = lazy(() => import('./pages/automations/WorkflowBuilder'));
const Billing            = lazy(() => import('./pages/Billing'));
const SettingsPage       = lazy(() => import('./pages/Settings'));

// Business Hub & Dashboard
const BusinessLayout      = lazy(() => import('./pages/business/BusinessLayout'));
const BusinessDashboard   = lazy(() => import('./pages/business/BusinessDashboard'));
const DashboardPage       = lazy(() => import('./pages/Dashboard'));
const AssistantPage       = lazy(() => import('./pages/assistant/AssistantPage'));
const AssistantProjectsPage = lazy(() => import('./pages/assistant/AssistantProjectsPage'));
const AssistantProjectDetailPage = lazy(() => import('./pages/assistant/AssistantProjectDetailPage'));
const AssistantSettingsPage = lazy(() => import('./pages/assistant/AssistantSettingsPage'));
const AssistantMemoryPage    = lazy(() => import('./pages/assistant/AssistantMemoryPage'));
const AssistantScheduledPage = lazy(() => import('./pages/assistant/AssistantScheduledPage'));
const AssistantActivityPage  = lazy(() => import('./pages/assistant/AssistantActivityPage'));
const AssistantArtifactsPage = lazy(() => import('./pages/assistant/AssistantArtifactsPage'));

// Modular Calendar module
const CalendarLayout          = lazy(() => import('./pages/business/calendar/CalendarLayout'));
const CalendarSchedulePage    = lazy(() => import('./pages/business/calendar/CalendarSchedulePage'));

const Analytics           = lazy(() => import('./pages/business/Analytics'));
const Reputation          = lazy(() => import('./pages/business/Reputation'));

// Conversations module (unified inbox — Email + SMS)
const ConvLayout        = lazy(() => import('./pages/conversations/ConversationsLayout'));
const ConvInbox         = lazy(() => import('./pages/conversations/ConversationsInbox'));
const ConvSettingsLayout = lazy(() => import('./pages/conversations/settings/ConversationsSettingsLayout'));
const ConvChannels      = lazy(() => import('./pages/conversations/settings/ConversationsChannelsSettings'));
const ConvLiveChat      = lazy(() => import('./pages/conversations/settings/ConversationsLiveChatSettings'));
const ConvTemplates     = lazy(() => import('./pages/conversations/settings/ConversationsTemplatesSettings'));
const ConvTags          = lazy(() => import('./pages/conversations/settings/ConversationsTagsSettings'));

// CRM — top-level at /crm (removed from /business nesting — see Task 3.6)
const CrmLayout     = lazy(() => import('./pages/crm/CrmLayout'));
const Contacts      = lazy(() => import('./pages/crm/Contacts'));      // 45KB
const ContactDetail = lazy(() => import('./pages/crm/ContactDetail'));
const Companies     = lazy(() => import('./pages/crm/Companies'));
const CompanyDetail = lazy(() => import('./pages/crm/CompanyDetail'));
const CrmSettings   = lazy(() => import('./pages/crm/Settings'));
const SmartLists    = lazy(() => import('./pages/crm/SmartLists'));
const BulkActions   = lazy(() => import('./pages/crm/BulkActions'));
const CrmTasks      = lazy(() => import('./pages/crm/CrmTasks'));
const CrmDocuments  = lazy(() => import('./pages/crm/Documents'));
const OpportunitiesPage         = lazy(() => import('./pages/opportunities/OpportunitiesPage'));
const SalesListPage             = lazy(() => import('./pages/sales/SalesListPage'));
const OpportunityDetailPage     = lazy(() => import('./pages/opportunities/OpportunityDetailPage'));
const PipelineSettingsPage      = lazy(() => import('./pages/opportunities/settings/PipelineSettingsPage'));
const CustomFieldsSettingsPage  = lazy(() => import('./pages/opportunities/settings/CustomFieldsSettingsPage'));
const TagsSettingsPage          = lazy(() => import('./pages/opportunities/settings/TagsSettingsPage'));

// Ad Manager
const AdsLayout              = lazy(() => import('./pages/ads/AdsLayout'));
const AdsDashboard           = lazy(() => import('./pages/ads/AdsDashboard'));
const AdsCampaigns           = lazy(() => import('./pages/ads/AdsCampaigns'));
const AdsSettings            = lazy(() => import('./pages/ads/AdsSettings'));
const AdsReports             = lazy(() => import('./pages/ads/AdsReports'));
const CampaignTypePickerPage = lazy(() => import('./pages/ads/CampaignTypePickerPage'));
const CampaignBuilder        = lazy(() => import('./pages/ads/CampaignBuilder'));
const CampaignDetail         = lazy(() => import('./pages/ads/CampaignDetail'));

// Lead Studio
const LeadStudio             = lazy(() => import('./pages/leads/LeadStudio'));

// Email Marketing
const EmailMarketingLayout = lazy(() => import('./pages/email-marketing/EmailMarketingLayout'));
const EmailMarketingOverview = lazy(() => import('./pages/email-marketing/EmailMarketingOverview'));
const CampaignsList        = lazy(() => import('./pages/email-marketing/CampaignsList'));
const EmailCampaignBuilder = lazy(() => import('./pages/email-marketing/CampaignBuilder'));
const ListsAndSegments     = lazy(() => import('./pages/email-marketing/ListsAndSegments'));
const AutomationsList      = lazy(() => import('./pages/email-marketing/AutomationsList'));
const AutomationCanvas     = lazy(() => import('./pages/email-marketing/AutomationCanvas'));
const TemplatesList        = lazy(() => import('./pages/email-marketing/TemplatesList'));
const LandingPagesList     = lazy(() => import('./pages/email-marketing/LandingPagesList'));
const LandingPageBuilder   = lazy(() => import('./pages/email-marketing/LandingPageBuilder'));
const FunnelsList          = lazy(() => import('./pages/email-marketing/FunnelsList'));
const FunnelBuilder        = lazy(() => import('./pages/email-marketing/FunnelBuilder'));
const CampaignAnalytics    = lazy(() => import('./pages/email-marketing/CampaignAnalytics'));
const BusinessProfilePage  = lazy(() => import('./pages/email-marketing/BusinessProfilePage'));
const CreateWithAIPage     = lazy(() => import('./pages/email-marketing/CreateWithAIPage'));

// Autonomous AI SDR
const AutonomousSdrDashboard = lazy(() => import('./pages/sdr/AutonomousSdrDashboard'));

// ── App config ────────────────────────────────────────────────────────────────
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      retry: (failureCount, error: any) => {
        // Don't retry on 404 - it's a real not-found
        if (error?.response?.status === 404) return false;
        return failureCount < 2;
      },
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 5000),
    },
  },
});

function Protect({ children, withAuth }: { children: React.ReactNode; withAuth: boolean }) {
  if (!withAuth) return <>{children}</>;
  return (
    <>
      <Show when="signed-in">{children}</Show>
      <Show when="signed-out"><RedirectToSignIn /></Show>
    </>
  );
}


// ── Route tree ────────────────────────────────────────────────────────────────
// <Navigate> does NOT interpolate route params, so the old
// `/opportunities/:id` alias redirected to the literal URL
// `/crm/opportunities/:id` (detail page for an opportunity literally
// named ":id"). This wrapper reads the param and builds the real URL.
function RedirectOpportunityDetail() {
  const { id } = useParams();
  return <Navigate to={`/crm/opportunities/${id}`} replace />;
}

const APP_PATH_PREFIXES = [
  '/dashboard', '/assistant', '/sdr', '/automations', '/workflows',
  '/business', '/calendar', '/crm', '/sales', '/opportunities',
  '/settings', '/billing', '/leads', '/email-marketing',
  '/conversations', '/inbox', '/ads',
];

/** Top-level Suspense fallback: shell skeleton, never a blank page. */
function RouteFallback() {
  const { pathname } = useLocation();
  const isApp = APP_PATH_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
  return <ShellSkeleton variant={isApp ? 'shell' : 'public'} />;
}

function AppRoutes({ withAuth = false }: { withAuth?: boolean }) {
  return (
    <ThemeProvider>
    <ToastProvider>
    <DialogProvider>
    <ErrorBoundary>
      <RouteTitles />
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          {/* ── Public ─────────────────────────────────────────────────────── */}
          <Route path="/"           element={<Landing />} />
          {/* Shareable marketing URLs: pricing/beta are landing sections. */}
          <Route path="/pricing"    element={<Navigate to={{ pathname: '/', hash: '#pricing' }} replace />} />
          <Route path="/beta"       element={<Navigate to={{ pathname: '/', hash: '#beta' }} replace />} />
          <Route path="/login"      element={withAuth ? <Login /> : <Navigate to="/crm" replace />} />
          <Route path="/signup"     element={withAuth ? <Signup /> : <Navigate to="/crm" replace />} />
          <Route path="/sso-callback" element={withAuth ? <SSOCallback /> : <Navigate to="/crm" replace />} />
          <Route path="/onboarding" element={<Onboarding />} />
          <Route path="/book/:slug" element={<PublicBookingPage />} />
          <Route path="/book"       element={<PublicBookingPage />} />
          {/* Customer landing pages + funnels are PARKED for launch (Lead
              Capture Kit instead): redirect home unless explicitly
              un-parked. /f/:publicKey capture forms are server routes and
              unaffected. */}
          <Route path="/p/:slug"    element={FEATURES.landingFunnels ? <PublicLandingPage /> : <Navigate to="/" replace />} />
          <Route path="/f/:slug/:step" element={FEATURES.landingFunnels ? <PublicFunnelStep /> : <Navigate to="/" replace />} />
          <Route path="/terms"      element={<TermsOfService />} />
          <Route path="/privacy"    element={<PrivacyPolicy />} />
          <Route path="/invite/:token" element={<InviteAcceptPage />} />
          <Route path="/access/:token" element={<AccessPage />} />
          <Route path="/estimate/:token" element={<CustomerWorkflowPage kind="estimate" />} />
          <Route path="/invoice/:token" element={<CustomerWorkflowPage kind="invoice" />} />

          {/* ── Protected shell ────────────────────────────────────────────── */}
          <Route element={<AppShell />}>

            {/* Unified CRM Routes */}
            <Route
              path="/dashboard"
              element={<ErrorBoundary><Protect withAuth={withAuth}><DashboardPage /></Protect></ErrorBoundary>}
            />
            <Route
              path="/assistant"
              element={FEATURES.assistant ? <ErrorBoundary><Protect withAuth={withAuth}><AssistantPage /></Protect></ErrorBoundary> : <Navigate to="/dashboard" replace />}
            />
            <Route
              path="/assistant/projects"
              element={FEATURES.assistant ? <ErrorBoundary><Protect withAuth={withAuth}><AssistantProjectsPage /></Protect></ErrorBoundary> : <Navigate to="/dashboard" replace />}
            />
            <Route
              path="/assistant/projects/:id"
              element={FEATURES.assistant ? <ErrorBoundary><Protect withAuth={withAuth}><AssistantProjectDetailPage /></Protect></ErrorBoundary> : <Navigate to="/dashboard" replace />}
            />
            <Route
              path="/assistant/settings"
              element={FEATURES.assistant ? <ErrorBoundary><Protect withAuth={withAuth}><AssistantSettingsPage /></Protect></ErrorBoundary> : <Navigate to="/dashboard" replace />}
            />
            <Route
              path="/assistant/memory"
              element={FEATURES.assistant ? <ErrorBoundary><Protect withAuth={withAuth}><AssistantMemoryPage /></Protect></ErrorBoundary> : <Navigate to="/dashboard" replace />}
            />
            <Route
              path="/assistant/scheduled"
              element={FEATURES.assistant ? <ErrorBoundary><Protect withAuth={withAuth}><AssistantScheduledPage /></Protect></ErrorBoundary> : <Navigate to="/dashboard" replace />}
            />
            <Route
              path="/assistant/scheduled/:taskId"
              element={FEATURES.assistant ? <ErrorBoundary><Protect withAuth={withAuth}><AssistantScheduledPage /></Protect></ErrorBoundary> : <Navigate to="/dashboard" replace />}
            />
            <Route
              path="/assistant/activity"
              element={FEATURES.assistant ? <ErrorBoundary><Protect withAuth={withAuth}><AssistantActivityPage /></Protect></ErrorBoundary> : <Navigate to="/dashboard" replace />}
            />
            <Route
              path="/assistant/artifacts"
              element={FEATURES.assistant ? <ErrorBoundary><Protect withAuth={withAuth}><AssistantArtifactsPage /></Protect></ErrorBoundary> : <Navigate to="/dashboard" replace />}
            />
            <Route
              path="/assistant/c/:conversationId"
              element={FEATURES.assistant ? <ErrorBoundary><Protect withAuth={withAuth}><AssistantPage /></Protect></ErrorBoundary> : <Navigate to="/dashboard" replace />}
            />
            <Route
              path="/sdr"
              element={FEATURES.sdr ? <ErrorBoundary><Protect withAuth={withAuth}><AutonomousSdrDashboard /></Protect></ErrorBoundary> : <Navigate to="/dashboard" replace />}
            />
            <Route path="/workflows"          element={<Navigate to="/automations" replace />} />
            <Route path="/automations/:id"      element={<ErrorBoundary><Protect withAuth={withAuth}><WorkflowBuilder /></Protect></ErrorBoundary>} />

            {/* Automations sub-pages (with sidebar layout) */}
            <Route path="/automations" element={<ErrorBoundary><Protect withAuth={withAuth}><AutomationsLayout /></Protect></ErrorBoundary>}>
              <Route index element={<ErrorBoundary><Workflows /></ErrorBoundary>} />
              <Route path="runs" element={<Navigate to="/automations" replace />} />
              <Route path="connections" element={<Navigate to="/automations" replace />} />
              <Route path="tables" element={<ErrorBoundary><AutomationsTables /></ErrorBoundary>} />
              <Route path="tables/:tableId" element={<ErrorBoundary><AutomationsTableDetail /></ErrorBoundary>} />
              <Route path="releases" element={<ErrorBoundary><AutomationsReleases /></ErrorBoundary>} />
            </Route>





            {/* Calendar Route Aliases */}
            <Route path="/calendar" element={<Navigate to="/business/calendar" replace />} />
            <Route path="/calendar/appointments" element={<Navigate to="/business/calendar?view=agenda" replace />} />
            <Route path="/business/calendar/appointments" element={<Navigate to="/business/calendar?view=agenda" replace />} />
            <Route path="/business/calendar/booking-links" element={<Navigate to="/business/calendar?view=agenda" replace />} />
            <Route path="/business/calendar/availability" element={<Navigate to="/business/calendar?view=agenda" replace />} />
            <Route path="/business/calendar/settings" element={<Navigate to="/settings?tab=outreach" replace />} />
            <Route path="/calendar/*" element={<Navigate to="/business/calendar" replace />} />

            {/* Business Hub & Calendar */}
            <Route path="/business/calendar" element={<ErrorBoundary><Protect withAuth={withAuth}><CalendarLayout /></Protect></ErrorBoundary>}>
              <Route index element={<ErrorBoundary><CalendarSchedulePage /></ErrorBoundary>} />
              <Route path="*" element={<Navigate to="/business/calendar" replace />} />
            </Route>

            <Route path="/business" element={<ErrorBoundary><Protect withAuth={withAuth}><BusinessLayout /></Protect></ErrorBoundary>}>
              <Route index          element={<ErrorBoundary><BusinessDashboard /></ErrorBoundary>} />
              <Route path="analytics"   element={<ErrorBoundary><Analytics /></ErrorBoundary>} />
              <Route path="reputation"  element={FEATURES.reputation ? <ErrorBoundary><Reputation /></ErrorBoundary> : <Navigate to="/business" replace />} />
            </Route>

            {/* CRM — canonical location: /crm/* (removed from /business nesting) */}
            <Route path="/crm" element={<ErrorBoundary><Protect withAuth={withAuth}><CrmLayout /></Protect></ErrorBoundary>}>
              <Route index                  element={<Navigate to="contacts" replace />} />
              <Route path="contacts"        element={<ErrorBoundary><Contacts /></ErrorBoundary>} />
              <Route path="contacts/:id"    element={<ErrorBoundary><ContactDetail /></ErrorBoundary>} />
              <Route path="companies"       element={<ErrorBoundary><Companies /></ErrorBoundary>} />
              <Route path="companies/:id"   element={<ErrorBoundary><CompanyDetail /></ErrorBoundary>} />
              <Route path="opportunities"                    element={<ErrorBoundary><OpportunitiesPage /></ErrorBoundary>} />
              <Route path="opportunities/:id"                element={<ErrorBoundary><OpportunityDetailPage /></ErrorBoundary>} />
              <Route path="opportunities/settings/pipelines" element={<ErrorBoundary><PipelineSettingsPage /></ErrorBoundary>} />
              <Route path="opportunities/settings/fields"    element={<ErrorBoundary><CustomFieldsSettingsPage /></ErrorBoundary>} />
              <Route path="opportunities/settings/tags"      element={<ErrorBoundary><TagsSettingsPage /></ErrorBoundary>} />
              <Route path="tasks"           element={<ErrorBoundary><CrmTasks /></ErrorBoundary>} />
              <Route path="documents"       element={<ErrorBoundary><CrmDocuments /></ErrorBoundary>} />
              <Route path="smart-lists"     element={<ErrorBoundary><SmartLists /></ErrorBoundary>} />
              <Route path="bulk-actions"    element={<ErrorBoundary><BulkActions /></ErrorBoundary>} />
              <Route path="pipeline"        element={<Navigate to="/crm/opportunities" replace />} />
              <Route path="settings"        element={<ErrorBoundary><CrmSettings /></ErrorBoundary>} />
            </Route>

            {/* Sales — Estimates / Jobs / Invoices (no deal required) */}
            <Route path="/sales" element={<Navigate to="/sales/estimates" replace />} />
            <Route path="/sales/estimates" element={<ErrorBoundary><Protect withAuth={withAuth}><SalesListPage kind="estimates" /></Protect></ErrorBoundary>} />
            <Route path="/sales/jobs" element={<ErrorBoundary><Protect withAuth={withAuth}><SalesListPage kind="jobs" /></Protect></ErrorBoundary>} />
            <Route path="/sales/invoices" element={<ErrorBoundary><Protect withAuth={withAuth}><SalesListPage kind="invoices" /></Protect></ErrorBoundary>} />

            {/* Opportunities Route Aliases */}
            <Route path="/opportunities"                    element={<Navigate to="/crm/opportunities" replace />} />
            <Route path="/opportunities/:id"                element={<RedirectOpportunityDetail />} />
            <Route path="/opportunities/settings/pipelines" element={<Navigate to="/crm/opportunities/settings/pipelines" replace />} />
            <Route path="/opportunities/settings/fields"    element={<Navigate to="/crm/opportunities/settings/fields" replace />} />
            <Route path="/opportunities/settings/tags"      element={<Navigate to="/crm/opportunities/settings/tags" replace />} />

            {/* Shared */}
            <Route path="/billing"           element={<Navigate to="/settings?tab=billing" replace />} />
            <Route path="/settings/billing"  element={<Navigate to="/settings?tab=billing" replace />} />
            <Route path="/settings"          element={<ErrorBoundary><Protect withAuth={withAuth}><SettingsPage /></Protect></ErrorBoundary>} />

            {/* Lead Studio */}
            <Route path="/leads" element={FEATURES.leads ? <ErrorBoundary><Protect withAuth={withAuth}><LeadStudio /></Protect></ErrorBoundary> : <Navigate to="/dashboard" replace />} />

            {/* Email Marketing */}
            <Route path="/email-marketing" element={<ErrorBoundary><Protect withAuth={withAuth}><EmailMarketingLayout /></Protect></ErrorBoundary>}>
              <Route index element={<ErrorBoundary><EmailMarketingOverview /></ErrorBoundary>} />
              <Route path="campaigns" element={<ErrorBoundary><CampaignsList /></ErrorBoundary>} />
              <Route path="campaigns/new" element={<ErrorBoundary><EmailCampaignBuilder /></ErrorBoundary>} />
              <Route path="campaigns/:campaignId" element={<ErrorBoundary><EmailCampaignBuilder /></ErrorBoundary>} />
              <Route path="automations" element={<ErrorBoundary><AutomationsList /></ErrorBoundary>} />
              <Route path="automations/new" element={<ErrorBoundary><AutomationCanvas /></ErrorBoundary>} />
              <Route path="automations/:automationId" element={<ErrorBoundary><AutomationCanvas /></ErrorBoundary>} />
              <Route path="audience" element={<ErrorBoundary><ListsAndSegments /></ErrorBoundary>} />
              <Route path="templates" element={<ErrorBoundary><TemplatesList /></ErrorBoundary>} />
              {/* Parked builders (see /p/:slug above): redirect to the
                  Email Marketing overview while parked. */}
              <Route path="landing-pages" element={FEATURES.landingFunnels ? <ErrorBoundary><LandingPagesList /></ErrorBoundary> : <Navigate to="/email-marketing" replace />} />
              <Route path="landing-pages/:id" element={FEATURES.landingFunnels ? <ErrorBoundary><LandingPageBuilder /></ErrorBoundary> : <Navigate to="/email-marketing" replace />} />
              <Route path="funnels" element={FEATURES.landingFunnels ? <ErrorBoundary><FunnelsList /></ErrorBoundary> : <Navigate to="/email-marketing" replace />} />
              <Route path="funnels/:id" element={FEATURES.landingFunnels ? <ErrorBoundary><FunnelBuilder /></ErrorBoundary> : <Navigate to="/email-marketing" replace />} />
              <Route path="suppression" element={<Navigate to="/email-marketing/audience?tab=suppression" replace />} />
              <Route path="analytics" element={<ErrorBoundary><CampaignAnalytics /></ErrorBoundary>} />
              <Route path="profile" element={<ErrorBoundary><BusinessProfilePage /></ErrorBoundary>} />
              <Route path="create-with-ai" element={<ErrorBoundary><CreateWithAIPage /></ErrorBoundary>} />
            </Route>

            {/* Canonicalize Inbox -> Conversations */}
            <Route path="/inbox" element={<Navigate to="/conversations" replace />} />
            <Route path="/inbox/*" element={<Navigate to="/conversations" replace />} />

            {/* Conversations (unified inbox — Email + SMS) */}
            <Route path="/conversations" element={<ErrorBoundary><Protect withAuth={withAuth}><ConvLayout /></Protect></ErrorBoundary>}>
              <Route index element={<ErrorBoundary><ConvInbox /></ErrorBoundary>} />
              <Route path=":id" element={<ErrorBoundary><ConvInbox /></ErrorBoundary>} />
              <Route path="settings" element={<ErrorBoundary><ConvSettingsLayout /></ErrorBoundary>}>
                <Route index element={<Navigate to="channels" replace />} />
                <Route path="channels"  element={<ErrorBoundary><ConvChannels /></ErrorBoundary>} />
                <Route path="live-chat" element={<ErrorBoundary><ConvLiveChat /></ErrorBoundary>} />
                <Route path="templates" element={<ErrorBoundary><ConvTemplates /></ErrorBoundary>} />
                <Route path="tags"      element={<ErrorBoundary><ConvTags /></ErrorBoundary>} />
              </Route>
            </Route>

            {/* Ad Manager (Parked) */}
            {FEATURES.ads && (
              <Route path="/ads" element={<ErrorBoundary><Protect withAuth={withAuth}><AdsLayout /></Protect></ErrorBoundary>}>
                <Route index element={<Navigate to="overview" replace />} />
                <Route path="overview"   element={<ErrorBoundary><AdsDashboard /></ErrorBoundary>} />
                <Route path="campaigns"  element={<ErrorBoundary><AdsCampaigns /></ErrorBoundary>} />
                <Route path="campaigns/:id" element={<ErrorBoundary><CampaignDetail /></ErrorBoundary>} />
                <Route path="reports"    element={<ErrorBoundary><AdsReports /></ErrorBoundary>} />
                <Route path="settings"   element={<ErrorBoundary><AdsSettings /></ErrorBoundary>} />
              </Route>
            )}

        </Route>  {/* AppShell */}


        {/* ── Fullscreen Ad Campaign Routes (no sidebar) ──────────────── */}
        {FEATURES.ads && (
          <>
            <Route path="/ads/campaigns/new"     element={<ErrorBoundary><Protect withAuth={withAuth}><CampaignTypePickerPage /></Protect></ErrorBoundary>} />
            <Route path="/ads/campaigns/new/:type" element={<ErrorBoundary><Protect withAuth={withAuth}><CampaignBuilder /></Protect></ErrorBoundary>} />
            <Route path="/ads/campaigns/:id/edit"  element={<ErrorBoundary><Protect withAuth={withAuth}><CampaignBuilder /></Protect></ErrorBoundary>} />
          </>
        )}

        {/* Redirect unknown routes */}
          {withAuth ? (
            <Route path="*" element={
              <>
                <Show when="signed-out"><RedirectToSignIn /></Show>
                <Show when="signed-in"><Navigate to="/crm" replace /></Show>
              </>
            } />
          ) : (
            <Route path="*" element={<Navigate to="/opportunities" replace />} />
          )}
        </Routes>
      </Suspense>
    </ErrorBoundary>
    </DialogProvider>
    </ToastProvider>
    </ThemeProvider>
  );
}

// ── Root App ──────────────────────────────────────────────────────────────
export default function App() {
  // Tier 2 Fix 2: fail loudly when Clerk is unconfigured — never silently
  // run auth against a test app. Dev throws (Vite error overlay); the built
  // app shows a plain error screen instead of the product.
  if (CLERK_AUTH_STATE === 'throw-dev') {
    throw new Error(
      'VITE_CLERK_PUBLISHABLE_KEY is not set. Set it in .env (Clerk Dashboard → API Keys). ' +
      'Authentication is not configured — the app refuses to run against a fallback test app.',
    );
  }
  if (CLERK_AUTH_STATE === 'error-screen') {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#1B1D22', color: '#ECECEC', fontFamily: 'system-ui, sans-serif', padding: 24 }}>
        <div style={{ maxWidth: 480, textAlign: 'center' }}>
          <h1 style={{ fontSize: 20, marginBottom: 12 }}>Authentication is not configured</h1>
          <p style={{ color: '#9AA3AF', lineHeight: 1.6 }}>
            This app needs a Clerk publishable key to sign users in. Set{' '}
            <code>VITE_CLERK_PUBLISHABLE_KEY</code> in the server environment
            (Clerk Dashboard → API Keys) and redeploy.
          </p>
        </div>
      </div>
    );
  }
  return (
    <QueryClientProvider client={queryClient}>
      {IS_DEV_AUTH_BYPASS ? (
        <BrowserRouter>
          <AppRoutes withAuth={false} />
        </BrowserRouter>
      ) : (
        <ClerkProvider 
          publishableKey={CLERK_PUBLISHABLE_KEY}
          signInUrl="/login"
          signUpUrl="/signup"
          signInForceRedirectUrl="/crm"
          signUpForceRedirectUrl="/crm"
        >
          <AuthTokenProvider>
            <BrowserRouter>
              <AppRoutes withAuth={true} />
            </BrowserRouter>
          </AuthTokenProvider>
        </ClerkProvider>
      )}
    </QueryClientProvider>
  );
}
