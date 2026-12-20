# Stone AIO — Unified Platform Audit (Phase 0)

> Audited 2026-12-19 against live code on `main` at `db7ffed` (branch
> `agent/unified-audit`). Every claim below was verified by reading/grepping
> the code in this worktree. Anything not provable from code is marked
> **unverified**. Production/runtime facts come from the coordinator brief
> (prod live at app.stoneaio.com, AI eval 90.8% / 129-of-142, zero critical)
> and are labelled as brief-supplied, not re-verified here.
>
> Locked decisions respected throughout: **no SMS build** (gated off),
> **Gmail-only** email, **landing pages/funnels parked** behind the Lead
> Capture Kit, **one Qwen model on DeepInfra + Exa** web search,
> **Graphite Silver + Inbox Dark** themes, **full-bleed** layout,
> **30-day Complete-level beta access link**, pricing
> Free $0 / Basic $19 / Plus $49 / Complete $99.

Companion docs: `UNIFIED_PLATFORM_ARCHITECTURE.md`,
`UNIFIED_PLATFORM_ROADMAP.md`, `UNIFIED_PLATFORM_INTEGRATION_MATRIX.md`,
`LAUNCH_READINESS_REPORT.md`. The living per-task record remains
`docs/software-map.md` (see §9 — its header is stale).

---

## 1. Inventory (counted from code, 2026-12-19)

| Surface | Count | Evidence |
|---|---|---|
| Frontend route elements | 117 `<Route>` | `src/App.tsx` (428 lines) |
| Page components | 138 `.tsx` under `src/pages/` (incl. 27 archived, tests) | `src/pages/**` |
| Shared components | 144 `.tsx` | `src/components/**` |
| Frontend size | 387 files / ~96.6k lines | `src/**` |
| Backend route files | 41 files, **609** endpoints (`router.get/post/…` literals) | `api/routes/*.ts` |
| Backend size | 364 files / ~87.8k lines | `api/**` |
| Service files | ~130 non-test modules | `api/services/**` |
| Prisma models / enums | **133 models, 18 enums**, 3,103-line schema | `prisma/schema.prisma` |
| Migrations | 1 baseline migration + archived pre-baseline set | `prisma/migrations/00000000000000_baseline`, `prisma/migrations_archive_20261217/` |
| Test files | 173 `*.test.ts(x)`; ~1,342 `it/test(` literals by grep (parameterised cases make the executed count higher; last full suite reported 1,464/1,464 on 2026-12-19 — brief-supplied) | `src/**`, `api/**`, `infrastructure/**`, `packages/**` |
| Server entry | 736 lines, mounts all routers + 16 cron schedules | `server.ts` |
| AI tools (shipping Assistant) | 49 registered tools in 9 files | `api/services/assistant/tools/*.tools.ts`, `registry.ts` |
| Workflow nodes (backend registry) | 23 nodes (4 triggers, 8 CRM, 2 comms, 4 logic, 1 AI, 3 data/integration, 1 notification) | `api/services/workflow-engine/nodes/index.ts` |
| Internal event types | 34 declared, 27 with at least one emit site | `api/services/trigger-emitter.service.ts` |
| Email-automation trigger types | 14 | `AutomationTriggerType` enum, `prisma/schema.prisma` |
| Email-automation step types | 11 | `AutomationStepType` enum |
| Recipes | 6 named recipes | `api/services/email-marketing/recipes.ts` |

### 1.1 Frontend routes (live tree, `src/App.tsx`)

- **Public:** `/` Landing, `/login`, `/signup`, `/sso-callback`,
  `/onboarding`, `/book/:slug` + `/book` (public booking), `/p/:slug`
  (public landing page — parked surface, still routable), `/f/:slug/:step`
  (public funnel step — parked, still routable), `/terms`, `/privacy`,
  `/invite/:token`, `/access/:token` (beta access redeem).
- **App shell (auth + full-bleed):** `/dashboard` (Today),
  `/assistant` + projects/settings/memory/scheduled/activity/artifacts/
  conversation (flag-gated, on in prod build via Dockerfile ARG),
  `/sdr` (flag-gated off), `/automations` (+ `:id` builder, tables,
  releases; runs/connections redirect to index), `/business/calendar`,
  `/business` (+ analytics, reputation flag-gated off),
  `/crm` (contacts, contacts/:id, companies, companies/:id, opportunities,
  opportunities/:id, pipeline/fields/tags settings, tasks, documents,
  smart-lists, bulk-actions, settings), `/settings` (billing via
  `?tab=billing`), `/leads` (flag-gated off), `/email-marketing`
  (overview, campaigns, campaigns/new|:id, automations, automations/new|:id,
  audience, templates, landing-pages, landing-pages/:id, funnels,
  funnels/:id, suppression, analytics, profile, create-with-ai),
  `/conversations` (+ `:id`, settings/channels|live-chat|templates|tags),
  `/ads` (flag-gated off; overview/campaigns/reports/settings + fullscreen
  builder routes).
