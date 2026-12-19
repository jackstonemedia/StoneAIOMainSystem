# Stone AIO — Unified Platform Architecture

> As-built architecture on `main` `db7ffed`, audited 2026-12-19 from code.
> Companion: `UNIFIED_PLATFORM_AUDIT.md` (inventory + classification),
> `UNIFIED_PLATFORM_INTEGRATION_MATRIX.md` (module×module wiring),
> `UNIFIED_PLATFORM_ROADMAP.md`, `LAUNCH_READINESS_REPORT.md`.
> Locked decisions: Gmail-only, no SMS, landing/funnels parked behind
> Lead Capture Kit, one Qwen model (DeepInfra) + Exa, Graphite/Inbox
> themes, full-bleed, 30-day Complete beta link, $0/$19/$49/$99 tiers.

## 1. Shape of the system

One deployable: a React SPA + Express API in a single Node process,
PostgreSQL via Prisma, Redis for queues/realtime when present, Railway
Docker deploy (`railway.json` healthcheck `/api/health`).

```
Browser (React 19 SPA, Vite, React Router, TanStack Query, Zustand)
  │  Clerk JWT (Bearer; ?token= for SSE GETs)
  ▼
Express (server.ts, 736 lines)
  ├─ helmet CSP · CORS allowlist · compression (SSE-exempt)
  ├─ raw-body capture for signed webhooks (Stripe/Meta/FB-leads/forms)
  ├─ rate limits: API 300/m · AI 20/m · webhooks 600/m · capture 30/m
  ├─ PUBLIC: health, /f/:publicKey capture form, unsubscribe,
  │          email open/click tracking, public booking/pages/funnels,
  │          invite lookup, access-link preview, gated webhooks (410)
  ├─ resolveWorkspace (Clerk verify → member → workspace; auto-provision)
  ├─ requireTwoFactorVerified (TOTP, 12h session)
  └─ routers (41 files, 609 endpoints) → services (~130) → Prisma
        │
        ├─ PostgreSQL (133 models) — single source of truth
        ├─ Redis: BullMQ queues + SSE pub/sub (in-memory fallback)
        ├─ node-cron ×16 in-process (DB-derived resumers, restart-safe)
        └─ External: Clerk · Gmail API · Stripe · DeepInfra Qwen ·
                     Exa · Sentry · (parked: Twilio/Outlook/Meta/Ads)
```

Frontend and API ship together: Express serves `dist/` + SPA fallback in
production; Vite proxies `/api` → `:4000` in dev. `npm run build` is
frontend-only (does not typecheck the server); `npm start` =
`prisma migrate deploy && tsx server.ts`.

## 2. Tenancy & identity