- **Aliases/redirects:** `/workflows`→`/automations`, `/calendar*`→
  `/business/calendar`, `/opportunities*`→`/crm/opportunities*`,
  `/billing`→`/settings?tab=billing`, `/inbox*`→`/conversations`.
- Sidebar (`src/components/layout/Sidebar.tsx`) exposes: Dashboard,
  CRM (Contacts/Opportunities/Companies/Tasks/Smart Lists), Conversations,
  AI Assistant (flag), Ads (flag), Calendar, Email Marketing (Campaigns,
  Create with AI, Audience, Automations, Analytics, Templates, Suppression,
  Profile, Outreach Mailboxes), Automation (Workflows/Tables/Releases).
  Landing pages/funnels are **not** in the sidebar (parked correctly) but
  their routes remain reachable by URL inside Email Marketing.

### 1.2 Backend routes (mounts in `server.ts`)

Always mounted: health (`/api/health`, `/ready`, `/live`), public capture
form `/f/:publicKey`, unsubscribe, email tracking (open/click),
`/api/public/calendar`, `/api/public/pages`, `/api/public/funnels`,
`/api/invites` (public lookup + authed accept), `/api/access` (public
preview + authed redeem/admin), then behind `resolveWorkspace` +
`requireTwoFactorVerified`: `/api/crm/actions`, `/api/integrations`,
`/api/releases`, `/api/opportunities`, `/api/crm`, `/api/business`,
`/api/landing-pages`, `/api/funnels`, `/api/settings`, `/api/capture`,
`/api/gdpr`, `/api/onboarding`, `/api/feedback`, `/api/workspaces`,
`/api/notifications`, billing router at `/api` (checkout/portal/status/
invoices/payment-intent/Stripe webhook), `/api/workflows`, `/api/tables`,
`/api/channels`, `/api/inbox`, `/api/widget`, `/api/email-marketing`
(incl. nested `/ai-copilot` and `/create-with-ai`).

Flag-gated mounts (`infrastructure/config/features.ts`, all default off
except assistant in prod): `/api/assistant` (FEATURE_ASSISTANT),
`/api/ads`, `/api/leads`, `/api/sdr`, and legacy AI
`/api/ai`, `/api/ai/actions`, `/api/workflow-ai`, `/api/conversations`
(chat), `/api/inbox/copilot` (FEATURE_LEGACY_AI).

Channel-gated webhooks return **410** unless explicitly enabled:
Twilio SMS (`ENABLE_SMS`), Outlook (`ENABLE_OUTLOOK`), Meta/Facebook
leads (`ENABLE_META`) — `server.ts:289-327`. This matches the locked
Gmail-only / no-SMS launch scope.

**Unmounted route files (dead on the wire):**
`api/routes/agent.routes.ts` (13 endpoints, legacy agent) and
`api/routes/conversation-copilot.routes.ts` (3 endpoints) are imported
nowhere in `server.ts`. The second one is user-visible breakage — see §4.1.

Largest route files: `crm.routes.ts` 66 endpoints, `email-marketing`
59 (+58 create-with-ai nested), `inbox` 56, `opportunities` 43,
`assistant` 39, `business` 35, `ads` 32, `workflows` 31.

### 1.3 Data model (133 models, grouped)

- **Identity/tenancy:** Workspace (116 fields — plan, Stripe ids, trial,
  settings all on one row), WorkspaceMember, WorkspaceInvite, User,
  UserTwoFactor, TwoFactorSession.
- **CRM:** Contact (64 fields), Company, Deal, Task, Activity,
  ContactEvent, CompanyEvent, Pipeline, PipelineStage, SmartList(+Item),
  Tag, CustomField, ContactRelation, Attachment, CrmDocument, CrmSettings,
  BulkAction, WonLostReason, OpportunityLineItem,
  OpportunityActivityLog, OpportunitySavedView.
- **Conversations (two stores — see §5):** Conversation +
  ConversationMessage + ChannelConnection + Integration, **and**
  InboxChannel/InboxContact/InboxConversation/InboxMessage + labels,
  teams, canned responses, mentions, participants, signatures.
- **Calendar:** Appointment.
- **Email marketing:** EmailList, ContactListMembership, Segment,
  ContactSegment, EmailTemplate, Campaign, CampaignRecipient, Automation,
  AutomationEnrollment, EmailEvent, SuppressionEntry, SendingDomain,
  BusinessProfile, WritingSample, CampaignDraft, ReactionRule,
  CampaignEmail, RecipientState, InboxCampaign.
- **Automations/workflows (three systems — see §5):** Workflow +
  WorkflowRun + AutomationFolder/Table/Field/Record + Release;
  NativeWorkflowDefinition, WorkflowCredential/Schedule/Webhook/Template,
  CrmTriggerSubscription; email Automation (above).
- **AI (two generations):** AssistantConversation/Message/ToolCall/
  Settings/WorkspaceSettings/Usage/Memory/ScheduledTask/TaskRun/Project/
  ProjectFile/ProjectLink; legacy Agent/AgentRun/AgentRunStep/AgentMessage,
  AgentConversation(+Message), AgentMemory, AgentAutonomyGrant,
  AgentAuditLog, AgentTokenUsage, AIAction.
- **Capture:** CaptureSource, CaptureEvent, FormResponse, LandingPage(+View),
  Funnel(+Step,+StepView).
- **Billing/access:** AccessLink, WorkspaceAccessGrant, AccessAuditEvent
  (plan/Stripe state lives on Workspace).
- **Parked modules' tables:** AdAccount/AdCampaign/AdMetricSnapshot/AdLead/
  AdWorkspaceSettings/AdsOAuthState; LeadGenerationJob/Lead/UserLeadHistory/
  DailyLeadQuota; AutonomousSdrAgent/SdrLeadDossier;
  HelpCenterPortal/Category/Article.
- **Platform:** Notification, NotificationPreference, WebhookEndpoint,
  FeedbackItem, ProcessedWebhookEvent (webhook idempotency).

Most tenant models carry `workspaceId`; child rows (messages, stages,
recipients, steps) scope through their parent — correct pattern, but it
means tenant safety depends on every query joining/scoping correctly
(see §7).

### 1.4 Jobs / scheduled tasks (`server.ts` cron block + workers)

16 `node-cron` schedules, all in-process: inbox snooze wake (5m + 1m
resumer — duplicated, §5), access-grant expiry sweep (hourly), email
campaign scheduler (1m), email automation WAIT resumer (1m), DATE_BASED
evaluator (daily 00:05), appointment-reminder scan (5m), lead-score
nightly backfill (00:30), workflow paused-run resumer (1m), Assistant
scheduled-tasks runner (1m, flag-gated), mailbox quota reset (midnight),
Gmail poller (2m, if `GMAIL_CLIENT_ID`), Outlook renewal (12h, parked),
OAuth-state cleanup (15m), Facebook token refresh (daily, parked ads),
plus BullMQ workers (email send worker, workflow queue, lead worker and
ads jobs when flags on). Queue falls back to in-memory `MockQueue` when
`REDIS_URL` is unset (`infrastructure/queue/bullmq.ts`) — single-instance
only, jobs lost on restart except where a cron resumer re-derives them
from DB state (workflow waits, automation waits, scheduled tasks,
campaigns — those four are DB-derived and restart-safe).

### 1.5 Integrations (code present vs launch-live)

| Integration | Code | Launch state |
|---|---|---|
| Clerk auth | `@clerk/express` verifyToken in `api/middleware/workspace.ts`; `@clerk/react` frontend | **Live** (prod sign-up verified 2026-12-18, brief) |
| Gmail (send + poll inbound) | `api/services/channels/gmail.service.ts` (597 lines), `gmail-poller.ts`, OAuth in `channels.routes.ts` | Code complete; **live send/arrival proof still owed** (brief) |
| Stripe | checkout/portal/invoices/webhook w/ signature + idempotency, `api/routes/billing.routes.ts` | Code complete; **products/webhook/checkout live proof owed** (brief) |
| DeepInfra Qwen (`Qwen/Qwen4-35B-A3B`, pinned) | `packages/ai/qwen-client.ts` rejects any other model/host | **Live**, eval 90.8% (brief) |
| Exa web search | `api/services/assistant/web-search.service.ts`, honest unavailable without key, 100/day cap | Built; **key not yet added** (brief) |
| Discord | invite URL env + feedback entry points; community itself external | Live externally (brief) |
| Sentry | `@sentry/node` + `@sentry/react`, no-op without DSN | Built; **DSN/alerts unverified** |
| Redis/BullMQ | queues + SSE pub/sub, in-memory fallback | Live on Railway (brief); ioredis internal-host log errors unverified (brief) |
| Twilio SMS / Outlook / Meta / Facebook+Google Ads / TikTok / LinkedIn | full code paths exist | **Parked/gated 410** by design |
| Public widget (live chat embed) | `/api/widget`, `public/widget`, token auth | Built; live-embed proof unverified |
| Capture webhook/form embed/QR | `api/services/capture/capture.service.ts`, `/f/:publicKey`, Lead Capture Kit UI | Built (Phase 2/5) |