- **Workspace is the tenant.** Nearly every domain row carries
  `workspaceId`; child rows (messages, pipeline stages, campaign
  recipients, automation enrollments' steps) scope through parents.
- **Identity:** Clerk user id (`sub`) → `WorkspaceMember(userId,
  workspaceId, role)`. No membership → atomic auto-provision of User +
  Workspace (`plan:'free'`) + admin membership on first API call
  (`api/middleware/workspace.ts`). Client may select a workspace via
  `x-workspace-id`; honoured only for members, else loud 400.
- **Roles:** owner/admin/member exist; `requireRole` enforced on
  billing, capture-source admin, GDPR, settings. Elsewhere any member
  can mutate — flagged in audit §6.
- **2FA:** TOTP (`UserTwoFactor`, `TwoFactorSession`), enforced after
  workspace resolution; workspace can require setup.
- **Platform admin:** `PLATFORM_ADMIN_USER_IDS` env allowlist (Clerk
  ids). Platform-admin-owned workspaces resolve Complete entitlement;
  only platform admins manage beta access links.

## 3. Entitlement (single plan truth)

`api/services/billing/plans.ts` is canonical: free/basic/plus/complete,
$0/$19/$49/$99, token budgets 100k/500k/2.5M/10M per month, 7-day
standard trial once per workspace, legacy plan strings aliased.
`entitlement.ts` resolves effective plan = max(paid plan — degraded to
Free when subscription past_due/incomplete_expired/unpaid — , active
beta access grant, platform-admin Complete). Email marketing +
automations require Plus (`EMAIL_AND_AUTOMATION_PLAN`), enforced by
`requirePlan` middleware and `assertPlan` in services/crons/agent paths.
Reads are never plan-gated; creating/sending/running is.

Beta access: `AccessLink` → redeem at `/access/:token` →
`WorkspaceAccessGrant` (30 days Complete features, AI cap 2.5M tokens,
extendable, every change in `AccessAuditEvent`, hourly expiry sweep +
lazy expiry in entitlement). Distinct from `/invite/:token` (teammate
invite) and from the 7-day Stripe trial.

## 4. Domain architecture

### 4.1 CRM (system of record for people/money)
Contact/Company/Deal/Task/Activity + pipelines, smart lists, tags,
custom fields, documents, bulk actions, timeline
(`crm-timeline.service.ts`), computed lead/health scores (event hooks +
nightly recompute). Services: `crm.service.ts`, `opportunities.service.ts`.
Every meaningful mutation emits on the trigger spine (§5).

### 4.2 Conversations (two stores, one read layer)
Legacy store: `Conversation`/`ConversationMessage` over
`ChannelConnection` (Gmail/Outlook/SMS/Meta channels). Newer inbox store:
`InboxChannel`/`InboxContact`/`InboxConversation`/`InboxMessage` with
labels/teams/canned responses/mentions (live-chat widget writes here).
`unified-inbox.service.ts` merges both into one list/thread for
`/conversations` UI; realtime via SSE (`realtime.service.ts`, Redis
pub/sub or in-memory). Gmail inbound arrives by 2-minute poller
(`gmail-poller.ts` → `gmail.service.ts`); sends go through
`sendGmailMessage`. Outlook/Meta/SMS inbound webhooks exist but 410-gated.
Known debt: dual write models, duplicate snooze resumers, copilot route
unmounted (audit §4.1/§4.6).

### 4.3 Email marketing (Gmail-only sending)
Campaigns/audience (lists, segments, suppression)/templates/analytics/
tracking (open pixel + click redirect + unsubscribe tokens, signed with
`TRACKING_SECRET`). Sending: `email-send-worker.service.ts` (BullMQ)
→ workspace Gmail OAuth mailbox; mailbox pool with daily quotas
(`mailbox-pool.service.ts`), bounce handling (`gmail-bounce.service.ts`),
stop-on-reply, deliverability checks. No Resend/SMTP path (removed;
vestigial column names remain). Create-with-AI: interview state machine
(`interview.service.ts`) → draft generation with fact validation →
sequence builder (`sequence*.service.ts`, reaction engine). Automations:
`Automation` + enrollments executed by `automation-runner.service.ts`
(trigger evaluation from spine, WAIT resume cron, DATE_BASED daily,
appointment reminders). 6 recipes install prebuilt automations.

### 4.4 Native workflows (general automation)
`Workflow` definitions edited in React Flow builder; node catalog served
from backend registry (`GET /api/workflows/nodes/catalog`) so UI only
offers executable nodes: 4 triggers (webhook, schedule, CRM event,
manual), 8 CRM actions, send-email (+gated send-SMS), if/else, wait,
transform, loop, AI LLM (Qwen), HTTP request, parse JSON, run-workflow,
internal notification. Engine (`engine.service.ts`) runs via BullMQ
queue; `logic.wait` pauses persist in DB and resume via 1-minute cron
(restart-safe, Redis-independent). Tables (custom data), releases,
credentials, webhook registry, scheduler. Plus-gated at execution.

### 4.5 Capture (Lead Capture Kit — replaces landing/funnels at launch)
`CaptureSource` (form embed, webhook with secret/signature, QR/share,
booking) → public `/f/:publicKey` form or signed webhook →
`capture.service.ts` dedupes/creates Contact, writes `CaptureEvent`/
`FormResponse`, emits `contact.created` + `form.submitted` → automations/
workflows/recipes react; source analytics. Landing-page and funnel
builders still exist in code but are parked (not in sidebar; public
routes still reachable — audit gap #9).

### 4.6 Calendar & booking
Appointments on `business.service.ts`; availability/booking links;
public `/book/:slug` creates Appointment + Contact, emits
`appointment.booked` (reminder/no-show automations hang off this).
Calendar UI at `/business/calendar` (month/agenda views).

### 4.7 AI Assistant (one model, tool-using)
`packages/ai/qwen-client.ts` pins `Qwen/Qwen4-35B-A3B` at
`https://api.deepinfra.com/v1/openai` and **throws** on any other
model/host config — single-model is enforced in code, not convention.
Orchestrator (`assistant/orchestrator.ts`) runs tool loop over 49
registered tools (CRM, communication, calendar, campaigns, workflows,
finders, memory, platform, Exa web search) with secret sanitization
in/out. Latitude modes Approve/Autonomy/Read-only
(`assistant/modes.ts`); sends/money/deletes need exact approval in
Autonomy. Memory (dual-store, correction-supersede), projects with file
context injection, scheduled tasks (DB + 1m runner), artifacts,
activity/audit (`AssistantToolCall`), token metering + per-tier budgets
+ trial pro-rating (`agent/metering.ts`). Eval harness in
`api/services/agent-evals/` + `scripts/agent-evals.ts` (90.8% pass,
zero critical — brief). Legacy agent (`api/services/agent/`,
`agent.routes.ts`) is flag-off/unmounted; only its metering module is
live. Copilots (email, inbox, conversation) are separate small
Qwen-backed endpoints; conversation copilot is currently unmounted
(broken UI path).

### 4.8 Billing & money
Stripe Checkout (subscription + 7-day trial), Customer Portal, invoices,
payment-intent/invoice-for-contact, webhook with signature verification
+ `ProcessedWebhookEvent` idempotency, dunning states feeding
entitlement, trial-ending email via workspace Gmail. Dev plan switcher
hard-blocked in production. Plan/Stripe state stored on Workspace row.

### 4.9 Platform services
Notifications (DB + SSE + preferences), feedback (user submit + admin
inbox + Discord entry), onboarding state machine, GDPR export/delete,
releases/changelog, health (`/api/health|ready|live` — DB check, AI
configured, Redis configured, version, uptime), Sentry (no-op w/o DSN),
structured request logs with request-id, graceful shutdown draining
crons/queues.

## 5. Event spine (the unification layer)

`emitTrigger(workspaceId, event, payload)` (`trigger-emitter.service.ts`)
never throws into the originating request. Since Unified Slice E it
writes an `OutboxEvent` row first (unique `dedupeKey` — deterministic
where the occurrence is identifiable: explicit occurrenceId, messageId,
once-per-entity lifecycle, Stripe subscription/invoice ids; unique
otherwise, with the 500ms guard still suppressing duplicate emits), then
delivery to **both** automation consumers — native workflows via
`CrmTriggerSubscription` → queue (jobId `trigger:outbox:<id>:<workflowId>`)
and email automations via `evaluateAutomationTrigger` (enrollment dedupe
on entity occurrence or outbox row id) — happens via an immediate kick
plus a 1-minute cron drainer with retry/backoff (5 attempts: 30s/2m/10m/
30m), stale-`processing` recovery, and poison/exhausted events landing
in a visible `failed` state (`GET /api/outbox/events?status=failed`,
`POST /api/outbox/events/:id/retry`, workspace-scoped). Honest limits:
the outbox row is not in the caller's entity transaction (callers emit
post-commit), and an outbox-write failure falls back to one direct
dispatch (pre-Slice-E semantics, logged). 26 event types declared
(Slice B deleted the 7 never-emitted); emit sites across
CRM, opportunities, capture, business/calendar, billing, email tracking,
landing/funnel (parked), workflow nodes themselves (tag/deal changes
re-emit). Payload shapes differ per emitter; the spine normalises the
fields automations need (contactId, tag, stage, pageId, campaignId).
7 declared events have no emitter (audit gap #8) — subscribing to them
is a silent no-op today.

## 6. Background work model

Three mechanisms, deliberately overlapping for restart safety:
1. **BullMQ queues** (Redis) — email sends, workflow runs, lead/ads
   workers (parked). In-memory MockQueue fallback without Redis:
   immediate execution, no durability, no repeat jobs.
2. **node-cron ×16** (in-process) — resumers/sweepers that re-derive due
   work from DB state every minute (automation waits, workflow waits,
   scheduled AI tasks, scheduled campaigns, snoozes), daily evaluators
   (date-based automations, lead scores, quota reset), Gmail poll (2m),
   access expiry (hourly), housekeeping.
3. **Webhooks** — Stripe (live), capture forms (live), Twilio/Outlook/
   Meta/Facebook-leads (410-gated).

Consequence: single-instance assumption. Two instances would double-fire
crons. Correct for current Railway shape; leader election or external
scheduler is the scale-out step (roadmap).

## 7. Frontend architecture

React 19 + Vite + Tailwind v4. `src/App.tsx` route tree with
`AppShell` (Sidebar + TopBar + bottom bar, full-bleed content),
ErrorBoundary per route, Clerk `Protect` when auth configured (dev
bypass renders app without Clerk). Feature flags mirror backend
(`src/config/features.ts`, `VITE_FEATURE_*`; assistant baked true in
Docker build). Themes: CSS variables, exactly `graphite-dark`
(default), `graphite-light`, `inbox-dark` (`ThemeContext.tsx`,
`index.css`). Data: TanStack Query + `apiClient`/`apiFetch` (attaches
Clerk JWT + workspace selection); Zustand for local stores. Builders:
React Flow (workflows, email automation canvas, sequence graph), Tiptap
editor, MJML/Templatical for email templates.

## 8. Deployment & config

Docker multi-stage (Node 20 slim): build SPA with `VITE_*` args, runner
installs prod deps, `prisma migrate deploy`, `tsx server.ts`. Railway:
healthcheck `/api/health`, restart on failure ×3. Config via env,
Zod-validated at boot (`infrastructure/config/env.ts`) with production
warnings for missing platform-admin/DeepInfra/Exa/Redis and parked
channel flags left on. Migrations: single baseline (2026-12-17) +
archive; schema changes ship as new migrations applied at boot.
Backups: `scripts/db-backup.sh`/`db-restore.sh` exist; restore proof
unverified. `APP_VERSION` env feeds health — currently stale in prod.

## 9. Architectural debts (summary; detail in audit)

Two conversation stores · three automation systems · segment concept ×3
· legacy AI mass · god-object Workspace row · convention-based tenant
scoping · in-process cron single-instance assumption · parked surfaces
reachable by URL · stale Software Map header. None block a concierge
beta; the first three compound with every new feature and are the
unification program's real work.

## 10. Canonical relations (Slice D, 2026-12-19)

Core CRM records link by nullable FK, never by JSON: Task→contact/company/
deal/**appointment**; Appointment→contact/**deal**/**company**;
CrmDocument→**contact/company/deal** (was workspace-only). Every write
validates the linked row belongs to the caller's workspace (400 on a
foreign id); deletes SetNull. Timelines query appointments/documents by
whichever canonical relation the page is about. Documents are text rows —
binary file storage does not exist yet, so document "upload" accepts
text-like files only and rejects binaries honestly in the UI.