### 1.6 AI tools (shipping Assistant, 49)

CRM 22 (`crm.tools.ts`), communication 6, calendar 4, campaigns 4,
finders 5, workflows 3, memory 2, platform 2, web search 1. Registered in
`api/services/assistant/tools/registry.ts`; secret sanitizer wraps in/out.
Modes (Approve/Autonomy/Read-only) in `api/services/assistant/modes.ts`;
metering/budget in `api/services/agent/metering.ts` (shared with legacy).
`send_sms` tool exists but returns an honest unavailable error (no SMS at
launch) — correct per locked scope, but it still occupies a tool slot the
model can pick and fail on.

### 1.7 Auth middleware chain

`resolveWorkspace` (Clerk JWT verify → WorkspaceMember lookup →
auto-provision Free workspace on first sight; `x-workspace-id` selection
honoured only for members, else 400; dev bypass only when no
`CLERK_SECRET_KEY` and non-production; production without the key = 500)
→ `requireTwoFactorVerified` (TOTP enforced at sign-in, 12h session) →
per-route `requireRole` (owner/admin; used in billing, capture, gdpr,
settings only) and `requirePlan`/`assertPlan` (Plus gate for email +
automations; entitlement = max(paid plan, beta grant, platform-admin
Complete) in `api/services/billing/entitlement.ts`). Helmet CSP, CORS
allowlist, rate limits (API 300/min, AI 20/min, webhooks 600/min,
capture 30/min), raw-body capture for signed webhooks — all in
`server.ts`.

---

## 2. Module classification

Legend: **Complete** = works end-to-end in code, launch-usable ·
**Incomplete** = real but missing pieces · **Disconnected** = built but
not wired into the product flow · **Inconsistent** = works but diverges
from platform patterns/decisions · **Broken** = user-visible failure ·
**Placeholder** = UI/copy without function · **Redundant** = duplicate of
a shipping system · **Unverified** = code present, live behaviour unproven.

| Module | Class | Evidence |
|---|---|---|
| Auth + workspace provisioning + switching | Complete | `api/middleware/workspace.ts`; prod sign-up verified (brief) |
| 2FA (TOTP) | Complete | `api/middleware/requireTwoFactor.ts`, settings endpoints |
| CRM contacts/companies/tasks/smart lists/tags/custom fields | Complete | `api/routes/crm.routes.ts` (66), `crm.service.ts` (2,039 lines), full-bleed UI |
| Opportunities/pipelines | Complete | `opportunities.routes.ts` (43), `opportunities.service.ts` (1,627) |
| CRM timeline / activity | Complete | `crm-timeline.service.ts` (654) |
| Lead/health scoring | Complete | hooks + nightly backfill cron; `crm.service.ts` |
| Dashboard / Today queue | Complete | `TodayQueue.tsx` → `/api/business/today`, onboarding status |
| Onboarding (first-login, skip, first win) | Complete | `onboarding.routes.ts`, `onboarding.service.ts`, `src/pages/Onboarding.tsx` |
| Calendar + public booking | Complete (live proof partial) | `business.routes.ts`, `public-booking.routes.ts`, `/book/:slug` |
| Conversations inbox (unified list/thread) | Incomplete | unified over two stores (`unified-inbox.service.ts` 451) but copilot actions Broken (§4.1); two underlying stores remain (§5) |
| Gmail connect/send/poll | Unverified (live) | code complete; live send/arrival proof owed (brief) |
| Live-chat widget | Unverified | `/api/widget`, token auth; no live embed proof on record |
| Email campaigns (builder, send worker, tracking, suppression) | Complete in code / Unverified live | `campaigns.service.ts` (1,161), `email-send-worker.service.ts`, tracking routes in `server.ts`; depends on Gmail proof |
| Create-with-AI email (interview → draft → sequence) | Complete in code | `create-with-ai.routes.ts` (58), `interview.service.ts` (2,626), `draft-generator.service.ts` |
| Email automations (runner, waits, date-based, reminders) | Complete | `automation-runner.service.ts` (819) + 3 crons + trigger spine |
| Recipes (6) | Complete | `recipes.ts` (843), `RecipesLibrary.tsx` in Automations list |
| Native workflows (builder, 23 nodes, runs, tables, releases) | Incomplete | engine + pause resumer real; node set is CRM/email-centric, no appointment/inbox/billing action nodes; SMS node gated; catalog served from registry (honest) |
| Trigger/event spine | Incomplete | 34 events declared, 7 never emitted (§4.3); payload shapes normalised per-event in emitter |
| AI Assistant (chat, tools, modes, memory, projects, scheduled, artifacts, activity) | Complete | 49 tools, eval 90.8% (brief); Jack's personal verdict still owed (brief) |
| AI web search (Exa) | Disconnected (by config) | honest unavailable until `EXA_API_KEY` set |
| Billing (plans, checkout, portal, webhook, trial) | Complete in code / Unverified live | `billing.routes.ts` (868), `plans.ts`, `entitlement.ts`; Stripe live proof owed |
| Beta access link (30d Complete, extend, audit, admin) | Complete in code / Blocked on config | `access.ts` (602), `access.routes.ts`; needs Jack's user ID in `PLATFORM_ADMIN_USER_IDS` (brief) |
| Lead Capture Kit (form embed, webhook, QR, booking entry) | Complete | `capture.service.ts` (619), `LeadCaptureKit.tsx`, `/f/:publicKey` |
| Landing pages / funnels | Parked + gated (Slice G) | builders/public routes redirect and APIs 410 while `FEATURE_LANDING_FUNNELS` off; data/routers preserved for one-flag un-park; Lead Capture Kit live |
| Feedback (in-app + admin inbox) | Complete | `feedback.routes.ts`, `FeedbackItem` |
| Notifications (list, unread, SSE, preferences) | Incomplete | routes + TopBar exist; producer coverage unverified — which product events actually create notifications is not documented in code |
| GDPR export/delete | Complete in code | `gdpr.routes.ts` + export/delete services, role-gated export |
| Settings (profile, team, outreach mailboxes, capture, admin access, data/privacy) | Complete | `settings.routes.ts` (16), `src/pages/Settings.tsx` |
| Business dashboard/analytics | Incomplete | `business.routes.ts` (35) + Analytics page; metric definitions not audited against CRM truth — unverified |
| Reputation | Placeholder/parked | flag-gated route, `review.received` event never emitted |
| Ads (Meta/Google) | Disconnected (parked) | full stack, flag off, jobs off |
| Lead Studio | Disconnected (parked) | flag off; `Lead` model has 0 `db.lead.` call sites outside parked services |
| Autonomous SDR | Disconnected (parked) | flag off |
| Help Center | Placeholder/parked | models exist, flag off, no launch surface |
| Legacy AI (ai/chat/workflow-ai/inbox-copilot/agent) | Redundant | flag-gated off; unmounted `agent.routes.ts` deleted in Slice G; metering shared with Assistant is the only live dependency |
| Archived inbox UI | Deleted (Slice G) | `src/pages/_archived/` 27 files removed, was imported nowhere |
| Dead workflow node catalog | Deleted (Slice G) | `src/data/workflowNodes.ts` (Slack/Stripe/Shopify/Twitter nodes) + `NodeInspector.tsx` removed; live builder uses backend catalog |
| Marketing website (`/` Landing in-app; www external) | Incomplete | in-app landing honest (Phase 1); **www.stoneaio.com does not load** (brief, DNS) |
| Legal (Terms/Privacy pages) | Incomplete | pages routable; counsel review + support email/refund policy owed (brief) |
| Ops (health, Sentry, backups, alerts) | Incomplete/Unverified | health endpoints + Sentry code + `scripts/db-backup.sh` exist; backup restore + alert firing unproven (brief) |

---

## 3. What already satisfies the unified spec — do not redo

Phases 0–6 of the previous launch program are done and merged (brief;
software-map §12.36–§12.61). Concretely, these are **already built** and
the unified program should treat them as foundations, not rebuild:

1. Cohesive shell: full-bleed layout on every launch page, exactly 3
   themes (Graphite Silver dark/light, Inbox Dark), sidebar/top/bottom
   frame, plan label + Copy user ID in profile.
2. Core loop spine: Capture Kit → contact created → trigger spine →
   email automation/recipes → Gmail send → reply in Conversations →
   opportunity → Today queue. Each link exists in code (§1, matrix doc).
3. CRM depth: contacts/companies/deals/tasks/smart lists/tags/custom
   fields/documents/bulk actions/timeline/scoring.
4. Email marketing: campaigns, audience/segments/suppression, templates,
   Create-with-AI interview flow, automations with real runner, analytics,
   tracking, unsubscribe.
5. Native workflow engine: registry-served catalog, runs, waits that
   resume after restart, tables, releases, webhook/schedule/CRM triggers.
6. AI Assistant: single pinned Qwen/DeepInfra model (code rejects other
   models), 49 tools, Approve/Autonomy/Read-only, memory, projects,
   scheduled tasks with runner, token budgets per tier, eval harness
   (`api/services/agent-evals/`, `scripts/agent-evals.ts`) at 90.8%.
7. Monetisation: canonical plans, Plus gate for email/automations,
   7-day standard trial, 30-day Complete beta access link with bounded
   AI cap (2.5M), extension + audit, platform-admin Complete entitlement.
8. Trust/safety basics: Clerk auth, 2FA enforcement, tenant-scoped
   workspace resolution, role gates on sensitive routes, signed-webhook
   verification + idempotency, rate limits, CSP, honest gated-channel
   410s, GDPR export/delete.
9. Dogfood/feedback plumbing: in-app feedback + admin inbox, Discord
   entry points, beta banner.

## 4. Ranked gaps

Ranked by launch impact. Phase mapping uses the established program
phases: P1 cohesion/website, P2 core loop, P3 access/billing, P4 AI,
P5 integrations/proof, P6 production/security/legal/ops.

### P0 — blocks beta launch

1. **Conversations copilot is Broken.** `ThreadInfoPanel.tsx:322` POSTs
   `/api/conversations/copilot/{draft,summarize,action-items}`, but
   `conversation-copilot.routes.ts` is mounted nowhere and the legacy
   chat router (itself flag-gated off) has no `/copilot` routes. Every
   click errors in production. Fix: mount the copilot router (not behind
   legacy flag) or remove the buttons. [P2/P4]
2. **Platform-admin not configured.** `PLATFORM_ADMIN_USER_IDS` unset in
   prod (brief) → nobody can create beta access links, Jack's own
   workspace resolves Free. Blocked on Jack pasting his user ID. [P3]
3. **www.stoneaio.com down.** Apex/www point at Squarespace parking
   after the nameserver switch (brief). The public front door 404s/errors
   while the app works. [P1]
4. **Gmail live proof owed.** Send + inbound arrival through a real
   connected mailbox has not been demonstrated end-to-end (brief). Email
   is the launch channel; campaigns, automations, copilot drafts, trial
   emails all ride on it. [P5]
5. **Stripe live proof owed.** Products/prices, webhook endpoint,
   checkout → entitlement flip, portal — code-complete, unproven live
   (brief). Beta converts to paid through this. [P3/P5]

### P1 — coherence / correctness debts that will bite during beta

6. **Two conversation stores.** `Conversation` (73 `db.conversation.`
   call sites) and `InboxConversation` (34) coexist behind a unified
   read layer. Writes still split by channel/path; snooze has two
   resumers (5m inline in `server.ts` + 1m `snooze-resumer.service.ts`)
   because there are two models to wake. Every inbox feature must be
   built twice or bridged. [P2]
7. **Three automation systems.** Email `Automation`, native `Workflow`,
   and `NativeWorkflowDefinition`/`CrmTriggerSubscription` overlap in
   triggers and actions (tag add/remove, send email, wait exist in two
   engines). Users see two builders (Email Automations + Workflows);
   recipes only install into one. [P2]
8. **Trigger spine holes.** 7 of 34 declared events have zero emit sites:
   `contact.health_score_changed`, `review.received`, `agent.call_started`,
   `agent.call_ended` (voice removed — delete), `sequence.enrolled`,
   `sequence.completed`, plus `campaign.sent` emits only from
   non-launch paths (verify). Workflows/automations subscribing to these
   silently never fire. [P2]
9. **Parked surfaces still reachable — FIXED (Slice G).** `/p/:slug`,
   `/f/:slug/:step`, `/email-marketing/landing-pages`,
   `/email-marketing/funnels` now redirect in the UI and their APIs
   410 while `FEATURE_LANDING_FUNNELS` is off (launch default), like
   SMS/Meta. Data preserved; un-park is Jack's Wave D call. [P1]
10. **Legacy AI + dead code mass — PARTIALLY FIXED (Slice G).**
    `agent.routes.ts`, `_archived/` inbox (27 files), dead node catalog
    (Slack/Stripe/Shopify/Twitter), and fake `ContactFilesTab` deleted
    (grep-verified unmounted). Remaining: `InboxCampaign`/
    `ContactSegment`/`Lead` models with zero live call sites (prod-data
    check owed) and unmounted builder panels. [P6]
11. **Exa key missing.** Web search tool honestly unavailable; AI
    answers that need current info degrade. One env var. [P4/P5]
12. **Notification producers unverified.** Read side complete; which
    events create notifications (new lead? reply? task due? beta
    expiry?) is not enumerable from a single place in code. [P2]

### P2 — polish / scale / trust

13. **Software Map header stale.** `docs/software-map.md` §1 still says
    Gemini, Retell, marketplace flag, undocumented flags (base commit
    `374ed22`). §12 is current; the header misleads new builders. [P6]
14. **Single-instance assumptions.** In-process crons + MockQueue
    fallback + SSE in-memory fallback: correct for one Railway instance,
    silently wrong if scaled to two (double crons, split realtime).
    `ALLOW_NO_REDIS` acknowledgement exists; no leader election. [P6]
15. **Workspace row is a god object** (116 fields: plan, Stripe, trial,
    settings, onboarding…). Workable now; every new setting widens it.
    [P6]
16. **Analytics truth unverified.** Business analytics + campaign
    analytics metric definitions not cross-checked against source rows
    in this audit. [P2]
17. **APP_VERSION stale in prod** (`769da4c` while main is `db7ffed`,
    brief) — health endpoint misreports what's deployed. [P6]
18. **i18n/a11y/mobile**: responsive web is the launch surface; no
    dedicated audit evidence in code. Unverified. [P1]

## 5. Preserve / consolidate / deprecate

**Preserve (foundations):** trigger spine (`trigger-emitter.service.ts`)
as the single event bus; entitlement resolver as single plan truth;
Assistant tool registry + sanitizer; capture spine; recipes; Gmail
service; access-link system; eval harness; full-bleed shell + 3 themes.

**Consolidate (one system wins, other becomes adapter):**
- Conversations: pick `InboxConversation` or `Conversation` as the
  write model; keep unified read layer during migration; delete the
  duplicate snooze resumer.
- Automations: email automations and native workflows share trigger
  spine already — converge on one builder story (recipes installable
  into both, or one engine executes both). Minimum: shared trigger/
  action vocabulary and cross-links in UI.
- Segments: `Segment` (7 call sites) vs `ContactSegment` (0) vs
  `SmartList` (10) — one audience definition concept for campaigns,
  automations, and CRM.
- AI metering: already shared — keep; delete legacy agent surfaces
  around it.

**Deprecate/delete (after confirming no prod data dependence):**
`api/routes/agent.routes.ts` + legacy Agent* models, `src/pages/_archived/`,
`src/data/workflowNodes.ts` + `NodeInspector.tsx`, `InboxCampaign`,
`ContactSegment`, voice-era events (`agent.call_*`), parked-module code
only if Jack decides park = remove (ads/leads/sdr/help-center currently
flag-parked, which is the right launch posture — do not delete without
his call).

## 6. Security concerns flagged (fix owned by another helper — not fixed here)

Flagged from code reading only; severity is the fixing helper's call:

1. Tenant safety is convention-based: most models carry `workspaceId`,
   child models scope via parents; `scopedFindOrThrow` exists
   (`api/middleware/tenant-guard.ts`) but is not uniformly used — any
   `findUnique({ where: { id } })` on a tenant row without workspace
   check is a potential IDOR. Needs a sweep + tests.
2. `requireRole` applied in only 4 route files (billing, capture, gdpr,
   settings). Team-member (non-admin) access to CRM/email/automation
   mutations is otherwise unrestricted within the workspace — confirm
   intended.
3. Dev bypass: no `CLERK_SECRET_KEY` + non-production = `test_user_new`
   auto-provisioning; production hard-fails (good). `VITE_DEV_AUTH_BYPASS`
   exists in `.env.example` — confirm it can never be true in a prod build.
4. SSE auth via `?token=` query param (GET only) — tokens in URLs can
   land in logs; accepted trade-off, note it.
5. Public embed CORS: `/f/*` and `/api/widget/*` accept any origin
   (by design for embeds) with credentials off — confirm widget token
   scope is per-channel and rotatable.
6. OAuth callback bypass in `resolveWorkspace` relies on signed state
   verification inside each handler — verify every callback actually
   verifies (gmail/outlook/integrations/ads).
7. `send_sms`/Twilio code paths remain behind 410 gates; confirm no
   ungated SMS send path (workflow node is gated; check bulk-sms,
   crm-actions — both gated in code read here).
8. Secrets hygiene: `.env` present in repo worktree (gitignored);
   `CHANNEL_ENCRYPTION_KEY` protects stored OAuth tokens — rotation
   story unverified.

## 7. Method note

Counts are literal greps (endpoints = `router.<verb>('` occurrences;
call sites = `db.<model>.` outside tests). "Complete in code" means the
full path UI→API→service→DB exists and is mounted; it does not claim a
live production proof — those are listed as Unverified/owed where the
brief says so. No code was changed in this audit; docs only.

## 8. Phase 5 addendum (2026-12-19, branch `agent/unified-phase5`)

Customer-workflow gaps not in the original Phase 0 ranking, verified
in code and closed gap-only (Map §12.73): no estimate/proposal or job
record existed; customer invoicing stored nothing locally and its
webhook resolved the workspace by the Stone subscription customer,
so `payment.received` never fired for CRM invoices and a customer's
failed payment could mark the workspace subscription past_due. Now:
`Estimate`/`ServiceJob`/`CustomerInvoice` with Gmail sends, hashed
public approval/status links, Stripe hosted invoices when configured
(honest no-key), overdue/receipt, timeline kinds, and
estimate/invoice/job trigger events. Live Gmail/Stripe proof remains
owed (roadmap B4/B5).

## 9. Final status addendum (2026-12-19, main `2dc0063`, Map §12.74)

All Unified slices merged. Ranked-gap disposition:

- **P0-1 copilot Broken — FIXED** (Slice A, §12.66; live Qwen proof owed).
- **P0-2 platform-admin, P0-3 www, P0-4 Gmail proof, P0-5 Stripe proof —
  still open**, all Jack/external config (roadmap B1/B2/B4/B5).
- **P1-6 two conversation stores — open, Wave C** (context panel + DND
  now work across both, Slice C).
- **P1-7 three automation systems — partially converged**: trigger
  honesty + completed triggers/steps (Slice B), event outbox (Slice E);
  one-builder convergence is Wave C.
- **P1-8 trigger spine holes — FIXED** (Slice B: never-emitted events
  deleted, emit-site test).
- **P1-9 parked surfaces — FIXED** (Slice G, 410 + redirects).
- **P1-10 legacy/dead mass — PARTIAL** (Slices G+H deleted provably
  unmounted code; legacy AI registry deletion is Jack's call, metering
  extraction first; zero-call-site models need prod-data check).
- **P1-11 Exa key — still open** (roadmap B3).
- **P1-12 notification producers — FIXED** (Slice F single `notify()`
  path; email/push delivery still in-app-only).
- **P2-13 Map header stale — still owed** (§12 current through §12.74;
  Notion Map synced through §12.73, §12.74 repo-only until merged).
- **P2-14 single-instance assumptions — open, Wave C4** (cron leader
  election, Redis required in prod).
- **P2-15 workspace god object — mitigated** by canonical config read
  model (Slice F); row extraction only on concrete need.
- **P2-16 analytics truth — still unverified.**
- **P2-17 APP_VERSION stale — still open** (health reported `769da4c`
  on the `2dc0063` deploy, checked 2026-12-19 ~16:25 PT).
- **P2-18 i18n/a11y/mobile — still unverified.**
- **§6 security concerns**: tenant-isolation sweep done with 29 attack
  tests (§12.62); highest-risk writes Zod-validated (Slice H, remainder
  listed in Map §12.70). Role coverage, SSE token-in-URL, embed CORS,
  OAuth-callback verification, and secrets rotation remain as flagged.
- **New since audit, now shipped**: canonical relations + real
  documents (Slice D, binary storage still owed), global search
  (Slice A), estimates/jobs/customer invoices (Phase 5), real-state
  onboarding/templates (Phase 6), jobs-status visibility + AI insight
  tools (Slice H).
- **Integrated verification (Map §12.74)**: lint 0 errors (1309 src /
  2965 server warnings, ceilings = measured), both typechecks pass
  with a fresh Prisma client (31 Phase 5 type errors exposed by the
  fresh client and fixed on `agent/unified-final`), build passes,
  185 files / 1608 tests pass.
